-- T-84 (N-52), parte B — Liberação do job ao cliente no banco: marcar_disponivel_para_liberar, liberar_job e
-- reabrir_job; o "disponível para liberar" se desfaz quando volta a haver serviço aberto; desfazer_aprovacao passa a
-- recusar job com lançamento financeiro. Regras: AGENTS.md (regras 2, 3, 5 e 7), docs/03, docs/05 "Liberação ao
-- cliente", docs/14 §3.2, §7 e §8, gestao/tarefas/T-84.md (R1 a R12, D1 a D4, Plano §3).
--
-- Nenhuma tabela, coluna, política ou grant de tabela novos e nada se apaga: jobs.pronto_em/_por e liberado_em/_por
-- existem desde a T-60. Só acrescenta: o sistema que está publicado continua funcionando.
--
-- Quem pode (PERFIS_DA_LIBERACAO, src/domain/job/liberacao.ts): marcar, só a coordenação; liberar, o comercial e a
-- coordenação nos jobs dos clientes dela (D1); reabrir, a coordenação e o comercial (D3). Os demais e o login
-- desativado: 42501; visitante e chave de serviço sem execute. As internas não têm grant.
--
-- Espelho de src/domain/job/liberacao.ts (podeMarcarDisponivel, jobDisponivelParaLiberar, podeLiberar, podeReabrir,
-- avisoNaLiberacao e os três textos de AVISOS_DA_LIBERACAO): mudar um exige mudar o outro.

-- 1. Internas -------------------------------------------------------------------------------------------------------

-- D1 (provisório, pergunta 5 da 2ª rodada): é da coordenadora o job do orçamento em que ela é a consultora. Único
-- ponto do banco a trocar se a resposta for outra (no domínio: ehJobDaCoordenadora).
create function public.job_e_da_coordenadora(p_job_id uuid, p_pessoa_id uuid default public.pessoa_atual_id())
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.jobs j join public.orcamentos o on o.id = j.orcamento_id
    where j.id = p_job_id and o.consultor_id = p_pessoa_id
  )
$$;

comment on function public.job_e_da_coordenadora(uuid, uuid) is
  'T-84 D1 (interna, provisória): o job é "dos clientes" desta pessoa? Hoje: ela é a consultora do orçamento.';

-- Alguma etapa viva sem parte ou com parte aberta (etapaConcluida, src/domain/andamento.ts). Job sem etapas vivas
-- (interpretação, apostilamento) não tem serviço aberto.
create function public.job_tem_servico_aberto(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.job_etapas e
    where e.job_id = p_job_id and e.removida_em is null and e.desfeita_em is null
      and (not exists (select 1 from public.job_etapa_partes p where p.etapa_id = e.id)
           or exists (select 1 from public.job_etapa_partes p where p.etapa_id = e.id and p.concluida_em is null))
  )
$$;

comment on function public.job_tem_servico_aberto(uuid) is
  'T-84 (interna): há etapa viva do job sem parte ou com parte não concluída?';

-- aguardandoDocumentoFinal (src/domain/job/resumo.ts): prévia sem o documento final no job nem no orçamento.
create function public.job_aguarda_documento_final(p_job_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.jobs j join public.orcamentos o on o.id = j.orcamento_id
    where j.id = p_job_id and o.previa and j.documento_final_recebido_em is null and o.documento_final_em is null
  )
$$;

comment on function public.job_aguarda_documento_final(uuid) is
  'T-84 R6 (interna): job de orçamento prévio ainda sem o documento final?';

