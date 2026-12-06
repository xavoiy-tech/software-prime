import { describe, expect, it } from 'vitest'
import {
  acrescimoPeloValorFinal,
  type CotacaoDeValor,
  nossoValorEmCima,
  totalDosInterpretes,
  valorAoCliente,
} from './cotacao'

const cot = (resto: Partial<CotacaoDeValor> = {}): CotacaoDeValor => ({
  moedaFornecedor: 'BRL',
  acrescimoPct: null,
  valorClienteManual: null,
  ...resto,
})

describe('valor ao cliente (R14)', () => {
  it('R$ 100,00 + 100% (padrão) = R$ 200,00', () => {
    expect(valorAoCliente(10_000, cot(), 'BRL', 10_000)).toBe(20_000)
  })
  it('acréscimo próprio vale mais que o padrão; 0% não acrescenta', () => {
    expect(valorAoCliente(10_000, cot({ acrescimoPct: 5000 }), 'BRL', 10_000)).toBe(15_000)
    expect(valorAoCliente(10_000, cot({ acrescimoPct: 0 }), 'BRL', 10_000)).toBe(10_000)
  })
  it('37,33% sobre R$ 300,00 = R$ 411,99', () => {
    expect(valorAoCliente(30_000, cot({ acrescimoPct: 3733 }), 'BRL', 10_000)).toBe(41_199)
  })
  it('arredonda o centavo uma vez, meio para cima', () => {
    // R$ 100,01 × 37,33% = R$ 37,3337 → R$ 37,33 → total R$ 137,34
    expect(valorAoCliente(10_001, cot({ acrescimoPct: 3733 }), 'BRL', 10_000)).toBe(13_734)
    // R$ 0,01 × 50% = meio centavo → sobe para R$ 0,02
    expect(valorAoCliente(1, cot({ acrescimoPct: 5000 }), 'BRL', 10_000)).toBe(2)
  })
  it('sem valor do fornecedor = nulo; zero é valor', () => {
    expect(valorAoCliente(null, cot(), 'BRL', 10_000)).toBeNull()
    expect(valorAoCliente(0, cot(), 'BRL', 10_000)).toBe(0)
  })
  it('acréscimo acima de 999,99% é recusado; 999,99% passa', () => {
    expect(() => valorAoCliente(10_000, cot({ acrescimoPct: 100_000 }), 'BRL', 10_000)).toThrow()
    expect(valorAoCliente(10_000, cot({ acrescimoPct: 99_999 }), 'BRL', 10_000)).toBe(109_999)
  })
  it('valores negativos são recusados', () => {
    expect(() => valorAoCliente(-1, cot(), 'BRL', 10_000)).toThrow()
    expect(() => valorAoCliente(10_000, cot({ acrescimoPct: -1 }), 'BRL', 10_000)).toThrow()
  })
})

describe('nosso valor em cima', () => {
  it('valor ao cliente − valor do fornecedor', () => {
    expect(nossoValorEmCima(10_000, 20_000)).toBe(10_000)
  })
  it('nulo se faltar um dos dois', () => {
    expect(nossoValorEmCima(null, 20_000)).toBeNull()
    expect(nossoValorEmCima(10_000, null)).toBeNull()
  })
})

describe('acréscimo pelo valor final digitado (R15)', () => {
  it('R$ 1.000,00 sobre R$ 300,00 = 233,33%, e o valor recalculado fica R$ 999,99', () => {
    const pct = acrescimoPeloValorFinal(30_000, 100_000)
    expect(pct).toBe(23_333)
    expect(valorAoCliente(30_000, cot({ acrescimoPct: pct }), 'BRL', 10_000)).toBe(99_999)
  })
  it('valor final exato quando a conta fecha: R$ 200,00 sobre R$ 100,00 = 100%', () => {
    expect(acrescimoPeloValorFinal(10_000, 20_000)).toBe(10_000)
  })
  it('fornecedor zero ou vazio = sem acréscimo', () => {
    expect(acrescimoPeloValorFinal(0, 20_000)).toBeNull()
    expect(acrescimoPeloValorFinal(null, 20_000)).toBeNull()
  })
  it('acima de 999,99% é recusado', () => {
    expect(() => acrescimoPeloValorFinal(10_000, 120_000)).toThrow()
    expect(acrescimoPeloValorFinal(10_000, 109_999)).toBe(99_999)
  })
  it('valor final menor que o do fornecedor (desconto) é recusado, piso em 0%', () => {
    expect(() => acrescimoPeloValorFinal(30_000, 10_000)).toThrow()
    expect(acrescimoPeloValorFinal(10_000, 10_000)).toBe(0)
  })
  it('valor final negativo é recusado', () => {
    expect(() => acrescimoPeloValorFinal(10_000, -1)).toThrow()
  })
})

describe('interpretação: vários intérpretes (R16)', () => {
  it('dois intérpretes somam', () => {
    expect(totalDosInterpretes([{ valor: 10_000 }, { valor: 5000 }])).toBe(15_000)
  })
  it('um sem valor = nulo', () => {
    expect(totalDosInterpretes([{ valor: 10_000 }, { valor: null }])).toBeNull()
  })
  it('sem intérpretes = nulo', () => {
    expect(totalDosInterpretes([])).toBeNull()
  })
  it('valor negativo é recusado', () => {
    expect(() => totalDosInterpretes([{ valor: -1 }])).toThrow()
  })
})

describe('moeda diferente (R17)', () => {
  it('orçamento em dólar com fornecedor em reais: só vale o valor digitado, sem converter', () => {
    const c = cot({ moedaFornecedor: 'BRL', valorClienteManual: 50_000 })
    expect(valorAoCliente(10_000, c, 'USD', 10_000)).toBe(50_000)
  })
  it('sem o valor digitado conta zero (nulo), mesmo com valor do fornecedor', () => {
    expect(valorAoCliente(10_000, cot({ moedaFornecedor: 'BRL' }), 'USD', 10_000)).toBeNull()
  })
  it('orçamento em dólar com fornecedor em dólar funciona com o acréscimo', () => {
    expect(valorAoCliente(10_000, cot({ moedaFornecedor: 'USD' }), 'USD', 10_000)).toBe(20_000)
  })
  it('na mesma moeda o valor digitado à mão não é usado', () => {
    expect(valorAoCliente(10_000, cot({ valorClienteManual: 99 }), 'BRL', 10_000)).toBe(20_000)
  })
  it('o valor digitado vale mesmo sem valor do fornecedor', () => {
    expect(valorAoCliente(null, cot({ moedaFornecedor: 'USD', valorClienteManual: 700 }), 'BRL', 10_000)).toBe(700)
  })
})
