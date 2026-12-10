-- T-120 (parte B) — Banco do trabalho sem cobrança: job novo, ligado a um job que já existe ("correção do job 21500"),
-- com o MESMO número dele, valor R$ 0,00 e, entregue, direto para o Arquivo (gestao/tarefas/T-120.md, R1 a R11 e
-- Plano §2; a parte A, o domínio, está em src/domain/job/semCobranca.ts). Regras: AGENTS.md (3, 5 e 7), docs/04
-- "Numeração" e linha 36, docs/05, docs/14 §5, §6 e §12.
--
-- O que muda:
--   jobs.job_original_id, orcamentos.job_original_id   nulas em tudo que existe hoje (nenhuma linha é reescrita); só
--                                                      as funções abaixo gravam (sem grant de escrita para ninguém).
--   jobs.numero, orcamentos.numero                     deixam de ser únicos em tabela inteira: a unicidade vale só entre
--                                                      os que NÃO são trabalho sem cobrança (índice parcial).
--   gatilhos                                           o ligado repete o número do original (job com job, orçamento com
--                                                      orçamento), o original nunca é ele mesmo ligado, a ligação não
--                                                      muda, o job ligado exige orçamento ligado ao mesmo original e
--                                                      vice-versa; o orçamento ligado nunca é enviado.
--   criar_orcamento_sem_cobranca                       nova: copia os serviços escolhidos para um orçamento interno.
--   aprovar_orcamento                                  o orçamento ligado: valor 0, sem mínimo, SEM gastar número.
--   desfazer_aprovacao                                 o ligado não solta o número (é do original); o original com ligado
--                                                      ativo não desfaz.
--   financeiro_sem_valor_recusa                        nota, pendência de faturamento e recebimento nunca nascem em job
--                                                      de valor zero (as funções do financeiro já recusavam nota; a
--                                                      pendência e o recebimento aceitavam).
--
-- Decisões (a spec deixa a escolha ao banco):
--   * Os dois números repetem: o do JOB ligado é o do job original e o do ORÇAMENTO interno é o do orçamento desse job
--     (orçamento e job têm contadores diferentes). Nenhum contador anda (proximo_numero não é chamado).
--   * Moeda: sempre reais (decisão de 09/12/2026, T-140); o orçamento interno nasce em BRL.
--   * O preço ao cliente sai (preço, acréscimo, valor manual, valor de extras, total manual = 0, sem mínimo, documento
--     fiscal "sem"). A cotação do fornecedor FICA (valor, moeda e prazo): é ela que gera o custo a pagar ao tradutor de
--     fora (R8; a coordenação ainda pode lançar R$ 0,00 à mão).
--   * O serviço leva os ligados a ele ("+ idioma" nos dois sentidos e a outra etapa da versão dupla), como na
--     aprovação normal.
--   * Orçamento do job sem número (legado "U…"): recusa, porque não há número para repetir.
--   * Original com ligado CANCELADO: desfazer o original passa, mas o número não vai para a fila (o ligado cancelado
--     ainda o guarda); com ligado ativo, recusa.
--
-- Ordem das travas (C2): orçamento → job. criar_orcamento_sem_cobranca: orçamento do job escolhido → esse job → o
-- original (se o escolhido for um trabalho sem cobrança). aprovar_orcamento: orçamento interno → job original.
-- desfazer_aprovacao: como antes (orçamento → job).

-- 1. Colunas, índices e restrições ---------------------------------------------------------------------------------------

alter table public.jobs add column job_original_id uuid references public.jobs (id) on delete restrict;
alter table public.orcamentos add column job_original_id uuid references public.jobs (id) on delete restrict;

comment on column public.jobs.job_original_id is
  'T-120: nulo = job comum; preenchido = trabalho sem cobrança ligado a este job original (a raiz: nunca uma cadeia). '
  'O número é o do original e não gasta número novo. Não muda depois de criado; grava só aprovar_orcamento.';
comment on column public.orcamentos.job_original_id is
  'T-120: nulo = orçamento comum; preenchido = orçamento interno de trabalho sem cobrança, ligado ao job original. O número '
  'é o do orçamento do job original. Nunca é enviado ao cliente. Não muda; grava só criar_orcamento_sem_cobranca.';

alter table public.jobs add constraint jobs_original_nao_e_ele_mesmo check (job_original_id is null or job_original_id <> id);
alter table public.orcamentos add constraint orcamentos_ligado_numero check (job_original_id is null or numero is not null);
alter table public.orcamentos add constraint orcamentos_ligado_nao_enviado check (job_original_id is null or enviado_em is null);

create index jobs_job_original on public.jobs (job_original_id) where job_original_id is not null;
create index orcamentos_job_original on public.orcamentos (job_original_id) where job_original_id is not null;

-- A unicidade passa a valer só entre os que não são trabalho sem cobrança.
alter table public.jobs drop constraint jobs_numero_key;
alter table public.orcamentos drop constraint orcamentos_numero_key;
create unique index jobs_numero_unico on public.jobs (numero) where job_original_id is null;
create unique index orcamentos_numero_unico on public.orcamentos (numero) where job_original_id is null;

