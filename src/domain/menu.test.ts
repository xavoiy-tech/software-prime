import { describe, expect, it } from 'vitest'
import type { Perfil } from './equipe'
import { abasDoPerfil, paginaInicial, podeVerFinanceiro } from './menu'

const nomes = (perfil: Perfil) => abasDoPerfil(perfil).map((a) => a.nome)
const PERFIS: Perfil[] = ['coordenacao', 'comercial', 'financeiro', 'executor']

describe('abas por perfil', () => {
  it('coordenação', () => {
    expect(nomes('coordenacao')).toEqual([
      'Visão Geral',
      'Orçamentos',
      'Jobs',
      'Calendário',
      'Executores Internos',
      'Executores Externos',
      'Financeiro',
      'Arquivo',
      'Clientes',
      'Exportar dados',
      'Configurações',
    ])
  })

  it('comercial', () => {
    expect(nomes('comercial')).toEqual(['Visão Geral', 'Orçamentos', 'Jobs', 'Calendário', 'Arquivo', 'Clientes'])
  })

  it('financeiro', () => {
    expect(nomes('financeiro')).toEqual([
      'Visão Geral',
      'Orçamentos',
      'Jobs',
      'Executores Externos',
      'Financeiro',
      'Arquivo',
      'Clientes',
      'Exportar dados',
    ])
  })

  it('executor só tem "Meus serviços"', () => {
    expect(abasDoPerfil('executor')).toEqual([{ rota: '/executores', nome: 'Meus serviços' }])
  })

  it('a aba Financeiro é só da coordenação e do financeiro (T-87 R5)', () => {
    for (const p of PERFIS) {
      expect(
        abasDoPerfil(p)
          .map((a) => a.rota)
          .includes('/financeiro'),
      ).toBe(p === 'coordenacao' || p === 'financeiro')
      expect(podeVerFinanceiro(p)).toBe(p === 'coordenacao' || p === 'financeiro')
    }
    expect(podeVerFinanceiro(null)).toBe(false)
  })

  it('Exportar dados é só da coordenação e do financeiro (T-103)', () => {
    for (const p of PERFIS) {
      expect(
        abasDoPerfil(p)
          .map((a) => a.rota)
          .includes('/exportar'),
      ).toBe(p === 'coordenacao' || p === 'financeiro')
    }
  })

  it('sem perfil não há aba', () => {
    expect(abasDoPerfil(null)).toEqual([])
    expect(abasDoPerfil(undefined)).toEqual([])
  })
})

describe('página inicial', () => {
  it('Visão Geral para o escritório e "Meus serviços" para o executor', () => {
    expect(PERFIS.map(paginaInicial)).toEqual(['/', '/', '/', '/executores'])
  })

  it('está sempre entre as abas do perfil', () => {
    for (const p of PERFIS) expect(abasDoPerfil(p).map((a) => a.rota)).toContain(paginaInicial(p))
  })
})
