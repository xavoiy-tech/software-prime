-- T-63 (revisão do PR #54, importante 1) — "Fechar" da janela "Job criado" não apaga as observações.
-- Em 20261206230100_aprovacao_funcoes.sql, confirmar_job_criado gravava p_obs/p_obs_faturamento como vinham: uma
-- chamada só com o job ("Alocar agora", ou outra tela) apagava as observações para a execução e para o financeiro.
-- Decisão do gerente: observação em branco na chamada (omitida, nula, vazia ou só espaços) MANTÉM o texto atual;
-- só texto preenchido substitui. Para limpar uma observação, a coordenação edita o orçamento (salvar_orcamento).
-- O resto da função é igual à versão anterior (create or replace mantém os grants).

create or replace function public.confirmar_job_criado(
  p_job_id uuid,
  p_obs text default null,
  p_obs_faturamento text default null,
  p_atualizado_em_esperado timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_eu       uuid := public.pessoa_atual_id();
  v_obs      text := nullif(btrim(coalesce(p_obs, '')), '');
  v_obs_fat  text := nullif(btrim(coalesce(p_obs_faturamento, '')), '');
  v_orc_id   uuid;
  v_orc      public.orcamentos;
  v_job      public.jobs;
  v_copia    jsonb;
  v_criados  integer := 0;
  v_job_em   timestamptz;
  v_orc_em   timestamptz;
begin
  if not public.tem_perfil('{coordenacao,comercial}') then
    raise exception 'Você não tem permissão para confirmar o job criado.' using errcode = '42501';
  end if;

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

  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'A aprovação deste job foi desfeita.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if not public.eh_coordenacao() and v_job.arquivos_renomeados and v_job.pasta_transferida then
    raise exception 'Depois de fechada a janela, só a coordenação altera o job.' using errcode = '42501';
  end if;

  perform set_config('app.contexto', format('job criado: job %s', v_job.numero), true);

  -- Em branco = mantém o que está gravado; preenchido = substitui (só grava se mudou).
  v_obs := coalesce(v_obs, v_orc.obs);
  v_obs_fat := coalesce(v_obs_fat, v_orc.obs_faturamento);
  update public.orcamentos
  set obs = v_obs, obs_faturamento = v_obs_fat
  where id = v_orc.id and (obs is distinct from v_obs or obs_faturamento is distinct from v_obs_fat);
  update public.jobs
  set arquivos_renomeados = true, pasta_transferida = true
  where id = v_job.id and not (arquivos_renomeados and pasta_transferida);

  -- Aviso ao financeiro uma vez só (a trava do job serializa dois cliques em "Fechar"). Job importado sem cópia:
  -- sem aviso (não há valor aprovado).
  v_copia := v_job.orcamento_aprovado;
  if v_copia ? 'valor' and not exists (select 1 from public.avisos a where a.job_id = v_job.id and a.tipo = 'aprovado') then
    v_criados := public.avisar(
      'aprovado',
      p_job_id := v_job.id,
      p_perfis := '{financeiro}',
      p_sem_pessoa := v_eu,
      p_dados := case
        when jsonb_array_length(coalesce(v_copia -> 'opcoes', '[]'::jsonb)) > 1
          then jsonb_build_object('opcao', (v_copia ->> 'opcao_numero')::integer)
        else '{}'::jsonb
      end,
      p_valor := (v_copia ->> 'valor')::numeric,
      p_moeda := (v_copia ->> 'moeda')::public.moeda
    );
  end if;

  select atualizado_em into v_job_em from public.jobs where id = v_job.id;
  select atualizado_em into v_orc_em from public.orcamentos where id = v_orc.id;
  return jsonb_build_object(
    'job_atualizado_em', v_job_em,
    'orcamento_atualizado_em', v_orc_em,
    'avisos_criados', v_criados
  );
end $$;

comment on function public.confirmar_job_criado(uuid, text, text, timestamptz) is
  'T-63 R12/R13: "Fechar" da janela Job criado. Grava arquivos renomeados e pasta transferida, as observações do '
  'orçamento (em branco mantém o texto atual; preenchido substitui) e, uma vez por job, o aviso "aprovado" a cada '
  'pessoa do financeiro com valor e moeda. Recusa job desfeito ou cancelado; comercial só com a janela aberta. '
  'Coordenação e comercial.';
