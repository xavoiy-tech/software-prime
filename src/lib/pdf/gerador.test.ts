import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { MODELOS_WORD } from '@/testes/modelosWord'
import { item } from '@/testes/orcamento'
import { conteudoDoWord } from '@/testes/word'
import { bytesDoPdf, type PdfMake, prepararPdfMake } from './gerador'
import { montarPdf } from './montarPdf'

// As letras como dados embutidos (no navegador vêm por endereço, em gerarPdf.ts); o pdfmake é o do navegador.
const LETRAS = import.meta.glob<string>('./fontes/*.ttf', { query: '?inline', import: 'default', eager: true })

let pdfmake: PdfMake
beforeAll(async () => {
  pdfmake = await prepararPdfMake(async (arquivo) => {
    const dados = LETRAS[`./fontes/${arquivo}`]
    if (!dados) throw new Error(`letra ${arquivo} não encontrada`)
    return dados.slice(dados.indexOf(',') + 1)
  })
})

/** Gera o PDF e lê o texto de cada página (com o pdf.js, como um leitor de PDF). */
async function gerar(c: ConteudoDoWord): Promise<{ bytes: Uint8Array; paginas: string[][] }> {
  const bytes = await bytesDoPdf(pdfmake, montarPdf(MODELOS_WORD[c.layout], c).definicao)
  const doc = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise
  const paginas: string[][] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent()
    const linhas: string[] = []
    let linha = ''
    for (const i of items) {
      if (!('str' in i)) continue
      linha += i.str
      if (i.hasEOL) {
        linhas.push(linha.trim())
        linha = ''
      }
    }
    if (linha.trim()) linhas.push(linha.trim())
    paginas.push(linhas.filter(Boolean))
  }
  return { bytes, paginas }
}

const simples = (resto = {}) =>
  item('simples', 'en', ['pt'], { quantidadeArquivos: 2, nomesArquivos: ['contrato.pdf', 'certidão.pdf'], ...resto })

const CENARIOS: Record<string, () => ConteudoDoWord> = {
  'empresa com um serviço no padrão': () =>
    conteudoDoWord({ itens: [simples({ formatacao: 'diagramacao' })], numero: '34398' }),
  'opções com desconto na coordenação': () =>
    conteudoDoWord(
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
    ),
  'empresa estrangeira em dólar': () =>
    conteudoDoWord(
      { itens: [simples()], moeda: 'USD', numero: '34410' },
      {
        cliente: { tipo: 'estrangeira', nome: 'Fictional Corp', contato: 'John Doe' },
        condicao: 'À vista · emissão de invoice',
        formaPagamento: 'Transferência internacional',
      },
    ),
}

describe('arquivo PDF (T-67, Node, o pdfmake do navegador)', () => {
  for (const [nome, cenario] of Object.entries(CENARIOS)) {
    it(`${nome}: PDF de 1 página, com acentos, moeda e número legíveis`, async () => {
      const c = cenario()
      const { bytes, paginas } = await gerar(c)
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
      expect(paginas).toHaveLength(1)
      const texto = paginas[0].join('\n')
      expect(texto).toContain(`Orçamento: ${c.numero}`)
      expect(texto).toContain('São Paulo, 5 de dezembro de 2026')
      expect(texto).toMatch(/Tradução Simples/)
      expect(texto).toMatch(/Inglês\s*→\s*Português/)
      expect(texto).toMatch(/CNPJ: /)
      expect(texto).not.toContain('?')
      if (c.layout === 'coordenacao') expect(texto).toContain('Revisão')
      expect(paginas[0]).toMatchSnapshot()
    })
  }

  it('dólar: "US$" e nenhum "R$"', async () => {
    const { paginas } = await gerar(CENARIOS['empresa estrangeira em dólar']())
    const texto = paginas[0].join('\n')
    expect(texto).toMatch(/US\$\s100,00/)
    expect(texto).not.toContain('R$')
  })

  it('orçamento longo (15 serviços): mais de uma página, cabeçalho em todas, nenhum serviço cortado', async () => {
    const itens = Array.from({ length: 15 }, (_, k) =>
      simples({ nomesArquivos: [`arquivo-${k + 1}-a.pdf`, `arquivo-${k + 1}-b.pdf`] }),
    )
    const { paginas } = await gerar(conteudoDoWord({ itens, numero: '34500' }))
    expect(paginas.length).toBeGreaterThan(1)
    for (const p of paginas) expect(p.some((l) => l.startsWith('CNPJ: '))).toBe(true)
    // Os dois arquivos de cada serviço ficam na mesma página que o título dele.
    for (let k = 1; k <= 15; k++) {
      const pagina = paginas.findIndex((p) => p.some((l) => l.includes(`arquivo-${k}-a.pdf`)))
      expect(pagina).toBeGreaterThan(-1)
      expect(paginas[pagina].some((l) => l.includes(`arquivo-${k}-b.pdf`))).toBe(true)
    }
    const titulos = paginas.map((p) => p.filter((l) => l.startsWith('Tradução Simples')).length)
    expect(titulos.reduce((a, b) => a + b, 0)).toBe(15)
    expect(paginas[paginas.length - 1].join('\n')).toContain('Atenciosamente,')
  })
})
