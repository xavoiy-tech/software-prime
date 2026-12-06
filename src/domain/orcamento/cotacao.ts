/**
 * Cotação do fornecedor e interpretação (T-43, R14 a R17).
 * docs/04 "Idiomas e cotação"; docs/12 §5 bug 2; protótipo `cotCli` l. 199, `cotMsg` l. 247,
 * `prosDe`/`intTot` l. 244–245, `addInt` l. 1775, `cotPct` l. 1777.
 *
 * Valores em centavos (`Centavos`); acréscimo em percentual de escala 2 (100% = 10000), no máximo
 * 999,99%. Todas as contas passam por `dinheiro.ts`.
 *
 * Moeda diferente entre fornecedor e orçamento: o sistema NÃO converte. O valor ao cliente é
 * digitado à mão e entra como está; sem ele a linha conta zero (nulo aqui).
 */

import { aplicarPercentual, type Centavos, dividirArredondando, type Moeda } from '../dinheiro'

/** Teto do percentual da coluna `numeric(6,2)`: 999,99% na escala 2. */
const LIMITE_PERCENTUAL = 99_999

/** Um intérprete da cotação de interpretação; nulo = ainda sem valor. */
export interface InterpreteDeValor {
  valor: Centavos | null
}

/** O que a conta da cotação lê além do valor do fornecedor guardado no destino. */
export interface CotacaoDeValor {
  moedaFornecedor: Moeda
  /** Acréscimo em escala 2; nulo = padrão da configuração (`acrescimo_cotacao_pct`). */
  acrescimoPct: number | null
  /** Só na interpretação: vários intérpretes; o valor do fornecedor é a soma deles. */
  interpretes?: readonly InterpreteDeValor[]
  /** Valor ao cliente digitado à mão; só vale quando a moeda do fornecedor difere da do orçamento. */
  valorClienteManual: Centavos | null
}

function exigirCentavos(x: number, nome: string): void {
  if (!Number.isSafeInteger(x)) throw new Error(`${nome} precisa ser inteiro: ${x}`)
  if (x < 0) throw new Error(`${nome} não pode ser negativo: ${x}`)
}

/**
 * Acréscimo válido: inteiro de escala 2, de 0 a 999,99% (docs/14: `numeric(6,2)`, "de 0 a 999,99").
 * Desconto (negativo) é recusado até a Fernanda decidir (pergunta 7 da T-43).
 */
export function exigirPercentual(pct: number): void {
  if (!Number.isSafeInteger(pct)) throw new Error(`percentual precisa ser inteiro: ${pct}`)
  if (pct < 0) throw new Error(`percentual não pode ser negativo: ${pct}`)
  if (pct > LIMITE_PERCENTUAL) throw new Error(`percentual acima de 999,99%: ${pct}`)
}

/**
 * R16 (`addInt` l. 1775): soma dos valores dos intérpretes. Algum sem valor, ou nenhum
 * intérprete, = nulo (a cotação ainda não está completa e conta zero).
 */
export function totalDosInterpretes(interpretes: readonly InterpreteDeValor[]): Centavos | null {
  if (!interpretes.length) return null
  let total = 0
  for (const p of interpretes) {
    if (p.valor === null) return null
    exigirCentavos(p.valor, 'valor do intérprete')
    total += p.valor
  }
  if (!Number.isSafeInteger(total)) throw new Error(`resultado fora do limite seguro: ${total}`)
  return total
}

/**
 * R14, R17: valor ao cliente da cotação, em centavos; nulo = sem valor (conta zero).
 * Mesma moeda: valor do fornecedor × (1 + acréscimo%), arredondado uma vez (meio para cima).
 * Moeda diferente: só vale o valor digitado à mão.
 */
export function valorAoCliente(
  fornecedor: Centavos | null,
  cotacao: Pick<CotacaoDeValor, 'moedaFornecedor' | 'acrescimoPct' | 'valorClienteManual'>,
  moedaDoOrcamento: Moeda,
  acrescimoPadraoPct: number,
): Centavos | null {
  if (cotacao.moedaFornecedor !== moedaDoOrcamento) {
    if (cotacao.valorClienteManual === null) return null
    exigirCentavos(cotacao.valorClienteManual, 'valor ao cliente')
    return cotacao.valorClienteManual
  }
  if (fornecedor === null) return null
  exigirCentavos(fornecedor, 'valor do fornecedor')
  const pct = cotacao.acrescimoPct ?? acrescimoPadraoPct
  exigirPercentual(pct)
  return fornecedor + aplicarPercentual(fornecedor, pct)
}

/** R14: "nosso valor em cima" = valor ao cliente − valor do fornecedor. Nulo se faltar um dos dois. */
export function nossoValorEmCima(fornecedor: Centavos | null, aoCliente: Centavos | null): Centavos | null {
  if (fornecedor === null || aoCliente === null) return null
  return aoCliente - fornecedor
}

/**
 * R15: o cliente digitou o valor final; o acréscimo é recalculado, em percentual de 2 casas:
 * (final − fornecedor) ÷ fornecedor. Fornecedor vazio ou zero = nulo. Acima de 999,99% é recusado.
 * Valor final menor que o do fornecedor daria percentual negativo (desconto): recusado.
 * Efeito conhecido: R$ 300,00 e final R$ 1.000,00 viram 233,33%, e o valor recalculado fica
 * R$ 999,99 (o protótipo faz igual; pergunta 3 da T-43).
 */
export function acrescimoPeloValorFinal(fornecedor: Centavos | null, final: Centavos): number | null {
  exigirCentavos(final, 'valor final')
  if (fornecedor === null || fornecedor === 0) return null
  exigirCentavos(fornecedor, 'valor do fornecedor')
  const pct = dividirArredondando((final - fornecedor) * 10_000, fornecedor)
  exigirPercentual(pct)
  return pct
}
