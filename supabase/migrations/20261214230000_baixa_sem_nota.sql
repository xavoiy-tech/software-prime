-- T-168 parte 3 — Baixa sem nota: o cliente pagou e não precisa de nota. O financeiro dá a baixa, o job sai de
-- "A faturar" e ganha a marca "Pago sem nota" (gestao/tarefas/T-168.md, plano §3, P-168-04 a P-168-07; respostas 2 a 4
-- da Fernanda na 4ª rodada da T-35). Regras: AGENTS.md (regras 3, 5 e 7), docs/07, docs/14 §3.2 e §8.
--
-- Só acrescenta (a versão publicada, que não conhece nada disto, continua funcionando). NÃO recria nenhuma função que já
-- existe (registrar_emissao, registrar_recebimentos, estornar_recebimento, liberar_job, cancelar_job, desfazer_aprovacao,
-- salvar_orcamento_e_parcelas e as do job ficam como estão): os efeitos nelas vêm de dois gatilhos NOVOS, separados dos
-- existentes. Por isso a ordem de aplicação em relação a outras migrações que recriem essas funções não importa.
--
--   baixas_sem_nota                      a marca, com o recebimento que ela gravou (nulo = o job já estava pago).
--   baixas_sem_nota_protege              na entrada, job válido e recebimento do mesmo job; depois, só o estorno muda.
--   documento_fiscal_jobs_pago_sem_nota  nota nova recusada no job com baixa em vigor (P-168-07).
--   recebimentos_da_baixa                o recebimento gravado pela baixa não se estorna à parte: estorna-se a baixa.
--   dar_baixa_sem_nota                   só o financeiro; quita o job (recebimento com o saldo, se houver) e marca.
--   estornar_baixa_sem_nota              coordenação e financeiro; estorna a baixa e o recebimento dela.
--
-- Espelho do domínio (src/domain/baixaSemNota.ts; mudar um exige mudar o outro):
--   PERFIS_DA_BAIXA_SEM_NOTA     → dar_baixa_sem_nota        só o financeiro.
--   PERFIS_DO_ESTORNO_DA_BAIXA   → estornar_baixa_sem_nota   coordenação e financeiro.
--   baixaSemNotaCabe / MSG_BAIXA → dar_baixa_sem_nota        as mesmas recusas, na mesma ordem e com as mesmas frases;
--                                                            aqui refeitas sob a trava do job, contando as notas em
--                                                            vigor no próprio banco (nada vem da tela).
--   validarBaixaSemNota          → dar_baixa_sem_nota        com saldo: data (obrigatória, não futura, não antes de
--                                                            2020) e forma de cliente ativa; sem saldo: nem data nem
--                                                            forma; observação opcional até 500 caracteres.

-- 1. Tabela ---------------------------------------------------------------------------------------------------------------

create table public.baixas_sem_nota (
  id             uuid primary key default gen_random_uuid(),
  job_id         uuid not null references public.jobs (id) on delete restrict,
  -- O recebimento que a baixa gravou com o saldo; nulo = o job já estava pago e só recebeu a marca (P-168-04).
  recebimento_id uuid unique references public.recebimentos (id) on delete restrict,
  motivo         text,
  criado_por     uuid not null default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  estornado_em   timestamptz,
  estornado_por  uuid references public.pessoas (id) on delete restrict,
  motivo_estorno text,
  constraint baixas_sem_nota_motivo check (motivo is null or (btrim(motivo) <> '' and char_length(motivo) <= 500)),
  constraint baixas_sem_nota_estorno check (
    (estornado_em is null and estornado_por is null and motivo_estorno is null)
    or (estornado_em is not null and estornado_por is not null and btrim(coalesce(motivo_estorno, '')) <> '')
  )
);

comment on table public.baixas_sem_nota is
  'T-168: baixa sem nota do job (o cliente pagou e não precisa de nota). Em vigor = estornado_em nulo: o job fica "Pago '
  'sem nota", sai de "A faturar", não tem imposto e não recebe nota. Grava só dar_baixa_sem_nota (financeiro); estorna só '
  'estornar_baixa_sem_nota (coordenação e financeiro). Não se apaga nem se edita.';
comment on column public.baixas_sem_nota.recebimento_id is
  'O recebimento gravado pela baixa com o saldo do job; nulo = o job já estava pago e só recebeu a marca.';
