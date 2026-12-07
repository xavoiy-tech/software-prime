-- T-78 (N-46) — Leitura do trabalho do executor: job_para_executor (interna), minhas_tarefas e meu_historico.
-- Regras: AGENTS.md (regras 5 e 6), docs/14 §3.3 e §6, gestao/tarefas/T-78.md (R13 a R15, D8 a D10, Plano §4 e §6).
-- As transições ficam na migração anterior (20261207100000_trabalho_executor.sql).
--
-- O executor não lê jobs, etapas, parciais nem o orçamento (a cópia congelada e o orçamento têm valores). A fila
-- precisa do job INTEIRO (todas as etapas e partes, com os executores das outras pessoas: etapa anterior,
-- finalização e "aguardando"), então estas funções o montam coluna a coluna (D8), nunca com to_jsonb(linha): uma
-- coluna nova com valor numa tabela do orçamento nunca vaza sozinha. NENHUM valor em dinheiro nem moeda sai daqui.
--
-- A RLS continua deixando o executor ler direto só as próprias partes (para o tempo real, D9 e D10); quem filtra
-- job cancelado, liberado, desfeito e etapa removida é minhas_tarefas. A tela relê esta função ao mudar uma parte
-- sua, ao chegar aviso, ao voltar à aba e a cada 60 s.
--
-- Quem: qualquer login com perfil lê a própria fila e o próprio histórico (comercial e financeiro sem parte recebem
-- jobs vazios); outra pessoa só a coordenação ("Ver como", N-70; "Ver trabalho de", N-50). Sem pessoa atual: 42501.

-- 1. O job para o executor (Plano §6) ------------------------------------------------------------------------------
-- Itens = os citados pelas etapas do job (podem ser de outra opção do mesmo orçamento, D7 da T-60). Do cliente, só o
-- nome. Do orçamento, só número, prévia e observações para a execução (obs; obs_faturamento nunca).

create function public.job_para_executor(p_job_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', j.id,
    'numero', j.numero,
    'orcamento_numero', o.numero,
    'orcamento_numero_legado', o.numero_legado,
    'cliente_nome', c.nome,
    'aprovado_em', j.aprovado_em,
    'prazo_tipo', j.prazo_tipo,
    'prazo', j.prazo,
    'prazo_hora', j.prazo_hora,
    'prazo_cliente', j.prazo_cliente,
    'pedido_compra', j.pedido_compra,
    'previa', o.previa,
    'documento_final_recebido_em', j.documento_final_recebido_em,
    'obs', o.obs,
    'liberado_em', j.liberado_em,
    'cancelado_em', j.cancelado_em,
    'aprovacao_desfeita_em', j.aprovacao_desfeita_em,
    'em_standby', public.job_em_standby(j.id),
    'motivo_standby', public.job_motivo_standby(j.id),
    'atualizado_em', j.atualizado_em,
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'ordem', i.ordem,
        'servico', i.servico,
        'idioma_origem', i.idioma_origem,
        'destinos', coalesce((
          select jsonb_agg(jsonb_build_object('id', d.id, 'ordem', d.ordem, 'idioma_destino', d.idioma_destino)
                           order by d.ordem, d.id)
          from public.orcamento_item_destinos d where d.item_id = i.id
        ), '[]'::jsonb),
        'palavras', i.palavras,
        'formatacao', i.formatacao,
        'imagens', i.imagens,
        'paginas', i.paginas,
        'entrega', i.entrega,
        'legenda', i.legenda,
        'legendagem', i.legendagem,
        'legenda_antes', i.legenda_antes,
        'mesmo_arquivo_anterior', i.mesmo_arquivo_anterior,
        'dupla_grupo', i.dupla_grupo,
        'dupla_etapa', i.dupla_etapa,
        'arquivos', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', a.id, 'ordem', a.ordem, 'nome', a.nome, 'paginas', a.paginas, 'imagens', a.imagens,
            'palavras', a.palavras, 'palavras_word', a.palavras_word, 'duracao_seg', a.duracao_seg,
            'selecao_paginas', a.selecao_paginas
          ) order by a.ordem, a.id)
          from public.orcamento_item_arquivos a where a.item_id = i.id
        ), '[]'::jsonb)
      ) order by i.ordem, i.id)
      from public.orcamento_itens i
      where i.id in (select e.item_id from public.job_etapas e where e.job_id = j.id)
    ), '[]'::jsonb),
    'etapas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'job_id', e.job_id, 'item_id', e.item_id, 'destino_id', e.destino_id, 'etapa_cod', e.etapa_cod,
        'cadeia', e.cadeia, 'ordem', e.ordem, 'revisao_paralela', e.revisao_paralela,
        'revisor_finaliza', e.revisor_finaliza, 'com_erros', e.com_erros, 'rodada', e.rodada, 'origem', e.origem,
        'correcao_de_id', e.correcao_de_id, 'removida_em', e.removida_em, 'desfeita_em', e.desfeita_em
      ) order by e.ordem, e.id)
      from public.job_etapas e where e.job_id = j.id
    ), '[]'::jsonb),
    'partes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'etapa_id', p.etapa_id, 'numero', p.numero, 'parcial_id', p.parcial_id,
        'executor_id', p.executor_id, 'prazo', p.prazo, 'prazo_hora', p.prazo_hora, 'palavras', p.palavras,
        'palavras_contadas', p.palavras_contadas, 'documentos', p.documentos, 'priorizada_em', p.priorizada_em,
        'iniciada_em', p.iniciada_em, 'pausada', p.pausada, 'concluida_em', p.concluida_em,
        'concluida_por', p.concluida_por, 'atualizado_em', p.atualizado_em
      ) order by e.ordem, p.numero, p.id)
      from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = j.id
    ), '[]'::jsonb),
    'parte_arquivos', coalesce((
      select jsonb_agg(jsonb_build_object('parte_id', pa.parte_id, 'arquivo_id', pa.arquivo_id)
                       order by pa.parte_id, pa.arquivo_id)
      from public.parte_arquivos pa
      join public.job_etapa_partes p on p.id = pa.parte_id
      join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = j.id
    ), '[]'::jsonb),
    'parte_arquivo_palavras', coalesce((
      select jsonb_agg(jsonb_build_object('parte_id', pw.parte_id, 'arquivo_id', pw.arquivo_id, 'palavras', pw.palavras)
                       order by pw.parte_id, pw.arquivo_id)
      from public.parte_arquivo_palavras pw
      join public.job_etapa_partes p on p.id = pw.parte_id
      join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = j.id
    ), '[]'::jsonb),
    'parciais', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pc.id, 'job_id', pc.job_id, 'item_id', pc.item_id, 'arquivo_id', pc.arquivo_id, 'numero', pc.numero,
        'pagina_de', pc.pagina_de, 'pagina_ate', pc.pagina_ate
      ) order by pc.numero, pc.id)
      from public.job_parciais pc where pc.job_id = j.id
    ), '[]'::jsonb)
  )
  from public.jobs j
  join public.orcamentos o on o.id = j.orcamento_id
  join public.clientes c on c.id = o.cliente_id
  where j.id = p_job_id
