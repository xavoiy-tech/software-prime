import { describe, expect, it } from 'vitest'
import { paginasDoPdf, pdfDigitalizado, textoDoPdf } from './pdf'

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
