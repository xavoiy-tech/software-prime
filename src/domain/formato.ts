// Formatação de dinheiro e datas para a tela (docs/09, AGENTS.md regra 3).
// Dinheiro anda sempre em centavos inteiros, junto com a moeda.

export type Moeda = 'BRL' | 'USD'

const formatadores: Record<Moeda, Intl.NumberFormat> = {
  BRL: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }),
  USD: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' }),
}

/** 123456 centavos em BRL → "R$ 1.234,56" (com o espaço inseparável do Intl). */
export function formatarDinheiro(centavos: number, moeda: Moeda): string {
  if (!Number.isSafeInteger(centavos)) throw new Error(`valor em centavos precisa ser inteiro: ${centavos}`)
  return formatadores[moeda].format(centavos / 100)
}

const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 123456 → "1.234,56" (sem símbolo; usado dentro do campo de valor). */
export function formatarValor(centavos: number): string {
  if (!Number.isSafeInteger(centavos)) throw new Error(`valor em centavos precisa ser inteiro: ${centavos}`)
  return decimal.format(centavos / 100)
}

const VALOR = /^(-)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/

/**
 * Lê um valor digitado no formato brasileiro e devolve centavos.
 * Aceita "1.234,56", "1234,5", "1234", "R$ 10,00". Ponto só vale como separador de milhar.
 * Devolve null para texto vazio ou inválido (inclusive mais de 2 casas decimais).
 * Negativo só com `permitirNegativo` (ex.: ajustes); por padrão "-10" é inválido.
 * Trabalha sobre o texto: reais e centavos são lidos separadamente, sem número quebrado.
 */
export function lerValor(
  texto: string,
  { permitirNegativo = false }: { permitirNegativo?: boolean } = {},
): number | null {
  const limpo = texto.replace(/US\$|R\$/gi, '').replace(/[\s ]/g, '')
  const m = VALOR.exec(limpo)
  if (!m) return null
  if (m[1] && !permitirNegativo) return null
  const inteiro = Number(m[2].replace(/\./g, ''))
  const casas = Number((m[3] ?? '').padEnd(2, '0'))
  const centavos = inteiro * 100 + casas
  if (!Number.isSafeInteger(centavos)) return null
  return m[1] && centavos !== 0 ? -centavos : centavos
}

export interface LeituraCampoValor {
  /** Centavos lidos; null quando vazio ou inválido (a tela nunca recebe o valor anterior). */
  centavos: number | null
  /** Falso quando há texto que não é um valor: a tela não deve salvar. */
  valido: boolean
}

/** O que o campo de valor informa à tela a cada digitação. Vazio é válido (campo opcional). */
export function lerCampoValor(texto: string, opcoes?: { permitirNegativo?: boolean }): LeituraCampoValor {
  if (texto.trim() === '') return { centavos: null, valido: true }
  const centavos = lerValor(texto, opcoes)
  return { centavos, valido: centavos !== null }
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
