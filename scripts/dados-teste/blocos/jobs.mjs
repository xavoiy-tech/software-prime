// Bloco "jobs" (T-60, Plano §10; stand by da T-73; TJ da T-75): os jobs de exemplo de fixtures/jobs.mjs, sobre os orçamentos de teste
// ORCAMENTOS_DE_JOBS (bloco orcamentos). Marcador: jobs.id_legado = 'teste:<chave>'; filhos com id fixo
// uuidV5('<tabela>:<job>:...').
//
// Por que SQL pela CLI e não ctx.admin: o banco exige, no fim da transação, que toda etapa tenha ao menos uma parte
// (D9, gatilho adiado) e o job com aprovação desfeita precisa ser gravado ativo e desfeito na mesma transação. Pela
// API cada chamada é uma transação, então a etapa sozinha seria recusada. Até a N-31 trazer a função oficial de
// aprovação, o bloco monta um script SQL e o roda numa transação só no BANCO DESCARTÁVEL do CI (o banco local do
// `supabase start`; T-187), com o `psql` (scripts/testes-banco/banco-local.mjs).
//
// Idempotente: insere o que falta e atualiza só o que mudou (`on conflict ... where ... is distinct from`); colunas
// que o banco protege (número, aprovação, aprovação desfeita, origem, ligações) nunca são reescritas. O job com a
// aprovação desfeita, se já existe, fica como está (não se insere etapa em job desfeito). Eventos e linhas do
// registro de prazo nunca mudam (só o pedido que ficou pendente no job de prazos é encerrado, T-74). Semear de novo reabre o stand by de teste; um período aberto por quem testou é
// encerrado antes (nada se apaga). O mesmo vale para o TJ de teste: o número digitado por quem testou no
// mesmo arquivo é retirado (exclusão lógica) antes de o de teste voltar.
// Limpar = cancelar (cancelado_em, motivo "[TESTE] limpeza") os jobs de teste ativos; nada se apaga. Semear de novo
// volta aos valores da fixture.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { comandoPsql, linhasDaSaida, primeiroErro } from '../../testes-banco/banco-local.mjs'
import { JOBS } from '../fixtures/jobs.mjs'
import { ORCAMENTOS_DE_JOBS } from '../fixtures/orcamentos.mjs'
import { idsDasPessoas, marcador, PREFIXO_MARCADOR } from '../pessoas.mjs'
import { lancar } from '../sincronia.mjs'
import { URL_DESCARTAVEL } from '../trava.mjs'
import { uuidV5 } from '../uuid.mjs'

export const MOTIVO_LIMPEZA = '[TESTE] limpeza'

// ---------------------------------------------------------------------------
// Referências → ids

/** Chaves das pessoas citadas nos jobs ('pessoa:<chave>'). */
export function pessoasDosJobs(fixtures = JOBS) {
  const chaves = new Set()
  for (const m of JSON.stringify(fixtures).matchAll(/"pessoa:([\w-]+)"/g)) chaves.add(m[1])
  return [...chaves]
}

/** Id fixo de um filho do orçamento (o mesmo que o bloco orcamentos grava). */
export const idDoOrcamento = (orcamento, local) => uuidV5(`orcamento:${orcamento}:${local}`)

export const idJob = (chave) => uuidV5(`jobs:${chave}`)
const idEtapa = (job, e) => uuidV5(`job_etapas:${job}:${e}`)
const idParcial = (job, pc) => uuidV5(`job_parciais:${job}:${pc}`)
export const idParte = (job, e, n) => uuidV5(`job_etapa_partes:${job}:${e}:${n}`)
const idStandBy = (job, s) => uuidV5(`standby_periodos:${job}:${s}`)

/**
 * Linhas das 13 tabelas de um job. `ids`: { pessoas: Map chave -> id, orcamentos: Map chave -> id }.
 * Devolve { job, parciais, etapas, partes, parteArquivos, palavras, eventos, standby, historico, tjs, mudancas,
 * retiradas, valoresPendentes, desfazer }.
 */
