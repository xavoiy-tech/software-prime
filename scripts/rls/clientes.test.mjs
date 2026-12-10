import { beforeEach, describe, expect, it, vi } from 'vitest'

const criados = []
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => criados.at(-1)),
}))

const { createClient } = await import('@supabase/supabase-js')
const { criarFabrica } = await import('./clientes.mjs')

const VALORES = {
  VITE_SUPABASE_URL: 'https://exemplo.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'chave',
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  RLS_SENHA_TESTE: 'senha-de-teste-bem-longa',
}

/** Cliente de mentira: o login responde depois de `demoraMs` com `resposta`. */
function clienteDeMentira({ demoraMs = 0, resposta }) {
  const signOut = vi.fn(async () => ({ error: null }))
  const signInWithPassword = vi.fn(() => new Promise((pronto) => setTimeout(() => pronto(resposta), demoraMs)))
  const cliente = { auth: { signInWithPassword, signOut } }
  criados.push(cliente)
  return cliente
}

const sessao = { data: { session: { access_token: 't' } }, error: null }
const espera = (ms) => new Promise((pronto) => setTimeout(pronto, ms))

describe('criarFabrica.entrar', () => {
  beforeEach(() => {
    criados.length = 0
    vi.mocked(createClient).mockClear()
  })

  it('conta o login, guarda a sessão e a encerra no fim (escopo local)', async () => {
    const cliente = clienteDeMentira({ resposta: sessao })
    const fabrica = criarFabrica(VALORES, { teto: 500 })
    const e = await fabrica.entrar('coordenacao')
    expect(e.token).toBe('t')
    expect(fabrica.contador.porOrigem()).toEqual({ inicio: 1 })
    expect(await fabrica.encerrar()).toEqual({ encerradas: 1, falhas: 0 })
    expect(cliente.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('passou do teto: devolve erro claro, e a sessão que chegar depois é encerrada (sem sobra)', async () => {
    const cliente = clienteDeMentira({ demoraMs: 40, resposta: sessao })
    const fabrica = criarFabrica(VALORES, { teto: 10 })
    const e = await fabrica.entrar('coordenacao')
    expect(e.status).toBe(0)
    expect(e.erro).toMatch(/rls\.coordenacao não respondeu/)
    expect(cliente.auth.signOut).not.toHaveBeenCalled()
    await espera(80)
    expect(cliente.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    // A sobra já foi encerrada: não há o que encerrar no fim.
    expect(await fabrica.encerrar()).toEqual({ encerradas: 0, falhas: 0 })
  })

  it('passou do teto e o login acabou recusado: nada a encerrar', async () => {
    const cliente = clienteDeMentira({ demoraMs: 40, resposta: { data: { session: null }, error: { message: 'x' } } })
    const fabrica = criarFabrica(VALORES, { teto: 10 })
    await fabrica.entrar('comercial')
    await espera(80)
    expect(cliente.auth.signOut).not.toHaveBeenCalled()
  })

  it('senha recusada: devolve o erro e o status, sem sessão para encerrar', async () => {
    clienteDeMentira({ resposta: { data: { session: null }, error: { message: 'Invalid', status: 400 } } })
    const fabrica = criarFabrica(VALORES, { teto: 500 })
    expect(await fabrica.entrar('financeiro')).toEqual({ erro: 'Invalid', status: 400 })
    expect(await fabrica.encerrar()).toEqual({ encerradas: 0, falhas: 0 })
  })
})
