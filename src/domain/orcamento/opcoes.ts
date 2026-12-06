/**
 * Opções do orçamento e total final (T-44, R6, R8, R9 a R11).
 * Protótipo `opcOn` l. 511, `optList` l. 512, `total` l. 513, `opcsHtml` l. 510; docs/12 §2 "Opções".
 *
 * Com opções ativas (`opcoesAtivas`: marcado e com 2 ou mais itens), cada item é uma opção (padrão do
 * protótipo, pergunta 3 da T-44) e é calculada como um orçamento separado, com os mesmos parâmetros
 * de urgência, mínimo e desconto, e o total digitado ignorado. O total do orçamento é o menor delas.
 *
 * Os `SubtotalDoItem` vêm de UMA chamada a `subtotaisDosItens` para a lista inteira: a herança do
 * "+ idioma" e o "mesmo arquivo" já estão resolvidos; aqui só se separa por opção.
 */

import type { Centavos, Moeda } from '../dinheiro'
import { opcoesAtivas } from './item'
import {
  type AjusteManual,
  ajusteManual,
  type DescontoOuBV,
  type ItemComSubtotal,
  type ParametrosDoBloco,
  podeDigitarTotal,
  type TotalDoBloco,
  totalDoBloco,
  type ValorDoBV,
  valorDoBV,
} from './total'

export interface ParametrosDoTotal extends ParametrosDoBloco {
  bv: DescontoOuBV | null
  /** Total digitado à mão (R6). Ignorado com opções ou com valor por arquivo. */
  totalManual: Centavos | null
  comOpcoes: boolean
  valorPorArquivo: boolean
}

export interface OpcaoCalculada {
  /** Posição do item na lista (a opção é o item). */
  indice: number
  bloco: TotalDoBloco
  /** A tela mostra "de X, com desconto" quando o bruto é maior que o total (`opcsHtml`). */
  comDesconto: boolean
}

export interface TotalDoOrcamento {
  moeda: Moeda
  /** Um bloco sem opções; um por opção com opções (na ordem dos itens). */
  blocos: TotalDoBloco[]
  /** Com opções, o menor das opções; sem, o calculado do bloco. Mesmo nome de `ValoresCalculados`. */
  totalCalculado: Centavos
  /** Valor final do orçamento. Mesmo nome de `ValoresCalculados`. */
  total: Centavos
  /** Total digitado vale (R6) e a diferença para o calculado; nulo quando não vale. */
  ajusteManual: AjusteManual | null
  /** R17: a tela pode oferecer o campo "total digitado". */
  podeDigitarTotal: boolean
  /** R8: B.V. sobre o total final e o líquido da empresa. */
  bv: ValorDoBV
}

/**
 * R9: separa os itens por opção, sem recalcular nada. Sem opções ativas (desmarcado ou com um item
 * só) devolve um único grupo com a lista inteira.
 */
export function opcoesDoOrcamento(comOpcoes: boolean, itens: readonly ItemComSubtotal[]): ItemComSubtotal[][] {
  return opcoesAtivas(comOpcoes, itens) ? itens.map((i) => [i]) : [[...itens]]
}

/** R9 e R10: total de cada opção, com os mesmos parâmetros (o total digitado nunca entra). */
export function totaisDasOpcoes(
  itens: readonly ItemComSubtotal[],
  p: Pick<ParametrosDoTotal, keyof ParametrosDoBloco>,
): OpcaoCalculada[] {
  return itens.map((item, indice) => {
    const bloco = totalDoBloco([item], p)
    return { indice, bloco, comDesconto: bloco.bruto > bloco.calculado }
  })
}

/**
 * R6, R8 a R11: o valor final do orçamento. Com opções ativas o total é o menor das opções (uma
 * opção ainda sem valor conta zero e puxa o menor para zero); o digitado é ignorado. Sem opções,
 * vale o digitado, se houver e se puder (R17), senão o calculado.
 */
export function totalDoOrcamento(itens: readonly ItemComSubtotal[], p: ParametrosDoTotal): TotalDoOrcamento {
  const podeDigitar = podeDigitarTotal(p.comOpcoes, itens, p.valorPorArquivo)
  const blocos = opcoesAtivas(p.comOpcoes, itens)
    ? totaisDasOpcoes(itens, p).map((o) => o.bloco)
    : [totalDoBloco(itens, p)]
  const totalCalculado = Math.min(...blocos.map((b) => b.calculado))

  let manual: AjusteManual | null = null
  let total = totalCalculado
  if (podeDigitar && p.totalManual !== null) {
    manual = ajusteManual(totalCalculado, p.totalManual)
    total = p.totalManual
  }
  return {
    moeda: p.moeda,
    blocos,
    totalCalculado,
    total,
    ajusteManual: manual,
    podeDigitarTotal: podeDigitar,
    bv: valorDoBV(total, p.bv),
  }
}
