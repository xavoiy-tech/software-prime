import { describe, expect, it } from 'vitest'
import {
  aplicarPercentual,
  type Casas,
  centavosParaEscala4,
  deNumericBanco,
  dividirArredondando,
  ehMoeda,
  escala4ParaCentavos,
  formatarDecimalBR,
  formatarValorUnitario,
  lerDecimalBR,
  MOEDAS,
  MOEDAS_DO_CLIENTE,
  MOEDAS_DO_FORNECEDOR,
  type MotivoValorInvalido,
  moedaRetiradaEntre,
  moedasParaEscolha,
  mostraEscolhaDeMoeda,
  multiplicarPreco,
  opcoesDeMoeda,
  paraNumericBanco,
  simboloMoeda,
  somarValores,
  ValorInvalido,
} from './dinheiro'

function motivo(fn: () => unknown): MotivoValorInvalido | 'sem erro' | 'outro erro' {
  try {
    fn()
    return 'sem erro'
  } catch (e) {
    return e instanceof ValorInvalido ? e.motivo : 'outro erro'
  }
}

describe('moedas', () => {
  it('lista e confere as moedas', () => {
    expect(MOEDAS).toEqual(['BRL', 'USD', 'EUR', 'CAD'])
    for (const m of MOEDAS) expect(ehMoeda(m)).toBe(true)
    expect(ehMoeda('GBP')).toBe(false)
    expect(ehMoeda(null)).toBe(false)
  })

  it('cliente e orçamento novos só em real; fornecedor sem o dólar (T-139), mas o dólar continua válido para ler', () => {
    expect(MOEDAS_DO_CLIENTE).toEqual(['BRL'])
    expect(MOEDAS_DO_FORNECEDOR).toEqual(['BRL', 'EUR', 'CAD'])
    expect(MOEDAS).toContain('USD')
    expect(ehMoeda('USD')).toBe(true)
  })

  it('a moeda retirada só entra na lista quando é a gravada', () => {
    expect(moedasParaEscolha(MOEDAS_DO_CLIENTE, null)).toEqual(['BRL'])
    expect(moedasParaEscolha(MOEDAS_DO_CLIENTE, 'BRL')).toEqual(['BRL'])
    expect(moedasParaEscolha(MOEDAS_DO_CLIENTE, 'USD')).toEqual(['BRL', 'USD'])
    expect(moedasParaEscolha(MOEDAS_DO_CLIENTE, 'EUR')).toEqual(['BRL', 'EUR'])
    expect(moedasParaEscolha(MOEDAS_DO_FORNECEDOR, null)).toEqual(['BRL', 'EUR', 'CAD'])
    expect(moedasParaEscolha(MOEDAS_DO_FORNECEDOR, 'USD')).toEqual(['BRL', 'USD', 'EUR', 'CAD'])
    expect(moedasParaEscolha(MOEDAS_DO_FORNECEDOR, 'EUR')).toEqual(['BRL', 'EUR', 'CAD'])
  })

  it('a moeda retirada que fica na lista é a da cotação ou, se for outra, a do orçamento', () => {
    expect(moedaRetiradaEntre(['USD', 'BRL'], MOEDAS_DO_FORNECEDOR)).toBe('USD')
    // orçamento antigo em US$ com cotação gravada em € ou R$: o US$ continua na lista do fornecedor
    expect(moedaRetiradaEntre(['EUR', 'USD'], MOEDAS_DO_FORNECEDOR)).toBe('USD')
    expect(moedaRetiradaEntre(['BRL', 'USD'], MOEDAS_DO_FORNECEDOR)).toBe('USD')
    expect(moedaRetiradaEntre(['EUR', 'BRL'], MOEDAS_DO_FORNECEDOR)).toBeNull()
    expect(moedaRetiradaEntre([null, null], MOEDAS_DO_FORNECEDOR)).toBeNull()
    expect(moedasParaEscolha(MOEDAS_DO_FORNECEDOR, moedaRetiradaEntre(['EUR', 'USD'], MOEDAS_DO_FORNECEDOR))).toEqual([
      'BRL',
      'USD',
      'EUR',
      'CAD',
    ])
  })

  it('lista com uma única opção não aparece', () => {
    expect(mostraEscolhaDeMoeda(moedasParaEscolha(MOEDAS_DO_CLIENTE, null))).toBe(false)
    expect(mostraEscolhaDeMoeda(moedasParaEscolha(MOEDAS_DO_CLIENTE, 'USD'))).toBe(true)
    expect(mostraEscolhaDeMoeda(moedasParaEscolha(MOEDAS_DO_FORNECEDOR, null))).toBe(true)
  })

  it('símbolo e opções de cada moeda, iguais aos do Intl em português', () => {
    expect(MOEDAS.map(simboloMoeda)).toEqual(['R$', 'US$', '€', 'CA$'])
    for (const m of MOEDAS) {
      const partes = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: m }).formatToParts(1)
      expect(partes.find((p) => p.type === 'currency')?.value).toBe(simboloMoeda(m))
    }
    expect(opcoesDeMoeda(MOEDAS).map((o) => o.rotulo)).toEqual([
      'Real (R$)',
      'Dólar (US$)',
      'Euro (€)',
      'Dólar canadense (CA$)',
    ])
  })
})

