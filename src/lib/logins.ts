import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ordenarEquipe } from '@/domain/equipe'
import type { PerfilLogin } from '@/domain/logins'
import { registrarErro } from './erros'
import { supabase } from './supabase'

// Tela Acessos (T-19). A lista vem de `pessoas` (RLS); criar, redefinir senha, desativar e
// reativar passam pela Edge Function `logins`, que confere no servidor se quem chama é coordenação.
// "Trocar minha senha" (T-152 C4) passa pela mesma função, que confere a senha atual no servidor.
// T-182: "Meu e-mail de recuperação" (a própria pessoa, com a senha atual) e as ações de admin (marca de admin e
// e-mail de recuperação dos outros), que a função confere no servidor (eh_admin) e o banco de novo.
// A senha vai só no corpo da chamada: não fica guardada em cache nenhum.

export interface PessoaAcesso {
  id: string
  num: string | null
  nome: string
  funcao: string | null
  perfil: PerfilLogin | null
  usuario: string | null
  tipo: 'INT' | 'EXT'
  ativo: boolean
  user_id: string | null
  login_desativado_em: string | null
  /** Última troca de senha (pela coordenação ou pela própria pessoa) e quem trocou (T-152 C2). */
  senha_redefinida_em: string | null
  senha_redefinida_por_nome: string | null
  /** Marca de admin e e-mail de recuperação da senha (T-182). */
  admin: boolean
  email_login: string | null
}

// Sob ['pessoas']: salvar na equipe também atualiza esta lista, e vice-versa.
const CHAVE_ACESSOS = ['pessoas', 'acessos'] as const

/** Equipe interna ativa, na ordem da equipe (nº e nome). */
export function useAcessos() {
  return useQuery({
    queryKey: CHAVE_ACESSOS,
    queryFn: async (): Promise<PessoaAcesso[]> => {
      // Acessos é só coordenação, que lê todas as pessoas: o nome de quem trocou a senha vem junto. A ligação da
      // tabela com ela mesma se pede pela coluna (`senha_redefinida_por(...)`): o nome da chave estrangeira como
      // dica não é aceito pela API nesse caso (PGRST200, conferido na homologação).
      const { data, error } = await supabase
        .from('pessoas')
        .select(
          'id, num, nome, funcao, perfil, usuario, tipo, ativo, user_id, login_desativado_em, senha_redefinida_em, admin, email_login, trocou:senha_redefinida_por(nome)',
        )
        .eq('tipo', 'INT')
        .eq('ativo', true)
      if (error) throw error
      // A API devolve um objeto (ou nulo); os tipos gerados podem tratá-lo como lista.
      return ordenarEquipe(
        data.map(({ trocou, ...p }) => {
          const autor = (Array.isArray(trocou) ? trocou[0] : trocou) as { nome: string } | null | undefined
          return { ...p, senha_redefinida_por_nome: autor?.nome ?? null }
        }),
      )
    },
  })
}

export type PedidoLogin =
  | { acao: 'criar'; pessoa_id: string; usuario: string; perfil: PerfilLogin; senha: string }
  | { acao: 'redefinir_senha'; pessoa_id: string; senha: string }
  | { acao: 'desativar'; pessoa_id: string }
  | { acao: 'reativar'; pessoa_id: string }
  | { acao: 'trocar_minha_senha'; senha_atual: string; senha: string }
  | { acao: 'meu_email'; senha_atual: string; email: string }
  | { acao: 'definir_admin'; pessoa_id: string; admin: boolean }
  | { acao: 'definir_email'; pessoa_id: string; email: string }

const SEM_SERVIDOR = 'Não foi possível falar com o servidor.'

/** Chama a Edge Function. Devolve null em sucesso ou a mensagem em português. */
export async function chamarLogins(pedido: PedidoLogin): Promise<string | null> {
  try {
    const { data, error } = await supabase.functions.invoke('logins', { body: pedido })
    if (!error) return (data as { ok?: boolean } | null)?.ok ? null : SEM_SERVIDOR
    const resposta = (error as { context?: unknown }).context
    if (resposta instanceof Response) {
      // Recusa da função (4xx) já tem frase própria; só defeito do servidor é registrado (T-10).
      if (resposta.status >= 500)
        registrarErro({ status: resposta.status, message: 'Função logins falhou' }, 'gravacao')
      try {
        const corpo = (await resposta.json()) as { erro?: unknown }
        if (typeof corpo.erro === 'string' && corpo.erro) return corpo.erro
      } catch {
        // resposta sem JSON: cai na mensagem genérica
      }
      return 'Não foi possível concluir. Tente de novo.'
    }
    return SEM_SERVIDOR
  } catch {
    return SEM_SERVIDOR
  }
}

/**
 * Chama a Edge Function e, em seguida, recarrega a lista. Sem useMutation de propósito: o
 * TanStack guardaria o pedido (com a senha) no cache de mutações.
 */
export function useAcaoLogin() {
  const qc = useQueryClient()
  return async (pedido: PedidoLogin): Promise<string | null> => {
    const erro = await chamarLogins(pedido)
    await qc.invalidateQueries({ queryKey: ['pessoas'] })
    return erro
  }
}
