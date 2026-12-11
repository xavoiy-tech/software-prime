-- T-124 (parte B) — O executor vê só a parte dele: leitura do job CORTADO (aditiva).
-- Regras: AGENTS.md (regras 5 e 6), docs/14 §3.3, gestao/tarefas/T-124.md (R1 a R8, D1 a D6; revisão do PR 165:
-- item_origem_de_id, nome_chave, arquivos herdados contam como dele).
--
-- Aditiva: nada existente muda. minhas_tarefas, meu_historico, job_para_executor(uuid) e trabalho_complementos(uuid[])
-- continuam iguais até a tela passar a chamar as funções novas; o corte das antigas é outra etapa, depois da produção.
-- Nenhuma tabela, coluna, política nem grant de tabela novos.
--
-- O formato é o mesmo de minhas_tarefas ({ pessoa_id, jobs, pessoas, tipos_etapa }), com o job cortado para a pessoa:
--   * cabeçalho sem prazo_cliente e sem pedido_compra (D6);
--   * partes da pessoa como hoje; partes de OUTRAS pessoas (e sem executor) só com id, etapa_id, numero, parcial_id,
--     executor_id = apelido 'outro-N' (nulo sem executor) e as marcas iniciada, pausada, concluida (D1, D2);
--   * arquivos "dela" (D4 + herança): com tudo; os outros só id, ordem e nome_chave (o resto nulo);
--   * serviço em que ela não tem parte: esqueleto (id, ordem, marcas de herança, destinos e arquivos só com id/ordem;
--     o resto nulo; D5), salvo os arquivos dela herdados por outro serviço;
--   * parte_arquivo_palavras só das partes dela e dos arquivos dela; parciais com páginas só nas das partes dela;
--   * pessoas: só a pessoa-alvo (D8).
-- Montado coluna a coluna (nunca to_jsonb(linha)); NENHUM valor em dinheiro nem moeda sai daqui.
--
-- Quem: qualquer login com perfil lê o próprio (só jobs em que tem parte); outra pessoa só a coordenação, que vê
-- exatamente o mesmo recorte (D3). job_do_executor: quem não é coordenação só lê job em que tem parte viva. Sem
-- pessoa ou perfil: 42501, antes de qualquer leitura.

-- 1. De onde vêm os arquivos de cada serviço (interna) -------------------------------------------------------------
-- A mesma regra de itemDeOndeVemOsArquivos (src/domain/job/minhasTarefas.ts), sobre os serviços citados pelas etapas
-- do job, em ordem (ordem, id): serviço com arquivos próprios (ou o primeiro) usa os seus; o que herda
-- ("mesmo arquivo do bloco anterior", etapa 2 da versão dupla, "+ idioma" de origem) usa os do bloco de onde vem
-- (etapa 1 do mesmo grupo; o serviço de origem; senão o anterior), seguindo a cadeia; o que não herda, os seus.

