-- T-42 (N-10) — Numeração de orçamentos e jobs no banco.
-- Regras: docs/04 "Numeração", docs/14 §4.19 e §12, gestao/tarefas/T-42.md.
-- Fila única por tipo: toda geração, liberação e ajuste do mesmo tipo trava a linha do contador
-- (for update) e espera a vez. O número nasce na mesma transação que grava: se ela falhar, o
-- número volta (ao contrário de sequence). Ordem de travamento quando uma transação mexe nos dois
-- tipos: orcamento antes de job (evita impasse).

-- 1. Enum --------------------------------------------------------------------------------------

create type public.tipo_contador as enum ('orcamento', 'job');

-- 2. Tabelas -----------------------------------------------------------------------------------

create table public.contadores (
  tipo           public.tipo_contador primary key,
  ultimo         integer not null,
  atualizado_por uuid references public.pessoas (id) on delete restrict,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  -- o próximo (ultimo + 1) sempre cabe em integer
  constraint contadores_ultimo_valido check (ultimo >= 0 and ultimo < 2147483647)
);

comment on table public.contadores is
  'Último número usado de orçamento e de job. Gerado por proximo_numero(); ajuste manual por coordenação e comercial, auditado.';

create table public.numeros_livres (
  id            uuid primary key default gen_random_uuid(),  -- chave da auditoria
  tipo          public.tipo_contador not null,
  numero        integer not null,
  motivo        text not null,
  liberado_em   timestamptz not null default now(),
  liberado_por  uuid references public.pessoas (id) on delete restrict,  -- nulo em script
  usado_em      timestamptz,  -- reaproveitado; a linha nunca se apaga e pode ser reaberta
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint numeros_livres_tipo_numero unique (tipo, numero),
  constraint numeros_livres_numero_valido check (numero > 0),
  constraint numeros_livres_motivo_preenchido check (btrim(motivo) <> '')
);

comment on table public.numeros_livres is
  'Números liberados (ex.: aprovação desfeita), reaproveitados do menor para o maior antes da sequência. '
  'Gravada só pelas funções de numeração.';

create index numeros_livres_disponiveis on public.numeros_livres (tipo, numero) where usado_em is null;

create trigger contadores_atualizado_em
before update on public.contadores
for each row execute function public.tocar_atualizado_em();

create trigger numeros_livres_atualizado_em
before update on public.numeros_livres
for each row execute function public.tocar_atualizado_em();

-- 3. Funções internas: números em uso ----------------------------------------------------------
-- Olham orcamentos.numero e jobs.numero (docs/14 §5 e §6) só se a tabela existir; assim a N-19 e
-- a N-31 não precisam redefinir nada, desde que mantenham esses nomes. Tabela existente sem a
-- coluna numero dá erro (é defeito, não silêncio). jobs.numero fica nulo ao desfazer a aprovação.

create function public.numeracao_tabela(p_tipo public.tipo_contador) returns text
language sql immutable set search_path = public as $$
  select case p_tipo when 'orcamento' then 'orcamentos' when 'job' then 'jobs' end
$$;

create function public.numero_em_uso(p_tipo public.tipo_contador, p_numero integer) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_tabela text := public.numeracao_tabela(p_tipo);
  v_existe boolean;
begin
  if p_numero is null or to_regclass('public.' || v_tabela) is null then
    return false;
  end if;
  execute format('select exists (select 1 from public.%I where numero = $1)', v_tabela)
    into v_existe using p_numero;
  return v_existe;
end $$;

create function public.numero_maximo_em_uso(p_tipo public.tipo_contador) returns integer
language plpgsql stable security definer set search_path = public as $$
declare
  v_tabela text := public.numeracao_tabela(p_tipo);
  v_maximo integer;
begin
  if to_regclass('public.' || v_tabela) is null then
    return 0;
  end if;
  execute format('select coalesce(max(numero), 0) from public.%I', v_tabela) into v_maximo;
  return v_maximo;
end $$;

