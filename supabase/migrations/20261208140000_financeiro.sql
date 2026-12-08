-- T-83 (N-51, parte A2) — Banco do financeiro: notas e invoices, vínculo nota × job, recebimentos, pendências de
-- faturamento, pagamentos a fornecedores, custos e metas do mês, e o comprovante do cliente no job. Regras: AGENTS.md
-- (regras 3, 5, 6 e 7), docs/03, docs/07, docs/14 §2.1, §3.1, §8, §11, §13 e §14, gestao/tarefas/T-83.md (R1 a R16,
-- D1 a D13, Plano §2 a §7).
--
-- Só acrescenta: a versão publicada, que não conhece as tabelas nem a coluna nova, continua funcionando. Nada antigo
-- migra (R12): as tabelas nascem vazias, sem id_legado.
--
-- Sem funções de transição (R2, D1): o app só LÊ as 6 tabelas de lançamento; quem grava são as funções security
-- definer das telas (T-85 custo manual, T-86 emissão e pendências, T-87 recebimento, T-88 financeiro do job, T-89
-- pagamento a fornecedor), que conferem o perfil. A exceção são as metas do mês, gravadas direto pela coordenação e
-- pelo financeiro. Os gatilhos daqui valem para todos (inclusive a chave de serviço) e guardam só a integridade:
-- moeda e cliente do job, estorno sem volta, lançamento que não se edita, custo pago congelado.
--
-- Dinheiro (R3, D2): numeric(14,2) com a moeda na mesma linha. Lançamento em outra moeda guarda o valor em reais
-- (valor_brl) e, quando há, a cotação do dia (reais por 1 unidade da moeda, 4 casas): valor_brl = round(valor *
-- cotacao, 2), igual a paraReais (src/domain/cambio.ts). Em reais, nem cotação nem valor em reais à parte.
--
-- Quem lê (§5 do Plano): coordenação, comercial e financeiro o financeiro do cliente; só coordenação e financeiro os
-- custos, os pagamentos a fornecedores e as metas. Executor e visitante: nada. Ninguém apaga.

-- 1. Enums (docs/14 §11) ----------------------------------------------------------------------------------------------

create type public.tipo_nota as enum ('nf', 'invoice');
create type public.pendencia_faturamento as enum ('pc', 'dados', 'aprov', 'outro');

-- 2. Comprovante do cliente no job (R8, D11) --------------------------------------------------------------------------
-- Chave do objeto no bucket comprovantes-recebimento. Sem grant novo: grava só a função da T-88.

alter table public.jobs
  add column comprovante_path text,
  add constraint jobs_comprovante_path check (comprovante_path is null or btrim(comprovante_path) <> '');

comment on column public.jobs.comprovante_path is
  'T-83 R8: chave do comprovante de pagamento do cliente no bucket "comprovantes-recebimento" (não é URL).';

-- 3. documentos_fiscais (nota ou invoice; uma nota mensal cobre vários jobs) -------------------------------------------

create table public.documentos_fiscais (
  id             uuid primary key default gen_random_uuid(),
  cliente_id     uuid not null references public.clientes (id) on delete restrict,
  tipo           public.tipo_nota not null,
  numero         text not null,
  emissao        date not null,
  vencimento     date,                                    -- nulo = sem data ("A receber", T-49 R2 item 7)
  valor          numeric(14,2) not null,
  moeda          public.moeda not null,
  descricao      text,
  pdf_path       text,                                    -- chave no bucket "notas"
  estornado_em   timestamptz,
  estornado_por  uuid references public.pessoas (id) on delete restrict,
  motivo_estorno text,
  criado_por     uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em      timestamptz not null default now(),
  atualizado_em  timestamptz not null default now(),
  constraint documentos_fiscais_id_moeda unique (id, moeda),
  constraint documentos_fiscais_numero check (btrim(numero) <> ''),
  constraint documentos_fiscais_valor check (valor > 0),
  constraint documentos_fiscais_descricao check (descricao is null or btrim(descricao) <> ''),
  constraint documentos_fiscais_pdf check (pdf_path is null or btrim(pdf_path) <> ''),
  constraint documentos_fiscais_estorno check (
    (estornado_em is null and estornado_por is null and motivo_estorno is null)
    or (estornado_em is not null and estornado_por is not null and btrim(coalesce(motivo_estorno, '')) <> '')
  )
);

