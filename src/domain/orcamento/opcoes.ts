/**
 * Opções do orçamento e total final (T-44, R6, R8, R9 a R11).
 * Protótipo `opcOn` l. 511, `optList` l. 512, `total` l. 513, `opcsHtml` l. 510; docs/12 §2 "Opções".
 *
 * Com opções ativas (marcado e com 2 ou mais opções), cada opção (`gruposDasOpcoes`, T-196: as etapas da versão
 * dupla e os idiomas do mesmo arquivo juntos) é calculada como um orçamento separado, com os mesmos parâmetros de
 * urgência, mínimo e desconto, e o total digitado ignorado. O total do orçamento é o menor delas.
 *
 * Os `SubtotalDoItem` vêm de UMA chamada a `subtotaisDosItens` para a lista inteira: a herança do
 * "+ idioma" e o "mesmo arquivo" já estão resolvidos; aqui só se separa por opção.
 */

import type { Centavos, Moeda } from '../dinheiro'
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
  /** As posições dos itens de cada opção (`gruposDasOpcoes`). Ausente = nenhum item ligado: cada um é uma opção. */
  grupos?: readonly (readonly number[])[]
  valorPorArquivo: boolean
}

export interface OpcaoCalculada {
  /** Posição da opção (`gruposDasOpcoes`). */
  indice: number
  bloco: TotalDoBloco
  /** A tela mostra "de X, com desconto" quando o bruto é maior que o total (`opcsHtml`). */
  comDesconto: boolean
}

export interface TotalDoOrcamento {
  moeda: Moeda
  /** Um bloco sem opções; um por opção com opções (na ordem das opções). */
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
 * R9: separa os itens por opção, sem recalcular nada. Sem opções ativas (desmarcado ou com uma opção
 * só) devolve um único grupo com a lista inteira.
 */
export function opcoesDoOrcamento(
  comOpcoes: boolean,
  itens: readonly ItemComSubtotal[],
  grupos: ParametrosDoTotal['grupos'] = itens.map((_, n) => [n]),
): ItemComSubtotal[][] {
  return comOpcoes && grupos.length > 1 ? grupos.map((g) => g.map((n) => itens[n])) : [[...itens]]
}

/**
 * R9 e R10: total de cada opção, com os mesmos parâmetros (o total digitado nunca entra). A urgência, o mínimo e o
 * desconto valem uma vez por opção, sobre a soma das partes dela (T-196 D6).
 */
export function totaisDasOpcoes(
  itens: readonly ItemComSubtotal[],
  p: Pick<ParametrosDoTotal, keyof ParametrosDoBloco | 'grupos'>,
): OpcaoCalculada[] {
  return opcoesDoOrcamento(true, itens, p.grupos).map((doGrupo, indice) => {
    const bloco = totalDoBloco(doGrupo, p)
    return { indice, bloco, comDesconto: bloco.bruto > bloco.calculado }
  })
}

/**
 * R6, R8 a R11: o valor final do orçamento. Com opções ativas o total é o menor das opções (uma
 * opção ainda sem valor conta zero e puxa o menor para zero); o digitado é ignorado. Sem opções,
 * vale o digitado, se houver e se puder (R17), senão o calculado.
 */
export function totalDoOrcamento(itens: readonly ItemComSubtotal[], p: ParametrosDoTotal): TotalDoOrcamento {
  const grupos = opcoesDoOrcamento(p.comOpcoes, itens, p.grupos)
  const podeDigitar = podeDigitarTotal(grupos.length > 1, p.valorPorArquivo)
  const blocos = grupos.map((g) => totalDoBloco(g, p))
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
