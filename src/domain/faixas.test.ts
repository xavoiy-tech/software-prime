import { describe, expect, it } from 'vitest'
import {
  type Faixas,
  faixasDeJson,
  faixasParaJson,
  faixasParaTexto,
  lerFaixas,
  validarFaixas,
  valorPorFaixas,
} from './faixas'

function ler(texto: string): Faixas {
  const r = lerFaixas(texto)
  if ('erro' in r) throw new Error(r.erro)
  return r.faixas
}

describe('valorPorFaixas', () => {
  // docs/12 §4: acima de 10 páginas = 36 + (f − 10) × 2
  const completa = ler('1:12 | 3:15 | +3 até 10 | +2')
  it.each([
    [1, 1200],
    [2, 1500],
    [3, 1500],
    [4, 1800],
    [10, 3600],
    [11, 3800],
    [12, 4000],
  ])('%i página(s) = %i centavos', (paginas, centavos) => {
    expect(valorPorFaixas(completa, paginas)).toBe(centavos)
  })

  it('"2:12 | +2" com 1, 2 e 5 páginas', () => {
    const f = ler('2:12 | +2')
    expect(valorPorFaixas(f, 1)).toBe(1200)
    expect(valorPorFaixas(f, 2)).toBe(1200)
    expect(valorPorFaixas(f, 5)).toBe(1800)
  })

  it('só acréscimo: "+2" com 3 páginas = 6,00', () => {
    expect(valorPorFaixas(ler('+2'), 3)).toBe(600)
  })

  it('o excedente acima do teto do último acréscimo não é cobrado', () => {
    const f = ler('1:12 | +3 até 5')
    expect(valorPorFaixas(f, 5)).toBe(2400)
    expect(valorPorFaixas(f, 8)).toBe(2400)
  })

  it('0 página custa 0; página negativa ou fracionada é erro', () => {
    expect(valorPorFaixas(ler('1:12'), 0)).toBe(0)
    expect(() => valorPorFaixas(ler('1:12'), -1)).toThrow(RangeError)
    expect(() => valorPorFaixas(ler('1:12'), 1.5)).toThrow(RangeError)
  })
})

describe('lerFaixas', () => {
  it('aceita vírgula decimal, "ate" sem acento e espaços variados', () => {
    const f = ler('1:12,50|3:15,5| +3 ate 10 |+2')
    expect(f.patamares).toEqual([
      { ate: 1, valorCentavos: 1250 },
      { ate: 3, valorCentavos: 1550 },
    ])
    expect(f.acrescimos).toEqual([
      { porPaginaCentavos: 300, ate: 10 },
      { porPaginaCentavos: 200, ate: null },
    ])
  })

  it('ordena os patamares digitados fora de ordem', () => {
    expect(ler('3:15 | 1:12').patamares.map((p) => p.ate)).toEqual([1, 3])
  })

  it('parte inválida é erro, não é ignorada', () => {
    expect('erro' in lerFaixas('1:12 | abc')).toBe(true)
    expect('erro' in lerFaixas('1:12 | 3-15')).toBe(true)
    expect('erro' in lerFaixas('1:12,345')).toBe(true)
    expect('erro' in lerFaixas('')).toBe(true)
    expect('erro' in lerFaixas(' | ')).toBe(true)
  })

  it('recusa páginas repetidas, zero e acréscimo que não passa do último patamar', () => {
    expect('erro' in lerFaixas('1:12 | 1:13')).toBe(true)
    expect('erro' in lerFaixas('0:12')).toBe(true)
    expect('erro' in lerFaixas('3:15 | +2 até 3')).toBe(true)
  })

  it('acréscimo sem limite só pode ser o último', () => {
    expect('erro' in lerFaixas('1:12 | +2 | +3 até 10')).toBe(true)
  })

  it('texto → faixas → texto devolve o mesmo texto normalizado', () => {
    expect(faixasParaTexto(ler('1:12 | 3:15 | +3 até 10 | +2'))).toBe('1:12 | 3:15 | +3 até 10 | +2')
    expect(faixasParaTexto(ler('1:12,50|+0,5 ate 4'))).toBe('1:12,5 | +0,5 até 4')
    expect(faixasParaTexto(ler(faixasParaTexto(ler('2:12,25 | +2'))))).toBe('2:12,25 | +2')
  })
})

describe('validarFaixas', () => {
  it('recusa faixas vazias', () => {
    expect(validarFaixas({ patamares: [], acrescimos: [] })).not.toBeNull()
  })
})

describe('JSON do banco', () => {
  it('ida e volta mantém os centavos', () => {
    const f = ler('1:12 | 3:15 | +3 até 10 | +2')
    const json = faixasParaJson(f)
    expect(json.patamares[0]).toEqual({ ate: 1, valor_centavos: 1200 })
    expect(json.acrescimos[1]).toEqual({ por_pagina_centavos: 200, ate: null })
    expect(faixasDeJson(json)).toEqual(f)
  })

  it('JSON fora do formato dá null', () => {
    expect(faixasDeJson(null)).toBeNull()
    expect(faixasDeJson({})).toBeNull()
    expect(faixasDeJson({ patamares: [], acrescimos: [] })).toBeNull()
  })
})