comment on column public.baixas_sem_nota.motivo is 'Observação opcional de quem deu a baixa (até 500 caracteres).';

-- Uma baixa em vigor por job (com a trava do job, fecha a corrida de duas baixas ao mesmo tempo).
create unique index baixas_sem_nota_em_vigor on public.baixas_sem_nota (job_id) where estornado_em is null;
create index baixas_sem_nota_job on public.baixas_sem_nota (job_id);

create trigger baixas_sem_nota_atualizado_em before update on public.baixas_sem_nota
for each row execute function public.tocar_atualizado_em();

-- 2. Gatilhos de integridade ------------------------------------------------------------------------------------------------
-- security definer: leem jobs, recebimentos e baixas sem depender da RLS de quem grava. Valem para todos, inclusive a
-- chave de serviço (dados de teste).

-- Na entrada: job existente, ativo na aprovação e com a cópia (financeiro_job); o recebimento, se houver, é do mesmo job
-- e, numa baixa em vigor, está em vigor. Depois: só o estorno, de vazio para preenchido.
create function public.baixas_sem_nota_protege() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if old.estornado_em is not null then
      raise exception 'Este lançamento já foi estornado.';
    end if;
    if not public.financeiro_so_estorno(to_jsonb(old), to_jsonb(new)) then
      raise exception 'Lançamento registrado não se altera: estorne e registre de novo.';
    end if;
    return new;
  end if;

  perform 1 from public.financeiro_job(new.job_id);
  if new.recebimento_id is not null and not exists (
    select 1 from public.recebimentos r
    where r.id = new.recebimento_id and r.job_id = new.job_id
      and (new.estornado_em is not null or r.estornado_em is null)
  ) then
    raise exception 'O recebimento da baixa precisa ser deste job e estar em vigor.';
  end if;
  return new;
end $$;

comment on function public.baixas_sem_nota_protege() is
  'T-168 (interna): na entrada, job válido e recebimento do mesmo job (em vigor, se a baixa está em vigor); depois, só o '
  'estorno muda, uma vez.';

create trigger baixas_sem_nota_protege before insert or update on public.baixas_sem_nota
for each row execute function public.baixas_sem_nota_protege();

-- P-168-07: com baixa sem nota em vigor, o job não recebe nota nem invoice (vale para registrar_emissao e qualquer outro
-- caminho que crie o vínculo). Gatilho novo: registrar_emissao não é recriada.
create function public.documento_fiscal_jobs_pago_sem_nota() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.baixas_sem_nota b where b.job_id = new.job_id and b.estornado_em is null) then
    raise exception 'Este job foi pago sem nota: estorne a baixa antes de emitir.';
  end if;
  return new;
end $$;

comment on function public.documento_fiscal_jobs_pago_sem_nota() is
  'T-168 P-168-07 (interna): recusa nota ou invoice nova para job com baixa sem nota em vigor.';

create trigger documento_fiscal_jobs_pago_sem_nota before insert on public.documento_fiscal_jobs
for each row execute function public.documento_fiscal_jobs_pago_sem_nota();

-- O recebimento gravado pela baixa em vigor não se estorna sozinho (o job ficaria "Pago sem nota" com saldo): estorna-se
-- a baixa, que estorna os dois. estornar_baixa_sem_nota estorna a baixa antes, então passa. Gatilho novo:
-- estornar_recebimento não é recriada.
create function public.recebimentos_da_baixa() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.estornado_em is null and new.estornado_em is not null and exists (
    select 1 from public.baixas_sem_nota b where b.recebimento_id = old.id and b.estornado_em is null
  ) then
    raise exception 'Este pagamento é da baixa sem nota: estorne a baixa.';
  end if;
  return new;
end $$;

comment on function public.recebimentos_da_baixa() is
  'T-168 (interna): o recebimento de uma baixa sem nota em vigor só se estorna junto com a baixa.';

create trigger recebimentos_da_baixa before update on public.recebimentos
for each row execute function public.recebimentos_da_baixa();

revoke all on function public.baixas_sem_nota_protege() from public, anon, authenticated, service_role;
revoke all on function public.documento_fiscal_jobs_pago_sem_nota() from public, anon, authenticated, service_role;
revoke all on function public.recebimentos_da_baixa() from public, anon, authenticated, service_role;