comment on table public.documentos_fiscais is
  'T-83: nota fiscal ou invoice emitida, na moeda dos jobs que cobre (documento_fiscal_jobs). Não se apaga nem se '
  'edita: errada, estorna (estornado_em/_por, motivo) e emite de novo; só o PDF pode ser anexado ou trocado depois.';
comment on column public.documentos_fiscais.pdf_path is 'Chave do PDF no bucket "notas" (não é URL).';

-- D10: o mesmo número não vale duas vezes, a não ser que a primeira tenha sido estornada.
create unique index documentos_fiscais_numero_em_vigor on public.documentos_fiscais (tipo, numero)
  where estornado_em is null;
create index documentos_fiscais_cliente on public.documentos_fiscais (cliente_id);

-- 4. documento_fiscal_jobs (D9: parte de cada job na nota) ------------------------------------------------------------

create table public.documento_fiscal_jobs (
  id                  uuid primary key default gen_random_uuid(),
  documento_fiscal_id uuid not null,
  job_id              uuid not null references public.jobs (id) on delete restrict,
  valor               numeric(14,2) not null,
  moeda               public.moeda not null,
  criado_por          uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  -- D8: a moeda do vínculo é a da nota (e o gatilho confere que é a do job).
  constraint documento_fiscal_jobs_nota foreign key (documento_fiscal_id, moeda)
    references public.documentos_fiscais (id, moeda) on delete restrict,
  constraint documento_fiscal_jobs_unico unique (documento_fiscal_id, job_id),
  constraint documento_fiscal_jobs_valor check (valor > 0)
);

comment on table public.documento_fiscal_jobs is
  'T-83 D9: jobs cobertos por cada nota, com a parte do job no valor. Um job pode estar em mais de uma nota '
  '(estorno e reemissão). A soma dos vínculos = valor da nota é conferida pela função de emissão (T-86).';

create index documento_fiscal_jobs_job on public.documento_fiscal_jobs (job_id);

-- 5. recebimentos -----------------------------------------------------------------------------------------------------

create table public.recebimentos (
  id                  uuid primary key default gen_random_uuid(),
  job_id              uuid not null references public.jobs (id) on delete restrict,
  -- Nulo: pessoa física, job sem emissão ou pagamento adiantado antes da nota (R16).
  documento_fiscal_id uuid references public.documentos_fiscais (id) on delete restrict,
  valor               numeric(14,2) not null,
  moeda               public.moeda not null,
  data                date not null,
  forma_pagamento     text not null references public.formas_pagamento (codigo) on update cascade on delete restrict,
  cotacao             numeric(10,4),
  valor_brl           numeric(14,2),
  estornado_em        timestamptz,
  estornado_por       uuid references public.pessoas (id) on delete restrict,
  motivo_estorno      text,
  criado_por          uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  constraint recebimentos_valor check (valor > 0),
  constraint recebimentos_cotacao check (cotacao is null or cotacao > 0),
  constraint recebimentos_valor_brl check (valor_brl is null or valor_brl >= 0),
  constraint recebimentos_em_reais check (
    (moeda = 'BRL' and cotacao is null and valor_brl is null)
    or (moeda <> 'BRL' and valor_brl is not null and (cotacao is null or valor_brl = round(valor * cotacao, 2)))
  ),
  constraint recebimentos_estorno check (
    (estornado_em is null and estornado_por is null and motivo_estorno is null)
    or (estornado_em is not null and estornado_por is not null and btrim(coalesce(motivo_estorno, '')) <> '')
  )
);

comment on table public.recebimentos is
  'T-83: dinheiro recebido do cliente por job, na moeda do job. Em outra moeda, com o valor em reais e a cotação do '
  'dia (D2). Não se apaga nem se edita: errado, estorna e registra de novo (D3, D4).';
comment on column public.recebimentos.cotacao is 'Reais por 1 unidade da moeda, no dia do recebimento (nulo em reais).';
comment on column public.recebimentos.valor_brl is
  'Valor em reais (nulo em reais). Com cotação, igual a round(valor * cotacao, 2).';

create index recebimentos_job on public.recebimentos (job_id);
create index recebimentos_documento_fiscal on public.recebimentos (documento_fiscal_id);
create index recebimentos_data on public.recebimentos (data);

-- 6. pendencias_faturamento (R9) ----------------------------------------------------------------------------------------

