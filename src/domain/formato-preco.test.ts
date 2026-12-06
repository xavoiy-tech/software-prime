import { describe, expect, it } from 'vitest'
import { lerCampoPrecoUnitario } from './formato'

describe('lerCampoPrecoUnitario', () => {
  it('devolve dezmilésimos, não centavos', () => {
    expect(lerCampoPrecoUnitario('0,085')).toEqual({ dezmilesimos: 850, valido: true, erro: null })
    expect(lerCampoPrecoUnitario('R$ 35,1')).toEqual({ dezmilesimos: 351000, valido: true, erro: null })
  })

  it('vazio é válido e sem valor', () => {
    expect(lerCampoPrecoUnitario('  ')).toEqual({ dezmilesimos: null, valido: true, erro: null })
  })

  it('mais de 4 casas gera aviso', () => {
    expect(lerCampoPrecoUnitario('0,08505')).toEqual({
      dezmilesimos: null,
      valido: false,
      erro: 'Use no máximo 4 casas decimais',
    })
    expect(lerCampoPrecoUnitario('-0,08').valido).toBe(false)
  })
})
