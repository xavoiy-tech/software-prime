// "Resumo e projeção" da aba Financeiro (T-90, N-58; docs/07, docs/12 §2 "Meta mensal"). Regras puras, sem banco,
// sem tela e sem relógio: `hoje` (AAAA-MM-DD, fuso de São Paulo) sempre por parâmetro. As funções não alteram a
// entrada. Protótipo (prototipo/index.html): duMes l.766, pct l.769, vFinRes l.770-793.
//
// Tudo em reais (T-140), em centavos inteiros: o valor do job e do orçamento já são R$, sem conversão nem aviso de
// "outra moeda". A margem de um job pode faltar (custo a informar): nula fica fora da soma e é contada (T-90 D1).
//
// Orçamento "orçado" (T-90 D2): pelo dia em que foi recebido e, na falta, o de criação; sem os "A completar" e sem
// os cancelados; o arquivado conta. A mesma regra vale para os indicadores e para a tabela mensal, para "Orçado no
// mês" bater com a linha do mês (e o orçamento importado cair no mês dele, não no da importação).
//
// Aprovado (T-90 R6): job sem aprovação desfeita e sem cancelamento, pelo dia da aprovação.
//
// Diferenças deliberadas em relação ao protótipo:
// - Dias úteis pelo calendário do sistema (feriados nacionais e extras).
// - O percentual da margem é sobre o valor dos mesmos jobs que entram na soma da margem; sem job pendente, é o
//   "margem ÷ valor aprovado" do protótipo.
//
// PROVISÓRIO (T-90 C, até a Fernanda confirmar nas telas; este é o único lugar onde estão listados):
// 1. "Realizado" da projeção = aprovado no mês (`realizadoDoMes`; P-40).
// 2. Orçamentos contados pelo dia em que foram recebidos e, na falta, criados (P-41).
// 3. Trabalho sem cobrança (job de valor R$ 0,00, T-120) conta como aprovação (nº e %), embora o orçamento interno
//    dele não conte como orçado. Decisão de negócio em aberto.
// 4. A margem só vale onde os custos foram lidos: jobs em produção e liberados no último ano (`custosPorJobDasOrigens`,
//    `jobsSemCustoLido`). Job de fora fica sem margem e é contado à parte, para não contar como "custo a informar".
//    O mês (e o "Geral") com algum job desses não mostra margem (`semCustoLidoPorMes`): nunca R$ 0,00 nem valor parcial.

import { type MesISO, mesDe, somarMeses, ultimoDiaDoMes } from './calendario'
import type { Custo } from './custos'
import { type Calendario, type DataISO, dataDeInstante, ehDiaUtil, somarDias, validarData } from './diasUteis'
import { type Centavos, dividirArredondando, formatarDecimalBR, lerDecimalBR, type Moeda } from './dinheiro'
import { impostoDoJob, type JobFinanceiro, somaEmReais } from './financeiro'
import { valoresDoJob } from './financeiroDoJob'
import type { StatusCalculado } from './orcamento/status'

// ---------------------------------------------------------------------------
// Tipos de entrada

export interface OrcamentoParaResumo {
  moeda: Moeda
  /** Total do orçamento em centavos (`totalDoOrcamento`), na moeda dele. */
  total: Centavos
  /** `statusDoOrcamento`. */
  status: StatusCalculado
  /** Instante ISO de `criado_em`. */
  criadoEm: string
  /** Data AAAA-MM-DD de `recebido_em`, ou nulo. */
  recebidoEm: DataISO | null
  /** O job deste orçamento foi cancelado (`jobs.cancelado_em`; docs/14, "status cancelado"). */
  cancelado: boolean
}

export interface JobParaResumo {
  /** Moeda do orçamento deste job (sempre reais). */
  moeda: Moeda
  /** Valor do job, em reais. */
  valor: Centavos
  /** Margem em reais (T-88 A); nula = ainda não dá para calcular (custo a informar). */
  margem: Centavos | null
  /** Instante ISO de `aprovado_em`. */
  aprovadoEm: string
  /** `aprovacao_desfeita_em` preenchido. */
  aprovacaoDesfeita: boolean
  cancelado: boolean
}

// ---------------------------------------------------------------------------
// Dias úteis, percentual e meta

export interface DiasUteisDoMes {
  total: number
  /** Dias úteis até hoje, inclusive: todos num mês passado, nenhum num mês futuro. */
  passados: number
}