create table public.pendencias_faturamento (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid not null references public.jobs (id) on delete restrict,
  tipo          public.pendencia_faturamento not null,
  texto         text,                                     -- "outro" sem texto aparece como "Pendência" (T-49 R8)
  resolvida_em  timestamptz,
  resolvida_por uuid references public.pessoas (id) on delete restrict,
  criado_por    uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint pendencias_faturamento_texto check (texto is null or btrim(texto) <> ''),
  constraint pendencias_faturamento_resolvida check (resolvida_por is null or resolvida_em is not null)
);

comment on table public.pendencias_faturamento is
  'T-83 R9: o que impede emitir a nota do job (pedido de compra, dados, aprovação, outro). Uma aberta por job; '
  'resolver não apaga (resolvida_em/_por).';

create unique index pendencias_faturamento_aberta on public.pendencias_faturamento (job_id) where resolvida_em is null;

-- 7. pagamentos_fornecedores (R11) ------------------------------------------------------------------------------------

create table public.pagamentos_fornecedores (
  id              uuid primary key default gen_random_uuid(),
  fornecedor_id   uuid not null references public.pessoas (id) on delete restrict,
  valor           numeric(14,2) not null,
  moeda           public.moeda not null,
  data            date not null,
  -- A do cadastro do fornecedor; nulo = o cadastro não informa.
  forma_pagamento text references public.formas_pagamento (codigo) on update cascade on delete restrict,
  cotacao         numeric(10,4),
  valor_brl       numeric(14,2),
  estornado_em    timestamptz,
  estornado_por   uuid references public.pessoas (id) on delete restrict,
  motivo_estorno  text,
  criado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  constraint pagamentos_fornecedores_id_fornecedor_moeda unique (id, fornecedor_id, moeda),
  constraint pagamentos_fornecedores_valor check (valor > 0),
  constraint pagamentos_fornecedores_cotacao check (cotacao is null or cotacao > 0),
  constraint pagamentos_fornecedores_valor_brl check (valor_brl is null or valor_brl >= 0),
  constraint pagamentos_fornecedores_em_reais check (
    (moeda = 'BRL' and cotacao is null and valor_brl is null)
    or (moeda <> 'BRL' and valor_brl is not null and (cotacao is null or valor_brl = round(valor * cotacao, 2)))
  ),
  constraint pagamentos_fornecedores_estorno check (
    (estornado_em is null and estornado_por is null and motivo_estorno is null)
    or (estornado_em is not null and estornado_por is not null and btrim(coalesce(motivo_estorno, '')) <> '')
  )
);

comment on table public.pagamentos_fornecedores is
  'T-83: pagamento feito a um fornecedor externo (só a data; a forma vem do cadastro; sem comprovante, R11). Quita '
  'os custos que apontam para ele. Não se apaga nem se edita: errado, estorna e os custos voltam ao "a pagar".';

create index pagamentos_fornecedores_fornecedor on public.pagamentos_fornecedores (fornecedor_id);
create index pagamentos_fornecedores_data on public.pagamentos_fornecedores (data);

-- 8. custos (D-07, D6, D7) --------------------------------------------------------------------------------------------
-- O custo calculado vive em src/domain; a linha só é gravada quando alguém informa o custo à mão (T-85) ou quando o
-- pagamento é registrado (T-89), e congela enquanto o pagamento estiver em vigor (bug 4). Um custo por origem (bug 5).

create table public.custos (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.jobs (id) on delete restrict,
  -- Origem, exatamente uma (R7): parte de etapa; destino sem etapa (cotação, apostilamento); intérprete.
  parte_id        uuid unique references public.job_etapa_partes (id) on delete restrict,
  destino_id      uuid unique references public.orcamento_item_destinos (id) on delete restrict,
  profissional_id uuid unique references public.orcamento_destino_profissionais (id) on delete restrict,
  fornecedor_id   uuid not null references public.pessoas (id) on delete restrict,
  regra_id        uuid references public.regras_cobranca (id) on delete restrict,
  valor_calculado numeric(14,2),                          -- da cotação ou da regra
  valor_manual    numeric(14,2),                          -- informado à mão (prioridade; ex-custoMan)
  valor_final     numeric(14,2) not null,
  moeda           public.moeda not null,
  vencimento      date,
  calculado_em    timestamptz,
  pagamento_id    uuid,
  criado_por      uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  -- D8: o pagamento é do mesmo fornecedor e da mesma moeda (pagamento nulo: a chave não confere).
  constraint custos_pagamento foreign key (pagamento_id, fornecedor_id, moeda)
    references public.pagamentos_fornecedores (id, fornecedor_id, moeda) on delete restrict,
  constraint custos_origem check (num_nonnulls(parte_id, destino_id, profissional_id) = 1),
  constraint custos_valores check (
    (valor_calculado is null or valor_calculado >= 0) and (valor_manual is null or valor_manual >= 0)
    and valor_final >= 0
  ),
  constraint custos_valor_final check (
    (valor_manual is not null and valor_final = valor_manual)
    or (valor_manual is null and valor_calculado is not null and valor_final = valor_calculado)
  )
);

