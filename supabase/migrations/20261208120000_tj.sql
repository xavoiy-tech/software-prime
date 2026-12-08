-- T-75 (N-43, parte B) — TJ, o número do termo da tradução juramentada, no banco: tabela tjs, marca
-- idiomas.tj_so_na_assinatura e a função salvar_tj. Regras: AGENTS.md (regras 5 e 7), docs/05 "TJ (termo da
-- juramentada)", docs/03, docs/14 §3.2, §4.8, §6 e §14, gestao/tarefas/T-75.md (R1 a R13, D1 a D5, Plano §3).
--
-- Só acrescenta: a versão publicada, que não conhece a tabela nem a coluna, continua funcionando.
--
-- Uma linha por NÚMERO de TJ (D1), ligada ao orçamento, ao item e ao destino, não ao job (R13): cancelada e refeita a
-- aprovação, o TJ continua valendo e o número segue contando como usado. O livro é texto (D2, sem cadastro de
-- livros) e o número repetido não é impedido (D3, a tela avisa).
--
-- Quem pode: lê coordenação, comercial e financeiro (como as demais tabelas do job); grava só a coordenação, só por
-- salvar_tj. Executor e visitante: nada. Ninguém apaga: retirar é lógico (removido_em).
--
-- O banco não confere "um TJ por arquivo" (a tela confere, R4) nem calcula sugestões (src/domain/job/tj.ts).

-- 1. Idioma que só pede o TJ perto da assinatura (R9): hoje o espanhol ------------------------------------------------

alter table public.idiomas add column tj_so_na_assinatura boolean not null default false;

comment on column public.idiomas.tj_so_na_assinatura is
  'T-75 R9: o TJ deste idioma só é pedido quando o job chega à assinatura (ASS); nos demais, desde a criação.';

update public.idiomas set tj_so_na_assinatura = true where codigo = 'es';

-- 2. TJs (D1, D2, D5) -------------------------------------------------------------------------------------------------

create table public.tjs (
  id             uuid primary key default gen_random_uuid(),
  orcamento_id   uuid not null references public.orcamentos (id) on delete restrict,
  -- Nulos só quando o item ou o destino foi removido do orçamento depois de desfeita a aprovação.
  item_id        uuid references public.orcamento_itens (id) on delete set null,
  destino_id     uuid,
  ordem          smallint not null,                       -- posição do arquivo no bloco (item e destino)
  numero         integer not null,
  livro          text,
  juramentado_id uuid references public.pessoas (id) on delete restrict,
  folha_inicial  integer,
  folha_final    integer,
  criado_por     uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  removido_em    timestamptz,
  removido_por   uuid references public.pessoas (id) on delete restrict,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint tjs_destino foreign key (destino_id, item_id)
    references public.orcamento_item_destinos (id, item_id) on delete set null (destino_id),
  constraint tjs_destino_com_item check (destino_id is null or item_id is not null),
  constraint tjs_ordem check (ordem >= 1),
  constraint tjs_numero check (numero > 0),
  constraint tjs_livro check (livro is null or btrim(livro) <> ''),
  constraint tjs_folhas check (
    (folha_inicial is null or folha_inicial > 0) and (folha_final is null or folha_final > 0)
    and (folha_inicial is null or folha_final is null or folha_final >= folha_inicial)
  ),
  constraint tjs_removido check (removido_por is null or removido_em is not null)
);

comment on table public.tjs is
  'T-75: um número de TJ (termo da juramentada) por linha, ligado ao orçamento, item e destino. Nunca se apaga '
  '(removido_em). Número repetido no mesmo livro é permitido (a tela avisa).';
comment on column public.tjs.ordem is 'Posição do arquivo no bloco do item e destino, a partir de 1.';
comment on column public.tjs.juramentado_id is
  'Preenchido pelo banco com o executor da ASS do destino ao salvar (nulo se não há ou se há mais de um).';

create unique index tjs_ativo_no_bloco on public.tjs (destino_id, ordem) where removido_em is null;
create index tjs_orcamento on public.tjs (orcamento_id);
create index tjs_item on public.tjs (item_id);
create index tjs_livro_numero on public.tjs (livro, numero);

