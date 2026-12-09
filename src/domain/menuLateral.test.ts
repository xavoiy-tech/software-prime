import { describe, expect, it } from 'vitest'
import type { Perfil } from './equipe'
import { abasDoPerfil } from './menu'
import {
  chaveMenuRecolhido,
  iniciaisDoNome,
  lerMenuRecolhido,
  menuLateral,
  rotasDoMenu,
  temFilhos,
  titulosDosGrupos,
  valorMenuRecolhido,
} from './menuLateral'

const PERFIS: Perfil[] = ['coordenacao', 'comercial', 'financeiro', 'executor']

describe('menuLateral', () => {
  it.each(PERFIS)('perfil %s: mesmos itens, ordem e nomes de abasDoPerfil', (perfil) => {
    const grupos = menuLateral(perfil)
    expect(grupos).toHaveLength(1)
    expect(grupos[0]?.titulo).toBeUndefined()
    expect(grupos[0]?.itens).toEqual(abasDoPerfil(perfil).map((a) => ({ rota: a.rota, nome: a.nome })))
  })

  it('sem perfil, nenhum grupo', () => {
    expect(menuLateral(null)).toEqual([])
    expect(menuLateral(undefined)).toEqual([])
  })

  it('item de rota que ainda não tem ícone entra no fim do grupo', () => {
    const abas = [...abasDoPerfil('coordenacao'), { rota: '/novidade', nome: 'Novidade' }]
    const itens = menuLateral('coordenacao', abas)[0]?.itens ?? []
    expect(itens.at(-1)).toEqual({ rota: '/novidade', nome: 'Novidade' })
    expect(itens).toHaveLength(abasDoPerfil('coordenacao').length + 1)
  })

  it('distingue item com filhos de item sem filhos', () => {
    const simples = { rota: '/jobs', nome: 'Jobs' }
    const pai = { rota: '/financeiro', nome: 'Financeiro', filhos: [{ rota: '/financeiro/pagar', nome: 'A pagar' }] }
    expect(temFilhos(simples)).toBe(false)
    expect(temFilhos({ ...simples, filhos: [] })).toBe(false)
    expect(temFilhos(pai)).toBe(true)
  })

  it('rotas navegáveis ignoram o item pai e incluem os filhos', () => {
    const grupos = [
      {
        itens: [
          { rota: '/', nome: 'Visão Geral' },
          { rota: '/financeiro', nome: 'Financeiro', filhos: [{ rota: '/financeiro/pagar', nome: 'A pagar' }] },
        ],
      },
    ]
    expect(rotasDoMenu(grupos)).toEqual(['/', '/financeiro/pagar'])
  })

  it('título de grupo só aparece quando há mais de um grupo', () => {
    const um = [{ titulo: 'Principal', itens: [{ rota: '/', nome: 'Visão Geral' }] }]
    expect(titulosDosGrupos(um)[0]?.titulo).toBeUndefined()
    const dois = [...um, { titulo: 'Financeiro', itens: [{ rota: '/f', nome: 'F' }] }]
    expect(titulosDosGrupos(dois).map((g) => g.titulo)).toEqual(['Principal', 'Financeiro'])
  })
})

describe('preferência de recolher', () => {
  it('lê o valor guardado: só "1" recolhe', () => {
    expect(lerMenuRecolhido('1')).toBe(true)
    expect(lerMenuRecolhido('0')).toBe(false)
    expect(lerMenuRecolhido(undefined)).toBe(false)
    expect(lerMenuRecolhido('lixo')).toBe(false)
    expect(lerMenuRecolhido(null)).toBe(false)
  })

  it('grava e lê de volta', () => {
    expect(lerMenuRecolhido(valorMenuRecolhido(true))).toBe(true)
    expect(lerMenuRecolhido(valorMenuRecolhido(false))).toBe(false)
  })

  it('a chave é separada por pessoa', () => {
    expect(chaveMenuRecolhido('a')).not.toBe(chaveMenuRecolhido('b'))
  })
})

describe('iniciaisDoNome', () => {
  it('primeira e última inicial', () => {
    expect(iniciaisDoNome('Ana Maria Souza')).toBe('AS')
    expect(iniciaisDoNome('ana')).toBe('A')
    expect(iniciaisDoNome('  ')).toBe('')
    expect(iniciaisDoNome(undefined)).toBe('')
  })
})