comment on table public.custos is
  'T-83 (D-07): custo do fornecedor externo por parte, destino sem etapa ou intérprete. Gravado só no custo manual ou '
  'no pagamento; com o pagamento em vigor não muda; com o pagamento estornado volta ao "a pagar". Custo zero vale.';
comment on column public.custos.valor_final is 'O manual, se houver; senão o calculado.';

create index custos_job on public.custos (job_id);
create index custos_fornecedor on public.custos (fornecedor_id);
create index custos_pagamento on public.custos (pagamento_id);

-- 9. metas_mensais (R10) -----------------------------------------------------------------------------------------------
-- Meta de faturamento por mês, em reais (os totais do mês são em reais, R4).

create table public.metas_mensais (
  mes           date primary key,
  valor         numeric(14,2) not null,
  moeda         public.moeda not null default 'BRL',
  criado_por    uuid default public.pessoa_atual_id() references public.pessoas (id) on delete restrict,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint metas_mensais_mes check (extract(day from mes) = 1),
  constraint metas_mensais_valor check (valor >= 0),
  constraint metas_mensais_moeda check (moeda = 'BRL')
);

comment on table public.metas_mensais is
  'T-83 R10: meta de faturamento do mês (mes = dia 1), em reais. Gravam coordenação e financeiro; não se apaga.';

-- 10. atualizado_em -----------------------------------------------------------------------------------------------------

create trigger documentos_fiscais_atualizado_em before update on public.documentos_fiscais
for each row execute function public.tocar_atualizado_em();
create trigger documento_fiscal_jobs_atualizado_em before update on public.documento_fiscal_jobs
for each row execute function public.tocar_atualizado_em();
create trigger recebimentos_atualizado_em before update on public.recebimentos
for each row execute function public.tocar_atualizado_em();
create trigger pendencias_faturamento_atualizado_em before update on public.pendencias_faturamento
for each row execute function public.tocar_atualizado_em();
create trigger pagamentos_fornecedores_atualizado_em before update on public.pagamentos_fornecedores
for each row execute function public.tocar_atualizado_em();
create trigger custos_atualizado_em before update on public.custos
for each row execute function public.tocar_atualizado_em();
create trigger metas_mensais_atualizado_em before update on public.metas_mensais
for each row execute function public.tocar_atualizado_em();

-- 11. Gatilhos de integridade (D12; Plano §4) ----------------------------------------------------------------------------
-- security definer: leem jobs, orcamentos, pessoas e formas_pagamento sem depender da RLS de quem grava.

-- Interna: moeda e cliente do job para o financeiro (D5). Recusa job inexistente, com a aprovação desfeita ou sem a
-- cópia congelada da aprovação (que guarda a moeda do job).
create function public.financeiro_job(p_job_id uuid)
returns table (job_moeda public.moeda, job_cliente_id uuid)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_job public.jobs;
begin
  select * into v_job from public.jobs j where j.id = p_job_id;
  if not found then
    raise exception 'Job não encontrado.';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job foi desfeita.';
  end if;
  if v_job.orcamento_aprovado is null or nullif(v_job.orcamento_aprovado ->> 'moeda', '') is null then
    raise exception 'Este job não tem a cópia do orçamento aprovado.';
  end if;
  return query
    select (v_job.orcamento_aprovado ->> 'moeda')::public.moeda, o.cliente_id
    from public.orcamentos o where o.id = v_job.orcamento_id;
end $$;

