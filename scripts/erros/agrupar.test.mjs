import { describe, expect, it } from 'vitest'
import { agrupar, agruparResumo, descreverGrupo, descreverResumo } from './agrupar.mjs'

const e = (extra) => ({
  criado_em: '2026-12-09T12:00:00Z',
  origem: 'tela',
  rota: '/jobs',
  mensagem: 'quebrou',
  codigo: null,
  versao: 'abc1234',
  pessoa_id: 'p1',
  ...extra,
})

describe('agrupar', () => {
  it('conta a mesma falha na mesma tela e separa as diferentes', () => {
    const g = agrupar([e(), e(), e({ rota: '/orcamentos' }), e({ mensagem: 'outra' })], {})
    expect(g.map((x) => x.vezes)).toEqual([2, 1, 1])
    expect(g[0]).toMatchObject({ mensagem: 'quebrou', rota: '/jobs', vezes: 2 })
  })

  it('guarda a primeira e a última data, as versões e os perfis, sem identificador de pessoa', () => {
    const [g] = agrupar(
      [
        e({ criado_em: '2026-12-09T15:00:00Z', versao: 'bbb', pessoa_id: 'p2' }),
        e({ criado_em: '2026-12-09T10:00:00Z', versao: 'aaa' }),
        e({ criado_em: '2026-12-09T12:00:00Z', versao: 'aaa' }),
      ],
      { p1: 'comercial', p2: 'coordenacao' },
    )
    expect(g.primeira).toBe('2026-12-09T10:00:00Z')
    expect(g.ultima).toBe('2026-12-09T15:00:00Z')
    expect(g.versoes).toEqual(['aaa', 'bbb'])
    expect(g.perfis).toEqual({ comercial: 2, coordenacao: 1 })
    expect(JSON.stringify(g)).not.toMatch(/p1|p2/)
  })

  it('ordena do mais frequente para o menos e, no empate, do mais recente', () => {
    const g = agrupar([
      e({ mensagem: 'a', criado_em: '2026-12-01T00:00:00Z' }),
      e({ mensagem: 'b', criado_em: '2026-12-05T00:00:00Z' }),
      e({ mensagem: 'c' }),
      e({ mensagem: 'c' }),
    ])
    expect(g.map((x) => x.mensagem)).toEqual(['c', 'b', 'a'])
  })

  it('pessoa sem perfil conhecido aparece como "sem perfil"', () => {
    expect(agrupar([e()], {})[0].perfis).toEqual({ 'sem perfil': 1 })
  })

  it('lista vazia', () => {
    expect(agrupar([])).toEqual([])
  })
})

describe('descreverGrupo', () => {
  it('mostra vezes, tela, versão e perfil no horário de São Paulo, sem nome de pessoa', () => {
    const [g] = agrupar([e({ codigo: '42501' })], { p1: 'financeiro' })
    const texto = descreverGrupo(g)
    expect(texto).toContain('1x  quebrou')
    expect(texto).toContain('tela /jobs')
    expect(texto).toContain('código 42501')
    expect(texto).toContain('09/12 09:00')
    expect(texto).toContain('versão abc1234')
    expect(texto).toContain('perfil financeiro 1')
  })
})

describe('agruparResumo (homologação, T-187)', () => {
  it('conta por origem, tela e código, sem mensagem, data nem perfil', () => {
    const grupos = agruparResumo([
      e({ mensagem: 'valor digitado 123' }),
      e({ mensagem: 'outro valor 456' }),
      e({ rota: '/financeiro', codigo: '42501' }),
    ])
    expect(grupos).toEqual([
      { origem: 'tela', rota: '/jobs', codigo: '', vezes: 2 },
      { origem: 'tela', rota: '/financeiro', codigo: '42501', vezes: 1 },
    ])
    const texto = grupos.map(descreverResumo).join('\n')
    expect(texto).toBe('2x  tela /jobs · origem tela\n1x  tela /financeiro · origem tela · código 42501')
    expect(texto).not.toMatch(/valor|123|456|p1|abc1234/)
  })

  it('sem rota mostra (sem endereço)', () => {
    expect(descreverResumo({ origem: 'servidor', rota: '', codigo: '', vezes: 3 })).toBe(
      '3x  tela (sem endereço) · origem servidor',
    )
  })
})
