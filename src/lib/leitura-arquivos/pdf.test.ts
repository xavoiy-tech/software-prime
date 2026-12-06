import { strToU8, zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  LIMITE_DESCOMPACTADO,
  objetosCompactados,
  paginasDoPdf,
  pdfDigitalizado,
  textoDoPdf,
  textoExpandidoDoPdf,
} from './pdf'

const pdf = (...objetos: string[]) =>
  `%PDF-1.7\n${objetos.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj`).join('\n')}\ntrailer\n<< /Root 1 0 R >>\n%%EOF`

describe('paginasDoPdf', () => {
  it('lê /Count do nó /Type /Pages, nas duas ordens', () => {
    expect(paginasDoPdf(pdf('<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 7 >>'))).toBe(7)
    expect(paginasDoPdf(pdf('<< /Count 7 /Kids [3 0 R] /Type /Pages >>'))).toBe(7)
    expect(paginasDoPdf(pdf('<</Type/Pages/Count 7>>'))).toBe(7)
  })

  it('com vários nós Pages fica o maior', () => {
    expect(paginasDoPdf(pdf('<< /Type /Pages /Count 3 /Parent 2 0 R >>', '<< /Type /Pages /Count 10 >>'))).toBe(10)
  })

  it('/Count de outro dicionário não vale', () => {
    expect(paginasDoPdf(pdf('<< /Type /Outlines /Count 40 >>', '<< /Type /Page >>'))).toBe(1)
  })

  it('sem /Count, conta os /Type /Page (sem contar /Pages)', () => {
    expect(
      paginasDoPdf(pdf('<< /Type /Pages /Kids [] >>', '<< /Type /Page >>', '<< /Type/Page >>', '<< /Type /Page\n>>')),
    ).toBe(3)
  })

  it('nada encontrado: desconhecido', () => {
    expect(paginasDoPdf(pdf('<< /Type /ObjStm /N 5 >>'))).toBeNull()
    expect(paginasDoPdf('')).toBeNull()
  })
})

describe('pdfDigitalizado', () => {
  it('sem fonte e sem objetos compactados: digitalizado', () => {
    expect(pdfDigitalizado(pdf('<< /Type /Page >>', '<< /Type /XObject /Subtype /Image >>'))).toBe(true)
  })

  it('com fonte ou ToUnicode: não informado', () => {
    expect(pdfDigitalizado(pdf('<< /Type /Page /Resources << /Font << /F1 5 0 R >> >> >>'))).toBeNull()
    expect(pdfDigitalizado(pdf('<< /ToUnicode 9 0 R >>'))).toBeNull()
  })

  it('com objetos compactados: digitalizado só se houver imagem', () => {
    expect(pdfDigitalizado(pdf('<< /Type /ObjStm >>', '<< /Subtype /Image >>'))).toBe(true)
    expect(pdfDigitalizado(pdf('<< /Type /ObjStm >>'))).toBeNull()
  })
})

describe('textoDoPdf', () => {
  it('decodifica byte a byte, inclusive bytes binários', () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xe2, 0xe3, 0x0a, 0x2f, 0x43])
    const t = textoDoPdf(bytes)
    expect(t.length).toBe(bytes.length)
    expect(t.startsWith('%PDF')).toBe(true)
    expect(t.endsWith('/C')).toBe(true)
  })
})

/** PDF fictício, montado em memória, com um fluxo de objetos (/ObjStm) cujos bytes são `interno`. */
function pdfComObjStm(
  interno: Uint8Array,
  dicionario = '/Type /ObjStm /N 2 /First 10 /Filter /FlateDecode',
  eol = '\n',
) {
  const cabeca = strToU8('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  const ini = strToU8(`5 0 obj\n<< ${dicionario} /Length ${interno.length} >>\nstream${eol}`)
  const fim = strToU8('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF')
  const saida = new Uint8Array(cabeca.length + ini.length + interno.length + fim.length)
  saida.set(cabeca, 0)
  saida.set(ini, cabeca.length)
  saida.set(interno, cabeca.length + ini.length)
  saida.set(fim, cabeca.length + ini.length + interno.length)
  return saida
}

const compactar = (t: string) => zlibSync(strToU8(t))
const ARVORE_COMPACTADA = '2 0 3 0\n<< /Type /Pages /Kids [3 0 R] /Count 12 >> << /Type /Page /Parent 2 0 R >>'

describe('PDF com a árvore de páginas compactada (T-106)', () => {
  it('lê as páginas de dentro do fluxo de objetos', () => {
    const bytes = pdfComObjStm(compactar(ARVORE_COMPACTADA))
    expect(paginasDoPdf(textoDoPdf(bytes))).toBeNull()
    expect(paginasDoPdf(textoExpandidoDoPdf(bytes))).toBe(12)
  })

  it('aceita fim de linha CRLF depois de "stream"', () => {
    const bytes = pdfComObjStm(compactar(ARVORE_COMPACTADA), undefined, '\r\n')
    expect(paginasDoPdf(textoExpandidoDoPdf(bytes))).toBe(12)
  })

  it('aceita /Count antes de /Type e o dicionário em outra ordem', () => {
    const interno = compactar('2 0\n<< /Count 4 /Kids [] /Type /Pages >>')
    const bytes = pdfComObjStm(interno, '/Filter /FlateDecode /First 4 /N 1 /Type /ObjStm')
    expect(paginasDoPdf(textoExpandidoDoPdf(bytes))).toBe(4)
  })

  it('fonte dentro do fluxo: não é tratado como digitalizado', () => {
    const interno = compactar('4 0\n<< /Type /Page /Resources << /Font << /F1 9 0 R >> >> >>')
    const bytes = pdfComObjStm(interno)
    expect(pdfDigitalizado(textoExpandidoDoPdf(bytes))).toBeNull()
  })

  it('fluxo corrompido ou cortado: ignora e deixa desconhecido', () => {
    const bom = compactar(ARVORE_COMPACTADA)
    expect(paginasDoPdf(textoExpandidoDoPdf(pdfComObjStm(bom.subarray(0, 6))))).toBeNull()
    expect(paginasDoPdf(textoExpandidoDoPdf(pdfComObjStm(strToU8('isto não é zlib'))))).toBeNull()
    expect(paginasDoPdf(textoExpandidoDoPdf(pdfComObjStm(new Uint8Array(0))))).toBeNull()
  })

  it('só abre /ObjStm com FlateDecode', () => {
    const outroFiltro = pdfComObjStm(compactar(ARVORE_COMPACTADA), '/Type /ObjStm /N 2 /First 10 /Filter /LZWDecode')
    expect(objetosCompactados(outroFiltro)).toBe('')
    const outroTipo = pdfComObjStm(compactar(ARVORE_COMPACTADA), '/Type /XObject /Filter /FlateDecode')
    expect(objetosCompactados(outroTipo)).toBe('')
  })

  it('sem fluxo de objetos: texto igual ao original', () => {
    const bytes = strToU8(pdf('<< /Type /Pages /Count 3 >>'))
    expect(textoExpandidoDoPdf(bytes)).toBe(textoDoPdf(bytes))
  })

  it('descompactado acima do limite: ignora o fluxo', () => {
    const grande = zlibSync(new Uint8Array(LIMITE_DESCOMPACTADO + 1))
    expect(objetosCompactados(pdfComObjStm(grande))).toBe('')
  })

  it('vários fluxos: junta todos', () => {
    const a = pdfComObjStm(compactar('2 0\n<< /Type /Pages /Count 2 >>'))
    const b = pdfComObjStm(compactar('3 0\n<< /Type /Pages /Count 9 >>'))
    const dois = new Uint8Array(a.length + b.length)
    dois.set(a, 0)
    dois.set(b, a.length)
    expect(paginasDoPdf(textoExpandidoDoPdf(dois))).toBe(9)
  })
})
