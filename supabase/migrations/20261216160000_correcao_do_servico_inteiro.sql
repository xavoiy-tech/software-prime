-- T-176 (fatia 3, resposta 27 da Fernanda), correção do serviço inteiro: o pedido de correção ao tradutor também vale
-- quando a revisão está dividida por documento, e cobre todos os documentos de uma vez. Regras: AGENTS.md (regras 2, 5
-- e 7), docs/05 "Correções", docs/14 §3.2 e §6, gestao/tarefas/T-176.md (R2, P-176-02, P-176-03, P-176-05).
--
-- Nenhuma tabela, coluna, política ou grant de tabela novos, e nada se apaga: só funções.
--   criar_rodada_de_correcao   (interna; também da T-81) para 'tradutor' aceita a etapa dividida: conclui "com erros"
--                              as partes abertas (as já concluídas seguem), e a nova revisão fica com o executor
--                              principal da revisão que pediu. Para 'edt' continua recusando etapa dividida (P-176-05).
--   pedir_correcao_ao_tradutor ganha p_partes_lidas (a versão lida de cada parte, obrigatória com divisão); a
--                              assinatura muda: a antiga sai e a nova tem os mesmos grants (só coordenação).
--   desfazer_correcao          reabre só as partes que o pedido concluiu, não as que já estavam concluídas antes.
--
-- Espelho de src/domain/job/correcao.ts (planoDaRodada, planoDeDesfazer, podePedirCorrecaoAoTradutor): mudar uma
-- exige mudar a outra, inclusive as mensagens. A rodada continua sem prazo, sem custo e sem aviso.

-- 1. A rodada ------------------------------------------------------------------------------------------------------
-- Quem chama já conferiu o perfil e passou por parte_para_trabalho (job e parte travados, job e etapa ativos) e pela
-- versão. A etapa que pediu é a da parte recebida: no tradutor ela pode ter várias partes (todas travadas pelo job).

create or replace function public.criar_rodada_de_correcao(p_parte_id uuid, p_tipo text) returns jsonb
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
  v_revisor  uuid;
  v_refeita  uuid := gen_random_uuid();
  v_nova     uuid := gen_random_uuid();
  v_rodada   smallint;
  v_palavras integer;
  r          record;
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
  if v_tradutor then
    -- Serviço inteiro (T-176): vale com a revisão dividida; só não há o que pedir se todas as partes já estão concluídas.
    if not exists (
      select 1 from public.job_etapa_partes p where p.etapa_id = v_etapa.id and p.concluida_em is null
    ) then
      raise exception 'Esta etapa já foi concluída.';
    end if;
  else
    if v_parte.concluida_em is not null then
      raise exception 'Esta etapa já foi concluída.';
    end if;
    -- P-176-05: a editoração dividida segue recusada (a T-81 não muda).
    if public.etapa_dividida(v_etapa.id) then
      raise exception 'A correção não vale para etapa dividida.';
    end if;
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
  -- A nova conferência: o executor da parte única; com a revisão dividida, o principal (P-176-02).
  v_revisor := public.executor_principal_da_etapa(v_etapa.id);
  v_rodada := v_etapa.rodada + 1;
  v_palavras := case when v_tradutor then 0 end;   -- R2: 0 não soma na carga; R4: em branco

  perform set_config('app.contexto',
    format('correção: pedir na %s (job %s)', v_etapa.etapa_cod, v_job.numero), true);

  -- A etapa que pediu: as partes abertas ficam concluídas (mesmo sem executor ou sem início), a etapa "com erros" e
  -- sem a caixa do revisor (R3). As que já estavam concluídas seguem como estão (P-176-03).
  for r in
    select p.id from public.job_etapa_partes p
    where p.etapa_id = v_etapa.id and p.concluida_em is null
    order by p.numero, p.id
  loop
    update public.job_etapa_partes
    set concluida_em = now(), concluida_por = public.pessoa_atual_id(), pausada = false
    where id = r.id;
    perform public.registrar_evento(r.id, 'concluir');
  end loop;
  update public.job_etapas set com_erros = true, revisor_finaliza = false where id = v_etapa.id;

  -- Abre dois lugares logo depois dela. Vão junto as removidas (a unicidade de (job_id, ordem) é adiada).
  update public.job_etapas set ordem = ordem + 2 where job_id = v_etapa.job_id and ordem > v_etapa.ordem;

  -- A tradução de correção é "· correção", sem número (rodada 1); a editoração é "· 2ª". A caixa "o revisor também
  -- finaliza" passa para a nova revisão. As etapas novas nascem sem divisão (uma parte cada).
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
    (v_nova, 1, v_revisor, v_palavras);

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
  'T-76/T-176 (interna; sem grant): conclui "com erros" as partes abertas da etapa que pede a correção (as já '
  'concluídas seguem) e abre o serviço refeito e a nova conferência logo depois dela (tradutor: TRD + REV, vale com a '
  'revisão dividida; edt: EDT + CONF EDT, só sem divisão), sem prazo e sem custo. A nova conferência fica com o '
  'executor principal da etapa que pediu. Quem chama confere perfil, dono, versão e stand by. Espelho de '
  'planoDaRodada (src/domain/job/correcao.ts).';

-- 2. "Pedir correção ao tradutor" ------------------------------------------------------------------------------------
-- Pedido repetido (a revisão já concluída "com erros" e a rodada viva) devolve a rodada sem gravar nada, antes de
-- conferir a versão (D7 da T-78). Não se pede com o job em stand by. Revisão dividida: p_partes_lidas é obrigatório
-- ([{id, atualizado_em}] de todas as partes) e conferido contra o gravado, como o salvar_alocacao faz.

