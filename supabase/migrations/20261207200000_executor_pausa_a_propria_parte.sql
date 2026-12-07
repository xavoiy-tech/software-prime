-- T-119: o executor pausa o próprio serviço.
--
-- Muda só `pausar_parte` (20261207100000_trabalho_executor.sql), com a mesma assinatura:
--   - passa a aceitar o perfil executor, na própria parte (o dono é conferido por parte_para_trabalho, antes e depois
--     da trava; parte de outra pessoa ou sem executor: 42501);
--   - com o job em stand by o executor não pausa (como iniciar, retomar e concluir); a coordenação continua pausando.
-- Evento, aviso (nunca para quem pausou), ordem das conferências e grants ficam iguais. Nenhuma tabela ou política
-- muda. Espelho: `acoesDaParte` e `PERFIS_DO_TRABALHO` em src/domain/trabalho.ts.

create or replace function public.pausar_parte(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns public.job_etapa_partes
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_parte public.job_etapa_partes;
  v_etapa public.job_etapas;
  v_job   public.jobs;
begin
  if v_eu is null or not public.tem_perfil('{coordenacao,executor}') then
    raise exception 'Você não tem permissão para pausar esta parte.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  if v_parte.concluida_em is not null then
    raise exception 'Esta parte já foi concluída.';
  end if;
  if v_parte.pausada then
    return v_parte;
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);
  if v_parte.iniciada_em is null then
    raise exception 'Só dá para pausar uma parte já iniciada.';
  end if;
  if not public.eh_coordenacao() and public.job_em_standby(v_job.id) then
    raise exception 'Job em stand by: não dá para pausar.';
  end if;

  perform set_config('app.contexto', format('trabalho: pausar %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);
  update public.job_etapa_partes set pausada = true where id = v_parte.id returning * into v_parte;
  perform public.registrar_evento(v_parte.id, 'pausar');
  perform public.avisar(
    'pausa',
    p_parte_id := v_parte.id,
    p_pessoas := array[v_parte.executor_id],
    p_sem_pessoa := v_eu,
    p_texto := public.texto_da_parte(v_parte.id) || ' foi pausado pela coordenação',
    p_dados := jsonb_strip_nulls(jsonb_build_object('etapa', v_etapa.etapa_cod, 'parte', public.parte_no_aviso(v_parte.id)))
  );
  return v_parte;
end $$;

comment on function public.pausar_parte(uuid, timestamptz) is
  'T-78 R3 e T-119: pausa a parte iniciada (evento pausar). Coordenação (qualquer parte, também com o job em stand '
  'by) e o executor da parte (fora de stand by). Avisa o executor interno quando outra pessoa pausa.';
