-- T-88 (N-56, parte B) — Banco da janela "Financeiro do job": "Nota individual / Cliente mensal" por job, gravação dos
-- dados do financeiro do job e a cobrança que confere se mudou desde que a janela abriu (gestao/tarefas/T-88.md §3,
-- D1 a D3 e Registro de 10/12; gestao/tarefas/T-83.md, revisão do PR #145). Regras: AGENTS.md (regras 3, 5 e 7),
-- docs/14 §3.1 e §8.
--
-- Só acrescenta ao que está publicado (a tela ainda não chama nada daqui):
--   jobs.faturamento_mensal            nulo = segue a condição; verdadeiro = entra na nota do mês; falso = nota individual.
--   job_modo_cobranca                  interna: o modo que vale (condição + faturamento_mensal), um ponto só (P-30).
--   job_cobranca                       recriada: o modo passa por job_modo_cobranca. Job de cliente mensal não aceita
--                                      parcelas nem nota por parcela (usam esta função: salvar_cobranca_job,
--                                      job_parcelas_efetivas e registrar_emissao).
--   job_cobranca_versao                interna: a "versão" da cobrança (base do vencimento + parcelas vigentes).
--   salvar_cobranca_job                recriada com p_versao_esperada: recusa se a cobrança mudou desde que a janela
--                                      abriu (duas pessoas ao mesmo tempo). Devolve também a versão nova.
--   salvar_financeiro_job              imposto, previsão, pedido de compra, nota individual/mensal, informações para o
--                                      financeiro e comprovante do cliente.
--
-- Espelho do domínio (src/domain/financeiroDoJob.ts e parcelas.ts; mudar um exige mudar o outro):
--   faturamentoMensalEfetivo → job_modo_cobranca        antecipado fica antecipado; verdadeiro = mensal; falso = nota;
--                                                       nulo = o modo da condição.
--   lerImposto               → salvar_financeiro_job    0 a 100, até 2 casas; nulo = vale o padrão de Configurações.
--   versaoDaCobranca         → job_cobranca_versao      texto "<base>|<id da parcela 1>,<id da parcela 2>,..."
--                                                       (base vazia = segue o cliente; só parcelas vigentes, na ordem).
--   PERFIS_DO_FINANCEIRO_DO_JOB → salvar_financeiro_job coordenação, comercial e financeiro.
--
-- Nenhuma linha existente é apagada ou reescrita. A auditoria de `jobs` já cobre a coluna nova.

-- 1. jobs.faturamento_mensal ----------------------------------------------------------------------------------------------
-- Sem grant novo (jobs só tem select para authenticated): grava só salvar_financeiro_job.

alter table public.jobs add column faturamento_mensal boolean;

comment on column public.jobs.faturamento_mensal is
  'T-88 B (P-30, provisório): nulo = segue a condição de pagamento; verdadeiro = entra na nota do mês (cliente mensal); '
  'falso = nota individual. Cliente antecipado não entra na nota do mês. Grava só salvar_financeiro_job.';

-- 2. O modo que vale para o job -----------------------------------------------------------------------------------------
-- Espelho de faturamentoMensalEfetivo (src/domain/financeiroDoJob.ts). O antecipado continua antecipado (a marca não
-- vale para ele e salvar_financeiro_job não deixa gravar "mensal" nele).

create function public.job_modo_cobranca(p_modo_da_condicao public.modo_cobranca, p_faturamento_mensal boolean)
returns public.modo_cobranca
language sql immutable set search_path = public, pg_temp as $$
  select case
    when coalesce(p_modo_da_condicao, 'nota') = 'antecipado' then 'antecipado'::public.modo_cobranca
    when p_faturamento_mensal is true then 'mensal'::public.modo_cobranca
    when p_faturamento_mensal is false then 'nota'::public.modo_cobranca
    else coalesce(p_modo_da_condicao, 'nota')
  end
$$;

comment on function public.job_modo_cobranca(public.modo_cobranca, boolean) is
  'T-88 B (interna; P-30): modo de cobrança do job = o da condição, salvo a marca jobs.faturamento_mensal (verdadeiro = '
  'mensal, falso = nota); antecipado não muda. Sem condição conta como nota.';

-- Mesma função da B2, com o modo passando pela marca do job (cliente mensal não aceita parcelas).
create or replace function public.job_cobranca(p_job_id uuid)
returns table (
  cc_valor numeric, cc_modo public.modo_cobranca, cc_dias integer, cc_parcelas_dias integer[], cc_pessoa_fisica boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select
    case when (j.orcamento_aprovado ->> 'valor') ~ '^[0-9]+(\.[0-9]+)?$'
      then round((j.orcamento_aprovado ->> 'valor')::numeric, 2) end,
    public.job_modo_cobranca(c.modo, j.faturamento_mensal),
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
  'T-83 B2 e T-88 B (interna): valor, modo (com a marca jobs.faturamento_mensal), dias da condição, prazos das parcelas '
  'e se o cliente é pessoa física, da cópia congelada do job. Sem cópia: nenhuma linha.';

-- 3. A versão da cobrança --------------------------------------------------------------------------------------------------
-- O que a janela viu ao abrir: a base do vencimento do job e as parcelas gravadas vigentes (não usa jobs.atualizado_em,
-- que muda por outros motivos). A tela monta o mesmo texto com o que leu (versaoDaCobranca, src/domain/parcelas.ts).

create function public.job_cobranca_versao(p_job_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(j.vencimento_base::text, '') || '|' || coalesce((
    select string_agg(p.id::text, ',' order by p.numero)
    from public.job_parcelas p where p.job_id = j.id and p.substituida_em is null
  ), '')
  from public.jobs j where j.id = p_job_id
$$;

comment on function public.job_cobranca_versao(uuid) is
  'T-88 B (interna): "<base do vencimento do job>|<id das parcelas vigentes, por número>". Espelho de versaoDaCobranca.';

-- 4. salvar_cobranca_job com a conferência de versão ------------------------------------------------------------------------
-- Recriada (drop da assinatura de 3 parâmetros) com p_versao_esperada no fim, obrigatório. Tudo o mais é igual à versão
-- 20261210110000, na mesma ordem. A conferência vem depois da recusa de nota em vigor e antes de qualquer gravação.

drop function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb);

create function public.salvar_cobranca_job(
  p_job_id           uuid,
  p_vencimento_base  public.base_vencimento,
  p_parcelas         jsonb,
  p_versao_esperada  text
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
  if p_versao_esperada is null then
    raise exception 'Informe a versão da cobrança que a tela mostrava.';
  end if;
  if p_versao_esperada is distinct from public.job_cobranca_versao(p_job_id) then
    raise exception 'A cobrança deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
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
    'versao', public.job_cobranca_versao(p_job_id),
    'parcelas', coalesce((
      select jsonb_agg(jsonb_build_object('numero', e.numero, 'dias', e.dias, 'valor', e.valor, 'parcela_id', e.parcela_id)
        order by e.numero)
      from public.job_parcelas_efetivas(p_job_id) e
    ), '[]')
  );
end $$;

comment on function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb, text) is
  'T-83 B2 e T-88 B (P-02, P-05 a P-07): grava a base do vencimento do job (nula = segue o cliente) e as parcelas (nulas '
  'ou [] = padrão da condição). Coordenação, comercial e financeiro; só sem nota em vigor. p_versao_esperada: a versão '
  'que a tela leu ao abrir (job_cobranca_versao); diferente = PT409 "A cobrança deste job foi alterada por outra '
  'pessoa."; nula é recusada. Parcelas: só nota por job (cliente mensal, inclusive pela marca do job, não tem), valor > 0, '
  'não pessoa física, 1 a 12, dias inteiros crescentes, valor > 0 com 2 casas, soma = valor do job. Substitui as '
  'vigentes (nada se apaga). Devolve {job_id, vencimento_base, parcelas_trocadas, versao, parcelas}.';

-- 5. salvar_financeiro_job ------------------------------------------------------------------------------------------------
-- Estado completo dos campos do financeiro do job (como o salvar_cobranca_job): vazio grava nulo.
--   p_imposto_pct          0 a 100 com até 2 casas (6,25 = 6,25%); nulo = vale o padrão de Configurações, que esta função
--                          nunca muda (R2, P-29).
--   p_previsao_recebimento só a manual (o domínio manda nulo quando é igual à automática).
--   p_pedido_compra        texto livre; vazio = nulo.
--   p_faturamento_mensal   P-30 (nulo, verdadeiro, falso). Verdadeiro recusado para cliente antecipado. Mudar o modo
--                          efetivo exige job sem nota em vigor e sem parcelas ajustadas quando o novo modo não é nota.
--   p_obs_faturamento      "Informações para o financeiro" = orcamentos.obs_faturamento (só essa coluna do orçamento).
--   p_comprovante_path     chave do arquivo no bucket comprovantes-recebimento (AAAA/<uuid>.<pdf|png|jpg>); só cliente
--                          antecipado (R6); nulo remove a ligação (o arquivo continua no bucket).
--   p_atualizado_em_esperado  opcional: o jobs.atualizado_em que a tela leu; diferente = PT409 (job_travar).

create function public.salvar_financeiro_job(
  p_job_id                 uuid,
  p_imposto_pct            numeric,
  p_previsao_recebimento   date,
  p_pedido_compra          text,
  p_faturamento_mensal     boolean,
  p_obs_faturamento        text,
  p_comprovante_path       text,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_job     public.jobs;
  v_pedido  text := nullif(btrim(coalesce(p_pedido_compra, '')), '');
  v_obs     text := nullif(btrim(coalesce(p_obs_faturamento, '')), '');
  v_comp    text := nullif(btrim(coalesce(p_comprovante_path, '')), '');
  v_modo    public.modo_cobranca;
  v_antes   public.modo_cobranca;
  v_depois  public.modo_cobranca;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,comercial,financeiro}') then
    raise exception 'Você não tem permissão para mudar o financeiro do job.' using errcode = '42501';
  end if;
  if p_job_id is null then
    raise exception 'Job não encontrado.';
  end if;
  v_job := public.job_travar(p_job_id, p_atualizado_em_esperado);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  perform 1 from public.financeiro_job(p_job_id);   -- recusa job sem a cópia congelada

  -- Imposto (espelho de lerImposto).
  if p_imposto_pct is not null then
    if p_imposto_pct < 0 or p_imposto_pct > 100 then
      raise exception 'O imposto precisa estar entre 0%% e 100%%.';
    end if;
    if p_imposto_pct <> round(p_imposto_pct, 2) then
      raise exception 'Use no máximo 2 casas decimais no imposto.';
    end if;
  end if;

  -- Modo de cobrança: o da condição e o que a marca do job faz com ele.
  select coalesce(c.modo, 'nota') into v_modo
  from (select 1) x
  left join public.condicoes_pagamento c on c.codigo = v_job.orcamento_aprovado #>> '{orcamento,condicao_pagamento}';
  if p_faturamento_mensal is true and v_modo = 'antecipado' then
    raise exception 'Cliente que paga antes não entra na nota do mês.';
  end if;
  v_antes := public.job_modo_cobranca(v_modo, v_job.faturamento_mensal);
  v_depois := public.job_modo_cobranca(v_modo, p_faturamento_mensal);
  if v_antes is distinct from v_depois then
    if exists (
      select 1 from public.documento_fiscal_jobs v
      join public.documentos_fiscais d on d.id = v.documento_fiscal_id
      where v.job_id = p_job_id and d.estornado_em is null
    ) then
      raise exception 'Este job já tem nota emitida: estorne a nota antes de mudar entre nota individual e cliente mensal.';
    end if;
    if v_depois <> 'nota' and exists (
      select 1 from public.job_parcelas p where p.job_id = p_job_id and p.substituida_em is null
    ) then
      raise exception 'Este job tem parcelas ajustadas: volte ao padrão da condição, na cobrança, antes de passar para cliente mensal.';
    end if;
  end if;

  -- Comprovante do cliente (R6): só antecipado e só no formato do bucket; tirar a ligação sempre pode.
  if v_comp is distinct from v_job.comprovante_path and v_comp is not null then
    if v_depois <> 'antecipado' then
      raise exception 'O comprovante de pagamento é só de cliente que paga antes.';
    end if;
    if v_comp !~* '^([A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.(pdf|png|jpe?g)$' then
      raise exception 'O comprovante precisa ser um PDF ou uma imagem (PNG ou JPEG).';
    end if;
  end if;

  perform set_config('app.contexto', format('financeiro do job %s', coalesce(v_job.numero::text, '?')), true);

  if (v_job.imposto_pct, v_job.previsao_recebimento, v_job.pedido_compra, v_job.faturamento_mensal, v_job.comprovante_path)
     is distinct from (p_imposto_pct, p_previsao_recebimento, v_pedido, p_faturamento_mensal, v_comp) then
    update public.jobs set
      imposto_pct = p_imposto_pct,
      previsao_recebimento = p_previsao_recebimento,
      pedido_compra = v_pedido,
      faturamento_mensal = p_faturamento_mensal,
      comprovante_path = v_comp
    where id = p_job_id;
  end if;
  -- Só a observação do orçamento; o resto do orçamento não é tocado.
  if v_obs is distinct from (select o.obs_faturamento from public.orcamentos o where o.id = v_job.orcamento_id) then
    update public.orcamentos set obs_faturamento = v_obs where id = v_job.orcamento_id;
  end if;

  return (
    select jsonb_build_object(
      'job_id', j.id,
      'imposto_pct', j.imposto_pct,
      'previsao_recebimento', j.previsao_recebimento,
      'pedido_compra', j.pedido_compra,
      'faturamento_mensal', j.faturamento_mensal,
      'obs_faturamento', o.obs_faturamento,
      'comprovante_path', j.comprovante_path,
      'atualizado_em', j.atualizado_em
    )
    from public.jobs j join public.orcamentos o on o.id = j.orcamento_id
    where j.id = p_job_id
  );
end $$;

comment on function public.salvar_financeiro_job(uuid, numeric, date, text, boolean, text, text, timestamptz) is
  'T-88 B (R2, R5 a R7, D1, D2, P-26, P-29, P-30): grava no job o imposto (nulo = padrão; nunca muda Configurações), a '
  'previsão manual, o pedido de compra, nota individual/mensal e o comprovante do cliente (só antecipado), e no '
  'orçamento só obs_faturamento. Coordenação, comercial e financeiro; job ativo. Mudar entre individual e mensal exige '
  'job sem nota em vigor (e sem parcelas ajustadas ao ir para mensal). Devolve os valores gravados.';

-- 6. Permissões ----------------------------------------------------------------------------------------------------------

revoke all on function public.job_modo_cobranca(public.modo_cobranca, boolean) from public, anon, authenticated, service_role;
revoke all on function public.job_cobranca(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_cobranca_versao(uuid) from public, anon, authenticated, service_role;

revoke all on function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb, text)
  from public, anon, authenticated, service_role;
grant execute on function public.salvar_cobranca_job(uuid, public.base_vencimento, jsonb, text) to authenticated;

revoke all on function public.salvar_financeiro_job(uuid, numeric, date, text, boolean, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.salvar_financeiro_job(uuid, numeric, date, text, boolean, text, text, timestamptz)
  to authenticated;
