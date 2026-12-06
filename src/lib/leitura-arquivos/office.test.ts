import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { lerOffice } from './office'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const app = (conteudo: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">${conteudo}</Properties>`
const documento = (texto: string) =>
  `<w:document ${W}><w:body><w:p><w:r><w:t>${texto}</w:t></w:r></w:p></w:body></w:document>`
const notas = (texto: string) =>
  `<w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p><w:r><w:t>${texto}</w:t></w:r></w:p></w:footnote></w:footnotes>`

/** Monta um zip de teste; texto vira bytes; Uint8Array entra como está. */
const zip = (partes: Record<string, string | Uint8Array>) =>
  zipSync(Object.fromEntries(Object.entries(partes).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])))

describe('lerOffice', () => {
  it('.docx: páginas do app.xml, palavras do corpo e das notas, imagens da pasta media', () => {
    const bytes = zip({
      '[Content_Types].xml': '<Types/>',
      'docProps/app.xml': app('<Pages>12</Pages><Words>999</Words>'),
      'word/document.xml': documento('Contrato de prestação de serviços'),
      'word/footnotes.xml': notas('nota de rodapé'),
      'word/media/image1.png': new Uint8Array([1, 2, 3]),
      'word/media/image2.emf': new Uint8Array([1]),
      'word/media/x.bin': new Uint8Array([1]),
    })
    expect(lerOffice(bytes, 'Contrato.DOCX')).toEqual({ paginas: 12, imagens: 2, palavrasWord: 8 })
  })

  it('.pptx: slides do app.xml, sem palavras', () => {
    const bytes = zip({
      'docProps/app.xml': app('<Slides>30</Slides>'),
      'ppt/media/image1.jpeg': new Uint8Array([1]),
      'ppt/slides/slide1.xml': '<p:sld/>',
    })
    expect(lerOffice(bytes, 'apresentacao.pptx')).toEqual({ paginas: 30, imagens: 1, palavrasWord: null })
  })

  it('.xlsx sem Pages: páginas desconhecidas', () => {
    const bytes = zip({ 'docProps/app.xml': app('<Application>Microsoft Excel</Application>') })
    expect(lerOffice(bytes, 'planilha.xlsx')).toEqual({ paginas: null, imagens: 0, palavrasWord: null })
  })

  it('.docx sem app.xml: páginas desconhecidas e palavras contadas', () => {
    const bytes = zip({ 'word/document.xml': documento('três palavras aqui') })
    expect(lerOffice(bytes, 'a.docx')).toEqual({ paginas: null, imagens: 0, palavrasWord: 3 })
  })

  it('.docx sem document.xml: palavras desconhecidas', () => {
    const bytes = zip({ 'docProps/app.xml': app('<Pages>2</Pages>') })
    expect(lerOffice(bytes, 'a.docx')).toEqual({ paginas: 2, imagens: 0, palavrasWord: null })
  })

  it('zero páginas no app.xml fica desconhecido', () => {
    const bytes = zip({ 'docProps/app.xml': app('<Pages>0</Pages>') })
    expect(lerOffice(bytes, 'a.xlsx').paginas).toBeNull()
  })

  it('bytes que não são zip (ex.: protegido por senha): tudo desconhecido, sem erro', () => {
    expect(lerOffice(strToU8('isto não é um zip'), 'a.docx')).toEqual({
      paginas: null,
      imagens: null,
      palavrasWord: null,
    })
    expect(lerOffice(new Uint8Array(), 'a.pptx')).toEqual({ paginas: null, imagens: null, palavrasWord: null })
  })

  it('parte corrompida: só o que depende dela fica desconhecido', () => {
    const bytes = zip({
      'docProps/app.xml': app('<Pages>4</Pages>'),
      'word/document.xml': documento('texto '.repeat(200)),
      'word/media/image1.png': new Uint8Array([1]),
    })
    // Estraga o início dos dados comprimidos de word/document.xml (bloco deflate de tipo inválido).
    const nome = strToU8('word/document.xml')
    let i = 0
    while (
      i < bytes.length &&
      !(
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 3 &&
        bytes[i + 3] === 4 &&
        nome.every((c, k) => bytes[i + 30 + k] === c)
      )
    )
      i++
    const extra = bytes[i + 28] | (bytes[i + 29] << 8)
    bytes[i + 30 + nome.length + extra] = 0x07
    expect(lerOffice(bytes, 'a.docx')).toEqual({ paginas: 4, imagens: 1, palavrasWord: null })
  })

  it('.docx em Strict Open XML (outro namespace): palavras desconhecidas, não 0', () => {
    const strict =
      '<w:document xmlns:w="http://purl.oclc.org/ooxml/wordprocessingml/main"><w:body><w:p><w:r><w:t>texto</w:t></w:r></w:p></w:body></w:document>'
    expect(lerOffice(zip({ 'word/document.xml': strict }), 'a.docx').palavrasWord).toBeNull()
  })

  it('extensão que não é docx/pptx/xlsx: nada é lido', () => {
    expect(lerOffice(zip({ 'docProps/app.xml': app('<Pages>2</Pages>') }), 'a.doc')).toEqual({
      paginas: null,
      imagens: null,
      palavrasWord: null,
    })
  })
})
