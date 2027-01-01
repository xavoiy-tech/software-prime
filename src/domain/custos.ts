/**
 * Custo do fornecedor externo por parte do job (T-85, parte A). Funções puras, sem banco e sem tela.
 *
 * Regras: gestao/tarefas/T-85.md (R1 a R12, D1, D2) e a decisão D-07 (gestao/tarefas/T-32.md; docs/14 §18.1.1).
 * - Só executor externo tem custo; cada parte tem o seu.
 * - Custo pago está congelado: vale o que foi gravado, mesmo que a regra ou o executor mudem.
 * - Sem pagamento, a ordem é: informado à mão → correção (zero) → assinatura do próprio tradutor (zero) →
 *   valor da cotação → regra de cobrança.
 * - O custo calculado não é gravado: é refeito aqui a cada leitura.
 * Moeda sempre junto do valor (docs/12 §5 bug 2).
 */

import type { DataISO } from './diasUteis'
import { type Centavos, lerDecimalBR, type Moeda, type Valor, ValorInvalido } from './dinheiro'
import type { Perfil } from './equipe'
import type { ServicoItem } from './etapas'
import type { Par } from './externos'
import { formatarDinheiro } from './formato'
import type { OrigemEtapa } from './job/leitura'
import { custoPorRegra, direcaoDoPar, escolherRegra, type RegraCobranca } from './regrasCobranca'

export interface ParteParaCusto {
  parteId: string
  /** `job_etapas.etapa_cod` (TRD, REV, ASS…). */
  etapaCod: string
  itemId: string | null
  /** Serviço do item: na revisão e na transcrição a cotação vale para a REV. */
  servico: ServicoItem
  destinoId: string | null
  origemEtapa: OrigemEtapa
  executorId: string | null
  /** `pessoas.tipo = 'EXT'`. */
  executorExterno: boolean
  /** Dia da conclusão da parte; nulo = ainda não concluída. */
  concluidaEm: DataISO | null
  palavrasContadas: number | null
  palavrasPrevistas: number | null
  /** Páginas de cada documento (só a regra por página usa). */
  documentos: readonly number[]
  /** Entrega física (só a regra por página usa). */
  fisico: boolean
  /** Par de idiomas da etapa; nulo = sem par (conta como tradução, como o protótipo). */
  par: Par | null
}

export interface CotacaoDoDestino {
  destinoId: string
  fornecedorId: string
  valor: Valor
}

/** Linha de `custos`: só existe quando alguém informou o valor ou quando houve pagamento. */
export interface CustoGravado {
  fornecedorId: string
  valorManual: Valor | null
  /** Há pagamento em vigor (estornado não conta). */
  pago: boolean
  valorFinal: Valor
}

export type OrigemDoCusto = 'pago' | 'manual' | 'cotacao' | 'regra' | 'correcao' | 'assinatura'
export type MotivoSemValor = 'regra_manual' | 'sem_regra' | 'sem_dados' | 'cotacao_dividida'

export type Custo =
  | { tipo: 'valor'; valor: Valor; origem: OrigemDoCusto; regraId?: string }
  | { tipo: 'sem_valor'; motivo: MotivoSemValor }
  | { tipo: 'nao_se_aplica' }

export interface ContextoDoCusto {
  /** Regras de cobrança do executor atual da parte. */
  regrasDoFornecedor: readonly RegraCobranca[]
  /** Cotação do destino da etapa; nulo = destino sem cotação ou cotação sem valor. */
  cotacao: CotacaoDoDestino | null
  /** Partes da mesma etapa (com ou sem a própria). */
  partesDaEtapa: readonly Pick<ParteParaCusto, 'parteId'>[]
  /** Partes de todas as etapas do job, para a assinatura. */
  partesDoJob: readonly Pick<ParteParaCusto, 'parteId' | 'etapaCod' | 'itemId' | 'executorId'>[]
  gravado: CustoGravado | null
  /** Data da previsão para parte ainda não concluída. */
  hoje: DataISO
}

const NAO_SE_APLICA: Custo = { tipo: 'nao_se_aplica' }

/** Moeda do custo zero (correção e assinatura), que não vem de regra nem de cotação. */
const MOEDA_DO_ZERO: Moeda = 'BRL'

const semValor = (motivo: MotivoSemValor): Custo => ({ tipo: 'sem_valor', motivo })

const zero = (origem: 'correcao' | 'assinatura'): Custo => ({
  tipo: 'valor',
  valor: { centavos: 0, moeda: MOEDA_DO_ZERO },
  origem,
})

