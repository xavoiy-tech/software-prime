// Indicadores da Visão Geral e da faixa da aba Orçamentos (T-96, N-64; docs/07 "Indicadores do painel",
// docs/12 §5 bugs 1, 2 e 11, docs/14 §1.9, §2 `orcamentos` e `jobs`). Regras puras, sem banco, sem tela e sem
// relógio: `hoje` (AAAA-MM-DD, fuso de São Paulo) sempre por parâmetro. As funções não alteram a entrada e
// comparam datas como texto. Instantes do banco (`criado_em`, `aprovado_em`, `liberado_em`) viram dia de São
// Paulo com `dataDeInstante`; `recebido_em` e os prazos já são datas.
//
// Referências do protótipo (prototipo/index.html): vPainel l.647-669, orcPainel l.670-676, cargaHoje l.645,
// semana l.644, cel l.646, NAOPAL l.643, sums/fmtSums l.147-148, late/ativo l.525-526.
//
// Reaproveita sem copiar: andamento.ts (statusDoJob, statusParaConsultor, etapasAtuais via status), fila.ts
// (cargaDaEquipe), financeiro.ts (somarPorMoeda, formatarSomas), prazo-rotulo.ts (rotuloPrazo, diasAte),
// diasUteis.ts (dataDeInstante). O total do orçamento vem pronto (`totalDoOrcamento`, N-12) e o status do
// orçamento de `statusDoOrcamento` (N-04); aqui entram como `total` em centavos e `status`.
//
// Diferenças deliberadas em relação ao protótipo:
// - "Nenhum ainda" quando não há nenhum item: o protótipo mostrava "R$ 0,00" porque `fmtSums` sempre devolve
//   texto e o `||` nunca valia (T-30, inventário 2).
// - Os 4 números de "Jobs liberados hoje" saem em ordem pelo número do job (o protótipo usava a ordem da lista).
// - "Próximos prazos" tem desempate explícito pelo número do job (o protótipo dependia da ordenação estável).
//   No mesmo dia, o job sem hora vem antes dos que têm hora (como no protótipo; pergunta 5 da T-96).
// - A Visão Geral conta como "feito hoje" o orçamento ainda "A completar" (o protótipo exigia `p.numero`, isto é,
//   já numerado); só a aba Orçamentos o deixa de fora (pergunta 1 da T-96).
// - Job com aprovação desfeita (continua no banco, sem número) fica fora de tudo: aprovados, em andamento,
//   próximos prazos, a liberar, atrasados e carga por executor. No protótipo o job deixava de existir.
// - A ordenação de "Trabalho por executor" tem desempate explícito pela ordem recebida.
// - "Orçamentos feitos hoje" da aba Orçamentos exclui o status "A completar" (o "rascunho" do protótipo; a coluna
//   foi descartada e o status é calculado, docs/14 §13). "Aprovados hoje" exclui aprovação desfeita e cancelado.
// - Não reproduz o código morto do protótipo: atrasados, sem executor, pendentes, a pagar e vencidos eram
//   calculados e nunca exibidos (docs/12 §5 bug 11). "Orçado no mês" é do resumo do Financeiro (Fase 5).
// - Aba Orçamentos: outra moeda nunca é somada em R$ (a função devolve `outrasMoedas`, e `notaDasOutrasMoedas`
//   escreve "sem os orçamentos em US$"). A Visão Geral soma por moeda, sem misturar (docs/12 §5 bug 2).
// - "A liberar hoje" e "atrasados" usam o prazo ao cliente (ou, na falta, o do job); `jobAtrasado` (andamento.ts)
//   usa só o do job. Tudo em dias corridos, como no protótipo.
//
// Regra 10 do AGENTS.md: nenhuma sigla de etapa, nome de pessoa ou CNPJ fixos. A contagem por tarefa vem de
// `contaEmTarefas`, que a carga já usa.

import type { StatusJob, StatusParaConsultor } from './andamento'
import { jobAtrasado, statusDoJob, statusParaConsultor, TELA_TEM_O_CLIQUE } from './andamento'
import { dataDeInstante } from './diasUteis'
import { type Centavos, MOEDAS, type Moeda, simboloMoeda } from './dinheiro'
import type { Perfil } from './equipe'
import { type CargaDoExecutor, cargaDaEquipe, type FaixaDeCarga, type JobParaFila } from './fila'
import { formatarSomas, type SomasPorMoeda, somarPorMoeda } from './financeiro'
import { numeroComMilhar } from './orcamento/saidas'
import type { StatusCalculado } from './orcamento/status'
import { type RotuloPrazo, rotuloPrazo } from './prazo-rotulo'

