import { describe, expect, it } from 'vitest'
import {
  type EntradaValorPorArquivo,
  itemTemValorPorArquivo,
  valorDaFormatacao,
  valorDoServicoDoPrimeiroDestino,
  valorPorArquivo,
} from './valorPorArquivo'

const arq = (nome: string, palavras: number | null, paginas: number | null = null) => ({ nome, palavras, paginas })

const BASE: EntradaValorPorArquivo = {
  moeda: 'BRL',
  arquivos: [arq('a.docx', 333), arq('b.docx', 333), arq('c.docx', 334)],
  unidade: 'palavra',
  preco: 850,
  taxaPorArquivo: 0,
  valorDoServico: 8_500,
  valorDaFormatacao: 0,
  externo: false,
}
const com = (e: Partial<EntradaValorPorArquivo>): EntradaValorPorArquivo => ({ ...BASE, ...e })

describe('valor da tradução por arquivo (R13, R14)', () => {
  it('333, 333 e 334 palavras × R$ 0,0850: 2831 + 2831 + 2839 contra 8500, o último vira 2838', () => {
    const r = valorPorArquivo(BASE)
    expect(r?.arquivos.map((a) => a.traducao)).toEqual([2_831, 2_831, 2_838])
    expect(r?.ajustado).toBe(true)
    expect(r?.diferencaDoServico).toBe(0)
    expect(r?.totalDoServico).toBe(8_500)
  })

  it('o resultado sai com a moeda do orçamento, em cada arquivo também', () => {
    const r = valorPorArquivo(com({ moeda: 'BRL' }))
    expect(r?.moeda).toBe('BRL')
    expect(r?.arquivos.every((a) => a.moeda === 'BRL')).toBe(true)
  })

  it('já fecha: nada a ajustar', () => {
    const r = valorPorArquivo(com({ valorDoServico: 8_501 }))
    expect(r?.arquivos.map((a) => a.traducao)).toEqual([2_831, 2_831, 2_839])
    expect(r?.ajustado).toBe(false)
    expect(r?.diferencaDoServico).toBe(0)
  })

  it('diferença de R$ 2,00 não ajusta e é devolvida; R$ 0,99 ajusta; R$ 1,00 não', () => {
    const dois = valorPorArquivo(com({ valorDoServico: 8_701 }))
    expect(dois?.ajustado).toBe(false)
    expect(dois?.diferencaDoServico).toBe(200)
    expect(dois?.arquivos[2].traducao).toBe(2_839)
    expect(valorPorArquivo(com({ valorDoServico: 8_600 }))?.ajustado).toBe(true)
    const exato = valorPorArquivo(com({ valorDoServico: 8_601 }))
    expect(exato?.ajustado).toBe(false)
    expect(exato?.diferencaDoServico).toBe(100)
  })

  it('diferença negativa pequena também vai para o último', () => {
    const r = valorPorArquivo(com({ valorDoServico: 8_450 }))
    expect(r?.arquivos[2].traducao).toBe(2_788)
    expect(r?.totalDoServico).toBe(8_450)
  })

  it('o ajuste que deixaria o último arquivo negativo não é feito', () => {
    const r = valorPorArquivo(com({ arquivos: [arq('a', 100), arq('b', 0)], valorDoServico: 800 }))
    expect(r?.arquivos.map((a) => a.traducao)).toEqual([850, 0])
    expect(r?.ajustado).toBe(false)
    expect(r?.diferencaDoServico).toBe(-50)
  })

  it('zero palavras é valor válido (só a taxa por arquivo)', () => {
    const r = valorPorArquivo(com({ arquivos: [arq('a', 0)], taxaPorArquivo: 1_200, valorDoServico: 1_200 }))
    expect(r?.arquivos[0].traducao).toBe(1_200)
    expect(r?.arquivos[0].palavras).toBe(0)
  })

  it('taxa por arquivo inteira em cada arquivo', () => {
    const r = valorPorArquivo(com({ taxaPorArquivo: 1_200, valorDoServico: 8_501 + 3_600 }))
    expect(r?.arquivos.map((a) => a.traducao)).toEqual([4_031, 4_031, 4_039])
    expect(r?.diferencaDoServico).toBe(0)
  })

  it('unidade lauda: laudas por arquivo com 2 casas', () => {
    // 1.234 palavras = 8,87 laudas; × R$ 35,10 = R$ 311,34
    const r = valorPorArquivo(
      com({ arquivos: [arq('a', 1_234)], unidade: 'lauda', preco: 351_000, valorDoServico: 31_134 }),
    )
    expect(r?.arquivos[0].traducao).toBe(31_134)
  })

  it('arquivo único recebe tudo', () => {
    const r = valorPorArquivo(com({ arquivos: [arq('a', 1_000)], valorDoServico: 8_500, valorDaFormatacao: 777 }))
    expect(r?.arquivos[0]).toEqual({
      nome: 'a',
      moeda: 'BRL',
      palavras: 1_000,
      traducao: 8_500,
      formatacao: 777,
      total: 9_277,
    })
  })

  it('estouro do inteiro seguro lança erro', () => {
    expect(() =>
      valorPorArquivo(com({ arquivos: [arq('a', Number.MAX_SAFE_INTEGER / 100)], preco: 10_000_000 })),
    ).toThrow()
  })

  it('valores negativos ou fracionários são recusados', () => {
    expect(() => valorPorArquivo(com({ preco: -1 }))).toThrow()
    expect(() => valorPorArquivo(com({ arquivos: [arq('a', 10.5)] }))).toThrow()
    expect(() => valorPorArquivo(com({ taxaPorArquivo: -1 }))).toThrow()
  })
})

