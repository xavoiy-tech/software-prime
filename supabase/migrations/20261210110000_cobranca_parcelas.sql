-- T-83 (N-51, parte B2) — Parcelas do job e base do vencimento, com as regras provisórias do replanejamento de 09/12
-- (gestao/tarefas/T-83.md §12.1, §12.4 e §15; DD1 a DD4). Regras: AGENTS.md (regras 3, 5 e 7), docs/07, docs/14 §8.
--
-- Só acrescenta (a versão publicada, que não conhece nada disto, continua funcionando):
--   enum base_vencimento                 'entrega' (liberação do job) ou 'nota' (emissão da nota).
--   clientes.vencimento_base             padrão 'entrega' (P-01); todas as linhas atuais ficam 'entrega'.
--   jobs.vencimento_base                 nulo = segue o cliente (P-02); grava só salvar_cobranca_job.
--   condicoes_pagamento.parcelas_dias    prazos de cada parcela ("30/60" = {30,60}); nulo = parcela única.
--   condição "30/60/90"                  nova, logo depois de "30/60" (as seguintes andam uma posição na ordem).
--   job_parcelas                         parcelas gravadas no job (ajustadas, ou congeladas na primeira nota).
--   documento_fiscal_jobs.parcela_id     nulo = nota única (cobre o job inteiro); preenchido = nota daquela parcela.
--   salvar_cobranca_job                  grava a base e as parcelas do job (coordenação, comercial e financeiro).
--   registrar_emissao                    recriada com p_parcela_numero (nota de uma parcela).
--   internas                             job_cobranca, job_parcelas_efetivas, job_parcelas_congelar.
-- Nenhuma linha existente é apagada ou reescrita, exceto a `ordem` das condições prontas (dado de referência).
-- `d3060.dias` continua 30 (a 1ª parcela): o código de hoje segue certo até a parte B3 ligar as parcelas.
--
-- Espelho do domínio (src/domain/parcelas.ts; mudar um exige mudar o outro):
--   dividirEmParcelas  → job_parcelas_efetivas: centavos inteiros, divisão para baixo, o resto na última (P-05);
--                        total menor que o número de parcelas = uma só; total zero = nenhuma.
--   podeTerParcelas    → modo "nota" (condição sem modo conta como nota, como condicaoDoJob), valor > 0, cliente que
--                        não é pessoa física (P-06, P-43).
--   lerParcelas        → salvar_cobranca_job, com as mesmas frases (MSG_PARCELAS e msgSomaDasParcelas).
--   PERFIS_DA_COBRANCA → salvar_cobranca_job (P-07).
-- O banco NÃO calcula vencimento (não conhece os feriados nacionais, que vivem em diasUteis.ts): a nota grava o
-- vencimento que a tela manda (calculado pelo domínio), como hoje.
--
-- Tudo em reais (T-140): job_parcelas nasce com a trava job_parcelas_somente_reais.

-- 1. Base do vencimento ---------------------------------------------------------------------------------------------------

create type public.base_vencimento as enum ('entrega', 'nota');

-- Gravação: o grant de tabela e as políticas de clientes que já existem (coordenação, comercial e financeiro).
-- salvar_cliente não lista a coluna, então não a apaga.
alter table public.clientes
  add column vencimento_base public.base_vencimento not null default 'entrega';

comment on column public.clientes.vencimento_base is
  'T-83 B2 (P-01): de onde conta o vencimento do cliente: entrega (liberação do job, padrão) ou nota (emissão).';

-- Sem grant novo (jobs só tem select para authenticated): grava só salvar_cobranca_job.
alter table public.jobs
  add column vencimento_base public.base_vencimento;

comment on column public.jobs.vencimento_base is
  'T-83 B2 (P-02): base do vencimento ajustada no job; nulo = segue a marca atual do cliente.';

-- 2. Prazos das parcelas na condição de pagamento ------------------------------------------------------------------------
-- Nulo ou de 2 a 12 prazos, inteiros de 0 a 9999 (MAX_DIAS_DA_PARCELA), crescentes. O check é escrito por extenso
-- (sem função auxiliar): função num check exige execute de quem grava a tabela, e a coordenação grava esta.

