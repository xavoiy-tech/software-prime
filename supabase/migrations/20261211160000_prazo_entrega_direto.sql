-- T-74 (resto): prazo de entrega com mudança direta só do comercial, registro do prazo ao cliente na saída do stand by e
-- encerramento do pedido pendente ao liberar o job ou desfazer a aprovação. Regras: AGENTS.md (regras 4, 5 e 7),
-- gestao/tarefas/T-74.md (R1, R3, R4, R6, R8 e a 4ª rodada: perguntas 10 e 11), docs/03, docs/14 §3.2 e §6.
--
--   alterar_prazo_entrega   (nova) só o comercial muda o prazo de entrega na hora, com motivo. A coordenação nunca muda
--                           direto: pede (o pedido já existe) e o comercial autoriza. Não move o prazo ao cliente; se o novo
--                           prazo de entrega passar do prazo ao cliente, recusa e manda alterar antes o prazo ao cliente (R3).
--   sair_standby            (substitui, mesma assinatura e permissões) além da linha do prazo de entrega, grava a linha do
--                           prazo ao cliente que andou sozinho (campo cliente), sem aviso a ninguém. Demais regras iguais.
--   liberar_job             (substitui, idem) encerra o pedido pendente do job ("Job liberado.").
--   desfazer_aprovacao      (substitui, idem) encerra o pedido pendente do job ("Aprovação desfeita.").
--   prazo_encerrar_pedido   (nova, interna, sem grant) marca como recusado o pedido pendente do job, com quem agiu e o motivo,
--                           sem aviso. Cancelar o job é da T-77 (ela chama esta função).
-- O banco confere, não calcula dias úteis (D1). A hora do prazo de entrega não muda.

-- 1. Interna: encerra o pedido pendente (sem aviso) -------------------------------------------------------------------------

create function public.prazo_encerrar_pedido(p_job_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.prazo_historico
  set situacao = 'recusado', respondido_por = public.pessoa_atual_id(), respondido_em = now(),
      motivo_resposta = p_motivo
  where job_id = p_job_id and situacao = 'pendente';
end $$;

comment on function public.prazo_encerrar_pedido(uuid, text) is
  'T-74 (interna): marca como recusado o pedido pendente do job (quem agiu e o motivo ficam no registro; sem aviso). '
  'Chamada pelas funções que liberam, desfazem a aprovação e, na T-77, cancelam o job; o contexto da auditoria já vem dela.';

revoke all on function public.prazo_encerrar_pedido(uuid, text) from public, anon, authenticated, service_role;

-- 2. Comercial muda o prazo de entrega na hora (R1, R3, R4) --------------------------------------------------------------------

create function public.alterar_prazo_entrega(
  p_job_id uuid,
  p_de date,
  p_para date,
  p_motivo text
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''), E' \t\r\n');
  v_eu     uuid := public.pessoa_atual_id();
  v_job    public.jobs;
  v_linha  public.prazo_historico;
begin
  if not public.tem_perfil('{comercial}') then
    raise exception 'Só o comercial altera o prazo de entrega.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  if v_job.prazo is null then
    raise exception 'Este job não tem prazo de entrega.';
  end if;
  if v_job.prazo is distinct from p_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_para = p_de then
    raise exception 'O novo prazo é igual ao atual.';
  end if;
  -- R3 (o novo prazo de entrega não passa do prazo ao cliente): quem muda os dois é o próprio comercial.
  if v_job.prazo_cliente is not null and v_job.prazo_cliente < p_para then
    raise exception 'O prazo ao cliente (%) não pode ser anterior ao prazo de entrega (%). Altere antes o prazo ao cliente.',
      to_char(v_job.prazo_cliente, 'DD/MM'), to_char(p_para, 'DD/MM');
  end if;

  perform set_config('app.contexto', format('prazo de entrega do job %s', v_job.numero), true);
  update public.jobs set prazo = p_para where id = v_job.id;
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, 'entrega', p_de, p_para, v_motivo, 'manual', 'aplicado', v_eu)
  returning * into v_linha;

  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_perfis := '{coordenacao}', p_sem_pessoa := v_eu,
    p_texto := 'Prazo de entrega alterado de ' || to_char(p_de, 'DD/MM') || ' para ' || to_char(p_para, 'DD/MM')
               || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', 'entrega'));
  return v_linha;
end $$;

comment on function public.alterar_prazo_entrega(uuid, date, date, text) is
  'T-74 R4 (4ª rodada): o comercial muda o prazo de entrega na hora, com motivo; grava o registro e avisa a coordenação. '
  'Só o comercial; recusa job desfeito, cancelado, liberado ou em stand by, job sem prazo de entrega e novo prazo depois '
  'do prazo ao cliente (R3); a hora e o prazo ao cliente não mudam; conflito = PT409.';