-- 2. Gatilhos de integridade -------------------------------------------------------------------------------------------
-- security definer: leem jobs e orçamentos sem depender da RLS de quem grava (como os demais gatilhos de integridade).

-- Job ligado: o original é um job comum e ativo, o número é o dele e o orçamento é o interno do mesmo original. Job comum:
-- orçamento comum. A ligação não muda depois.
create function public.jobs_sem_cobranca_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orig public.jobs;
  v_orc_original uuid;
begin
  if tg_op = 'UPDATE' then
    if new.job_original_id is distinct from old.job_original_id then
      raise exception 'A ligação do trabalho sem cobrança com o job original não pode ser alterada.';
    end if;
    return new;
  end if;

  select o.job_original_id into v_orc_original from public.orcamentos o where o.id = new.orcamento_id;
  if new.job_original_id is null then
    if v_orc_original is not null then
      raise exception 'O orçamento de trabalho sem cobrança só vira trabalho sem cobrança, não um job comum.';
    end if;
    return new;
  end if;

  select * into v_orig from public.jobs j where j.id = new.job_original_id;
  if not found then
    raise exception 'Job original não encontrado.';
  end if;
  if v_orig.job_original_id is not null then
    raise exception 'O trabalho sem cobrança se liga ao job original, nunca a outro trabalho sem cobrança.';
  end if;
  if v_orig.aprovacao_desfeita_em is not null or v_orig.cancelado_em is not null then
    raise exception 'O job original não está ativo: não dá para criar trabalho sem cobrança a partir dele.';
  end if;
  if new.numero is distinct from v_orig.numero then
    raise exception 'O trabalho sem cobrança tem o mesmo número do job original.';
  end if;
  if v_orc_original is distinct from new.job_original_id then
    raise exception 'O orçamento do trabalho sem cobrança precisa ser o do mesmo job original.';
  end if;
  return new;
end $$;

create trigger jobs_sem_cobranca_valida before insert or update on public.jobs
for each row execute function public.jobs_sem_cobranca_valida();

-- Orçamento interno: o original é um job comum e ativo e o número é o do orçamento dele. A ligação não muda depois.
create function public.orcamentos_sem_cobranca_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orig public.jobs;
  v_numero integer;
begin
  if tg_op = 'UPDATE' then
    if new.job_original_id is distinct from old.job_original_id then
      raise exception 'A ligação do orçamento de trabalho sem cobrança com o job original não pode ser alterada.';
    end if;
    return new;
  end if;
  if new.job_original_id is null then
    return new;
  end if;

  select * into v_orig from public.jobs j where j.id = new.job_original_id;
  if not found then
    raise exception 'Job original não encontrado.';
  end if;
  if v_orig.job_original_id is not null then
    raise exception 'O trabalho sem cobrança se liga ao job original, nunca a outro trabalho sem cobrança.';
  end if;
  if v_orig.aprovacao_desfeita_em is not null or v_orig.cancelado_em is not null then
    raise exception 'O job original não está ativo: não dá para criar trabalho sem cobrança a partir dele.';
  end if;
  select o.numero into v_numero from public.orcamentos o where o.id = v_orig.orcamento_id;
  if new.numero is distinct from v_numero then
    raise exception 'O orçamento do trabalho sem cobrança tem o mesmo número do orçamento do job original.';
  end if;
  return new;
end $$;

create trigger orcamentos_sem_cobranca_valida before insert or update on public.orcamentos
for each row execute function public.orcamentos_sem_cobranca_valida();

revoke all on function public.jobs_sem_cobranca_valida() from public, anon, authenticated, service_role;
revoke all on function public.orcamentos_sem_cobranca_valida() from public, anon, authenticated, service_role;

-- 3. criar_orcamento_sem_cobranca (R1 a R4, R6, R7) -------------------------------------------------------------------------
-- p_job_original_id: o job de onde se parte (o que a janela mostra). Se ele já for um trabalho sem cobrança, o novo se liga
-- à raiz (sempre "do job 21500"), mas os serviços são os deste job. p_itens: os serviços marcados (ids de
-- orcamento_itens, aprovados neste job); os ligados a eles vão junto. p_atualizado_em: versão do job que a janela leu.
-- Devolve { orcamento_id, numero, atualizado_em, job_original_id, itens }. Tudo ou nada.