revoke all on function public.job_e_da_coordenadora(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_tem_servico_aberto(uuid) from public, anon, authenticated, service_role;
revoke all on function public.job_aguarda_documento_final(uuid) from public, anon, authenticated, service_role;

-- 2. O "disponível" se desfaz quando volta a haver serviço aberto (R11) ----------------------------------------------
-- reabrir_parte e a rodada de correção já limpam o marco; o gatilho vale para qualquer caminho que crie uma parte
-- aberta ou reabra uma (salvar_alocacao, a futura adição de etapa da T-77, importação). Job liberado não muda: ao
-- reabrir o job, ele volta a "disponível para liberar" (R10).

create function public.job_perde_o_disponivel() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.jobs j set pronto_em = null, pronto_por = null
  from public.job_etapas e
  where e.id = new.etapa_id and e.removida_em is null and e.desfeita_em is null
    and j.id = e.job_id and j.pronto_em is not null and j.liberado_em is null;
  return null;
end $$;

comment on function public.job_perde_o_disponivel() is
  'T-84 R11 (gatilho): parte aberta (nova ou reaberta) em etapa viva limpa jobs.pronto_em/_por do job não liberado.';

revoke all on function public.job_perde_o_disponivel() from public, anon, authenticated, service_role;

create trigger job_etapa_partes_disponivel
after insert or update of concluida_em on public.job_etapa_partes
for each row when (new.concluida_em is null)
execute function public.job_perde_o_disponivel();

-- 3. "Disponível para liberar" / "Realizado" (R1 a R3) ---------------------------------------------------------------
-- Vale com o job em stand by (D4). Repetido: nada muda e nenhum aviso. O aviso "pronto" vai a cada pessoa do
-- comercial e, no job dela (D1), à coordenadora, mesmo que seja ela quem clica: é por ele que ela libera.

create function public.marcar_disponivel_para_liberar(p_job_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job    public.jobs;
  v_avisos integer;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação marca o job como disponível para liberar.' using errcode = '42501';
  end if;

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
  if public.job_tem_servico_aberto(v_job.id) then
    raise exception 'Ainda há serviços em aberto neste job.';
  end if;
  if v_job.pronto_em is not null then
    return jsonb_build_object(
      'pronto_em', v_job.pronto_em, 'job_atualizado_em', v_job.atualizado_em, 'marcado', false, 'avisos_criados', 0
    );
  end if;

  perform set_config('app.contexto', format('liberação: disponível para liberar (job %s)', v_job.numero), true);
  update public.jobs set pronto_em = now(), pronto_por = public.pessoa_atual_id() where id = v_job.id
  returning * into v_job;

  -- documento_final_pendente: a tela não pode dizer que o job já pode ser entregue (R6).
  v_avisos := public.avisar(
    'pronto',
    p_job_id := v_job.id,
    p_pessoas := array(
      select x.id from unnest(public.pessoas_por_perfil('{coordenacao}')) as x(id)
      where public.job_e_da_coordenadora(v_job.id, x.id)
    ),
    p_perfis := '{comercial}',
    p_dados := case
      when public.job_aguarda_documento_final(v_job.id) then '{"documento_final_pendente": true}'::jsonb
      else '{}'::jsonb
    end
  );

  return jsonb_build_object(
    'pronto_em', v_job.pronto_em, 'job_atualizado_em', v_job.atualizado_em, 'marcado', true,
    'avisos_criados', v_avisos
  );
end $$;

comment on function public.marcar_disponivel_para_liberar(uuid) is
  'T-84 R1 a R3: grava jobs.pronto_em/_por quando não há serviço aberto (ou o job não tem etapas) e avisa o comercial '
  '(e a coordenadora, no job dela). Só a coordenação; recusa job desfeito, cancelado ou liberado; repetir não grava.';

-- 4. Marcar como liberado (R5 a R9) ----------------------------------------------------------------------------------
-- p_dias_uteis_parados: só quando o job está em stand by. O banco não conta dias úteis (T-73): a tela calcula
-- (contagemDoPeriodo) e o período termina hoje, sem empurrar prazo nenhum (D4).
-- Aviso "faturar" (R9, avisoNaLiberacao): condição, documento fiscal, tipo do cliente e valor vêm da cópia congelada
-- (como o Arquivo lê); nota emitida = job em nota não estornada. Um por job: reabrir e liberar de novo não repete.

create function public.liberar_job(p_job_id uuid, p_dias_uteis_parados integer default null) returns jsonb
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
  'T-84 R5 a R9: grava jobs.liberado_em/_por no job marcado como disponível, encerra o stand by aberto sem mexer nos '
  'prazos, marca como lidos os avisos "pronto" e cria o aviso "faturar" ao comercial quando há nota a emitir. '
  'Comercial, e a coordenação só nos jobs dos clientes dela; recusa desfeito, cancelado, já liberado, não marcado, '
  'com serviço aberto ou aguardando o documento final.';

-- 5. Reabrir job (R10) -----------------------------------------------------------------------------------------------
-- Limpa só a liberação: pronto_em fica (volta a "Disponível para liberar"); nota e recebimentos continuam.

create function public.reabrir_job(p_job_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job public.jobs;
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para reabrir o job.' using errcode = '42501';
  end if;

  v_job := public.job_travar(p_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is null then
    raise exception 'Este job não está liberado.';
  end if;

  perform set_config('app.contexto', format('liberação: job reaberto (job %s)', v_job.numero), true);
  update public.jobs set liberado_em = null, liberado_por = null where id = v_job.id
  returning * into v_job;

  return jsonb_build_object('job_atualizado_em', v_job.atualizado_em);
end $$;

comment on function public.reabrir_job(uuid) is
  'T-84 R10: limpa jobs.liberado_em/_por do job liberado (mantém pronto_em, nota e recebimentos). Coordenação e '
  'comercial; recusa job desfeito, cancelado ou não liberado.';

revoke all on function public.marcar_disponivel_para_liberar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.marcar_disponivel_para_liberar(uuid) to authenticated;
revoke all on function public.liberar_job(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.liberar_job(uuid, integer) to authenticated;
revoke all on function public.reabrir_job(uuid) from public, anon, authenticated, service_role;
grant execute on function public.reabrir_job(uuid) to authenticated;

-- 6. Desfazer a aprovação recusa job com lançamento financeiro (R12) -------------------------------------------------
-- Mesma função da T-63 (20261206230100), mesma assinatura e permissões; só entra a conferência do financeiro
-- (T-83): recebimento ou nota em vigor, ou custo com pagamento em vigor. Estornado não impede.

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

  v_liberado := v_numero is not null and public.liberar_numero('job', v_numero, 'aprovação desfeita');

  return jsonb_build_object(
    'orcamento_id', v_orc.id,
    'orcamento_atualizado_em', v_atualizado,
    'numero_liberado', case when v_liberado then v_numero end
  );
end $$;

comment on function public.desfazer_aprovacao(uuid, timestamptz) is
  'T-63 R14 a R16 e T-84 R12: marca o job e todas as etapas como desfeitos (nada se apaga), solta o número para a fila, '
  'volta o mínimo e devolve a edição do orçamento. Recusa job desfeito, cancelado, liberado, com parte concluída ou '
  'com recebimento, nota em vigor ou custo pago. Coordenação sempre; comercial só o job que aprovou, com a janela '
  '"Job criado" aberta.';