export function linhasDoJob(f, ids) {
  const pessoa = (ref) => {
    if (ref === null || ref === undefined) return null
    const id = ids.pessoas.get(ref.slice('pessoa:'.length))
    if (!id) throw new Error(`${f.chave}: falta a pessoa de teste ${ref} (semeie "equipe" e "externos" antes)`)
    return id
  }
  const orcamentoId = ids.orcamentos.get(f.orcamento)
  if (!orcamentoId) throw new Error(`${f.chave}: falta o orçamento de teste ${f.orcamento} (semeie "orcamentos" antes)`)
  const local = (x) => (x === null || x === undefined ? null : idDoOrcamento(f.orcamento, x))
  const jobId = idJob(f.chave)

  const job = {
    id: jobId,
    orcamento_id: orcamentoId,
    opcao_id: local(f.opcao),
    numero: f.numero,
    aprovado_em: f.aprovado_em,
    aprovado_por: pessoa(f.aprovado_por),
    id_legado: marcador(f.chave),
    prazo_tipo: f.prazo_tipo,
    prazo: f.prazo,
    prazo_hora: f.prazo_hora,
    prazo_cliente: f.prazo_cliente,
    arquivos_renomeados: f.arquivos_renomeados,
    pasta_transferida: f.pasta_transferida,
    pronto_em: f.pronto_em,
    pronto_por: pessoa(f.pronto_por),
    liberado_em: f.liberado_em,
    liberado_por: pessoa(f.liberado_por),
    cancelado_em: f.cancelado_em,
    motivo_cancelamento: f.motivo_cancelamento,
  }
  const parciais = f.parciais.map((pc) => ({
    id: idParcial(f.chave, pc.chave),
    job_id: jobId,
    item_id: local(pc.item),
    arquivo_id: local(pc.arquivo),
    numero: pc.numero,
    pagina_de: pc.pagina_de,
    pagina_ate: pc.pagina_ate,
  }))
  const etapas = []
  const partes = []
  const parteArquivos = []
  const palavras = []
  const eventos = []
  for (const e of f.etapas) {
    const etapaId = idEtapa(f.chave, e.chave)
    etapas.push({
      id: etapaId,
      job_id: jobId,
      item_id: local(e.item),
      destino_id: local(e.destino),
      cadeia: e.cadeia,
      ordem: e.ordem,
      etapa_cod: e.etapa_cod,
      revisao_paralela: e.revisao_paralela,
      revisor_finaliza: e.revisor_finaliza,
      com_erros: e.com_erros,
      rodada: e.rodada,
      origem: e.origem,
      correcao_de_id: e.correcao_de ? idEtapa(f.chave, e.correcao_de) : null,
      removida_em: e.removida_em,
    })
    for (const p of e.partes) {
      const parteId = idParte(f.chave, e.chave, p.numero)
      const executor = pessoa(p.executor)
      partes.push({
        id: parteId,
        etapa_id: etapaId,
        numero: p.numero,
        parcial_id: p.parcial ? idParcial(f.chave, p.parcial) : null,
        executor_id: executor,
        prazo: p.prazo,
        prazo_hora: p.prazo_hora,
        palavras: p.palavras,
        palavras_contadas: p.palavras_contadas,
        documentos: p.documentos,
        priorizada_em: p.priorizada_em,
        iniciada_em: p.iniciada_em,
        pausada: p.pausada,
        concluida_em: p.concluida_em,
        concluida_por: pessoa(p.concluida_por),
      })
      const sufixo = `${f.chave}:${e.chave}:${p.numero}`
      for (const a of p.arquivos)
        parteArquivos.push({ id: uuidV5(`parte_arquivos:${sufixo}:${a}`), parte_id: parteId, arquivo_id: local(a) })
      for (const [a, n] of Object.entries(p.palavrasPorArquivo))
        palavras.push({
          id: uuidV5(`parte_arquivo_palavras:${sufixo}:${a}`),
          parte_id: parteId,
          arquivo_id: local(a),
          palavras: n,
        })
      p.eventos.forEach((ev, i) => {
        eventos.push({
          id: uuidV5(`trabalho_eventos:${sufixo}:${i}`),
          parte_id: parteId,
          tipo: ev.tipo,
          em: ev.em,
          por: ev.por ? pessoa(ev.por) : executor,
        })
      })
    }
  }
  const standby = f.standby.map(({ chave, iniciado_por, encerrado_por, ...s }) => ({
    id: idStandBy(f.chave, chave),
    job_id: jobId,
    ...s,
    iniciado_por: pessoa(iniciado_por),
    encerrado_por: pessoa(encerrado_por),
  }))
  const historico = f.prazoHistorico.map(({ chave, standby: periodo, solicitado_por, ...h }) => ({
    id: uuidV5(`prazo_historico:${f.chave}:${chave}`),
    job_id: jobId,
    ...h,
    origem: 'standby',
    situacao: 'aplicado',
    standby_id: idStandBy(f.chave, periodo),
    solicitado_por: pessoa(solicitado_por),
  }))
  const tjs = f.tjs.map(({ item, destino, juramentado, ...t }) => ({
    id: uuidV5(`tjs:${f.chave}:${item}:${destino}:${t.ordem}`),
    orcamento_id: orcamentoId,
    item_id: local(item),
    destino_id: local(destino),
    ...t,
    juramentado_id: pessoa(juramentado),
    removido_em: null,
    removido_por: null,
  }))
  const mudancas = []
  const retiradas = []
  const valoresPendentes = []
  for (const {
    chave,
    retiradas: saidas,
    valoresPendentes: valores = [],
    criada_por,
    descartada_por,
    ...m
  } of f.mudancas) {
    const mudancaId = uuidV5(`job_mudancas:${f.chave}:${chave}`)
    mudancas.push({
      id: mudancaId,
      job_id: jobId,
      situacao: 'descartada',
      ...m,
      criada_por: pessoa(criada_por),
      descartada_por: pessoa(descartada_por),
    })
    for (const { chave: r, feita_por, ...x } of saidas) {
      retiradas.push({
        id: uuidV5(`job_retiradas:${f.chave}:${chave}:${r}`),
        job_id: jobId,
        mudanca_id: mudancaId,
        // A linha do pedido que saiu já não existe: um id fixo inventado, sem ligação com o orçamento de teste.
        alvo_id: uuidV5(`retirado:${f.chave}:${chave}:${r}`),
        ...x,
        feita_por: pessoa(feita_por),
      })
    }
    for (const { chave: v, criada_por: por, resolvida_por, ...x } of valores) {
      valoresPendentes.push({
        id: uuidV5(`job_valores_pendentes:${f.chave}:${chave}:${v}`),
        job_id: jobId,
        mudanca_id: mudancaId,
        // Como na retirada: um id fixo inventado, sem ligação com o orçamento de teste.
        destino_id: uuidV5(`valor-pendente:${f.chave}:${chave}:${v}`),
        ...x,
        criada_por: pessoa(por),
        resolvida_por: pessoa(resolvida_por),
      })
    }
  }
  const desfazer = f.desfeita ? { em: f.desfeita.em, por: pessoa(f.desfeita.por) } : null
  const encerrarPedidos = f.encerrarPedidos ? { por: job.aprovado_por } : null
  return {
    job,
    parciais,
    etapas,
    partes,
    parteArquivos,
    palavras,
    eventos,
    standby,
    historico,
    tjs,
    mudancas,
    retiradas,
    valoresPendentes,
    desfazer,
    encerrarPedidos,
  }
}

