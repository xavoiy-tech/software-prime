-- T-125 (parte B) — Leitura das partes de fornecedores externos para o custo: a função que a coordenação e o financeiro
-- usam para montar Contas a pagar e a janela "Financeiro do job" sem precisar ler as etapas e os executores direto das
-- tabelas (gestao/tarefas/T-125.md, regras R4 e R7 e o plano da parte B). Regras: AGENTS.md (regra 5), docs/03 (linhas 8,
-- 9 e 26), docs/14 §3.1.
--
-- Só ACRESCENTA: uma função de leitura. Nenhuma tabela, política, grant de tabela ou gatilho muda, e ninguém perde
-- leitura nenhuma (o corte das políticas é a parte D, só depois de a tela nova estar publicada em produção).
--
-- partes_externas_dos_jobs(p_job_ids uuid[])
--   Quem chama: coordenação e financeiro (os demais perfis, o login desativado e o visitante: 42501, antes de qualquer
--   leitura). Aceita até 200 ids por vez; job com a aprovação desfeita não devolve nada.
--   O que devolve: uma linha por PARTE cujo executor é pessoa do tipo EXT (fornecedor externo). Nunca devolve parte de
--   executor interno nem parte sem executor. As colunas são só as que o custo usa (o inventário do domínio fecha a lista):
--   a parte, a etapa e o serviço a que pertence, a ordem, se a etapa foi removida/desfeita, o número da parte e quantas
--   partes a etapa tem (conta todas, para dividir a cotação), o fornecedor, conclusão, prazo, palavras previstas e
--   contadas, a entrega parcial e os arquivos (com as palavras de cada um).
--   NÃO devolve: início, pausa, prioridade, quem concluiu, eventos de trabalho, versões (atualizado_em), correções,
--   "com erros" nem nada de parte de executor interno.
--   Ordem fixa: ordem da etapa, número da parte.

create function public.partes_externas_dos_jobs(p_job_ids uuid[])
returns table (
  parte_id           uuid,
  job_id             uuid,
  etapa_id           uuid,
  etapa_cod          text,
  item_id            uuid,
  destino_id         uuid,
  etapa_ordem        smallint,
  etapa_removida     boolean,
  numero             smallint,
  partes_na_etapa    integer,
  executor_id        uuid,
  concluida_em       timestamptz,
  prazo              date,
  prazo_hora         time,
  palavras           integer,
  palavras_contadas  integer,
  parcial_id         uuid,
  arquivo_ids        uuid[],
  palavras_por_arquivo jsonb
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
    p.numero,
    (select count(*)::integer from public.job_etapa_partes q where q.etapa_id = e.id),
    p.executor_id,
    p.concluida_em,
    p.prazo,
    p.prazo_hora,
    p.palavras,
    p.palavras_contadas,
    p.parcial_id,
    coalesce((
      select array_agg(pa.arquivo_id order by ia.ordem, pa.arquivo_id)
      from public.parte_arquivos pa
      left join public.orcamento_item_arquivos ia on ia.id = pa.arquivo_id
      where pa.parte_id = p.id and pa.arquivo_id is not null
    ), '{}'::uuid[]),
    coalesce((
      select jsonb_agg(jsonb_build_object('arquivo_id', pw.arquivo_id, 'palavras', pw.palavras)
                       order by ia.ordem, pw.arquivo_id)
      from public.parte_arquivo_palavras pw
      left join public.orcamento_item_arquivos ia on ia.id = pw.arquivo_id
      where pw.parte_id = p.id and pw.arquivo_id is not null
    ), '[]'::jsonb)
  from public.jobs j
  join public.job_etapas e on e.job_id = j.id
  join public.job_etapa_partes p on p.etapa_id = e.id
  join public.pessoas x on x.id = p.executor_id and x.tipo = 'EXT'
  where j.id = any (coalesce(p_job_ids, '{}'::uuid[]))
    and j.aprovacao_desfeita_em is null
  order by e.job_id, e.ordem, p.numero;
end $$;

comment on function public.partes_externas_dos_jobs(uuid[]) is
  'T-125 B (leitura; só coordenação e financeiro): as partes de etapa cujo executor é fornecedor externo (pessoa EXT), '
  'dos jobs informados (até 200; job com a aprovação desfeita não entra), só com o que o custo usa: etapa, serviço, '
  'ordem, removida, número e total de partes da etapa, fornecedor, conclusão, prazo, palavras, parcial e arquivos com '
  'as palavras de cada um. Não devolve parte de executor interno nem sem executor, início, pausa, prioridade, quem '
  'concluiu, eventos, versões, correções nem "com erros".';

revoke all on function public.partes_externas_dos_jobs(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.partes_externas_dos_jobs(uuid[]) to authenticated;
