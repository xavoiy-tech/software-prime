/**
 * Leitura de .docx, .pptx e .xlsx (spec T-38, R10, R12, R14). Descompacta no próprio navegador
 * (fflate) só as partes necessárias; as imagens são contadas pelo nome, sem descompactar.
 */
import { strFromU8, unzipSync } from 'fflate'
import { contarPalavrasWord } from '@/domain/palavrasWord'

export interface LeituraOffice {
  paginas: number | null
  imagens: number | null
  palavrasWord: number | null
}

const APP = 'docProps/app.xml'
const DOCUMENTO = 'word/document.xml'
const NOTAS_RODAPE = 'word/footnotes.xml'
const NOTAS_FIM = 'word/endnotes.xml'
const MIDIA = /^(word|ppt|xl)\/media\/.+\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|webp)$/i

const nada = (): LeituraOffice => ({ paginas: null, imagens: null, palavrasWord: null })

/** Lê páginas (ou slides), imagens e, se .docx, palavras. Arquivo que não abre: tudo desconhecido. */
export function lerOffice(bytes: Uint8Array, nome: string): LeituraOffice {
  const ext = (nome.toLowerCase().match(/\.(docx|pptx|xlsx)$/) ?? [])[1]
  if (!ext) return nada()
  const docx = ext === 'docx'
  const querer = new Set(docx ? [APP, DOCUMENTO, NOTAS_RODAPE, NOTAS_FIM] : [APP])
  let imagens = 0
  let partes: Record<string, Uint8Array>
  try {
    partes = unzipSync(bytes, {
      filter: (f) => {
        if (MIDIA.test(f.name)) imagens++
        return querer.has(f.name)
      },
    })
  } catch {
    return nada()
  }
  const texto = (parte: string) => {
    const b = partes[parte]
    return b ? strFromU8(b) : null
  }

  // Zero páginas não faz sentido num documento: fica desconhecido.
  const n = Number(texto(APP)?.match(/<(?:Pages|Slides)>\s*(\d+)\s*</)?.[1] ?? 0)
  const paginas = n > 0 ? n : null

  const documento = docx ? texto(DOCUMENTO) : null
  const palavrasWord =
    documento === null
      ? null
      : contarPalavrasWord({ documento, notasRodape: texto(NOTAS_RODAPE), notasFim: texto(NOTAS_FIM) })
  return { paginas, imagens, palavrasWord }
}
