import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { conferirModelo, textosDoDocumento } from './conferirModelo'
import { abrirPacote, type PartesDoPacote, textoDaParte } from './pacote'

// Os dois modelos reais, parte a parte (prototipo/*.json = referencias/modelos-word/*.docx, sem dado de cliente).
const JSONS = import.meta.glob<Record<string, string>>('../../../prototipo/orcamento_*.json', {
  eager: true,
  import: 'default',
})
const partesDe = (arquivo: string): PartesDoPacote => {
  const json = Object.entries(JSONS).find(([caminho]) => caminho.endsWith(arquivo))?.[1]
  if (!json) throw new Error(`modelo ${arquivo} não encontrado`)
  return Object.fromEntries(
    Object.entries(json).map(([parte, b64]) => [parte, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]),
  )
}
const PADRAO = partesDe('orcamento_padrao.json')
const COORDENACAO = partesDe('orcamento_fernanda.json')

const docx = (corpo: string) =>
  zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${corpo}</w:body></w:document>`),
  })
const p = (...textos: string[]) => `<w:p><w:r>${textos.map((t) => `<w:t>${t}</w:t>`).join('')}</w:r></w:p>`

describe('abrirPacote', () => {
  it('abre os modelos e devolve nulo para o que não é zip', () => {
    const bytes = zipSync(PADRAO)
    const partes = abrirPacote(bytes)
    expect(partes && Object.keys(partes)).toContain('word/document.xml')
    expect(abrirPacote(new Uint8Array([1, 2, 3, 4]))).toBeNull()
  })

  it('lê o texto de uma parte; parte ausente = nulo', () => {
    expect(textoDaParte(PADRAO, 'word/document.xml')).toMatch(/^<\?xml/)
    expect(textoDaParte(PADRAO, 'word/nao-existe.xml')).toBeNull()
  })
})

describe('textosDoDocumento', () => {
  it('junta os trechos de cada parágrafo e decodifica entidades', () => {
    const xml = `<w:body>${p('Atenciosamente', ',')}<w:p/>${p('Ana &amp; Bia', ' &#8211; ok')}<w:tbl/></w:body>`
    expect(textosDoDocumento(xml)).toEqual({
      trechos: ['Atenciosamente', ',', 'Ana & Bia', ' – ok'],
      paragrafos: ['Atenciosamente,', '', 'Ana & Bia – ok'],
    })
  })

  it('não confunde w:pPr, w:tab e w:tbl com parágrafo e texto', () => {
    const xml =
      '<w:p w14:paraId="1"><w:pPr><w:pStyle w:val="x"/></w:pPr><w:r><w:tab/><w:t xml:space="preserve"> a </w:t></w:r></w:p>'
    expect(textosDoDocumento(xml)).toEqual({ trechos: [' a '], paragrafos: [' a '] })
  })
})

describe('conferirModelo', () => {
  it('aceita os dois modelos, cada um no seu layout', () => {
    expect(conferirModelo(PADRAO, 'padrao')).toEqual([])
    expect(conferirModelo(COORDENACAO, 'coordenacao')).toEqual([])
  })

  it('recusa o modelo do outro layout, com a lista do que falta', () => {
    const faltaNoPadrao = conferirModelo(COORDENACAO, 'padrao')
    expect(faltaNoPadrao).toContain('"Número do Orçamento"')
    expect(faltaNoPadrao).toContain('"Especificar se é…"')
    expect(faltaNoPadrao).not.toContain('"Condições de pagamento:"')
    const faltaNoCoordenacao = conferirModelo(PADRAO, 'coordenacao')
    expect(faltaNoCoordenacao).toEqual(
      expect.arrayContaining(['"SERVIÇO"', '"IDIOMA 1"', '"[Data atualizada]"', '"Chave PIX…"']),
    )
  })

  it('recusa um .docx qualquer e um pacote sem o texto do documento', () => {
    const qualquer = abrirPacote(docx(p('Contrato de prestação de serviços')))
    if (!qualquer) throw new Error('zip de teste não abriu')
    const faltas = conferirModelo(qualquer, 'padrao')
    expect(faltas).toContain('"Valor total:"')
    expect(faltas).toContain('nome e cargo depois de "Atenciosamente,"')
    expect(conferirModelo({ '[Content_Types].xml': strToU8('<Types/>') }, 'coordenacao')).toEqual([
      'o texto do documento Word',
    ])
  })

  it('exige nome e cargo depois de "Atenciosamente,"', () => {
    const so = (depois: string) => abrirPacote(docx(p('Atenciosamente,') + depois)) as PartesDoPacote
    const assinatura = (partes: PartesDoPacote) =>
      conferirModelo(partes, 'coordenacao').includes('nome e cargo depois de "Atenciosamente,"')
    expect(assinatura(so(p('Nome') + p('Cargo')))).toBe(false)
    expect(assinatura(so(`${p('Nome')}<w:p/>`))).toBe(true)
  })
})