/** O valor informado à mão só vale para o fornecedor para quem foi informado (D2). */
function manualDoFornecedor(gravado: CustoGravado | null, fornecedorId: string): Custo | null {
  if (!gravado?.valorManual || gravado.fornecedorId !== fornecedorId) return null
  return { tipo: 'valor', valor: gravado.valorManual, origem: 'manual' }
}

/** A cotação paga a tradução; na revisão e na transcrição, a REV (D-07). */
function etapaPagaPelaCotacao(parte: ParteParaCusto): boolean {
  if (parte.etapaCod === 'TRD') return true
  return parte.etapaCod === 'REV' && (parte.servico === 'revisao' || parte.servico === 'transcricao')
}

/** O mesmo executor fez a tradução do mesmo item (R6; docs/12 §5 bug 6). */
function traduziuOItem(parte: ParteParaCusto, partesDoJob: ContextoDoCusto['partesDoJob']): boolean {
  return (
    parte.itemId !== null &&
    partesDoJob.some(
      (o) =>
        o.parteId !== parte.parteId &&
        o.etapaCod === 'TRD' &&
        o.itemId === parte.itemId &&
        o.executorId === parte.executorId,
    )
  )
}

function custoPelaRegra(parte: ParteParaCusto, ctx: ContextoDoCusto): Custo {
  const direcao = parte.par ? direcaoDoPar(parte.par.origem, parte.par.destino) : 'traducao'
  const regra = escolherRegra(ctx.regrasDoFornecedor, parte.etapaCod, direcao, parte.concluidaEm ?? ctx.hoje)
  if (!regra) return semValor('sem_regra')

  const palavras = parte.palavrasContadas ?? parte.palavrasPrevistas
  if (palavras === null && (regra.unidade === 'lauda' || regra.unidade === 'palavra')) return semValor('sem_dados')

  const r = custoPorRegra(regra, { palavras: palavras ?? 0, documentos: parte.documentos, fisico: parte.fisico })
  if (r.tipo === 'manual') return semValor('regra_manual')
  if (r.tipo === 'sem_dados') return semValor('sem_dados')
  return { tipo: 'valor', valor: { centavos: r.centavos, moeda: r.moeda }, origem: 'regra', regraId: regra.id }
}

/** Quanto se paga ao fornecedor por esta parte. */
export function custoDaParte(parte: ParteParaCusto, ctx: ContextoDoCusto): Custo {
  if (ctx.gravado?.pago) return { tipo: 'valor', valor: ctx.gravado.valorFinal, origem: 'pago' }
  if (parte.executorId === null || !parte.executorExterno) return NAO_SE_APLICA

  const manual = manualDoFornecedor(ctx.gravado, parte.executorId)
  if (manual) return manual
  if (parte.origemEtapa === 'correcao' || parte.origemEtapa === 'rodada') return zero('correcao')
  if (parte.etapaCod === 'ASS' && traduziuOItem(parte, ctx.partesDoJob)) return zero('assinatura')

  const { cotacao } = ctx
  if (
    cotacao &&
    cotacao.destinoId === parte.destinoId &&
    cotacao.fornecedorId === parte.executorId &&
    etapaPagaPelaCotacao(parte)
  ) {
    // A cotação é do destino inteiro: com a etapa dividida, a coordenação informa à mão (D1).
    if (ctx.partesDaEtapa.some((o) => o.parteId !== parte.parteId)) return semValor('cotacao_dividida')
    return { tipo: 'valor', valor: cotacao.valor, origem: 'cotacao' }
  }

  return custoPelaRegra(parte, ctx)
}

export interface RealizadoParaCusto {
  /** Job marcado como "Realizado" (T-84). */
  prontoMarcado: boolean
  /** Valor do orçamento: do intérprete ou da cotação do destino; nulo = sem valor. */
  valor: Valor | null
  /** Fornecedor externo; nulo quando não há fornecedor ou é da equipe. */
  fornecedorId: string | null
  gravado: CustoGravado | null
}

/** Interpretação e apostilamento não têm etapas: o custo nasce com o "Realizado" (R7). */
export function custoDoRealizado({ prontoMarcado, valor, fornecedorId, gravado }: RealizadoParaCusto): Custo {
  if (gravado?.pago) return { tipo: 'valor', valor: gravado.valorFinal, origem: 'pago' }
  if (!prontoMarcado || fornecedorId === null) return NAO_SE_APLICA
  const manual = manualDoFornecedor(gravado, fornecedorId)
  if (manual) return manual
  return valor ? { tipo: 'valor', valor, origem: 'cotacao' } : semValor('sem_dados')
}

