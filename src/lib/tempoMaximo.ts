import {
  CABECALHO_TEMPO_MAXIMO,
  CODIGO_TEMPO_ESGOTADO,
  deveReler,
  ehGravacao,
  ehPedidoDeLogin,
  MENSAGEM_TEMPO_ESGOTADO,
  tempoMaximoDoPedido,
} from '@/domain/tempoMaximo'
import { descreverPedido } from './verComo'

// Tempo máximo por pedido (T-147). As regras (quanto, o que é exceção) estão em src/domain/tempoMaximo.ts.

/** Cabeçalho de exceção para um pedido que pode demorar mais: `{ headers: comTempoMaximo(120_000) }`; `0` = sem limite. */
export function comTempoMaximo(ms: number): Record<string, string> {
  return { [CABECALHO_TEMPO_MAXIMO]: String(Math.max(0, Math.floor(ms))) }
}

let ultimaReleitura: number | null = null
const ouvintes = new Set<() => void>()

/** Só para os testes: libera de novo a próxima releitura. */
export function reiniciarIntervaloDeReleitura(): void {
  ultimaReleitura = null
}

/**
 * Avisa quando uma GRAVAÇÃO de verdade estoura o tempo máximo (no máximo uma vez por minuto): ela pode ter chegado ao banco sem resposta, então quem escuta
 * (src/main.tsx) relê os dados na tela antes de a pessoa tentar de novo. Devolve a função que cancela a assinatura.
 */
export function aoEstourarGravacao(cb: () => void): () => void {
  ouvintes.add(cb)
  return () => {
    ouvintes.delete(cb)
  }
}

/** Resposta no formato de erro do banco (PostgREST) e da Edge Function `logins`, para as telas mostrarem a mensagem. */
function respostaTempoEsgotado(): Response {
  const corpo = {
    code: CODIGO_TEMPO_ESGOTADO,
    message: MENSAGEM_TEMPO_ESGOTADO,
    details: null,
    hint: null,
    erro: MENSAGEM_TEMPO_ESGOTADO,
  }
  return new Response(JSON.stringify(corpo), { status: 408, headers: { 'Content-Type': 'application/json' } })
}

/**
 * Envolve o `fetch` do cliente: pedido sem resposta no tempo máximo é cortado e vira um erro comum (408) em vez de
 * ficar pendurado. O tempo vale até a resposta começar a chegar; ler um corpo grande depois disso não é cortado.
 */
export function criarFetchComTempoMaximo(baseSupabase: string, fetchReal: typeof fetch): typeof fetch {
  return async (input, init) => {
    const cabecalhos = new Headers(init?.headers)
    const { metodo, url } = descreverPedido(input, init)
    const limite = tempoMaximoDoPedido({
      url,
      baseSupabase,
      cabecalho: cabecalhos.get(CABECALHO_TEMPO_MAXIMO),
    })
    // O cabeçalho de exceção é só nosso: não pode chegar à rede (o navegador o trataria como pedido especial).
    const temExcecao = cabecalhos.has(CABECALHO_TEMPO_MAXIMO)
    cabecalhos.delete(CABECALHO_TEMPO_MAXIMO)
    const semCabecalho = temExcecao ? { ...init, headers: cabecalhos } : init
    if (limite === null) return fetchReal(input, semCabecalho)

    const controle = new AbortController()
    const original = init?.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null)
    // O repasse fica ligado depois da resposta: cancelar durante a leitura do corpo continua valendo.
    const repassar = () => controle.abort(original?.reason)
    if (original?.aborted) repassar()
    else original?.addEventListener('abort', repassar, { once: true })

    let estourou = false
    const relogio = setTimeout(() => {
      estourou = true
      controle.abort()
    }, limite)
    try {
      return await fetchReal(input, { ...semCabecalho, signal: controle.signal })
    } catch (erro) {
      if (!estourou) throw erro
      // Login e renovação da sessão: o corte tem de parecer queda de rede, senão a sessão é apagada (ver o domínio).
      if (ehPedidoDeLogin(url, baseSupabase)) throw new TypeError('Failed to fetch')
      const agora = Date.now()
      if (deveReler({ gravacao: ehGravacao({ metodo, url, baseSupabase }), agora, ultimaReleitura })) {
        ultimaReleitura = agora
        for (const cb of ouvintes) cb()
      }
      return respostaTempoEsgotado()
    } finally {
      clearTimeout(relogio)
    }
  }
}