alter table public.condicoes_pagamento
  add column parcelas_dias integer[],
  add constraint condicoes_pagamento_parcelas_dias check (
    parcelas_dias is null or (
      array_ndims(parcelas_dias) = 1 and array_lower(parcelas_dias, 1) = 1
      and cardinality(parcelas_dias) between 2 and 12
      and array_position(parcelas_dias, null) is null
      and 0 <= all (parcelas_dias) and 9999 >= all (parcelas_dias)
      and coalesce(parcelas_dias[1] < parcelas_dias[2], true)
      and coalesce(parcelas_dias[2] < parcelas_dias[3], true)
      and coalesce(parcelas_dias[3] < parcelas_dias[4], true)
      and coalesce(parcelas_dias[4] < parcelas_dias[5], true)
      and coalesce(parcelas_dias[5] < parcelas_dias[6], true)
      and coalesce(parcelas_dias[6] < parcelas_dias[7], true)
      and coalesce(parcelas_dias[7] < parcelas_dias[8], true)
      and coalesce(parcelas_dias[8] < parcelas_dias[9], true)
      and coalesce(parcelas_dias[9] < parcelas_dias[10], true)
      and coalesce(parcelas_dias[10] < parcelas_dias[11], true)
      and coalesce(parcelas_dias[11] < parcelas_dias[12], true)
    )
  );

comment on column public.condicoes_pagamento.parcelas_dias is
  'T-83 B2 (P-05): prazo de cada parcela, em dias ("30/60" = {30,60}); nulo = parcela única com os dias da condição.';
comment on table public.condicoes_pagamento is
  'Condições de pagamento do cliente (CPG do protótipo). "30/60" e "30/60/90" ficam com dias = 30 (a 1ª parcela) e '
  'os prazos de cada parcela em parcelas_dias (T-83 B2).';

update public.condicoes_pagamento set parcelas_dias = '{30,60}' where codigo = 'd3060';

-- "30/60/90" logo depois de "30/60": as seguintes andam uma posição.
update public.condicoes_pagamento
set ordem = ordem + 1
where ordem > (select c.ordem from public.condicoes_pagamento c where c.codigo = 'd3060');

insert into public.condicoes_pagamento (codigo, nome, modo, dias, fora_o_mes, ordem, parcelas_dias)
select 'd306090', '30/60/90 dias após a entrega do serviço', 'nota', 30, false, c.ordem + 1, '{30,60,90}'
from public.condicoes_pagamento c where c.codigo = 'd3060';

-- 3. job_parcelas ---------------------------------------------------------------------------------------------------------
-- Parcelas gravadas no job: ajustadas na janela "Financeiro do job" (salvar_cobranca_job) ou congeladas na primeira nota
-- (registrar_emissao). Não se apagam: trocar = marcar as vigentes como substituídas e gravar as novas.

create table public.job_parcelas (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.jobs (id) on delete restrict,
  numero          smallint not null,
  dias            integer not null,
  valor           numeric(14,2) not null,
  moeda           public.moeda not null default 'BRL',
  substituida_em  timestamptz,
  substituida_por uuid references public.pessoas (id) on delete restrict,
  criado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint job_parcelas_id_job unique (id, job_id),
  constraint job_parcelas_numero check (numero between 1 and 12),
  constraint job_parcelas_dias check (dias between 0 and 9999),
  constraint job_parcelas_valor check (valor > 0),
  constraint job_parcelas_somente_reais check (moeda = 'BRL'),
  constraint job_parcelas_substituicao check (
    (substituida_em is null and substituida_por is null) or (substituida_em is not null and substituida_por is not null)
  )
);

comment on table public.job_parcelas is
  'T-83 B2: parcelas do job (valores livres; a soma é o valor do job). Sem parcela vigente, valem as da condição de '
  'pagamento da cópia congelada (job_parcelas_efetivas). Não se apaga nem se edita: trocar = substituir.';
comment on column public.job_parcelas.dias is 'Dias corridos a partir da data-base do vencimento (entrega ou nota).';

create unique index job_parcelas_vigentes on public.job_parcelas (job_id, numero) where substituida_em is null;
create index job_parcelas_job on public.job_parcelas (job_id);

