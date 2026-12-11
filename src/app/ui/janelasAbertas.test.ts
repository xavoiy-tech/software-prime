import { afterEach, describe, expect, it } from 'vitest'
import { janelaDoTopo, registrarJanelaAberta } from './janelasAbertas'

interface Falsa {
  open: boolean
  isConnected: boolean
}

const criadas: Falsa[] = []

/** Janela de mentira: só o que `janelasAbertas` lê. */
function janela(): HTMLDialogElement & Falsa {
  const j: Falsa = { open: true, isConnected: true }
  criadas.push(j)
  return j as unknown as HTMLDialogElement & Falsa
}

afterEach(() => {
  for (const j of criadas) j.open = false
  criadas.length = 0
})

describe('janela do topo', () => {
  it('é a última aberta, mesmo que tenha vindo antes no documento', () => {
    const debaixo = janela()
    const cima = janela()
    registrarJanelaAberta(debaixo)
    registrarJanelaAberta(cima)
    expect(janelaDoTopo()).toBe(cima)
  })

  it('fechada a de cima, volta para a de baixo', () => {
    const debaixo = janela()
    const cima = janela()
    registrarJanelaAberta(debaixo)
    registrarJanelaAberta(cima)
    cima.open = false
    expect(janelaDoTopo()).toBe(debaixo)
  })

  it('janela removida da página (a ficha desmontada ao salvar e fechar) não conta', () => {
    const j = janela()
    registrarJanelaAberta(j)
    j.isConnected = false
    expect(janelaDoTopo()).toBeNull()
  })

  it('abrir de novo uma janela já registrada a põe no topo', () => {
    const a = janela()
    const b = janela()
    registrarJanelaAberta(a)
    registrarJanelaAberta(b)
    registrarJanelaAberta(a)
    expect(janelaDoTopo()).toBe(a)
  })

  it('sem janela aberta, não há alvo', () => {
    expect(janelaDoTopo()).toBeNull()
  })
})
