import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import { itemComLinhas } from '@/testes/subtotal'
import { DESTINO_VAZIO } from './item'
import { opcoesDoOrcamento, type ParametrosDoTotal, totaisDasOpcoes, totalDoOrcamento } from './opcoes'
import { COMPLEMENTO_VAZIO, type ParametrosDeValor, subtotaisDosItens } from './subtotais'
import type { ItemComSubtotal } from './total'

const SEM_NADA: ParametrosDoTotal = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
  bv: null,
  totalManual: null,
  comOpcoes: false,
  valorPorArquivo: false,
}
const com = (p: Partial<ParametrosDoTotal>): ParametrosDoTotal => ({ ...SEM_NADA, ...p })
const trad = (centavos: number): ItemComSubtotal => itemComLinhas('simples', [['servico', centavos]])

describe('opções (R9, R10)', () => {
  const itens = [trad(10_000), trad(15_000)]
  const p = com({
    comOpcoes: true,
    urgencia: { ativa: true, pct: 1000 },
    minimo: { valor: 12_000, moeda: 'BRL' },
  })

  it('cada item é uma opção, com os mesmos parâmetros; o total é o menor', () => {
    const r = totalDoOrcamento(itens, p)
    expect(r.blocos.map((b) => b.calculado)).toEqual([12_000, 16_500])
    expect(r.blocos[0].minimoAplicado).toBe(true)
    expect(r.totalCalculado).toBe(12_000)
    expect(r.total).toBe(12_000)
  })

  it('desconto em valor vale em cada opção; em % incide em cada uma', () => {
    const v = totalDoOrcamento(itens, com({ comOpcoes: true, desconto: { tipo: 'valor', valor: 1_000 } }))
    expect(v.blocos.map((b) => b.calculado)).toEqual([9_000, 14_000])
    expect(v.total).toBe(9_000)
    const pct = totalDoOrcamento(itens, com({ comOpcoes: true, desconto: { tipo: 'pct', pct: 1000 } }))
    expect(pct.blocos.map((b) => b.calculado)).toEqual([9_000, 13_500])
  })

  it('a tela mostra "de X, com desconto" só quando o bruto é maior que o total', () => {
    const o = totaisDasOpcoes(itens, com({ desconto: { tipo: 'valor', valor: 1_000 } }))
    expect(o.map((x) => [x.indice, x.bloco.bruto, x.bloco.calculado, x.comDesconto])).toEqual([
      [0, 10_000, 9_000, true],
      [1, 15_000, 14_000, true],
    ])
    expect(totaisDasOpcoes(itens, SEM_NADA).every((x) => !x.comDesconto)).toBe(true)
  })

  it('opção só de Apostilamento fica sem desconto e a outra tem', () => {
    const apo = itemComLinhas('apostilamento', [['apostilamento', 30_000]])
    const r = totalDoOrcamento([trad(10_000), apo], com({ comOpcoes: true, desconto: { tipo: 'valor', valor: 1_000 } }))
    expect(r.blocos.map((b) => b.calculado)).toEqual([9_000, 30_000])
    expect(r.blocos[1].descontoPermitido).toBe(false)
  })

  it('opção ainda sem valor conta zero e puxa o total para zero', () => {
    const r = totalDoOrcamento([trad(10_000), trad(0)], com({ comOpcoes: true }))
    expect(r.total).toBe(0)
  })

  it('um item só: opções inativas, um bloco só', () => {
    const r = totalDoOrcamento([trad(10_000)], com({ comOpcoes: true }))
    expect(r.blocos).toHaveLength(1)
    expect(opcoesDoOrcamento(true, [trad(10_000)])).toHaveLength(1)
    expect(opcoesDoOrcamento(true, itens)).toHaveLength(2)
    expect(opcoesDoOrcamento(false, itens)).toEqual([itens])
  })

  it('total digitado é ignorado com opções', () => {
    const r = totalDoOrcamento(itens, com({ comOpcoes: true, totalManual: 99_999 }))
    expect(r.total).toBe(10_000)
    expect(r.ajusteManual).toBeNull()
    expect(r.podeDigitarTotal).toBe(false)
  })

  it('B.V. sobre o menor total', () => {
    const r = totalDoOrcamento(itens, com({ comOpcoes: true, bv: { tipo: 'pct', pct: 1000 } }))
    expect(r.bv).toEqual({ valor: 1_000, liquido: 9_000, pct: 1000, pctUmaCasa: 100 })
  })

  it('moeda diferente entre os subtotais é recusada', () => {
    const usd = itemComLinhas('simples', [['servico', 1_000]], 'USD')
    expect(() => totalDoOrcamento([trad(10_000), usd], com({ comOpcoes: true }))).toThrow()
  })
})

