import { describe, expect, it } from 'vitest'
import { contarPalavrasWord, decodificarEntidades, palavrasDoWord } from './palavrasWord'

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"'
const doc = (corpo: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${corpo}<w:sectPr/></w:body></w:document>`
const p = (...runs: string[]) => `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr>${runs.join('')}</w:p>`
const r = (texto: string) => `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${texto}</w:t></w:r>`
const contarDoc = (corpo: string) => contarPalavrasWord({ documento: doc(corpo) })

const caixa = (texto: string) =>
  `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wps:txbx><w:txbxContent>${p(r(texto))}</w:txbxContent></wps:txbx></w:drawing></mc:Choice>` +
  `<mc:Fallback><w:pict><v:textbox><w:txbxContent>${p(r(texto))}</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>`

describe('contarPalavrasWord', () => {
  it('conta palavras de parágrafos simples', () => {
    expect(contarDoc(p(r('Certidão de nascimento')) + p(r('emitida em 2020.')))).toBe(6)
  })

  it('palavra dividida em dois trechos de formatação conta 1', () => {
    expect(contarDoc(p(r('Cert'), r('idão')))).toBe(1)
  })

  it('w:tab e w:br separam palavras', () => {
    expect(contarDoc(p(r('um'), '<w:r><w:tab/></w:r>', r('dois'), '<w:r><w:br/></w:r>', r('três')))).toBe(3)
  })

  it('caixa de texto com Choice e Fallback conta uma vez', () => {
    expect(contarDoc(p(caixa('texto da caixa')))).toBe(3)
  })

  it('parágrafo-âncora com texto e caixa de texto conta os dois (correção R18)', () => {
    expect(contarDoc(p(r('antes da caixa '), caixa('dentro dela'), r(' depois')))).toBe(6)
  })

  it('w:delText e w:instrText não contam', () => {
    expect(
      contarDoc(
        p(
          r('fica'),
          '<w:del><w:r><w:delText>apagado aqui</w:delText></w:r></w:del>',
          '<w:r><w:instrText> PAGE </w:instrText></w:r>',
        ),
      ),
    ).toBe(1)
  })

  it('decodifica entidades: &amp; sozinho conta 1 e &#160; separa', () => {
    expect(contarDoc(p(r('&amp;')))).toBe(1)
    expect(contarDoc(p(r('a&#160;b')))).toBe(2)
    expect(contarDoc(p(r('a&#xA0;b')))).toBe(2)
    expect(contarDoc(p(r('Smith &amp; Co')))).toBe(3)
  })

  it('w:t vazio e parágrafo vazio não quebram', () => {
    expect(contarDoc(`${p('<w:r><w:t/></w:r>', r('uma'))}<w:p/>`)).toBe(1)
  })

  it('tabela conta normalmente (w:tbl e w:tc não são w:t)', () => {
    const tabela = `<w:tbl><w:tblPr/><w:tr><w:tc><w:tcPr/>${p(r('célula um'))}</w:tc><w:tc>${p(r('dois'))}</w:tc></w:tr></w:tbl>`
    expect(contarDoc(tabela)).toBe(3)
  })

  it('documento vazio ou ausente dá 0', () => {
    expect(contarDoc('')).toBe(0)
    expect(contarPalavrasWord({ documento: null })).toBe(0)
    expect(contarPalavrasWord({ documento: '' })).toBe(0)
  })

  it('notas de rodapé e de fim contam; separadores não', () => {
    const notas = (tag: string) =>
      `<w:${tag}s ${NS}>` +
      `<w:${tag} w:type="separator" w:id="-1">${p('<w:r><w:separator/></w:r>', r('xx'))}</w:${tag}>` +
      `<w:${tag} w:type="continuationSeparator" w:id="0">${p(r('yy'))}</w:${tag}>` +
      `<w:${tag} w:id="1">${p(r('nota com quatro palavras'))}</w:${tag}>` +
      `</w:${tag}s>`
    expect(
      contarPalavrasWord({ documento: doc(p(r('corpo'))), notasRodape: notas('footnote'), notasFim: notas('endnote') }),
    ).toBe(9)
    expect(contarPalavrasWord({ documento: null, notasRodape: notas('footnote'), notasFim: null })).toBe(4)
  })

  it('texto do parágrafo-âncora antes e depois da caixa não se junta', () => {
    expect(contarDoc(p(r('Nome:'), caixa('campo'), r('João')))).toBe(3)
  })

  it('reconhece o namespace mesmo com outro prefixo', () => {
    const xml =
      '<x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><x:body><x:p><x:r><x:t>duas palavras</x:t></x:r></x:p></x:body></x:document>'
    expect(contarPalavrasWord({ documento: xml })).toBe(2)
  })
})

describe('palavrasDoWord', () => {
  it('conta como contarPalavrasWord quando há parágrafos', () => {
    expect(palavrasDoWord({ documento: doc(p(r('duas palavras'))) })).toBe(2)
    expect(palavrasDoWord({ documento: doc('<w:p/>') })).toBe(0)
  })

  it('sem nenhum parágrafo reconhecido (ex.: Strict Open XML) devolve desconhecido', () => {
    const strict =
      '<w:document xmlns:w="http://purl.oclc.org/ooxml/wordprocessingml/main"><w:body><w:p><w:r><w:t>texto</w:t></w:r></w:p></w:body></w:document>'
    expect(palavrasDoWord({ documento: strict })).toBeNull()
    expect(palavrasDoWord({ documento: '' })).toBeNull()
  })
})

describe('decodificarEntidades', () => {
  it('decodifica as cinco do XML e as numéricas; mantém as desconhecidas', () => {
    expect(decodificarEntidades('&lt;a&gt; &quot;b&quot; &apos;c&apos; &#65;&#x42; &foo;')).toBe(
      '<a> "b" \'c\' AB &foo;',
    )
  })
})
