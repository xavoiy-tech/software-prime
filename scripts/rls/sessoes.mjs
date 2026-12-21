// Sessões de login dos testes (T-144): quantos logins cada execução faz, teto de espera, encerramento no fim e a
// limpeza das sessões antigas. Só a homologação: o ambiente passa por `conferirAmbiente` antes de qualquer conexão.
// Funções puras ou com tudo injetado, para testar sem rede. Nunca imprime senha nem token.

import { appendFileSync } from 'node:fs'
import { conferirAmbiente } from './ambiente.mjs'
import { COM_LOGIN, usuarioDe } from './perfis.mjs'

/** Quanto esperar um login responder. Passou disso, o teste falha na hora com mensagem clara (a homologação está lenta). */
export const TETO_LOGIN_MS = 30_000

/** Sessão que vence em menos que isto é trocada por um login novo, antes de o navegador tentar renová-la sozinho. */
export const MARGEM_RENOVACAO_S = 300

export const mensagemDoTeto = (quem, ms = TETO_LOGIN_MS) =>
  `O login de ${quem} não respondeu em ${Math.round(ms / 1000)} s: a homologação está lenta. Espere ela se recuperar antes de repetir o teste.`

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

/**
 * Limpeza única das sessões antigas dos logins rls.* (a homologação chegou a ~3.860 sessões para 9 usuários).
 * Entra uma vez com cada login e faz o "sair de todos os aparelhos", que apaga todas as sessões dele (as antigas e
 * a recém-aberta). Repetível: sem sessão antiga, só abre e fecha uma. Rode sozinha: derruba a sessão de quem estiver
 * testando com esses logins naquele momento.
 *
 * @param {{ env: Record<string, string|undefined>, criarFabrica: Function, perfis?: string[] }} p
 * @returns {Promise<{ ok: boolean, linhas: string[] }>} `linhas` é o relato (sem dado sensível)
 */
export async function limparSessoesDeTeste({ env, criarFabrica, perfis = COM_LOGIN }) {
  // 1. Produção nunca, antes de qualquer conexão.
  const ambiente = conferirAmbiente(env, { destino: 'homologacao' })
  if (!ambiente.ok) return { ok: false, linhas: [ambiente.motivo] }

  const fabrica = criarFabrica(ambiente.valores)
  const linhas = []
  let ok = true
  // 2. Um login por vez (a homologação pode estar lenta): entra, sai de todos os aparelhos.
  for (const perfil of perfis) {
    const e = await fabrica.entrar(perfil, 'limpeza')
    if (e.erro) {
      ok = false
      linhas.push(`${usuarioDe(perfil)}: não entrou (${e.erro})`)
      continue
    }
    const { error } = await e.cliente.auth.signOut({ scope: 'global' })
    if (error) {
      ok = false
      linhas.push(`${usuarioDe(perfil)}: entrou, mas não consegui encerrar as sessões (${error.message})`)
    } else {
      linhas.push(`${usuarioDe(perfil)}: todas as sessões encerradas`)
    }
  }
  return { ok, linhas }
}