create function public.criar_orcamento_sem_cobranca(
  p_job_original_id uuid,
  p_itens uuid[],
  p_atualizado_em timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_src_orc_id   uuid;
  v_src_orc      public.orcamentos;
  v_src          public.jobs;
  v_raiz         public.jobs;
  v_raiz_numero  integer;
  v_validos      uuid[];
  v_escolhidos   uuid[];
  v_novos        uuid[];
  v_qtd          integer;
  v_mapa         jsonb;
  v_orc          public.orcamentos;
  v_opcao_id     uuid;
begin
  -- 1. Perfil (R3)
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para criar trabalho sem cobrança.' using errcode = '42501';
  end if;
  if p_job_original_id is null then
    raise exception 'Job não encontrado.';
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_escolhidos from unnest(p_itens) as x where x is not null;
  if cardinality(v_escolhidos) = 0 then
    raise exception 'Marque pelo menos um serviço que precisa ser refeito.';
  end if;

  -- 2. Trava (C2): orçamento do job escolhido → esse job → o original, se o escolhido for ligado
  select orcamento_id into v_src_orc_id from public.jobs where id = p_job_original_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  begin
    v_src_orc := public.orcamento_travar(v_src_orc_id, null);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_src := public.job_travar(p_job_original_id, p_atualizado_em);
  if v_src.job_original_id is not null then
    v_raiz := public.job_travar(v_src.job_original_id);
  else
    v_raiz := v_src;
  end if;

  -- 3. Estado (R6)
  if v_src.cancelado_em is not null then
    raise exception 'Este job foi cancelado: não dá para criar trabalho sem cobrança.';
  end if;
  if v_src.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job foi desfeita: não dá para criar trabalho sem cobrança.';
  end if;
  if v_raiz.cancelado_em is not null then
    raise exception 'O job original foi cancelado: não dá para criar trabalho sem cobrança a partir dele.';
  end if;
  if v_raiz.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação do job original foi desfeita: não dá para criar trabalho sem cobrança a partir dele.';
  end if;
  if v_raiz.numero is null then
    raise exception 'Este job ainda não tem número: não dá para criar trabalho sem cobrança.';
  end if;
  select o.numero into v_raiz_numero from public.orcamentos o where o.id = v_raiz.orcamento_id;
  if v_raiz_numero is null then
    raise exception 'O orçamento deste job é antigo e não tem número: não dá para criar trabalho sem cobrança a partir dele.';
  end if;

  -- 4. Serviços (R7): os aprovados do job (a cópia congelada; job importado sem cópia: os da opção aprovada), mais os
  -- ligados aos marcados.
  if v_src.orcamento_aprovado ? 'itens_aprovados' and jsonb_typeof(v_src.orcamento_aprovado -> 'itens_aprovados') = 'array' then
    select coalesce(array_agg(x::uuid), '{}') into v_validos
    from jsonb_array_elements_text(v_src.orcamento_aprovado -> 'itens_aprovados') as x;
  else
    select coalesce(array_agg(i.id), '{}') into v_validos from public.orcamento_itens i where i.opcao_id = v_src.opcao_id;
  end if;
  if not (v_escolhidos <@ v_validos) then
    raise exception 'Um dos serviços marcados não faz parte deste job.';
  end if;
  select count(*) into v_qtd from public.orcamento_itens i where i.id = any (v_escolhidos);
  if v_qtd <> cardinality(v_escolhidos) then
    raise exception 'Um dos serviços marcados não existe mais no orçamento do job.';
  end if;
  loop
    select array_agg(distinct i.id) into v_novos
    from public.orcamento_itens i
    where i.id = any (v_validos)
      and (i.id = any (v_escolhidos)
           or i.item_origem_de_id = any (v_escolhidos)
           or i.id in (select x.item_origem_de_id from public.orcamento_itens x where x.id = any (v_escolhidos))
           or i.dupla_grupo in (
             select x.dupla_grupo from public.orcamento_itens x where x.id = any (v_escolhidos) and x.dupla_grupo is not null
           ));
    exit when cardinality(v_novos) = cardinality(v_escolhidos);
    v_escolhidos := v_novos;
  end loop;

  perform set_config('app.contexto', format('trabalho sem cobrança: job %s', v_raiz.numero), true);

  -- 5. Orçamento interno (R2, R4, R9): número do orçamento do original, valor zero, sem mínimo, sem condição de
  -- pagamento, nunca enviado. O gatilho de numeração só dá número quando ele vem vazio.
  insert into public.orcamentos (
    numero, job_original_id, cliente_id, solicitante_id, solicitante_nome, consultor_id, coordenador_id, canal, moeda,
    mesmo_servico_e_par, com_opcoes, opcoes_mesmos_arquivos, valor_por_arquivo, urgente, urgencia_pct,
    dispensa_minimo, total_manual, documento_fiscal, prazo_tipo, previa
  ) values (
    v_raiz_numero, v_raiz.id, v_src_orc.cliente_id, v_src_orc.solicitante_id, v_src_orc.solicitante_nome,
    v_src_orc.consultor_id, v_src_orc.coordenador_id, v_src_orc.canal, 'BRL',
    v_src_orc.mesmo_servico_e_par, false, true, v_src_orc.valor_por_arquivo, false, 0,
    true, 0, 'sem', v_src_orc.prazo_tipo, false
  )
  returning * into v_orc;

  insert into public.orcamento_opcoes (orcamento_id, moeda, numero, total_sistema)
  values (v_orc.id, 'BRL', 1, 0)
  returning id into v_opcao_id;

  -- 6. Ids novos para tudo o que se copia (itens, destinos, intérpretes, arquivos, extras, eventos e páginas previstas)
  select jsonb_object_agg(t.id::text, gen_random_uuid()::text) into v_mapa
  from (
    select i.id from public.orcamento_itens i where i.id = any (v_escolhidos)
    union all select d.id from public.orcamento_item_destinos d where d.item_id = any (v_escolhidos)
    union all select pr.id from public.orcamento_destino_profissionais pr
      join public.orcamento_item_destinos d on d.id = pr.destino_id where d.item_id = any (v_escolhidos)
    union all select a.id from public.orcamento_item_arquivos a where a.item_id = any (v_escolhidos)
    union all select x.id from public.orcamento_item_extras x where x.item_id = any (v_escolhidos)
    union all select ev.id from public.orcamento_item_eventos ev where ev.item_id = any (v_escolhidos)
    union all select pp.id from public.orcamento_item_paginas_previstas pp where pp.item_id = any (v_escolhidos)
  ) t;

  -- Cada tabela é copiada linha a linha (jsonb_populate_record: coluna nova no futuro entra sem mexer aqui), trocando
  -- só o que muda: ids, moeda, ordem, preço ao cliente (sai) e datas de criação.
  with todos as (
    select i.*, op.numero as op_numero,
           lag(i.id) over (partition by i.opcao_id order by i.ordem, i.id) as anterior_id
    from public.orcamento_itens i
    join public.orcamento_opcoes op on op.id = i.opcao_id
    where op.orcamento_id = v_src_orc.id
  ), esc as (
    select t.*, row_number() over (order by t.op_numero, t.ordem, t.id) - 1 as nova_ordem
    from todos t where t.id = any (v_escolhidos)
  )
  insert into public.orcamento_itens
  select (jsonb_populate_record(null::public.orcamento_itens, to_jsonb(e) || jsonb_build_object(
    'id', v_mapa ->> e.id::text,
    'opcao_id', v_opcao_id,
    'moeda', 'BRL',
    'ordem', e.nova_ordem,
    'item_origem_de_id', v_mapa ->> e.item_origem_de_id::text,
    'preco_sugerido', null,
    'formatacao_preco_unitario', null,
    'mesmo_arquivo_anterior', coalesce(e.mesmo_arquivo_anterior and e.anterior_id = any (v_escolhidos), false),
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from esc e;

  insert into public.orcamento_item_destinos
  select (jsonb_populate_record(null::public.orcamento_item_destinos, to_jsonb(d) || jsonb_build_object(
    'id', v_mapa ->> d.id::text,
    'item_id', v_mapa ->> d.item_id::text,
    'moeda', 'BRL',
    'preco_unitario', null,
    'preco_video', null,
    'preco_legenda_minuto', null,
    'acrescimo_pct', null,
    'valor_cliente_manual', null,
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from public.orcamento_item_destinos d
  where d.item_id = any (v_escolhidos);

  insert into public.orcamento_destino_profissionais
  select (jsonb_populate_record(null::public.orcamento_destino_profissionais, to_jsonb(pr) || jsonb_build_object(
    'id', v_mapa ->> pr.id::text,
    'destino_id', v_mapa ->> pr.destino_id::text,
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from public.orcamento_destino_profissionais pr
  join public.orcamento_item_destinos d on d.id = pr.destino_id
  where d.item_id = any (v_escolhidos);

  insert into public.orcamento_item_arquivos
  select (jsonb_populate_record(null::public.orcamento_item_arquivos, to_jsonb(a) || jsonb_build_object(
    'id', v_mapa ->> a.id::text,
    'item_id', v_mapa ->> a.item_id::text,
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from public.orcamento_item_arquivos a
  where a.item_id = any (v_escolhidos);

  insert into public.orcamento_item_extras
  select (jsonb_populate_record(null::public.orcamento_item_extras, to_jsonb(x) || jsonb_build_object(
    'id', v_mapa ->> x.id::text,
    'item_id', v_mapa ->> x.item_id::text,
    'moeda', 'BRL',
    'valor', null,
    'acrescimo_pct', null,
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from public.orcamento_item_extras x
  where x.item_id = any (v_escolhidos);

  insert into public.orcamento_item_eventos
  select (jsonb_populate_record(null::public.orcamento_item_eventos, to_jsonb(ev) || jsonb_build_object(
    'id', v_mapa ->> ev.id::text,
    'item_id', v_mapa ->> ev.item_id::text,
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from public.orcamento_item_eventos ev
  where ev.item_id = any (v_escolhidos);

  insert into public.orcamento_item_paginas_previstas
  select (jsonb_populate_record(null::public.orcamento_item_paginas_previstas, to_jsonb(pp) || jsonb_build_object(
    'id', v_mapa ->> pp.id::text,
    'item_id', v_mapa ->> pp.item_id::text,
    'criado_em', now(),
    'atualizado_em', now()
  ))).*
  from public.orcamento_item_paginas_previstas pp
  where pp.item_id = any (v_escolhidos);

  return jsonb_build_object(
    'orcamento_id', v_orc.id,
    'numero', v_orc.numero,
    'atualizado_em', v_orc.atualizado_em,
    'job_original_id', v_raiz.id,
    'itens', cardinality(v_escolhidos)
  );
end $$;

comment on function public.criar_orcamento_sem_cobranca(uuid, uuid[], timestamptz) is
  'T-120 B (R1 a R4, R6, R7): cria o orçamento interno do trabalho sem cobrança a partir de um job ativo (ligado à raiz), com '
  'os serviços marcados e os ligados a eles (destinos, arquivos, extras, eventos e fornecedor da cotação), SEM preço ao '
  'cliente, em reais, com o número do orçamento do job original (nenhum contador anda), sem mínimo e nunca enviado. A '
  'aprovação é a normal (aprovar_orcamento, valor 0). Coordenação e comercial; recusa job cancelado, desfeito ou sem '
  'número. Devolve { orcamento_id, numero, atualizado_em, job_original_id, itens }. Tudo ou nada.';

revoke all on function public.criar_orcamento_sem_cobranca(uuid, uuid[], timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.criar_orcamento_sem_cobranca(uuid, uuid[], timestamptz) to authenticated;

-- 4. aprovar_orcamento (R4, R10) -----------------------------------------------------------------------------------------
-- Mesma função da T-63 (20261206230100), mesma assinatura e permissões; mudam só os pontos do orçamento interno
-- (job_original_id preenchido): valor tem de ser 0; o número é o do job original (proximo_numero não é chamado); o mínimo
-- do cliente não congela; o job nasce ligado. Orçamento comum: exatamente como antes.

create or replace function public.aprovar_orcamento(
  p_orcamento_id uuid,
  p_opcao_id uuid,
  p_etapas jsonb,
  p_prazo jsonb,
  p_valor numeric,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu           uuid := public.pessoa_atual_id();
  v_orc          public.orcamentos;
  v_opcao        public.orcamento_opcoes;
  v_job          public.jobs;
  v_original     public.jobs;
  v_prazo        date;
  v_prazo_hora   time;
  v_prazo_cli    date;
  v_tipo         public.prazo_tipo;
  v_itens        uuid[];
  v_ligados      uuid[];
  v_job_itens    uuid[];
  v_qtd          integer;
  v_distintas    integer;
  v_min          integer;
  v_max          integer;
  v_falta        integer;
  v_so_interp    boolean;
  v_minimo_antes numeric(14,2);
  v_numero       integer;
  v_rotulo       text;
  v_copia        jsonb;
begin
  -- 1. Perfil (R2)
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para aprovar orçamentos.' using errcode = '42501';
  end if;

  -- 2. Formato (nada é gravado antes daqui)
  if p_etapas is null or jsonb_typeof(p_etapas) <> 'array' or p_prazo is null or jsonb_typeof(p_prazo) <> 'object'
     or exists (select 1 from jsonb_array_elements(p_etapas) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Dados inválidos (aprovação).';
  end if;
  begin
    perform count(x.*)
    from jsonb_to_recordset(p_etapas) as x(
      item_id uuid, destino_id uuid, cadeia integer, ordem integer, etapa_cod text, executor_id uuid, prazo date
    );
    v_prazo := nullif(p_prazo ->> 'prazo', '')::date;
    v_prazo_hora := nullif(p_prazo ->> 'prazo_hora', '')::time;
    v_prazo_cli := nullif(p_prazo ->> 'prazo_cliente', '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
                 or numeric_value_out_of_range or invalid_parameter_value then
    raise exception 'Dados inválidos (aprovação).';
  end;
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid, cadeia integer, ordem integer, etapa_cod text)
    where x.item_id is null or x.cadeia is null or x.ordem is null or x.etapa_cod is null
       or x.cadeia not between 1 and 32767
  ) then
    raise exception 'Dados inválidos (aprovação).';
  end if;
  if p_valor is null or p_valor < 0 or p_valor <> round(p_valor, 2) or p_valor >= 1000000000000 then
    raise exception 'Valor aprovado inválido: informe um valor maior ou igual a zero, com até 2 casas.';
  end if;

  -- 3. Trava do orçamento (C2; D10)
  begin
    v_orc := public.orcamento_travar(p_orcamento_id, p_atualizado_em_esperado);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  -- 4. Estado (R3). Não exige "Enviado" nem confere "aguardando fornecedor" (bloqueio da tela, N-32).
  if public.orcamento_tem_job(v_orc.id) then
    raise exception 'Este orçamento já foi aprovado.';
  end if;
  if v_orc.arquivado_em is not null then
    raise exception 'Este orçamento está arquivado. Reabra antes de aprovar.';
  end if;
  if v_orc.consultor_id is null then
    raise exception 'Informe o consultor antes de aprovar.';
  end if;
  -- T-120: trabalho sem cobrança vale R$ 0,00, sempre.
  if v_orc.job_original_id is not null and p_valor <> 0 then
    raise exception 'O trabalho sem cobrança não tem valor: o valor aprovado é R$ 0,00.';
  end if;
  select * into v_opcao from public.orcamento_opcoes where id = p_opcao_id and orcamento_id = v_orc.id;
  if not found then
    raise exception 'Escolha a opção que o cliente aprovou.';
  end if;
  select array_agg(i.id order by i.ordem, i.id) into v_itens from public.orcamento_itens i where i.opcao_id = v_opcao.id;
  if v_itens is null then
    raise exception 'Acrescente pelo menos um serviço antes de aprovar.';
  end if;

  -- 5. Itens aprovados (R5): os da opção; as etapas podem trazer também os ligados a eles ("+ idioma" nos dois
  -- sentidos e a outra etapa da versão dupla), para a resposta da pergunta 1 não exigir migração.
  select array_agg(i.id) into v_ligados
  from public.orcamento_itens i
  join public.orcamento_opcoes o on o.id = i.opcao_id
  where o.orcamento_id = v_orc.id
    and (i.id = any (v_itens)
         or i.item_origem_de_id = any (v_itens)
         or i.id in (select x.item_origem_de_id from public.orcamento_itens x where x.id = any (v_itens))
         or i.dupla_grupo in (
           select x.dupla_grupo from public.orcamento_itens x where x.id = any (v_itens) and x.dupla_grupo is not null
         ));
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid) where not (x.item_id = any (v_ligados))
  ) then
    raise exception 'Etapa de serviço fora da opção aprovada.';
  end if;
  select array_agg(i.id order by i.ordem, i.id) into v_job_itens
  from public.orcamento_itens i
  where i.id = any (v_itens)
     or i.id in (select x.item_id from jsonb_to_recordset(p_etapas) as x(item_id uuid));

  -- 6. Etapas (R6): conferidas, nunca regeneradas aqui (bug 7)
  select count(*), count(distinct x.ordem), min(x.ordem), max(x.ordem)
    into v_qtd, v_distintas, v_min, v_max
  from jsonb_to_recordset(p_etapas) as x(ordem integer);
  if v_qtd > 0 and (v_distintas <> v_qtd or v_min <> 1 or v_max <> v_qtd) then
    raise exception 'A ordem das etapas precisa ser 1, 2, 3… sem pular nem repetir.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(etapa_cod text)
    where not exists (select 1 from public.tipos_etapa t where t.codigo = x.etapa_cod)
  ) then
    raise exception 'Tipo de etapa não encontrado.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_etapas) as x(item_id uuid, destino_id uuid, etapa_cod text)
    join public.tipos_etapa t on t.codigo = x.etapa_cod
    where case
      when t.preparacao then x.destino_id is not null
      when x.destino_id is not null then not exists (
        select 1 from public.orcamento_item_destinos d where d.id = x.destino_id and d.item_id = x.item_id
      )
      else exists (select 1 from public.orcamento_item_destinos d where d.item_id = x.item_id)
    end
  ) then
    raise exception 'Destino da etapa não confere com o serviço.';
  end if;
  select i.ordem + 1 into v_falta
  from public.orcamento_itens i
  where i.id = any (v_job_itens)
    and i.servico not in ('interpretacao', 'apostilamento')
    and not exists (select 1 from jsonb_to_recordset(p_etapas) as x(item_id uuid) where x.item_id = i.id)
  order by i.ordem, i.id
  limit 1;
  if found then
    raise exception 'Faltam as etapas do serviço %.', v_falta;
  end if;

  -- 7. Parte (R7, D3): executor só o fornecedor ativo da cotação do destino da etapa (comercial aprova, não aloca)
  if exists (
    select 1 from jsonb_to_recordset(p_etapas) as x(destino_id uuid, executor_id uuid)
    where x.executor_id is not null
      and not exists (
        select 1 from public.orcamento_item_destinos d join public.pessoas p on p.id = d.fornecedor_id
        where d.id = x.destino_id and d.fornecedor_id = x.executor_id and p.ativo
      )
  ) then
    raise exception 'O executor só pode vir da cotação do fornecedor.';
  end if;

  -- 8. Prazo (R8)
  v_so_interp := not exists (
    select 1 from public.orcamento_itens i where i.id = any (v_job_itens) and i.servico <> 'interpretacao'
  );
  if v_prazo is null and not v_so_interp then
    raise exception 'Informe o prazo do job.';
  end if;
  v_tipo := case
    when v_so_interp then case when v_prazo is not null then 'data'::public.prazo_tipo end
    else v_orc.prazo_tipo
  end;
  if v_prazo_hora is not null and (v_prazo is null or v_tipo is null or v_tipo not in ('fatal', 'data')) then
    raise exception 'O horário do prazo só vale para prazo fatal ou data.';
  end if;

  -- 9. Número do job (fila oficial; erros 55P03 e "já está em uso" sobem como estão). Trabalho sem cobrança (T-120,
  -- R10): usa o número do job original e não chama a fila; o original (comum e ativo) é travado depois do orçamento (C2).
  v_rotulo := coalesce(v_orc.numero::text, v_orc.numero_legado);
  if v_orc.job_original_id is not null then
    v_original := public.job_travar(v_orc.job_original_id);
    if v_original.job_original_id is not null then
      raise exception 'O trabalho sem cobrança se liga ao job original, nunca a outro trabalho sem cobrança.';
    end if;
    if v_original.cancelado_em is not null then
      raise exception 'O job original foi cancelado: não dá para aprovar o trabalho sem cobrança.';
    end if;
    if v_original.aprovacao_desfeita_em is not null or v_original.numero is null then
      raise exception 'A aprovação do job original foi desfeita: não dá para aprovar o trabalho sem cobrança.';
    end if;
    v_numero := v_original.numero;
    perform set_config('app.contexto', format('aprovação sem cobrança: orçamento %s → job %s', v_rotulo, v_numero), true);
  else
    perform set_config('app.contexto', format('aprovação: orçamento %s', v_rotulo), true);
    v_numero := public.proximo_numero('job');
    perform set_config('app.contexto', format('aprovação: orçamento %s → job %s', v_rotulo, v_numero), true);
  end if;

  -- 10. Mínimo do cliente congela (R9), só na mesma moeda (e não no trabalho sem cobrança). Sempre grava: o
  -- atualizado_em do orçamento muda e um formulário aberto em outra tela recebe "alterado por outra pessoa" (R19).
  v_minimo_antes := v_orc.valor_minimo;
  update public.orcamentos o
  set valor_minimo = case
        when o.job_original_id is not null then o.valor_minimo
        else coalesce(o.valor_minimo, case when c.moeda = o.moeda then c.valor_minimo end)
      end,
      atualizado_em = now()
  from public.clientes c
  where c.id = o.cliente_id and o.id = v_orc.id
  returning o.* into v_orc;

  -- 11. Cópia congelada (depois do mínimo) + o que foi aprovado. valor_minimo_antes: o que o desfazer devolve.
  v_copia := public.orcamento_copia(v_orc.id) || jsonb_build_object(
    'opcao_id', v_opcao.id,
    'opcao_numero', v_opcao.numero,
    'itens_aprovados', to_jsonb(v_job_itens),
    'valor', round(p_valor, 2)::text,
    'moeda', v_orc.moeda,
    'aprovado_em', now(),
    'valor_minimo_antes', v_minimo_antes
  );

  -- 12. Job, etapas e uma parte por etapa, na mesma transação (o gatilho adiado da T-60 exige a parte)
  insert into public.jobs (
    orcamento_id, opcao_id, numero, aprovado_por, orcamento_aprovado, prazo_tipo, prazo, prazo_hora, prazo_cliente,
    job_original_id
  ) values (
    v_orc.id, v_opcao.id, v_numero, v_eu, v_copia, v_tipo, v_prazo, v_prazo_hora, v_prazo_cli,
    v_orc.job_original_id
  )
  returning * into v_job;

  insert into public.job_etapas (job_id, item_id, destino_id, cadeia, ordem, etapa_cod, origem)
  select v_job.id, x.item_id, x.destino_id, x.cadeia, x.ordem, x.etapa_cod, 'gerada'
  from jsonb_to_recordset(p_etapas) as x(item_id uuid, destino_id uuid, cadeia integer, ordem integer, etapa_cod text)
  order by x.ordem;

  insert into public.job_etapa_partes (etapa_id, numero, executor_id, prazo)
  select e.id, 1, x.executor_id, x.prazo
  from jsonb_to_recordset(p_etapas) as x(ordem integer, executor_id uuid, prazo date)
  join public.job_etapas e on e.job_id = v_job.id and e.ordem = x.ordem;

  return jsonb_build_object(
    'job_id', v_job.id,
    'numero', v_job.numero,
    'aprovado_em', v_job.aprovado_em,
    'job_atualizado_em', v_job.atualizado_em,
    'orcamento_atualizado_em', v_orc.atualizado_em
  );
end $$;

comment on function public.aprovar_orcamento(uuid, uuid, jsonb, jsonb, numeric, timestamptz) is
  'T-63 R1 a R11 e T-120: cria o job numa transação só (número da fila, etapas conferidas com uma parte cada, executor só '
  'da cotação, prazo do job, cópia congelada com ids, mínimo do cliente congelado). Recusa orçamento com job, arquivado, '
  'sem consultor, opção de outro orçamento ou sem serviço, e etapas que não conferem. Orçamento de trabalho sem '
  'cobrança: valor só 0, número do job original (a fila não anda), sem mínimo, job ligado ao original ativo. '
  'Coordenação e comercial.';

-- 5. desfazer_aprovacao (R10) ----------------------------------------------------------------------------------------------
-- Mesma função da T-84 (20261208180000), mesma assinatura e permissões; acrescenta: o job original com trabalho sem
-- cobrança ativo (não cancelado nem desfeito) não desfaz; o trabalho sem cobrança fica sem número mas NÃO o solta na
-- fila (é do original); o original não solta o número enquanto um ligado cancelado ainda o guarda.

create or replace function public.desfazer_aprovacao(p_job_id uuid, p_atualizado_em_esperado timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu        uuid := public.pessoa_atual_id();
  v_orc_id    uuid;
  v_orc       public.orcamentos;
  v_job       public.jobs;
  v_numero    integer;
  v_liberado  boolean;
  v_atualizado timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para desfazer a aprovação.' using errcode = '42501';
  end if;

  -- Trava orçamento → job (C2): o orçamento do job é lido sem travar e travado primeiro.
  select orcamento_id into v_orc_id from public.jobs where id = p_job_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  begin
    v_orc := public.orcamento_travar(v_orc_id, null);
  exception when lock_not_available then
    raise exception 'O orçamento está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);

  -- Estado (R16). Parte iniciada e não concluída não impede (protótipo; pergunta 3).
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job já foi desfeita.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado.';
  end if;
  if exists (
    select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id and e.desfeita_em is null and p.concluida_em is not null
  ) then
    raise exception 'Este job já tem etapa concluída e não pode voltar para orçamento.';
  end if;

  -- Quem (R15, D5): a coordenação sempre; o comercial só o que aprovou e com a janela "Job criado" aberta.
  if not public.eh_coordenacao()
     and (v_job.aprovado_por is distinct from v_eu or (v_job.arquivos_renomeados and v_job.pasta_transferida)) then
    raise exception 'Só a coordenação pode desfazer esta aprovação.' using errcode = '42501';
  end if;

  -- T-84 R12: lançamento em vigor impede.
  if exists (select 1 from public.recebimentos r where r.job_id = v_job.id and r.estornado_em is null)
     or exists (
       select 1 from public.documento_fiscal_jobs v
       join public.documentos_fiscais d on d.id = v.documento_fiscal_id
       where v.job_id = v_job.id and d.estornado_em is null
     )
     or exists (
       select 1 from public.custos c
       join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id
       where c.job_id = v_job.id and pg.estornado_em is null
     ) then
    raise exception 'Este job já tem lançamento financeiro: estorne antes de desfazer a aprovação.';
  end if;

  -- T-120 R10: o número do original não pode voltar para a fila com trabalho sem cobrança ativo ligado a ele.
  if exists (
    select 1 from public.jobs l
    where l.job_original_id = v_job.id and l.aprovacao_desfeita_em is null and l.cancelado_em is null
  ) then
    raise exception 'Este job tem trabalho sem cobrança ligado. Desfaça primeiro o trabalho sem cobrança.';
  end if;

  v_numero := v_job.numero;
  perform set_config('app.contexto', format('aprovação desfeita: job %s', v_numero), true);

  update public.jobs
  set aprovacao_desfeita_em = now(), aprovacao_desfeita_por = v_eu, numero = null
  where id = v_job.id;
  update public.job_etapas
  set desfeita_em = now(), desfeita_por = v_eu
  where job_id = v_job.id and desfeita_em is null;

  -- Mínimo de volta (R9): o valor de antes da aprovação, guardado na cópia. Job importado sem cópia: não mexe.
  update public.orcamentos
  set valor_minimo = case
        when v_job.orcamento_aprovado ? 'valor_minimo_antes'
          then (v_job.orcamento_aprovado ->> 'valor_minimo_antes')::numeric
        else valor_minimo
      end,
      atualizado_em = now()
  where id = v_orc.id
  returning atualizado_em into v_atualizado;

  -- O número volta à fila só se era deste job: o trabalho sem cobrança usa o do original, e o original não o solta
  -- enquanto um ligado (cancelado) ainda o guarda.
  v_liberado := v_numero is not null
    and v_job.job_original_id is null
    and not exists (select 1 from public.jobs l where l.job_original_id = v_job.id and l.numero is not distinct from v_numero)
    and public.liberar_numero('job', v_numero, 'aprovação desfeita');

  return jsonb_build_object(
    'orcamento_id', v_orc.id,
    'orcamento_atualizado_em', v_atualizado,
    'numero_liberado', case when v_liberado then v_numero end
  );
end $$;

comment on function public.desfazer_aprovacao(uuid, timestamptz) is
  'T-63 R14 a R16, T-84 R12 e T-120 R10: marca o job e todas as etapas como desfeitos (nada se apaga), solta o número para a '
  'fila, volta o mínimo e devolve a edição do orçamento. Recusa job desfeito, cancelado, liberado, com parte concluída, com '
  'recebimento, nota em vigor ou custo pago, e o original com trabalho sem cobrança ativo ligado. O trabalho sem cobrança '
  'fica sem número e não o solta (é do original). Coordenação sempre; comercial só o job que aprovou, com a janela '
  '"Job criado" aberta.';

-- 6. Valor zero nunca vira nota, pendência de faturamento nem recebimento (R5) -----------------------------------------------
-- registrar_emissao já recusava ("Este job não tem valor a faturar."); registrar_pendencia e registrar_recebimentos aceitavam.
-- O gatilho fecha as três tabelas na origem (só inclusão: estorno e leitura seguem como são). O valor é o da cópia congelada
-- (o mesmo que faturamento_job lê); job importado sem valor na cópia não é afetado. Custo de fornecedor NÃO entra aqui (R8).

create function public.financeiro_sem_valor_recusa() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_valor text;
begin
  select j.orcamento_aprovado ->> 'valor' into v_valor from public.jobs j where j.id = new.job_id;
  if v_valor ~ '^[0-9]+(\.[0-9]+)?$' and v_valor::numeric = 0 then
    raise exception 'Este job é de valor zero (sem cobrança): não tem nota, pendência de faturamento nem recebimento.';
  end if;
  return new;
end $$;

comment on function public.financeiro_sem_valor_recusa() is
  'T-120 B (interna): recusa nota (vínculo com o job), pendência de faturamento e recebimento em job de valor zero.';

create trigger recebimentos_sem_valor before insert on public.recebimentos
for each row execute function public.financeiro_sem_valor_recusa();
create trigger pendencias_faturamento_sem_valor before insert on public.pendencias_faturamento
for each row execute function public.financeiro_sem_valor_recusa();
create trigger documento_fiscal_jobs_sem_valor before insert on public.documento_fiscal_jobs
for each row execute function public.financeiro_sem_valor_recusa();

revoke all on function public.financeiro_sem_valor_recusa() from public, anon, authenticated, service_role;
