// Clientes do teste de permissões (T-04): exatamente o que o app faz (chave pública + login e senha).
// Nunca a chave de serviço (AGENTS.md regra 5).
// T-144: cada login é contado, tem teto de espera e as sessões abertas são encerradas no fim da execução.

import { createClient } from '@supabase/supabase-js'
import { emailDe, usuarioDe } from './perfis.mjs'
import { comTeto, criarContadorLogins, mensagemDoTeto, TETO_LOGIN_MS } from './sessoes.mjs'

const SEM_SESSAO = { auth: { persistSession: false, autoRefreshToken: false } }

export function criarFabrica(valores, { teto = TETO_LOGIN_MS } = {}) {
  const url = valores.VITE_SUPABASE_URL
  const chave = valores.VITE_SUPABASE_ANON_KEY
  const dominio = valores.VITE_LOGIN_DOMAIN
  const contador = criarContadorLogins()
  /** Clientes que esta fábrica deixou com sessão aberta no servidor. */
  const abertos = []
  return {
    url,
    chave,
    contador,
    /** Visitante: só a chave pública, sem entrar. */
    anonimo: () => createClient(url, chave, SEM_SESSAO),
    /**
     * Entra como o login de teste do perfil. Devolve { cliente, token } ou { erro } (texto sem a senha).
     * `origem` só serve para a contagem do resumo ("inicio", "renovacao"...). Espera no máximo `teto`.
     */
    async entrar(perfil, origem = 'inicio') {
      const cliente = createClient(url, chave, SEM_SESSAO)
      contador.registrar(origem)
      let resposta
      const tentativa = cliente.auth.signInWithPassword({
        email: emailDe(perfil, dominio),
        password: valores.RLS_SENHA_TESTE,
      })
      try {
        resposta = await comTeto(tentativa, teto, mensagemDoTeto(usuarioDe(perfil), teto))
      } catch (e) {
        // Passou do teto, mas o servidor ainda pode responder: se vier uma sessão, ela é encerrada na hora (sem sobra).
        tentativa
          .then(({ data }) => (data?.session ? cliente.auth.signOut({ scope: 'local' }) : null))
          .catch(() => null)
        return { erro: e instanceof Error ? e.message : 'falha de rede', status: 0 }
      }
      const { data, error } = resposta
      if (error) return { erro: error.message, status: error.status }
      abertos.push(cliente)
      return { cliente, token: data.session.access_token }
    },
    /** Fim da execução: encerra só as sessões abertas por esta fábrica (escopo local), uma de cada vez. */
    async encerrar() {
      let encerradas = 0
      let falhas = 0
      for (const cliente of abertos.splice(0)) {
        try {
          const { error } = await comTeto(cliente.auth.signOut({ scope: 'local' }), teto, 'sem resposta')
          if (error) falhas++
          else encerradas++
        } catch {
          falhas++
        }
      }
      return { encerradas, falhas }
    },
  }
}
