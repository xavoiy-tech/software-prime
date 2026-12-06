/**
 * Fechamento da janela (ficha) sem perder o que foi digitado (protótipo l. 1892–1896).
 * - Esc numa janela com formulário alterado: o primeiro só avisa; o segundo, em até
 *   ESC_CONFIRMA_MS, fecha.
 * - Clique fora: só fecha janela sem formulário.
 */

/** Tempo para o segundo Esc confirmar o fechamento (protótipo: 2,5 s). */
export const ESC_CONFIRMA_MS = 2500

export const AVISO_ESC = 'Pressione Esc de novo para fechar'

export type AcaoEsc = 'fechar' | 'avisar'

/**
 * Decide o que o Esc faz.
 * @param alterado algum campo da janela foi alterado
 * @param armadoEm instante (ms) do Esc anterior que gerou o aviso, ou null
 * @param agora instante (ms) deste Esc
 */
export function acaoDoEsc(alterado: boolean, armadoEm: number | null, agora: number): AcaoEsc {
  if (!alterado) return 'fechar'
  if (armadoEm !== null && agora - armadoEm >= 0 && agora - armadoEm < ESC_CONFIRMA_MS) return 'fechar'
  return 'avisar'
}

/** Clique no fundo escurecido fecha só se a janela não tiver formulário. */
export function cliqueForaFecha(temFormulario: boolean): boolean {
  return !temFormulario
}