// ---------------------------------------------------------------------------
// SQL

/** Literal SQL de um valor da fixture (texto, número, booleano ou nulo). */
export function literal(v) {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new Error(`número não inteiro na fixture: ${v}`)
    return String(v)
  }
  return `'${String(v).replace(/'/g, "''")}'`
}

// Colunas regraváveis por tabela (as demais o banco protege ou são a ligação da linha).
const MUTAVEIS = {
  jobs: [
    'prazo_tipo',
    'prazo',
    'prazo_hora',
    'prazo_cliente',
    'arquivos_renomeados',
    'pasta_transferida',
    'pronto_em',
    'pronto_por',
    'liberado_em',
    'liberado_por',
    'cancelado_em',
    'motivo_cancelamento',
  ],
  job_parciais: ['numero', 'pagina_de', 'pagina_ate'],
  job_etapas: [
    'cadeia',
    'ordem',
    'etapa_cod',
    'revisao_paralela',
    'revisor_finaliza',
    'com_erros',
    'rodada',
    'removida_em',
  ],
  job_etapa_partes: [
    'numero',
    'parcial_id',
    'executor_id',
    'prazo',
    'prazo_hora',
    'palavras',
    'palavras_contadas',
    'documentos',
    'priorizada_em',
    'iniciada_em',
    'pausada',
    'concluida_em',
    'concluida_por',
  ],
  parte_arquivos: [],
  parte_arquivo_palavras: ['palavras'],
  trabalho_eventos: [],
  standby_periodos: [
    'inicio',
    'fim',
    'motivo',
    'dias_uteis_parados',
    'dias_uteis_prorrogados',
    'prorrogacao_aplicada_em',
    'encerrado_por',
  ],
  prazo_historico: [],
  tjs: ['numero', 'livro', 'juramentado_id', 'folha_inicial', 'folha_final', 'removido_em', 'removido_por'],
  // T-162: a mudança descartada e a retirada não mudam mais (o banco recusa); semear de novo não as reescreve.
  job_mudancas: [],
  job_retiradas: [],
  // T-196: a pendência de valor já resolvida também não muda mais.
  job_valores_pendentes: [],
}