create trigger job_parcelas_atualizado_em before update on public.job_parcelas
for each row execute function public.tocar_atualizado_em();

-- Só a substituição muda, de vazio para preenchido; substituída não muda mais.
create function public.job_parcelas_protege() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.substituida_em is not null then
    raise exception 'Esta parcela já foi substituída.';
  end if;
  if (to_jsonb(old) - array['substituida_em', 'substituida_por', 'atualizado_em'])
     is distinct from (to_jsonb(new) - array['substituida_em', 'substituida_por', 'atualizado_em']) then
    raise exception 'Parcela registrada não se altera: grave as parcelas de novo.';
  end if;
  return new;
end $$;

create trigger job_parcelas_protege before update on public.job_parcelas
for each row execute function public.job_parcelas_protege();

-- 4. Nota de uma parcela ------------------------------------------------------------------------------------------------
-- Nula = nota única. A FK composta garante que a parcela é do mesmo job do vínculo (nula não confere). O gatilho
-- documento_fiscal_jobs_valida continua recusando qualquer alteração do vínculo.

alter table public.documento_fiscal_jobs
  add column parcela_id uuid,
  add constraint documento_fiscal_jobs_parcela foreign key (parcela_id, job_id)
    references public.job_parcelas (id, job_id) on delete restrict;

comment on column public.documento_fiscal_jobs.parcela_id is
  'T-83 B2: nulo = nota única (cobre o job inteiro, todas as parcelas); preenchido = nota daquela parcela.';

create index documento_fiscal_jobs_parcela on public.documento_fiscal_jobs (parcela_id);

-- 5. Internas: a cobrança do job e as parcelas que valem ------------------------------------------------------------------