/**
 * T-198 (30/12: "às vezes uma parte antes e o resto depois"). O que falta pagar de um serviço que já teve adiantamento. O
 * custo do serviço não muda: `adiantado` é a soma dos adiantamentos em vigor (o estornado não conta).
 */
export interface FaltaPagar {
  /** Nunca negativo; zero no pago; nulo = o serviço ainda não tem valor. */
  falta: Centavos | null
  /** Quanto o adiantado passou do valor (o valor diminuiu depois). Só avisa: nada volta sozinho. */
  aMais: Centavos
}

export function faltaPagar(custo: Custo, adiantado: Centavos = 0): FaltaPagar {
  if (custo.tipo === 'sem_valor') return { falta: null, aMais: 0 }
  if (custo.tipo === 'nao_se_aplica' || custo.origem === 'pago') return { falta: 0, aMais: 0 }
  const { centavos } = custo.valor
  return { falta: Math.max(0, centavos - adiantado), aMais: Math.max(0, adiantado - centavos) }
}

/**
 * O que a tela escreve embaixo do custo de um serviço com adiantamento: "Adiantado R$ 500,00 · falta R$ 500,00" ou
 * "Adiantado a mais: R$ 100,00". Vazio sem adiantamento e no já pago (o resto também saiu). `nadaMaisDevido`: o job foi
 * cancelado antes de a parte começar; nada mais se paga, e só aparece o que foi adiantado.
 */
export function textoDoAdiantado(custo: Custo, adiantado: Centavos = 0, nadaMaisDevido = false): string {
  if (adiantado <= 0 || (custo.tipo === 'valor' && custo.origem === 'pago')) return ''
  const texto = `Adiantado ${formatarDinheiro(adiantado, 'BRL')}`
  if (nadaMaisDevido) return texto
  const { falta, aMais } = faltaPagar(custo, adiantado)
  if (aMais > 0) return `Adiantado a mais: ${formatarDinheiro(aMais, 'BRL')}`
  return falta === null ? texto : `${texto} · falta ${formatarDinheiro(falta, 'BRL')}`
}

export type SituacaoDoCusto = 'em produção' | 'a informar' | 'a pagar' | 'pago'

/**
 * Situação do custo na tela. Nulo = nada a mostrar: não há custo de fornecedor, ou o trabalho terminou com
 * custo zero, que não entra no "A pagar" (T-83 R14). `concluida` = parte concluída ou job "Realizado". Terminado e sem
 * nada a pagar porque o adiantamento cobriu tudo (T-198) = pago.
 */
export function situacaoDoCusto({
  concluida,
  pago,
  custo,
  adiantado = 0,
}: {
  concluida: boolean
  pago: boolean
  custo: Custo
  adiantado?: Centavos
}): SituacaoDoCusto | null {
  if (pago) return 'pago'
  if (custo.tipo === 'nao_se_aplica') return null
  if (!concluida) return 'em produção'
  if (custo.tipo === 'sem_valor') return 'a informar'
  if (faltaPagar(custo, adiantado).falta !== 0) return 'a pagar'
  return adiantado > 0 ? 'pago' : null
}

export const MSG_CUSTO_MAIOR_OU_IGUAL_A_ZERO = 'Informe um valor maior ou igual a zero.'

export type LeituraCustoManual = { ok: true; centavos: Centavos } | { ok: false; mensagem: string }

/** Lê o custo digitado ("1.234,56" → 123456). Zero vale; vazio e negativo são recusados (R9). */
export function lerCustoManual(texto: string): LeituraCustoManual {
  let centavos: Centavos | null
  try {
    centavos = lerDecimalBR(texto, 2, { permitirNegativo: true })
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    return { ok: false, mensagem: e.message }
  }
  if (centavos === null || centavos < 0) return { ok: false, mensagem: MSG_CUSTO_MAIOR_OU_IGUAL_A_ZERO }
  return { ok: true, centavos }
}

export const PERFIS_DO_CUSTO: readonly Perfil[] = ['coordenacao', 'financeiro']

/** Quem informa ou corrige o custo (R9; docs/14 §3.1). A garantia é o banco. */
export function podeInformarCusto(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DO_CUSTO.includes(perfil)
}
