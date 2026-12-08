import { describe, expect, it } from 'vitest'
import { emVigor, PERFIS_DO_ESTORNO, podeEstornar, somenteEmVigor, validarMotivoEstorno } from './estorno'

describe('podeEstornar', () => {
  it('coordenação e financeiro podem; comercial, executor e sem perfil não', () => {
    expect(PERFIS_DO_ESTORNO).toEqual(['coordenacao', 'financeiro'])
    expect(podeEstornar('coordenacao')).toBe(true)
    expect(podeEstornar('financeiro')).toBe(true)
    expect(podeEstornar('comercial')).toBe(false)
    expect(podeEstornar('executor')).toBe(false)
    expect(podeEstornar(null)).toBe(false)
  })
})

describe('validarMotivoEstorno', () => {
  it('motivo vazio ou só com espaços é recusado', () => {
    expect(validarMotivoEstorno('')).toBe('Informe o motivo do estorno.')
    expect(validarMotivoEstorno('   \n ')).toBe('Informe o motivo do estorno.')
  })

  it('motivo preenchido passa', () => {
    expect(validarMotivoEstorno('Valor lançado errado')).toBeNull()
  })
})

describe('emVigor e somenteEmVigor', () => {
  const ativo = { id: 'a', estornadoEm: null }
  const estornado = { id: 'b', estornadoEm: '2026-12-08T13:00:00Z' }
  const outro = { id: 'c', estornadoEm: null }

  it('estornado não vale', () => {
    expect(emVigor(ativo)).toBe(true)
    expect(emVigor(estornado)).toBe(false)
  })

  it('tira os estornados e mantém a ordem', () => {
    expect(somenteEmVigor([ativo, estornado, outro])).toEqual([ativo, outro])
    expect(somenteEmVigor([])).toEqual([])
  })
})
