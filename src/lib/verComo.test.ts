import { afterEach, describe, expect, it, vi } from 'vitest'
import { CODIGO_VER_COMO, MENSAGEM_VER_COMO } from '@/domain/verComo'
import {
  aoBloquear,
  criarFetchProtegido,
  descreverPedido,
  desligarVerComo,
  ligarVerComo,
  verComoLigado,
} from './verComo'

const BASE = 'https://abc.supabase.co'

function montar() {
  const real = vi.fn(async () => new Response('[]', { status: 200 }))
  const ouvinte = vi.fn()
  const cancelar = aoBloquear(ouvinte)
  return { real, ouvinte, cancelar, protegido: criarFetchProtegido(BASE, real) }
}

describe('fetch protegido do Ver como', () => {
  afterEach(() => desligarVerComo())

  it('ligado + gravação: não chama a rede, devolve 403 VER_COMO e avisa uma vez', async () => {
    const { real, ouvinte, cancelar, protegido } = montar()
    ligarVerComo()
    const r = await protegido(`${BASE}/rest/v1/clientes?id=eq.x`, { method: 'PATCH', body: '{}' })
    expect(real).not.toHaveBeenCalled()
    expect(r.status).toBe(403)
    expect(await r.json()).toMatchObject({ code: CODIGO_VER_COMO, message: MENSAGEM_VER_COMO })
    expect(ouvinte).toHaveBeenCalledTimes(1)
    cancelar()
  })

  it('ligado + Edge Function, Storage e função de gravação: nada sai', async () => {
    const { real, cancelar, protegido } = montar()
    ligarVerComo()
    await protegido(`${BASE}/functions/v1/logins`, { method: 'POST' })
    await protegido(`${BASE}/storage/v1/object/modelos/a.docx`, { method: 'POST' })
    await protegido(`${BASE}/rest/v1/rpc/iniciar_parte`, { method: 'POST' })
    expect(real).not.toHaveBeenCalled()
    cancelar()
  })

  it('ligado + leitura, função de leitura, renovação da sessão e sair: chamam a rede', async () => {
    const { real, ouvinte, cancelar, protegido } = montar()
    ligarVerComo()
    await protegido(`${BASE}/rest/v1/clientes?select=id`)
    await protegido(`${BASE}/rest/v1/rpc/fila_do_executor`, { method: 'POST' })
    await protegido(`${BASE}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' })
    await protegido(`${BASE}/auth/v1/logout`, { method: 'POST' })
    expect(real).toHaveBeenCalledTimes(4)
    expect(ouvinte).not.toHaveBeenCalled()
    cancelar()
  })

  it('desligado: gravação passa', async () => {
    const { real, ouvinte, cancelar, protegido } = montar()
    expect(verComoLigado()).toBe(false)
    await protegido(`${BASE}/rest/v1/clientes?id=eq.x`, { method: 'PATCH' })
    expect(real).toHaveBeenCalledTimes(1)
    expect(ouvinte).not.toHaveBeenCalled()
    cancelar()
  })

  it('Request como entrada também é bloqueado', async () => {
    const { real, cancelar, protegido } = montar()
    ligarVerComo()
    const r = await protegido(new Request(`${BASE}/rest/v1/clientes`, { method: 'POST', body: '{}' }))
    expect(real).not.toHaveBeenCalled()
    expect(r.status).toBe(403)
    cancelar()
  })

  it('ouvinte cancelado não é mais avisado', async () => {
    const { ouvinte, cancelar, protegido } = montar()
    cancelar()
    ligarVerComo()
    await protegido(`${BASE}/rest/v1/clientes`, { method: 'POST' })
    expect(ouvinte).not.toHaveBeenCalled()
  })
})

describe('descrição do pedido', () => {
  it('texto, URL e Request', () => {
    expect(descreverPedido(`${BASE}/x`)).toEqual({ metodo: 'GET', url: `${BASE}/x` })
    expect(descreverPedido(new URL(`${BASE}/x`), { method: 'post' })).toEqual({ metodo: 'post', url: `${BASE}/x` })
    expect(descreverPedido(new Request(`${BASE}/x`, { method: 'DELETE' }))).toEqual({
      metodo: 'DELETE',
      url: `${BASE}/x`,
    })
  })
  it('o método do init vale sobre o do Request', () => {
    expect(descreverPedido(new Request(`${BASE}/x`), { method: 'PATCH' }).metodo).toBe('PATCH')
  })
})
