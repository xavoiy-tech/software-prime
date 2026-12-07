/** A escolha de "Ver trabalho de" (aba Executores), lembrada no navegador (mesmo nome do protótipo). */
const CHAVE_ESCOLHA = 'gt_me'

export function lerEscolha(): string {
  try {
    return localStorage.getItem(CHAVE_ESCOLHA) ?? ''
  } catch {
    return ''
  }
}

export function guardarEscolha(id: string): void {
  try {
    localStorage.setItem(CHAVE_ESCOLHA, id)
  } catch {
    // Sem armazenamento no navegador a escolha só não é lembrada.
  }
}
