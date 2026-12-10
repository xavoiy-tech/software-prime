-- T-125 (parte B, ajuste 2) — partes_externas_dos_jobs só devolve parte de etapa VIVA (revisão do PR #164, contrato
-- item 1): o custo ignora por inteiro a etapa removida ou desfeita, então a função nem a entrega. A coluna etapa_removida
-- continua no formato (o domínio a espera) e vem sempre falsa. Mesmo formato de retorno, mesmas permissões e limite;
-- só acrescenta o filtro (create or replace mantém o grant).

create or replace function public.partes_externas_dos_jobs(p_job_ids uuid[])
returns table (
  parte_id                   uuid,
  job_id                     uuid,
  etapa_id                   uuid,
  etapa_cod                  text,
  item_id                    uuid,
  destino_id                 uuid,
  etapa_ordem                smallint,
  etapa_removida             boolean,
  etapa_origem               public.origem_etapa,
  etapa_rodada               smallint,
  numero                     smallint,
  partes_na_etapa            integer,
  partes_no_grupo_da_cotacao integer,
  executor_id                uuid,
  executor_externo           boolean,
  concluida_em               timestamptz,
  prazo                      date,
  palavras                   integer,
  palavras_contadas          integer,
  parcial_id                 uuid,
  arquivo_ids                uuid[]
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if public.pessoa_atual_id() is null or not public.tem_perfil('{coordenacao,financeiro}') then
    raise exception 'Só a coordenação e o financeiro leem as partes dos fornecedores externos.' using errcode = '42501';
  end if;

  if coalesce(cardinality(p_job_ids), 0) > 200 then
    raise exception 'Informe no máximo 200 jobs por vez (vieram %).', cardinality(p_job_ids);
  end if;

  return query
  select
    p.id,
    e.job_id,
    e.id,
    e.etapa_cod,
    e.item_id,
    e.destino_id,
    e.ordem,
    (e.removida_em is not null or e.desfeita_em is not null),
    e.origem,
    e.rodada,
    p.numero,
    (select count(*)::integer from public.job_etapa_partes q where q.etapa_id = e.id),
    (select count(*)::integer
       from public.job_etapas g
       join public.job_etapa_partes gp on gp.etapa_id = g.id
      where g.job_id = e.job_id and g.etapa_cod = e.etapa_cod
        and g.item_id is not distinct from e.item_id and g.destino_id is not distinct from e.destino_id
        and g.removida_em is null and g.desfeita_em is null and g.origem <> 'correcao' and g.rodada <= 1),
    case when x.tipo = 'EXT' then p.executor_id else pago.fornecedor_id end,
    coalesce(x.tipo = 'EXT', false),
    p.concluida_em,
    p.prazo,
    p.palavras,
    p.palavras_contadas,
    p.parcial_id,
    coalesce((
      select array_agg(pa.arquivo_id order by ia.ordem, pa.arquivo_id)
      from public.parte_arquivos pa
      left join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id
      where pa.parte_id = p.id and pa.arquivo_id is not null
    ), '{}'::uuid[])
  from public.jobs j
  join public.job_etapas e on e.job_id = j.id
  join public.job_etapa_partes p on p.etapa_id = e.id
  left join public.pessoas x on x.id = p.executor_id
  -- A parte já paga (pagamento em vigor): continua com o valor pago mesmo que o executor tenha mudado.
  left join lateral (
    select c.fornecedor_id
    from public.custos c
    join public.pagamentos_fornecedores pg on pg.id = c.pagamento_id and pg.estornado_em is null
    where c.parte_id = p.id
    limit 1
  ) pago on true
  where j.id = any (coalesce(p_job_ids, '{}'::uuid[]))
    and j.aprovacao_desfeita_em is null
    and e.removida_em is null and e.desfeita_em is null
    and (x.tipo = 'EXT' or pago.fornecedor_id is not null)
  order by e.job_id, e.ordem, p.numero;
end $$;

comment on function public.partes_externas_dos_jobs(uuid[]) is
  'T-125 B (leitura; só coordenação e financeiro): as partes de etapa cujo executor é fornecedor externo (pessoa EXT) e '
  'as já pagas (pagamento em vigor) cujo executor mudou, dos jobs informados (até 200; job com a aprovação desfeita não '
  'entra), só com o que o custo usa: etapa viva (removida ou desfeita não vem), serviço, ordem, origem e rodada, número e total de partes da '
  'etapa, total do conjunto da cotação, fornecedor, se é externo, conclusão, prazo, palavras, parcial e arquivos. Na '
  'parte paga cujo executor não é mais externo, executor_id é o fornecedor pago e executor_externo é falso. Não devolve '
  'parte de executor interno sem pagamento, início, hora do prazo, pausa, prioridade, quem concluiu, eventos, versões, '
  'correções, "com erros" nem palavras por arquivo.';