/** `duMes` l.766 e l.774 (T-90 R3). */
export function diasUteisDoMes(mes: MesISO, hoje: DataISO, cal: Calendario): DiasUteisDoMes {
  validarData(hoje)
  const ultimo = ultimoDiaDoMes(mes)
  let total = 0
  let passados = 0
  for (let dia = `${mes}-01`; dia <= ultimo; dia = somarDias(dia, 1)) {
    if (!ehDiaUtil(dia, cal)) continue
    total++
    if (dia <= hoje) passados++
  }
  return { total, passados }
}

/** `parte` sobre `todo` em percentual na escala 2 (1 de 3 → 3333); nulo quando `todo` é zero (T-90 R9). */
export function percentual(parte: number, todo: number): number | null {
  return todo === 0 ? null : dividirArredondando(parte * 10_000, todo)
}

/** "33,33%", ou "—" sem divisor. */
export function textoDoPercentual(pct: number | null): string {
  return pct === null ? '—' : `${formatarDecimalBR(pct, 2)}%`
}

export type MetaLida = { ok: true; valor: Centavos | null } | { ok: false; mensagem: string }

const META_INVALIDA = 'Informe a meta em reais.'
/** R$ 1 bilhão: acima disso é erro de digitação, e a conta da projeção passaria do inteiro seguro. */
const META_MAXIMA: Centavos = 100_000_000_000

/** Texto do campo "Meta do mês": "125.000" → 12500000; vazio = sem meta (`valor` nulo). */
export function lerMeta(texto: string): MetaLida {
  // `lerDecimalBR` aceita símbolo de qualquer moeda; a meta é só em reais.
  if (/US\$|CA\$|€/i.test(texto)) return { ok: false, mensagem: META_INVALIDA }
  try {
    const valor = lerDecimalBR(texto, 2)
    if (valor !== null && valor > META_MAXIMA) return { ok: false, mensagem: META_INVALIDA }
    return { ok: true, valor }
  } catch {
    return { ok: false, mensagem: META_INVALIDA }
  }
}

/**
 * O que o campo "Meta do mês" grava (T-90 B, revisão da parte A): a meta lida, ou 0 com o campo apagado
 * (`metas_mensais.valor` não aceita nulo e ninguém apaga a linha; meta 0 vale como "sem meta").
 */
export function metaParaGravar(texto: string): MetaLida {
  const lida = lerMeta(texto)
  return lida.ok && lida.valor === null ? { ok: true, valor: 0 } : lida
}

// ---------------------------------------------------------------------------
// Projeção do mês

/** Realizado por dia útil já passado; zero quando nenhum passou. */
function mediaPorDiaUtil(realizado: Centavos, passados: number): Centavos {
  return passados === 0 ? 0 : dividirArredondando(realizado, passados)
}

export interface ProjecaoDoMes {
  meta: Centavos
  realizado: Centavos
  /** Meta menos realizado, nunca negativo. */
  aRealizar: Centavos
  pctRealizado: number | null
  pctARealizar: number | null
  diasUteis: DiasUteisDoMes & { restantes: number }
  mediaPorDia: Centavos
  pctMediaPorDia: number | null
  /** Meta ÷ dias úteis do mês. */
  metaDiaria: Centavos
  pctMetaDiaria: number | null
  /** Meta × dias passados ÷ dias do mês, arredondada só no fim. */
  metaDoPeriodo: Centavos
  /** Realizado menos meta do período; negativa quando está atrás. */
  diferenca: Centavos
  /** "% do mês já decorrido", em dias úteis. */
  pctDecorrido: number | null
}

/** `vFinRes` l.775, 781-787 (T-90 R2). Sem meta (ou meta zero) devolve nulo: "Informe a meta do mês…". */
export function projecaoDoMes(entrada: {
  meta: Centavos | null
  realizado: Centavos
  diasUteis: DiasUteisDoMes
}): ProjecaoDoMes | null {
  const { meta, realizado, diasUteis } = entrada
  if (!meta) return null
  const { total, passados } = diasUteis
  const aRealizar = Math.max(0, meta - realizado)
  const mediaPorDia = mediaPorDiaUtil(realizado, passados)
  const metaDiaria = total === 0 ? 0 : dividirArredondando(meta, total)
  const metaDoPeriodo = total === 0 ? 0 : dividirArredondando(meta * passados, total)
  return {
    meta,
    realizado,
    aRealizar,
    pctRealizado: percentual(realizado, meta),
    pctARealizar: percentual(aRealizar, meta),
    diasUteis: { total, passados, restantes: total - passados },
    mediaPorDia,
    pctMediaPorDia: percentual(mediaPorDia, meta),
    metaDiaria,
    pctMetaDiaria: percentual(metaDiaria, meta),
    metaDoPeriodo,
    diferenca: realizado - metaDoPeriodo,
    pctDecorrido: percentual(passados, total),
  }
}

