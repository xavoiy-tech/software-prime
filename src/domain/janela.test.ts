import { describe, expect, it } from 'vitest'
import { acaoDoEsc, cliqueForaFecha, criarControleEsc, ESC_CONFIRMA_MS } from './janela'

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

describe('criarControleEsc', () => {
  it('com algo digitado: primeiro Esc avisa, segundo fecha, venha de um campo ou de fora dele', () => {
    let t = 1000
    const c = criarControleEsc(() => t)
    expect(c.apertar(true)).toBe('avisar') // ex.: foco no título (evento cancel)
    t += 500
    expect(c.apertar(true)).toBe('fechar')
  })

  it('depois de fechar, o próximo Esc com algo digitado volta a avisar', () => {
    let t = 1000
    const c = criarControleEsc(() => t)
    c.apertar(true)
    t += 100
    c.apertar(true)
    t += 100
    expect(c.apertar(true)).toBe('avisar')
  })

  it('reiniciar ao abrir desarma o aviso anterior', () => {
    let t = 1000
    const c = criarControleEsc(() => t)
    c.apertar(true)
    c.reiniciar()
    t += 100
    expect(c.apertar(true)).toBe('avisar')
  })

  it('sem nada digitado, fecha no primeiro Esc', () => {
    expect(criarControleEsc(() => 0).apertar(false)).toBe('fechar')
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
