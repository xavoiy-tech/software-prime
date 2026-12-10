import { describe, expect, it } from 'vitest'
import type { ClienteCadastro } from '../clientes'
import { clientesSemelhantes, situacaoDoClienteDigitado } from './clienteDigitado'

function cliente(id: string, nome: string, ativo = true): ClienteCadastro {
  return { id, nome, ativo, tipo: 'pj', solicitantes: [], precos: [] } as unknown as ClienteCadastro
}

const CLIENTES = [
  cliente('1', 'José Silva'),
  cliente('2', 'Acme do Brasil'),
  cliente('3', 'Acme Tradutores'),
  cliente('4', 'Maria Antiga', false),
  cliente('5', 'Transportadora Horizonte'),
]

describe('clientesSemelhantes', () => {
  it('acha o cliente igual sem acento, sem trocar o texto sozinho', () => {
    expect(clientesSemelhantes(CLIENTES, 'Jose Silva').map((c) => c.id)).toEqual(['1'])
  })

  it('não sugere o cliente de nome exato (esse já está escolhido)', () => {
    expect(clientesSemelhantes(CLIENTES, 'josé  silva')).toEqual([])
  })

  it('sugere o que começa com o texto, em ordem alfabética', () => {
    expect(clientesSemelhantes(CLIENTES, 'Acme').map((c) => c.id)).toEqual(['2', '3'])
  })

  it('sugere nome com uma letra trocada', () => {
    expect(clientesSemelhantes(CLIENTES, 'Transportadora Horisonte').map((c) => c.id)).toEqual(['5'])
  })

  it('não sugere cliente desativado nem nome sem parecido', () => {
    expect(clientesSemelhantes(CLIENTES, 'Maria Antiga')).toEqual([])
    expect(clientesSemelhantes(CLIENTES, 'Zeta Comercial')).toEqual([])
  })

  it('respeita o limite e ignora texto vazio', () => {
    expect(clientesSemelhantes(CLIENTES, 'Acme', 1)).toHaveLength(1)
    expect(clientesSemelhantes(CLIENTES, '   ')).toEqual([])
  })
})

describe('situacaoDoClienteDigitado', () => {
  it('vazio', () => {
    expect(situacaoDoClienteDigitado('  ', null, null, CLIENTES)).toEqual({ situacao: 'vazio' })
  })

  it('com cliente cadastrado escolhido', () => {
    expect(situacaoDoClienteDigitado('José Silva', '1', null, CLIENTES)).toEqual({ situacao: 'cadastrado' })
  })

  it('nome que não está no cadastro: não encontrado, com sugestão, até escolher o tipo', () => {
    expect(situacaoDoClienteDigitado('Jose Silva', null, null, CLIENTES)).toEqual({
      situacao: 'nao_encontrado',
      semelhantes: [CLIENTES[0]],
    })
  })

  it('só vira cliente novo depois de escolher o tipo', () => {
    expect(situacaoDoClienteDigitado('Jose Silva', null, 'pf', CLIENTES)).toEqual({
      situacao: 'novo',
      tipo: 'pf',
      semelhantes: [CLIENTES[0]],
    })
  })
})
