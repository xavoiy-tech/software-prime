-- T-85 (N-53, parte B) — Banco dos custos de fornecedor por parte: informar e limpar o custo à mão, e as proteções
-- da parte com custo (trocar o executor, remover, reabrir). Regras: AGENTS.md (regras 3, 5 e 7), docs/07 "Custos e
-- fornecedores", docs/14 §3.1, gestao/tarefas/T-85.md (R1 a R12, D1 a D3, Plano §3 e a Revisão) e T-83 (D6, D7, §14).
--
-- Só acrescenta (a versão publicada, que não conhece estas funções, continua funcionando): nenhuma tabela, coluna ou
-- grant de tabela novos; ninguém ganha delete.
--   informar_custo        o custo informado à mão, de uma parte, de um destino sem etapa ou de um intérprete.
--   limpar_custo_manual   "voltar ao calculado": grava o valor que o domínio calculou no lugar do informado.
--   custo_origem          (interna, sem execute) job e fornecedor de cada origem; usada pelas funções e pelo gatilho.
--   gatilhos em job_etapa_partes   (valem para qualquer caminho: salvar_alocacao, reabrir_parte, rodada de correção):
--     - parte com custo PAGO (pagamento em vigor): não troca de executor ("Esta parte já foi paga ao fornecedor."),
--       não é removida e não é reaberta;
--     - parte com custo informado e ainda não pago: não é removida ("Esta parte já tem custo registrado.", no lugar do
--       erro de chave estrangeira);
--     - troca de executor sem pagamento: o custo informado para o fornecedor anterior sai (ver abaixo).
--   custos_valida         recriado: o fornecedor do custo precisa ser o da origem (executor da parte, fornecedor do
--                         destino, intérprete), como pediu a revisão da T-83.
--
-- Trocar o executor de parte sem pagamento (R12; revisão da T-85, item 3): o valor informado para o fornecedor
-- anterior não vale para o novo (o protótipo o herdava). Como a tabela não aceita linha sem valor, a linha do custo
-- (que só tem o valor informado, ou um pagamento já estornado) é APAGADA no mesmo comando; a auditoria guarda a linha
-- inteira com o autor e o novo executor volta a ter o custo calculado (cotação ou regra) ou "a informar". É uma
-- exceção à regra 7, só por dentro de gatilho (ninguém ganha delete); registrada em docs/14 §1.5.
--
-- Mensagens em português (P0001); perfil errado = 42501, conferido antes de qualquer leitura.

-- 1. Interna: origem do custo ---------------------------------------------------------------------------------------------
-- Job e fornecedor da origem. Fornecedor nulo = origem sem fornecedor (parte sem executor, destino sem cotação,
-- intérprete ainda não escolhido); quem chama decide. Parte: o executor atual (R12). Destino e intérprete: o job ativo
-- do orçamento do item.

create function public.custo_origem(p_parte_id uuid, p_destino_id uuid, p_profissional_id uuid)
returns table (job_id uuid, fornecedor_id uuid)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_job   uuid;
  v_forn  uuid;
  v_item  uuid;
  v_orc   uuid;
begin
  if num_nonnulls(p_parte_id, p_destino_id, p_profissional_id) <> 1 then
    raise exception 'Informe uma só origem do custo.';
  end if;

  if p_parte_id is not null then
    select e.job_id, p.executor_id into v_job, v_forn
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where p.id = p_parte_id;
    if not found then
      raise exception 'Parte não encontrada.';
    end if;
    return query select v_job, v_forn;
    return;
  end if;

  if p_destino_id is not null then
    select d.item_id, d.fornecedor_id into v_item, v_forn
    from public.orcamento_item_destinos d where d.id = p_destino_id;
    if not found then
      raise exception 'Serviço não encontrado.';
    end if;
  else
    select d.item_id, pr.pessoa_id into v_item, v_forn
    from public.orcamento_destino_profissionais pr
    join public.orcamento_item_destinos d on d.id = pr.destino_id
    where pr.id = p_profissional_id;
    if not found then
      raise exception 'Intérprete não encontrado.';
    end if;
  end if;

  v_orc := public.orcamento_do_item(v_item);
  select j.id into v_job from public.jobs j where j.orcamento_id = v_orc and j.aprovacao_desfeita_em is null;
  if v_job is null then
    raise exception 'Este orçamento não tem job ativo.';
  end if;
  return query select v_job, v_forn;