comment on function public.financeiro_job(uuid) is
  'T-83 D5 (interna): moeda (cópia congelada da aprovação) e cliente (orçamento) do job; recusa job inexistente, sem '
  'cópia ou com a aprovação desfeita.';

-- Colunas que mudam no estorno (D3).
create function public.financeiro_so_estorno(p_antes jsonb, p_depois jsonb, p_outras text[] default '{}')
returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select (p_antes - (array['estornado_em', 'estornado_por', 'motivo_estorno', 'atualizado_em'] || p_outras))
       = (p_depois - (array['estornado_em', 'estornado_por', 'motivo_estorno', 'atualizado_em'] || p_outras))
$$;

comment on function public.financeiro_so_estorno(jsonb, jsonb, text[]) is
  'T-83 D3/D4 (interna): entre as duas versões da linha, só mudaram o estorno, atualizado_em e as colunas dadas?';

-- Nota em vigor que cobre o job, na moeda dada? (recebimento ligado a nota).
create function public.financeiro_confere_nota(p_documento_fiscal_id uuid, p_job_id uuid, p_moeda public.moeda)
returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_nota public.documentos_fiscais;
begin
  select * into v_nota from public.documentos_fiscais d where d.id = p_documento_fiscal_id;
  if not found then
    raise exception 'Nota não encontrada.';
  end if;
  if v_nota.estornado_em is not null then
    raise exception 'Esta nota foi estornada.';
  end if;
  if not exists (
    select 1 from public.documento_fiscal_jobs v
    where v.documento_fiscal_id = p_documento_fiscal_id and v.job_id = p_job_id
  ) then
    raise exception 'A nota não cobre este job.';
  end if;
  if v_nota.moeda is distinct from p_moeda then
    raise exception 'A moeda do recebimento precisa ser a da nota.';
  end if;
end $$;

comment on function public.financeiro_confere_nota(uuid, uuid, public.moeda) is
  'T-83 (interna): a nota existe, está em vigor, cobre o job e é da moeda dada; senão, recusa.';

-- Nota ou invoice: depois de registrada, só o PDF (anexar ou trocar) e o estorno mudam (D4); estornada não muda.
create function public.documentos_fiscais_protege() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if old.estornado_em is not null then
    raise exception 'Este lançamento já foi estornado.';
  end if;
  if not public.financeiro_so_estorno(to_jsonb(old), to_jsonb(new), array['pdf_path']) then
    raise exception 'Lançamento registrado não se altera: estorne e registre de novo.';
  end if;
  return new;
end $$;

create trigger documentos_fiscais_protege before update on public.documentos_fiscais
for each row execute function public.documentos_fiscais_protege();

-- Vínculo nota × job: nota em vigor, job ativo e com a cópia, mesma moeda e mesmo cliente. Não se altera.
create function public.documento_fiscal_jobs_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_nota    public.documentos_fiscais;
  v_moeda   public.moeda;
  v_cliente uuid;
begin
  if tg_op = 'UPDATE' then
    raise exception 'O vínculo da nota com o job não se altera: estorne a nota e emita de novo.';
  end if;
  select * into v_nota from public.documentos_fiscais d where d.id = new.documento_fiscal_id;
  if not found then
    raise exception 'Nota não encontrada.';
  end if;
  if v_nota.estornado_em is not null then
    raise exception 'Esta nota foi estornada.';
  end if;
  select f.job_moeda, f.job_cliente_id into v_moeda, v_cliente from public.financeiro_job(new.job_id) f;
  if new.moeda is distinct from v_moeda then
    raise exception 'A moeda da nota precisa ser a do job.';
  end if;
  if v_nota.cliente_id is distinct from v_cliente then
    raise exception 'A nota precisa ser do mesmo cliente do job.';
  end if;
  return new;
end $$;

create trigger documento_fiscal_jobs_valida before insert or update on public.documento_fiscal_jobs
for each row execute function public.documento_fiscal_jobs_valida();

-- Recebimento: na entrada, job ativo e com a cópia, moeda do job, forma do cliente e nota (se houver) válida. Depois,
-- só o estorno ou a nota de vazio para uma nota válida (pagamento adiantado, R16); estornado não muda.
create function public.recebimentos_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_moeda   public.moeda;
  v_cliente uuid;
