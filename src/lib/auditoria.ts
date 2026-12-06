import { useQuery } from '@tanstack/react-query'
import type { RegistroAuditoria } from '@/domain/auditoria'
import { supabase } from './supabase'

// Leitura do histórico de alterações (T-15). Quem não é coordenação recebe lista vazia (RLS):
// a tela mostra o bloco "Histórico de alterações" só para a coordenação.

const LIMITE = 200

type Objeto = Record<string, unknown>

function comoObjeto(valor: unknown): Objeto | null {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : null
}

/** Últimas alterações de um registro (mais recentes primeiro), com o nome de quem alterou. */
export function useHistoricoAlteracoes(tabela: string, registroId: string | undefined) {
  return useQuery({
    queryKey: ['auditoria', tabela, registroId],
    enabled: registroId !== undefined,
    queryFn: async (): Promise<RegistroAuditoria[]> => {
      const { data, error } = await supabase
        .from('auditoria')
        .select('id, acao, campos_alterados, antes, depois, em, papel, contexto, por:pessoas(nome)')
        .eq('tabela', tabela)
        .eq('registro_id', registroId ?? '')
        .order('id', { ascending: false })
        .limit(LIMITE)
      if (error) throw error
      return data.map((a) => ({
        id: a.id,
        acao: a.acao,
        camposAlterados: a.campos_alterados,
        antes: comoObjeto(a.antes),
        depois: comoObjeto(a.depois),
        em: a.em,
        papel: a.papel,
        contexto: a.contexto,
        porNome: a.por?.nome ?? null,
      }))
    },
  })
}
