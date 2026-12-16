import { strFromU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import type { ConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { item } from '@/testes/orcamento'
import { conteudoDoWord } from '@/testes/word'
import { conferirModelo } from './conferirModelo'
import { lerXml, textoDe, todos, W, W14 } from './dom'
import { dimensoesDaImagem, tamanhoDaAssinatura } from './imagem'
import type { PartesDoPacote } from './pacote'
import { paragrafosDoDocumento, preencherModeloWord } from './preencherModelo'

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
const MODELOS = { padrao: partesDe('orcamento_padrao.json'), coordenacao: partesDe('orcamento_fernanda.json') }

/** PNG mínimo de 200 × 100 (só o cabeçalho importa para o tamanho; o conteúdo não é desenhado no teste). */
function pngDeTeste(largura: number, altura: number): Uint8Array {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const v = new DataView(b.buffer)
  v.setUint32(16, largura)
  v.setUint32(20, altura)
  return b
}

interface Resultado {
  partes: PartesDoPacote
  xml: string
  paragrafos: string[]
  /** Texto de cada linha de tabela (as células juntas). */
  linhas: string[]
  texto: string
}

function gerar(c: ConteudoDoWord, imagem: Uint8Array | null = null): Resultado {
  const dimensoes = imagem ? dimensoesDaImagem(imagem) : null
  const bytes = preencherModeloWord(MODELOS[c.layout], c, imagem && dimensoes ? { bytes: imagem, dimensoes } : null)
  const partes = unzipSync(bytes)
  const xml = strFromU8(partes['word/document.xml'])
  const paragrafos = paragrafosDoDocumento(xml)
  const linhas = todos(lerXml(xml), 'tr').map((tr) => textoDe(tr))
  return { partes, xml, paragrafos, linhas, texto: paragrafos.join('\n') }
}

/** Textos do modelo que nunca podem sobrar no documento (critério de aceite). */
const SOBRAS = [
  /\[[^\]]*\]?/,
  /Especificar se é/,
  /SERVIÇO/,
  /IDIOMA 1/,
  /Número do [Oo]rçamento/,
  /rascunho/i,
  /Leonardo Peixoto/,
  /Fernanda Aiello/,
  /Consultor Comercial/,
  /Managing Partner/,
  /xavoiy/,
  /se aplicável/,
  /\betc\b/,
]

/** Conferências que valem para todo cenário. */
function conferirTudo(r: Resultado, c: ConteudoDoWord) {
  for (const s of SOBRAS) expect(r.texto, `sobrou ${s}`).not.toMatch(s)
  expect(r.xml).not.toContain('w:highlight')
  expect(r.paragrafos.filter((p) => p.startsWith('Orçamento: '))).toEqual([`Orçamento: ${c.numero}`])
  // XML válido, ids de parágrafo sem repetição, zip que abre de novo e começa pelos tipos.
  const doc = lerXml(r.xml)
  const ids = todos(doc, '*', '*')
    .map((e) => e.getAttributeNS(W14, 'paraId'))
    .filter(Boolean)
  expect(new Set(ids).size).toBe(ids.length)
  // `w:id` das caixas de seleção clonadas: sem repetir, inteiros de 32 bits.
  const wIds = todos(doc, 'id').map((e) => e.getAttributeNS(W, 'val'))
  expect(new Set(wIds).size).toBe(wIds.length)
  for (const id of wIds) expect(Math.abs(Number(id))).toBeLessThan(2 ** 31)
  expect(Object.keys(unzipSync(zipSync(r.partes)))).toContain('word/document.xml')
  return doc
}

const simples = (resto = {}) =>
  item('simples', 'en', ['pt'], { quantidadeArquivos: 2, nomesArquivos: ['contrato.pdf', 'certidão.pdf'], ...resto })

describe('conferirModelo', () => {
  it('aceita os dois modelos e recusa um .docx qualquer', () => {
    expect(conferirModelo(MODELOS.padrao, 'padrao')).toEqual([])
    expect(conferirModelo(MODELOS.coordenacao, 'coordenacao')).toEqual([])
    expect(conferirModelo(MODELOS.coordenacao, 'padrao').length).toBeGreaterThan(0)
  })
})

describe('modelo padrão', () => {
  it('empresa com um serviço: cabeçalho, serviço, valores, prazo, condição, forma de pagamento e assinatura', () => {
    const c = conteudoDoWord({ itens: [simples({ formatacao: 'texto_corrido' })], numero: '34398' })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toEqual(
      expect.arrayContaining([
        'Orçamento: 34398',
        'São Paulo, 5 de dezembro de 2026',
        'Carla Dias',
        'Empresa Fictícia Ltda ',
        'Quantidade de arquivos: 2',
        '• contrato.pdf',
        '• certidão.pdf',
        'Valor total:',
        'R$ 100,00',
        'Prazo de entrega:',
        '2-3 dias úteis após a aprovação',
        'Condições de pagamento:',
        '15 dias após a emissão da nota fiscal',
        'Forma de pagamento:',
        'Boleto bancário',
        'Ana Souza',
        'Consultora de Projetos',
        'Prime Translations',
      ]),
    )
    expect(r.linhas).toContain('☒Tradução SimplesInglês⇢Português')
    // Formatação: "Texto corrido" no lugar de "Editoração", marcado; vídeo sai.
    expect(r.linhas).toEqual(expect.arrayContaining(['☒Texto corrido', '☐Não aplicável']))
    expect(r.texto).not.toMatch(/Se vídeo|SRT|Legenda embutida/)
    expect(r.texto).not.toContain('Valor total com desconto')
    expect(r.xml).toContain('w:fullDate="2026-12-05T00:00:00Z"')
    const valor = todos(lerXml(r.xml), 'tr').find((l) => textoDe(l).startsWith('Valor total:'))
    expect(valor && todos(valor, 'strike').length).toBe(0)
    // Ficam os dois logos do corpo; a imagem da assinatura do modelo saiu.
    expect(todos(lerXml(r.xml), 'drawing').length).toBe(2)
    expect(r.xml).not.toContain('name="Imagem 10"')
  })

  it('pessoa física: o nome no solicitante, sem empresa, e a chave Pix da configuração', () => {
    const c = conteudoDoWord({ itens: [simples()] }, { cliente: { tipo: 'pf', nome: 'João Teste', contato: null } })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toContain('João Teste')
    expect(r.texto).not.toContain('Nome da Empresa')
    expect(r.texto).not.toContain('Se for pessoa física')
    expect(r.paragrafos).toEqual(expect.arrayContaining(['Chave pix (CNPJ):', '11.222.333/0001-81']))
    expect(r.texto).not.toContain('Forma de pagamento')
  })

  it('pessoa física sem chave: a linha sai', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      { cliente: { tipo: 'pf', nome: 'João Teste', contato: null }, pix: { chave: null, tipo: null } },
    )
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.texto).not.toMatch(/Chave pix|Forma de pagamento/)
  })

  it('desconto: bruto riscado e valor com desconto; estimado no valor final', () => {
    const it = simples({
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          unidade: null,
          cotacao: { fornecedor: null, fornecedorValor: 1, estimada: true },
        } as never,
      ],
    })
    const c = conteudoDoWord({ itens: [it], subtotais: [100000], bruto: 100000, total: 90000, desconto: 10000 })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toEqual(
      expect.arrayContaining(['R$ 1.000,00', 'Valor total com desconto:', 'R$ 900,00 (valor estimado, a confirmar)']),
    )
    const linhas = todos(lerXml(r.xml), 'tr')
    const riscada = linhas.find((l) => l.textContent?.includes('1.000,00'))
    const comDesconto = linhas.find((l) => l.textContent?.includes('900,00'))
    expect(riscada && todos(riscada, 'strike').length).toBeGreaterThan(0)
    expect(comDesconto && todos(comDesconto, 'strike').length).toBe(0)
  })

  it('vídeo com SRT e duração; sem Simples nem Certificada, as linhas de formatação saem', () => {
    const video = item('video', 'en', ['pt'], { videos: [{ duracaoSeg: 4800 }], legenda: true, legendaTipo: 'srt' })
    const c = conteudoDoWord({ itens: [video] })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toContain('Quantidade de vídeos: 1 (1h20 no total)')
    expect(r.texto).not.toContain('Se tradução/versão simples')
    expect(r.texto).not.toContain('Editoração')
    expect(r.linhas).toEqual(
      expect.arrayContaining(['☒SRT', '☐Legenda embutida', '☐Transcrição de vídeo', '☐Não aplicável']),
    )
    expect(r.xml.match(/w14:checked w14:val="1"/g)?.length).toBe(2) // o serviço e o SRT
  })

  it('só interpretação: "Evento:" e sem linha de prazo', () => {
    const c = conteudoDoWord({
      itens: [item('interpretacao', 'en', ['pt'], { eventos: [{ data: null, inicio: null, fim: null }] })],
    })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toContain('Evento: a definir')
    expect(r.texto).not.toContain('Prazo')
  })

  it('apostilamento: sem idiomas e sem seta', () => {
    const c = conteudoDoWord({
      itens: [
        item('apostilamento', null, [], { apostilamento: { quantidade: 3, valorCartorio: null, taxaServico: null } }),
      ],
    })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.linhas).toContain('☒Apostilamento')
    expect(r.texto).not.toContain('⇢')
    expect(r.paragrafos).toContain('Quantidade de apostilas: 3')
  })

  it('prévia: o texto logo depois da tabela das condições', () => {
    const previa = 'Orçamento prévio, considerando 3 páginas previstas.'
    const c = conteudoDoWord({ itens: [simples()] }, { previa })
    const r = gerar(c)
    conferirTudo(r, c)
    const i = r.paragrafos.indexOf(previa)
    expect(i).toBeGreaterThan(r.paragrafos.indexOf('Boleto bancário'))
    expect(r.paragrafos[i + 1]).toBe('')
  })

  it('com opções: valor e prazo de cada opção, sem valor total', () => {
    const c = conteudoDoWord({
      itens: [simples(), item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })],
      comOpcoes: true,
      descontoAtivo: true,
      opcoes: [
        {
          bruto: 20000,
          total: 18000,
          prazo: { tipo: 'ideal', prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false },
        },
        {
          bruto: 30000,
          total: 30000,
          prazo: { tipo: 'ideal', prazoDias: 4, prazo: null, prazoHora: null, soInterpretacao: false },
        },
      ],
    })
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.texto).not.toContain('Valor total')
    expect(r.texto).not.toContain('Prazo de entrega')
    const de = r.linhas.indexOf('☒Opção 1 – Tradução SimplesInglês⇢Português')
    const ate = r.linhas.indexOf('☒Opção 2 – Tradução JuramentadaInglês⇢Português')
    expect(de).toBeGreaterThan(-1)
    expect(r.linhas.slice(de, ate)).toEqual([
      '☒Opção 1 – Tradução SimplesInglês⇢Português',
      'Quantidade de arquivos: 2• contrato.pdf• certidão.pdf',
      'Valor:R$ 200,00',
      'Valor com desconto:R$ 180,00',
      'Prazo:2-3 dias úteis após a aprovação',
    ])
    expect(r.linhas.slice(ate, ate + 5)).toEqual([
      '☒Opção 2 – Tradução JuramentadaInglês⇢Português',
      'Quantidade de arquivos: 1',
      'Valor:R$ 300,00',
      'Prazo:4-5 dias úteis após a aprovação',
      'Se tradução/versão simples em PDF ou imagem não editável:',
    ])
  })

  it('assinatura sem cargo: a linha do cargo sai', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      { assinatura: { nome: 'Bruno Lima', cargo: null, temImagem: false, avisos: ['cargo_nao_configurado'] } },
    )
    const r = gerar(c)
    conferirTudo(r, c)
    const i = r.paragrafos.indexOf('Bruno Lima')
    expect(r.paragrafos[i + 1]).toBe('Prime Translations')
  })

  it('com imagem: parte, relação, tipo e tamanho proporcional, logo acima do nome', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      { assinatura: { nome: 'Ana Souza', cargo: 'Consultora', temImagem: true, avisos: [] } },
    )
    const r = gerar(c, pngDeTeste(200, 100))
    conferirTudo(r, c)
    expect(r.partes['word/media/assinatura.png']).toBeDefined()
    expect(strFromU8(r.partes['word/_rels/document.xml.rels'])).toMatch(
      /Id="rIdAssinatura1"[^>]*Target="media\/assinatura.png"|Target="media\/assinatura.png"[^>]*Id="rIdAssinatura1"/,
    )
    expect(strFromU8(r.partes['[Content_Types].xml'])).toMatch(/Extension="png"/i)
    const { cx, cy } = tamanhoDaAssinatura({ largura: 200, altura: 100 })
    expect(cy).toBe(872314)
    expect(cx).toBe(1744628)
    expect(r.xml).toContain(`<wp:extent cx="${cx}" cy="${cy}"/>`)
    const doc = lerXml(r.xml)
    const desenho = todos(doc, 'drawing').find((d) => d.toString().includes('rIdAssinatura1'))
    let p = desenho?.parentNode
    while (p && (p as { localName?: string }).localName !== 'p') p = p.parentNode
    let seguinte = p?.nextSibling
    while (seguinte && seguinte.nodeType !== 1) seguinte = seguinte.nextSibling
    expect(seguinte?.textContent).toBe('Ana Souza')
    expect(Object.keys(r.partes)[0]).toBe('[Content_Types].xml')
  })

  it('imagem larga: limitada a 6,3 cm de largura', () => {
    expect(tamanhoDaAssinatura({ largura: 1000, altura: 100 })).toEqual({ cx: 2268000, cy: 226800 })
  })
})

