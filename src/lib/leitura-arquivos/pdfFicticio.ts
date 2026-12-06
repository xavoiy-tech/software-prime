/**
 * Apoio de teste (spec T-106): monta PDFs fictícios em memória, byte a byte, sem nenhum arquivo real.
 * Cada caractere do texto vira um byte (latin1), como o leitor espera.
 */
import { strToU8, Zlib, zlibSync } from 'fflate'

export type Parte = string | Uint8Array

/** Junta textos (um byte por caractere) e bytes numa só sequência. */
export function juntar(...partes: Parte[]): Uint8Array<ArrayBuffer> {
  const blocos = partes.map((p) => (typeof p === 'string' ? Uint8Array.from(p, (c) => c.charCodeAt(0) & 0xff) : p))
  const saida = new Uint8Array(blocos.reduce((soma, b) => soma + b.length, 0))
  let pos = 0
  for (const b of blocos) {
    saida.set(b, pos)
    pos += b.length
  }
  return saida
}

/** Compacta um texto como o /FlateDecode do PDF (zlib). */
export const compactar = (texto: string): Uint8Array<ArrayBuffer> => zlibSync(strToU8(texto))

export interface OpcoesFluxo {
  /** Texto do dicionário; o padrão é um /ObjStm com Flate. */
  dicionario?: string
  /** Fim de linha depois de "stream". */
  eol?: string
  /** direto = número certo; indireto = "9 0 R"; um número = valor errado de propósito. */
  length?: 'direto' | 'indireto' | number
  /** Número do objeto. */
  numero?: number
}

/** Um objeto com fluxo (stream) cujo conteúdo são os bytes recebidos (já compactados ou não). */
export function objetoComFluxo(conteudo: Uint8Array, o: OpcoesFluxo = {}): Uint8Array<ArrayBuffer> {
  const {
    dicionario = '/Type /ObjStm /N 2 /First 10 /Filter /FlateDecode',
    eol = '\n',
    length = 'direto',
    numero = 5,
  } = o
  const len = length === 'direto' ? String(conteudo.length) : length === 'indireto' ? '99 0 R' : String(length)
  return juntar(`${numero} 0 obj\n<< ${dicionario} /Length ${len} >>\nstream${eol}`, conteudo, '\nendstream\nendobj\n')
}

/** Fluxo de objetos (/ObjStm) com Flate, contendo o texto dado. */
export const objStm = (interno: string, o: OpcoesFluxo = {}) => objetoComFluxo(compactar(interno), o)

/** PDF 1.7 mínimo: catálogo em claro, os objetos dados em seguida e um trailer. */
export function pdfCom(
  partes: Parte[] = [],
  trailer = '<< /Root 1 0 R >>',
  cabecalho = '%PDF-1.7\n',
): Uint8Array<ArrayBuffer> {
  return juntar(
    cabecalho,
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    ...partes,
    `trailer\n${trailer}\n%%EOF`,
  )
}

/** PDF antigo, tudo em claro (como os que sempre funcionaram). */
export const pdfEmClaro = (...objetos: string[]) =>
  juntar(
    `%PDF-1.4\n${objetos.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj`).join('\n')}\ntrailer\n<< /Root 1 0 R >>\n%%EOF`,
  )

/** Árvore de páginas típica de um PDF moderno: nó /Pages com /Count e uma página. */
export const arvore = (paginas: number) =>
  `2 0 3 0\n<< /Type /Pages /Kids [3 0 R] /Count ${paginas} >> << /Type /Page /Parent 2 0 R >>`

let bombaPronta: Uint8Array<ArrayBuffer> | null = null

/** Fluxo zlib de uns 256 MB de zeros (poucos KB compactados), montado em pedaços para não ocupar a memória. */
export function bomba(): Uint8Array<ArrayBuffer> {
  if (bombaPronta) return bombaPronta
  const partes: Uint8Array[] = []
  const z = new Zlib({ level: 9 }, (p) => partes.push(p))
  const mb = new Uint8Array(1024 * 1024)
  for (let i = 0; i < 256; i++) z.push(mb, i === 255)
  bombaPronta = juntar(...partes)
  return bombaPronta
}
