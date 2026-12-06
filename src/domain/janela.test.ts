import { describe, expect, it } from 'vitest'
import { acaoDoEsc, cliqueForaFecha, ESC_CONFIRMA_MS } from './janela'

describe('acaoDoEsc', () => {
  it('sem nada alterado, fecha no primeiro Esc', () => {
    expect(acaoDoEsc(false, null, 1000)).toBe('fechar')
  })

  it('com formulário alterado, o primeiro Esc só avisa', () => {
    expect(acaoDoEsc(true, null, 1000)).toBe('avisar')
  })

  it('segundo Esc dentro do prazo fecha', () => {
    expect(acaoDoEsc(true, 1000, 1000 + ESC_CONFIRMA_MS - 1)).toBe('fechar')
  })

  it('segundo Esc depois do prazo avisa de novo', () => {
    expect(acaoDoEsc(true, 1000, 1000 + ESC_CONFIRMA_MS)).toBe('avisar')
  })

  it('relógio voltando não conta como confirmação', () => {
    expect(acaoDoEsc(true, 5000, 4000)).toBe('avisar')
  })
})

describe('cliqueForaFecha', () => {
  it('fecha janela sem formulário', () => {
    expect(cliqueForaFecha(false)).toBe(true)
  })

  it('não fecha janela com formulário', () => {
    expect(cliqueForaFecha(true)).toBe(false)
  })
})
