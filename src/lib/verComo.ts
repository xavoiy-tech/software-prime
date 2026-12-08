import { CODIGO_VER_COMO, MENSAGEM_VER_COMO, pedidoPermitidoNoVerComo } from '@/domain/verComo'

// "Ver como" (T-102): estado do modo e o bloqueio de gravação no ponto único por onde passa todo pedido ao Supabase
// (o `fetch` do cliente em src/lib/supabase.ts). As regras do que passa estão em src/domain/verComo.ts.
// O estado fica só na memória desta aba: recarregar a página desliga o modo.

let ligado = false
const ouvintes = new Set<() => void>()

export function ligarVerComo(): void {
  ligado = true
}

export function desligarVerComo(): void {
  ligado = false
}

export function verComoLigado(): boolean {
  return ligado
}

/** Avisa a cada pedido bloqueado. Devolve a função que cancela a assinatura. */
export function aoBloquear(cb: () => void): () => void {
  ouvintes.add(cb)
  return () => {
    ouvintes.delete(cb)
  }
}

/** Método e endereço do pedido, venha ele como texto, URL ou Request. */
export function descreverPedido(input: RequestInfo | URL, init?: RequestInit): { metodo: string; url: string } {
  const pedido = typeof Request !== 'undefined' && input instanceof Request ? input : null
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (pedido?.url ?? String(input))
  return { metodo: init?.method ?? pedido?.method ?? 'GET', url }
}

/** Resposta no formato de erro do banco (PostgREST), para as telas mostrarem a mensagem do modo. */
function respostaBloqueada(): Response {
  const corpo = {
    code: CODIGO_VER_COMO,
    message: MENSAGEM_VER_COMO,
    details: null,
    hint: null,
    // Formato de erro da Edge Function `logins`.
    erro: MENSAGEM_VER_COMO,
  }
  return new Response(JSON.stringify(corpo), { status: 403, headers: { 'Content-Type': 'application/json' } })
}

/**
 * `fetch` do cliente Supabase. Com o modo ligado, pedido de gravação não chega à rede: volta um 403 com o código
 * `VER_COMO` e os ouvintes são avisados.
 */
export function criarFetchProtegido(
  baseSupabase: string,
  fetchReal: typeof fetch = (...a) => globalThis.fetch(...a),
): typeof fetch {
  return async (input, init) => {
    if (ligado) {
      const { metodo, url } = descreverPedido(input, init)
      if (!pedidoPermitidoNoVerComo({ metodo, url, baseSupabase })) {
        for (const cb of ouvintes) cb()
        return respostaBloqueada()
      }
    }
    return fetchReal(input, init)
  }
}