create trigger tjs_atualizado_em before update on public.tjs
for each row execute function public.tocar_atualizado_em();

-- Integridade (vale também para a chave de serviço: importação e dados de teste): o item é do orçamento da linha; o
-- orçamento e a criação não mudam.
create function public.tjs_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.orcamento_id is distinct from old.orcamento_id
     or new.criado_em is distinct from old.criado_em or new.criado_por is distinct from old.criado_por) then
    raise exception 'O orçamento e a criação de um TJ não podem ser alterados.';
  end if;
  if new.item_id is not null and (tg_op = 'INSERT' or new.item_id is distinct from old.item_id)
     and public.orcamento_do_item(new.item_id) is distinct from new.orcamento_id then
    raise exception 'O item do TJ precisa ser do orçamento.';
  end if;
  return new;
end $$;

create trigger tjs_valida before insert or update on public.tjs
for each row execute function public.tjs_valida();

revoke all on function public.tjs_valida() from public, anon, authenticated, service_role;

-- 3. Permissões (docs/14 §3.1 e §6) -----------------------------------------------------------------------------------

alter table public.tjs enable row level security;

create policy tjs_leitura on public.tjs
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

revoke all on table public.tjs from public, anon, authenticated, service_role;
grant select on table public.tjs to authenticated;
grant select, insert, update on table public.tjs to service_role;

select public.ativar_auditoria('public.tjs');

-- 4. Salvar os TJs de um job (D4, R4, R12) ----------------------------------------------------------------------------
-- p_blocos: o formato de mudancasDoTj (src/domain/job/tj.ts). Cada bloco: item_id, destino_id, esperado (id e
-- atualizado_em das linhas ativas que a tela leu) e tjs (numero, livro, folha_inicial, folha_final), na ordem dos
-- arquivos; lista vazia retira o TJ. Tudo ou nada. Só grava o que mudou. Job liberado aceita.

