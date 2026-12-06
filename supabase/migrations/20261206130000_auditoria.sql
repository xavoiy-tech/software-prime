-- T-15 — Auditoria de alterações: quem mudou o quê, quando, de quanto para quanto.
-- Regras: AGENTS.md (regras 5, 6 e 7), docs/14 §4.20 e §14, gestao/tarefas/T-15.md.
-- Ligar numa tabela nova (na migração que a cria):
--   select public.ativar_auditoria('public.<tabela>');                      -- chave id
--   select public.ativar_auditoria('public.<tabela>', '<coluna-chave>');    -- outra chave
--   select public.ativar_auditoria('public.<tabela>', 'pessoa_id', true);   -- sensível: sem valores

-- 1. Enum e tabela -----------------------------------------------------------------------------

create type public.acao_auditoria as enum ('insert', 'update', 'delete');

create table public.auditoria (
  id               bigint generated always as identity primary key,  -- ordem real dos eventos
  tabela           text not null,
  registro_id      text not null,               -- chave do registro em texto (uuid, código, pessoa_id)
  acao             public.acao_auditoria not null,
  campos_alterados text[],
  antes            jsonb,                       -- só as colunas alteradas; nulo em insert e sem valores
  depois           jsonb,                       -- só as colunas alteradas; nulo em delete e sem valores
  por              uuid references public.pessoas (id) on delete restrict,
  usuario_auth     uuid,                        -- auth.uid(); sem FK (o usuário do Auth pode ser recriado)
  papel            text not null,               -- authenticated, service_role ou o usuário do banco
  contexto         text,                        -- app.contexto do script (ex.: 'importacao T-23')
  em               timestamptz not null default now()
);

comment on table public.auditoria is
  'Prova técnica de quem mudou o quê: preenchida só pelo gatilho auditar(), imutável, leitura só da coordenação. '
  'Não substitui os históricos de negócio que o usuário vê (prazo_historico, standby_periodos, trabalho_eventos).';

create index auditoria_registro on public.auditoria (tabela, registro_id, id desc);
create index auditoria_por on public.auditoria (por, id desc);
create index auditoria_em on public.auditoria (em);

-- 2. Imutável: ninguém altera, apaga ou esvazia (nem a chave de serviço, nem o dono) -----------

create function public.auditoria_imutavel() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'Registro de auditoria não pode ser alterado nem apagado.';
end $$;

create trigger auditoria_imutavel
before update or delete on public.auditoria
for each row execute function public.auditoria_imutavel();

create trigger auditoria_sem_truncate
before truncate on public.auditoria
for each statement execute function public.auditoria_imutavel();

-- 3. Permissões --------------------------------------------------------------------------------

alter table public.auditoria enable row level security;

-- Só a coordenação lê (provisório, docs/14 §14). Sem política de insert, update ou delete.
create policy auditoria_leitura on public.auditoria
for select to authenticated
using (public.eh_coordenacao());

revoke all on table public.auditoria from public, anon, authenticated, service_role;
revoke all on sequence public.auditoria_id_seq from public, anon, authenticated, service_role;
grant select on table public.auditoria to authenticated, service_role;

-- 4. Gatilho genérico --------------------------------------------------------------------------
-- tg_argv[0] = coluna-chave (padrão id); tg_argv[1] = 'true' para o modo sem valores.
-- security definer: grava em auditoria, que ninguém mais pode gravar.
create function public.auditar() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_chave       text := coalesce(tg_argv[0], 'id');
  v_sem_valores boolean := coalesce(tg_argv[1], 'false') = 'true';
  v_antes       jsonb;
  v_depois      jsonb;
  v_registro    text;
  v_campos      text[];
  v_por         uuid;
  v_autor       text;
