-- T-199, PR A (decisão do desenvolvedor de 01/01/2027): quem tem a marca de admin (pessoas.admin, T-182) pode fazer tudo no
-- sistema. Para os demais funcionários nada muda: coordenação sem a marca, comercial, financeiro e executor continuam com
-- os limites definidos pela Fernanda. Regras: AGENTS.md (regras 5, 7 e 10), docs/14 §3.2, gestao/tarefas/T-199.md.
--
-- Função nova:
--   tem_perfil_ou_admin   quem chama tem um dos perfis ou é admin. Só é usada por dentro das funções security definer.
-- Recriadas (mesma assinatura, mesmos grants, mesmas frases), a partir da última versão de cada uma:
--   liberar_job               (20261211160000) o admin libera job disponível de qualquer cliente
--   cancelar_job              (20261211220200) comercial ou admin
--   alterar_prazo_cliente     (20261210150000) comercial ou admin; feita por admin, avisa também o comercial
--   alterar_prazo_entrega     (20261211190000) idem
--   responder_prazo_cliente   (20261211190000) idem
--   dar_baixa_sem_nota        (20261214230000) financeiro ou admin
--
-- As travas de integridade valem para todos, admin inclusive (job liberado não se cancela, "disponível para liberar",
-- prazo ao cliente nunca antes do de entrega, stand by, pedido pendente, conflito de versão...). Nenhuma tabela, coluna,
-- política, gatilho ou linha gravada muda. tem_perfil não muda: as políticas e registrar_emissao (que a usa para decidir
-- se avisa o financeiro) dependem do perfil puro. job_e_da_coordenadora não muda: decide quem recebe o aviso "pronto".

-- 1. Perfil ou admin -----------------------------------------------------------------------------------------------------------

create function public.tem_perfil_ou_admin(perfis public.perfil[]) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.tem_perfil(perfis) or public.eh_admin()
$$;

comment on function public.tem_perfil_ou_admin(public.perfil[]) is
  'T-199 (interna): quem chama tem um dos perfis ou é admin (eh_admin). Para as ações que a coordenação comum não faz. '
  'Nenhum login a executa direto; a chave de serviço, sem pessoa logada, recebe sempre falso.';

revoke all on function public.tem_perfil_ou_admin(public.perfil[]) from public, anon, authenticated;
grant execute on function public.tem_perfil_ou_admin(public.perfil[]) to service_role;

-- 2. Liberar: o admin libera o job de qualquer cliente ---------------------------------------------------------------------------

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
  if public.eh_coordenacao() and not public.eh_admin() and not public.job_e_da_coordenadora(v_job.id) then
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
  'T-84 R5 a R9, T-74 e T-199: grava jobs.liberado_em/_por no job marcado como disponível, encerra o stand by aberto sem '
  'mexer nos prazos, marca como lidos os avisos "pronto", cria o aviso "faturar" ao comercial quando há nota a emitir e '
  'encerra o pedido de mudança de prazo que estiver pendente. Comercial e admin em qualquer job; a coordenação sem a '
  'marca, só nos jobs dos clientes dela. Recusa (também ao admin) desfeito, cancelado, já liberado, não marcado, com '
  'serviço aberto ou aguardando o documento final.';

