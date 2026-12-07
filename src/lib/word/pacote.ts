/**
 * Pacote .docx (zip) aberto no próprio navegador com fflate (T-66, R1). Nada sai do navegador.
 * Parte A: só abrir e ler texto; fechar o pacote (zipSync) entra com o preenchimento (parte B).
 */
import { strFromU8, unzipSync } from 'fflate'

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
