import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { mensagemDeErroDoLogin } from '@/domain/tempoMaximo'
import { podeUsarVerComo } from '@/domain/verComo'
import { acompanharCadastro, type Cadastro } from './cadastro'
import { supabase, usuarioParaEmail } from './supabase'
import { desligarVerComo, ligarVerComo } from './verComo'

export type Perfil = 'coordenacao' | 'comercial' | 'financeiro' | 'executor'

export interface PessoaLogada {
  id: string
  nome: string
  perfil: Perfil
  /**
   * Marca de admin e e-mail de recuperação da senha (T-182), lidos da própria linha. Só conveniência da tela: quem
   * garante é o servidor. Ausentes na pessoa vista pelo "Ver como".
   */
  admin?: boolean
  email_login?: string | null
}

interface AuthState {
  carregando: boolean
  session: Session | null
  /**
   * Pessoa EFETIVA da interface: a vista no "Ver como" (T-102), se houver; senão, quem está logado. Menu, telas,
   * sino e "Meus serviços" usam esta. As permissões continuam sendo as do login (RLS).
   */
  pessoa: PessoaLogada | null
  /** Quem está logado de verdade (o perfil real decide quem pode usar o "Ver como"). */
  eu: PessoaLogada | null
  /** Pessoa vista no "Ver como"; null fora do modo. */
  verComo: PessoaLogada | null
  /** Liga o modo vendo como `p` (só para a coordenação real; para os demais não faz nada). */
  entrarVerComo: (p: PessoaLogada) => void
  sairVerComo: () => void
  /** Situação da leitura do cadastro; só com `lido` e sem `pessoa` o acesso está inativo. */
  cadastro: Cadastro<PessoaLogada>['estado']
  tentarDeNovo: () => void
  /** Relê o próprio cadastro sem tirar a tela (ex.: depois de mudar o próprio e-mail de recuperação). */
  relerCadastro: () => void
  entrar: (usuario: string, senha: string) => Promise<string | null>
  sair: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  // Guarda de quem é o cadastro: o de um login nunca vale para outro, nem no instante da troca.
  const [leitura, setLeitura] = useState<{ userId: string; cadastro: Cadastro<PessoaLogada> } | null>(null)
  const queryClient = useQueryClient()
  /** Login cuja pessoa já foi lida: para ele, falha de releitura não derruba a tela. */
  const loginLido = useRef<string | null>(null)
  const releitura = useRef<() => void>(() => {})
  const [verComo, setVerComo] = useState<{ userId: string; pessoa: PessoaLogada } | null>(null)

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
      setLeitura(null)
      loginLido.current = null
      // Ao sair (ou a sessão expirar) nada do que a pessoa viu fica na memória para o próximo login.
      queryClient.clear()
      return
    }
    const userId = session.user.id
    // Erro de rede não derruba a tela, nem quando a volta à janela renova a sessão (T-130);
    // só a resposta do banco conta.
    const acompanhamento = acompanharCadastro<PessoaLogada>({
      ler: () =>
        supabase
          .from('pessoas')
          .select('id, nome, perfil, admin, email_login')
          .eq('user_id', userId)
          .maybeSingle()
          .then(({ data, error }) => ({ data: data as PessoaLogada | null, error })),
      jaLido: loginLido.current === userId,
      aoLer: (nova) => {
        loginLido.current = userId
        // Mesmo conteúdo: mantém o objeto, para não redesenhar o sistema a cada volta à janela.
        setLeitura((atual) => {
          const antes = atual?.userId === userId && atual.cadastro.estado === 'lido' ? atual.cadastro.pessoa : null
          const igual =
            antes &&
            nova &&
            antes.id === nova.id &&
            antes.nome === nova.nome &&
            antes.perfil === nova.perfil &&
            antes.admin === nova.admin &&
            antes.email_login === nova.email_login
          return igual ? atual : { userId, cadastro: { estado: 'lido', pessoa: nova } }
        })
      },
      aoFalhar: () => setLeitura({ userId, cadastro: { estado: 'falhou' } }),
    })
    releitura.current = acompanhamento.reler
    acompanhamento.reler()
    // Acesso desativado (ou perfil retirado) com a janela aberta: ao voltar à janela, a RLS já não
    // devolve a pessoa e aparece "Seu acesso não está ativo" (T-19).
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') acompanhamento.reler()
    }
    window.addEventListener('focus', aoVoltar)
    document.addEventListener('visibilitychange', aoVoltar)
    return () => {
      acompanhamento.parar()
      window.removeEventListener('focus', aoVoltar)
      document.removeEventListener('visibilitychange', aoVoltar)
    }
  }, [session, queryClient])

  // Antes da primeira resposta (inclusive no instante entre entrar e começar a ler) é carregamento.
  const atual: Cadastro<PessoaLogada> =
    session && leitura?.userId === session.user.id ? leitura.cadastro : { estado: 'carregando' }
  const eu = atual.estado === 'lido' ? atual.pessoa : null

  // "Ver como" (T-102): só vale para o mesmo login e enquanto ele for coordenação. Trocar de login, sair, perder o
  // cadastro ou o perfil de coordenação desfaz o modo na hora; recarregar a página também (fica só na memória).
  const verComoValido =
    verComo && session && verComo.userId === session.user.id && podeUsarVerComo(eu?.perfil) ? verComo.pessoa : null
  const pessoa = verComoValido ?? eu

  // O bloqueio de gravação acompanha o modo. Ao entrar ele é ligado antes de mudar a tela (em `entrarVerComo`);
  // ao sair, só é desligado depois que a tela já voltou ao normal.
  // Modo que deixou de valer é descartado de vez: não volta se o cadastro for relido depois.
  useEffect(() => {
    if (verComoValido) {
      ligarVerComo()
      return
    }
    desligarVerComo()
    setVerComo(null)
  }, [verComoValido])

  function entrarVerComo(p: PessoaLogada) {
    if (!session || !podeUsarVerComo(eu?.perfil)) return
    ligarVerComo()
    setVerComo({ userId: session.user.id, pessoa: p })
  }

  function sairVerComo() {
    setVerComo(null)
  }

  function tentarDeNovo() {
    if (!session) return
    setLeitura({ userId: session.user.id, cadastro: { estado: 'carregando' } })
    releitura.current()
  }

  function relerCadastro() {
    if (session) releitura.current()
  }

  async function entrar(usuario: string, senha: string): Promise<string | null> {
    const { error } = await supabase.auth.signInWithPassword({
      email: usuarioParaEmail(usuario),
      password: senha,
    })
    return error ? mensagemDeErroDoLogin(error) : null
  }

  async function sair() {
    setVerComo(null)
    await supabase.auth.signOut()
  }

  const valor = {
    carregando,
    session,
    pessoa,
    eu,
    verComo: verComoValido,
    entrarVerComo,
    sairVerComo,
    cadastro: atual.estado,
    tentarDeNovo,
    relerCadastro,
    entrar,
    sair,
  }
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>')
  return ctx
}
