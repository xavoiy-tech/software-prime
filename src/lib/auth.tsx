import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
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
  /** Login cuja pessoa já foi lida: para ele, falha de releitura não derruba a tela. */
  const loginLido = useRef<string | null>(null)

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
      loginLido.current = null
      // Ao sair (ou a sessão expirar) nada do que a pessoa viu fica na memória para o próximo login.
      queryClient.clear()
      return
    }
    const ler = () =>
      supabase
        .from('pessoas')
        .select('id, nome, perfil')
        .eq('user_id', session.user.id)
        .maybeSingle()
        .then(({ data, error }) => {
          // Erro de rede não derruba a tela, nem quando a volta à janela renova a sessão (T-130);
          // só a resposta do banco conta.
          if (error && loginLido.current === session.user.id) return
          if (!error) loginLido.current = session.user.id
          const nova = (data as PessoaLogada | null) ?? null
          // Mesmo conteúdo: mantém o objeto, para não redesenhar o sistema a cada volta à janela.
          setPessoa((atual) =>
            atual && nova && atual.id === nova.id && atual.nome === nova.nome && atual.perfil === nova.perfil
              ? atual
              : nova,
          )
        })
    ler()
    // Acesso desativado (ou perfil retirado) com a janela aberta: ao voltar à janela, a RLS já não
    // devolve a pessoa e aparece "Seu acesso não está ativo" (T-19).
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') ler()
    }
    window.addEventListener('focus', aoVoltar)
    document.addEventListener('visibilitychange', aoVoltar)
    return () => {
      window.removeEventListener('focus', aoVoltar)
      document.removeEventListener('visibilitychange', aoVoltar)
    }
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
