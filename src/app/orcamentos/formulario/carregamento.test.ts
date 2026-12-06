import { describe, expect, it } from 'vitest'
import { falhouAoCarregar, situacaoDaJanela } from './carregamento'

describe('carregamento da janela do orçamento', () => {
  it('recarga em segundo plano que falha (com os dados já lidos) não é falha', () => {
    expect(falhouAoCarregar([{ isError: true, data: [] }])).toBe(false)
    expect(falhouAoCarregar([{ isError: true, data: null }])).toBe(false)
  })

  it('falha sem nunca ter trazido dados é falha', () => {
    expect(
      falhouAoCarregar([
        { isError: false, data: [] },
        { isError: true, data: undefined },
      ]),
    ).toBe(true)
  })

  it('antes de abrir: erro, carregando, não encontrado ou o formulário', () => {
    const base = { jaAbriu: false, falhou: false, pronto: true, naoEncontrado: false }
    expect(situacaoDaJanela({ ...base, falhou: true })).toBe('erro')
    expect(situacaoDaJanela({ ...base, pronto: false })).toBe('carregando')
    expect(situacaoDaJanela({ ...base, naoEncontrado: true })).toBe('nao-encontrado')
    expect(situacaoDaJanela(base)).toBe('formulario')
  })

  it('depois de aberto, o formulário fica na tela mesmo com falha ou recarga (nada do que foi digitado se perde)', () => {
    expect(situacaoDaJanela({ jaAbriu: true, falhou: true, pronto: false, naoEncontrado: true })).toBe('formulario')
  })
})
