import { describe, expect, it } from 'vitest'
import { type LancamentoEmMoeda, lerCotacao, paraReais, somarEmReais, valorEmReais } from './cambio'

describe('paraReais', () => {
  it('converte dólar e euro pela cotação', () => {
    expect(paraReais({ centavos: 40000, moeda: 'USD' }, 52000)).toBe(208000) // US$ 400,00 × 5,2000 = R$ 2.080,00
    expect(paraReais({ centavos: 15000, moeda: 'EUR' }, 61234)).toBe(91851) // € 150,00 × 6,1234 = R$ 918,51
    expect(paraReais({ centavos: 10000, moeda: 'CAD' }, 38000)).toBe(38000) // CA$ 100,00 × 3,8000 = R$ 380,00
  })

  it('arredonda o meio centavo para cima, como round(valor * cotacao, 2) do Postgres', () => {
    expect(paraReais({ centavos: 100, moeda: 'USD' }, 50050)).toBe(501) // 5,005 → R$ 5,01
    expect(paraReais({ centavos: 100, moeda: 'USD' }, 50049)).toBe(500) // 5,0049 → R$ 5,00
    expect(paraReais({ centavos: 1, moeda: 'USD' }, 5000)).toBe(1) // 0,005 → R$ 0,01
  })

  it('valor zero dá R$ 0,00', () => {
    expect(paraReais({ centavos: 0, moeda: 'USD' }, 52000)).toBe(0)
  })

  it('em reais devolve o próprio valor e recusa cotação', () => {
    expect(paraReais({ centavos: 123456, moeda: 'BRL' }, null)).toBe(123456)
    expect(() => paraReais({ centavos: 100, moeda: 'BRL' }, 10000)).toThrow('Lançamento em reais não tem cotação.')
  })

  it('outra moeda exige cotação positiva', () => {
    expect(() => paraReais({ centavos: 100, moeda: 'USD' }, null)).toThrow('Informe a cotação.')
    expect(() => paraReais({ centavos: 100, moeda: 'USD' }, 0)).toThrow('Informe a cotação.')
    expect(() => paraReais({ centavos: 100, moeda: 'USD' }, -52000)).toThrow('Informe a cotação.')
    expect(() => paraReais({ centavos: 100, moeda: 'USD' }, 5.2)).toThrow()
    expect(() => paraReais({ centavos: 100, moeda: 'USD' }, 10_000_000_000)).toThrow() // acima de numeric(10,4)
  })

  it('recusa valor negativo ou fracionado', () => {
    expect(() => paraReais({ centavos: -100, moeda: 'USD' }, 52000)).toThrow()
    expect(() => paraReais({ centavos: 1.5, moeda: 'USD' }, 52000)).toThrow()
  })

  it('valor muito grande não perde precisão; fora do limite seguro lança erro', () => {
    // US$ 999.999.999,99 × 5,2000 = R$ 5.199.999.999,948 → R$ 5.199.999.999,95
    expect(paraReais({ centavos: 99_999_999_999, moeda: 'USD' }, 52000)).toBe(519_999_999_995)
    expect(() => paraReais({ centavos: 99_999_999_999_999, moeda: 'USD' }, 52000)).toThrow('limite seguro')
  })
})

describe('lerCotacao', () => {
  it('lê até 4 casas no formato brasileiro', () => {
    expect(lerCotacao('5,2')).toEqual({ ok: true, cotacao: 52000 })
    expect(lerCotacao('5,1234')).toEqual({ ok: true, cotacao: 51234 })
    expect(lerCotacao(' 6 ')).toEqual({ ok: true, cotacao: 60000 })
  })

  it('recusa mais de 4 casas', () => {
    expect(lerCotacao('5,20345')).toEqual({ ok: false, mensagem: 'Use no máximo 4 casas decimais' })
  })

  it('vazio, zero e negativo pedem a cotação', () => {
    for (const t of ['', '   ', '0', '0,0000', '-5,2']) {
      expect(lerCotacao(t)).toEqual({ ok: false, mensagem: 'Informe a cotação.' })
    }
  })

  it('texto inválido e valor acima da coluna são recusados', () => {
    expect(lerCotacao('abc')).toEqual({ ok: false, mensagem: 'Cotação inválida' })
    expect(lerCotacao('1000000')).toEqual({ ok: false, mensagem: 'Cotação grande demais' })
    expect(lerCotacao('999999,9999')).toEqual({ ok: true, cotacao: 9_999_999_999 })
  })
})

const brl = (valor: number): LancamentoEmMoeda => ({ valor, moeda: 'BRL', cotacao: null, valorBrl: null })

describe('valorEmReais', () => {
  it('em reais é o próprio valor', () => {
    expect(valorEmReais(brl(5000))).toBe(5000)
  })

  it('em reais com cotação ou valor em reais à parte é erro', () => {
    expect(() => valorEmReais({ valor: 5000, moeda: 'BRL', cotacao: 10000, valorBrl: null })).toThrow()
    expect(() => valorEmReais({ valor: 5000, moeda: 'BRL', cotacao: null, valorBrl: 5000 })).toThrow()
  })

  it('o valor em reais gravado prevalece sobre a cotação', () => {
    expect(valorEmReais({ valor: 40000, moeda: 'USD', cotacao: 52000, valorBrl: 207950 })).toBe(207950)
    expect(valorEmReais({ valor: 40000, moeda: 'USD', cotacao: null, valorBrl: 210000 })).toBe(210000)
  })

  it('sem valor em reais, converte pela cotação', () => {
    expect(valorEmReais({ valor: 40000, moeda: 'USD', cotacao: 52000, valorBrl: null })).toBe(208000)
  })

  it('sem cotação nem valor em reais fica nulo', () => {
    expect(valorEmReais({ valor: 40000, moeda: 'USD', cotacao: null, valorBrl: null })).toBeNull()
  })
})

describe('somarEmReais', () => {
  it('mistura de reais, dólar e euro dá uma soma só em reais', () => {
    expect(
      somarEmReais([
        brl(100000), // R$ 1.000,00
        { valor: 40000, moeda: 'USD', cotacao: 52000, valorBrl: null }, // R$ 2.080,00
        { valor: 15000, moeda: 'EUR', cotacao: null, valorBrl: 91851 }, // R$ 918,51
      ]),
    ).toEqual({ total: { centavos: 399851, moeda: 'BRL' }, semValorEmReais: 0 })
  })

  it('lançamento sem valor em reais fica de fora e é contado', () => {
    expect(
      somarEmReais([
        brl(100000),
        { valor: 40000, moeda: 'USD', cotacao: null, valorBrl: null },
        { valor: 500, moeda: 'CAD', cotacao: null, valorBrl: null },
      ]),
    ).toEqual({ total: { centavos: 100000, moeda: 'BRL' }, semValorEmReais: 2 })
  })

  it('lista vazia dá R$ 0,00', () => {
    expect(somarEmReais([])).toEqual({ total: { centavos: 0, moeda: 'BRL' }, semValorEmReais: 0 })
  })
})