// ---------------------------------------------------------------------------
// Tipos de entrada (mínimos; a tela os preenche a partir das consultas)

export interface OrcamentoParaPainel {
  id: string
  numero: number | null
  moeda: Moeda
  /** Total do orçamento em centavos (`totalDoOrcamento`; com opções, o menor das opções). */
  total: Centavos
  /** `statusDoOrcamento`. */
  status: StatusCalculado
  /** Instante ISO de `criado_em`. */
  criadoEm: string
  /** Data AAAA-MM-DD de `recebido_em`, ou nulo. */
  recebidoEm: string | null
  /** `origem` diferente de sistema (importado das planilhas ou do protótipo). */
  importado: boolean
}

/** O que "Orçamentos feitos hoje" da Visão Geral usa (inclui arquivados; não olha o status). */
export type OrcamentoFeito = Pick<OrcamentoParaPainel, 'moeda' | 'total' | 'criadoEm' | 'importado'>

export interface JobParaPainel extends JobParaFila {
  /** Número do job; nulo depois de desfeita a aprovação. */
  numero: number | null
  orcamentoNumero: number | null
  moeda: Moeda
  /** Valor do job em centavos. */
  total: Centavos
  /** Instante ISO de `aprovado_em`. */
  aprovadoEm: string
  /** `aprovacao_desfeita_em` preenchido. */
  aprovacaoDesfeita: boolean
  /** Instante ISO de `liberado_em`, ou nulo. */
  liberadoEm: string | null
  /** Prazo ao cliente (AAAA-MM-DD), ou nulo. */
  prazoCliente: string | null
}

// ---------------------------------------------------------------------------
// Auxiliares internos

/** Dia (São Paulo) de um instante do banco. */
function diaDe(instante: string): string {
  return dataDeInstante(instante)
}

/** Prazo ao cliente ou, na falta, o do job. */
function prazoParaLiberar(job: Pick<JobParaPainel, 'prazoCliente' | 'prazo'>): string | null {
  return job.prazoCliente || job.prazo || null
}

/** Não liberado, não cancelado e com aprovação não desfeita (inclui stand by). O job de aprovação desfeita fica no banco, mas deixou de existir para o painel (no protótipo ele sumia). */
function ehJobAberto(job: Pick<JobParaPainel, 'liberado' | 'cancelado' | 'aprovacaoDesfeita'>): boolean {
  return !job.liberado && !job.cancelado && !job.aprovacaoDesfeita
}

const NUMERO_AUSENTE = Number.POSITIVE_INFINITY
const porNumero = (a: { numero: number | null }, b: { numero: number | null }): number =>
  (a.numero ?? NUMERO_AUSENTE) - (b.numero ?? NUMERO_AUSENTE)

// ---------------------------------------------------------------------------
// Visão Geral

export interface BlocosDaVisaoGeral {
  /** Botão "+ Novo orçamento". */
  novoOrcamento: boolean
  /** Em "Próximos prazos": etapas, etapa atual e quem está com ela. Sem isso, só a situação. */
  etapasEExecutores: boolean
  trabalhoPorExecutor: boolean
}

/** O que cada perfil vê na Visão Geral (T-97 R2, R6 a R8; docs/03, docs/09 princípio 4). */
export function blocosDaVisaoGeral(perfil: Perfil): BlocosDaVisaoGeral {
  const coordenacao = perfil === 'coordenacao'
  return {
    novoOrcamento: coordenacao || perfil === 'comercial',
    etapasEExecutores: coordenacao,
    trabalhoPorExecutor: coordenacao,
  }
}

/**
 * Junta, pelo id, o job lido com etapas (`jobParaFila`) aos dados de número, valor e datas dos indicadores. O
 * estado (prazo, stand by, liberado, cancelado) é o da leitura com etapas. Job sem par fica de fora.
 */
export function juntarJobsDoPainel(
  indicadores: readonly JobParaPainel[],
  filas: readonly JobParaFila[],
): JobParaPainel[] {
  const porId = new Map(indicadores.map((j) => [j.id, j]))
  return filas.flatMap((fila) => {
    const job = porId.get(fila.id)
    return job ? [{ ...job, ...fila }] : []
  })
}

