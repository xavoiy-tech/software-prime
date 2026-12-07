/**
 * Pacote .docx (zip) aberto e fechado no próprio navegador com fflate (T-66, R1). Nada sai do navegador.
 */
import { strFromU8, unzipSync, zipSync } from 'fflate'

/** Partes do pacote: caminho dentro do zip → bytes. */
export type PartesDoPacote = Record<string, Uint8Array>

/** Abre o .docx. Arquivo que não é zip (ou está corrompido): nulo. */
export function abrirPacote(bytes: Uint8Array): PartesDoPacote | null {
  try {
    return unzipSync(bytes)
  } catch {
    return null
  }
}

/** Texto (UTF-8) de uma parte do pacote, ou nulo se a parte não existe. */
export function textoDaParte(partes: PartesDoPacote, caminho: string): string | null {
  const b = partes[caminho]
  return b ? strFromU8(b) : null
}

const TIPOS = '[Content_Types].xml'

/** Fecha o pacote: `[Content_Types].xml` primeiro, como o Word grava. */
export function fecharPacote(partes: PartesDoPacote): Uint8Array {
  const tipos = partes[TIPOS]
  if (!tipos) throw new Error('pacote sem [Content_Types].xml')
  const { [TIPOS]: _, ...resto } = partes
  return zipSync({ [TIPOS]: tipos, ...resto })
}