revoke all on function public.alterar_prazo_entrega(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.alterar_prazo_entrega(uuid, date, date, text) to authenticated;

-- 3. Sair do stand by: registra também o prazo ao cliente que andou (pergunta 10) -------------------------------------------
-- Mesma função da T-73 (20261207160000), mesma assinatura e permissões; só entra a linha "cliente" no registro.

create or replace function public.sair_standby(
  p_periodo_id uuid,
  p_hoje date,
  p_dias_uteis integer,
  p_job jsonb,
  p_partes jsonb default '[]'::jsonb
) returns public.standby_periodos
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_partes       jsonb := coalesce(p_partes, '[]'::jsonb);
  v_prazo_de     date;
  v_prazo_para   date;
  v_cliente_de   date;
  v_cliente_para date;
  v_falta        integer;
  v_job_id       uuid;
  v_job          public.jobs;
  v_periodo      public.standby_periodos;
begin
  if not public.tem_perfil('{coordenacao}') then
    raise exception 'Só a coordenação altera o stand by do job.' using errcode = '42501';
  end if;

  -- Formato (nada é lido antes)
  if p_job is null or jsonb_typeof(p_job) <> 'object' or jsonb_typeof(v_partes) <> 'array' then
    raise exception 'Dados inválidos (stand by).';
  end if;
  if (select count(*) <> 4
             or not coalesce(array_agg(k) <@ array['prazo_de', 'prazo_para', 'prazo_cliente_de', 'prazo_cliente_para'], false)
      from jsonb_object_keys(p_job) k)
     or exists (
       select 1 from jsonb_each(p_job) x
       where jsonb_typeof(x.value) not in ('string', 'null')
          or (jsonb_typeof(x.value) = 'string' and x.value #>> '{}' !~ '^\d{4}-\d{2}-\d{2}$')
     )
     or exists (
       select 1 from jsonb_array_elements(v_partes) x
       where case
               when jsonb_typeof(x) <> 'object' then true
               else (select count(*) <> 3 or not coalesce(array_agg(k) <@ array['id', 'de', 'para'], false)
                     from jsonb_object_keys(x) k)
                    or jsonb_typeof(x -> 'id') <> 'string'
                    or coalesce(x ->> 'de', '') !~ '^\d{4}-\d{2}-\d{2}$'
                    or coalesce(x ->> 'para', '') !~ '^\d{4}-\d{2}-\d{2}$'
             end
     ) then
    raise exception 'Dados inválidos (stand by).';
  end if;
  begin
    v_prazo_de := (p_job ->> 'prazo_de')::date;
    v_prazo_para := (p_job ->> 'prazo_para')::date;
    v_cliente_de := (p_job ->> 'prazo_cliente_de')::date;
    v_cliente_para := (p_job ->> 'prazo_cliente_para')::date;
    perform count(x.*) from jsonb_to_recordset(v_partes) as x(id uuid, de date, para date);
  exception when data_exception then
    raise exception 'Dados inválidos (stand by).';
  end;
  if (select count(*) <> count(distinct x.id) from jsonb_to_recordset(v_partes) as x(id uuid)) then
    raise exception 'Dados inválidos (stand by).';
  end if;

  select s.job_id into v_job_id from public.standby_periodos s where s.id = p_periodo_id;
  if v_job_id is null then
    raise exception 'Stand by não encontrado.';
  end if;
  v_job := public.job_para_standby(v_job_id);
  select * into v_periodo from public.standby_periodos s where s.id = p_periodo_id for update;
  if v_periodo.fim is not null then
    return v_periodo;                                                -- já encerrado (clique duplo): nada gravado
  end if;

  if p_hoje is distinct from (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data mudou. Feche e abra de novo.';
  end if;
  if p_dias_uteis is null or p_dias_uteis < 0 or p_dias_uteis > p_hoje - v_periodo.inicio then
    raise exception 'Dados inválidos (stand by).';
  end if;
  if v_job.prazo is distinct from v_prazo_de or v_job.prazo_cliente is distinct from v_cliente_de then
    raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  if p_dias_uteis = 0 then
    if v_prazo_para is distinct from v_prazo_de or v_cliente_para is distinct from v_cliente_de
       or jsonb_array_length(v_partes) <> 0 then
      raise exception 'Dados inválidos (stand by).';
    end if;
  else
    -- A lista é exatamente a das partes abertas, com prazo, de etapas vivas, com o prazo que a tela leu.
    perform 1 from public.job_etapa_partes p
    join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = v_job.id
    order by p.id
    for update of p;
    if exists (
      select 1
      from (
        select p.id, p.prazo
        from public.job_etapa_partes p
        join public.job_etapas e on e.id = p.etapa_id
        where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
          and p.concluida_em is null and p.prazo is not null
      ) a
      full join jsonb_to_recordset(v_partes) as x(id uuid, de date) on x.id = a.id
      where a.id is null or x.id is null or a.prazo is distinct from x.de
    ) then
      raise exception 'O stand by deste job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
    if exists (
      select 1 from jsonb_to_recordset(v_partes) as x(de date, para date) where x.para - x.de < p_dias_uteis
    ) then
      raise exception 'Dados inválidos (stand by).';
    end if;
    -- Data vazia continua vazia; o prazo de entrega anda só o que o botão Prorrogar ainda não adiou.
    v_falta := greatest(0, p_dias_uteis - v_periodo.dias_uteis_prorrogados);
    if (v_cliente_de is null) <> (v_cliente_para is null)
       or v_cliente_para - v_cliente_de < p_dias_uteis
       or (v_prazo_de is null) <> (v_prazo_para is null)
       or (v_falta = 0 and v_prazo_para is distinct from v_prazo_de)
       or v_prazo_para - v_prazo_de < v_falta then
      raise exception 'Dados inválidos (stand by).';
    end if;
  end if;

  perform set_config('app.contexto', format('stand by do job %s', v_job.numero), true);
  if v_prazo_para is distinct from v_prazo_de or v_cliente_para is distinct from v_cliente_de then
    update public.jobs set prazo = v_prazo_para, prazo_cliente = v_cliente_para where id = v_job.id;
  end if;
  update public.job_etapa_partes p set prazo = x.para
  from jsonb_to_recordset(v_partes) as x(id uuid, para date)
  where p.id = x.id;
  update public.standby_periodos
  set fim = p_hoje, dias_uteis_parados = p_dias_uteis, prorrogacao_aplicada_em = now(),
      encerrado_por = public.pessoa_atual_id()
  where id = v_periodo.id
  returning * into v_periodo;
  if v_prazo_para is distinct from v_prazo_de then
    insert into public.prazo_historico
      (job_id, de_data, de_hora, para_data, para_hora, motivo, origem, situacao, standby_id, solicitado_por)
    values
      (v_job.id, v_prazo_de, v_job.prazo_hora, v_prazo_para, v_job.prazo_hora,
       'stand by de ' || case when p_dias_uteis = 1 then '1 dia útil' else p_dias_uteis || ' dias úteis' end,
       'standby', 'aplicado', v_periodo.id, public.pessoa_atual_id());
  end if;
  -- T-74: o prazo ao cliente que andou sozinho também fica no registro (sem aviso a ninguém). Sem hora nem parte.
  if v_cliente_de is not null and v_cliente_para is distinct from v_cliente_de then
    insert into public.prazo_historico
      (job_id, campo, de_data, para_data, motivo, origem, situacao, standby_id, solicitado_por)
    values
      (v_job.id, 'cliente', v_cliente_de, v_cliente_para,
       'stand by de ' || case when p_dias_uteis = 1 then '1 dia útil' else p_dias_uteis || ' dias úteis' end,
       'standby', 'aplicado', v_periodo.id, public.pessoa_atual_id());
  end if;
  return v_periodo;
end $$;

comment on function public.sair_standby(uuid, date, integer, jsonb, jsonb) is
  'T-73 R6/R7 e T-74: encerra o período e grava os prazos adiados que a tela calculou (job, cliente e partes abertas), '
  'conferindo o "de" (PT409) e a lista de partes; histórico do prazo de entrega e do prazo ao cliente que andou (sem '
  'aviso). Só a coordenação; repetir não grava.';

-- 4. Liberar o job encerra o pedido pendente (T-74 §6 e item 1 da revisão do PR #159) -----------------------------------------
-- Mesma função da T-84 (20261208180000), mesma assinatura e permissões; só entra o encerramento do pedido.

create or replace function public.liberar_job(p_job_id uuid, p_dias_uteis_parados integer default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job     public.jobs;
  v_periodo public.standby_periodos;
  v_hoje    date := (now() at time zone 'America/Sao_Paulo')::date;
  v_copia   jsonb;
  v_modo    public.modo_cobranca;
  v_doc     text;
  v_texto   text;
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para liberar o job ao cliente.' using errcode = '42501';
  end if;

  v_job := public.job_travar(p_job_id);
  if public.eh_coordenacao() and not public.job_e_da_coordenadora(v_job.id) then
    raise exception 'A coordenação só libera os jobs dos próprios clientes.' using errcode = '42501';
  end if;
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  if v_job.pronto_em is null then
    raise exception 'A coordenação ainda não marcou este job como disponível para liberar.';
  end if;
  if public.job_tem_servico_aberto(v_job.id) then
    raise exception 'Ainda há serviços em aberto neste job.';
  end if;
  if public.job_aguarda_documento_final(v_job.id) then
    raise exception 'Aguardando o documento final: este job ainda não pode ser liberado.';
  end if;

  select * into v_periodo from public.standby_periodos s where s.job_id = v_job.id and s.fim is null for update;
  if v_periodo.id is not null then
    if p_dias_uteis_parados is null then
      raise exception 'O job está em stand by: informe os dias úteis parados.';
    end if;
    if p_dias_uteis_parados < 0 or p_dias_uteis_parados > v_hoje - v_periodo.inicio then
      raise exception 'Dados inválidos (stand by).';
    end if;
  end if;

  perform set_config('app.contexto', format('liberação: liberado ao cliente (job %s)', v_job.numero), true);
  if v_periodo.id is not null then
    update public.standby_periodos
    set fim = v_hoje, dias_uteis_parados = p_dias_uteis_parados, encerrado_por = public.pessoa_atual_id()
    where id = v_periodo.id;
  end if;
  update public.jobs set liberado_em = now(), liberado_por = public.pessoa_atual_id() where id = v_job.id
  returning * into v_job;
  update public.avisos set lido_em = now() where job_id = v_job.id and tipo = 'pronto' and lido_em is null;
  perform public.prazo_encerrar_pedido(v_job.id, 'Job liberado.');                -- T-74: o pedido pendente não fica órfão

  v_copia := v_job.orcamento_aprovado;
  v_doc := v_copia #>> '{orcamento,documento_fiscal}';
  select c.modo into v_modo from public.condicoes_pagamento c
  where c.codigo = v_copia #>> '{orcamento,condicao_pagamento}';

  if (v_copia #>> '{cliente,tipo}') is distinct from 'pf'
     and v_doc is distinct from 'sem'
     and v_modo is distinct from 'antecipado'
     and coalesce((v_copia ->> 'valor')::numeric, 0) > 0
     and not exists (
       select 1 from public.documento_fiscal_jobs v
       join public.documentos_fiscais d on d.id = v.documento_fiscal_id
       where v.job_id = v_job.id and d.estornado_em is null
     )
     and not exists (select 1 from public.avisos a where a.job_id = v_job.id and a.tipo = 'faturar') then
    v_texto := case
      when v_modo = 'mensal' then 'Liberado ao cliente: entra na nota do mês'
      when v_doc = 'invoice' then 'Liberado ao cliente: emitir invoice'
      else 'Liberado ao cliente: emitir nota fiscal'
    end;
    -- Sem excluir quem clicou: o comercial que libera é quem emite a nota.
    perform public.avisar('faturar', p_job_id := v_job.id, p_perfis := '{comercial}', p_texto := v_texto);
  end if;

  return jsonb_build_object(
    'liberado_em', v_job.liberado_em,
    'job_atualizado_em', v_job.atualizado_em,
    'standby_encerrado', v_periodo.id is not null,
    'aviso_faturar', v_texto
  );
end $$;

comment on function public.liberar_job(uuid, integer) is
  'T-84 R5 a R9 e T-74: grava jobs.liberado_em/_por no job marcado como disponível, encerra o stand by aberto sem mexer nos '
  'prazos, marca como lidos os avisos "pronto", cria o aviso "faturar" ao comercial quando há nota a emitir e encerra o '
  'pedido de mudança do prazo ao cliente que estiver pendente. '
  'Comercial, e a coordenação só nos jobs dos clientes dela; recusa desfeito, cancelado, já liberado, não marcado, '
  'com serviço aberto ou aguardando o documento final.';

-- 5. Desfazer a aprovação encerra o pedido pendente --------------------------------------------------------------------------
-- Mesma função da T-120 (20261210140000), mesma assinatura e permissões; só entra o encerramento do pedido.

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
  perform public.prazo_encerrar_pedido(v_job.id, 'Aprovação desfeita.');          -- T-74: o pedido pendente não fica órfão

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
  'T-63 R14 a R16, T-84 R12, T-120 R10 e T-74: marca o job e todas as etapas como desfeitos (nada se apaga), solta o número '
  'para a fila, volta o mínimo, devolve a edição do orçamento e encerra o pedido de mudança do prazo ao cliente que '
  'estiver pendente. Recusa job desfeito, cancelado, liberado, com parte concluída, com recebimento, nota em vigor ou '
  'custo pago, e o original com trabalho sem cobrança ativo ligado. O trabalho sem cobrança fica sem número e não o '
  'solta (é do original). Coordenação sempre; comercial só o job que aprovou, com a janela "Job criado" aberta.';