-- O que a cobrança lê da cópia congelada do job: valor, modo e dias da condição, prazos das parcelas e se o cliente é
-- pessoa física. Job sem cópia: nenhuma linha (quem precisa recusar chama financeiro_job antes).
create function public.job_cobranca(p_job_id uuid)
returns table (
  cc_valor numeric, cc_modo public.modo_cobranca, cc_dias integer, cc_parcelas_dias integer[], cc_pessoa_fisica boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    case when (j.orcamento_aprovado ->> 'valor') ~ '^[0-9]+(\.[0-9]+)?$'
      then round((j.orcamento_aprovado ->> 'valor')::numeric, 2) end,
    coalesce(c.modo, 'nota'),  -- sem condição conta como nota por job (condicaoDoJob, recebimentos.ts)
    coalesce(
      case when (j.orcamento_aprovado #>> '{orcamento,condicao_dias}') ~ '^[0-9]{1,4}$'
        then (j.orcamento_aprovado #>> '{orcamento,condicao_dias}')::integer end,
      c.dias),
    c.parcelas_dias,
    (j.orcamento_aprovado #>> '{cliente,tipo}') is not distinct from 'pf'
  from public.jobs j
  left join public.condicoes_pagamento c on c.codigo = j.orcamento_aprovado #>> '{orcamento,condicao_pagamento}'
  where j.id = p_job_id and j.orcamento_aprovado is not null
$$;

comment on function public.job_cobranca(uuid) is
  'T-83 B2 (interna): valor, modo e dias da condição, prazos das parcelas e se o cliente é pessoa física, da cópia '
  'congelada do job. Sem cópia: nenhuma linha.';

-- Parcelas que valem para o job (P-05): as vigentes de job_parcelas; sem elas, as da condição, divididas igual em
-- centavos com o resto na última (espelho de dividirEmParcelas e parcelasPadrao); senão parcela única com o valor do
-- job. Trabalho sem cobrança (valor zero ou sem valor): nenhuma. parcela_id só nas gravadas.
create function public.job_parcelas_efetivas(p_job_id uuid)
returns table (numero smallint, dias integer, valor numeric(14,2), parcela_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with gravadas as (
    select p.numero, p.dias, p.valor, p.id
    from public.job_parcelas p
    where p.job_id = p_job_id and p.substituida_em is null
  ),
  base as (
    select
      (round(c.cc_valor * 100))::bigint as centavos,
      coalesce(cardinality(c.cc_parcelas_dias), 0) as n,
      c.cc_parcelas_dias as prazos,
      coalesce(c.cc_dias, 0) as dias_unica,
      (c.cc_modo = 'nota' and not c.cc_pessoa_fisica) as pode
    from public.job_cobranca(p_job_id) c
    where not exists (select 1 from gravadas) and c.cc_valor > 0
  ),
  divide as (
    select b.*, (b.pode and b.n >= 2 and b.centavos >= b.n) as em_parcelas from base b
  )
  select g.numero, g.dias, g.valor, g.id from gravadas g
  union all
  select i::smallint, d.prazos[i],
    ((d.centavos / d.n + case when i = d.n then d.centavos % d.n else 0 end)::numeric / 100)::numeric(14,2), null
  from divide d, generate_series(1, d.n) as i
  where d.em_parcelas
  union all
  select 1::smallint, d.dias_unica, (d.centavos::numeric / 100)::numeric(14,2), null
  from divide d
  where not d.em_parcelas
  order by 1
$$;

comment on function public.job_parcelas_efetivas(uuid) is
  'T-83 B2 (interna; P-05): parcelas do job: as gravadas vigentes; sem elas, as da condição da cópia congelada '
  '(divisão igual em centavos, o resto na última, igual a dividirEmParcelas); senão parcela única. Valor zero: nenhuma.';

-- Na primeira nota de um job com 2 ou mais parcelas, as que vêm da condição passam a ser gravadas (mudar a condição
-- depois não mexe na nota já emitida). Já gravadas, ou parcela única: nada. Devolve quantas gravou.
create function public.job_parcelas_congelar(p_job_id uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_n integer;
begin
  if exists (select 1 from public.job_parcelas p where p.job_id = p_job_id and p.substituida_em is null) then
    return 0;
  end if;
  select count(*) into v_n from public.job_parcelas_efetivas(p_job_id);
  if v_n < 2 then
    return 0;
  end if;
  insert into public.job_parcelas (job_id, numero, dias, valor, moeda)
  select p_job_id, e.numero, e.dias, e.valor, 'BRL' from public.job_parcelas_efetivas(p_job_id) e;
  return v_n;
end $$;

comment on function public.job_parcelas_congelar(uuid) is
  'T-83 B2 (interna): sem parcela gravada e com 2 ou mais efetivas, grava as da condição em job_parcelas.';

-- 6. salvar_cobranca_job ------------------------------------------------------------------------------------------------
-- Estado completo da cobrança do job: p_vencimento_base nulo = segue o cliente; p_parcelas nulo ou [] = padrão da
-- condição. p_parcelas: [{ "dias": 30, "valor": "1000.00" }, ...] na ordem das parcelas (o número sai da posição,
-- como em lerParcelas); valor como texto decimal (ou número JSON), até 2 casas.
-- Quem pode (P-07, PERFIS_DA_COBRANCA): coordenação, comercial e financeiro; só sem nota em vigor.

create function public.salvar_cobranca_job(
  p_job_id          uuid,
  p_vencimento_base public.base_vencimento,
  p_parcelas        jsonb
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_job     public.jobs;
  v_c       record;
  v_total   bigint;
  v_item    jsonb;
  v_pos     bigint;
  v_dias_t  text;
  v_valor_t text;
  v_dias    integer;
  v_valor   numeric;
  v_ant     integer;
  v_soma    numeric := 0;
  v_novas   jsonb := '[]';
  v_atuais  jsonb;
  v_qtd     integer;
  v_trocou  boolean := false;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para mudar a cobrança do job.' using errcode = '42501';
  end if;
  if p_job_id is null then
    raise exception 'Job não encontrado.';
  end if;
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  perform 1 from public.financeiro_job(p_job_id);   -- recusa job sem a cópia congelada
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = p_job_id and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida: estorne a nota antes de mudar a cobrança.';
  end if;

  -- Parcelas (espelho de lerParcelas, mesma ordem das conferências e as mesmas frases).
  if p_parcelas is not null and jsonb_typeof(p_parcelas) not in ('array', 'null') then
    raise exception 'Informe as parcelas numa lista.';
  end if;
  v_qtd := case when jsonb_typeof(p_parcelas) = 'array' then jsonb_array_length(p_parcelas) else 0 end;
  if v_qtd > 0 then
    select * into v_c from public.job_cobranca(p_job_id);
    v_total := round(coalesce(v_c.cc_valor, 0) * 100)::bigint;
    if v_total <= 0 then
      raise exception 'Trabalho sem cobrança não tem parcelas.';
    end if;
    if v_c.cc_modo <> 'nota' or v_c.cc_pessoa_fisica then
      raise exception 'Parcelas só valem para nota por job.';
    end if;
    if v_qtd > 12 then
      raise exception 'No máximo 12 parcelas.';
    end if;
    for v_item, v_pos in select e.valor, e.ordem from jsonb_array_elements(p_parcelas) with ordinality as e(valor, ordem) loop
      v_dias_t := btrim(coalesce(case when jsonb_typeof(v_item) = 'object' then v_item ->> 'dias' end, ''));
      v_valor_t := btrim(coalesce(case when jsonb_typeof(v_item) = 'object' then v_item ->> 'valor' end, ''));
      if v_dias_t !~ '^[0-9]+$' then
        raise exception 'Informe os dias de cada parcela.';
      end if;
      if length(ltrim(v_dias_t, '0')) > 4 then
        raise exception 'Os dias de cada parcela vão até 9999.';
      end if;
      v_dias := v_dias_t::integer;
      if v_ant is not null and v_dias <= v_ant then
        raise exception 'Os dias das parcelas precisam ser crescentes.';
      end if;
      v_ant := v_dias;
      if v_valor_t = '' then
        raise exception 'Informe o valor de cada parcela.';
      end if;
      if v_valor_t ~ '^-' then
        raise exception 'O valor de cada parcela precisa ser maior que zero.';
      end if;
      if v_valor_t ~ '^[0-9]+\.[0-9]{3,}$' then
        raise exception 'Use no máximo 2 casas decimais no valor de cada parcela.';
      end if;
      if v_valor_t !~ '^[0-9]+(\.[0-9]{1,2})?$' then
        raise exception 'O valor de cada parcela é inválido.';
      end if;
      if length(split_part(ltrim(v_valor_t, '0'), '.', 1)) > 12 then
        raise exception 'O valor de cada parcela é grande demais.';
      end if;
      v_valor := round(v_valor_t::numeric, 2);
      if v_valor <= 0 then
        raise exception 'O valor de cada parcela precisa ser maior que zero.';
      end if;
      v_soma := v_soma + v_valor;
      v_novas := v_novas || jsonb_build_object('numero', v_pos, 'dias', v_dias, 'valor', v_valor);
    end loop;
    if round(v_soma * 100)::bigint <> v_total then
      raise exception 'A soma das parcelas (%) precisa ser igual ao valor do job (%).',
        'R$ ' || translate(to_char(v_soma, 'FM999,999,999,999,990.00'), ',.', '.,'),
        'R$ ' || translate(to_char(v_total::numeric / 100, 'FM999,999,999,999,990.00'), ',.', '.,');
    end if;
  end if;

  perform set_config('app.contexto', format('cobrança do job %s', coalesce(v_job.numero::text, '?')), true);

  -- Troca as parcelas só se mudaram (gravar o mesmo não substitui nada).
  select coalesce(jsonb_agg(jsonb_build_object('numero', p.numero, 'dias', p.dias, 'valor', p.valor) order by p.numero), '[]')
    into v_atuais
  from public.job_parcelas p where p.job_id = p_job_id and p.substituida_em is null;
  if v_atuais is distinct from v_novas then
    update public.job_parcelas set substituida_em = now(), substituida_por = v_eu
    where job_id = p_job_id and substituida_em is null;
    insert into public.job_parcelas (job_id, numero, dias, valor, moeda)
    select p_job_id, (x ->> 'numero')::smallint, (x ->> 'dias')::integer, (x ->> 'valor')::numeric, 'BRL'
    from jsonb_array_elements(v_novas) as x;
    v_trocou := true;
  end if;
  if v_job.vencimento_base is distinct from p_vencimento_base then
    update public.jobs set vencimento_base = p_vencimento_base where id = p_job_id;
  end if;

  return jsonb_build_object(
    'job_id', p_job_id,
    'vencimento_base', p_vencimento_base,
    'parcelas_trocadas', v_trocou,
    'parcelas', coalesce((
      select jsonb_agg(jsonb_build_object('numero', e.numero, 'dias', e.dias, 'valor', e.valor, 'parcela_id', e.parcela_id)
        order by e.numero)
      from public.job_parcelas_efetivas(p_job_id) e
    ), '[]')
  );
end $$;

comment on function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb) is
  'T-83 B2 (P-02, P-05 a P-07): grava a base do vencimento do job (nula = segue o cliente) e as parcelas (nulas ou [] '
  '= padrão da condição). Coordenação, comercial e financeiro; só sem nota em vigor. Parcelas: só nota por job, valor '
  '> 0, não pessoa física, 1 a 12, dias inteiros crescentes, valor > 0 com 2 casas, soma = valor do job. Substitui as '
  'vigentes (nada se apaga). Devolve {job_id, vencimento_base, parcelas_trocadas, parcelas}.';

-- 7. registrar_emissao com a parcela ------------------------------------------------------------------------------------
-- Recriada (drop da assinatura de 7 parâmetros) com p_parcela_numero no fim. Tudo o que a versão 20261209120000
-- confere continua igual, na mesma ordem. Mais:
--   sem parcela (nota única): recusa se o job tem qualquer nota em vigor (como antes); job com 2+ parcelas efetivas:
--     congela as parcelas e o vínculo fica com parcela_id nulo (a nota cobre todas);
--   com parcela: um job só; só nota por job com 2+ parcelas; congela; a parcela existe; recusa se há nota única em
--     vigor ou nota em vigor da mesma parcela; nota e vínculo com o valor da parcela.
-- Liga os recebimentos sem nota, marca o aviso "faturar" como lido e avisa o financeiro como antes (P-13).

drop function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text);

create function public.registrar_emissao(
  p_job_ids        uuid[],
  p_tipo           public.tipo_nota,
  p_numero         text,
  p_emissao        date,
  p_vencimento     date default null,
  p_descricao      text default null,
  p_pdf_path       text default null,
  p_parcela_numero smallint default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_ids     uuid[];
  v_id      uuid;
  v_job     public.jobs;
  v_f       record;
  v_numero  text := btrim(coalesce(p_numero, ''));
  v_desc    text := nullif(btrim(coalesce(p_descricao, '')), '');
  v_pdf     text := nullif(btrim(coalesce(p_pdf_path, '')), '');
  v_cliente uuid;
  v_moeda   public.moeda;
  v_total   numeric(14,2) := 0;
  v_nota    public.documentos_fiscais;
  v_parcela public.job_parcelas;
  v_c       record;
  v_ligados integer;
  v_avisos  integer := 0;
  v_texto   text;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para emitir nota fiscal ou invoice.' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_job_ids), 0) = 0 then
    raise exception 'Escolha ao menos um job para a nota.';
  end if;
  if array_position(p_job_ids, null) is not null then
    raise exception 'Job não encontrado.';
  end if;
  if p_tipo is null then
    raise exception 'Escolha se é nota fiscal ou invoice.';
  end if;
  if v_numero = '' then
    raise exception 'Informe o número da nota/fatura';
  end if;
  if p_emissao is null then
    raise exception 'Informe a data de emissão';
  end if;
  if p_vencimento is not null and p_vencimento < p_emissao then
    raise exception 'O vencimento não pode ser anterior à data de emissão.';
  end if;
  if v_pdf is not null and v_pdf !~* '^([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.pdf$' then
    raise exception 'O arquivo da nota precisa ser um PDF.';
  end if;

  -- Sem repetidos e em ordem de id: a mesma ordem de trava de todas as funções do financeiro.
  select coalesce(array_agg(x.id order by x.id), '{}') into v_ids from (select distinct unnest(p_job_ids) as id) x;
  if p_parcela_numero is not null and cardinality(v_ids) > 1 then
    raise exception 'Nota de parcela é de um job só.';
  end if;
  foreach v_id in array v_ids loop
    v_job := public.job_travar(v_id);
    if v_job.aprovacao_desfeita_em is not null then
      raise exception 'Este job não está mais ativo.';
    end if;
    if v_job.cancelado_em is not null then
      raise exception 'Este job foi cancelado.';
    end if;
    perform 1 from public.faturamento_job(v_id);   -- recusa job sem a cópia congelada
  end loop;

  if exists (select 1 from public.pendencias_faturamento p where p.job_id = any (v_ids) and p.resolvida_em is null) then
    raise exception 'Há pendência registrada: clique em “Pendência resolvida” antes de emitir';
  end if;
  select count(distinct f.fj_cliente_id) as n_clientes, count(distinct f.fj_moeda) as n_moedas,
         min(f.fj_cliente_id::text) as um_cliente, min(f.fj_moeda::text) as uma_moeda
    into v_f
  from unnest(v_ids) as i(id), lateral public.faturamento_job(i.id) f;
  if v_f.n_clientes > 1 then
    raise exception 'Jobs de clientes diferentes não entram na mesma nota';
  end if;
  if v_f.n_moedas > 1 then
    raise exception 'Jobs em moedas diferentes não entram na mesma nota';
  end if;
  v_cliente := v_f.um_cliente::uuid;
  v_moeda := v_f.uma_moeda::public.moeda;
  if p_parcela_numero is null and exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = any (v_ids) and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida';
  end if;

  -- R1: o que precisa valer para o job pedir nota.
  foreach v_id in array v_ids loop
    select * into v_f from public.faturamento_job(v_id);
    if v_f.fj_pessoa_fisica then
      raise exception 'Pessoa física não tem emissão de nota fiscal ou invoice.';
    end if;
    if v_f.fj_documento = 'sem' then
      raise exception 'Este job é sem emissão de nota fiscal ou invoice.';
    end if;
    if v_f.fj_valor is null or v_f.fj_valor <= 0 then
      raise exception 'Este job não tem valor a faturar.';
    end if;
    if v_f.fj_documento::text <> (case p_tipo when 'invoice' then 'invoice' else 'nf' end) then
      raise exception 'O tipo da nota não confere com o documento fiscal do job.';
    end if;
    if v_f.fj_antecipado then
      if not exists (select 1 from public.recebimentos r where r.job_id = v_id and r.estornado_em is null) then
        raise exception 'A empresa que paga adiantado só recebe a nota depois do primeiro pagamento.';
      end if;
    elsif (select j.liberado_em from public.jobs j where j.id = v_id) is null then
      raise exception 'Este job ainda não foi liberado ao cliente.';
    end if;
    v_total := v_total + v_f.fj_valor;
  end loop;

  -- Nota de uma parcela (P-09): o job (um só) tem 2+ parcelas; congela as da condição e confere a parcela.
  if p_parcela_numero is not null then
    v_id := v_ids[1];
    select * into v_c from public.job_cobranca(v_id);
    if v_c.cc_modo is distinct from 'nota' or (select count(*) from public.job_parcelas_efetivas(v_id)) < 2 then
      raise exception 'Este job não tem parcelas.';
    end if;
    perform public.job_parcelas_congelar(v_id);
    select * into v_parcela from public.job_parcelas p
    where p.job_id = v_id and p.substituida_em is null and p.numero = p_parcela_numero;
    if v_parcela.id is null then
      raise exception 'Parcela não encontrada.';
    end if;
    if exists (
      select 1 from public.documento_fiscal_jobs v
      join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = v_id and d.estornado_em is null and v.parcela_id is null
    ) then
      raise exception 'Este job já tem nota emitida';
    end if;
    if exists (
      select 1 from public.documento_fiscal_jobs v
      join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.parcela_id = v_parcela.id and d.estornado_em is null
    ) then
      raise exception 'Esta parcela já tem nota emitida.';
    end if;
    v_total := v_parcela.valor;
  end if;

  if exists (select 1 from public.documentos_fiscais d where d.tipo = p_tipo and d.numero = v_numero and d.estornado_em is null) then
    raise exception 'Já existe nota com este número.';
  end if;

  -- Nota única: job com 2+ parcelas tem as parcelas congeladas (mudar a condição depois não mexe nesta nota).
  if p_parcela_numero is null then
    foreach v_id in array v_ids loop
      perform public.job_parcelas_congelar(v_id);
    end loop;
  end if;

  perform set_config('app.contexto', format('faturamento: nota %s emitida', v_numero), true);
  begin
    insert into public.documentos_fiscais (cliente_id, tipo, numero, emissao, vencimento, valor, moeda, descricao, pdf_path)
    values (v_cliente, p_tipo, v_numero, p_emissao, p_vencimento, v_total, v_moeda, v_desc, v_pdf)
    returning * into v_nota;
  exception when unique_violation then
    raise exception 'Já existe nota com este número.';
  end;

  if p_parcela_numero is null then
    insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda)
    select v_nota.id, i.id, f.fj_valor, v_moeda
    from unnest(v_ids) as i(id), lateral public.faturamento_job(i.id) f;
  else
    insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda, parcela_id)
    values (v_nota.id, v_parcela.job_id, v_parcela.valor, v_moeda, v_parcela.id);
  end if;
  if (select sum(v.valor) from public.documento_fiscal_jobs v where v.documento_fiscal_id = v_nota.id) is distinct from v_nota.valor then
    raise exception 'A soma dos jobs não confere com o valor da nota.';
  end if;

  -- R8: o dinheiro que entrou antes da nota passa a apontar para ela.
  update public.recebimentos r set documento_fiscal_id = v_nota.id
  where r.job_id = any (v_ids) and r.documento_fiscal_id is null and r.estornado_em is null;
  get diagnostics v_ligados = row_count;

  -- Emitida a nota, o aviso "faturar" do comercial não pede mais nada (como liberar_job faz com "pronto").
  update public.avisos set lido_em = now() where job_id = any (v_ids) and tipo = 'faturar' and lido_em is null;

  -- R9: quem não é do financeiro avisa o financeiro (um aviso por nota; o do primeiro job da lista).
  if not public.tem_perfil('{financeiro}') then
    v_texto := format('Nota %s emitida', v_numero)
      || case when p_vencimento is not null then ' · vencimento ' || to_char(p_vencimento, 'DD/MM/YYYY') else '' end;
    v_avisos := public.avisar(
      'nota',
      p_job_id := p_job_ids[1],
      p_perfis := '{financeiro}',
      p_sem_pessoa := v_eu,
      p_texto := v_texto,
      p_dados := jsonb_build_object('documento_fiscal_id', v_nota.id, 'numero', v_numero, 'job_ids', to_jsonb(v_ids))
        || case when p_parcela_numero is not null then jsonb_build_object('parcela_numero', p_parcela_numero)
           else '{}'::jsonb end
    );
  end if;

  return jsonb_build_object(
    'documento_fiscal_id', v_nota.id, 'valor', v_nota.valor, 'moeda', v_nota.moeda,
    'recebimentos_ligados', v_ligados, 'avisos_criados', v_avisos, 'parcela_numero', p_parcela_numero
  );
end $$;

comment on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint) is
  'T-86 B e T-83 B2: emite a nota (ou invoice) de um ou mais jobs do mesmo cliente; p_parcela_numero = nota só daquela '
  'parcela (um job, com 2+ parcelas). Congela as parcelas da condição na primeira nota. Recusas e efeitos em docs/14 §3.2.';

-- 8. Permissões ---------------------------------------------------------------------------------------------------------

alter table public.job_parcelas enable row level security;

-- Financeiro do cliente: coordenação, comercial e financeiro leem; executor e visitante, nada.
create policy job_parcelas_leitura on public.job_parcelas
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

-- Grava só a função (salvar_cobranca_job, registrar_emissao). Ninguém apaga, nem a chave de serviço (que lê, insere e
-- altera para os dados de teste).
revoke all on table public.job_parcelas from public, anon, authenticated, service_role;
grant select on table public.job_parcelas to authenticated;
grant select, insert, update on table public.job_parcelas to service_role;

revoke all on function public.job_parcelas_protege() from public, anon, authenticated, service_role;
revoke all on function public.job_cobranca(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_parcelas_efetivas(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_parcelas_congelar(uuid) from public, anon, authenticated, service_role;

revoke all on function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb) to authenticated;
revoke all on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint)
  to authenticated;

-- 9. Auditoria (não é sensível: job, prazos e valores) --------------------------------------------------------------------

select public.ativar_auditoria('public.job_parcelas', 'id');
