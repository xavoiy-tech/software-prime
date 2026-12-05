/**
 * Lauda é a unidade de cobrança ao cliente (docs/02).
 * laudas = palavras × 1,15 ÷ 160, arredondado a 2 casas.
 */
export function laudas(palavras: number): number {
  if (!Number.isFinite(palavras) || palavras <= 0) return 0
  return Math.round(((palavras * 1.15) / 160) * 100) / 100
}

/** Áudio/vídeo: estimativa de 160 palavras por minuto (docs/04). */
export const PALAVRAS_POR_MINUTO = 160

export function palavrasDeVideo(minutos: number): number {
  if (!Number.isFinite(minutos) || minutos <= 0) return 0
  return Math.round(minutos * PALAVRAS_POR_MINUTO)
}