-- 4. Ajuste do último número (update direto em contadores) -------------------------------------
-- Recusa voltar o contador para baixo de um número em uso (R6). Subir nunca é recusado: é o que
-- proximo_numero faz a cada número novo, e não piora nada. atualizado_por = quem ajustou.

create function public.contadores_antes_de_alterar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_maximo integer;
  v_nome   text := case new.tipo when 'orcamento' then 'orçamento' else 'job' end;
begin
  if new.tipo is distinct from old.tipo then
    raise exception 'O tipo do contador não pode ser alterado.';
  end if;
  if new.ultimo is null or new.ultimo < 0 then
    raise exception 'O último número usado não pode ser negativo.';
  end if;
  if new.ultimo >= 2147483647 then
    raise exception 'Número grande demais.';
  end if;
  if new.ultimo < old.ultimo then
    v_maximo := public.numero_maximo_em_uso(new.tipo);
    if new.ultimo < v_maximo then
      raise exception 'Não dá para voltar o último número de % para %: o número % já está em uso.',
        v_nome, new.ultimo, v_maximo;
    end if;
  end if;
  new.atualizado_por := public.pessoa_atual_id();
  return new;
end $$;

create trigger contadores_antes_de_alterar
before update on public.contadores
for each row execute function public.contadores_antes_de_alterar();

-- 5. Gerar e liberar números -------------------------------------------------------------------
-- Só funções do banco chamam (gatilho de orcamentos na N-19, aprovar_orcamento e
-- desfazer_aprovacao na N-31); liberar_numero também pela chave de serviço (importação, T-23).
-- Com login, só coordenação e comercial; sem login (script, chave de serviço), liberado; anônimo, nunca.
-- lock_timeout vale só durante a chamada; a trava fica até o fim da transação de quem chamou.

create function public.proximo_numero(p_tipo public.tipo_contador) returns integer
language plpgsql volatile security definer set search_path = public set lock_timeout = '5s' as $$
declare
  v_ultimo integer;
  v_id     uuid;
  v_numero integer;
begin
  if (auth.uid() is not null and not public.tem_perfil('{coordenacao,comercial}'))
     or (auth.uid() is null and auth.role() = 'anon') then
    raise exception 'Só a coordenação e o comercial geram números.';
  end if;
  if p_tipo is null then
    raise exception 'Informe o tipo de número.';
  end if;

  begin
    -- Fila única do tipo: quem chega depois espera aqui (até 5 s).
    select ultimo into v_ultimo from public.contadores where tipo = p_tipo for update;
    if not found then
      raise exception 'Contador de % não existe.', p_tipo;
    end if;

    -- Menor livre até o último usado (livres acima do contador não valem, como no protótipo).
    select id, numero into v_id, v_numero
    from public.numeros_livres
    where tipo = p_tipo and usado_em is null and numero <= v_ultimo
    order by numero
    limit 1
    for update;

    if found then
      update public.numeros_livres set usado_em = now() where id = v_id;
    else
      update public.contadores set ultimo = ultimo + 1 where tipo = p_tipo returning ultimo into v_numero;
      -- Livre igual ao novo número (sobrou acima do contador após um ajuste para baixo): neutraliza,
      -- para não ser entregue de novo.
      update public.numeros_livres set usado_em = now()
      where tipo = p_tipo and numero = v_numero and usado_em is null;
    end if;
  exception when lock_not_available then
    raise exception 'A numeração está ocupada por outra gravação. Tente de novo.'
      using errcode = 'lock_not_available';
  end;

  -- Contador atrasado (ex.: depois de importação): nunca entrega número que já existe.
  if public.numero_em_uso(p_tipo, v_numero) then
    raise exception 'O número % já está em uso. Ajuste o último número usado na numeração.', v_numero;
  end if;
  return v_numero;
end $$;