create function public.fonte_dos_arquivos_do_job(p_job_id uuid)
returns table (item_id uuid, fonte_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  with recursive it as (
    select i.id, row_number() over (order by i.ordem, i.id) as rn,
           exists (select 1 from public.orcamento_item_arquivos a where a.item_id = i.id) as tem_arquivos,
           i.mesmo_arquivo_anterior, i.dupla_grupo, i.dupla_etapa, i.item_origem_de_id
    from public.orcamento_itens i
    where i.id in (select e.item_id from public.job_etapas e where e.job_id = p_job_id)
  ),
  passo as (
    select it.id as inicio, it.id as atual, 0 as n from it
    union all
    select p.inicio, prox.id, p.n + 1
    from passo p
    join it c on c.id = p.atual
    cross join lateral (
      select coalesce(
        case
          when c.dupla_etapa = 2 and c.dupla_grupo is not null then
            (select x.id from it x where x.rn < c.rn and x.dupla_grupo = c.dupla_grupo and x.dupla_etapa = 1
             order by x.rn limit 1)
          when c.item_origem_de_id is not null then
            (select x.id from it x where x.rn < c.rn and x.id = c.item_origem_de_id)
        end,
        (select x.id from it x where x.rn = c.rn - 1)
      ) as id
    ) prox
    where not c.tem_arquivos and c.rn > 1
      and (c.mesmo_arquivo_anterior or c.dupla_etapa = 2 or c.item_origem_de_id is not null)
      and p.n < (select count(*) from it)
  )
  select distinct on (p.inicio) p.inicio, p.atual from passo p order by p.inicio, p.n desc
$$;

comment on function public.fonte_dos_arquivos_do_job(uuid) is
  'T-124 (interna): para cada serviço citado pelas etapas do job, o serviço de onde vêm os arquivos (o próprio, ou o '
  'bloco de onde herda: mesmo arquivo do anterior, etapa 2 da versão dupla, + idioma de origem).';

revoke all on function public.fonte_dos_arquivos_do_job(uuid) from public, anon, authenticated, service_role;

-- 2. O job cortado para a pessoa (interna) --------------------------------------------------------------------------

create function public.job_cortado_para_executor(p_job_id uuid, p_pessoa_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with
  fonte as (select f.item_id, f.fonte_id from public.fonte_dos_arquivos_do_job(p_job_id) f),
  -- Partes da pessoa em etapa viva (não removida nem desfeita), com o serviço da etapa (D4).
  parte_viva as (
    select p.id, p.parcial_id, e.item_id
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = p_job_id and p.executor_id = p_pessoa_id and e.removida_em is null and e.desfeita_em is null
  ),
  -- Serviços em que ela tem parte; "todos" = alguma parte sem arquivos nem parcial (etapa sem divisão).
  item_dela as (
    select pv.item_id,
           bool_or(pv.parcial_id is null and not exists (
             select 1 from public.parte_arquivos pa where pa.parte_id = pv.id and pa.arquivo_id is not null
           )) as todos
    from parte_viva pv where pv.item_id is not null
    group by pv.item_id
  ),
  -- Arquivos dela: os do bloco de onde o serviço tira os arquivos; todos, ou só os das partes e parciais dela.
  arquivo_dela as (
    select distinct a.id
    from item_dela d
    join fonte f on f.item_id = d.item_id
    join public.orcamento_item_arquivos a on a.item_id = f.fonte_id
    where d.todos
       or a.id in (
         select pa.arquivo_id from parte_viva pv join public.parte_arquivos pa on pa.parte_id = pv.id
         where pv.item_id = d.item_id
         union
         select pc.arquivo_id from parte_viva pv join public.job_parciais pc on pc.id = pv.parcial_id
         where pv.item_id = d.item_id
       )
  ),
  -- Todas as partes dela no job (também em etapa removida): saem inteiras, como hoje.
  parte_dela as (
    select p.id, p.parcial_id
    from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = p_job_id and p.executor_id = p_pessoa_id
  ),
  -- Apelido de quem não é a pessoa (D2): 'outro-N' por job, na ordem do uuid (que não diz nada).
  apelido as (
    select x.executor_id, 'outro-' || dense_rank() over (order by x.executor_id) as nome
    from (
      select distinct p.executor_id
      from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
      where e.job_id = p_job_id and p.executor_id is not null and p.executor_id <> p_pessoa_id
    ) x
  ),
  -- Chave opaca do nome do arquivo (revisão do PR 165): número igual para nomes iguais no job, na ordem da primeira
  -- aparição (serviço, arquivo); nula sem nome. Só serve para numerar os arquivos ORG.
  arquivo_do_job as (
    select a.id, a.nome, row_number() over (order by i.ordem, i.id, a.ordem, a.id) as pos
    from public.orcamento_item_arquivos a join public.orcamento_itens i on i.id = a.item_id
    where i.id in (select e.item_id from public.job_etapas e where e.job_id = p_job_id)
  ),
  chave_do_nome as (
    select n.nome, row_number() over (order by n.primeira) as chave
    from (select x.nome, min(x.pos) as primeira from arquivo_do_job x where x.nome is not null group by x.nome) n
  )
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
      select jsonb_agg(
        case when d.item_id is not null then jsonb_build_object(
          'id', i.id,
          'ordem', i.ordem,
          'servico', i.servico,
          'idioma_origem', i.idioma_origem,
          'destinos', coalesce((
            select jsonb_agg(jsonb_build_object('id', de.id, 'ordem', de.ordem, 'idioma_destino', de.idioma_destino)
                             order by de.ordem, de.id)
            from public.orcamento_item_destinos de where de.item_id = i.id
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
          'item_origem_de_id', i.item_origem_de_id,
          'arquivos', arq.lista
        ) else jsonb_build_object(
          'id', i.id,
          'ordem', i.ordem,
          'servico', null,
          'idioma_origem', null,
          'destinos', coalesce((
            select jsonb_agg(jsonb_build_object('id', de.id, 'ordem', de.ordem, 'idioma_destino', null)
                             order by de.ordem, de.id)
            from public.orcamento_item_destinos de where de.item_id = i.id
          ), '[]'::jsonb),
          'palavras', null,
          'formatacao', null,
          'imagens', null,
          'paginas', null,
          'entrega', null,
          'legenda', null,
          'legendagem', null,
          'legenda_antes', i.legenda_antes,
          'mesmo_arquivo_anterior', i.mesmo_arquivo_anterior,
          'dupla_grupo', i.dupla_grupo,
          'dupla_etapa', i.dupla_etapa,
          'item_origem_de_id', i.item_origem_de_id,
          'arquivos', arq.lista
        ) end
        order by i.ordem, i.id)
      from public.orcamento_itens i
      left join item_dela d on d.item_id = i.id
      cross join lateral (
        select coalesce(jsonb_agg(
          case when a.id in (select ad.id from arquivo_dela ad) then jsonb_build_object(
            'id', a.id, 'ordem', a.ordem, 'nome', a.nome, 'nome_chave', k.chave, 'paginas', a.paginas,
            'imagens', a.imagens, 'palavras', a.palavras, 'palavras_word', a.palavras_word,
            'duracao_seg', a.duracao_seg, 'selecao_paginas', a.selecao_paginas
          ) else jsonb_build_object(
            'id', a.id, 'ordem', a.ordem, 'nome', null, 'nome_chave', k.chave, 'paginas', null, 'imagens', null,
            'palavras', null, 'palavras_word', null, 'duracao_seg', null, 'selecao_paginas', null
          ) end
          order by a.ordem, a.id), '[]'::jsonb) as lista
        from public.orcamento_item_arquivos a
        left join chave_do_nome k on k.nome = a.nome
        where a.item_id = i.id
      ) arq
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
      select jsonb_agg(
        case when p.executor_id = p_pessoa_id then jsonb_build_object(
          'id', p.id, 'etapa_id', p.etapa_id, 'numero', p.numero, 'parcial_id', p.parcial_id,
          'executor_id', p.executor_id, 'prazo', p.prazo, 'prazo_hora', p.prazo_hora, 'palavras', p.palavras,
          'palavras_contadas', p.palavras_contadas, 'documentos', p.documentos, 'priorizada_em', p.priorizada_em,
          'iniciada_em', p.iniciada_em, 'pausada', p.pausada, 'concluida_em', p.concluida_em,
          'concluida_por', p.concluida_por, 'atualizado_em', p.atualizado_em
        ) else jsonb_build_object(
          'id', p.id, 'etapa_id', p.etapa_id, 'numero', p.numero, 'parcial_id', p.parcial_id,
          'executor_id', ap.nome, 'iniciada', p.iniciada_em is not null, 'pausada', p.pausada,
          'concluida', p.concluida_em is not null
        ) end
        order by e.ordem, p.numero, p.id)
      from public.job_etapa_partes p
      join public.job_etapas e on e.id = p.etapa_id
      left join apelido ap on ap.executor_id = p.executor_id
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
      where pw.parte_id in (select pd.id from parte_dela pd)
        and (pw.arquivo_id is null or pw.arquivo_id in (select ad.id from arquivo_dela ad))
    ), '[]'::jsonb),
    'parciais', coalesce((
      select jsonb_agg(
        case when pc.id in (select pd.parcial_id from parte_dela pd where pd.parcial_id is not null)
          then jsonb_build_object(
            'id', pc.id, 'job_id', pc.job_id, 'item_id', pc.item_id, 'arquivo_id', pc.arquivo_id, 'numero', pc.numero,
            'pagina_de', pc.pagina_de, 'pagina_ate', pc.pagina_ate)
          else jsonb_build_object(
            'id', pc.id, 'job_id', pc.job_id, 'item_id', pc.item_id, 'arquivo_id', pc.arquivo_id, 'numero', pc.numero)
        end
        order by pc.numero, pc.id)
      from public.job_parciais pc where pc.job_id = j.id
    ), '[]'::jsonb)
  )
  from public.jobs j
  join public.orcamentos o on o.id = j.orcamento_id
  join public.clientes c on c.id = o.cliente_id
  where j.id = p_job_id
$$;

comment on function public.job_cortado_para_executor(uuid, uuid) is
  'T-124 (interna): o job recortado para a pessoa: sem prazo ao cliente nem pedido de compra; partes dos outros só '
  'com apelido outro-N e marcas; arquivos e serviços que não são dela sem nome, páginas e palavras; sem valores.';

revoke all on function public.job_cortado_para_executor(uuid, uuid) from public, anon, authenticated, service_role;

-- Só a pessoa-alvo (D8) e os tipos de etapa usados pelos jobs dados.
create function public.complementos_do_executor(p_jobs uuid[], p_pessoa_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'pessoas', coalesce((
      select jsonb_agg(jsonb_build_object('id', pe.id, 'nome', pe.nome, 'tipo', pe.tipo))
      from public.pessoas pe
      where pe.id = p_pessoa_id and exists (
        select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
        where e.job_id = any (p_jobs) and p.executor_id = p_pessoa_id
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

comment on function public.complementos_do_executor(uuid[], uuid) is
  'T-124 (interna): só a própria pessoa (id, nome, tipo) e os tipos de etapa usados pelos jobs dados.';

revoke all on function public.complementos_do_executor(uuid[], uuid) from public, anon, authenticated, service_role;

-- 3. Fila: fila_do_executor (mesmos jobs de minhas_tarefas, cortados) ----------------------------------------------

create function public.fila_do_executor(p_pessoa_id uuid default null) returns jsonb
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
      select jsonb_agg(public.job_cortado_para_executor(x.id, v_alvo) order by x.n)
      from unnest(v_jobs) with ordinality as x(id, n)
    ), '[]'::jsonb)
  ) || public.complementos_do_executor(v_jobs, v_alvo);
end $$;

comment on function public.fila_do_executor(uuid) is
  'T-124: a fila da pessoa (ou de outra, só para a coordenação, que vê o mesmo recorte): os jobs de minhas_tarefas, '
  'cortados para ela (sem prazo ao cliente, pedido de compra, nomes nem dados das partes e arquivos dos outros).';

-- 4. Histórico: historico_do_executor (mesmos meses e jobs de meu_historico, cortados) -----------------------------

create function public.historico_do_executor(p_pessoa_id uuid default null, p_mes text default null) returns jsonb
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
      select jsonb_agg(public.job_cortado_para_executor(x.id, v_alvo) order by x.n)
      from unnest(v_jobs) with ordinality as x(id, n)
    ), '[]'::jsonb)
  ) || public.complementos_do_executor(v_jobs, v_alvo);