export interface IndicadoresDaVisaoGeral {
  orcamentosFeitos: { quantidade: number; somas: SomasPorMoeda }
  jobsAprovados: { quantidade: number; somas: SomasPorMoeda }
  jobsLiberados: { quantidade: number; numeros: number[]; temMais: boolean }
  jobsEmAndamento: { quantidade: number; emStandBy: number }
}

const MAXIMO_DE_NUMEROS = 4

/** `vPainel` l.647-662: os 4 indicadores do dia. */
export function indicadoresDaVisaoGeral(entrada: {
  orcamentos: readonly OrcamentoFeito[]
  jobs: readonly JobParaPainel[]
  hoje: string
}): IndicadoresDaVisaoGeral {
  const { orcamentos, jobs, hoje } = entrada

  const feitos = orcamentos.filter((o) => !o.importado && diaDe(o.criadoEm) === hoje)
  const aprovados = jobs.filter((j) => !j.aprovacaoDesfeita && diaDe(j.aprovadoEm) === hoje)
  const liberados = jobs.filter((j) => j.liberadoEm !== null && diaDe(j.liberadoEm) === hoje)
  const abertos = jobs.filter(ehJobAberto)

  const numeros = liberados
    .filter((j): j is JobParaPainel & { numero: number } => j.numero !== null)
    .sort(porNumero)
    .map((j) => j.numero)

  return {
    orcamentosFeitos: {
      quantidade: feitos.length,
      somas: somarPorMoeda(feitos.map((o) => ({ centavos: o.total, moeda: o.moeda }))),
    },
    jobsAprovados: {
      quantidade: aprovados.length,
      somas: somarPorMoeda(aprovados.map((j) => ({ centavos: j.total, moeda: j.moeda }))),
    },
    jobsLiberados: {
      quantidade: liberados.length,
      numeros: numeros.slice(0, MAXIMO_DE_NUMEROS),
      // `numeros` só tem job com número (o liberado sempre tem); `temMais` acompanha o texto.
      temMais: numeros.length > MAXIMO_DE_NUMEROS,
    },
    jobsEmAndamento: {
      quantidade: abertos.length,
      emStandBy: abertos.filter((j) => j.emStandBy).length,
    },
  }
}

const NENHUM_AINDA = 'nenhum ainda'

/** Texto da soma: "nenhum ainda" sem itens; com itens, "R$ 1.000,00 · US$ 50,00". */
export function textoDaSoma(quantidade: number, somas: SomasPorMoeda): string {
  return quantidade === 0 ? NENHUM_AINDA : formatarSomas(somas)
}

/** "21465, 21466…" ou "nenhum ainda". */
export function textoDosJobsLiberados(numeros: readonly number[], temMais: boolean): string {
  if (numeros.length === 0) return NENHUM_AINDA
  return numeros.join(', ') + (temMais ? '…' : '')
}

// ---------------------------------------------------------------------------
// Próximos prazos

export interface LinhaDeProximoPrazo {
  job: JobParaPainel
  status: StatusJob
  statusParaConsultor: StatusParaConsultor
  /** Executores da etapa atual, sem repetir pessoa. */
  executorIds: string[]
  prazo: RotuloPrazo
}

/** `vPainel` l.655, 666: jobs em andamento fora de stand by, por prazo e hora, sem prazo por último. */
export function proximosPrazos(jobs: readonly JobParaPainel[], hoje: string, limite = 12): LinhaDeProximoPrazo[] {
  const candidatos = jobs.filter((j) => ehJobAberto(j) && !j.emStandBy)
  const ordenados = [...candidatos].sort((a, b) => {
    const pa = a.prazo ?? '9999'
    const pb = b.prazo ?? '9999'
    if (pa !== pb) return pa < pb ? -1 : 1
    const ha = a.prazoHora ?? ''
    const hb = b.prazoHora ?? ''
    if (ha !== hb) return ha < hb ? -1 : 1
    return porNumero(a, b)
  })
  return ordenados.slice(0, limite).map((job) => {
    const status = statusDoJob(job)
    const atuais = new Set(status.etapasAtuais)
    const executorIds = [
      ...new Set(
        job.etapas
          .filter((e) => atuais.has(e.id))
          .flatMap((e) => e.partes.map((p) => p.executorId))
          .filter((id): id is string => id !== null),
      ),
    ]
    return {
      job,
      status,
      statusParaConsultor: statusParaConsultor(status, job.motivoStandBy, job.prontoMarcado || !TELA_TEM_O_CLIQUE),
      executorIds,
      prazo: rotuloPrazo({ data: job.prazo, hora: job.prazoHora, hoje, standBy: job.emStandBy }),
    }
  })
}