/** Insere a linha ou atualiza só o que mudou; conta em _semeados (criado = true/false). */
export function upsert(tabela, linha) {
  const colunas = Object.keys(linha)
  const valores = colunas.map((c) => literal(linha[c])).join(', ')
  const mut = MUTAVEIS[tabela]
  if (!mut) throw new Error(`tabela sem colunas definidas: ${tabela}`)
  const conflito = mut.length
    ? `on conflict (id) do update set ${mut.map((c) => `${c} = excluded.${c}`).join(', ')}\n    ` +
      `where (${mut.map((c) => `t.${c}`).join(', ')}) is distinct from (${mut.map((c) => `excluded.${c}`).join(', ')})`
    : 'on conflict (id) do nothing'
  return (
    `with r as (\n  insert into public.${tabela} as t (${colunas.join(', ')})\n  values (${valores})\n  ${conflito}\n` +
    `  returning (xmax = 0) as criado\n) insert into _semeados select ${literal(tabela)}, criado from r;`
  )
}

/**
 * O banco aceita um período aberto por job: antes de reabrir o de teste, encerra (sem dias parados) o que quem
 * testou tenha aberto. Só em job com stand by na fixture.
 */
function encerrarOutrosAbertos(l) {
  const aberto = l.standby.find((s) => s.fim === null)
  if (!aberto) return []
  return [
    `update public.standby_periodos set fim = greatest(inicio, (now() at time zone 'America/Sao_Paulo')::date), ` +
      `dias_uteis_parados = 0 where job_id = ${literal(l.job.id)} and fim is null and id <> ${literal(aberto.id)};`,
  ]
}

/**
 * O banco aceita um pedido de prazo pendente por job: ao semear de novo, o que quem testou deixou pendente é encerrado
 * (recusado, com o motivo dos dados de teste), sem apagar. Só em job marcado na fixture.
 */
const encerrarPedidosPendentes = (l) =>
  l.encerrarPedidos
    ? [
        `update public.prazo_historico set situacao = 'recusado', respondido_por = coalesce(solicitado_por, ${literal(l.encerrarPedidos.por)}), ` +
          `respondido_em = now(), motivo_resposta = 'Pedido encerrado ao semear os dados de teste.' ` +
          `where job_id = ${literal(l.job.id)} and situacao = 'pendente';`,
      ]
    : []