-- 3. dar_baixa_sem_nota -----------------------------------------------------------------------------------------------------
-- p_data e p_forma só contam quando há saldo (a baixa grava um recebimento com ele); sem saldo, são ignorados.
-- p_motivo: observação opcional (vazio = nulo).
-- Tudo sob a trava do job (job_travar): as conferências de baixaSemNotaCabe são refeitas aqui, com as notas em vigor
-- contadas em documento_fiscal_jobs; registrar_emissao e registrar_recebimentos travam o mesmo job, então nenhuma nota
-- nem pagamento entra no meio.

create function public.dar_baixa_sem_nota(
  p_job_id uuid, p_data date default null, p_forma text default null, p_motivo text default null
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu     uuid := public.pessoa_atual_id();
  v_forma  text := btrim(coalesce(p_forma, ''));
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_job    public.jobs;
  v_f      record;
  v_pago   numeric(14,2);
  v_saldo  numeric(14,2);
  v_rec    uuid;
  v_baixa  uuid;
begin
  if v_eu is null or not public.tem_perfil('{financeiro}') then
    raise exception 'Só o financeiro dá baixa sem nota.' using errcode = '42501';
  end if;
  if p_job_id is null then
    raise exception 'Job não encontrado.';
  end if;

  -- baixaSemNotaCabe, na mesma ordem.
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null or v_job.cancelado_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  select * into v_f from public.faturamento_job(p_job_id);   -- recusa job sem a cópia congelada
  if v_f.fj_valor is null or v_f.fj_valor <= 0 then
    raise exception 'Trabalho sem cobrança não tem baixa.';
  end if;
  if v_f.fj_pessoa_fisica then
    raise exception 'Pessoa física não recebe nota: registre o pagamento.';
  end if;
  if v_f.fj_documento = 'sem' then
    raise exception 'Cliente sem emissão de nota: registre o pagamento.';
  end if;
  if exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = p_job_id and d.estornado_em is null
  ) then
    raise exception 'Este job já tem nota emitida: estorne a nota antes.';
  end if;
  if exists (select 1 from public.baixas_sem_nota b where b.job_id = p_job_id and b.estornado_em is null) then
    raise exception 'Este job já foi pago sem nota.';
  end if;
  if v_job.liberado_em is null and not v_f.fj_antecipado then
    raise exception 'A baixa sem nota é para job já liberado ou de cliente que paga antes.';
  end if;

  -- validarBaixaSemNota: a observação.
  if char_length(coalesce(v_motivo, '')) > 500 then
    raise exception 'A observação pode ter até 500 caracteres.';
  end if;

  -- P-168-04: o saldo inteiro (sem baixa parcial); pago acima do valor dá saldo zero.
  select coalesce(sum(r.valor), 0) into v_pago
  from public.recebimentos r where r.job_id = p_job_id and r.estornado_em is null;
  v_saldo := greatest(v_f.fj_valor - v_pago, 0);

  perform set_config('app.contexto', format('baixa sem nota do job %s', coalesce(v_job.numero::text, '?')), true);

  if v_saldo > 0 then
    -- Com saldo: as mesmas frases de registrar_recebimentos (e a data antiga de validarBaixaSemNota).
    if p_data is null then
      raise exception 'Informe a data.';
    end if;
    if p_data > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'A data do pagamento não pode ser no futuro.';
    end if;
    if p_data < date '2020-01-01' then
      raise exception 'A data do pagamento está muito antiga. Confira o ano.';
    end if;
    if v_forma = '' then
      raise exception 'Escolha a forma de pagamento.';
    end if;
    if not exists (select 1 from public.formas_pagamento f where f.codigo = v_forma and f.uso_cliente and f.ativo) then
      raise exception 'Esta forma de pagamento não está disponível para clientes.';
    end if;
    insert into public.recebimentos (job_id, documento_fiscal_id, valor, moeda, data, forma_pagamento)
    values (p_job_id, null, v_saldo, v_f.fj_moeda, p_data, v_forma)
    returning id into v_rec;
  end if;

  insert into public.baixas_sem_nota (job_id, recebimento_id, motivo, criado_por)
  values (p_job_id, v_rec, v_motivo, v_eu)
  returning id into v_baixa;

  -- Como a emissão: o aviso "faturar" do comercial não pede mais nada. Nenhum aviso novo.
  update public.avisos set lido_em = now() where job_id = p_job_id and tipo = 'faturar' and lido_em is null;

  return jsonb_build_object('baixa_id', v_baixa, 'recebimento_id', v_rec, 'valor', v_saldo);
