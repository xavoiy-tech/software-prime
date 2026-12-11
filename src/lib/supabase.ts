import { createClient } from '@supabase/supabase-js'
import { normalizarUsuario } from '@/domain/logins'
import type { Database } from './database.types'
import { criarFetchComTempoMaximo } from './tempoMaximo'
import { criarFetchProtegido } from './verComo'

export { normalizarUsuario }

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

if (!url || !anonKey) {
  throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em .env.local')
}

export const supabase = createClient<Database>(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
  // Ponto único por onde passa todo pedido (banco, Storage, Edge Functions, login): no "Ver como" a gravação
  // não sai do navegador (T-102), e pedido sem resposta em 30 s é cortado e vira erro comum (T-147).
  global: { fetch: criarFetchComTempoMaximo(url, criarFetchProtegido(url)) },
})

const LOGIN_DOMAIN = (import.meta.env.VITE_LOGIN_DOMAIN as string | undefined) ?? 'usuarios.prime.interno'

/** Login é por "usuário"; o Supabase Auth exige e-mail, então usamos um e-mail interno sintético. */
export function usuarioParaEmail(usuario: string): string {
  return `${normalizarUsuario(usuario)}@${LOGIN_DOMAIN}`
}
