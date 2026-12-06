// Clientes do teste de permissões (T-04): exatamente o que o app faz (chave pública + login e senha).
// Nunca a chave de serviço (AGENTS.md regra 5).

import { createClient } from '@supabase/supabase-js'
import { emailDe } from './perfis.mjs'

const SEM_SESSAO = { auth: { persistSession: false, autoRefreshToken: false } }

export function criarFabrica(valores) {
  const url = valores.VITE_SUPABASE_URL
  const chave = valores.VITE_SUPABASE_ANON_KEY
  const dominio = valores.VITE_LOGIN_DOMAIN
  return {
    url,
    chave,
    /** Visitante: só a chave pública, sem entrar. */
    anonimo: () => createClient(url, chave, SEM_SESSAO),
    /** Entra como o login de teste do perfil. Devolve { cliente, token } ou { erro } (texto sem a senha). */
    async entrar(perfil) {
      const cliente = createClient(url, chave, SEM_SESSAO)
      const { data, error } = await cliente.auth.signInWithPassword({
        email: emailDe(perfil, dominio),
        password: valores.RLS_SENHA_TESTE,
      })
      if (error) return { erro: error.message, status: error.status }
      return { cliente, token: data.session.access_token }
    },
  }
}