/** O banco aceita um TJ ativo por destino e posição: retira (sem apagar) o que quem testou pôs no lugar. */
const retirarOutrosTjs = (l) =>
  l.tjs.map(
    (t) =>
      `update public.tjs set removido_em = now() where destino_id = ${literal(t.destino_id)} ` +
      `and ordem = ${literal(t.ordem)} and removido_em is null and id <> ${literal(t.id)};`,
  )

function comandosDoJob(l) {
  const cmds = [
    upsert('jobs', l.job),
    ...l.parciais.map((x) => upsert('job_parciais', x)),
    ...l.etapas.map((x) => upsert('job_etapas', x)),
    ...l.partes.map((x) => upsert('job_etapa_partes', x)),
    ...l.parteArquivos.map((x) => upsert('parte_arquivos', x)),
    ...l.palavras.map((x) => upsert('parte_arquivo_palavras', x)),
    ...l.eventos.map((x) => upsert('trabalho_eventos', x)),
    ...encerrarOutrosAbertos(l),
    ...l.standby.map((x) => upsert('standby_periodos', x)),
    ...l.historico.map((x) => upsert('prazo_historico', x)),
    ...encerrarPedidosPendentes(l),
    ...retirarOutrosTjs(l),
    ...l.tjs.map((x) => upsert('tjs', x)),
    ...l.mudancas.map((x) => upsert('job_mudancas', x)),
    ...l.retiradas.map((x) => upsert('job_retiradas', x)),
    ...l.valoresPendentes.map((x) => upsert('job_valores_pendentes', x)),
  ]
  if (!l.desfazer) return cmds
  // Aprovação desfeita: grava ativo e desfaz na mesma transação, só na primeira vez (job desfeito não recebe
  // etapa). O número volta a nulo; as etapas ficam marcadas como desfeitas, com quem e quando.
  const { em, por } = l.desfazer
  const corpo = [
    ...cmds,
    `update public.jobs set numero = null, aprovacao_desfeita_em = ${literal(em)}, aprovacao_desfeita_por = ${literal(por)} where id = ${literal(l.job.id)};`,
    `update public.job_etapas set desfeita_em = ${literal(em)}, desfeita_por = ${literal(por)} where job_id = ${literal(l.job.id)};`,
  ]
  return [
    `do $semear$\nbegin\n  if not exists (select 1 from public.jobs where id = ${literal(l.job.id)}) then\n` +
      `${corpo.map((c) => `    ${c.replace(/\n/g, '\n    ')}`).join('\n')}\n  end if;\nend\n$semear$;`,
  ]
}

/** Quantas linhas o job grava nas 13 tabelas (para o "sem mudança" do relatório). */
export const linhasNoTotal = (l) =>
  1 +
  l.parciais.length +
  l.etapas.length +
  l.partes.length +
  l.parteArquivos.length +
  l.palavras.length +
  l.eventos.length +
  l.standby.length +
  l.historico.length +
  l.tjs.length +
  l.mudancas.length +
  l.retiradas.length +
  l.valoresPendentes.length

/**
 * Script inteiro, numa transação. Os jobs com aprovação desfeita vêm antes dos ativos do mesmo orçamento (o
 * número e o "um job ativo por orçamento" só ficam livres depois de desfeita).
 */