begin
  if tg_op = 'UPDATE' then
    if old.estornado_em is not null then
      raise exception 'Este lançamento já foi estornado.';
    end if;
    if not public.financeiro_so_estorno(to_jsonb(old), to_jsonb(new), array['documento_fiscal_id'])
       or (new.documento_fiscal_id is distinct from old.documento_fiscal_id and old.documento_fiscal_id is not null) then
      raise exception 'Lançamento registrado não se altera: estorne e registre de novo.';
    end if;
    if new.documento_fiscal_id is distinct from old.documento_fiscal_id then
      perform public.financeiro_confere_nota(new.documento_fiscal_id, new.job_id, new.moeda);
    end if;
    return new;
  end if;

  select f.job_moeda, f.job_cliente_id into v_moeda, v_cliente from public.financeiro_job(new.job_id) f;
  if new.moeda is distinct from v_moeda then
    raise exception 'A moeda do recebimento precisa ser a do job.';
  end if;
  if not exists (select 1 from public.formas_pagamento p where p.codigo = new.forma_pagamento and p.uso_cliente) then
    raise exception 'Esta forma de pagamento não é de cliente.';
  end if;
  if new.documento_fiscal_id is not null then
    perform public.financeiro_confere_nota(new.documento_fiscal_id, new.job_id, new.moeda);
  end if;
  return new;
end $$;

create trigger recebimentos_valida before insert or update on public.recebimentos
for each row execute function public.recebimentos_valida();

-- Pendência: na entrada, job ativo e com a cópia. Depois, só resolver (de vazio para preenchido).
create function public.pendencias_faturamento_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if old.resolvida_em is not null then
      raise exception 'Esta pendência já foi resolvida.';
    end if;
    if (to_jsonb(old) - array['resolvida_em', 'resolvida_por', 'atualizado_em'])
       is distinct from (to_jsonb(new) - array['resolvida_em', 'resolvida_por', 'atualizado_em']) then
      raise exception 'A pendência não se altera: resolva e abra outra.';
    end if;
    return new;
  end if;
  perform 1 from public.financeiro_job(new.job_id);
  return new;
end $$;

create trigger pendencias_faturamento_valida before insert or update on public.pendencias_faturamento
for each row execute function public.pendencias_faturamento_valida();

-- Pagamento a fornecedor: na entrada, fornecedor externo e forma de fornecedor. Depois, só o estorno.
create function public.pagamentos_fornecedores_valida() returns trigger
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
  if not exists (select 1 from public.pessoas p where p.id = new.fornecedor_id and p.tipo = 'EXT') then
    raise exception 'O pagamento é para fornecedor externo.';
  end if;
  if new.forma_pagamento is not null and not exists (
    select 1 from public.formas_pagamento p where p.codigo = new.forma_pagamento and p.uso_fornecedor
  ) then
    raise exception 'Esta forma de pagamento não é de fornecedor.';
  end if;
  return new;
end $$;

create trigger pagamentos_fornecedores_valida before insert or update on public.pagamentos_fornecedores
for each row execute function public.pagamentos_fornecedores_valida();

-- Custo (D6, D7): fornecedor externo; origem do próprio job; job e origem não mudam; pago (pagamento em vigor) não
-- muda; pagamento novo precisa estar em vigor.
create function public.custos_valida() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orcamento uuid;
  v_ok        boolean;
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

  if new.pagamento_id is not null and (tg_op = 'INSERT' or new.pagamento_id is distinct from old.pagamento_id)
     and exists (select 1 from public.pagamentos_fornecedores p where p.id = new.pagamento_id and p.estornado_em is not null) then
    raise exception 'Este pagamento foi estornado.';
  end if;
  return new;
end $$;

create trigger custos_valida before insert or update on public.custos
for each row execute function public.custos_valida();

-- Meta: o mês não muda (a tela grava por upsert, que repete o mês).
create function public.metas_mensais_protege() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.mes is distinct from old.mes or new.criado_por is distinct from old.criado_por
     or new.criado_em is distinct from old.criado_em then
    raise exception 'O mês e a criação da meta não mudam.';
  end if;
  return new;
end $$;

create trigger metas_mensais_protege before update on public.metas_mensais
for each row execute function public.metas_mensais_protege();

revoke all on function public.financeiro_job(uuid) from public, anon, authenticated, service_role;
revoke all on function public.financeiro_so_estorno(jsonb, jsonb, text[]) from public, anon, authenticated, service_role;
revoke all on function public.financeiro_confere_nota(uuid, uuid, public.moeda)
  from public, anon, authenticated, service_role;
