import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { supabase, usuarioParaEmail } from './supabase'

export type Perfil = 'coordenacao' | 'comercial' | 'financeiro' | 'executor'

export interface PessoaLogada {
  id: string
  nome: string
  perfil: Perfil
}

interface AuthState {
  carregando: boolean
  session: Session | null
  pessoa: PessoaLogada | null
  entrar: (usuario: string, senha: string) => Promise<string | null>
  sair: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [pessoa, setPessoa] = useState<PessoaLogada | null>(null)
  const queryClient = useQueryClient()

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_evento, nova) => setSession(nova))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) {
      setPessoa(null)
      // Ao sair (ou a sessão expirar) nada do que a pessoa viu fica na memória para o próximo login.
      queryClient.clear()
      return
    }
    supabase
      .from('pessoas')
      .select('id, nome, perfil')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data }) => setPessoa((data as PessoaLogada | null) ?? null))
  }, [session, queryClient])

  async function entrar(usuario: string, senha: string): Promise<string | null> {
    const { error } = await supabase.auth.signInWithPassword({
      email: usuarioParaEmail(usuario),
      password: senha,
    })
    return error ? 'Usuário ou senha incorretos.' : null
  }

  async function sair() {
    await supabase.auth.signOut()
  }

  return <AuthContext.Provider value={{ carregando, session, pessoa, entrar, sair }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>')
  return ctx
}