// ---------------------------------------------------------------------------
// Somas

export interface Orcado {
  quantidade: number
  /** Em reais. */
  centavos: Centavos
}

export interface Aprovado {
  quantidade: number
  centavos: Centavos
}

type OrcamentoDatado = OrcamentoParaResumo & { dia: DataISO }
type JobDatado = JobParaResumo & { dia: DataISO }

function orcamentosContados(orcamentos: readonly OrcamentoParaResumo[]): OrcamentoDatado[] {
  return orcamentos
    .filter((o) => o.status !== 'A completar' && !o.cancelado)
    .map((o) => ({ ...o, dia: o.recebidoEm || dataDeInstante(o.criadoEm) }))
}

function jobsAprovados<J extends Pick<JobParaResumo, 'aprovadoEm' | 'aprovacaoDesfeita' | 'cancelado'>>(
  jobs: readonly J[],
): (J & { dia: DataISO })[] {
  return jobs
    .filter((j) => !j.aprovacaoDesfeita && !j.cancelado)
    .map((j) => ({ ...j, dia: dataDeInstante(j.aprovadoEm) }))
}

function somarOrcado(orcamentos: readonly OrcamentoDatado[]): Orcado {
  const centavos = somaEmReais(orcamentos.map((o) => ({ centavos: o.total, moeda: o.moeda })))
  return { quantidade: orcamentos.length, centavos }
}

function somarAprovado(jobs: readonly JobDatado[]): Aprovado {
  const centavos = somaEmReais(jobs.map((j) => ({ centavos: j.valor, moeda: j.moeda })))
  return { quantidade: jobs.length, centavos }
}

/**
 * "Realizado" da projeção (T-90 R11, P-40): o aprovado no mês escolhido, o mesmo da tabela mensal. Fica numa função só
 * para trocar por "o que entrou na conta" se a Fernanda pedir.
 */
export function realizadoDoMes(entrada: { jobs: readonly JobParaResumo[]; mes: MesISO }): Centavos {
  const doMes = jobsAprovados(entrada.jobs).filter((j) => mesDe(j.dia) === entrada.mes)
  return somarAprovado(doMes).centavos
}

// ---------------------------------------------------------------------------
// Indicadores

export interface IndicadoresDoResumo {
  orcadoHoje: Orcado
  orcadoNoMes: Orcado
  aprovadoHoje: Aprovado
  /** `pctDosOrcamentos`: quantidade de aprovados sobre a de orçamentos do mês. */
  aprovadoNoMes: Aprovado & { pctDosOrcamentos: number | null }
  /** "N de M dias úteis". */
  mediaPorDiaUtil: DiasUteisDoMes & { centavos: Centavos }
}

/** `vFinRes` l.771-778 (T-90 R1): "hoje" é sempre hoje; "no mês" é o mês escolhido. */
export function indicadoresDoResumo(entrada: {
  orcamentos: readonly OrcamentoParaResumo[]
  jobs: readonly JobParaResumo[]
  hoje: DataISO
  mes: MesISO
  /** `diasUteisDoMes` do mês escolhido. */
  diasUteis: DiasUteisDoMes
}): IndicadoresDoResumo {
  const { hoje, mes, diasUteis } = entrada
  const orcamentos = orcamentosContados(entrada.orcamentos)
  const jobs = jobsAprovados(entrada.jobs)

  const orcadoNoMes = somarOrcado(orcamentos.filter((o) => mesDe(o.dia) === mes))
  const aprovadoNoMes = somarAprovado(jobs.filter((j) => mesDe(j.dia) === mes))

  return {
    orcadoHoje: somarOrcado(orcamentos.filter((o) => o.dia === hoje)),
    orcadoNoMes,
    aprovadoHoje: somarAprovado(jobs.filter((j) => j.dia === hoje)),
    aprovadoNoMes: {
      ...aprovadoNoMes,
      pctDosOrcamentos: percentual(aprovadoNoMes.quantidade, orcadoNoMes.quantidade),
    },
    mediaPorDiaUtil: { ...diasUteis, centavos: mediaPorDiaUtil(aprovadoNoMes.centavos, diasUteis.passados) },
  }
}