describe('euro e dólar canadense', () => {
  it('lê o valor com o símbolo no começo', () => {
    expect(lerDecimalBR('€ 150,00', 2)).toBe(15000)
    expect(lerDecimalBR('CA$ 1.234,56', 2)).toBe(123456)
    expect(lerDecimalBR('€ 0,08', 4)).toBe(800)
    expect(lerDecimalBR('-€ 10', 2, { permitirNegativo: true })).toBe(-1000)
    expect(lerDecimalBR('€ 0', 2)).toBe(0)
    expect(motivo(() => lerDecimalBR('-€ 10', 2))).toBe('negativo')
    expect(motivo(() => lerDecimalBR('1€2', 2))).toBe('formato')
    expect(motivo(() => lerDecimalBR('10 CA$', 2))).toBe('formato')
  })

  it('formata com o símbolo certo, inclusive zero', () => {
    expect(formatarValorUnitario(800, 'EUR')).toBe('€\u00a00,08')
    expect(formatarValorUnitario(2000000, 'CAD')).toBe('CA$\u00a0200,00')
    expect(formatarValorUnitario(0, 'EUR')).toBe('€\u00a00,00')
  })

  it('não soma euro com real nem com dólar canadense', () => {
    const euro = { centavos: 100, moeda: 'EUR' } as const
    expect(() => somarValores([euro], 'BRL')).toThrow('não é possível somar EUR com BRL')
    expect(() => somarValores([euro], 'CAD')).toThrow('não é possível somar EUR com CAD')
    expect(somarValores([euro, euro], 'EUR')).toEqual({ centavos: 200, moeda: 'EUR' })
  })
})

describe('lerDecimalBR, 2 casas', () => {
  it('lê o formato brasileiro', () => {
    expect(lerDecimalBR('1.234,56', 2)).toBe(123456)
    expect(lerDecimalBR('12,5', 2)).toBe(1250)
    expect(lerDecimalBR('12', 2)).toBe(1200)
    expect(lerDecimalBR('1.234', 2)).toBe(123400)
    expect(lerDecimalBR('R$ 10,00', 2)).toBe(1000)
    expect(lerDecimalBR('R$ 10,00', 2)).toBe(1000)
    expect(lerDecimalBR('US$ 1.000,01', 2)).toBe(100001)
    expect(lerDecimalBR(' 0,29 ', 2)).toBe(29)
    expect(lerDecimalBR('1,15', 2)).toBe(115)
  })

  it('valor zero é válido', () => {
    expect(lerDecimalBR('0', 2)).toBe(0)
    expect(lerDecimalBR('0,00', 2)).toBe(0)
  })

  it('vazio devolve null', () => {
    expect(lerDecimalBR('', 2)).toBeNull()
    expect(lerDecimalBR('   ', 2)).toBeNull()
  })
})

