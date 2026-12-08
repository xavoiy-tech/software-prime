import { describe, expect, it } from 'vitest'
import type { Perfil } from './equipe'
import { abasDoPerfil, paginaInicial } from './menu'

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
      'Arquivo',
      'Clientes',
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
      'Arquivo',
      'Clientes',
    ])
  })

  it('executor só tem "Meus serviços"', () => {
    expect(abasDoPerfil('executor')).toEqual([{ rota: '/executores', nome: 'Meus serviços' }])
  })

  it('ninguém tem a aba Financeiro, que ainda não existe', () => {
    for (const p of PERFIS) expect(abasDoPerfil(p).map((a) => a.rota)).not.toContain('/financeiro')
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
