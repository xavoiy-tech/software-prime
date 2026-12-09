import { useSyncExternalStore } from 'react'

/** Largura máxima (px) em que a barra lateral vira gaveta (celular). */
export const LARGURA_TELA_ESTREITA = 900
const CONSULTA = `(max-width: ${LARGURA_TELA_ESTREITA}px)`

function assinar(aoMudar: () => void) {
  const mq = matchMedia(CONSULTA)
  mq.addEventListener('change', aoMudar)
  return () => mq.removeEventListener('change', aoMudar)
}

/** Verdadeiro em tela estreita (até 900 px). */
export function useTelaEstreita(): boolean {
  return useSyncExternalStore(
    assinar,
    () => matchMedia(CONSULTA).matches,
    () => false,
  )
}