describe('modelo da coordenação', () => {
  const coord = { layout: 'coordenacao' as const }

  it('empresa: "contato – cliente", serviço, valor, prazo, condição; sem linha do Pix', () => {
    const c = conteudoDoWord({ itens: [simples()], numero: '34400' }, coord)
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toEqual(
      expect.arrayContaining([
        'Orçamento: 34400',
        'São Paulo, 5 de dezembro de 2026',
        'Carla Dias – Empresa Fictícia Ltda',
        'Quantidade de arquivos: 2',
        '• contrato.pdf',
        'Valor:',
        'R$ 100,00',
        '15 dias após a emissão da nota fiscal',
        'Ana Souza',
        'Consultora de Projetos',
      ]),
    )
    expect(r.texto).not.toMatch(/Chave PIX|Chave pix/i)
    expect(r.linhas).toContain('☒Tradução SimplesInglês⇢Português')
  })

  it('pessoa física: a linha do Pix do modelo é trocada pela chave da configuração', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      {
        ...coord,
        cliente: { tipo: 'pf', nome: 'João Teste', contato: null },
        pix: { chave: 'pix@ficticio.com', tipo: 'email' },
      },
    )
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toContain('Chave pix: pix@ficticio.com')
    expect(r.paragrafos).toContain('João Teste')
  })

  it('opções com desconto: valor riscado e valor com desconto por opção; condições numa célula só', () => {
    const c = conteudoDoWord(
      {
        itens: [simples(), item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })],
        comOpcoes: true,
        descontoAtivo: true,
        opcoes: [
          {
            bruto: 20000,
            total: 18000,
            prazo: { tipo: 'ideal', prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false },
          },
          {
            bruto: 30000,
            total: 30000,
            prazo: { tipo: 'ideal', prazoDias: 4, prazo: null, prazoHora: null, soInterpretacao: false },
          },
        ],
      },
      coord,
    )
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos).toContain('Condições de pagamento: 15 dias após a emissão da nota fiscal')
    expect(r.texto).not.toContain('Prazo de entrega')
    expect(r.paragrafos).toEqual(expect.arrayContaining(['Valor com desconto:', 'R$ 180,00', 'Prazo:']))
  })

  it('desconto sem opções: "Valor:" riscado e "Valor com desconto:"', () => {
    const c = conteudoDoWord(
      { itens: [simples()], subtotais: [100000], bruto: 100000, total: 90000, desconto: 10000 },
      coord,
    )
    const r = gerar(c)
    conferirTudo(r, c)
    const linhas = todos(lerXml(r.xml), 'tr')
    const riscada = linhas.find((l) => l.textContent?.includes('1.000,00'))
    const comDesconto = linhas.find((l) => l.textContent?.includes('Valor com desconto:'))
    expect(riscada && todos(riscada, 'strike').length).toBeGreaterThan(0)
    expect(comDesconto?.textContent).toContain('R$ 900,00')
    expect(comDesconto && todos(comDesconto, 'strike').length).toBe(0)
  })
})

