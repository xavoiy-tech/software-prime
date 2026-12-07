import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acompanharCadastro, PAUSAS } from './cadastro'

type Resposta = { data: string | null; error: unknown }
const achou: Resposta = { data: 'Ana', error: null }
const semAcesso: Resposta = { data: null, error: null }
const semRede: Resposta = { data: null, error: new Error('sem rede') }

/** Quando as respostas acabam, as leituras seguintes falham. */
function montar(respostas: Array<Resposta | 'quebrou'>, jaLido = false) {
  const ler = vi.fn(() => {
    const r = respostas.shift() ?? semRede
    return r === 'quebrou' ? Promise.reject(new Error('quebrou')) : Promise.resolve(r)
  })
  const aoLer = vi.fn()
  const aoFalhar = vi.fn()
  return { ler, aoLer, aoFalhar, ...acompanharCadastro<string>({ ler, jaLido, aoLer, aoFalhar }) }
}

const passar = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('leitura do cadastro', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('entrega a pessoa lida e não tenta de novo', async () => {
    const c = montar([achou])
    c.reler()
    await passar(120_000)
    expect(c.aoLer).toHaveBeenCalledWith('Ana')
    expect(c.aoFalhar).not.toHaveBeenCalled()
    expect(c.ler).toHaveBeenCalledTimes(1)
  })

  it('resposta do banco sem pessoa é acesso inativo, não falha', async () => {
    const c = montar([semAcesso])
    c.reler()
    await passar(120_000)
    expect(c.aoLer).toHaveBeenCalledWith(null)
    expect(c.aoFalhar).not.toHaveBeenCalled()
  })

  it.each([
    ['erro devolvido', semRede],
    ['leitura que quebra', 'quebrou' as const],
  ])('primeira leitura com %s: avisa a falha e tenta de novo sozinha', async (_nome, resposta) => {
    const c = montar([resposta, achou])
    c.reler()
    await passar(0)
    expect(c.aoFalhar).toHaveBeenCalledTimes(1)
    expect(c.aoLer).not.toHaveBeenCalled()
    await passar(120_000)
    expect(c.aoLer).toHaveBeenCalledWith('Ana')
    expect(c.ler).toHaveBeenCalledTimes(2)
  })

  it('espaça as tentativas e repete a última pausa', async () => {
    const c = montar([])
    c.reler()
    await passar(0)
    let chamadas = 1
    for (const pausa of [...PAUSAS, ...PAUSAS.slice(-1)]) {
      await passar(pausa - 1)
      expect(c.ler).toHaveBeenCalledTimes(chamadas)
      await passar(1)
      chamadas += 1
      expect(c.ler).toHaveBeenCalledTimes(chamadas)
    }
    c.parar()
  })

  it('pedir para tentar de novo não deixa duas tentativas automáticas correndo', async () => {
    const c = montar([])
    c.reler()
    await passar(0)
    c.reler()
    await passar(0)
    await passar(6_000)
    expect(c.ler).toHaveBeenCalledTimes(3)
    c.parar()
  })

  it('releitura que falha depois de lido é ignorada', async () => {
    const c = montar([achou, semRede])
    c.reler()
    await passar(0)
    c.reler()
    await passar(120_000)
    expect(c.aoFalhar).not.toHaveBeenCalled()
    expect(c.ler).toHaveBeenCalledTimes(2)
  })

  it('já lido antes (sessão renovada): falha é ignorada e perda de acesso vale', async () => {
    const c = montar([semRede, semAcesso], true)
    c.reler()
    await passar(120_000)
    expect(c.aoFalhar).not.toHaveBeenCalled()
    c.reler()
    await passar(0)
    expect(c.aoLer).toHaveBeenCalledWith(null)
  })

  it('depois de parar (saiu do sistema) a resposta atrasada não é entregue', async () => {
    const c = montar([achou])
    c.reler()
    c.parar()
    await passar(120_000)
    expect(c.aoLer).not.toHaveBeenCalled()
  })

  it('depois de parar não há nova tentativa', async () => {
    const c = montar([semRede])
    c.reler()
    await passar(0)
    c.parar()
    await passar(120_000)
    expect(c.ler).toHaveBeenCalledTimes(1)
  })
})