create function public.salvar_tj(p_job_id uuid, p_blocos jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu          uuid := public.pessoa_atual_id();
  v_job         public.jobs;
  v_bloco       jsonb;
  v_linha       jsonb;
  v_item        uuid;
  v_destino     uuid;
  v_servico     public.servico;
  v_origem      text;
  v_idioma      text;
  v_juramentado uuid;
  v_qtd         integer;
begin
  -- 1. Perfil, antes de qualquer leitura
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação registra o TJ.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é lido nem gravado antes)
  if p_blocos is null or jsonb_typeof(p_blocos) <> 'array' then
    raise exception 'Dados inválidos (TJ).';
  end if;
  if jsonb_array_length(p_blocos) not between 1 and 200 then
    raise exception 'Dados inválidos (TJ).';
  end if;
  for v_bloco in select x.value from jsonb_array_elements(p_blocos) x loop
    if jsonb_typeof(v_bloco) <> 'object' then
      raise exception 'Dados inválidos (TJ).';
    end if;
    if (select count(*) <> 4 or not (array_agg(k) <@ array['item_id', 'destino_id', 'esperado', 'tjs'])
        from jsonb_object_keys(v_bloco) k) then
      raise exception 'Dados inválidos (TJ).';
    end if;
    if jsonb_typeof(v_bloco -> 'item_id') <> 'string' or jsonb_typeof(v_bloco -> 'destino_id') <> 'string'
       or jsonb_typeof(v_bloco -> 'esperado') <> 'array' or jsonb_typeof(v_bloco -> 'tjs') <> 'array' then
      raise exception 'Dados inválidos (TJ).';
    end if;
    if jsonb_array_length(v_bloco -> 'tjs') > 1000 or jsonb_array_length(v_bloco -> 'esperado') > 1000 then
      raise exception 'Dados inválidos (TJ).';
    end if;
    for v_linha in select x.value from jsonb_array_elements(v_bloco -> 'esperado') x loop
      if jsonb_typeof(v_linha) <> 'object' then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if (select count(*) <> 2 or not (array_agg(k) <@ array['id', 'atualizado_em'])
          from jsonb_object_keys(v_linha) k) then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if jsonb_typeof(v_linha -> 'id') <> 'string' or jsonb_typeof(v_linha -> 'atualizado_em') <> 'string' then
        raise exception 'Dados inválidos (TJ).';
      end if;
    end loop;
    for v_linha in select x.value from jsonb_array_elements(v_bloco -> 'tjs') x loop
      if jsonb_typeof(v_linha) <> 'object' then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if (select count(*) <> 4 or not (array_agg(k) <@ array['numero', 'livro', 'folha_inicial', 'folha_final'])
          from jsonb_object_keys(v_linha) k) then
        raise exception 'Dados inválidos (TJ).';
      end if;
      if jsonb_typeof(v_linha -> 'numero') <> 'number' or jsonb_typeof(v_linha -> 'livro') not in ('string', 'null')
         or jsonb_typeof(v_linha -> 'folha_inicial') not in ('number', 'null')
         or jsonb_typeof(v_linha -> 'folha_final') not in ('number', 'null') then
        raise exception 'Dados inválidos (TJ).';
      end if;
    end loop;
    begin
      v_item := (v_bloco ->> 'item_id')::uuid;
      v_destino := (v_bloco ->> 'destino_id')::uuid;
      perform count(x.*) from jsonb_to_recordset(v_bloco -> 'esperado') as x(id uuid, atualizado_em timestamptz);
      perform count(x.*) from jsonb_to_recordset(v_bloco -> 'tjs')
        as x(numero integer, folha_inicial integer, folha_final integer);
    exception when data_exception then
      raise exception 'Dados inválidos (TJ).';
    end;
    if exists (
      select 1 from jsonb_to_recordset(v_bloco -> 'tjs') as x(numero integer) where x.numero <= 0
    ) then
      raise exception 'O número do TJ precisa ser um número inteiro maior que zero.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_bloco -> 'tjs') as x(folha_inicial integer, folha_final integer)
      where x.folha_inicial <= 0 or x.folha_final <= 0
    ) then
      raise exception 'A folha precisa ser um número inteiro maior que zero.';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_bloco -> 'tjs') as x(folha_inicial integer, folha_final integer)
      where x.folha_final < x.folha_inicial
    ) then
      raise exception 'A folha final não pode ser menor que a inicial.';
    end if;
  end loop;
  if (select count(*) <> count(distinct (x.value ->> 'destino_id')::uuid) from jsonb_array_elements(p_blocos) x) then
    raise exception 'Dados inválidos (TJ).';
  end if;

  -- 3. Trava e estado do job (liberado passa, R12)
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;

  -- 4. Bloco a bloco (qualquer recusa desfaz o que os anteriores gravaram)
  for v_bloco in
    select x.value from jsonb_array_elements(p_blocos) x order by (x.value ->> 'destino_id')::uuid
  loop
    v_item := (v_bloco ->> 'item_id')::uuid;
    v_destino := (v_bloco ->> 'destino_id')::uuid;

    -- Item da opção aprovada e destino dele. No "+ idioma" de origem, o serviço e o idioma de destino são os do
    -- item principal, na mesma posição (aplicarHeranca, src/domain/orcamento/item.ts).
    select coalesce(pr.servico, i.servico), i.idioma_origem,
           case when pr.id is null then d.idioma_destino else pd.idioma_destino end
    into v_servico, v_origem, v_idioma
    from public.orcamento_itens i
    join public.orcamento_item_destinos d on d.item_id = i.id and d.id = v_destino
    left join public.orcamento_itens pr on pr.id = i.item_origem_de_id
    left join public.orcamento_item_destinos pd on pd.item_id = pr.id and pd.ordem = d.ordem
    where i.id = v_item and i.opcao_id = v_job.opcao_id;
    if not found then
      raise exception 'Este serviço não é deste job.';
    end if;
    -- R1: o idioma estrangeiro é o destino quando a origem é português; senão, a origem.
    if v_servico <> 'juramentada' or not exists (
      select 1 from public.idiomas l
      where l.exige_tj and l.codigo = case when v_origem = 'pt' then v_idioma else v_origem end
    ) then
      raise exception 'Este serviço não pede TJ.';
    end if;

    -- As linhas ativas precisam ser exatamente as que a tela leu.
    if exists (
      (select t.id, t.atualizado_em from public.tjs t where t.destino_id = v_destino and t.removido_em is null
       except
       select x.id, x.atualizado_em from jsonb_to_recordset(v_bloco -> 'esperado')
         as x(id uuid, atualizado_em timestamptz))
      union all
      (select x.id, x.atualizado_em from jsonb_to_recordset(v_bloco -> 'esperado')
         as x(id uuid, atualizado_em timestamptz)
       except
       select t.id, t.atualizado_em from public.tjs t where t.destino_id = v_destino and t.removido_em is null)
    ) then
      raise exception 'O TJ foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;

    -- D2: quem assina o destino (espelho de juramentadoDoBloco).
    select case when count(distinct p.executor_id) = 1 then (array_agg(p.executor_id))[1] end
    into v_juramentado
    from public.job_etapas e
    join public.job_etapa_partes p on p.etapa_id = e.id
    where e.job_id = v_job.id and e.item_id = v_item and e.destino_id = v_destino and e.etapa_cod = 'ASS'
      and e.removida_em is null and e.desfeita_em is null and p.executor_id is not null;

    perform set_config('app.contexto', format('TJ do job %s', v_job.numero), true);
    v_qtd := jsonb_array_length(v_bloco -> 'tjs');

    update public.tjs t set removido_em = now(), removido_por = v_eu
    where t.destino_id = v_destino and t.removido_em is null and t.ordem > v_qtd;

    -- Altera só o que mudou; o juramentado já gravado não se perde se a ASS ficar sem executor.
    update public.tjs t
    set numero = n.numero, livro = n.livro, folha_inicial = n.folha_inicial, folha_final = n.folha_final,
        juramentado_id = coalesce(v_juramentado, t.juramentado_id)
    from (
      select x.ordem::smallint as ordem, (x.value ->> 'numero')::integer as numero,
             nullif(btrim(x.value ->> 'livro', E' \t\r\n'), '') as livro,
             (x.value ->> 'folha_inicial')::integer as folha_inicial,
             (x.value ->> 'folha_final')::integer as folha_final
      from jsonb_array_elements(v_bloco -> 'tjs') with ordinality as x(value, ordem)
    ) n
    where t.destino_id = v_destino and t.removido_em is null and t.ordem = n.ordem
      and (t.numero, t.livro, t.folha_inicial, t.folha_final, t.juramentado_id)
          is distinct from
          (n.numero, n.livro, n.folha_inicial, n.folha_final, coalesce(v_juramentado, t.juramentado_id));

    insert into public.tjs (
      orcamento_id, item_id, destino_id, ordem, numero, livro, folha_inicial, folha_final, juramentado_id, criado_por
    )
    select v_job.orcamento_id, v_item, v_destino, x.ordem::smallint, (x.value ->> 'numero')::integer,
           nullif(btrim(x.value ->> 'livro', E' \t\r\n'), ''), (x.value ->> 'folha_inicial')::integer,
           (x.value ->> 'folha_final')::integer, v_juramentado, v_eu
    from jsonb_array_elements(v_bloco -> 'tjs') with ordinality as x(value, ordem)
    where not exists (
      select 1 from public.tjs t where t.destino_id = v_destino and t.removido_em is null and t.ordem = x.ordem
    );
  end loop;
end $$;

comment on function public.salvar_tj(uuid, jsonb) is
  'T-75 D4: grava, altera e retira (lógico) os TJs dos blocos de um job, tudo ou nada. Só a coordenação; recusa job '
  'cancelado ou com a aprovação desfeita (liberado aceita); linhas mudadas por outra pessoa = PT409.';

revoke all on function public.salvar_tj(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.salvar_tj(uuid, jsonb) to authenticated;
