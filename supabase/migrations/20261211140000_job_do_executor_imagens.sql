-- T-153 (continuação da T-124, revisão do PR 177) — O executor volta a ver a quantidade de imagens a formatar do serviço.
-- Regras: AGENTS.md (regras 5 e 6), docs/14 §3.3, gestao/tarefas/T-153.md e T-124.md ("Revisão do PR #177", item 1).
--
-- A 20261211130000 mandava `imagens` nulo no serviço em que a pessoa tem só ALGUNS dos arquivos (etapa dividida por
-- arquivo ou parcial); a fila e o resumo usam só o total do serviço e a quantidade de imagens da diagramação, da
-- preparação e da editoração sumia (a tela soma palavras e páginas pelos arquivos dela, mas não as imagens).
-- `orcamento_itens.imagens` é um número DIGITADO no serviço (docs/14 §7), não a soma de `orcamento_item_arquivos.imagens`
-- (essa é a contagem lida de cada arquivo): subtraindo os arquivos dela do total ela não descobre o tamanho dos
-- arquivos dos colegas, e a quantidade é o trabalho a formatar do próprio serviço dela. Por isso `imagens` volta a sair
-- em todo serviço em que ela tem parte; `palavras` e `paginas` continuam nulos quando ela tem só parte dos arquivos
-- (esses, sim, seriam a soma dos arquivos). Serviço em que ela não tem parte segue esqueleto, com `imagens` nulo.
-- Só recria a interna job_cortado_para_executor (mesma assinatura, mesmas permissões); nada mais muda.

create or replace function public.job_cortado_para_executor(p_job_id uuid, p_pessoa_id uuid) returns jsonb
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
  -- Serviços dela em que TODOS os arquivos do bloco de onde vêm são dela (ou o bloco não tem arquivo): só nesses os
  -- totais do serviço (palavras, páginas) saem; nos outros, o total menos os arquivos dela diria o tamanho
  -- dos arquivos dos colegas (revisão do PR 173).
  item_completo as (
    select d.item_id
    from item_dela d join fonte f on f.item_id = d.item_id
    where not exists (
      select 1 from public.orcamento_item_arquivos a
      where a.item_id = f.fonte_id and a.id not in (select ad.id from arquivo_dela ad)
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
          'palavras', case when ic.item_id is not null then i.palavras end,
          'formatacao', i.formatacao,
          'imagens', i.imagens,
          'paginas', case when ic.item_id is not null then i.paginas end,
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
      left join item_completo ic on ic.item_id = i.id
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
  'com apelido outro-N e marcas; arquivos e serviços que não são dela sem nome, páginas e palavras; totais do serviço (palavras, páginas) só quando todos os arquivos dele são dela; imagens do serviço sempre; sem valores.';

revoke all on function public.job_cortado_para_executor(uuid, uuid) from public, anon, authenticated, service_role;