export function sqlDosJobs(linhas) {
  const ordenadas = [...linhas].sort((a, b) => Number(!a.desfazer) - Number(!b.desfazer))
  return [
    '-- Gerado por scripts/dados-teste/blocos/jobs.mjs (só o banco descartável do CI).',
    'begin;',
    'create temp table _semeados (tabela text, criado boolean) on commit drop;',
    ...ordenadas.flatMap(comandosDoJob),
    'set constraints all immediate;',
    "select json_build_object('criados', count(*) filter (where criado), 'atualizados', count(*) filter (where not criado))::text as resultado from _semeados;",
    'commit;',
    '',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Execução

/** Lê { criados, atualizados } da saída do psql (a última linha é o JSON do resultado). */
export function lerResultado(saida) {
  const linhas = linhasDaSaida(saida)
  try {
    const json = JSON.parse(linhas[linhas.length - 1] ?? 'null')
    return json && typeof json === 'object' ? json : null
  } catch {
    return null
  }
}
/** Roda o script numa transação no banco descartável do CI e devolve { criados, atualizados }. */
export function rodarNoBanco(sql, oQue = 'os jobs de teste') {
  const pasta = mkdtempSync(join(tmpdir(), 'dados-teste-'))
  const arquivo = join(pasta, 'dados.sql')
  try {
    writeFileSync(arquivo, sql)
    // Comando fixo: o único dado variável é o caminho do arquivo temporário.
    const r = spawnSync(comandoPsql(arquivo), {
      encoding: 'utf8',
      shell: true,
    })
    const saida = `${r.stdout ?? ''}`
    const resultado = r.status === 0 ? lerResultado(saida) : null
    if (!resultado) {
      const erro = primeiroErro(`${r.stderr ?? ''}${saida}`) ?? `${r.stderr ?? ''}`.trim().slice(-400)
      throw new Error(`Gravar ${oQue} no banco local: ${erro || 'sem resposta'}`)
    }
    return resultado
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

export default {
  nome: 'jobs',
  depende: [
    'orcamentos',
    'jobs',
    'job_etapas',
    'job_parciais',
    'job_etapa_partes',
    'parte_arquivos',
    'parte_arquivo_palavras',
    'trabalho_eventos',
    'standby_periodos',
    'prazo_historico',
    'tjs',
    'job_mudancas',
    'job_retiradas',
    'job_valores_pendentes',
  ],

  async semear(ctx) {
    // A CLI grava sempre no banco local: confere que a chave de serviço do contexto também aponta para ele, para
    // os ids lidos e a gravação serem do mesmo banco.
    if (String(ctx.admin?.supabaseUrl ?? '').replace(/\/$/, '') !== URL_DESCARTAVEL) {
      throw new Error('O bloco jobs grava só no banco descartável do CI, e o ambiente aponta para outro banco.')
    }
    const pessoas = await idsDasPessoas(ctx, pessoasDosJobs())
    const chaves = [...new Set(JOBS.map((j) => j.orcamento))]
    const { data, error } = await ctx.admin
      .from('orcamentos')
      .select('id, id_legado')
      .in(
        'id_legado',
        chaves.map((c) => marcador(c)),
      )
    if (error) lancar(error, 'Ler os orçamentos dos jobs de teste')
    const orcamentos = new Map(data.map((o) => [o.id_legado.slice(PREFIXO_MARCADOR.length), o.id]))
    const faltam = ORCAMENTOS_DE_JOBS.map((o) => o.chave).filter((c) => chaves.includes(c) && !orcamentos.has(c))
    if (faltam.length) {
      throw Object.assign(new Error(`faltam os orçamentos de teste ${faltam.join(', ')}: semeie "orcamentos" antes`), {
        pular: true,
      })
    }
    const linhas = JOBS.map((f) => linhasDoJob(f, { pessoas, orcamentos }))
    const { criados, atualizados } = rodarNoBanco(sqlDosJobs(linhas))
    const total = linhas.reduce((s, l) => s + linhasNoTotal(l), 0)
    ctx.somar({ criados, atualizados, semMudanca: total - criados - atualizados })
  },

  async limpar(ctx) {
    const { data, error } = await ctx.admin
      .from('jobs')
      .select('id, cancelado_em, aprovacao_desfeita_em')
      .like('id_legado', `${PREFIXO_MARCADOR}%`)
    if (error) lancar(error, 'Ler os jobs de teste')
    const total = { criados: 0, atualizados: 0, semMudanca: 0 }
    for (const j of data) {
      if (j.cancelado_em || j.aprovacao_desfeita_em) {
        total.semMudanca++
        continue
      }
      const { error: erroCancelar } = await ctx.admin
        .from('jobs')
        .update({ cancelado_em: new Date().toISOString(), motivo_cancelamento: MOTIVO_LIMPEZA })
        .eq('id', j.id)
      if (erroCancelar) lancar(erroCancelar, 'Cancelar job de teste')
      total.atualizados++
    }
    ctx.somar(total)
  },
}
