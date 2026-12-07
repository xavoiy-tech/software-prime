import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { type AvisoLista, LIMITE_AVISOS, marcarComoLidos } from '@/domain/avisos'
import type { Json } from './database.types'
import { supabase } from './supabase'

// Avisos da pessoa logada (T-62). A lista vem só de `meus_avisos` (nunca da tabela: o valor do aviso
// "aprovado" é anulado ali para quem tem perfil de executor). O contador do sino é um `count` direto na
// tabela, que a RLS já limita aos avisos da própria pessoa e que não expõe valor (docs/14 §7).

const CHAVE_LISTA = ['avisos', 'lista'] as const
const CHAVE_CONTADOR = ['avisos', 'contador'] as const

function comoObjeto(v: Json): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** Os avisos mais recentes (até 80), do mais novo para o mais antigo. */
export function useAvisos(ativo: boolean) {
  return useQuery({
    queryKey: CHAVE_LISTA,
    enabled: ativo,
    queryFn: async (): Promise<AvisoLista[]> => {
      const { data, error } = await supabase.rpc('meus_avisos', { p_limite: LIMITE_AVISOS })
      if (error) throw error
      return data.map((a) => ({
        id: a.id,
        tipo: a.tipo,
        texto: a.texto,
        dados: comoObjeto(a.dados),
        valor: a.valor,
        moeda: a.moeda,
        criadoEm: a.criado_em,
        lidoEm: a.lido_em,
        jobNumero: a.job_numero,
        clienteNome: a.cliente_nome,
        etapaCod: a.etapa_cod,
        criadoPorNome: a.criado_por_nome,
      }))
    },
  })
}

/** Quantos avisos a pessoa ainda não leu (o número do sino). */
export function useContadorAvisos() {
  return useQuery({
    queryKey: CHAVE_CONTADOR,
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from('avisos')
        .select('id', { count: 'exact', head: true })
        .is('lido_em', null)
      if (error) throw error
      return count ?? 0
    },
  })
}

/**
 * Mantém sino e lista em dia: escuta os avisos novos em tempo real (só chegam os da própria pessoa; o filtro
 * só economiza tráfego) e refaz a leitura ao reconectar e ao voltar para a aba, para não perder o que chegou
 * enquanto estava desconectada.
 */
export function useAvisosEmTempoReal(pessoaId: string | undefined) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!pessoaId) return
    const atualizar = () => {
      void queryClient.invalidateQueries({ queryKey: ['avisos'] })
    }
    const canal = supabase
      .channel(`avisos-${pessoaId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'avisos', filter: `pessoa_id=eq.${pessoaId}` },
        atualizar,
      )
      .subscribe((estado) => {
        if (estado === 'SUBSCRIBED') atualizar()
      })
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') atualizar()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    window.addEventListener('online', atualizar)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.removeEventListener('online', atualizar)
      void supabase.removeChannel(canal)
    }
  }, [pessoaId, queryClient])
}

/** Marca como lidos os ids dados (ou todos, sem ids). A lista e o sino mudam na hora. */
export function useMarcarLidos() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (ids?: string[]) => {
      const { error } = await supabase.rpc('marcar_avisos_lidos', ids ? { p_ids: ids } : {})
      if (error) throw error
    },
    onSuccess: (_r, ids) => {
      queryClient.setQueryData<AvisoLista[]>(CHAVE_LISTA, (atual) =>
        atual ? marcarComoLidos(atual, new Date().toISOString(), ids) : atual,
      )
      void queryClient.invalidateQueries({ queryKey: CHAVE_CONTADOR })
    },
  })
}