revoke all on function public.liberar_job(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.liberar_job(uuid, integer) to authenticated;

-- 3. Cancelar: comercial ou admin --------------------------------------------------------------------------------------------------

create or replace function public.cancelar_job(
  p_job_id uuid,
  p_motivo text default null,
  p_dias_uteis_parados integer default null,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu         uuid := public.pessoa_atual_id();
  v_job        public.jobs;
  v_periodo    public.standby_periodos;
  v_hoje       date := (now() at time zone 'America/Sao_Paulo')::date;
  v_motivo     text := nullif(btrim(coalesce(p_motivo, ''), E' \t\r\n'), '');
  v_nota       boolean;
  v_recebido   boolean;
  v_executores uuid[];
  v_avisos     integer := 0;
begin
  if v_eu is null or not public.tem_perfil_ou_admin('{comercial}') then
    raise exception 'Só o comercial cancela o job.' using errcode = '42501';
  end if;

  -- Trava o job sem conferir a versão ainda: um segundo clique (tela velha) recebe "Este job foi cancelado." e não o
  -- aviso de versão.
  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  if p_atualizado_em_esperado is not null and p_atualizado_em_esperado is distinct from v_job.atualizado_em then
    raise exception 'Este job foi alterado por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;

  -- Stand by aberto: a tela manda os dias úteis parados (como em liberar_job); o prazo não é mexido.
  select * into v_periodo from public.standby_periodos s where s.job_id = v_job.id and s.fim is null for update;
  if v_periodo.id is not null then
    if p_dias_uteis_parados is null then
      raise exception 'O job está em stand by: informe os dias úteis parados.';
    end if;
    if p_dias_uteis_parados < 0 or p_dias_uteis_parados > v_hoje - v_periodo.inicio then
      raise exception 'Dados inválidos (stand by).';
    end if;
  end if;

  perform set_config('app.contexto', format('cancelamento: job %s cancelado', v_job.numero), true);
  if v_periodo.id is not null then
    update public.standby_periodos
    set fim = v_hoje, dias_uteis_parados = p_dias_uteis_parados, encerrado_por = v_eu
    where id = v_periodo.id;
  end if;
  update public.jobs set cancelado_em = now(), motivo_cancelamento = v_motivo where id = v_job.id
  returning * into v_job;
  perform public.prazo_encerrar_pedido(v_job.id, 'Job cancelado.');   -- T-74: o pedido pendente não fica órfão, sem aviso

  -- Avisos (R9): sem dinheiro no texto (só que há valor a devolver). Financeiro, coordenação e comercial (menos quem
  -- cancelou) e cada executor com parte aberta (o job some da fila dele). Nota em vigor: o texto manda conferir a nota;
  -- recebimento em vigor: diz que há valor a devolver.
  v_nota := exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = v_job.id and d.estornado_em is null
  );
  v_recebido := exists (select 1 from public.recebimentos r where r.job_id = v_job.id and r.estornado_em is null);
  v_avisos := v_avisos + public.avisar(
    'job_cancelado', p_job_id := v_job.id, p_perfis := '{financeiro,coordenacao,comercial}', p_sem_pessoa := v_eu,
    p_texto := case
      when v_recebido and v_nota then 'Job cancelado: há valor recebido a devolver e nota emitida a conferir.'
      when v_recebido then 'Job cancelado: há valor recebido a devolver.'
      when v_nota then 'Job cancelado: conferir a nota emitida.'
      else 'Job cancelado.'
    end
  );
  select coalesce(array_agg(distinct p.executor_id), '{}') into v_executores
  from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
  where e.job_id = v_job.id and e.removida_em is null and e.desfeita_em is null
    and p.executor_id is not null and p.concluida_em is null;
  if coalesce(array_length(v_executores, 1), 0) > 0 then
    v_avisos := v_avisos + public.avisar(
      'job_cancelado', p_job_id := v_job.id, p_pessoas := v_executores, p_sem_pessoa := v_eu, p_texto := 'Job cancelado.'
    );
  end if;

  return jsonb_build_object(
    'cancelado_em', v_job.cancelado_em,
    'job_atualizado_em', v_job.atualizado_em,
    'standby_encerrado', v_periodo.id is not null,
    'avisos_criados', v_avisos
  );
end $$;

comment on function public.cancelar_job(uuid, text, integer, timestamptz) is
  'T-77 R1 a R9, T-164 e T-199: grava jobs.cancelado_em e o motivo (opcional), encerra o stand by aberto (com os dias '
  'úteis que a tela mandou; sem mexer em prazo) e o pedido de mudança de prazo pendente (recusado, "Job cancelado.", sem '
  'aviso) e avisa financeiro, coordenação, comercial e os executores com parte aberta. Nada se apaga e nenhum custo, '
  'pagamento ou nota é criado: o número do job fica com ele. Só o comercial e o admin cancelam (a coordenação sem a marca '
  'não); recusa job desfeito, cancelado ou liberado; o segundo clique não grava de novo.';

revoke all on function public.cancelar_job(uuid, text, integer, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cancelar_job(uuid, text, integer, timestamptz) to authenticated;

-- 4. Mudar o prazo ao cliente na hora: comercial ou admin ------------------------------------------------------------------------------

create or replace function public.alterar_prazo_cliente(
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
  v_aviso  public.perfil[];
begin
  if not public.tem_perfil_ou_admin('{comercial}') then
    raise exception 'Só o comercial altera o prazo ao cliente.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  if exists (select 1 from public.prazo_historico h where h.job_id = v_job.id and h.situacao = 'pendente') then
    raise exception 'Responda primeiro ao pedido da coordenação.';
  end if;
  if v_job.prazo_cliente is distinct from p_de then
    raise exception 'Os prazos deste job foram alterados por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if p_para = p_de then
    raise exception 'O novo prazo é igual ao atual.';
  end if;
  perform public.prazo_conferir_cliente(v_job.prazo, p_para);

  perform set_config('app.contexto', format('prazo ao cliente do job %s', v_job.numero), true);
  update public.jobs set prazo_cliente = p_para where id = v_job.id;
  insert into public.prazo_historico
    (job_id, campo, de_data, para_data, motivo, origem, situacao, solicitado_por)
  values
    (v_job.id, 'cliente', p_de, p_para, v_motivo, 'manual', 'aplicado', v_eu)
  returning * into v_linha;

  -- P-199-01: quando quem age é um admin, o comercial também fica sabendo.
  v_aviso := case when public.eh_coordenacao() then '{coordenacao,comercial}'::public.perfil[]
                  else '{coordenacao}'::public.perfil[] end;
  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_perfis := v_aviso, p_sem_pessoa := v_eu,
    p_texto := 'Prazo ao cliente alterado de ' || coalesce(to_char(p_de, 'DD/MM'), '—') || ' para '
               || to_char(p_para, 'DD/MM') || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', 'cliente'));
  return v_linha;
end $$;

comment on function public.alterar_prazo_cliente(uuid, date, date, text) is
  'T-74 R1 e T-199: o comercial ou o admin muda o prazo ao cliente na hora, com motivo; grava o registro e avisa a '
  'coordenação (e o comercial, quando foi o admin). Recusa com pedido pendente, job desfeito, cancelado, liberado ou em '
  'stand by; R3; conflito = PT409.';

revoke all on function public.alterar_prazo_cliente(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.alterar_prazo_cliente(uuid, date, date, text) to authenticated;

-- 5. Mudar o prazo de entrega na hora: comercial ou admin ------------------------------------------------------------------------------

create or replace function public.alterar_prazo_entrega(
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
  v_aviso  public.perfil[];
begin
  if not public.tem_perfil_ou_admin('{comercial}') then
    raise exception 'Só o comercial altera o prazo de entrega.' using errcode = '42501';
  end if;
  if v_motivo = '' then
    raise exception 'Informe o motivo.';
  end if;
  if p_para is null then
    raise exception 'Informe o novo prazo.';
  end if;

  v_job := public.job_para_prazo(p_job_id);

  if exists (
    select 1 from public.prazo_historico h
    where h.job_id = v_job.id and h.situacao = 'pendente' and h.campo = 'entrega'
  ) then
    raise exception 'Responda primeiro ao pedido da coordenação.';
  end if;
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

  -- P-199-01: quando quem age é um admin, o comercial também fica sabendo.
  v_aviso := case when public.eh_coordenacao() then '{coordenacao,comercial}'::public.perfil[]
                  else '{coordenacao}'::public.perfil[] end;
  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_perfis := v_aviso, p_sem_pessoa := v_eu,
    p_texto := 'Prazo de entrega alterado de ' || to_char(p_de, 'DD/MM') || ' para ' || to_char(p_para, 'DD/MM')
               || ' · ' || v_motivo,
    p_dados := jsonb_build_object('campo', 'entrega'));
  return v_linha;
end $$;

comment on function public.alterar_prazo_entrega(uuid, date, date, text) is
  'T-74 R4, T-161 e T-199: o comercial ou o admin muda o prazo de entrega na hora, com motivo; grava o registro e avisa a '
  'coordenação (e o comercial, quando foi o admin). Recusa com pedido de entrega pendente, job desfeito, cancelado, '
  'liberado ou em stand by, job sem prazo de entrega e novo prazo depois do prazo ao cliente (R3); a hora e o prazo ao '
  'cliente não mudam; conflito = PT409.';

revoke all on function public.alterar_prazo_entrega(uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function public.alterar_prazo_entrega(uuid, date, date, text) to authenticated;

-- 6. Responder ao pedido de prazo: comercial ou admin ------------------------------------------------------------------------------------

create or replace function public.responder_prazo_cliente(
  p_pedido_id uuid,
  p_autorizar boolean,
  p_motivo_resposta text default null
) returns public.prazo_historico
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_resp   text := nullif(btrim(coalesce(p_motivo_resposta, ''), E' \t\r\n'), '');
  v_eu     uuid := public.pessoa_atual_id();
  v_job_id uuid;
  v_job    public.jobs;
  v_pedido public.prazo_historico;
  v_aviso  public.perfil[];
begin
  if not public.tem_perfil_ou_admin('{comercial}') then
    raise exception 'Só o comercial responde ao pedido de mudança de prazo.' using errcode = '42501';
  end if;
  if p_autorizar is null then
    raise exception 'Informe se autoriza ou recusa.';
  end if;

  select h.job_id into v_job_id from public.prazo_historico h where h.id = p_pedido_id and h.origem = 'pedido';
  if v_job_id is null then
    raise exception 'Pedido não encontrado.';
  end if;

  v_job := public.job_travar(v_job_id);
  select * into v_pedido from public.prazo_historico h where h.id = p_pedido_id for update;
  if v_pedido.situacao <> 'pendente' then
    raise exception 'Este pedido já foi respondido.' using errcode = 'PT409';
  end if;

  perform set_config('app.contexto', format('resposta ao pedido de prazo do job %s', v_job.numero), true);
  if p_autorizar then
    perform public.prazo_exigir_job_aberto(v_job.id);
    if v_pedido.campo = 'entrega' then
      if v_job.prazo is distinct from v_pedido.de_data then
        raise exception 'O prazo mudou desde o pedido. Recuse e peça de novo.' using errcode = 'PT409';
      end if;
      perform public.prazo_conferir_cliente(v_pedido.para_data, v_job.prazo_cliente);   -- R3 com o prazo ao cliente de agora
      update public.jobs set prazo = v_pedido.para_data where id = v_job.id;          -- a hora e o prazo ao cliente não mudam
    else
      if v_job.prazo_cliente is distinct from v_pedido.de_data then
        raise exception 'O prazo mudou desde o pedido. Recuse e peça de novo.' using errcode = 'PT409';
      end if;
      perform public.prazo_conferir_cliente(v_job.prazo, v_pedido.para_data);
      update public.jobs set prazo_cliente = v_pedido.para_data where id = v_job.id;
    end if;
  end if;

  update public.prazo_historico
  set situacao = case when p_autorizar then 'autorizado'::public.prazo_situacao else 'recusado'::public.prazo_situacao end,
      respondido_por = v_eu, respondido_em = now(), motivo_resposta = v_resp
  where id = v_pedido.id
  returning * into v_pedido;

  -- Quem pediu e a coordenação toda recebem o resultado (nunca quem respondeu).
  -- P-199-01: quando quem age é um admin, o comercial também fica sabendo.
  v_aviso := case when public.eh_coordenacao() then '{coordenacao,comercial}'::public.perfil[]
                  else '{coordenacao}'::public.perfil[] end;
  perform public.avisar(
    'prazo_resposta', p_job_id := v_job.id, p_pessoas := array[v_pedido.solicitado_por], p_perfis := v_aviso,
    p_sem_pessoa := v_eu,
    p_texto := 'Pedido de alteração do ' || case v_pedido.campo when 'entrega' then 'prazo de entrega' else 'prazo ao cliente' end
               || ' para ' || to_char(v_pedido.para_data, 'DD/MM')
               || case when p_autorizar then ' autorizado' else ' recusado' end
               || coalesce(' · ' || v_resp, ''),
    p_dados := jsonb_build_object('campo', v_pedido.campo::text, 'pedido_id', v_pedido.id, 'autorizado', p_autorizar));
  return v_pedido;
end $$;

comment on function public.responder_prazo_cliente(uuid, boolean, text) is
  'T-74 R2, T-161 e T-199: o comercial ou o admin autoriza (aplica o prazo do pedido, de entrega ou ao cliente, se ele '
  'ainda é o que o pedido viu e R3 vale com o outro prazo de agora) ou recusa o pedido pendente (recusar vale em qualquer '
  'situação do job). Avisa quem pediu e a coordenação (e o comercial, quando foi o admin). Pedido já respondido = PT409.';

revoke all on function public.responder_prazo_cliente(uuid, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.responder_prazo_cliente(uuid, boolean, text) to authenticated;

-- 7. Baixa sem nota: financeiro ou admin ---------------------------------------------------------------------------------------------------

create or replace function public.dar_baixa_sem_nota(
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
  if v_eu is null or not public.tem_perfil_ou_admin('{financeiro}') then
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
  'T-168 (P-168-04 a 07) e T-199: baixa sem nota. Só o financeiro e o admin. Job ativo, com valor, de empresa com nota ou '
  'invoice, sem nota em vigor nem baixa em vigor, liberado ou de cliente que paga antes. Grava um recebimento com o saldo '
  '(data e forma obrigatórias só então) e a marca; marca como lidos os avisos "faturar" do job. Devolve {baixa_id, '
  'recebimento_id, valor}.';

revoke all on function public.dar_baixa_sem_nota(uuid, date, text, text) from public, anon, authenticated, service_role;
grant execute on function public.dar_baixa_sem_nota(uuid, date, text, text) to authenticated;