describe('total sem opções (R6, R11, R17)', () => {
  const itens = [trad(10_489)]

  it('sem digitado vale o calculado', () => {
    const r = totalDoOrcamento(itens, SEM_NADA)
    expect(r.total).toBe(10_489)
    expect(r.totalCalculado).toBe(10_489)
    expect(r.ajusteManual).toBeNull()
    expect(r.podeDigitarTotal).toBe(true)
  })

  it('digitado vale no lugar do calculado e mostra a diferença', () => {
    const r = totalDoOrcamento(itens, com({ totalManual: 10_500 }))
    expect(r.total).toBe(10_500)
    expect(r.totalCalculado).toBe(10_489)
    expect(r.ajusteManual).toEqual({ diferenca: 11, pct: 10, pctUmaCasa: 1 })
  })

  it('B.V. sobre o total digitado', () => {
    const r = totalDoOrcamento(itens, com({ totalManual: 10_000, bv: { tipo: 'valor', valor: 1_000 } }))
    expect(r.bv).toEqual({ valor: 1_000, liquido: 9_000, pct: 1000, pctUmaCasa: 100 })
  })

  it('com valor por arquivo o digitado é ignorado e não pode ser digitado', () => {
    const r = totalDoOrcamento(itens, com({ totalManual: 20_000, valorPorArquivo: true }))
    expect(r.total).toBe(10_489)
    expect(r.podeDigitarTotal).toBe(false)
  })

  it('digitado negativo é recusado', () => {
    expect(() => totalDoOrcamento(itens, com({ totalManual: -1 }))).toThrow()
  })

  it('lista vazia: total zero', () => {
    expect(totalDoOrcamento([], SEM_NADA).total).toBe(0)
  })
})

describe('integração com os subtotais da T-43', () => {
  const P: ParametrosDeValor = {
    moeda: 'BRL',
    catalogo: catalogoDeTeste(),
    padraoApostila: 4_500,
    padraoReconhecimento: 1_200,
    acrescimoCartorioPct: 0,
    acrescimoCotacaoPct: 0,
    taxasPorArquivo: new Map(),
  }
  const dest = (preco: number) => ({ ...DESTINO_VAZIO, idioma: 'pt', preco })
  const traducao = (palavras: number, preco: number) =>
    item('simples', 'en', ['pt'], { palavras, destinos: [dest(preco)], quantidadeArquivos: 1 })

  it('a lista inteira vira subtotais de uma vez e depois se separa por opção', () => {
    const itens = [traducao(1000, 1000), traducao(500, 2000)]
    const subs = subtotaisDosItens(itens, [COMPLEMENTO_VAZIO, COMPLEMENTO_VAZIO], P)
    const lista = itens.map((it, n) => ({ servico: it.servico, subtotal: subs[n] }))
    const r = totalDoOrcamento(lista, com({ comOpcoes: true }))
    expect(r.blocos.map((b) => b.calculado)).toEqual([subs[0].total, subs[1].total])
    expect(r.total).toBe(Math.min(subs[0].total, subs[1].total))
    expect(r.blocos[0].calculado).toBe(10_000)
  })
})