describe('forma de entrega e valor por arquivo (T-121)', () => {
  const nomesArquivos = ['contrato.pdf', 'certidão.pdf']
  const juramentada = (resto = {}) =>
    item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 2,
      nomesArquivos,
      entrega: 'fisico',
      extras: { apostila: true, envio: { meio: 'correios' } } as never,
      ...resto,
    })
  const ENTREGA = 'Forma de entrega: Via física + apostilamento · envio por Correios'
  const comValor = {
    valorPorArquivo: true,
    arquivosComValor: [
      [
        { nome: 'contrato.pdf', valor: 12000 },
        { nome: 'certidão.pdf', valor: 18000 },
      ],
    ],
  }

  for (const layout of ['padrao', 'coordenacao'] as const) {
    it(`${layout}: arquivos com valor e a entrega logo depois deles`, () => {
      const c = conteudoDoWord({ itens: [juramentada()], ...comValor }, { layout })
      const r = gerar(c)
      conferirTudo(r, c)
      const i = r.paragrafos.indexOf('• contrato.pdf: R$ 120,00')
      expect(r.paragrafos.slice(i - 1, i + 3)).toEqual([
        'Quantidade de arquivos: 2',
        '• contrato.pdf: R$ 120,00',
        '• certidão.pdf: R$ 180,00',
        ENTREGA,
      ])
    })

    it(`${layout}: sem nomes, entrega e "Valor:" depois da quantidade, nesta ordem`, () => {
      const c = conteudoDoWord({ itens: [juramentada({ nomesArquivos: [] })], valorPorArquivo: true }, { layout })
      const r = gerar(c)
      conferirTudo(r, c)
      const i = r.paragrafos.indexOf('Quantidade de arquivos: 2')
      expect(r.paragrafos.slice(i, i + 3)).toEqual(['Quantidade de arquivos: 2', ENTREGA, 'Valor: R$ 100,00'])
    })

    it(`${layout}: serviço não juramentado sem "Forma de entrega"`, () => {
      const c = conteudoDoWord({ itens: [simples()] }, { layout })
      expect(gerar(c).texto).not.toContain('Forma de entrega')
    })
  }
})

