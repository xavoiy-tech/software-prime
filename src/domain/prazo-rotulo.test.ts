import { describe, expect, it } from 'vitest'
import { diasAte, rotuloPrazo } from './prazo-rotulo'

const HOJE = '2026-12-09' // quarta-feira

describe('rotuloPrazo', () => {
  it('hoje, amanhã e em Nd', () => {
    expect(rotuloPrazo({ data: '2026-12-09', hoje: HOJE }).texto).toBe('09/12 · hoje')
    expect(rotuloPrazo({ data: '2026-12-10', hoje: HOJE }).texto).toBe('10/12 · amanhã')
    expect(rotuloPrazo({ data: '2026-12-14', hoje: HOJE }).texto).toBe('14/12 · em 5d')
  })

  it('atraso', () => {
    const r = rotuloPrazo({ data: '2026-12-08', hoje: HOJE })
    expect(r.texto).toBe('08/12 · 1d atraso')
    expect(r.atrasado).toBe(true)
    expect(r.titulo).toBe('08/12/2026')
  })

  it('atraso conta dias corridos, inclusive fim de semana e feriado', () => {
    // sexta 04/12 → segunda 07/12
    expect(rotuloPrazo({ data: '2026-12-04', hoje: '2026-12-07' }).texto).toBe('04/12 · 3d atraso')
    // 24/12 → 28/12 atravessa o Natal
    expect(rotuloPrazo({ data: '2026-12-24', hoje: '2026-12-28' }).complemento).toBe('4d atraso')
  })

  it('vira mês e ano', () => {
    expect(rotuloPrazo({ data: '2027-01-02', hoje: '2026-12-30' }).texto).toBe('02/01 · em 3d')
    expect(rotuloPrazo({ data: '2026-11-30', hoje: '2026-12-01' }).complemento).toBe('1d atraso')
  })

  it('hora aparece depois da data', () => {
    expect(rotuloPrazo({ data: '2026-12-09', hora: '18:00', hoje: HOJE }).texto).toBe('09/12 18:00 · hoje')
  })

  it('concluído mostra só a data, mesmo atrasado', () => {
    const r = rotuloPrazo({ data: '2026-12-01', hoje: HOJE, concluido: true })
    expect(r.texto).toBe('01/12')
    expect(r.atrasado).toBe(false)
  })

  it('stand by nunca fica atrasado', () => {
    const r = rotuloPrazo({ data: '2026-12-01', hoje: HOJE, standBy: true })
    expect(r.texto).toBe('01/12 · stand by')
    expect(r.atrasado).toBe(false)
    expect(r.standBy).toBe(true)
  })

  it('sem data', () => {
    expect(rotuloPrazo({ data: null, hoje: HOJE }).texto).toBe('sem prazo')
    expect(rotuloPrazo({ data: '', hoje: HOJE, standBy: true }).texto).toBe('sem prazo')
  })
})

describe('diasAte', () => {
  it('atravessa o horário de verão sem erro', () => {
    expect(diasAte('2027-03-01', '2027-02-01')).toBe(28)
    expect(diasAte('2026-11-01', '2026-10-01')).toBe(31)
  })
})
