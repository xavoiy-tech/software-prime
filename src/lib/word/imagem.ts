/**
 * Tamanho da imagem da assinatura (T-66, R4), lido do cabeçalho do arquivo: PNG (IHDR) ou JPEG (SOF).
 */
import { tipoDaImagem } from '@/domain/modelosWord'

export interface DimensoesDaImagem {
  tipo: 'png' | 'jpeg'
  largura: number
  altura: number
}

function png(b: Uint8Array): { largura: number; altura: number } | null {
  if (b.length < 24) return null
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  return { largura: v.getUint32(16), altura: v.getUint32(20) }
}

/** Marcadores SOF (início do quadro) que trazem o tamanho; C4, C8 e CC não são quadro. */
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

function jpeg(b: Uint8Array): { largura: number; altura: number } | null {
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const marcador = b[i + 1]
    if (marcador === 0xff) {
      i++
      continue
    }
    const tamanho = (b[i + 2] << 8) | b[i + 3]
    if (SOF.has(marcador)) return { altura: (b[i + 5] << 8) | b[i + 6], largura: (b[i + 7] << 8) | b[i + 8] }
    i += 2 + tamanho
  }
  return null
}

/** Tipo, largura e altura em pixels; nulo se não é PNG nem JPEG legível. */
export function dimensoesDaImagem(bytes: Uint8Array): DimensoesDaImagem | null {
  const tipo = tipoDaImagem(bytes)
  const d = tipo === 'png' ? png(bytes) : tipo === 'jpeg' ? jpeg(bytes) : null
  if (!tipo || !d || d.largura <= 0 || d.altura <= 0) return null
  return { tipo, ...d }
}

/** 2,4 cm de altura (a do modelo atual), em EMU. */
export const ALTURA_DA_ASSINATURA = 872314
/** Largura máxima: 6,3 cm, em EMU. */
export const LARGURA_MAXIMA_DA_ASSINATURA = 2268000

/** Tamanho no documento (EMU): altura fixa, largura proporcional, no máximo 6,3 cm. */
export function tamanhoDaAssinatura(d: Pick<DimensoesDaImagem, 'largura' | 'altura'>): { cx: number; cy: number } {
  const cx = Math.round((ALTURA_DA_ASSINATURA * d.largura) / d.altura)
  if (cx <= LARGURA_MAXIMA_DA_ASSINATURA) return { cx, cy: ALTURA_DA_ASSINATURA }
  return { cx: LARGURA_MAXIMA_DA_ASSINATURA, cy: Math.round((LARGURA_MAXIMA_DA_ASSINATURA * d.altura) / d.largura) }
}