describe('extras em linha própria e urgência (T-175)', () => {
  const nomesArquivos = ['contrato.pdf', 'certidão.pdf']
  const juramentada = (resto = {}) =>
    item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 2,
      nomesArquivos,
      entrega: 'fisico',
      extras: { apostila: true, envio: { meio: 'correios' } } as never,
      ...resto,
    })
  const linhasDeValor = [
    [
      { tipo: 'servico' as const, destino: null, centavos: 30000 },
      { tipo: 'apostila' as const, destino: null, centavos: 2000 },
      { tipo: 'envio' as const, destino: null, centavos: 3000 },
    ],
  ]
  const comExtras = {
    valorPorArquivo: true,
    arquivosComValor: [
      [
        { nome: 'contrato.pdf', valor: 12000 },
        { nome: 'certidão.pdf', valor: 18000 },
      ],
    ],
    subtotais: [35000],
    linhasDosItens: linhasDeValor,
    bruto: 35000,
    total: 35000,
  }
  const urgente = { urgente: true, urgenciaPct: 2000, urgenciaValor: 6000, bruto: 41000, total: 41000 }
  const ENTREGA = 'Forma de entrega: Via física + apostilamento · envio por Correios'

  for (const layout of ['padrao', 'coordenacao'] as const) {
    it(`${layout}: cada extra em uma linha, depois da entrega, e o total fecha`, () => {
      const c = conteudoDoWord({ itens: [juramentada()], ...comExtras }, { layout })
      const r = gerar(c)
      conferirTudo(r, c)
      const i = r.paragrafos.indexOf('• contrato.pdf: R$\u00a0120,00')
      expect(r.paragrafos.slice(i, i + 5)).toEqual([
        '• contrato.pdf: R$\u00a0120,00',
        '• certidão.pdf: R$\u00a0180,00',
        ENTREGA,
        'Apostilamento: R$\u00a020,00',
        'Envio por Correios: R$\u00a030,00',
      ])
      expect(r.texto).toContain('R$\u00a0350,00')
      expect(r.texto).not.toContain('Taxa de urgência')
    })

    it(`${layout}: a urgência numa linha antes do total, não riscada`, () => {
      const c = conteudoDoWord({ itens: [juramentada()], ...comExtras, ...urgente }, { layout })
      const r = gerar(c)
      const doc = conferirTudo(r, c)
      const total = layout === 'padrao' ? 'Valor total:' : 'Valor:'
      const linhas = todos(doc, 'tr').map((tr) => textoDe(tr))
      const i = linhas.findIndex((l) => l.startsWith('Taxa de urgência (20%):'))
      expect(i).toBeGreaterThan(-1)
      expect(linhas[i]).toBe('Taxa de urgência (20%):R$\u00a060,00')
      expect(linhas[i + 1]).toBe(`${total}R$\u00a0410,00`)
      const trUrgencia = todos(doc, 'tr')[i]
      expect(todos(trUrgencia, 'strike').length).toBe(0)
    })

    it(`${layout}: com desconto, a urgência vem antes do valor riscado`, () => {
      const c = conteudoDoWord(
        { itens: [juramentada()], ...comExtras, ...urgente, total: 36900, desconto: 4100 },
        { layout },
      )
      const r = gerar(c)
      conferirTudo(r, c)
      const linhas = r.linhas
      const i = linhas.findIndex((l) => l.startsWith('Taxa de urgência (20%):'))
      expect(linhas.slice(i, i + 3)).toEqual([
        'Taxa de urgência (20%):R$\u00a060,00',
        layout === 'padrao' ? 'Valor total:R$\u00a0410,00' : 'Valor:R$\u00a0410,00',
        layout === 'padrao' ? 'Valor total com desconto:R$\u00a0369,00' : 'Valor com desconto:R$\u00a0369,00',
      ])
    })

    it(`${layout}: com opções, a urgência e o aviso de estimado ficam na própria opção`, () => {
      const prazo = { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false }
      const c = conteudoDoWord(
        {
          itens: [juramentada(), item('revisao', 'es', [], { quantidadeArquivos: 1 })],
          ...comExtras,
          linhasDosItens: [linhasDeValor[0], [{ tipo: 'servico' as const, destino: null, centavos: 20000 }]],
          subtotais: [35000, 20000],
          urgente: true,
          urgenciaPct: 2000,
          comOpcoes: true,
          opcoes: [
            { bruto: 41000, total: 41000, urgencia: 6000, prazo },
            { bruto: 24000, total: 24000, urgencia: 4000, prazo },
          ],
        },
        { layout },
      )
      const r = gerar(c)
      conferirTudo(r, c)
      expect(r.linhas).toContain('Taxa de urgência (20%):R$\u00a060,00')
      expect(r.linhas).toContain('Taxa de urgência (20%):R$\u00a040,00')
      expect(r.paragrafos).toContain('Envio por Correios: R$\u00a030,00')
    })
  }
})