end $$;

comment on function public.custo_origem(uuid, uuid, uuid) is
  'T-85 (interna): job e fornecedor de uma origem de custo (parte = executor atual; destino = fornecedor cotado; '
  'intérprete = a pessoa escolhida). Exige exatamente uma origem.';

revoke all on function public.custo_origem(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Interna: a parte tem custo com pagamento em vigor?
create function public.custo_da_parte_esta_pago(p_parte_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.custos c
    join public.pagamentos_fornecedores p on p.id = c.pagamento_id
    where c.parte_id = p_parte_id and p.estornado_em is null
  )
$$;

comment on function public.custo_da_parte_esta_pago(uuid) is
  'T-85 (interna): a parte tem custo com o pagamento em vigor (não estornado)?';

revoke all on function public.custo_da_parte_esta_pago(uuid) from public, anon, authenticated, service_role;

-- 2. informar_custo ----------------------------------------------------------------------------------------------------------

create function public.informar_custo(
  p_parte_id uuid default null,
  p_destino_id uuid default null,
  p_profissional_id uuid default null,
  p_valor numeric default null,
  p_moeda public.moeda default null
) returns public.custos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id uuid;
  v_forn   uuid;
  v_job    public.jobs;
  v_c      public.custos;
  v_etapa  public.job_etapas;
begin
  -- Perfil, antes de qualquer leitura.
  if not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro informam o custo.' using errcode = '42501';
  end if;
  if num_nonnulls(p_parte_id, p_destino_id, p_profissional_id) <> 1 then
    raise exception 'Informe uma só origem do custo.';
  end if;
  if p_valor is null or p_valor < 0 or p_valor <> round(p_valor, 2) then
    raise exception 'Informe um valor maior ou igual a zero, com até duas casas decimais.';
  end if;
  if p_moeda is null then
    raise exception 'Escolha a moeda do custo.';
  end if;

  -- Trava do job (PT409/55P03 como nas outras funções); depois lê de novo a origem, já travada.
  select o.job_id into v_job_id from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  v_job := public.job_travar(v_job_id);
  select o.job_id, o.fornecedor_id into v_job_id, v_forn
  from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  if v_job_id is distinct from v_job.id then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;

  if p_parte_id is not null then
    select e.* into v_etapa
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id where p.id = p_parte_id;
    if v_etapa.removida_em is not null or v_etapa.desfeita_em is not null then
      raise exception 'Esta etapa foi removida do job.';
    end if;
    if v_forn is null then
      raise exception 'Esta parte não tem executor.';
    end if;
  elsif p_destino_id is not null then
    if v_forn is null then
      raise exception 'Este serviço não tem fornecedor externo.';
    end if;
    if v_job.pronto_em is null then
      raise exception 'O custo deste serviço só se informa depois de marcado como realizado.';
    end if;
    if exists (
      select 1 from public.job_etapas e
      where e.job_id = v_job.id and e.destino_id = p_destino_id and e.removida_em is null and e.desfeita_em is null
    ) then
      raise exception 'Este serviço tem etapas: o custo é de cada parte.';
    end if;
    if exists (select 1 from public.orcamento_destino_profissionais pr where pr.destino_id = p_destino_id) then
      raise exception 'Este serviço tem intérpretes: o custo é de cada um.';
    end if;
  else
    if v_forn is null then
      raise exception 'Este intérprete ainda não foi escolhido.';
    end if;
    if v_job.pronto_em is null then
      raise exception 'O custo do intérprete só se informa depois de o serviço ser marcado como realizado.';
    end if;
  end if;
  if not exists (select 1 from public.pessoas pe where pe.id = v_forn and pe.tipo = 'EXT') then
    raise exception 'O custo é só de fornecedor externo.';
  end if;

  perform set_config('app.contexto', format('custo informado (job %s)', v_job.numero), true);

  select * into v_c from public.custos c
  where c.parte_id is not distinct from p_parte_id and c.destino_id is not distinct from p_destino_id
    and c.profissional_id is not distinct from p_profissional_id
  for update;

  if found then
    if v_c.pagamento_id is not null and exists (
      select 1 from public.pagamentos_fornecedores pg where pg.id = v_c.pagamento_id and pg.estornado_em is null
    ) then
      raise exception 'Custo já pago não se altera.';
    end if;
    -- Troca de fornecedor sem pagamento: o que foi calculado para o anterior não vale para o novo. Pagamento
    -- estornado: o vínculo sai (o custo volta a ser "a pagar" e a chave exige o mesmo fornecedor e a mesma moeda).
    update public.custos c
    set fornecedor_id = v_forn,
        valor_manual = p_valor,
        valor_final = p_valor,
        moeda = p_moeda,
        pagamento_id = null,
        valor_calculado = case when c.fornecedor_id = v_forn then c.valor_calculado end,
        regra_id = case when c.fornecedor_id = v_forn then c.regra_id end,
        calculado_em = case when c.fornecedor_id = v_forn then c.calculado_em end
    where c.id = v_c.id
    returning * into v_c;
  else
    insert into public.custos (job_id, parte_id, destino_id, profissional_id, fornecedor_id, valor_manual, valor_final, moeda)
    values (v_job.id, p_parte_id, p_destino_id, p_profissional_id, v_forn, p_valor, p_valor, p_moeda)
    returning * into v_c;
  end if;
  return v_c;
end $$;

comment on function public.informar_custo(uuid, uuid, uuid, numeric, public.moeda) is
  'T-85 (D-07, R9): informa ou corrige à mão o custo de uma parte (executor externo), de um serviço sem etapa ou de um '
  'intérprete (externos, depois de "realizado"). Grava valor_manual = valor_final no fornecedor atual da origem. Zero '
  'vale. Só coordenação e financeiro. Recusa custo já pago, job desfeito e origem sem fornecedor externo.';

revoke all on function public.informar_custo(uuid, uuid, uuid, numeric, public.moeda)
  from public, anon, authenticated, service_role;
grant execute on function public.informar_custo(uuid, uuid, uuid, numeric, public.moeda) to authenticated;

-- 3. limpar_custo_manual -----------------------------------------------------------------------------------------------------
-- "Voltar ao calculado" (D3): só quando existe valor calculado. O domínio (src/domain/custos.ts) calcula pela regra ou
-- pela cotação e manda o valor e a regra; o banco confere o que consegue (regra do mesmo fornecedor; cotação ou valor
-- do orçamento igual ao enviado) e guarda o valor calculado no lugar do informado.

create function public.limpar_custo_manual(
  p_parte_id uuid default null,
  p_destino_id uuid default null,
  p_profissional_id uuid default null,
  p_valor_calculado numeric default null,
  p_regra_id uuid default null
) returns public.custos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id uuid;
  v_forn   uuid;
  v_job    public.jobs;
  v_c      public.custos;
  v_moeda  public.moeda;
  v_cot_v  numeric;
  v_cot_m  public.moeda;
  v_cot_f  uuid;
  r        record;
begin
  if not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro informam o custo.' using errcode = '42501';
  end if;
  if num_nonnulls(p_parte_id, p_destino_id, p_profissional_id) <> 1 then
    raise exception 'Informe uma só origem do custo.';
  end if;
  if p_valor_calculado is null or p_valor_calculado < 0 or p_valor_calculado <> round(p_valor_calculado, 2) then
    raise exception 'Sem valor calculado: não há para onde voltar.';
  end if;

  select o.job_id into v_job_id from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  v_job := public.job_travar(v_job_id);
  select o.job_id, o.fornecedor_id into v_job_id, v_forn
  from public.custo_origem(p_parte_id, p_destino_id, p_profissional_id) o;
  if v_job_id is distinct from v_job.id then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;

  select * into v_c from public.custos c
  where c.parte_id is not distinct from p_parte_id and c.destino_id is not distinct from p_destino_id
    and c.profissional_id is not distinct from p_profissional_id
  for update;
  if not found then
    raise exception 'Não há custo informado para voltar ao calculado.';
  end if;
  if v_c.pagamento_id is not null and exists (
    select 1 from public.pagamentos_fornecedores pg where pg.id = v_c.pagamento_id and pg.estornado_em is null
  ) then
    raise exception 'Custo já pago não se altera.';
  end if;
  if v_forn is null or not exists (select 1 from public.pessoas pe where pe.id = v_forn and pe.tipo = 'EXT') then
    raise exception 'O custo é só de fornecedor externo.';
  end if;
  if v_c.valor_manual is null then
    return v_c;   -- já está no calculado (ação repetida): nada a gravar
  end if;

  -- De onde vem o valor calculado (e a moeda dele).
  if p_parte_id is not null then
    if p_regra_id is not null then
      select rc.moeda into v_moeda from public.regras_cobranca rc where rc.id = p_regra_id and rc.pessoa_id = v_forn;
      if v_moeda is null then
        raise exception 'Esta regra de cobrança não é do fornecedor da parte.';
      end if;
    else
      select d.fornecedor_valor, d.fornecedor_moeda, d.fornecedor_id into v_cot_v, v_cot_m, v_cot_f
      from public.job_etapa_partes p
      join public.job_etapas e on e.id = p.etapa_id
      join public.orcamento_item_destinos d on d.id = e.destino_id
      where p.id = p_parte_id;
      if v_cot_f is distinct from v_forn or v_cot_m is null or v_cot_v is distinct from p_valor_calculado then
        raise exception 'Sem regra nem cotação deste fornecedor com esse valor: não há valor calculado.';
      end if;
      v_moeda := v_cot_m;
    end if;
  else
    if p_regra_id is not null then
      raise exception 'Este custo vem do orçamento, não de regra de cobrança.';
    end if;
    if p_destino_id is not null then
      select d.fornecedor_valor, d.fornecedor_moeda into v_cot_v, v_cot_m
      from public.orcamento_item_destinos d where d.id = p_destino_id;
    else
      select pr.valor, pr.moeda into v_cot_v, v_cot_m
      from public.orcamento_destino_profissionais pr where pr.id = p_profissional_id;
    end if;
    if v_cot_v is null or v_cot_m is null or v_cot_v is distinct from p_valor_calculado then
      raise exception 'Sem valor no orçamento: não há valor calculado.';
    end if;
    v_moeda := v_cot_m;
  end if;

  perform set_config('app.contexto', format('custo voltou ao calculado (job %s)', v_job.numero), true);
  update public.custos c
  set fornecedor_id = v_forn, valor_manual = null, valor_calculado = p_valor_calculado,
      valor_final = p_valor_calculado, regra_id = p_regra_id, moeda = v_moeda, pagamento_id = null,
      calculado_em = now()
  where c.id = v_c.id
  returning * into v_c;
  return v_c;
end $$;

comment on function public.limpar_custo_manual(uuid, uuid, uuid, numeric, uuid) is
  'T-85 (D3): volta o custo ao calculado: tira o valor informado e grava o valor calculado (regra do fornecedor, '
  'cotação ou valor do orçamento) e a moeda dele. Só quando há valor calculado; custo pago não se altera. Só '
  'coordenação e financeiro.';

revoke all on function public.limpar_custo_manual(uuid, uuid, uuid, numeric, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.limpar_custo_manual(uuid, uuid, uuid, numeric, uuid) to authenticated;

-- 4. Proteções da parte com custo (gatilhos; valem para qualquer caminho) ----------------------------------------------------

-- Troca de executor: com pagamento em vigor, recusa; sem pagamento, o custo do fornecedor anterior sai (cabeçalho).
create function public.job_etapa_partes_custo_executor() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.custo_da_parte_esta_pago(old.id) then
    raise exception 'Esta parte já foi paga ao fornecedor.';
  end if;
  delete from public.custos where parte_id = old.id;
  return new;
end $$;

create trigger job_etapa_partes_custo_executor before update of executor_id on public.job_etapa_partes
for each row when (old.executor_id is distinct from new.executor_id)
execute function public.job_etapa_partes_custo_executor();

-- Reabrir parte concluída com custo pago.
create function public.job_etapa_partes_custo_reabrir() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.custo_da_parte_esta_pago(old.id) then
    raise exception 'Esta parte já foi paga ao fornecedor.';
  end if;
  return new;
end $$;

create trigger job_etapa_partes_custo_reabrir before update of concluida_em on public.job_etapa_partes
for each row when (old.concluida_em is not null and new.concluida_em is null)
execute function public.job_etapa_partes_custo_reabrir();

-- Remover parte com custo: pago ou registrado (no lugar do erro da chave estrangeira).
create function public.job_etapa_partes_custo_remover() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.custo_da_parte_esta_pago(old.id) then
    raise exception 'Esta parte já foi paga ao fornecedor.';
  end if;
  if exists (select 1 from public.custos c where c.parte_id = old.id) then
    raise exception 'Esta parte já tem custo registrado.';
  end if;
  return old;
end $$;

create trigger job_etapa_partes_custo_remover before delete on public.job_etapa_partes
for each row execute function public.job_etapa_partes_custo_remover();

revoke all on function public.job_etapa_partes_custo_executor() from public, anon, authenticated, service_role;
revoke all on function public.job_etapa_partes_custo_reabrir() from public, anon, authenticated, service_role;
revoke all on function public.job_etapa_partes_custo_remover() from public, anon, authenticated, service_role;

-- 5. custos_valida: o fornecedor é o da origem (revisão da T-83) ---------------------------------------------------------------
-- Igual à da T-83 (20261208140000), com a conferência nova no fim: na entrada, e quando o fornecedor muda, o fornecedor
-- do custo é o executor da parte, o fornecedor cotado do destino ou o intérprete.

create or replace function public.custos_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orcamento uuid;
  v_ok        boolean;
  v_forn      uuid;
begin
  if tg_op = 'UPDATE' then
    if old.pagamento_id is not null and exists (
      select 1 from public.pagamentos_fornecedores p where p.id = old.pagamento_id and p.estornado_em is null
    ) and (to_jsonb(old) - 'atualizado_em') is distinct from (to_jsonb(new) - 'atualizado_em') then
      raise exception 'Custo já pago não se altera.';
    end if;
    if (new.job_id, new.parte_id, new.destino_id, new.profissional_id, new.criado_por, new.criado_em)
       is distinct from (old.job_id, old.parte_id, old.destino_id, old.profissional_id, old.criado_por, old.criado_em) then
      raise exception 'O job e a origem do custo não mudam.';
    end if;
  else
    perform 1 from public.financeiro_job(new.job_id);
  end if;

  if not exists (select 1 from public.pessoas p where p.id = new.fornecedor_id and p.tipo = 'EXT') then
    raise exception 'O custo é de fornecedor externo.';
  end if;

  if tg_op = 'INSERT' then
    select j.orcamento_id into v_orcamento from public.jobs j where j.id = new.job_id;
    if new.parte_id is not null then
      v_ok := exists (
        select 1 from public.job_etapa_partes pt join public.job_etapas e on e.id = pt.etapa_id
        where pt.id = new.parte_id and e.job_id = new.job_id
      );
    elsif new.destino_id is not null then
      v_ok := exists (
        select 1 from public.orcamento_item_destinos d
        where d.id = new.destino_id and public.orcamento_do_item(d.item_id) = v_orcamento
      );
    elsif new.profissional_id is not null then
      v_ok := exists (
        select 1 from public.orcamento_destino_profissionais pr
        join public.orcamento_item_destinos d on d.id = pr.destino_id
        where pr.id = new.profissional_id and public.orcamento_do_item(d.item_id) = v_orcamento
      );
    else
      v_ok := true;  -- o check custos_origem recusa
    end if;
    if not v_ok then
      raise exception 'A origem do custo precisa ser deste job.';
    end if;
  end if;

  -- T-85 (revisão da T-83): o fornecedor é o da origem.
  if tg_op = 'INSERT' or new.fornecedor_id is distinct from old.fornecedor_id then
    select o.fornecedor_id into v_forn from public.custo_origem(new.parte_id, new.destino_id, new.profissional_id) o;
    if v_forn is distinct from new.fornecedor_id then
      raise exception 'O fornecedor do custo precisa ser o executor da parte (ou o fornecedor do serviço).';
    end if;
  end if;

  if new.pagamento_id is not null and (tg_op = 'INSERT' or new.pagamento_id is distinct from old.pagamento_id)
     and exists (select 1 from public.pagamentos_fornecedores p where p.id = new.pagamento_id and p.estornado_em is not null) then
    raise exception 'Este pagamento foi estornado.';
  end if;
  return new;
end $$;