$$;

comment on function public.job_para_executor(uuid) is
  'T-78 (interna): o job inteiro para a fila do executor (cabeçalho, itens com destinos e arquivos, etapas, partes, '
  'arquivos e palavras das partes, parciais), montado coluna a coluna, sem nenhum valor em dinheiro nem moeda.';

revoke all on function public.job_para_executor(uuid) from public, anon, authenticated, service_role;

-- Pessoas citadas nas partes e tipos de etapa usados pelos jobs dados (para nomes, externo/interno e marcas).
create function public.trabalho_complementos(p_jobs uuid[]) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'pessoas', coalesce((
      select jsonb_agg(jsonb_build_object('id', pe.id, 'nome', pe.nome, 'tipo', pe.tipo) order by pe.nome, pe.id)
      from public.pessoas pe
      where pe.id in (
        select p.executor_id from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
        where e.job_id = any (p_jobs) and p.executor_id is not null
      )
    ), '[]'::jsonb),
    'tipos_etapa', coalesce((
      select jsonb_agg(jsonb_build_object(
        'codigo', t.codigo, 'nome', t.nome, 'cor', t.cor, 'exige_palavras', t.exige_palavras,
        'preparacao', t.preparacao, 'recebe_palavras', t.recebe_palavras, 'conta_como_tarefa', t.conta_como_tarefa,
        'mostra_imagens', t.mostra_imagens, 'replica_parcial', t.replica_parcial
      ) order by t.ordem_padrao)
      from public.tipos_etapa t
      where t.codigo in (select e.etapa_cod from public.job_etapas e where e.job_id = any (p_jobs))
    ), '[]'::jsonb)
  )
$$;

comment on function public.trabalho_complementos(uuid[]) is
  'T-78 (interna): pessoas (id, nome, tipo) citadas nas partes e tipos de etapa usados pelos jobs dados.';

revoke all on function public.trabalho_complementos(uuid[]) from public, anon, authenticated, service_role;

-- 2. Fila: minhas_tarefas (R13) --------------------------------------------------------------------------------------
-- Jobs ativos (aprovação não desfeita, não cancelado, não liberado) onde a pessoa tem parte aberta em etapa não
-- removida e não desfeita; ordem: prazo do job (vazio por último), depois número.
-- Devolve { pessoa_id, jobs: [job_para_executor...], pessoas, tipos_etapa }.