describe('lerDecimalBR, 4 casas', () => {
  it('lê preço unitário', () => {
    expect(lerDecimalBR('0,0850', 4)).toBe(850)
    expect(lerDecimalBR('0,085', 4)).toBe(850)
    expect(lerDecimalBR('12', 4)).toBe(120000)
    expect(lerDecimalBR('35,1', 4)).toBe(351000)
    expect(lerDecimalBR('9.999.999.999,9999', 4)).toBe(99999999999999)
  })
})

describe('lerDecimalBR, recusas', () => {
  it('formato', () => {
    for (const t of ['abc', '1,2,3', ',50', '10.5', '1.23', 'R$', '1R$2', '10 R$'])
      expect(
        motivo(() => lerDecimalBR(t, 2)),
        t,
      ).toBe('formato')
  })

  it('casas a mais são recusadas, não arredondadas', () => {
    expect(motivo(() => lerDecimalBR('1,234', 2))).toBe('casas')
    expect(motivo(() => lerDecimalBR('0,08505', 4))).toBe('casas')
  })

  it('mensagens em português', () => {
    expect(() => lerDecimalBR('0,08505', 4)).toThrow('Use no máximo 4 casas decimais')
    expect(() => lerDecimalBR('1,234', 2)).toThrow('Use no máximo 2 casas decimais')
    expect(() => lerDecimalBR('abc', 2)).toThrow('Valor inválido')
    expect(() => lerDecimalBR('-1', 2)).toThrow('Valor negativo não é permitido')
    expect(() => lerDecimalBR('1.000.000.000.000,00', 2)).toThrow('Valor grande demais')
  })

  it('negativo só com permitirNegativo', () => {
    expect(motivo(() => lerDecimalBR('-10,50', 2))).toBe('negativo')
    expect(motivo(() => lerDecimalBR('-1,234', 2))).toBe('negativo')
    expect(lerDecimalBR('-R$ 10', 2, { permitirNegativo: true })).toBe(-1000)
    expect(lerDecimalBR('R$ -10', 2, { permitirNegativo: true })).toBe(-1000)
    expect(lerDecimalBR('-10,50', 2, { permitirNegativo: true })).toBe(-1050)
    const r = lerDecimalBR('-0', 2, { permitirNegativo: true })
    expect(r).toBe(0)
    expect(Object.is(r, -0)).toBe(false)
  })

  it('acima do limite da coluna', () => {
    expect(motivo(() => lerDecimalBR('1.000.000.000.000,00', 2))).toBe('grande')
    expect(motivo(() => lerDecimalBR('10.000.000.000,0000', 4))).toBe('grande')
    expect(lerDecimalBR('999.999.999.999,99', 2)).toBe(99999999999999)
  })
})

describe('formatarDecimalBR', () => {
  it('formata com milhar e vírgula', () => {
    expect(formatarDecimalBR(123456, 2)).toBe('1.234,56')
    expect(formatarDecimalBR(0, 2)).toBe('0,00')
    expect(formatarDecimalBR(5, 2)).toBe('0,05')
    expect(formatarDecimalBR(-123456, 2)).toBe('-1.234,56')
    expect(formatarDecimalBR(850, 4)).toBe('0,0850')
    expect(formatarDecimalBR(99999999999999, 4)).toBe('9.999.999.999,9999')
    expect(formatarDecimalBR(99999999999999, 2)).toBe('999.999.999.999,99')
  })

  it('tira zeros à direita só até minimoCasas', () => {
    expect(formatarDecimalBR(850, 4, { minimoCasas: 2 })).toBe('0,085')
    expect(formatarDecimalBR(355000, 4, { minimoCasas: 2 })).toBe('35,50')
    expect(formatarDecimalBR(351234, 4, { minimoCasas: 2 })).toBe('35,1234')
    expect(formatarDecimalBR(120000, 4, { minimoCasas: 0 })).toBe('12')
  })

  it('recusa valor não inteiro', () => {
    expect(() => formatarDecimalBR(10.5, 2)).toThrow()
    expect(() => formatarDecimalBR(Number.NaN, 2)).toThrow()
  })

  it('ida e volta com lerDecimalBR', () => {
    const casos: [number, Casas][] = [
      [0, 2],
      [1, 2],
      [99, 2],
      [100, 2],
      [123456, 2],
      [99999999999999, 2],
      [-1050, 2],
      [1, 4],
      [850, 4],
      [351000, 4],
      [99999999999999, 4],
    ]
    for (const [x, c] of casos) expect(lerDecimalBR(formatarDecimalBR(x, c), c, { permitirNegativo: true })).toBe(x)
  })
})

