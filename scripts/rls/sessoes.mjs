// Sessões de login dos testes (T-144): quantos logins cada execução faz, teto de espera e encerramento no fim.
// Os testes rodam só no banco descartável do CI (T-187); a trava fica em quem abre as conexões.
// Funções puras ou com tudo injetado, para testar sem rede. Nunca imprime senha nem token.

import { appendFileSync } from 'node:fs'

/** Quanto esperar um login responder. Passou disso, o teste falha na hora com mensagem clara (o banco está lento). */
export const TETO_LOGIN_MS = 30_000

/** Sessão que vence em menos que isto é trocada por um login novo, antes de o navegador tentar renová-la sozinho. */
export const MARGEM_RENOVACAO_S = 300

export const mensagemDoTeto = (quem, ms = TETO_LOGIN_MS) =>
  `O login de ${quem} não respondeu em ${Math.round(ms / 1000)} s: o banco de teste está lento. Rode o CI de novo.`

/** Espera a promessa, mas no máximo `ms`. Estourou: rejeita com `mensagem` (o login que ficou para trás é ignorado). */
export function comTeto(promessa, ms, mensagem) {
  let relogio
  const limite = new Promise((_, rejeitar) => {
    relogio = setTimeout(() => rejeitar(new Error(mensagem)), ms)
  })
  return Promise.race([promessa, limite]).finally(() => clearTimeout(relogio))
}

/** Contador de logins por origem ("inicio", "renovacao", "tela"...). */
export function criarContadorLogins() {
  const porOrigem = {}
  return {
    registrar(origem) {
      porOrigem[origem] = (porOrigem[origem] ?? 0) + 1
    },
    total: () => Object.values(porOrigem).reduce((soma, n) => soma + n, 0),
    porOrigem: () => ({ ...porOrigem }),
  }
}

/** Uma linha curta para o fim da execução: quantos logins foram feitos e quantas sessões foram encerradas. */
export function resumoDeLogins({ porOrigem, encerradas, falhasAoEncerrar = 0 }) {
  const total = Object.values(porOrigem).reduce((soma, n) => soma + n, 0)
  const partes = Object.entries(porOrigem)
    .filter(([, n]) => n > 0)
    .map(([origem, n]) => `${origem} ${n}`)
  const detalhe = partes.length ? ` (${partes.join(', ')})` : ''
  const fim = falhasAoEncerrar
    ? `sessões encerradas no fim: ${encerradas}; ${falhasAoEncerrar} não foi(ram) encerrada(s)`
    : `sessões encerradas no fim: ${encerradas}`
  return `logins desta execução: ${total}${detalhe}; ${fim}.`
}

/** Mostra o resumo e, no GitHub Actions, também no resumo do job. */
export function publicarResumo(texto, { env = process.env, anexar = appendFileSync, escrever = console.log } = {}) {
  escrever(texto)
  if (env.GITHUB_STEP_SUMMARY) {
    try {
      anexar(env.GITHUB_STEP_SUMMARY, `${texto}\n`)
    } catch {
      // o resumo é só informação: não derruba o teste
    }
  }
}

/** Nome da chave onde o supabase-js guarda a sessão no navegador (`sb-<projeto>-auth-token`). */
export function chaveDeArmazenamento(urlSupabase) {
  return `sb-${new URL(urlSupabase).hostname.split('.')[0]}-auth-token`
}

/** A sessão já venceu ou vence em breve? `expires_at` é em segundos. */
export function precisaRenovar(sessao, agoraMs = Date.now(), margemS = MARGEM_RENOVACAO_S) {
  const vence = Number(sessao?.expires_at)
  if (!Number.isFinite(vence)) return true
  return vence - agoraMs / 1000 < margemS
}

/** O login não chegou a ser respondido (tempo esgotado, sem rede) ou o servidor deu erro 5xx: vale tentar de novo. */
export const falhaPassageira = (e) => e?.status === undefined || e.status === 0 || e.status >= 500

/** Uma segunda tentativa (e só uma) quando a falha é passageira; senha recusada (4xx) nunca repete. */
export async function tentarEntrar(entrar, tentativas = 2) {
  let e = await entrar()
  for (let i = 1; i < tentativas && e.erro && falhaPassageira(e); i++) e = await entrar()
  return e
}

/**
 * Encerra SÓ esta sessão no servidor (escopo local): as de outras execuções continuam valendo.
 * 204 ou "já não existia" (403/404) contam como encerrada. 401 não: é token vencido, e a sessão pode seguir aberta
 * no servidor (execução com mais de 1 h). Nunca lança.
 */
export async function encerrarSessao({ url, chave, token, buscar = fetch, teto = TETO_LOGIN_MS }) {
  try {
    const r = await buscar(`${url}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey: chave, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(teto),
    })
    return r.ok || [403, 404].includes(r.status)
  } catch {
    return false
  }
}