create function public.minhas_tarefas(p_pessoa_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_eu   uuid := public.pessoa_atual_id();
  v_alvo uuid;
  v_jobs uuid[];
begin
  if v_eu is null or public.perfil_atual() is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_alvo := coalesce(p_pessoa_id, v_eu);
  if v_alvo <> v_eu and not public.eh_coordenacao() then
    raise exception 'Só a coordenação vê o trabalho de outra pessoa.' using errcode = '42501';
  end if;

  select coalesce(array_agg(j.id order by j.prazo nulls last, j.numero, j.id), '{}') into v_jobs
  from public.jobs j
  where j.aprovacao_desfeita_em is null and j.cancelado_em is null and j.liberado_em is null
    and exists (
      select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = j.id and p.executor_id = v_alvo and p.concluida_em is null
        and e.removida_em is null and e.desfeita_em is null
    );

  return jsonb_build_object(
    'pessoa_id', v_alvo,
    'jobs', coalesce((
      select jsonb_agg(public.job_para_executor(x.id) order by x.n) from unnest(v_jobs) with ordinality as x(id, n)
    ), '[]'::jsonb)
  ) || public.trabalho_complementos(v_jobs);
end $$;

comment on function public.minhas_tarefas(uuid) is
  'T-78 R13: a fila da pessoa (ou de outra, só para a coordenação): cada job ativo onde ela tem parte aberta, '
  'inteiro (todas as etapas e partes), sem nenhum valor em dinheiro; mais as pessoas citadas e os tipos de etapa.';

-- 3. Histórico: meu_historico (R14) ----------------------------------------------------------------------------------
-- meses = meses (fuso de São Paulo) em que a pessoa concluiu partes de etapas não removidas, em jobs com a aprovação
-- não desfeita, do mais novo ao mais antigo; mes = p_mes se estiver na lista, senão o mais novo (ou nulo); jobs = os
-- jobs com parte da pessoa concluída naquele mês (liberados e cancelados entram), da conclusão mais recente à mais
-- antiga. Devolve { pessoa_id, meses, mes, jobs, pessoas, tipos_etapa }.

create function public.meu_historico(p_pessoa_id uuid default null, p_mes text default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_eu    uuid := public.pessoa_atual_id();
  v_alvo  uuid;
  v_meses text[];
  v_mes   text;
  v_jobs  uuid[];
begin
  if v_eu is null or public.perfil_atual() is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_alvo := coalesce(p_pessoa_id, v_eu);
  if v_alvo <> v_eu and not public.eh_coordenacao() then
    raise exception 'Só a coordenação vê o trabalho de outra pessoa.' using errcode = '42501';
  end if;
  if p_mes is not null and p_mes !~ '^\d{4}-\d{2}$' then
    raise exception 'Mês inválido.';
  end if;

  select coalesce(array_agg(m.mes order by m.mes desc), '{}') into v_meses
  from (
    select distinct to_char(p.concluida_em at time zone 'America/Sao_Paulo', 'YYYY-MM') as mes
    from public.job_etapa_partes p
    join public.job_etapas e on e.id = p.etapa_id
    join public.jobs j on j.id = e.job_id
    where p.executor_id = v_alvo and p.concluida_em is not null
      and j.aprovacao_desfeita_em is null and e.removida_em is null and e.desfeita_em is null
  ) m;
  v_mes := case when p_mes = any (v_meses) then p_mes else v_meses[1] end;

  select coalesce(array_agg(x.job_id order by x.ultima desc, x.job_id), '{}') into v_jobs
  from (
    select e.job_id, max(p.concluida_em) as ultima
    from public.job_etapa_partes p
    join public.job_etapas e on e.id = p.etapa_id
    join public.jobs j on j.id = e.job_id
    where p.executor_id = v_alvo and p.concluida_em is not null
      and j.aprovacao_desfeita_em is null and e.removida_em is null and e.desfeita_em is null
      and to_char(p.concluida_em at time zone 'America/Sao_Paulo', 'YYYY-MM') = v_mes
    group by e.job_id
  ) x;

  return jsonb_build_object(
    'pessoa_id', v_alvo,
    'meses', to_jsonb(v_meses),
    'mes', v_mes,
    'jobs', coalesce((
      select jsonb_agg(public.job_para_executor(x.id) order by x.n) from unnest(v_jobs) with ordinality as x(id, n)
    ), '[]'::jsonb)
  ) || public.trabalho_complementos(v_jobs);
end $$;

comment on function public.meu_historico(uuid, text) is
  'T-78 R14: os meses (fuso de São Paulo) em que a pessoa concluiu partes e os jobs do mês escolhido (liberados e '
  'cancelados incluídos; aprovação desfeita não), no mesmo formato da fila, sem valores. Outra pessoa: só coordenação.';

-- 4. Permissões (Plano §5) -------------------------------------------------------------------------------------------

revoke all on function public.minhas_tarefas(uuid) from public, anon, authenticated, service_role;
grant execute on function public.minhas_tarefas(uuid) to authenticated;
revoke all on function public.meu_historico(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.meu_historico(uuid, text) to authenticated;
