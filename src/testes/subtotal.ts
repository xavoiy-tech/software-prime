import type { Moeda } from '@/domain/dinheiro'
import type { Servico } from '@/domain/orcamento/item'
import type { LinhaDeValor, SubtotalDoItem, TipoDeLinha } from '@/domain/orcamento/subtotais'
import type { ItemComSubtotal } from '@/domain/orcamento/total'

/** Item com as linhas dadas: [tipo, centavos, posição do destino (opcional)]; o total é a soma. */
export function itemComLinhas(
  servico: Servico,
  linhas: readonly (readonly [TipoDeLinha, number, number?])[],
  moeda: Moeda = 'BRL',
): ItemComSubtotal {
  const l: LinhaDeValor[] = linhas.map(([tipo, centavos, destino]) => ({ tipo, destino: destino ?? null, centavos }))
  const subtotal: SubtotalDoItem = { moeda, total: l.reduce((a, x) => a + x.centavos, 0), linhas: l }
  return { servico, subtotal }
}
