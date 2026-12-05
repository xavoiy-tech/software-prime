import { describe, expect, it } from 'vitest'
import { laudas, palavrasDeVideo } from './laudas'

describe('laudas', () => {
  it('aplica palavras × 1,15 ÷ 160 com 2 casas', () => {
    expect(laudas(160)).toBe(1.15)
    expect(laudas(1000)).toBe(7.19)
    expect(laudas(11080)).toBe(79.64)
  })

  it('retorna 0 para vazio, zero ou negativo', () => {
    expect(laudas(0)).toBe(0)
    expect(laudas(-10)).toBe(0)
    expect(laudas(Number.NaN)).toBe(0)
  })
})

describe('palavrasDeVideo', () => {
  it('estima 160 palavras por minuto', () => {
    expect(palavrasDeVideo(10)).toBe(1600)
    expect(palavrasDeVideo(0)).toBe(0)
  })
})
