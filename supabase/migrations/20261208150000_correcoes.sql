-- T-76 (N-44), parte B — Correções no banco: a "rodada de correção" (peça comum, também da T-81), "Pedir correção
-- ao tradutor" e "Desfazer correção". Regras: AGENTS.md (regras 2, 5 e 7), docs/05 "Avanço das etapas", docs/12 §2
-- "Correções", docs/14 §3.2 e §6, gestao/tarefas/T-76.md (R1 a R5, diferenças (a) a (e), Plano §2).
--
-- Nenhuma tabela, coluna, política ou grant de tabela novos, e nada se apaga: só funções (com_erros, rodada, origem,
-- correcao_de_id e removida_em existem desde a T-60).
--   criar_rodada_de_correcao   (interna) conclui "com erros" a etapa que pede e abre o serviço refeito e a nova
--                              conferência logo depois dela ('tradutor' = TRD + REV; 'edt' = EDT + CONF EDT).
--   pedir_correcao_ao_tradutor na revisão com tradutor de fora. Só a coordenação.
--   desfazer_correcao          tira a rodada (removida_em) e volta a etapa que pediu a pendente. Só a coordenação;
--                              vale para a rodada do tradutor e para a de editoração.
--
-- Quem pode (PERFIS_DO_TRABALHO, src/domain/trabalho.ts): comercial, financeiro, executor e login desativado: 42501;
-- visitante sem execute; a interna não tem grant. A T-81 chamará a interna pela função dela (devolver_para_edt).
--
-- Espelho de src/domain/job/correcao.ts (planoDaRodada e planoDeDesfazer): mudar uma exige mudar a outra, inclusive
-- as mensagens. Nenhum aviso é criado (o "disponível" é da T-80) e nenhum custo: etapa 'correcao' ou 'rodada' nasce
-- sem custo (contrato para a T-85).

-- 1. A rodada (R2 a R4) ----------------------------------------------------------------------------------------------
-- Quem chama já conferiu o perfil e passou por parte_para_trabalho (job e parte travados, job e etapa ativos) e pela
-- versão da parte. Aqui ficam as conferências comuns aos dois tipos. Não passa por concluir_parte: ela exige executor,
-- avisa "concluído" e conclui a FIN do revisor, e aqui nada disso acontece.