describe('instantâneos do texto', () => {
  it('empresa com um serviço no padrão', () => {
    const c = conteudoDoWord({ itens: [simples({ formatacao: 'diagramacao' })], numero: '34398' })
    expect(gerar(c).paragrafos.filter(Boolean)).toMatchSnapshot()
  })

  it('opções com desconto na coordenação', () => {
    const c = conteudoDoWord(
      {
        itens: [simples(), item('revisao', 'es', [], { quantidadeArquivos: 1 })],
        comOpcoes: true,
        descontoAtivo: true,
        opcoes: [
          {
            bruto: 20000,
            total: 18000,
            prazo: { tipo: 'ideal', prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false },
          },
          {
            bruto: 30000,
            total: 27000,
            prazo: { tipo: 'data', prazoDias: null, prazo: '2027-04-21', prazoHora: '18:00', soInterpretacao: false },
          },
        ],
      },
      { layout: 'coordenacao' },
    )
    expect(gerar(c).paragrafos.filter(Boolean)).toMatchSnapshot()
  })

  it('empresa estrangeira em reais', () => {
    const c = conteudoDoWord(
      { itens: [simples()], moeda: 'BRL', numero: '34410' },
      {
        cliente: { tipo: 'estrangeira', nome: 'Fictional Corp', contato: 'John Doe' },
        condicao: 'À vista · emissão de invoice',
        formaPagamento: 'Transferência internacional',
      },
    )
    const r = gerar(c)
    conferirTudo(r, c)
    expect(r.paragrafos.filter(Boolean)).toMatchSnapshot()
  })
})
