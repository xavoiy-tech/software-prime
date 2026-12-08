/**
 * Câmbio do financeiro (T-83, parte A1). Funções puras, sem banco e sem tela.
 *
 * Regras (gestao/tarefas/T-83.md R3, R4, D2; docs/07 "Decisões da 1ª rodada"; docs/14 §17.2):
 * - A cotação é a do dia em que o dinheiro entrou (ou saiu, no pagamento a fornecedor) e fica na própria linha do
 *   lançamento: reais por 1 unidade da moeda, com 4 casas como a PTAX (banco: `cotacao numeric(10,4)`).
 * - Margem e totais do mês são em reais. Lançamento em reais não tem cotação nem valor em reais à parte.
 * - Lançamento em outra moeda guarda o valor em reais (`valor_brl numeric(14,2)`); quando há cotação, o banco confere
 *   `valor_brl = round(valor * cotacao, 2)`. Aqui a conversão arredonda igual: meio centavo para cima.
 * - Sem valor em reais e sem cotação, o lançamento fica fora das somas em reais (e é contado, para a tela avisar).
 *
 * Moedas nunca se somam entre si (docs/12 §5 bug 2): a única ponte entre elas é a conversão para reais daqui.
 */

import {
  type Centavos,
  type Dezmilesimos,
  dividirArredondando,
  lerDecimalBR,
  type Moeda,
  type Valor,
  ValorInvalido,
} from './dinheiro'

/** Cotação em numeric(10,4): no máximo 999.999,9999 (abaixo de 10^10 na escala 4). */
const LIMITE_COTACAO = 10_000_000_000

/** Escala 4: 1,0000 = 10000. */
const FATOR_COTACAO = 10_000

export const MSG_INFORME_A_COTACAO = 'Informe a cotação.'

export type LeituraCotacao = { ok: true; cotacao: Dezmilesimos } | { ok: false; mensagem: string }

/**
 * Lê a cotação digitada ("5,2" → 52000; "5,1234" → 51234). Vazio, zero e negativa: "Informe a cotação.".
 * Mais de 4 casas é recusado (o banco não guardaria a casa extra).
 */
export function lerCotacao(texto: string): LeituraCotacao {
  let cotacao: Dezmilesimos | null
  try {
    cotacao = lerDecimalBR(texto, 4, { permitirNegativo: true })
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    if (e.motivo === 'casas') return { ok: false, mensagem: 'Use no máximo 4 casas decimais' }
    if (e.motivo === 'grande') return { ok: false, mensagem: 'Cotação grande demais' }
    return { ok: false, mensagem: 'Cotação inválida' }
  }
  if (cotacao === null || cotacao <= 0) return { ok: false, mensagem: MSG_INFORME_A_COTACAO }
  if (cotacao >= LIMITE_COTACAO) return { ok: false, mensagem: 'Cotação grande demais' }
  return { ok: true, cotacao }
}

function exigirCotacaoValida(cotacao: Dezmilesimos): void {
  if (!Number.isSafeInteger(cotacao)) throw new Error(`cotação precisa ser inteira na escala 4: ${cotacao}`)
  if (cotacao <= 0) throw new Error(MSG_INFORME_A_COTACAO)
  if (cotacao >= LIMITE_COTACAO) throw new Error(`cotação acima do limite da coluna: ${cotacao}`)
}

/**
 * Valor → centavos em reais.
 * - Em reais: devolve o próprio valor; cotação informada é erro (lançamento em reais não tem cotação).
 * - Em outra moeda: exige cotação positiva; valor × cotação, arredondando o meio centavo para cima
 *   (US$ 1,00 × 5,0050 = R$ 5,01), igual ao `round(valor * cotacao, 2)` do Postgres.
 * Valor negativo é erro: os lançamentos são sempre maiores ou iguais a zero, e para negativos o Postgres arredonda
 * o meio para longe do zero, o que daria diferença.
 */
export function paraReais(valor: Valor, cotacao: Dezmilesimos | null): Centavos {
  if (!Number.isSafeInteger(valor.centavos)) throw new Error(`centavos precisa ser inteiro: ${valor.centavos}`)
  if (valor.centavos < 0) throw new Error(`valor não pode ser negativo: ${valor.centavos}`)
  if (valor.moeda === 'BRL') {
    if (cotacao !== null) throw new Error('Lançamento em reais não tem cotação.')
    return valor.centavos
  }
  if (cotacao === null) throw new Error(MSG_INFORME_A_COTACAO)
  exigirCotacaoValida(cotacao)
  const produto = valor.centavos * cotacao
  if (!Number.isSafeInteger(produto)) throw new Error(`resultado fora do limite seguro: ${produto}`)
  // Produto seguro (abaixo de 2^53) dá no máximo ~9 × 10^11 centavos: cabe em `valor_brl numeric(14,2)`.
  return dividirArredondando(produto, FATOR_COTACAO)
}

/** Linha de dinheiro como vem do banco (recebimento ou pagamento a fornecedor), já nas escalas inteiras. */
export interface LancamentoEmMoeda {
  valor: Centavos
  moeda: Moeda
  /** Reais por 1 unidade da moeda (escala 4); nulo em reais ou quando não foi informada. */
  cotacao: Dezmilesimos | null
  /** Valor em reais gravado; nulo em reais ou quando ainda não se sabe. */
  valorBrl: Centavos | null
}

/**
 * Valor em reais de um lançamento. Em reais é o próprio valor (cotação ou valor em reais à parte é erro). Em outra
 * moeda vale o `valorBrl` gravado; sem ele, a conversão pela cotação; sem os dois, `null` ("sem valor em reais").
 */
export function valorEmReais(l: LancamentoEmMoeda): Centavos | null {
  if (l.moeda === 'BRL') {
    if (l.valorBrl !== null) throw new Error('Lançamento em reais não tem valor em reais à parte.')
    return paraReais({ centavos: l.valor, moeda: l.moeda }, l.cotacao)
  }
  if (l.valorBrl !== null) {
    if (!Number.isSafeInteger(l.valorBrl) || l.valorBrl < 0) throw new Error(`valor em reais inválido: ${l.valorBrl}`)
    return l.valorBrl
  }
  if (l.cotacao === null) return null
  return paraReais({ centavos: l.valor, moeda: l.moeda }, l.cotacao)
}

export interface SomaEmReais {
  /** Sempre em reais. */
  total: Valor
  /** Quantos lançamentos ficaram fora da soma por não terem valor em reais. */
  semValorEmReais: number
}

/** Soma em reais os lançamentos que têm valor em reais e conta os que ficaram de fora. Lista vazia → R$ 0,00. */
export function somarEmReais(lancamentos: readonly LancamentoEmMoeda[]): SomaEmReais {
  let total = 0
  let semValorEmReais = 0
  for (const l of lancamentos) {
    const reais = valorEmReais(l)
    if (reais === null) {
      semValorEmReais++
      continue
    }
    total += reais
    if (!Number.isSafeInteger(total)) throw new Error(`resultado fora do limite seguro: ${total}`)
  }
  return { total: { centavos: total, moeda: 'BRL' }, semValorEmReais }
}
