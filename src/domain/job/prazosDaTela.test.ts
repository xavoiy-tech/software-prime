import { describe, expect, it } from 'vitest'
import {
  erroAoAutorizarPedido,
  lerDiasDaProrrogacao,
  MSG_PEDIDO_DESATUALIZADO,
  perfilMexeNosPrazos,
  prazoClienteVisivel,
} from './prazos'

describe('quem mexe nos prazos (tela)', () => {
  it('só coordenação e comercial', () => {
    expect(perfilMexeNosPrazos('coordenacao')).toBe(true)
    expect(perfilMexeNosPrazos('comercial')).toBe(true)
    expect(perfilMexeNosPrazos('financeiro')).toBe(false)
    expect(perfilMexeNosPrazos('executor')).toBe(false)
    expect(perfilMexeNosPrazos(null)).toBe(false)
  })
})

describe('prazo ao cliente mostrado', () => {
  const base = { prazo: '2026-12-10', prazoCliente: '2026-12-10', podeMexer: false, haPedido: false }

  it('quem só lê vê o prazo ao cliente apenas quando é diferente do de entrega', () => {
    expect(prazoClienteVisivel(base)).toBeNull()
    expect(prazoClienteVisivel({ ...base, prazoCliente: '2026-12-15' })).toBe('2026-12-15')
  })

  it('quem mexe vê também quando é igual, para ter o que mudar', () => {
    expect(prazoClienteVisivel({ ...base, podeMexer: true })).toBe('2026-12-10')
  })

  it('com pedido pendente aparece sempre', () => {
    expect(prazoClienteVisivel({ ...base, haPedido: true })).toBe('2026-12-10')
  })

  it('executor nunca vê o prazo ao cliente, nem com pedido pendente (T-124 R3)', () => {
    const exec = { ...base, prazoCliente: '2026-12-15', perfil: 'executor' as const }
    expect(prazoClienteVisivel(exec)).toBeNull()
    expect(prazoClienteVisivel({ ...exec, haPedido: true, podeMexer: true })).toBeNull()
    expect(prazoClienteVisivel({ ...exec, perfil: 'coordenacao' })).toBe('2026-12-15')
  })

  it('sem prazo ao cliente não há o que mostrar', () => {
    expect(prazoClienteVisivel({ ...base, prazoCliente: null, podeMexer: true, haPedido: true })).toBeNull()
  })
})

describe('dias digitados na prorrogação', () => {
  it('vazio vira nulo; número vira número', () => {
    expect(lerDiasDaProrrogacao('')).toBeNull()
    expect(lerDiasDaProrrogacao('   ')).toBeNull()
    expect(lerDiasDaProrrogacao('2')).toBe(2)
    expect(lerDiasDaProrrogacao(' 30 ')).toBe(30)
  })

  it('decimal e texto não viram inteiro válido (a regra recusa)', () => {
    expect(lerDiasDaProrrogacao('1,5')).toBe(1.5)
    expect(lerDiasDaProrrogacao('dois')).toBeNaN()
  })
})

describe('antes de autorizar o pedido', () => {
  const pedido = {
    pedidoDe: '2026-12-11',
    pedidoPara: '2026-12-15',
    prazoEntrega: '2026-12-10',
    prazoCliente: '2026-12-11',
  }

  it('tudo em ordem: nada a dizer', () => {
    expect(erroAoAutorizarPedido(pedido)).toBeNull()
  })

  it('o prazo ao cliente mudou desde o pedido', () => {
    expect(erroAoAutorizarPedido({ ...pedido, prazoCliente: '2026-12-12' })).toBe(MSG_PEDIDO_DESATUALIZADO)
    expect(erroAoAutorizarPedido({ ...pedido, pedidoDe: null })).toBe(MSG_PEDIDO_DESATUALIZADO)
  })

  it('a entrega de agora passa do prazo pedido ao cliente', () => {
    expect(erroAoAutorizarPedido({ ...pedido, prazoEntrega: '2026-12-16' })).toBe(
      'O prazo ao cliente (15/12) não pode ser anterior ao prazo de entrega (16/12).',
    )
  })

  it('prazo ao cliente vazio no pedido e no job: vale', () => {
    expect(erroAoAutorizarPedido({ ...pedido, pedidoDe: null, prazoCliente: null })).toBeNull()
  })

  it('o mesmo dia da entrega vale', () => {
    expect(erroAoAutorizarPedido({ ...pedido, pedidoPara: '2026-12-10' })).toBeNull()
  })

  it('pedido do prazo ao cliente dito pelo campo se comporta como sempre', () => {
    expect(erroAoAutorizarPedido({ ...pedido, campo: 'cliente' })).toBeNull()
    expect(erroAoAutorizarPedido({ ...pedido, campo: 'cliente', prazoCliente: '2026-12-12' })).toBe(
      MSG_PEDIDO_DESATUALIZADO,
    )
  })
})

describe('antes de autorizar o pedido do prazo de entrega', () => {
  // A entrega estava em 10/12, o cliente em 15/12; a coordenação pediu a entrega para 14/12.
  const pedido = {
    campo: 'entrega' as const,
    pedidoDe: '2026-12-10',
    pedidoPara: '2026-12-14',
    prazoEntrega: '2026-12-10',
    prazoCliente: '2026-12-15',
  }

  it('tudo em ordem: nada a dizer', () => {
    expect(erroAoAutorizarPedido(pedido)).toBeNull()
  })

  it('a entrega mudou desde o pedido', () => {
    expect(erroAoAutorizarPedido({ ...pedido, prazoEntrega: '2026-12-11' })).toBe(MSG_PEDIDO_DESATUALIZADO)
    expect(erroAoAutorizarPedido({ ...pedido, prazoEntrega: null })).toBe(MSG_PEDIDO_DESATUALIZADO)
  })

  it('o prazo ao cliente andou e ficou antes da nova entrega', () => {
    expect(erroAoAutorizarPedido({ ...pedido, prazoCliente: '2026-12-12' })).toBe(
      'O prazo ao cliente (12/12) não pode ser anterior ao prazo de entrega (14/12).',
    )
  })

  it('o mesmo dia do cliente vale; cliente vazio não limita', () => {
    expect(erroAoAutorizarPedido({ ...pedido, prazoCliente: '2026-12-14' })).toBeNull()
    expect(erroAoAutorizarPedido({ ...pedido, prazoCliente: null })).toBeNull()
  })
})