end $$;

comment on function public.dar_baixa_sem_nota(uuid, date, text, text) is
  'T-168 (P-168-04 a 07): baixa sem nota. Só o financeiro. Job ativo, com valor, de empresa com nota ou invoice, sem nota '
  'em vigor nem baixa em vigor, liberado ou de cliente que paga antes. Grava um recebimento com o saldo (data e forma '
  'obrigatórias só então) e a marca; marca como lidos os avisos "faturar" do job. Devolve {baixa_id, recebimento_id, valor}.';

-- 4. estornar_baixa_sem_nota ------------------------------------------------------------------------------------------------
-- P-168-06: coordenação e financeiro, motivo obrigatório. Estorna a baixa e, se o recebimento dela estiver em vigor, ele
-- também, com o mesmo motivo: o job volta ao que era antes (em geral, "A faturar"). Vale também em job cancelado (como
-- estornar_recebimento: é por onde a devolução se registra).

create function public.estornar_baixa_sem_nota(p_id uuid, p_motivo text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu      uuid := public.pessoa_atual_id();
  v_motivo  text := btrim(coalesce(p_motivo, ''));
  v_job     uuid;
  v_travado public.jobs;
  v_baixa   public.baixas_sem_nota;
  v_rec     public.recebimentos;
  v_estorna boolean := false;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro estornam a baixa sem nota.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo do estorno.';
  end if;
  select b.job_id into v_job from public.baixas_sem_nota b where b.id = p_id;
  if v_job is null then
    raise exception 'Baixa sem nota não encontrada.';
  end if;

  -- O job antes da baixa e do recebimento (a mesma ordem de trava de todas as funções do financeiro).
  v_travado := public.job_travar(v_job);
  begin
    select * into v_baixa from public.baixas_sem_nota b where b.id = p_id for update;
    if v_baixa.recebimento_id is not null then
      select * into v_rec from public.recebimentos r where r.id = v_baixa.recebimento_id for update;
    end if;
  exception when lock_not_available then
    raise exception 'A baixa sem nota está sendo gravada por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;
  if v_baixa.estornado_em is not null then
    raise exception 'Esta baixa sem nota já foi estornada.';
  end if;

  perform set_config('app.contexto', format('baixa sem nota estornada (job %s)', coalesce(v_travado.numero::text, '?')), true);
  update public.baixas_sem_nota
  set estornado_em = now(), estornado_por = v_eu, motivo_estorno = v_motivo
  where id = v_baixa.id;

  if v_rec.id is not null and v_rec.estornado_em is null then
    update public.recebimentos
    set estornado_em = now(), estornado_por = v_eu, motivo_estorno = v_motivo
    where id = v_rec.id;
    v_estorna := true;
  end if;

  return jsonb_build_object('baixa_id', v_baixa.id, 'job_id', v_job, 'recebimento_estornado', v_estorna);
end $$;

comment on function public.estornar_baixa_sem_nota(uuid, text) is
  'T-168 (P-168-06): estorna a baixa sem nota (motivo obrigatório) e, com ela, o recebimento que ela gravou. '
  'Coordenação e financeiro. Nada se apaga. Devolve {baixa_id, job_id, recebimento_estornado}.';

revoke all on function public.dar_baixa_sem_nota(uuid, date, text, text) from public, anon, authenticated, service_role;
grant execute on function public.dar_baixa_sem_nota(uuid, date, text, text) to authenticated;
revoke all on function public.estornar_baixa_sem_nota(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.estornar_baixa_sem_nota(uuid, text) to authenticated;

-- 5. Permissões da tabela ----------------------------------------------------------------------------------------------------
-- Leitura do financeiro do cliente: coordenação, comercial (precisa ver "Pago sem nota" para não emitir nota) e financeiro.
-- Grava só pelas funções. Ninguém apaga, nem a chave de serviço (que lê, insere e altera para os dados de teste).

alter table public.baixas_sem_nota enable row level security;

create policy baixas_sem_nota_leitura on public.baixas_sem_nota
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

revoke all on table public.baixas_sem_nota from public, anon, authenticated, service_role;
grant select on table public.baixas_sem_nota to authenticated;
grant select, insert, update on table public.baixas_sem_nota to service_role;

-- 6. Auditoria: com valores (a observação não é dado sensível). ------------------------------------------------------------

select public.ativar_auditoria('public.baixas_sem_nota');