describe('sem tabela (R12)', () => {
  it('cotação externa, preço nulo, lista vazia e arquivo sem palavras', () => {
    expect(valorPorArquivo(com({ externo: true }))).toBeNull()
    expect(valorPorArquivo(com({ preco: null }))).toBeNull()
    expect(valorPorArquivo(com({ arquivos: [] }))).toBeNull()
    expect(valorPorArquivo(com({ arquivos: [arq('a', 10), arq('b', null)] }))).toBeNull()
  })

  it('elegibilidade do item', () => {
    const ok = { valorPorArquivo: true, servico: 'simples' as const, usaArquivosDoAnterior: false, arquivos: 2 }
    expect(itemTemValorPorArquivo(ok)).toBe(true)
    expect(itemTemValorPorArquivo({ ...ok, valorPorArquivo: false })).toBe(false)
    expect(itemTemValorPorArquivo({ ...ok, usaArquivosDoAnterior: true })).toBe(false)
    expect(itemTemValorPorArquivo({ ...ok, arquivos: 0 })).toBe(false)
    for (const servico of ['video', 'interpretacao', 'apostilamento'] as const)
      expect(itemTemValorPorArquivo({ ...ok, servico })).toBe(false)
    for (const servico of ['juramentada', 'certificada', 'revisao', 'transcricao'] as const)
      expect(itemTemValorPorArquivo({ ...ok, servico })).toBe(true)
  })
})

describe('rateio da formatação (R15, R16)', () => {
  it('por páginas: 1, 1, 1 de R$ 100,00 = 33,33 + 33,33 + 33,34', () => {
    const r = valorPorArquivo(
      com({
        arquivos: [arq('a', 100, 1), arq('b', 100, 1), arq('c', 100, 1)],
        valorDoServico: 3 * 850,
        valorDaFormatacao: 10_000,
      }),
    )
    expect(r?.arquivos.map((a) => a.formatacao)).toEqual([3_333, 3_333, 3_334])
    expect(r?.arquivos.map((a) => a.total)).toEqual([850 + 3_333, 850 + 3_333, 850 + 3_334])
  })

  it('usa a seleção de páginas quando preenchida', () => {
    const r = valorPorArquivo(
      com({
        arquivos: [
          { nome: 'a', palavras: 0, paginas: 10, selecaoPaginas: '1-3' },
          { nome: 'b', palavras: 0, paginas: 1 },
        ],
        preco: 0,
        valorDoServico: 0,
        valorDaFormatacao: 4_000,
      }),
    )
    expect(r?.arquivos.map((a) => a.formatacao)).toEqual([3_000, 1_000])
  })

  it('por palavras quando um arquivo está sem páginas', () => {
    const r = valorPorArquivo(
      com({
        arquivos: [arq('a', 100, 5), arq('b', 300, null)],
        preco: 0,
        valorDoServico: 0,
        valorDaFormatacao: 10_000,
      }),
    )
    expect(r?.arquivos.map((a) => a.formatacao)).toEqual([2_500, 7_500])
  })

  it('igual para todos quando todos os pesos são zero; a diferença vai para o último', () => {
    const r = valorPorArquivo(
      com({
        arquivos: [arq('a', 0), arq('b', 0), arq('c', 0)],
        preco: 0,
        valorDoServico: 0,
        valorDaFormatacao: 10_000,
      }),
    )
    expect(r?.arquivos.map((a) => a.formatacao)).toEqual([3_333, 3_333, 3_334])
  })

  it('diferença da formatação vai inteira para o último, sem o limite de R$ 1,00', () => {
    const r = valorPorArquivo(
      com({
        arquivos: [arq('a', 1, 1), arq('b', 1, 1), arq('c', 1, 2)],
        preco: 0,
        valorDoServico: 0,
        valorDaFormatacao: 10_001,
      }),
    )
    // 2.500,25 → 2.500; 2.500,25 → 2.500; o último recebe o resto: 10.001 − 5.000 = 5.001
    expect(r?.arquivos.map((a) => a.formatacao)).toEqual([2_500, 2_500, 5_001])
  })

  it('total do serviço é a soma das colunas (tradução + formatação)', () => {
    const r = valorPorArquivo(com({ valorDaFormatacao: 10_000 }))
    const soma = r?.arquivos.reduce((a, x) => a + x.total, 0)
    expect(r?.totalDoServico).toBe(soma)
    expect(r?.totalDoServico).toBe(18_500)
  })
})

describe('leitura das linhas da T-43', () => {
  const linhas = [
    { tipo: 'servico' as const, destino: 0, centavos: 8_000 },
    { tipo: 'servico' as const, destino: 1, centavos: 9_000 },
    { tipo: 'taxa_arquivo' as const, destino: 0, centavos: 1_200 },
    { tipo: 'taxa_arquivo' as const, destino: 1, centavos: 1_500 },
    { tipo: 'formatacao' as const, destino: null, centavos: 3_000 },
    { tipo: 'legenda' as const, destino: 0, centavos: 700 },
    { tipo: 'cdt' as const, destino: null, centavos: 500 },
  ]

  it('só o primeiro destino entra no valor do serviço (pergunta 4)', () => {
    expect(valorDoServicoDoPrimeiroDestino(linhas)).toBe(9_200)
    expect(valorDaFormatacao(linhas)).toBe(3_000)
  })

  it('serviço sem par (destino nulo) entra', () => {
    expect(valorDoServicoDoPrimeiroDestino([{ tipo: 'servico', destino: null, centavos: 500 }])).toBe(500)
    expect(valorDaFormatacao([])).toBe(0)
  })
})