drop function public.pedir_correcao_ao_tradutor(uuid, timestamptz);

create function public.pedir_correcao_ao_tradutor(
  p_parte_id uuid,
  p_atualizado_em timestamptz default null,
  p_partes_lidas jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_parte    public.job_etapa_partes;
  v_etapa    public.job_etapas;
  v_anterior uuid;
  v_abertas  uuid[];
  v_rodada   smallint;
  v_dividida boolean;
begin
  if public.pessoa_atual_id() is null or not public.eh_coordenacao() then
    raise exception 'Só a coordenação pede correção ao tradutor.' using errcode = '42501';
  end if;
  v_parte := public.parte_para_trabalho(p_parte_id);
  select * into v_etapa from public.job_etapas where id = v_parte.etapa_id;
  v_dividida := public.etapa_dividida(v_etapa.id);
  -- Todas as partes da etapa, sempre na mesma ordem (o job já está travado: ninguém grava a alocação ao mesmo tempo).
  perform 1 from public.job_etapa_partes p where p.etapa_id = v_etapa.id order by p.id for update;

  if not exists (select 1 from public.job_etapa_partes p where p.etapa_id = v_etapa.id and p.concluida_em is null) then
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

  if v_dividida then
    -- Serviço inteiro: as partes lidas são exatamente as de hoje, com a mesma versão.
    if p_partes_lidas is null or jsonb_typeof(p_partes_lidas) <> 'array' then
      raise exception 'Dados inválidos (alocação).';
    end if;
    if (select count(*) from public.job_etapa_partes p where p.etapa_id = v_etapa.id) <> jsonb_array_length(p_partes_lidas)
       or (select count(distinct l.id) from jsonb_to_recordset(p_partes_lidas) as l(id uuid, atualizado_em timestamptz))
          <> jsonb_array_length(p_partes_lidas)
       or exists (
         select 1 from jsonb_to_recordset(p_partes_lidas) as l(id uuid, atualizado_em timestamptz)
         left join public.job_etapa_partes p on p.id = l.id and p.etapa_id = v_etapa.id
         where p.id is null or p.atualizado_em is distinct from l.atualizado_em
       ) then
      raise exception 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.' using errcode = 'PT409';
    end if;
  else
    perform public.parte_conferir_versao(v_parte, p_atualizado_em);
  end if;

  if v_etapa.etapa_cod = 'REV' then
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

comment on function public.pedir_correcao_ao_tradutor(uuid, timestamptz, jsonb) is
  'T-76/T-176 R1: na revisão aberta cuja tradução anterior é de um tradutor de fora, conclui "com erros" as partes '
  'abertas da revisão e abre a tradução de correção e a nova revisão. Com a revisão dividida por documento o pedido '
  'vale para o serviço inteiro e p_partes_lidas (todas as partes, com a versão lida) é obrigatório (PT409 se mudou). '
  'Só a coordenação; recusa com o job em stand by; pedido repetido devolve a mesma rodada sem gravar.';

-- 3. "Desfazer correção" ----------------------------------------------------------------------------------------------
-- Igual à da T-76 (20261208150000), exceto a reabertura da etapa que pediu: sem divisão, a parte única; com a revisão
-- dividida, só as partes que o pedido concluiu (concluídas no instante em que a rodada nasceu ou depois), e não as que
-- os revisores já tinham concluído antes.

create or replace function public.desfazer_correcao(p_etapa_id uuid, p_atualizado_em timestamptz default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp set lock_timeout = '5s' as $$
declare
  v_job_id    uuid;
  v_job       public.jobs;
  v_etapa     public.job_etapas;
  v_pedinte   public.job_etapas;
  v_rodada    uuid[];
  v_revisor   boolean;
  v_contexto  text;
  v_inicio    timestamptz;
  v_dividida  boolean;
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
  select array_agg(x.id order by x.ordem), bool_or(x.revisor_finaliza), min(x.criado_em)
  into v_rodada, v_revisor, v_inicio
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
  v_dividida := public.etapa_dividida(v_pedinte.id);
  v_contexto := format('correção: desfazer na %s (job %s)', v_pedinte.etapa_cod, v_job.numero);

  perform set_config('app.contexto', v_contexto, true);
  update public.job_etapas set removida_em = now() where id = any (v_rodada);

  -- A parte única volta sempre; com a revisão dividida, só as que o pedido concluiu (T-176): as concluídas antes do
  -- pedido têm a conclusão anterior ao nascimento da rodada.
  for r in
    select p.id from public.job_etapa_partes p
    where p.etapa_id = v_pedinte.id and p.concluida_em is not null
      and (not v_dividida or p.concluida_em >= v_inicio)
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
  'T-76/T-176 R5: tira a rodada de correção (removida_em; nada se apaga), reabre a etapa que pediu (com a revisão '
  'dividida, só as partes que o pedido concluiu), limpa o "com erros" e devolve a ela a caixa do revisor. Recusa '
  'rodada com trabalho concluído ou com uma mais nova aberta. Só a coordenação; vale com o job em stand by; pedido '
  'repetido não grava. Espelho de planoDeDesfazer (correcao.ts).';

-- 4. Permissões ------------------------------------------------------------------------------------------------------
-- As funções recriadas com a mesma assinatura (criar_rodada_de_correcao, desfazer_correcao) mantêm os grants. A
-- pedir_correcao_ao_tradutor é nova (assinatura mudou): só authenticated executa; dentro dela, só a coordenação.

revoke all on function public.pedir_correcao_ao_tradutor(uuid, timestamptz, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.pedir_correcao_ao_tradutor(uuid, timestamptz, jsonb) to authenticated;
