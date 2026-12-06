/**
 * Duração de áudio e vídeo (spec T-38, R21): lida pelo próprio navegador a partir dos metadados,
 * sem carregar o arquivo inteiro. Desiste em 10 segundos ou se o formato não for suportado.
 */

export const LIMITE_DURACAO_MS = 10_000

/** Duração em segundos inteiros, ou null se não deu para ler. Nunca lança erro. */
export function duracaoDe(arquivo: File): Promise<number | null> {
  return new Promise((resolver) => {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolver(null)
      return
    }
    let endereco = ''
    let terminou = false
    let relogio: ReturnType<typeof setTimeout> | undefined
    const midia = document.createElement('video')
    const fim = (segundos: number | null) => {
      if (terminou) return
      terminou = true
      clearTimeout(relogio)
      midia.onloadedmetadata = null
      midia.onerror = null
      midia.removeAttribute('src')
      if (endereco) URL.revokeObjectURL(endereco)
      resolver(segundos !== null && Number.isFinite(segundos) && segundos > 0 ? Math.round(segundos) : null)
    }
    try {
      midia.preload = 'metadata'
      midia.muted = true
      midia.onloadedmetadata = () => fim(midia.duration)
      midia.onerror = () => fim(null)
      relogio = setTimeout(() => fim(null), LIMITE_DURACAO_MS)
      endereco = URL.createObjectURL(arquivo)
      midia.src = endereco
    } catch {
      fim(null)
    }
  })
}
