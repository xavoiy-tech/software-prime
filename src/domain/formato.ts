// Formatação de dinheiro e datas para a tela (docs/09, AGENTS.md regra 3).
// Dinheiro anda sempre em centavos inteiros, junto com a moeda; as regras ficam em dinheiro.ts.

import {
  type Centavos,
  type Dezmilesimos,
  formatarDecimalBR,
  lerDecimalBR,
  type Moeda,
  simboloMoeda,
  ValorInvalido,
} from './dinheiro'

export type { Moeda } from './dinheiro'

/** 123456 centavos em BRL → "R$ 1.234,56" (com o espaço inseparável, como o Intl). */
export function formatarDinheiro(centavos: number, moeda: Moeda): string {
  if (!Number.isSafeInteger(centavos)) throw new Error(`valor em centavos precisa ser inteiro: ${centavos}`)
  return `${centavos < 0 ? '-' : ''}${simboloMoeda(moeda)} ${formatarDecimalBR(Math.abs(centavos), 2)}`
}

/** 123456 → "1.234,56" (sem símbolo; usado dentro do campo de valor). */
export function formatarValor(centavos: number): string {
  if (!Number.isSafeInteger(centavos)) throw new Error(`valor em centavos precisa ser inteiro: ${centavos}`)
  return formatarDecimalBR(centavos, 2)
}

/**
 * Lê um valor digitado no formato brasileiro e devolve centavos.
 * Aceita "1.234,56", "1234,5", "1234", "R$ 10,00". Ponto só vale como separador de milhar.
 * Devolve null para texto vazio ou inválido (inclusive mais de 2 casas decimais).
 * Negativo só com `permitirNegativo` (ex.: ajustes); por padrão "-10" é inválido.
 * A leitura fica em `lerDecimalBR` (dinheiro.ts), sem número quebrado.
 */
export function lerValor(texto: string, opcoes?: { permitirNegativo?: boolean }): number | null {
  try {
    return lerDecimalBR(texto, 2, opcoes)
  } catch (e) {
    if (e instanceof ValorInvalido) return null
    throw e
  }
}

export interface LeituraCampoValor {
  /** Centavos lidos; null quando vazio ou inválido (a tela nunca recebe o valor anterior). */
  centavos: Centavos | null
  /** Falso quando há texto que não é um valor: a tela não deve salvar. */
  valido: boolean
}

/** O que o campo de valor (2 casas) informa à tela a cada digitação. Vazio é válido (campo opcional). */
export function lerCampoValor(texto: string, opcoes?: { permitirNegativo?: boolean }): LeituraCampoValor {
  if (texto.trim() === '') return { centavos: null, valido: true }
  const centavos = lerValor(texto, opcoes)
  return { centavos, valido: centavos !== null }
}

export interface LeituraCampoPreco {
  /** Preço unitário em dezmilésimos (escala 4: R$ 0,085 = 850), NÃO centavos; null quando vazio ou inválido. */
  dezmilesimos: Dezmilesimos | null
  /** Falso quando há texto que não é um valor: a tela não deve salvar. */
  valido: boolean
  /** Aviso para a tela quando inválido (ex.: "Use no máximo 4 casas decimais"). */
  erro: string | null
}

/** Campo de preço unitário (por palavra, lauda, página), com até 4 casas. Vazio é válido. */
export function lerCampoPrecoUnitario(texto: string): LeituraCampoPreco {
  try {
    return { dezmilesimos: lerDecimalBR(texto, 4), valido: true, erro: null }
  } catch (e) {
    if (e instanceof ValorInvalido) return { dezmilesimos: null, valido: false, erro: e.message }
    throw e
  }
}

const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})/

/** "2026-12-05" (ou com hora) → "05/12/2026"; vazio ou inválido → "—". */
export function formatarData(iso: string | null | undefined): string {
  const m = DATA_ISO.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'
}

/** "2026-12-05" → "05/12"; vazio ou inválido → "—". */
export function formatarDataCurta(iso: string | null | undefined): string {
  const m = DATA_ISO.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}` : '—'
}
