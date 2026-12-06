// Tema Dia/Noite guardado no navegador (protótipo temaSet). Sem escolha, segue o sistema
// operacional pelo CSS (prefers-color-scheme). O script inline do index.html aplica a
// escolha antes de pintar a página, para não piscar o tema errado.

export type Tema = 'dia' | 'noite'

export const CHAVE_TEMA = 'prime_tema'

/** Tema escolhido pela pessoa neste navegador, ou null se nunca escolheu. */
export function lerTema(): Tema | null {
  try {
    const t = localStorage.getItem(CHAVE_TEMA)
    return t === 'dia' || t === 'noite' ? t : null
  } catch {
    return null
  }
}

export function temaDoSistema(): Tema {
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'noite' : 'dia'
}

/** Tema em uso agora: o escolhido ou, sem escolha, o do sistema. */
export function temaEfetivo(): Tema {
  return lerTema() ?? temaDoSistema()
}

export function aplicarTema(tema: Tema): void {
  try {
    localStorage.setItem(CHAVE_TEMA, tema)
  } catch {
    // navegador sem armazenamento: vale só nesta aba
  }
  document.documentElement.dataset.tema = tema
}
