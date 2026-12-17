import { describe, expect, it } from 'vitest'
import { ambienteDeTeste } from './ambiente'

describe('ambienteDeTeste', () => {
  it('liga só com o valor "teste"', () => {
    expect(ambienteDeTeste('teste')).toBe(true)
    expect(ambienteDeTeste(' Teste ')).toBe(true)
  })
  it('fica desligado sem valor ou com outro valor', () => {
    expect(ambienteDeTeste(undefined)).toBe(false)
    expect(ambienteDeTeste('')).toBe(false)
    expect(ambienteDeTeste('producao')).toBe(false)
    expect(ambienteDeTeste('nao')).toBe(false)
  })
})