begin
  if tg_op <> 'INSERT' then
    v_antes := to_jsonb(old);
  end if;
  if tg_op <> 'DELETE' then
    v_depois := to_jsonb(new);
  end if;

  -- Chave lida antes de reduzir à diferença.
  v_registro := coalesce(v_depois, v_antes) ->> v_chave;
  if v_registro is null then
    raise exception 'Auditoria de %: a coluna-chave % não existe ou está vazia.', tg_table_name, v_chave;
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_campos
    from jsonb_object_keys(v_depois) k
    where k <> 'atualizado_em' and (v_depois -> k) is distinct from (v_antes -> k);
    if cardinality(v_campos) = 0 then
      return null;  -- nada mudou além de atualizado_em
    end if;
    select jsonb_object_agg(k, v_antes -> k), jsonb_object_agg(k, v_depois -> k)
    into v_antes, v_depois
    from unnest(v_campos) k;
  elsif tg_op = 'INSERT' then
    select coalesce(array_agg(e.key order by e.key), '{}') into v_campos
    from jsonb_each(v_depois) e
    where e.key not in ('criado_em', 'atualizado_em') and e.value <> 'null'::jsonb;
  else
    select coalesce(array_agg(k order by k), '{}') into v_campos
    from jsonb_object_keys(v_antes) k;
  end if;

  -- Quem fez: a pessoa do login (sem filtrar ativo, para quem é desativado na mesma transação
  -- continuar identificado). Sem login (chave de serviço), as funções da T-19 informam o autor
  -- em prime.autor; script e migração ficam com por nulo.
  if auth.uid() is not null then
    select id into v_por from public.pessoas where user_id = auth.uid();
  else
    v_autor := nullif(current_setting('prime.autor', true), '');
    if v_autor ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select id into v_por from public.pessoas where id = v_autor::uuid;
    end if;
  end if;

  insert into public.auditoria
    (tabela, registro_id, acao, campos_alterados, antes, depois, por, usuario_auth, papel, contexto)
  values (
    tg_table_name,
    v_registro,
    lower(tg_op)::public.acao_auditoria,
    v_campos,
    case when v_sem_valores then null else v_antes end,
    case when v_sem_valores then null else v_depois end,
    v_por,
    auth.uid(),
    coalesce(auth.role(), current_user),
    nullif(current_setting('app.contexto', true), '')
  );
  return null;
end $$;

-- 5. Ligar a auditoria numa tabela (só em migração, pelo dono) ---------------------------------
create function public.ativar_auditoria(
  p_tabela      regclass,
  p_chave       text default 'id',
  p_sem_valores boolean default false
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_tabela = 'public.auditoria'::regclass then
    raise exception 'A tabela auditoria não pode ser auditada.';
  end if;
  if not exists (
    select 1 from pg_class where oid = p_tabela and relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
  ) then
    raise exception 'Auditoria: % não é uma tabela do esquema public.', p_tabela;
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = p_tabela and attname = p_chave and attnum > 0 and not attisdropped
  ) then
    raise exception 'Auditoria de %: a coluna-chave % não existe.', p_tabela, p_chave;
  end if;

  execute format('drop trigger if exists auditoria on %s', p_tabela);
  execute format(
    'create trigger auditoria after insert or update or delete on %s '
    'for each row execute function public.auditar(%L, %L)',
    p_tabela, p_chave, case when p_sem_valores then 'true' else 'false' end
  );
end $$;

revoke execute on function public.auditoria_imutavel() from public, anon, authenticated, service_role;
revoke execute on function public.auditar() from public, anon, authenticated, service_role;
revoke execute on function public.ativar_auditoria(regclass, text, boolean)
  from public, anon, authenticated, service_role;

-- 6. Tabelas já existentes ---------------------------------------------------------------------
select public.ativar_auditoria('public.pessoas');
select public.ativar_auditoria('public.feriados_extras');
select public.ativar_auditoria('public.funcoes', 'nome');
select public.ativar_auditoria('public.tipos_etapa', 'codigo');
select public.ativar_auditoria('public.pessoa_capacidades');
