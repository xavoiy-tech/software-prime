import { describe, expect, it } from 'vitest'
import { uuidV5 } from './uuid.mjs'

const ESPACO_DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8'

describe('uuidV5', () => {
  it('bate com o vetor conhecido (uuid5 de www.example.com no espaço DNS)', () => {
    expect(uuidV5('www.example.com', ESPACO_DNS)).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2')
  })

  it('mesmo texto, mesmo id; textos diferentes, ids diferentes', () => {
    expect(uuidV5('regra:ext-03:TRD')).toBe(uuidV5('regra:ext-03:TRD'))
    expect(uuidV5('regra:ext-03:TRD')).not.toBe(uuidV5('regra:ext-03:REV'))
  })

  it('tem formato de UUID versão 5', () => {
    expect(uuidV5('qualquer')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