// ---------------------------------------------------------------------------
// Tabela mensal

export interface TotaisDaTabela {
  orcamentos: Orcado
  /** `pctValor`: valor aprovado sobre valor orçado, em reais. */
  aprovacoes: Aprovado & { pctQuantidade: number | null; pctValor: number | null }
  margem: {
    centavos: Centavos
    pct: number | null
    /** Jobs aprovados sem margem calculada: ficam fora da soma. */
    semMargem: number
  }
}

export interface LinhaMensal extends TotaisDaTabela {
  mes: MesISO
}

function totais(orcamentos: readonly OrcamentoDatado[], jobs: readonly JobDatado[]): TotaisDaTabela {
  const orcado = somarOrcado(orcamentos)
  const aprovado = somarAprovado(jobs)
  let margem = 0
  let valorComMargem = 0
  let semMargem = 0
  for (const j of jobs) {
    if (j.margem === null) semMargem++
    else {
      margem += j.margem
      valorComMargem += j.valor
    }
  }
  return {
    orcamentos: orcado,
    aprovacoes: {
      ...aprovado,
      pctQuantidade: percentual(aprovado.quantidade, orcado.quantidade),
      pctValor: percentual(aprovado.centavos, orcado.centavos),
    },
    margem: { centavos: margem, pct: percentual(margem, valorComMargem), semMargem },
  }
}

/** `vFinRes` l.788-791 (T-90 R4 e R7): os 12 meses do ano e a linha "Geral". */
export function tabelaMensal(entrada: {
  ano: number
  orcamentos: readonly OrcamentoParaResumo[]
  jobs: readonly JobParaResumo[]
}): { linhas: LinhaMensal[]; geral: TotaisDaTabela } {
  const janeiro = `${entrada.ano}-01`
  const meses = Array.from({ length: 12 }, (_, i) => somarMeses(janeiro, i))
  const doAno = (x: { dia: DataISO }) => meses.includes(mesDe(x.dia))
  const orcamentos = orcamentosContados(entrada.orcamentos).filter(doAno)
  const jobs = jobsAprovados(entrada.jobs).filter(doAno)

  return {
    linhas: meses.map((mes) => ({
      mes,
      ...totais(
        orcamentos.filter((o) => mesDe(o.dia) === mes),
        jobs.filter((j) => mesDe(j.dia) === mes),
      ),
    })),
    geral: totais(orcamentos, jobs),
  }
}

/** O ano atual e os dois anteriores (T-90 R4). */
export function anosDoFiltro(hoje: DataISO): number[] {
  const ano = Number(validarData(hoje).slice(0, 4))
  return [ano, ano - 1, ano - 2]
}

// ---------------------------------------------------------------------------
// Margem de cada job

/** O job como a leitura do ano o entrega: ainda sem a margem, que depende dos custos com fornecedores. */
export interface JobDoAnoParaResumo extends Omit<JobParaResumo, 'margem'> {
  id: string
  /** Documento fiscal da cópia congelada: invoice não tem imposto (`impostoDoJob`, T-168). */
  documentoFiscal: JobFinanceiro['documentoFiscal']
  /** Baixa sem nota em vigor (T-168 parte 3); ausente = não. */
  baixaSemNota?: boolean
}

/**
 * Margem do job (T-88 A, `valoresDoJob`): líquido menos os custos com fornecedores. O imposto é o de `impostoDoJob`
 * (o padrão; zero em invoice). Nula sem a lista de custos do job
 * (ainda não lida) ou com algum custo "a informar" (P-32): o job fica fora da soma da margem e é contado.
 * `custosPorJob`: um item por custo de fornecedor, em centavos; `null` = "a informar".
 */
