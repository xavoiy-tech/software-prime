import { describe, expect, it } from 'vitest'
import { formatarData, formatarDataCurta, formatarDinheiro, formatarValor, lerCampoValor, lerValor } from './formato'

const nb = (s: string) => s.replace(/ /g, ' ')

describe('formatarDinheiro', () => {
  it('formata reais a partir de centavos', () => {
    expect(nb(formatarDinheiro(0, 'BRL'))).toBe('R$ 0,00')
    expect(nb(formatarDinheiro(5, 'BRL'))).toBe('R$ 0,05')
    expect(nb(formatarDinheiro(123456, 'BRL'))).toBe('R$ 1.234,56')
    expect(nb(formatarDinheiro(9999999999, 'BRL'))).toBe('R$ 99.999.999,99')
  })

  it('formata negativo', () => {
    expect(nb(formatarDinheiro(-123456, 'BRL'))).toBe('-R$ 1.234,56')
  })

  it('formata dólar como US$', () => {
    expect(nb(formatarDinheiro(123456, 'USD'))).toBe('US$ 1.234,56')
  })

  it('usa o espaço inseparável do Intl', () => {
    expect(formatarDinheiro(100, 'BRL')).toBe('R$ 1,00')
  })

  it('recusa centavos não inteiros', () => {
    expect(() => formatarDinheiro(10.5, 'BRL')).toThrow()
    expect(() => formatarDinheiro(Number.NaN, 'BRL')).toThrow()
  })
})

describe('formatarValor', () => {
  it('formata sem símbolo e volta pelo lerValor', () => {
    expect(formatarValor(123456)).toBe('1.234,56')
    expect(formatarValor(0)).toBe('0,00')
    expect(lerValor(formatarValor(9999999999))).toBe(9999999999)
    expect(() => formatarValor(0.5)).toThrow()
  })
})

describe('lerValor', () => {
  it('lê o formato brasileiro', () => {
    expect(lerValor('1.234,56')).toBe(123456)
    expect(lerValor('1234,5')).toBe(123450)
    expect(lerValor('1234')).toBe(123400)
    expect(lerValor('1.234')).toBe(123400)
    expect(lerValor(' 12,30 ')).toBe(1230)
  })

  it('aceita zero', () => {
    expect(lerValor('0')).toBe(0)
    expect(lerValor('0,00')).toBe(0)
  })

  it('ignora o símbolo da moeda', () => {
    expect(lerValor('R$ 10')).toBe(1000)
    expect(lerValor('R$ 10,00')).toBe(1000)
    expect(lerValor('US$ 1.000,01')).toBe(100001)
  })

  it('negativo só com permitirNegativo', () => {
    expect(lerValor('-10,50')).toBeNull()
    expect(lerValor('-10,50', { permitirNegativo: true })).toBe(-1050)
    expect(lerValor('-0', { permitirNegativo: true })).toBe(0)
  })

  it('ponto só vale como milhar', () => {
    expect(lerValor('10.5')).toBeNull()
    expect(lerValor('1.23')).toBeNull()
    expect(lerValor('12.3456')).toBeNull()
  })

  it('recusa mais de 2 casas e texto inválido', () => {
    expect(lerValor('1,234')).toBeNull()
    expect(lerValor('')).toBeNull()
    expect(lerValor('abc')).toBeNull()
    expect(lerValor('1,2,3')).toBeNull()
    expect(lerValor(',50')).toBeNull()
  })

  it('valores grandes sem erro de arredondamento', () => {
    expect(lerValor('99.999.999,99')).toBe(9999999999)
    expect(lerValor('0,29')).toBe(29)
    expect(lerValor('1,15')).toBe(115)
  })
})

describe('lerCampoValor', () => {
  it('texto inválido não devolve valor e marca inválido', () => {
    expect(lerCampoValor('12,345')).toEqual({ centavos: null, valido: false })
    expect(lerCampoValor('abc')).toEqual({ centavos: null, valido: false })
  })

  it('vazio é válido e sem valor', () => {
    expect(lerCampoValor('  ')).toEqual({ centavos: null, valido: true })
  })

  it('valor certo', () => {
    expect(lerCampoValor('1.234,56')).toEqual({ centavos: 123456, valido: true })
    expect(lerCampoValor('-1', { permitirNegativo: true })).toEqual({ centavos: -100, valido: true })
  })
})

describe('formatarData', () => {
  it('formata data ISO', () => {
    expect(formatarData('2026-12-05')).toBe('05/12/2026')
    expect(formatarData('2026-12-05T10:00')).toBe('05/12/2026')
    expect(formatarDataCurta('2026-12-05T10:00')).toBe('05/12')
  })

  it('vazio vira travessão', () => {
    expect(formatarData('')).toBe('—')
    expect(formatarData(null)).toBe('—')
    expect(formatarDataCurta(undefined)).toBe('—')
    expect(formatarData('ontem')).toBe('—')
  })
})