end $$;

comment on function public.historico_do_executor(uuid, text) is
  'T-124: os meses e os jobs do mês de meu_historico, no formato cortado de fila_do_executor. Outra pessoa: só '
  'coordenação.';

-- 5. Um job: job_do_executor (o aviso "disponível para você" e o resumo do job aberto pelo executor) ---------------
-- Quem não é coordenação só lê job em que a pessoa tem parte (aberta ou concluída) em etapa viva; senão 42501, sem
-- dizer se o job existe. A coordenação lê qualquer job no recorte de qualquer pessoa; job inexistente: erro.
-- Devolve { pessoa_id, jobs: [job], pessoas, tipos_etapa }, o mesmo formato da fila.

create function public.job_do_executor(p_job_id uuid, p_pessoa_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_eu   uuid := public.pessoa_atual_id();
  v_alvo uuid;
  v_job  jsonb;
begin
  if v_eu is null or public.perfil_atual() is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_alvo := coalesce(p_pessoa_id, v_eu);
  if v_alvo <> v_eu and not public.eh_coordenacao() then
    raise exception 'Só a coordenação vê o trabalho de outra pessoa.' using errcode = '42501';
  end if;
  if not public.eh_coordenacao() and not exists (
    select 1 from public.job_etapa_partes p join public.job_etapas e on e.id = p.etapa_id
    where e.job_id = p_job_id and p.executor_id = v_alvo and e.removida_em is null and e.desfeita_em is null
  ) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;

  v_job := public.job_cortado_para_executor(p_job_id, v_alvo);
  if v_job is null then
    raise exception 'Job não encontrado.';
  end if;

  return jsonb_build_object('pessoa_id', v_alvo, 'jobs', jsonb_build_array(v_job))
    || public.complementos_do_executor(array[p_job_id], v_alvo);
end $$;

comment on function public.job_do_executor(uuid, uuid) is
  'T-124: um job no recorte da pessoa (formato de fila_do_executor). Só quem tem parte viva no job, ou a coordenação.';

-- 6. Permissões ----------------------------------------------------------------------------------------------------

revoke all on function public.fila_do_executor(uuid) from public, anon, authenticated, service_role;
grant execute on function public.fila_do_executor(uuid) to authenticated;
revoke all on function public.historico_do_executor(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.historico_do_executor(uuid, text) to authenticated;
revoke all on function public.job_do_executor(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.job_do_executor(uuid, uuid) to authenticated;
