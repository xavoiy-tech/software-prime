/**
 * O pdfmake (biblioteca de PDF, licença MIT) com as letras embutidas. É o pacote do navegador; os testes usam o
 * mesmo, com as letras lidas de outro jeito. Nenhum conversor próprio de PDF (docs/12 §5, bug 18).
 */
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import { ARQUIVOS_DAS_FONTES } from './definicaoDoPdf'

export interface PdfMake {
  addVirtualFileSystem(vfs: Record<string, string>): void
  setFonts(fontes: typeof ARQUIVOS_DAS_FONTES): void
  createPdf(definicao: TDocumentDefinitions): { getBuffer(): Promise<Uint8Array> }
}

/** Arquivos de letra usados (cada um uma vez). */
export const ARQUIVOS_DE_LETRA: string[] = [
  ...new Set(Object.values(ARQUIVOS_DAS_FONTES).flatMap((familia) => Object.values(familia))),
]

/**
 * Carrega o pdfmake e registra as letras.
 * @param letra conteúdo de um arquivo de letra (`LiberationSans-Regular.ttf`) em base64
 */
export async function prepararPdfMake(letra: (arquivo: string) => Promise<string>): Promise<PdfMake> {
  const modulo: unknown = await import('pdfmake/build/pdfmake')
  const pdfmake = ((modulo as { default?: PdfMake }).default ?? modulo) as PdfMake
  const vfs = Object.fromEntries(await Promise.all(ARQUIVOS_DE_LETRA.map(async (a) => [a, await letra(a)] as const)))
  pdfmake.addVirtualFileSystem(vfs)
  pdfmake.setFonts(ARQUIVOS_DAS_FONTES)
  return pdfmake
}

/** Os bytes do PDF desenhado. */
export async function bytesDoPdf(pdfmake: PdfMake, definicao: TDocumentDefinitions): Promise<Uint8Array> {
  const b = await pdfmake.createPdf(definicao).getBuffer()
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength)
}
