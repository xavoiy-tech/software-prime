-- T-197 (PR 3) — O imposto fica gravado na nota (pergunta 5 de 30/12; P-197-02 e P-197-03). Regras:
-- gestao/tarefas/T-197.md, AGENTS.md (3, 5 e 7), docs/07 "Imposto" e docs/14 (§3.2, §4.13 e §8).
--
--   documento_fiscal_jobs.imposto                   o imposto da parte do job na nota. Nota nova sempre grava; nulo = nota
--                                                   emitida antes desta migração, que fica exatamente como está.
--   configuracao_empresa.imposto_notas_antigas_pct  o percentual das notas antigas (imposto nulo): cópia do padrão vigente
--                                                   no dia desta migração. Não muda quando o padrão mudar.
--   registrar_emissao                               recriada, mesma assinatura: grava o imposto de cada vínculo.
--
-- Nenhuma nota, vínculo, parcela ou recebimento existente é alterado, preenchido ou apagado. Nada muda na tela: o saldo só
-- passa a usar estes números no PR 4. Nenhuma tabela, função, política ou grant novo.
--
-- Espelho do domínio (mudar um exige mudar o outro):
--   impostoDoJob (financeiro.ts)       → invoice sem imposto; nota fiscal com o padrão atual.
--   totaisDaNota (emissaoDaNota.ts)    → o percentual aplicado uma vez sobre o total da nota, meio centavo para cima.

-- 1. O imposto de cada vínculo --------------------------------------------------------------------------------------------
-- Coluna nula, sem valor inicial: as linhas que existem não são regravadas. O gatilho documento_fiscal_jobs_valida segue
-- recusando qualquer alteração do vínculo, agora também do imposto. Leitura e auditoria: as da tabela.

alter table public.documento_fiscal_jobs
  add column imposto numeric(14,2),
  add constraint documento_fiscal_jobs_imposto check (imposto between 0 and valor);

comment on column public.documento_fiscal_jobs.imposto is
  'T-197: imposto da parte do job na nota, gravado na emissão (registrar_emissao); não muda depois. Invoice = 0. Nulo = '
  'nota de antes da T-197: vale configuracao_empresa.imposto_notas_antigas_pct.';

-- 2. O percentual das notas antigas ---------------------------------------------------------------------------------------

alter table public.configuracao_empresa
  add column imposto_notas_antigas_pct numeric(5,2),
  add constraint configuracao_empresa_imposto_antigas check (imposto_notas_antigas_pct between 0 and 100);

select set_config('app.contexto', 'T-197: percentual do imposto das notas já emitidas', true);

update public.configuracao_empresa set imposto_notas_antigas_pct = imposto_padrao_pct;

alter table public.configuracao_empresa alter column imposto_notas_antigas_pct set not null;

select set_config('app.contexto', '', true);

comment on column public.configuracao_empresa.imposto_notas_antigas_pct is
  'T-197 (P-197-03): percentual do imposto das notas emitidas antes da T-197 (documento_fiscal_jobs.imposto nulo), copiado '
  'do padrão no dia da migração. Ninguém altera pelo sistema: mudar o imposto padrão não mexe em nota antiga.';

-- Sem privilégio de update na coluna: o grant de update da tabela é por coluna e não a inclui.

-- 3. registrar_emissao ----------------------------------------------------------------------------------------------------
-- Cópia da versão 20261210110000 (cobranca_parcelas). Só muda a gravação dos vínculos, que passa a levar o imposto; as
-- conferências, a ordem, os avisos e a resposta são os mesmos.

create or replace function public.registrar_emissao(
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
  v_pct     numeric(5,2);         -- T-197: percentual do imposto desta nota (invoice: 0)
  v_valor   numeric(14,2);        -- valor do job (ou da parcela) no vínculo
  v_parte   numeric(14,2);        -- imposto do vínculo
  v_falta_valor   numeric(14,2);  -- valor dos vínculos que ainda vêm
  v_falta_imposto numeric(14,2);  -- imposto da nota ainda não repartido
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

  -- T-197 (P-197-02 e P-197-03): o imposto sai uma vez do total da nota, com o percentual de hoje (invoice não tem), e
  -- se reparte entre os vínculos, em ordem de id do job: cada um arredonda o seu e o último fica com a diferença de
  -- centavo. O greatest/least só age quando a diferença não cabe no último (muitos jobs de centavos): nenhum vínculo
  -- fica com imposto negativo nem maior que o valor, e a soma é sempre o imposto da nota.
  if p_tipo = 'invoice' then
    v_pct := 0;
  else
    select c.imposto_padrao_pct into v_pct from public.configuracao_empresa c where c.id;
  end if;
  if v_pct is null then
    raise exception 'O imposto padrão não está preenchido em Configurações.';
  end if;
  v_falta_valor := v_nota.valor;
  v_falta_imposto := round(v_nota.valor * v_pct / 100, 2);
  foreach v_id in array v_ids loop
    if p_parcela_numero is null then
      select f.fj_valor into v_valor from public.faturamento_job(v_id) f;
    else
      v_valor := v_parcela.valor;
    end if;
    v_falta_valor := v_falta_valor - v_valor;
    v_parte := greatest(v_falta_imposto - v_falta_valor, least(v_falta_imposto, round(v_valor * v_pct / 100, 2)));
    v_falta_imposto := v_falta_imposto - v_parte;
    insert into public.documento_fiscal_jobs (documento_fiscal_id, job_id, valor, moeda, parcela_id, imposto)
    values (v_nota.id, v_id, v_valor, v_moeda, case when p_parcela_numero is not null then v_parcela.id end, v_parte);
  end loop;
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
  'T-86 B, T-83 B2 e T-197: emite a nota (ou invoice) de um ou mais jobs do mesmo cliente; p_parcela_numero = nota só '
  'daquela parcela (um job, com 2+ parcelas). Congela as parcelas da condição na primeira nota e grava o imposto de cada '
  'job na nota (invoice = 0). Recusas e efeitos em docs/14 §3.2.';

-- Os mesmos privilégios de antes (create or replace já os mantém).
revoke all on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_emissao(uuid[], public.tipo_nota, text, date, date, text, text, smallint)
  to authenticated;