revoke all on function public.documentos_fiscais_protege() from public, anon, authenticated, service_role;
revoke all on function public.documento_fiscal_jobs_valida() from public, anon, authenticated, service_role;
revoke all on function public.recebimentos_valida() from public, anon, authenticated, service_role;
revoke all on function public.pendencias_faturamento_valida() from public, anon, authenticated, service_role;
revoke all on function public.pagamentos_fornecedores_valida() from public, anon, authenticated, service_role;
revoke all on function public.custos_valida() from public, anon, authenticated, service_role;
revoke all on function public.metas_mensais_protege() from public, anon, authenticated, service_role;

-- 12. Permissões (Plano §5; docs/14 §3.1) ------------------------------------------------------------------------------

alter table public.documentos_fiscais enable row level security;
alter table public.documento_fiscal_jobs enable row level security;
alter table public.recebimentos enable row level security;
alter table public.pendencias_faturamento enable row level security;
alter table public.pagamentos_fornecedores enable row level security;
alter table public.custos enable row level security;
alter table public.metas_mensais enable row level security;

-- Financeiro do cliente: coordenação, comercial (emite a nota) e financeiro leem.
create policy documentos_fiscais_leitura on public.documentos_fiscais
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));
create policy documento_fiscal_jobs_leitura on public.documento_fiscal_jobs
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));
create policy recebimentos_leitura on public.recebimentos
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));
create policy pendencias_faturamento_leitura on public.pendencias_faturamento
for select to authenticated
using ((select public.tem_perfil('{coordenacao,comercial,financeiro}')));

-- Custos e pagamentos a fornecedor: só coordenação e financeiro.
create policy pagamentos_fornecedores_leitura on public.pagamentos_fornecedores
for select to authenticated
using ((select public.tem_perfil('{coordenacao,financeiro}')));
create policy custos_leitura on public.custos
for select to authenticated
using ((select public.tem_perfil('{coordenacao,financeiro}')));

-- Metas: coordenação e financeiro leem e gravam (T-32); o comercial não vê (provisório 6 da spec).
create policy metas_mensais_leitura on public.metas_mensais
for select to authenticated
using ((select public.tem_perfil('{coordenacao,financeiro}')));
create policy metas_mensais_insercao on public.metas_mensais
for insert to authenticated
with check ((select public.tem_perfil('{coordenacao,financeiro}')));
create policy metas_mensais_alteracao on public.metas_mensais
for update to authenticated
using ((select public.tem_perfil('{coordenacao,financeiro}')))
with check ((select public.tem_perfil('{coordenacao,financeiro}')));

-- Privilégios explícitos (docs/14 §1.8). Os lançamentos só se gravam pelas funções das telas (D1). Na meta, o mês
-- entra no update só porque o upsert da tela o repete (o gatilho recusa mudá-lo). Ninguém apaga, nem a chave de
-- serviço (que lê, insere e altera para os dados de teste).
revoke all on table
  public.documentos_fiscais, public.documento_fiscal_jobs, public.recebimentos, public.pendencias_faturamento,
  public.pagamentos_fornecedores, public.custos, public.metas_mensais
  from public, anon, authenticated, service_role;
grant select on table
  public.documentos_fiscais, public.documento_fiscal_jobs, public.recebimentos, public.pendencias_faturamento,
  public.pagamentos_fornecedores, public.custos, public.metas_mensais
  to authenticated;
grant insert (mes, valor), update (mes, valor) on table public.metas_mensais to authenticated;
grant select, insert, update on table
  public.documentos_fiscais, public.documento_fiscal_jobs, public.recebimentos, public.pendencias_faturamento,
  public.pagamentos_fornecedores, public.custos, public.metas_mensais
  to service_role;

-- 13. Auditoria (T-15; Plano §7): as 7, com valores (nenhuma guarda CPF, CNPJ nem conta). --------------------------------

select public.ativar_auditoria('public.documentos_fiscais');
select public.ativar_auditoria('public.documento_fiscal_jobs');
select public.ativar_auditoria('public.recebimentos');
select public.ativar_auditoria('public.pendencias_faturamento');
select public.ativar_auditoria('public.pagamentos_fornecedores');
select public.ativar_auditoria('public.custos');
select public.ativar_auditoria('public.metas_mensais', 'mes');
