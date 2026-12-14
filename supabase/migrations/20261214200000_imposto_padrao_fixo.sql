-- T-168 parte 2 — Imposto fixo: um só imposto, o padrão de Configurações, que vale para todo job (gestao/tarefas/T-168.md,
-- plano §2, P-168-03 e P-168-09; respostas da Fernanda na 4ª rodada da T-35). Regras: AGENTS.md (regras 3, 5, 7 e 10),
-- docs/14 §4.13 e §8.
--
--   configuracao_empresa.imposto_padrao_pct  nunca vazio: 18 onde estava vazio (o que já foi digitado fica), default 18,
--                                            not null. O app não grava a coluna direto (revoke do update da coluna).
--   salvar_imposto_padrao                    novo: a única forma de mudar o imposto padrão; coordenação e financeiro.
--   salvar_financeiro_job                    recriada sem o imposto (7 parâmetros): o job não tem imposto próprio.
--   jobs.imposto_pct                         fica sem uso (comentário); nenhuma linha é apagada nem reescrita. Sai na
--                                            parte 7, como as outras colunas sem uso.
--
-- Espelho do domínio (src/domain/configuracao.ts; mudar um exige mudar o outro):
--   lerImpostoPadrao / MSG_IMPOSTO   → salvar_imposto_padrao   obrigatório, 0 a 100, até 2 casas, mesmas frases.
--   PERFIS_DO_IMPOSTO_PADRAO         → salvar_imposto_padrao   coordenação e financeiro.
--   impostoDoJob (financeiro.ts)     → (só leitura)            todo job usa o padrão atual; invoice sem imposto.

-- 1. O padrão nunca vazio ---------------------------------------------------------------------------------------------------
-- 18 é só o valor inicial (o mesmo de IMPOSTO_PADRAO_INICIAL, src/domain/financeiro.ts); depois vale o que está gravado.

select set_config('app.contexto', 'T-168: imposto padrão inicial de 18%', true);

update public.configuracao_empresa set imposto_padrao_pct = 18 where imposto_padrao_pct is null;

alter table public.configuracao_empresa alter column imposto_padrao_pct set default 18;
alter table public.configuracao_empresa alter column imposto_padrao_pct set not null;

select set_config('app.contexto', '', true);

comment on column public.configuracao_empresa.imposto_padrao_pct is
  'T-168: o imposto de todo job, de 0 a 100 (18 = 18%), nunca vazio (valor inicial 18). Invoice de empresa de fora não '
  'tem imposto (impostoDoJob). Grava só salvar_imposto_padrao (coordenação e financeiro).';

-- O app não grava a coluna direto: só pela função (os demais campos seguem com o grant e a política da coordenação).
revoke update (imposto_padrao_pct) on table public.configuracao_empresa from authenticated;

-- 2. salvar_imposto_padrao --------------------------------------------------------------------------------------------------
-- p_pct          o novo percentual (18 = 18%).
-- p_pct_anterior o que a tela mostrava ao abrir; diferente do gravado = PT409 (outra pessoa mudou antes).
-- Igual ao gravado não grava (nada na auditoria). A auditoria da tabela não guarda valores (CNPJ e Pix): o contexto
-- leva o "de → para" do imposto, que não é dado sensível.

create function public.salvar_imposto_padrao(p_pct numeric, p_pct_anterior numeric)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_atual numeric;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Você não tem permissão para mudar o imposto.' using errcode = '42501';
  end if;
  if p_pct is null then
    raise exception 'Informe o imposto.';
  end if;
  if p_pct < 0 then
    raise exception 'O imposto não pode ser negativo.';
  end if;
  if p_pct > 100 then
    raise exception 'O imposto vai de 0 a 100.';
  end if;
  if p_pct <> round(p_pct, 2) then
    raise exception 'Use no máximo 2 casas decimais.';
  end if;

  select imposto_padrao_pct into v_atual from public.configuracao_empresa where id for update;
  if not found then
    raise exception 'A configuração da empresa não foi encontrada.';
  end if;
  if p_pct_anterior is distinct from v_atual then
    raise exception 'O imposto foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  if p_pct <> v_atual then
    perform set_config('app.contexto', format('imposto padrão: %s%% → %s%%',
      replace(to_char(v_atual, 'FM990.00'), '.', ','), replace(to_char(p_pct, 'FM990.00'), '.', ',')), true);
    update public.configuracao_empresa set imposto_padrao_pct = p_pct where id;
  end if;

  return (
    select jsonb_build_object('imposto_padrao_pct', c.imposto_padrao_pct, 'atualizado_em', c.atualizado_em)
    from public.configuracao_empresa c where c.id
  );
end $$;

comment on function public.salvar_imposto_padrao(numeric, numeric) is
  'T-168 (P-168-09): muda o imposto padrão (o imposto de todo job). Coordenação e financeiro; obrigatório, 0 a 100, até '
  '2 casas. p_pct_anterior diferente do gravado = PT409. Igual ao gravado não grava. Devolve {imposto_padrao_pct, '
  'atualizado_em}.';

revoke all on function public.salvar_imposto_padrao(numeric, numeric) from public, anon, authenticated, service_role;
grant execute on function public.salvar_imposto_padrao(numeric, numeric) to authenticated;

-- 3. salvar_financeiro_job sem o imposto ------------------------------------------------------------------------------------
-- Mesmo corpo de 20261210130000_financeiro_do_job.sql, sem o bloco do imposto: não lê nem grava jobs.imposto_pct.

drop function public.salvar_financeiro_job(uuid, numeric, date, text, boolean, text, text, timestamptz);

create function public.salvar_financeiro_job(
  p_job_id                 uuid,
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

  if (v_job.previsao_recebimento, v_job.pedido_compra, v_job.faturamento_mensal, v_job.comprovante_path)
     is distinct from (p_previsao_recebimento, v_pedido, p_faturamento_mensal, v_comp) then
    update public.jobs set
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

comment on function public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz) is
  'T-88 B e T-168 (R5 a R7, D1, P-26, P-30): grava no job a previsão manual, o pedido de compra, nota individual/mensal e '
  'o comprovante do cliente (só antecipado), e no orçamento só obs_faturamento. Sem imposto: o job usa o padrão de '
  'Configurações (T-168). Coordenação, comercial e financeiro; job ativo. Mudar entre individual e mensal exige job sem '
  'nota em vigor (e sem parcelas ajustadas ao ir para mensal). Devolve os valores gravados.';

revoke all on function public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.salvar_financeiro_job(uuid, date, text, boolean, text, text, timestamptz)
  to authenticated;

-- 4. jobs.imposto_pct sem uso -----------------------------------------------------------------------------------------------

comment on column public.jobs.imposto_pct is
  'Sem uso desde a T-168 (imposto fixo no padrão de Configurações; P-168-03). Nada lê nem grava; sai na parte 7.';
