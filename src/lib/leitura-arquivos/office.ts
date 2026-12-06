/**
 * Leitura de .docx, .pptx e .xlsx (spec T-38, R10, R12, R14). Descompacta no próprio navegador
 * (fflate) só as partes necessárias; as imagens são contadas pelo nome, sem descompactar.
 */
import { strFromU8, unzipSync } from 'fflate'
import { palavrasDoWord } from '@/domain/palavrasWord'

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

/**
 * Lê páginas (ou slides), imagens e, se .docx, palavras. Zip que não abre: tudo desconhecido.
 * Cada parte é descompactada à parte: se uma falhar, só o que depende dela fica desconhecido.
 */
export function lerOffice(bytes: Uint8Array, nome: string): LeituraOffice {
  const ext = (nome.toLowerCase().match(/\.(docx|pptx|xlsx)$/) ?? [])[1]
  if (!ext) return nada()
  const docx = ext === 'docx'

  // 1. Só o índice do zip: conta as imagens pelo nome, sem descompactar nada.
  let imagens = 0
  const existentes = new Set<string>()
  try {
    unzipSync(bytes, {
      filter: (f) => {
        if (MIDIA.test(f.name)) imagens++
        existentes.add(f.name)
        return false
      },
    })
  } catch {
    return nada()
  }

  // 2. Cada parte necessária, separadamente. undefined = falhou; null = não existe.
  const texto = (parte: string): string | null | undefined => {
    if (!existentes.has(parte)) return null
    try {
      const b = unzipSync(bytes, { filter: (f) => f.name === parte })[parte]
      return b ? strFromU8(b) : undefined
    } catch {
      return undefined
    }
  }

  // Zero páginas não faz sentido num documento: fica desconhecido.
  const n = Number(texto(APP)?.match(/<(?:Pages|Slides)>\s*(\d+)\s*</)?.[1] ?? 0)
  const paginas = n > 0 ? n : null

  let palavrasWord: number | null = null
  if (docx) {
    const documento = texto(DOCUMENTO)
    const notasRodape = texto(NOTAS_RODAPE)
    const notasFim = texto(NOTAS_FIM)
    // Sem o corpo, ou com notas que não abriram, a contagem ficaria incompleta: desconhecida.
    if (documento && notasRodape !== undefined && notasFim !== undefined)
      palavrasWord = palavrasDoWord({ documento, notasRodape, notasFim })
  }
  return { paginas, imagens, palavrasWord }
}
