import { describe, expect, it } from 'vitest'
import { classificarErro, esperarVez, identificarExecucao } from './fila-logica.mjs'

/** Relógio de mentira: `dormir` só avança o relógio. */
function relogio() {
  let t = 0
  return {
    agora: () => t,
    dormir: async (ms) => {
      t += ms
    },
  }
}

describe('identificarExecucao', () => {
  it('junta execução, tentativa e job', () => {
    expect(identificarExecucao({ GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '2', FILA_JOB: 'e2e' })).toBe('123-2-e2e')
  })
  it('recusa fora do GitHub ou com job estranho', () => {
    expect(() => identificarExecucao({})).toThrow(/GitHub Actions/)
    expect(() => identificarExecucao({ GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1', FILA_JOB: 'a b' })).toThrow()
  })
})

describe('esperarVez', () => {
  it('devolve na hora quando já é a vez', async () => {
    const r = relogio()
    const out = await esperarVez({ pedirVez: async () => ({ frente: 0 }), ...r, aviso: () => {} })
    expect(out.esperouMs).toBe(0)
  })

  it('espera a fila andar e avisa quantos estão na frente', async () => {
    const r = relogio()
    const frentes = [2, 2, 1, 0]
    const avisos = []
    const out = await esperarVez({
      pedirVez: async () => ({ frente: frentes.shift() }),
      ...r,
      aviso: (t) => avisos.push(t),
      intervaloMs: 20_000,
    })
    expect(out.esperouMs).toBe(60_000)
    expect(avisos[0]).toMatch(/2 na frente/)
    expect(avisos.some((t) => /1 na frente/.test(t))).toBe(true)
  })

  it('erro de rede é tentado de novo; passa se voltar', async () => {
    const r = relogio()
    const respostas = [{ erro: 'rede' }, { erro: 'rede' }, { frente: 0 }]
    const out = await esperarVez({ pedirVez: async () => respostas.shift(), ...r, aviso: () => {} })
    expect(out.esperouMs).toBe(40_000)
  })

  it('falhas seguidas demais param com erro', async () => {
    const r = relogio()
    await expect(
      esperarVez({ pedirVez: async () => ({ erro: 'rede' }), ...r, aviso: () => {}, falhasMax: 3 }),
    ).rejects.toThrow(/3 vezes seguidas/)
  })

  it('uma falha no meio zera a contagem de falhas seguidas', async () => {
    const r = relogio()
    const respostas = [{ erro: 'x' }, { erro: 'x' }, { frente: 1 }, { erro: 'x' }, { erro: 'x' }, { frente: 0 }]
    const out = await esperarVez({ pedirVez: async () => respostas.shift(), ...r, aviso: () => {}, falhasMax: 3 })
    expect(out.esperouMs).toBe(100_000)
  })

  it('erro fatal para na hora', async () => {
    const r = relogio()
    await expect(
      esperarVez({ pedirVez: async () => ({ erro: 'sem permissão', fatal: true }), ...r, aviso: () => {} }),
    ).rejects.toThrow('sem permissão')
    expect(r.agora()).toBe(0)
  })

  it('passou do limite de espera: erro (a vaga é liberada pelo passo "sair")', async () => {
    const r = relogio()
    await expect(
      esperarVez({
        pedirVez: async () => ({ frente: 3 }),
        ...r,
        aviso: () => {},
        limiteMs: 5 * 60_000,
      }),
    ).rejects.toThrow(/Esperou 5 minutos/)
  })
})

describe('classificarErro', () => {
  it('permissão, função inexistente e recusa são fatais; o resto tenta de novo', () => {
    expect(classificarErro({ code: '42501' }).fatal).toBe(true)
    expect(classificarErro({ code: 'PGRST202' }).erro).toMatch(/aplique a migração/)
    expect(classificarErro({ code: 'P0001', message: 'x' }).fatal).toBe(true)
    expect(classificarErro({ message: 'fetch failed' }).fatal).toBe(false)
  })
})
