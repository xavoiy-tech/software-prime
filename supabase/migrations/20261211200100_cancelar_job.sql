-- T-77 (B1) — Cancelar o job. Regras: gestao/tarefas/T-77.md (R1 a R9, plano B1), docs/05, docs/03, docs/14 §3.2 e §6;
-- T-35 (4ª rodada, perguntas 8 e 13), T-73 §5 (stand by), T-74 (pedido de prazo), T-84 (revisão, item 1).
--
-- Nenhuma tabela, coluna, política nem grant de tabela novos: jobs.cancelado_em e motivo_cancelamento já existem
-- (20261206210000_jobs.sql). Nada se apaga (regra 7): o número do job fica com o job cancelado (só desfazer a aprovação
-- solta o número); etapas, partes, custos, notas e recebimentos ficam como estão. Quem cancela: comercial e coordenação
-- (provisório; ambiguidade G da T-35); financeiro, executor, sem login e login desativado recebem 42501 antes de qualquer
-- leitura. Estorno de recebimento, nota e pagamento continua valendo em job cancelado (é por onde a devolução se registra).

-- 1. cancelar_job ------------------------------------------------------------------------------------------------------

create function public.cancelar_job(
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
  v_executores uuid[];
  v_avisos     integer := 0;
begin
  if v_eu is null or not public.tem_perfil('{comercial,coordenacao}') then
    raise exception 'Você não tem permissão para cancelar o job.' using errcode = '42501';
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

  -- Avisos (R9): sem dinheiro no texto. Financeiro, coordenação e comercial (menos quem cancelou) e cada executor com
  -- parte aberta (o job some da fila dele). Nota em vigor: o texto manda conferir a nota.
  v_nota := exists (
    select 1 from public.documento_fiscal_jobs v
    join public.documentos_fiscais d on d.id = v.documento_fiscal_id
    where v.job_id = v_job.id and d.estornado_em is null
  );
  v_avisos := v_avisos + public.avisar(
    'job_cancelado', p_job_id := v_job.id, p_perfis := '{financeiro,coordenacao,comercial}', p_sem_pessoa := v_eu,
    p_texto := case when v_nota then 'Job cancelado: conferir a nota emitida.' else 'Job cancelado.' end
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
  'T-77 R1 a R9: grava jobs.cancelado_em e o motivo (opcional), encerra o stand by aberto (com os dias úteis que a tela '
  'mandou; sem mexer em prazo) e o pedido de mudança do prazo ao cliente pendente (recusado, "Job cancelado.", sem aviso) '
  'e avisa financeiro, coordenação, comercial e os executores com parte aberta. Nada se apaga e nenhum custo, pagamento '
  'ou nota é criado: o número do job fica com ele. Comercial e coordenação (provisório); recusa job desfeito, cancelado '
  'ou liberado; o segundo clique não grava de novo.';

revoke all on function public.cancelar_job(uuid, text, integer, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cancelar_job(uuid, text, integer, timestamptz) to authenticated;

-- 2. Desfazer a aprovação também encerra o stand by (revisão da T-84, item 1) ---------------------------------------------
-- Mesma função da T-74 (20261211160000), mesma assinatura e permissões; só entra o fechamento do stand by aberto, com
-- zero dias úteis parados (o job deixou de existir: a contagem não anda prazo nenhum). O indicador de jobs parados passa
-- a não contar o job desfeito.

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

  -- T-77 (revisão da T-84): o stand by aberto termina com o job; sem dias parados, nenhum prazo é mexido.
  update public.standby_periodos
  set fim = (now() at time zone 'America/Sao_Paulo')::date, dias_uteis_parados = 0, encerrado_por = v_eu
  where job_id = v_job.id and fim is null;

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
  'T-63 R14 a R16, T-84 R12, T-120 R10, T-74 e T-77: marca o job e todas as etapas como desfeitos (nada se apaga), solta o '
  'número para a fila, volta o mínimo, devolve a edição do orçamento, encerra o pedido de mudança do prazo ao cliente que '
  'estiver pendente e o stand by aberto (zero dias úteis parados). Recusa job desfeito, cancelado, liberado, com parte '
  'concluída, com recebimento, nota em vigor ou custo pago, e o original com trabalho sem cobrança ativo ligado. O '
  'trabalho sem cobrança fica sem número e não o solta (é do original). Coordenação sempre; comercial só o job que '
  'aprovou, com a janela "Job criado" aberta.';