create function public.criar_rodada_de_correcao(p_parte_id uuid, p_tipo text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_parte    public.job_etapa_partes;
  v_etapa    public.job_etapas;
  v_job      public.jobs;
  v_tradutor boolean := p_tipo = 'tradutor';
  v_servico  text;
  v_conf     text;
  v_anterior uuid;
  v_executor uuid;
  v_refeita  uuid := gen_random_uuid();
  v_nova     uuid := gen_random_uuid();
  v_rodada   smallint;
  v_palavras integer;
begin
  if p_tipo is null or p_tipo not in ('tradutor', 'edt') then
    raise exception 'Tipo de correção inválido.';
  end if;
  select * into v_parte from public.job_etapa_partes where id = p_parte_id;
  if v_parte.id is null then
    raise exception 'Parte não encontrada.';
  end if;
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  select * into v_job from public.jobs where id = v_etapa.job_id;

  v_servico := case when v_tradutor then 'TRD' else 'EDT' end;
  v_conf := case when v_tradutor then 'REV' else 'CONF EDT' end;
  if v_etapa.etapa_cod <> v_conf then
    raise exception '%', case
      when v_tradutor then 'A correção ao tradutor é pedida na revisão.'
      else 'A volta para a editoração é pedida na conferência.'
    end;
  end if;
  -- (e) Uma rodada viva por etapa que pede.
  if exists (
    select 1 from public.job_etapas x
    where x.correcao_de_id = v_etapa.id and x.removida_em is null and x.desfeita_em is null
  ) then
    raise exception '%', case
      when v_tradutor then 'Já há uma correção aberta para esta revisão. Use Desfazer correção.'
      else 'Esta conferência já foi devolvida para a editoração. Avise a coordenação.'
    end;
  end if;
  if v_parte.concluida_em is not null then
    raise exception 'Esta etapa já foi concluída.';
  end if;
  if public.etapa_dividida(v_etapa.id) then
    raise exception 'A correção não vale para etapa dividida.';
  end if;

  -- A última etapa do serviço antes desta, do mesmo item e destino (etapaAnteriorDoCodigo).
  select e.id into v_anterior
  from public.job_etapas e
  where e.job_id = v_etapa.job_id and e.ordem < v_etapa.ordem and e.etapa_cod = v_servico
    and e.removida_em is null and e.desfeita_em is null
    and e.item_id is not distinct from v_etapa.item_id
    and e.destino_id is not distinct from v_etapa.destino_id
  order by e.ordem desc
  limit 1;
  if v_tradutor and v_anterior is null then
    raise exception 'Não há tradução antes desta revisão.';
  end if;
  v_executor := public.executor_principal_da_etapa(v_anterior);   -- sem etapa anterior: sem executor (R4)
  v_rodada := v_etapa.rodada + 1;
  v_palavras := case when v_tradutor then 0 end;   -- R2: 0 não soma na carga; R4: em branco

  perform set_config('app.contexto',
    format('correção: pedir na %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);

  -- A etapa que pediu: concluída (mesmo sem executor ou sem início), "com erros" e sem a caixa do revisor (R3).
  update public.job_etapa_partes
  set concluida_em = now(), concluida_por = public.pessoa_atual_id(), pausada = false
  where id = v_parte.id;
  perform public.registrar_evento(v_parte.id, 'concluir');
  update public.job_etapas set com_erros = true, revisor_finaliza = false where id = v_etapa.id;

  -- Abre dois lugares logo depois dela. Vão junto as removidas (a unicidade de (job_id, ordem) é adiada).
  update public.job_etapas set ordem = ordem + 2 where job_id = v_etapa.job_id and ordem > v_etapa.ordem;

  -- A tradução de correção é "· correção", sem número (rodada 1); a editoração é "· 2ª". A caixa "o revisor também
  -- finaliza" passa para a nova revisão.
  insert into public.job_etapas
    (id, job_id, item_id, destino_id, cadeia, ordem, etapa_cod, revisor_finaliza, rodada, origem, correcao_de_id)
  values
    (v_refeita, v_etapa.job_id, v_etapa.item_id, v_etapa.destino_id, v_etapa.cadeia, v_etapa.ordem + 1, v_servico,
     false, case when v_tradutor then 1 else v_rodada end,
     (case when v_tradutor then 'correcao' else 'rodada' end)::public.origem_etapa, v_etapa.id),
    (v_nova, v_etapa.job_id, v_etapa.item_id, v_etapa.destino_id, v_etapa.cadeia, v_etapa.ordem + 2, v_conf,
     v_tradutor and v_etapa.revisor_finaliza, v_rodada, 'rodada', v_etapa.id);
  insert into public.job_etapa_partes (etapa_id, numero, executor_id, palavras) values
    (v_refeita, 1, v_executor, v_palavras),
    (v_nova, 1, v_parte.executor_id, v_palavras);

  -- O job deixa de estar disponível para liberar.
  update public.jobs set pronto_em = null, pronto_por = null where id = v_job.id and pronto_em is not null;

  return jsonb_build_object(
    'etapa_id', v_etapa.id,
    'parte_id', v_parte.id,
    'etapas', jsonb_build_array(v_refeita, v_nova),
    'rodada', v_rodada,
    'criada', true
  );
end $$;

comment on function public.criar_rodada_de_correcao(uuid, text) is
  'T-76 (interna; sem grant): conclui "com erros" a parte que pede a correção e abre o serviço refeito e a nova '
  'conferência logo depois dela (tradutor: TRD + REV; edt: EDT + CONF EDT), sem prazo e sem custo. Quem chama confere '
  'perfil, dono, versão e stand by. Espelho de planoDaRodada (src/domain/job/correcao.ts).';

-- 2. "Pedir correção ao tradutor" (R1) -------------------------------------------------------------------------------
-- Pedido repetido (a revisão já concluída "com erros" e a rodada viva) devolve a rodada sem gravar nada, antes de
-- conferir a versão (D7 da T-78). (b) Não se pede com o job em stand by.

create function public.pedir_correcao_ao_tradutor(p_parte_id uuid, p_atualizado_em timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_parte    public.job_etapa_partes;
  v_etapa    public.job_etapas;
  v_anterior uuid;
  v_abertas  uuid[];
  v_rodada   smallint;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação pede correção ao tradutor.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;

  if v_parte.concluida_em is not null then
    select array_agg(x.id order by x.ordem), max(x.rodada) into v_abertas, v_rodada
    from public.job_etapas x
    where x.correcao_de_id = v_etapa.id and x.removida_em is null and x.desfeita_em is null;
    if v_etapa.com_erros and v_etapa.etapa_cod = 'REV' and v_abertas is not null then
      return jsonb_build_object(
        'etapa_id', v_etapa.id,
        'parte_id', v_parte.id,
        'etapas', to_jsonb(v_abertas),
        'rodada', v_rodada,
        'criada', false
      );
    end if;
    raise exception 'Esta etapa já foi concluída.';
  end if;
  perform public.parte_conferir_versao(v_parte, p_atualizado_em);

  if v_etapa.etapa_cod = 'REV' and not public.etapa_dividida(v_etapa.id) then
    select e.id into v_anterior
    from public.job_etapas e
    where e.job_id = v_etapa.job_id and e.ordem < v_etapa.ordem and e.etapa_cod = 'TRD'
      and e.removida_em is null and e.desfeita_em is null
      and e.item_id is not distinct from v_etapa.item_id
      and e.destino_id is not distinct from v_etapa.destino_id
    order by e.ordem desc
    limit 1;
    -- R1: só quando o tradutor principal é de fora. Sem tradução antes, a interna recusa.
    if v_anterior is not null and not exists (
      select 1 from public.pessoas p
      where p.id = public.executor_principal_da_etapa(v_anterior) and p.tipo = 'EXT'
    ) then
      raise exception 'A correção é pedida quando o tradutor é de fora.';
    end if;
  end if;
  if public.job_em_standby(v_etapa.job_id) then
    raise exception 'Job em stand by: não dá para pedir correção.';
  end if;

  return public.criar_rodada_de_correcao(v_parte.id, 'tradutor');
end $$;

comment on function public.pedir_correcao_ao_tradutor(uuid, timestamptz) is
  'T-76 R1: na revisão aberta e sem divisão cuja tradução anterior é de um tradutor de fora, conclui a revisão "com '
  'erros" e abre a tradução de correção e a nova revisão. Só a coordenação; recusa com o job em stand by; pedido '
  'repetido devolve a mesma rodada sem gravar.';

-- 3. "Desfazer correção" (R5, (c), (d)) ------------------------------------------------------------------------------
-- Parte da tradução de correção ou da editoração de rodada 2 ou maior. A versão é a da ETAPA. Já removida (pedido
-- repetido) devolve sem gravar. Vale com o job em stand by. A etapa que pediu é reaberta por reabrir_parte (evento
-- reabrir e fim do "disponível para liberar").

create function public.desfazer_correcao(p_etapa_id uuid, p_atualizado_em timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id    uuid;
  v_job       public.jobs;
  v_etapa     public.job_etapas;
  v_pedinte   public.job_etapas;
  v_rodada    uuid[];
  v_revisor   boolean;
  v_contexto  text;
  r           record;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação desfaz uma correção.' using errcode = '42501';
  end if;
  select e.job_id into v_job_id from public.job_etapas e where e.id = p_etapa_id;
  if v_job_id is null then
    raise exception 'Etapa não encontrada.';
  end if;

  v_job := public.job_travar(v_job_id);
  if v_job.aprovacao_desfeita_em is not null then
    raise exception 'Este job não está mais ativo.';
  end if;
  if v_job.cancelado_em is not null then
    raise exception 'Este job foi cancelado.';
  end if;
  if v_job.liberado_em is not null then
    raise exception 'Este job já foi liberado ao cliente.';
  end if;
  begin
    select * into v_etapa from public.job_etapas where id = p_etapa_id for update;
  exception when lock_not_available then
    raise exception 'O job está sendo gravado por outra pessoa. Tente de novo.' using errcode = '55P03';
  end;

  if v_etapa.removida_em is not null then
    return jsonb_build_object('etapa_id', v_etapa.correcao_de_id, 'removidas', '[]'::jsonb, 'desfeita', false);
  end if;
  if p_atualizado_em is not null and p_atualizado_em is distinct from v_etapa.atualizado_em then
    raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
  end if;
  if v_etapa.correcao_de_id is null
     or not ((v_etapa.etapa_cod = 'TRD' and v_etapa.origem = 'correcao')
             or (v_etapa.etapa_cod = 'EDT' and v_etapa.rodada > 1)) then
    raise exception 'Esta etapa não é de uma correção.';
  end if;

  -- A rodada: as etapas vivas criadas pelo mesmo pedido.
  select array_agg(x.id order by x.ordem), bool_or(x.revisor_finaliza) into v_rodada, v_revisor
  from public.job_etapas x
  where x.job_id = v_job.id and x.correcao_de_id = v_etapa.correcao_de_id
    and x.removida_em is null and x.desfeita_em is null;

  -- Não solta uma rodada mais nova, que ficaria apontando para uma etapa removida.
  if exists (
    select 1 from public.job_etapas x
    where x.correcao_de_id = any (v_rodada) and x.removida_em is null and x.desfeita_em is null
  ) then
    raise exception 'Há uma correção mais nova: desfaça primeiro a mais nova.';
  end if;
  -- (c) Nunca tira trabalho concluído do histórico.
  if exists (
    select 1 from public.job_etapa_partes p where p.etapa_id = any (v_rodada) and p.concluida_em is not null
  ) then
    raise exception 'Esta correção já tem trabalho concluído: não dá para desfazer.';
  end if;
  if public.etapa_dividida(v_etapa.id) then
    raise exception 'A correção não vale para etapa dividida.';
  end if;

  select * into v_pedinte from public.job_etapas where id = v_etapa.correcao_de_id;
  v_contexto := format('correção: desfazer na %s (job %s)', v_pedinte.etapa_cod, v_job.numero);

  perform set_config('app.contexto', v_contexto, true);
  update public.job_etapas set removida_em = now() where id = any (v_rodada);

  for r in
    select p.id from public.job_etapa_partes p
    where p.etapa_id = v_pedinte.id and p.concluida_em is not null
    order by p.numero
  loop
    perform public.reabrir_parte(r.id);
  end loop;

  -- (d) A caixa "o revisor também finaliza" volta para a revisão que pediu.
  perform set_config('app.contexto', v_contexto, true);
  update public.job_etapas
  set com_erros = false, revisor_finaliza = revisor_finaliza or v_revisor
  where id = v_pedinte.id;
  update public.jobs set pronto_em = null, pronto_por = null where id = v_job.id and pronto_em is not null;

  return jsonb_build_object('etapa_id', v_pedinte.id, 'removidas', to_jsonb(v_rodada), 'desfeita', true);
end $$;

comment on function public.desfazer_correcao(uuid, timestamptz) is
  'T-76 R5: tira a rodada de correção (removida_em; nada se apaga), reabre a etapa que pediu, limpa o "com erros" e '
  'devolve a ela a caixa do revisor. Recusa rodada com trabalho concluído ou com uma mais nova aberta. Só a '
  'coordenação; vale com o job em stand by; pedido repetido não grava. Espelho de planoDeDesfazer (correcao.ts).';

-- 4. Permissões ------------------------------------------------------------------------------------------------------

revoke all on function public.criar_rodada_de_correcao(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.pedir_correcao_ao_tradutor(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.pedir_correcao_ao_tradutor(uuid, timestamptz) to authenticated;
revoke all on function public.desfazer_correcao(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.desfazer_correcao(uuid, timestamptz) to authenticated;