describe('simboloMoeda e formatarValorUnitario', () => {
  it('símbolos', () => {
    expect(simboloMoeda('BRL')).toBe('R$')
    expect(simboloMoeda('USD')).toBe('US$')
  })

  it('preço unitário com espaço inseparável', () => {
    expect(formatarValorUnitario(850, 'BRL')).toBe('R$ 0,085')
    expect(formatarValorUnitario(355000, 'USD')).toBe('US$ 35,50')
    expect(formatarValorUnitario(0, 'BRL')).toBe('R$ 0,00')
    expect(formatarValorUnitario(-850, 'BRL')).toBe('-R$ 0,085')
  })
})

describe('deNumericBanco e paraNumericBanco', () => {
  it('lê texto e número do banco', () => {
    expect(deNumericBanco('0.0850', 4)).toBe(850)
    expect(paraNumericBanco(850, 4)).toBe('0.0850')
    expect(deNumericBanco(35.1, 4)).toBe(351000)
    expect(deNumericBanco(0.1, 2)).toBe(10)
    expect(deNumericBanco('1234.56', 2)).toBe(123456)
    expect(paraNumericBanco(123456, 2)).toBe('1234.56')
    expect(deNumericBanco('-10.00', 2)).toBe(-1000)
    expect(deNumericBanco(0, 2)).toBe(0)
    expect(deNumericBanco(null, 2)).toBeNull()
    expect(deNumericBanco(undefined, 4)).toBeNull()
  })

  it('ida e volta exata nos maiores valores das colunas', () => {
    expect(paraNumericBanco(deNumericBanco('999999999999.99', 2)!, 2)).toBe('999999999999.99')
    expect(paraNumericBanco(deNumericBanco(999999999999.99, 2)!, 2)).toBe('999999999999.99')
    expect(paraNumericBanco(deNumericBanco('9999999999.9999', 4)!, 4)).toBe('9999999999.9999')
    expect(paraNumericBanco(deNumericBanco(9999999999.9999, 4)!, 4)).toBe('9999999999.9999')
    expect(paraNumericBanco(deNumericBanco('-999999999999.99', 2)!, 2)).toBe('-999999999999.99')
  })

  it('grava com exatamente as casas da coluna', () => {
    expect(paraNumericBanco(0, 2)).toBe('0.00')
    expect(paraNumericBanco(-1000, 2)).toBe('-10.00')
    expect(paraNumericBanco(5, 2)).toBe('0.05')
    expect(paraNumericBanco(-0, 4)).toBe('0.0000')
  })

  it('recusa o que não é decimal simples', () => {
    expect(motivo(() => deNumericBanco('1e-7', 4))).toBe('formato')
    expect(motivo(() => deNumericBanco(1e-7, 4))).toBe('formato')
    expect(motivo(() => deNumericBanco(Number.NaN, 2))).toBe('formato')
    expect(motivo(() => deNumericBanco(Number.POSITIVE_INFINITY, 2))).toBe('formato')
    expect(motivo(() => deNumericBanco('0.12345', 4))).toBe('casas')
    expect(motivo(() => deNumericBanco('1000000000000.00', 2))).toBe('grande')
    expect(() => paraNumericBanco(10.5, 2)).toThrow()
    expect(motivo(() => paraNumericBanco(100000000000000, 2))).toBe('grande')
  })
})

