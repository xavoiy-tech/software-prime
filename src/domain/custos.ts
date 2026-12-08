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
import type { Moeda, Valor } from './dinheiro'
import type { ServicoItem } from './etapas'
import type { Par } from './externos'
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
