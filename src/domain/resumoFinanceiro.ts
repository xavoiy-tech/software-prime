// "Resumo e projeção" da aba Financeiro (T-90, N-58; docs/07, docs/12 §2 "Meta mensal"). Regras puras, sem banco,
// sem tela e sem relógio: `hoje` (AAAA-MM-DD, fuso de São Paulo) sempre por parâmetro. As funções não alteram a
// entrada. Protótipo (prototipo/index.html): duMes l.766, pct l.769, vFinRes l.770-793.
//
// Tudo em reais, em centavos inteiros. Quem chama já converte o valor e a margem de cada job (`Centavos | null`);
// nulo fica fora da soma e é contado (T-90 D1). Orçamento em outra moeda entra na quantidade e fica fora da soma,
// com o aviso `notaDasOutrasMoedas` (não há cotação de orçamento), como na aba Orçamentos.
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
// - A coluna "R$" das aprovações inclui o job em outra moeda já convertido, mas o "% R$" compara só reais com reais
//   (o orçado não tem os orçamentos em outra moeda).

import { type MesISO, mesDe, somarMeses, ultimoDiaDoMes } from './calendario'
import { type Calendario, type DataISO, dataDeInstante, ehDiaUtil, somarDias, validarData } from './diasUteis'
import { type Centavos, dividirArredondando, formatarDecimalBR, lerDecimalBR, MOEDAS, type Moeda } from './dinheiro'
import type { StatusCalculado } from './orcamento/status'
import type { ValorEmReais } from './painel'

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
  /** Moeda do orçamento deste job. */
  moeda: Moeda
  /** Valor do job em reais; nulo = job em outra moeda ainda sem valor em reais. */
  valorEmReais: Centavos | null
  /** Margem em reais (T-88 A); nula = ainda não dá para calcular. */
  margemEmReais: Centavos | null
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
  valor: ValorEmReais
}

export interface Aprovado {
  quantidade: number
  centavos: Centavos
  /** Jobs em outra moeda ainda sem valor em reais: contam na quantidade, não na soma. */
  semValorEmReais: number
}

type OrcamentoDatado = OrcamentoParaResumo & { dia: DataISO }
type JobDatado = JobParaResumo & { dia: DataISO }

function orcamentosContados(orcamentos: readonly OrcamentoParaResumo[]): OrcamentoDatado[] {
  return orcamentos
    .filter((o) => o.status !== 'A completar' && !o.cancelado)
    .map((o) => ({ ...o, dia: o.recebidoEm || dataDeInstante(o.criadoEm) }))
}

function jobsAprovados(jobs: readonly JobParaResumo[]): JobDatado[] {
  return jobs
    .filter((j) => !j.aprovacaoDesfeita && !j.cancelado)
    .map((j) => ({ ...j, dia: dataDeInstante(j.aprovadoEm) }))
}

function somarOrcado(orcamentos: readonly OrcamentoDatado[]): Orcado {
  let centavos = 0
  for (const o of orcamentos) {
    if (o.moeda === 'BRL') centavos += o.total
  }
  const outrasMoedas = MOEDAS.filter((m) => m !== 'BRL' && orcamentos.some((o) => o.moeda === m))
  return { quantidade: orcamentos.length, valor: { centavos, outrasMoedas } }
}

function somarAprovado(jobs: readonly JobDatado[]): Aprovado {
  let centavos = 0
  let semValorEmReais = 0
  for (const j of jobs) {
    if (j.valorEmReais === null) semValorEmReais++
    else centavos += j.valorEmReais
  }
  return { quantidade: jobs.length, centavos, semValorEmReais }
}

/** "2 jobs em outra moeda ainda sem valor em reais"; nulo quando não há nenhum (T-90 R5). */
export function notaDosJobsSemValor(quantidade: number): string | null {
  if (quantidade === 0) return null
  return `${quantidade} ${quantidade === 1 ? 'job' : 'jobs'} em outra moeda ainda sem valor em reais`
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
  /** `pctValor`: aprovado sobre orçado, só dos orçamentos em reais. */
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
  const aprovadoEmReais = somarAprovado(jobs.filter((j) => j.moeda === 'BRL')).centavos
  let margem = 0
  let valorComMargem = 0
  let semMargem = 0
  for (const j of jobs) {
    if (j.margemEmReais === null || j.valorEmReais === null) semMargem++
    else {
      margem += j.margemEmReais
      valorComMargem += j.valorEmReais
    }
  }
  return {
    orcamentos: orcado,
    aprovacoes: {
      ...aprovado,
      pctQuantidade: percentual(aprovado.quantidade, orcado.quantidade),
      pctValor: percentual(aprovadoEmReais, orcado.valor.centavos),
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