describe('dividirArredondando e escalas', () => {
  it('meio para cima, como Math.round', () => {
    expect(dividirArredondando(5, 10)).toBe(1)
    expect(dividirArredondando(4, 10)).toBe(0)
    expect(dividirArredondando(15, 10)).toBe(2)
    expect(dividirArredondando(-5, 10)).toBe(0)
    expect(Object.is(dividirArredondando(-5, 10), -0)).toBe(false)
    expect(dividirArredondando(-15, 10)).toBe(-1)
    expect(dividirArredondando(-16, 10)).toBe(-2)
    expect(dividirArredondando(20, 10)).toBe(2)
  })

  it('divisor precisa ser inteiro positivo', () => {
    expect(() => dividirArredondando(5, 0)).toThrow()
    expect(() => dividirArredondando(5, -10)).toThrow()
    expect(() => dividirArredondando(5.5, 10)).toThrow()
  })

  it('conversões de escala', () => {
    expect(escala4ParaCentavos(850)).toBe(9)
    expect(escala4ParaCentavos(849)).toBe(8)
    expect(centavosParaEscala4(1234)).toBe(123400)
  })
})

describe('multiplicarPreco', () => {
  it('arredonda só no total', () => {
    expect(multiplicarPreco(1234, 850)).toBe(10489)
    expect(multiplicarPreco(180, 180000)).toBe(324000)
  })

  it('valor zero', () => {
    expect(multiplicarPreco(0, 850)).toBe(0)
    expect(multiplicarPreco(1234, 0)).toBe(0)
    expect(Object.is(multiplicarPreco(-0, 850), -0)).toBe(false)
  })

  it('recusa quantidade quebrada ou negativa e produto fora do limite', () => {
    expect(() => multiplicarPreco(1.5, 850)).toThrow()
    expect(() => multiplicarPreco(-1, 850)).toThrow()
    expect(() => multiplicarPreco(Number.MAX_SAFE_INTEGER, 2)).toThrow()
  })
})

describe('aplicarPercentual', () => {
  it('percentual na escala 2', () => {
    expect(aplicarPercentual(10000, 1550)).toBe(1550)
    expect(aplicarPercentual(10000, 10000)).toBe(10000)
    expect(aplicarPercentual(10000, 30000)).toBe(30000)
    expect(aplicarPercentual(333, 5000)).toBe(167)
    expect(aplicarPercentual(0, 5000)).toBe(0)
  })

  it('percentual até 999,99% (numeric(6,2))', () => {
    expect(aplicarPercentual(10000, 99999)).toBe(99999)
    expect(() => aplicarPercentual(10000, 100000)).toThrow()
  })
})

describe('somarValores', () => {
  it('soma a mesma moeda', () => {
    expect(
      somarValores(
        [
          { centavos: 100, moeda: 'BRL' },
          { centavos: 250, moeda: 'BRL' },
          { centavos: 5, moeda: 'BRL' },
        ],
        'BRL',
      ),
    ).toEqual({ centavos: 355, moeda: 'BRL' })
    expect(
      somarValores(
        [
          { centavos: 1000, moeda: 'USD' },
          { centavos: 1, moeda: 'USD' },
        ],
        'USD',
      ),
    ).toEqual({ centavos: 1001, moeda: 'USD' })
  })

  it('lista vazia dá zero na moeda pedida', () => {
    expect(somarValores([], 'USD')).toEqual({ centavos: 0, moeda: 'USD' })
  })

  it('BRL com USD é erro', () => {
    expect(() =>
      somarValores(
        [
          { centavos: 100, moeda: 'BRL' },
          { centavos: 100, moeda: 'USD' },
        ],
        'BRL',
      ),
    ).toThrow()
  })
})
