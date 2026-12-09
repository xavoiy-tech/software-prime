import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { definirDestino, jaRegistrado, registrarErro, reiniciarRegistro } from './erros'
import { desligarVerComo, ligarVerComo } from './verComo'

describe('registrarErro', () => {
  beforeEach(reiniciarRegistro)
  afterEach(reiniciarRegistro)

  it('entrega o registro limpo e com a versão', () => {
    const destino = vi.fn()
    definirDestino(destino)
    registrarErro(new Error('falhou para fulano@exemplo.com'), 'tela')
    expect(destino).toHaveBeenCalledTimes(1)
    expect(destino.mock.calls[0][0]).toMatchObject({ origem: 'tela', mensagem: 'falhou para [e-mail]' })
    expect(destino.mock.calls[0][0].versao).toBeTruthy()
  })

  it('não repete a mesma falha nem registra recusa esperada ou erro já registrado', () => {
    const destino = vi.fn()
    definirDestino(destino)
    registrarErro(new Error('quebrou'), 'leitura')
    registrarErro(new Error('quebrou'), 'leitura')
    registrarErro({ code: 'P0001', message: 'Preencha o prazo.' }, 'gravacao')
    const traduzido = new Error('Não foi possível concluir.')
    jaRegistrado(traduzido)
    registrarErro(traduzido, 'gravacao')
    expect(destino).toHaveBeenCalledTimes(1)
  })

  it('com "Ver como" ligado não registra nada, nem gasta o limite', () => {
    const destino = vi.fn()
    definirDestino(destino)
    ligarVerComo()
    try {
      registrarErro(new Error('durante o ver como'), 'tela')
    } finally {
      desligarVerComo()
    }
    expect(destino).not.toHaveBeenCalled()
    registrarErro(new Error('durante o ver como'), 'tela')
    expect(destino).toHaveBeenCalledTimes(1)
  })

  it('destino que quebra não propaga', () => {
    definirDestino(() => {
      throw new Error('destino fora')
    })
    expect(() => registrarErro(new Error('a'), 'tela')).not.toThrow()
  })

  it('destino que falha depois não gera rejeição solta', async () => {
    const envio = Promise.reject(new Error('destino fora'))
    const apanhado = vi.spyOn(envio, 'catch')
    definirDestino(() => envio)
    registrarErro(new Error('b'), 'tela')
    expect(apanhado).toHaveBeenCalled()
  })

  it('destino que tenta registrar de novo não entra em ciclo', () => {
    const destino = vi.fn(() => registrarErro(new Error('do próprio registro'), 'gravacao'))
    definirDestino(destino)
    registrarErro(new Error('c'), 'tela')
    expect(destino).toHaveBeenCalledTimes(1)
  })
})