// ---------------------------------------------------------------------------
// Trabalho por executor

/** `vPainel` l.656, 667: carga de cada executor, da maior semana (palavras, depois tarefas) para a menor. */
export function trabalhoPorExecutor(
  jobs: readonly JobParaPainel[],
  executorIds: readonly string[],
  hoje: string,
): CargaDoExecutor[] {
  return cargaDaEquipe(jobs.filter(ehJobAberto), executorIds, hoje)
    .map((carga, posicao) => ({ carga, posicao }))
    .sort(
      (a, b) =>
        b.carga.semana.palavras - a.carga.semana.palavras ||
        b.carga.semana.tarefas - a.carga.semana.tarefas ||
        a.posicao - b.posicao,
    )
    .map((x) => x.carga)
}

/** `cel` l.646: com palavras, o número (e "+ N tarefa(s) sem palavras" se houver tarefas); só tarefas, "N tarefa(s)". */
export function textoDaCarga(faixa: FaixaDeCarga): { principal: string; complemento: string | null } {
  if (faixa.palavras > 0 || faixa.tarefas === 0) {
    return {
      principal: numeroComMilhar(faixa.palavras),
      complemento: faixa.tarefas > 0 ? `+ ${faixa.tarefas} tarefa(s) sem palavras` : null,
    }
  }
  return { principal: `${faixa.tarefas} tarefa(s)`, complemento: null }
}

// ---------------------------------------------------------------------------
// Faixa da aba Orçamentos

export interface ValorEmReais {
  centavos: Centavos
  /** Moedas que não são real e aparecem em algum item do grupo, na ordem de `MOEDAS`; ficaram fora da soma. */
  outrasMoedas: Moeda[]
}

/** "sem os orçamentos em US$", "sem os orçamentos em US$ e €"; nulo quando só há reais. */
export function notaDasOutrasMoedas(outras: readonly Moeda[]): string | null {
  if (outras.length === 0) return null
  const simbolos = outras.map(simboloMoeda)
  const ultimo = simbolos.pop()
  return `sem os orçamentos em ${simbolos.length > 0 ? `${simbolos.join(', ')} e ` : ''}${ultimo}`
}

export interface IndicadoresDaAbaOrcamentos {
  feitos: number
  aprovados: number
  valorOrcado: ValorEmReais
  valorAprovado: ValorEmReais
  aLiberarHoje: number
  /** A tela mostra "+ N atrasado(s)" em vermelho quando N > 0. */
  atrasados: number
  liberados: number
}

function somaEmReais(itens: readonly { moeda: Moeda; total: Centavos }[]): ValorEmReais {
  let centavos = 0
  for (const i of itens) {
    if (i.moeda === 'BRL') centavos += i.total
  }
  return { centavos, outrasMoedas: MOEDAS.filter((m) => m !== 'BRL' && itens.some((i) => i.moeda === m)) }
}

/** `orcPainel` l.670-676: os 6 indicadores da faixa da aba Orçamentos. */
export function indicadoresDaAbaOrcamentos(entrada: {
  orcamentos: readonly OrcamentoParaPainel[]
  jobs: readonly JobParaPainel[]
  hoje: string
}): IndicadoresDaAbaOrcamentos {
  const { orcamentos, jobs, hoje } = entrada

  const feitos = orcamentos.filter((o) => o.status !== 'A completar' && (o.recebidoEm || diaDe(o.criadoEm)) === hoje)
  const aprovados = jobs.filter((j) => !j.aprovacaoDesfeita && !j.cancelado && diaDe(j.aprovadoEm) === hoje)
  const abertos = jobs.filter(ehJobAberto)
  const aLiberar = abertos.filter((j) => prazoParaLiberar(j) === hoje)
  const atrasados = abertos.filter((j) =>
    jobAtrasado({
      prazo: prazoParaLiberar(j),
      hoje,
      liberado: j.liberado,
      cancelado: j.cancelado,
      emStandBy: j.emStandBy,
    }),
  )
  const liberados = jobs.filter((j) => j.liberadoEm !== null && diaDe(j.liberadoEm) === hoje)

  return {
    feitos: feitos.length,
    aprovados: aprovados.length,
    valorOrcado: somaEmReais(feitos),
    valorAprovado: somaEmReais(aprovados),
    aLiberarHoje: aLiberar.length,
    atrasados: atrasados.length,
    liberados: liberados.length,
  }
}
