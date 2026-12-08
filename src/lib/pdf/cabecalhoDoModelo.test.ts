import { strFromU8, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { MODELOS_WORD } from '@/testes/modelosWord'
import type { PartesDoPacote } from '../word/pacote'
import {
  type BlocoDoModelo,
  type CabecalhoDoModelo,
  cabecalhoDoModelo,
  type ImagemDoModelo,
  lerModeloDoPdf,
} from './cabecalhoDoModelo'

/** Texto de cada parágrafo do cabeçalho (os de dentro das tabelas também), em ordem. */
function linhas(blocos: readonly BlocoDoModelo[]): string[] {
  return blocos.flatMap((b) =>
    b.tipo === 'paragrafo'
      ? [b.trechos.map((t) => t.texto).join('')]
      : b.linhas.flatMap((l) => l.flatMap((c) => linhas(c.blocos))),
  )
}

function imagens(blocos: readonly BlocoDoModelo[]): ImagemDoModelo[] {
  return blocos.flatMap((b) =>
    b.tipo === 'paragrafo' ? b.imagens : b.linhas.flatMap((l) => l.flatMap((c) => imagens(c.blocos))),
  )
}

/** Cópia do modelo com uma parte XML trocada. */
function trocar(partes: PartesDoPacote, parte: string, troca: (xml: string) => string): PartesDoPacote {
  return { ...partes, [parte]: strToU8(troca(strFromU8(partes[parte]))) }
}

describe('cabeçalho do modelo (T-67, Plano 2)', () => {
  for (const layout of ['padrao', 'coordenacao'] as const) {
    it(`${layout}: endereço, telefone, CNPJ, e-mail e logotipo do cabeçalho padrão`, () => {
      const c = cabecalhoDoModelo(MODELOS_WORD[layout]) as CabecalhoDoModelo
      expect(c).not.toBeNull()
      const texto = linhas(c.blocos).filter(Boolean)
      expect(texto).toHaveLength(6)
      expect(texto[0]).toMatch(/^Rua /)
      expect(texto.some((t) => t.startsWith('Telefone: '))).toBe(true)
      expect(texto.some((t) => /^CNPJ: \d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(t))).toBe(true)
      expect(texto.some((t) => t.startsWith('E-mail: '))).toBe(true)
      const [logo, ...resto] = imagens(c.blocos)
      expect(resto).toEqual([])
      expect(logo.dataUrl).toMatch(/^data:image\/(png|jpeg);base64,/)
      expect(logo.largura).toBeGreaterThan(50)
      expect(logo.altura).toBeGreaterThan(30)
      // Texto do cabeçalho em 8 pt, alinhado à direita, como no modelo.
      const tabela = c.blocos[0]
      expect(tabela.tipo).toBe('tabela')
      const endereco = tabela.tipo === 'tabela' ? tabela.linhas[0][1].blocos[0] : null
      expect(endereco).toMatchObject({ alinhamento: 'right', tamanho: 8 })
    })
  }

  it('trocar o modelo troca o cabeçalho (nada fica no código)', () => {
    const outro = trocar(MODELOS_WORD.padrao, 'word/header2.xml', (xml) =>
      xml.replace(/CNPJ: [^<]*/, 'CNPJ: 11.222.333/0001-81'),
    )
    expect(linhas((cabecalhoDoModelo(outro) as CabecalhoDoModelo).blocos)).toContain('CNPJ: 11.222.333/0001-81')
  })

  it('sem cabeçalho, ou com cabeçalho ilegível: nulo', () => {
    const semReferencia = trocar(MODELOS_WORD.padrao, 'word/document.xml', (xml) =>
      xml.replace(/<w:headerReference [^>]*\/>/g, ''),
    )
    expect(cabecalhoDoModelo(semReferencia)).toBeNull()
    const quebrado = trocar(MODELOS_WORD.padrao, 'word/header2.xml', (xml) => xml.slice(0, 200))
    expect(cabecalhoDoModelo(quebrado)).toBeNull()
    const { 'word/header2.xml': _, ...semParte } = MODELOS_WORD.padrao
    expect(cabecalhoDoModelo(semParte)).toBeNull()
    expect(lerModeloDoPdf(semParte, 'padrao').cabecalho).toBeNull()
  })
})

describe('página, faixas e textos fixos do modelo', () => {
  it('padrão: A4 com as margens do modelo, faixas do corpo só na primeira página', () => {
    const l = lerModeloDoPdf(MODELOS_WORD.padrao, 'padrao')
    expect(l.pagina).toEqual({
      largura: 595.3,
      altura: 841.9,
      margens: { topo: 148.85, direita: 54, base: 72, esquerda: 54, cabecalho: 35.4 },
    })
    expect(l.decoracao.map((d) => [d.rotacao, d.todasAsPaginas])).toEqual([
      [270, false],
      [90, false],
    ])
    // Faixas em pé, uma em cada lado, centradas na altura da página.
    const [direita, esquerda] = l.decoracao
    expect(direita.centroX).toBeGreaterThan(l.pagina.largura - 30)
    expect(esquerda.centroX).toBeLessThan(30)
    expect(direita.centroY).toBeCloseTo(l.pagina.altura / 2)
  })

  it('coordenação: faixas do cabeçalho, em todas as páginas', () => {
    const l = lerModeloDoPdf(MODELOS_WORD.coordenacao, 'coordenacao')
    expect(l.decoracao).toHaveLength(2)
    expect(l.decoracao.every((d) => d.todasAsPaginas)).toBe(true)
  })

  for (const layout of ['padrao', 'coordenacao'] as const) {
    it(`${layout}: cidade da data, textos fixos até "Atenciosamente," e o estilo do nome e do cargo`, () => {
      const l = lerModeloDoPdf(MODELOS_WORD[layout], layout)
      expect(l.antesDaData).toBe('São Paulo, ')
      const fixos = l.textosFixos.map((p) => p.trechos.map((t) => t.texto).join(''))
      expect(fixos[fixos.length - 1]).toBe('Atenciosamente,')
      expect(fixos.some((t) => t.includes('A aprovação deverá ser confirmada até 17h00'))).toBe(true)
      expect(fixos.some((t) => t.startsWith('Em caso de dúvidas'))).toBe(true)
      // Nada da tabela de valores nem do nome de quem assina no modelo.
      expect(fixos.join('\n')).not.toMatch(/Condições de pagamento|Chave PIX|\[/)
      expect(l.assinatura).not.toBeNull()
    })
  }

  it('estilos da assinatura: negrito no padrão; a letra manuscrita da coordenação marcada como especial', () => {
    const padrao = lerModeloDoPdf(MODELOS_WORD.padrao, 'padrao')
    expect(padrao.assinatura).toMatchObject({
      nome: { negrito: true, tamanho: 10, especial: false },
      cargo: { negrito: false, tamanho: 10 },
    })
    expect(padrao.assinatura?.largura).toBeCloseTo(212.65)
    expect(padrao.depoisDoCargo.map((p) => p.trechos.map((t) => t.texto).join(''))).toEqual(['Prime Translations'])
    const coordenacao = lerModeloDoPdf(MODELOS_WORD.coordenacao, 'coordenacao')
    expect(coordenacao.assinatura).toMatchObject({ nome: { especial: true, tamanho: 28 }, largura: null })
    expect(coordenacao.depoisDoCargo).toEqual([])
  })
})