export function jobsParaOResumo(
  jobs: readonly JobDoAnoParaResumo[],
  contexto: {
    /** Imposto padrão de Configurações, na escala 2 (18% = 1800): o de todo job (T-168). */
    impostoPadrao: number
    custosPorJob: ReadonlyMap<string, readonly (Centavos | null)[]>
  },
): JobParaResumo[] {
  return jobs.map(({ id, documentoFiscal, baixaSemNota, ...resto }) => {
    const custos = contexto.custosPorJob.get(id)
    const margem = custos
      ? valoresDoJob({
          total: resto.valor,
          impostoPct: impostoDoJob({ padraoPct: contexto.impostoPadrao, documentoFiscal, baixaSemNota }).pct,
          custos,
        }).margem
      : null
    return { ...resto, margem }
  })
}

/**
 * Os custos de cada job lido, no que `jobsParaOResumo` pede. `origens`: os trabalhos com custo de fornecedor
 * (`contas.origens` das contas a pagar); `jobsLidos`: todos os jobs que a leitura conseguiu ler. Job lido sem trabalho
 * externo entra com lista vazia (margem = líquido); job que não foi lido não entra (margem nula e contado à parte).
 * Custo sem valor ainda = `null` (a informar); trabalho sem custo (equipe interna) não conta.
 */
export function custosPorJobDasOrigens(
  origens: readonly { jobId: string; custo: Custo }[],
  jobsLidos: Iterable<string>,
): Map<string, (Centavos | null)[]> {
  const porJob = new Map<string, (Centavos | null)[]>()
  for (const id of jobsLidos) porJob.set(id, [])
  for (const o of origens) {
    const lista = porJob.get(o.jobId)
    if (!lista || o.custo.tipo === 'nao_se_aplica') continue
    lista.push(o.custo.tipo === 'valor' ? o.custo.valor.centavos : null)
  }
  return porJob
}

/** Jobs aprovados de cada mês do ano cujos custos não foram lidos (e que por isso ficam sem margem). */
export function semCustoLidoPorMes(
  jobs: readonly JobDoAnoParaResumo[],
  custosPorJob: ReadonlyMap<string, readonly (Centavos | null)[]>,
  ano: number,
): Map<MesISO, number> {
  const porMes = new Map<MesISO, number>()
  for (const j of jobsAprovados(jobs)) {
    if (!j.dia.startsWith(`${ano}-`) || custosPorJob.has(j.id)) continue
    const mes = mesDe(j.dia)
    porMes.set(mes, (porMes.get(mes) ?? 0) + 1)
  }
  return porMes
}

/** Jobs aprovados do ano cujos custos não foram lidos. */
export function jobsSemCustoLido(
  jobs: readonly JobDoAnoParaResumo[],
  custosPorJob: ReadonlyMap<string, readonly (Centavos | null)[]>,
  ano: number,
): number {
  return [...semCustoLidoPorMes(jobs, custosPorJob, ano).values()].reduce((a, n) => a + n, 0)
}

// ---------------------------------------------------------------------------
// Textos da tela

/** "1 orçamento", "3 orçamentos" (zero no plural). */
export function textoDeQuantidade(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`
}

/** O que o campo "Meta do mês" mostra ao abrir: vazio sem meta (nunca informada ou apagada, que grava 0). */
export function textoDaMeta(meta: Centavos | null): string {
  return meta ? formatarDecimalBR(meta, 2) : ''
}

/** Os 36 meses do filtro (o ano atual e os dois anteriores), do mais novo para o mais antigo. */
export function mesesDoFiltro(hoje: DataISO): MesISO[] {
  return anosDoFiltro(hoje).flatMap((ano) => Array.from({ length: 12 }, (_, i) => somarMeses(`${ano}-12`, -i)))
}

/** Avisos da margem do ano: jobs que ficam fora da soma, e por quê. Vazio quando nada ficou de fora. */
export function notasDaMargem({ semMargem, semCustoLido }: { semMargem: number; semCustoLido: number }): string[] {
  const aInformar = Math.max(0, semMargem - semCustoLido)
  const notas: string[] = []
  if (aInformar > 0)
    notas.push(
      `${textoDeQuantidade(aInformar, 'job com custo a informar', 'jobs com custo a informar')}, fora da margem.`,
    )
  if (semCustoLido > 0)
    notas.push(
      `${textoDeQuantidade(
        semCustoLido,
        'job liberado há mais de um ano ou ilegível',
        'jobs liberados há mais de um ano ou ilegíveis',
      )}. A margem dos meses com esses jobs não aparece.`,
    )
  return notas
}