-- Devolve o número à fila. Número ≤ 0 ou acima do último usado: ignora (false), como o protótipo.
-- Já livre: false. Reaproveitado antes: a mesma linha é reaberta (true).
create function public.liberar_numero(p_tipo public.tipo_contador, p_numero integer, p_motivo text)
returns boolean
language plpgsql volatile security definer set search_path = public set lock_timeout = '5s' as $$
declare
  v_ultimo integer;
  v_linhas integer;
begin
  if (auth.uid() is not null and not public.tem_perfil('{coordenacao,comercial}'))
     or (auth.uid() is null and auth.role() = 'anon') then
    raise exception 'Só a coordenação e o comercial liberam números.';
  end if;
  if p_tipo is null then
    raise exception 'Informe o tipo de número.';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' then
    raise exception 'Informe o motivo da liberação do número.';
  end if;

  begin
    select ultimo into v_ultimo from public.contadores where tipo = p_tipo for update;
    if not found then
      raise exception 'Contador de % não existe.', p_tipo;
    end if;
  exception when lock_not_available then
    raise exception 'A numeração está ocupada por outra gravação. Tente de novo.'
      using errcode = 'lock_not_available';
  end;

  if p_numero is null or p_numero <= 0 or p_numero > v_ultimo then
    return false;
  end if;
  if public.numero_em_uso(p_tipo, p_numero) then
    raise exception 'O número % ainda está em uso e não pode ser liberado.', p_numero;
  end if;

  insert into public.numeros_livres as l (tipo, numero, motivo, liberado_por)
  values (p_tipo, p_numero, btrim(p_motivo), public.pessoa_atual_id())
  on conflict (tipo, numero) do update
    set usado_em = null,
        motivo = excluded.motivo,
        liberado_em = now(),
        liberado_por = excluded.liberado_por
    where l.usado_em is not null;
  get diagnostics v_linhas = row_count;
  return v_linhas > 0;
end $$;

-- 6. Permissões --------------------------------------------------------------------------------

alter table public.contadores enable row level security;
alter table public.numeros_livres enable row level security;

create policy contadores_leitura on public.contadores
for select to authenticated
using (public.tem_perfil('{coordenacao,comercial}'));

-- Ajuste do último número: coordenação e comercial (decisão de 06/12/2026, docs/14 §4.19).
create policy contadores_alteracao on public.contadores
for update to authenticated
using (public.tem_perfil('{coordenacao,comercial}'))
with check (public.tem_perfil('{coordenacao,comercial}'));

create policy numeros_livres_leitura on public.numeros_livres
for select to authenticated
using (public.tem_perfil('{coordenacao,comercial}'));

-- Sem insert/delete em contadores; numeros_livres só pelas funções. A chave de serviço (T-23)
-- confere e corrige o contador e importa livres por liberar_numero.
revoke all on table public.contadores, public.numeros_livres from public, anon, authenticated, service_role;
grant select, update (ultimo) on table public.contadores to authenticated, service_role;
grant select on table public.numeros_livres to authenticated, service_role;

revoke all on function public.numeracao_tabela(public.tipo_contador) from public, anon, authenticated, service_role;
revoke all on function public.numero_em_uso(public.tipo_contador, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.numero_maximo_em_uso(public.tipo_contador)
  from public, anon, authenticated, service_role;
revoke all on function public.contadores_antes_de_alterar() from public, anon, authenticated, service_role;
revoke all on function public.proximo_numero(public.tipo_contador) from public, anon, authenticated, service_role;
revoke all on function public.liberar_numero(public.tipo_contador, integer, text)
  from public, anon, authenticated, service_role;
grant execute on function public.liberar_numero(public.tipo_contador, integer, text) to service_role;

-- 7. Auditoria (antes da semente: o histórico começa nos valores iniciais) ---------------------

select public.ativar_auditoria('public.contadores', 'tipo');
select public.ativar_auditoria('public.numeros_livres');

-- 8. Valores iniciais provisórios (último usado em 05/12/2026, docs/04); a T-23 confere ---------

insert into public.contadores (tipo, ultimo) values ('orcamento', 34395), ('job', 21465);
