import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CODIGO_TEMPO_ESGOTADO, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { comTempoMaximo, criarFetchComTempoMaximo } from './tempoMaximo'

const BASE = 'https://abc.supabase.co'

/** `fetch` de mentira que nunca responde, mas respeita o cancelamento. */
function fetchPendurado(): typeof fetch {
  return (_input, init) =>
    new Promise((_resolve, rejeitar) => {
      init?.signal?.addEventListener('abort', () => rejeitar(new DOMException('cancelado', 'AbortError')))
    })
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('fetch com tempo máximo', () => {
  it('pedido que não responde em 30 s vira erro 408 com a mensagem do sistema', async () => {
    const f = criarFetchComTempoMaximo(BASE, fetchPendurado())
    const pedido = f(`${BASE}/rest/v1/orcamentos`, { method: 'PATCH' })
    await vi.advanceTimersByTimeAsync(30_000)
    const resposta = await pedido
    expect(resposta.status).toBe(408)
    const corpo = (await resposta.json()) as { code: string; message: string; erro: string }
    expect(corpo.code).toBe(CODIGO_TEMPO_ESGOTADO)
    expect(corpo.message).toBe(MENSAGEM_TEMPO_ESGOTADO)
    expect(corpo.erro).toBe(MENSAGEM_TEMPO_ESGOTADO)
  })

  it('resposta que chega a tempo passa intacta e o relógio é desligado', async () => {
    const real = vi.fn(async () => new Response('ok', { status: 200 }))
    const f = criarFetchComTempoMaximo(BASE, real as unknown as typeof fetch)
    const resposta = await f(`${BASE}/rest/v1/clientes`)
    expect(resposta.status).toBe(200)
    expect(await resposta.text()).toBe('ok')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('arquivo no Storage não é cortado aos 30 s', async () => {
    const f = criarFetchComTempoMaximo(BASE, fetchPendurado())
    let resolvido = false
    void f(`${BASE}/storage/v1/object/modelos/a.docx`).then(() => {
      resolvido = true
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(resolvido).toBe(false)
  })

  it('a exceção explícita (120 s) vale e o cabeçalho não vai para a rede', async () => {
    const vistos: Headers[] = []
    const real: typeof fetch = (input, init) => {
      vistos.push(new Headers(init?.headers))
      return fetchPendurado()(input, init)
    }
    const f = criarFetchComTempoMaximo(BASE, real)
    let resposta: Response | null = null
    void f(`${BASE}/rest/v1/rpc/relatorio`, { headers: { ...comTempoMaximo(120_000), apikey: 'k' } }).then((r) => {
      resposta = r
    })
    await vi.advanceTimersByTimeAsync(100_000)
    expect(resposta).toBeNull()
    await vi.advanceTimersByTimeAsync(20_000)
    expect((resposta as Response | null)?.status).toBe(408)
    expect(vistos[0]?.has('x-prime-tempo-maximo-ms')).toBe(false)
    expect(vistos[0]?.get('apikey')).toBe('k')
  })

  it('tempo 0 espera sem limite', async () => {
    const f = criarFetchComTempoMaximo(BASE, fetchPendurado())
    let resolvido = false
    void f(`${BASE}/rest/v1/clientes`, { headers: comTempoMaximo(0) }).then(() => {
      resolvido = true
    })
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(resolvido).toBe(false)
  })

  it('cancelamento de quem chamou continua valendo e não vira "tempo esgotado"', async () => {
    const f = criarFetchComTempoMaximo(BASE, fetchPendurado())
    const quem = new AbortController()
    const pedido = f(`${BASE}/rest/v1/clientes`, { signal: quem.signal })
    const falha = expect(pedido).rejects.toMatchObject({ name: 'AbortError' })
    quem.abort()
    await falha
  })

  it('erro de rede comum (sem estourar o tempo) é repassado', async () => {
    const real: typeof fetch = async () => {
      throw new TypeError('Failed to fetch')
    }
    const f = criarFetchComTempoMaximo(BASE, real)
    await expect(f(`${BASE}/rest/v1/clientes`)).rejects.toThrow('Failed to fetch')
  })
})
