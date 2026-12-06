// Numeração de orçamentos e jobs (T-42, N-10).
// Regras: docs/04 "Numeração", docs/02 "Job", docs/14 §4.19 e §12; protótipo novoNumero l. 879,
// proxOrc l. 883, lbl l. 412, salvaNum l. 1833.
// O número de verdade é sempre o que o banco entrega (proximo_numero). Estas funções só servem à
// tela: mostrar o próximo número previsto, ler o ajuste do último número e montar a identificação.

/** Maior valor aceito para o último número: o banco usa integer e o próximo (último + 1) tem de caber. */
export const ULTIMO_NUMERO_MAXIMO = 2_147_483_646

/**
 * Próximo número que o banco entregaria: o menor número livre entre 1 e o último usado; sem livre,
 * último + 1. Livres acima do último, zero, negativos e repetidos não contam (protótipo l. 879).
 */
export function proximoNumeroPrevisto(ultimo: number, livres: readonly number[]): number {
  let menor: number | null = null
  for (const n of livres) {
    if (!Number.isInteger(n) || n <= 0 || n > ultimo) continue
    if (menor === null || n < menor) menor = n
  }
  return menor ?? ultimo + 1
}

export type LeituraUltimoNumero = { ok: true; valor: number } | { ok: false; erro: string }

const SO_DIGITOS = /^\d+$/
const COM_MILHAR = /^\d{1,3}(\.\d{3})+$/

/**
 * Lê o último número digitado no ajuste: inteiro ≥ 0, com ou sem ponto de milhar ("34.395").
 * Recusa vazio, negativo, decimal, letras e valor grande demais para o banco.
 */
export function lerUltimoNumero(texto: string): LeituraUltimoNumero {
  const t = texto.trim()
  if (t === '') return { ok: false, erro: 'Informe o último número usado.' }
  if (t.startsWith('-')) return { ok: false, erro: 'O número não pode ser negativo.' }
  if (!SO_DIGITOS.test(t) && !COM_MILHAR.test(t)) return { ok: false, erro: 'Informe um número inteiro.' }
  const digitos = t.replaceAll('.', '')
  // Compara pelo tamanho antes de converter, para não perder precisão em números enormes.
  const semZeros = digitos.replace(/^0+(?=\d)/, '')
  if (semZeros.length > String(ULTIMO_NUMERO_MAXIMO).length || Number(semZeros) > ULTIMO_NUMERO_MAXIMO)
    return { ok: false, erro: 'Número grande demais.' }
  return { ok: true, valor: Number(semZeros) }
}

/**
 * Identificação do pedido (docs/02 "Job"): "job_orçamento" (ex.: "21465_34395") quando há job;
 * sem job, só o número do orçamento. O orçamento pode ser o número antigo com "U" (texto).
 */
export function identificacaoPedido(numeroOrcamento: number | string, numeroJob: number | null): string {
  return numeroJob === null ? String(numeroOrcamento) : `${numeroJob}_${numeroOrcamento}`
}
