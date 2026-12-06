import { describe, expect, it } from 'vitest'
import { deveAbrirLista, filtrarSugestoes, normalizarBusca, ordenarOpcoes } from './sugestoes'

const op = (...nomes: string[]) => nomes.map((n) => ({ valor: n, rotulo: n }))
const rotulos = (l: { rotulo: string }[]) => l.map((o) => o.rotulo)

describe('normalizarBusca', () => {
  it('ignora acento, maiúscula e espaços', () => {
    expect(normalizarBusca('  João  da   Silva ')).toBe('joao da silva')
    expect(normalizarBusca('ORÇAMENTO')).toBe('orcamento')
  })
})

describe('filtrarSugestoes', () => {
  const opcoes = op('Maria Souza', 'João Lima', 'Ana Joana', 'Joaquim', 'Bruno')

  it('"joao" encontra "João"', () => {
    expect(rotulos(filtrarSugestoes(opcoes, 'joao'))).toEqual(['João Lima'])
  })

  it('começa-com antes de contém, em ordem alfabética', () => {
    expect(rotulos(filtrarSugestoes(opcoes, 'jo'))).toEqual(['João Lima', 'Joaquim', 'Ana Joana'])
  })

  it('respeita o limite', () => {
    expect(filtrarSugestoes(opcoes, 'a', 2)).toHaveLength(2)
  })

  it('texto vazio → lista vazia', () => {
    expect(filtrarSugestoes(opcoes, '')).toEqual([])
    expect(filtrarSugestoes(opcoes, '   ')).toEqual([])
  })

  it('não repete opções', () => {
    expect(rotulos(filtrarSugestoes(op('Bruno', 'Bruno'), 'br'))).toEqual(['Bruno'])
  })
})

describe('ordenarOpcoes', () => {
  it('ordena em pt-BR e corta no limite', () => {
    expect(rotulos(ordenarOpcoes(op('Érica', 'Bruno', 'Ana'), 2))).toEqual(['Ana', 'Bruno'])
  })
})

describe('deveAbrirLista', () => {
  it('foco nunca abre', () => {
    expect(deveAbrirLista('foco', '', false)).toBe(false)
    expect(deveAbrirLista('foco', 'a', true)).toBe(false)
  })

  it('clique só abre com abrirAoClicar', () => {
    expect(deveAbrirLista('clique', '', false)).toBe(false)
    expect(deveAbrirLista('clique', 'abc', false)).toBe(false)
    expect(deveAbrirLista('clique', '', true)).toBe(true)
  })

  it('digitação abre com texto e fecha ao apagar tudo', () => {
    expect(deveAbrirLista('digitacao', 'j', false)).toBe(true)
    expect(deveAbrirLista('digitacao', '', false)).toBe(false)
    expect(deveAbrirLista('digitacao', '', true)).toBe(true)
  })
})
