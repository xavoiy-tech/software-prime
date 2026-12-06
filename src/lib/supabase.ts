import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

if (!url || !anonKey) {
  throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY em .env.local')
}

export const supabase = createClient<Database>(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
})

const LOGIN_DOMAIN = (import.meta.env.VITE_LOGIN_DOMAIN as string | undefined) ?? 'usuarios.prime.interno'

/** Login é por "usuário"; o Supabase Auth exige e-mail, então usamos um e-mail interno sintético. */
export function usuarioParaEmail(usuario: string): string {
  return `${normalizarUsuario(usuario)}@${LOGIN_DOMAIN}`
}

export function normalizarUsuario(usuario: string): string {
  return usuario.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}
