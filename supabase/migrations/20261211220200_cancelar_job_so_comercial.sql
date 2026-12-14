-- T-164 (rodada 4b, resposta 7 da Fernanda) — Só o comercial cancela o job. A coordenação deixa de cancelar (T-77 deixava
-- os dois, provisório). Mesma função de 20261211210000_cancelar_job_aviso_a_devolver.sql, mesma assinatura e permissões;
-- muda só quem pode chamar: coordenação, financeiro, executor, sem login e login desativado recebem 42501 antes de
-- qualquer leitura. Os avisos (financeiro, coordenação e comercial, menos quem cancelou, e os executores com parte
-- aberta), o texto "a devolver" e o resto não mudam. Nada de tabela, coluna, política ou grant novo. Espelho:
-- src/domain/job/cancelamento.ts (`PERFIS_DO_CANCELAMENTO`). Os textos dos avisos continuam conferidos pelo teste do
-- domínio contra esta migração.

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
  if v_eu is null or not public.tem_perfil('{comercial}') then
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
  'T-77 R1 a R9 e T-164: grava jobs.cancelado_em e o motivo (opcional), encerra o stand by aberto (com os dias úteis que a '
  'tela mandou; sem mexer em prazo) e o pedido de mudança do prazo ao cliente pendente (recusado, "Job cancelado.", sem '
  'aviso) e avisa financeiro, coordenação, comercial e os executores com parte aberta. Nada se apaga e nenhum custo, '
  'pagamento ou nota é criado: o número do job fica com ele. SÓ o comercial cancela (a coordenação não, T-164); recusa '
  'job desfeito, cancelado ou liberado; o segundo clique não grava de novo.';

revoke all on function public.cancelar_job(uuid, text, integer, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cancelar_job(uuid, text, integer, timestamptz) to authenticated;
