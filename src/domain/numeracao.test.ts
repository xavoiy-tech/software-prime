import { describe, expect, it } from 'vitest'
import { identificacaoPedido, lerUltimoNumero, proximoNumeroPrevisto, ULTIMO_NUMERO_MAXIMO } from './numeracao'

describe('proximoNumeroPrevisto', () => {
  it('sem livres, segue a sequência', () => {
    expect(proximoNumeroPrevisto(34395, [])).toBe(34396)
    expect(proximoNumeroPrevisto(0, [])).toBe(1)
  })

  it('reaproveita o menor livre antes da sequência', () => {
    expect(proximoNumeroPrevisto(34395, [34390, 34380])).toBe(34380)
  })

  it('ignora livre acima do último número', () => {
    expect(proximoNumeroPrevisto(34395, [34400])).toBe(34396)
    expect(proximoNumeroPrevisto(34395, [34400, 34390])).toBe(34390)
  })

  it('ignora zero, negativo, decimal e repetidos', () => {
    expect(proximoNumeroPrevisto(100, [0, -5, 2.5])).toBe(101)
    expect(proximoNumeroPrevisto(100, [50, 50, 70])).toBe(50)
  })

  it('livre igual ao último é entregue', () => {
    expect(proximoNumeroPrevisto(21465, [21465])).toBe(21465)
  })
})

describe('lerUltimoNumero', () => {
  it('aceita inteiro com ou sem ponto de milhar', () => {
    expect(lerUltimoNumero('34395')).toEqual({ ok: true, valor: 34395 })
    expect(lerUltimoNumero(' 34.395 ')).toEqual({ ok: true, valor: 34395 })
    expect(lerUltimoNumero('1.234.567')).toEqual({ ok: true, valor: 1234567 })
    expect(lerUltimoNumero('0')).toEqual({ ok: true, valor: 0 })
    expect(lerUltimoNumero('007')).toEqual({ ok: true, valor: 7 })
    expect(lerUltimoNumero(String(ULTIMO_NUMERO_MAXIMO))).toEqual({ ok: true, valor: ULTIMO_NUMERO_MAXIMO })
  })

  it('recusa vazio, negativo, decimal, milhar malformado e letras', () => {
    expect(lerUltimoNumero('')).toEqual({ ok: false, erro: 'Informe o último número usado.' })
    expect(lerUltimoNumero('   ').ok).toBe(false)
    expect(lerUltimoNumero('-1')).toEqual({ ok: false, erro: 'O número não pode ser negativo.' })
    expect(lerUltimoNumero('1,5')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
    expect(lerUltimoNumero('34.39')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
    expect(lerUltimoNumero('abc')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
    expect(lerUltimoNumero('12a')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
  })

  it('recusa valor que não cabe no banco', () => {
    expect(lerUltimoNumero('2147483647')).toEqual({ ok: false, erro: 'Número grande demais.' })
    expect(lerUltimoNumero('99999999999999999999')).toEqual({ ok: false, erro: 'Número grande demais.' })
  })
})

describe('identificacaoPedido', () => {
  it('job_orçamento quando há job', () => {
    expect(identificacaoPedido(34395, 21465)).toBe('21465_34395')
  })

  it('só o orçamento quando não há job', () => {
    expect(identificacaoPedido(34395, null)).toBe('34395')
    expect(identificacaoPedido('U1234', null)).toBe('U1234')
  })
})
