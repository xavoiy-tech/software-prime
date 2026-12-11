import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type {
  ArgumentosDeConcluir,
  ArgumentosDeDevolver,
  ArgumentosDeIniciar,
  ArgumentosDeRetomar,
} from '@/domain/job/meusServicos'
import type { RespostaHistorico, RespostaMinhasTarefas } from '@/domain/job/minhasTarefas'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// "Meus serviços" (T-79) e o trabalho de uma pessoa visto pela coordenação (T-82): só chama o banco
// (`fila_do_executor`, `historico_do_executor`, `iniciar_parte`, `retomar_parte`, `concluir_parte`, `devolver_para_edt`, T-78 e T-81). Quem pode cada coisa
// é o banco que decide; nenhuma regra aqui.

const CHAVE = 'meus-servicos'
const RELEITURA_MS = 60_000

export function useMinhasTarefas(pessoaId: string) {
  return useQuery({
    queryKey: [CHAVE, 'fila', pessoaId],
    refetchInterval: RELEITURA_MS,
    queryFn: async (): Promise<RespostaMinhasTarefas> => {
      const { data, error } = await supabase.rpc('fila_do_executor', { p_pessoa_id: pessoaId })
      if (error) throw error
      return data as unknown as RespostaMinhasTarefas
    },
  })
}

/** Marca da função da pessoa da lista para os números do alto da tela; nulo = sem função. */
export function useMarcaDosIndicadores(pessoaId: string) {
  return useQuery({
    queryKey: [CHAVE, 'indicadores', pessoaId],
    queryFn: async (): Promise<boolean | null> => {
      const { data, error } = await supabase
        .from('pessoas')
        .select('funcoes(ve_indicadores_de_carga)')
        .eq('id', pessoaId)
        .single()
      if (error) throw error
      return data.funcoes?.ve_indicadores_de_carga ?? null
    },
  })
}

/**
 * `mes` nulo = o mais novo com conclusões. `atual` falso = `data` é a leitura de outro mês (o escolhido está a
 * caminho ou falhou): serve só para manter a lista de meses na tela.
 */
export function useMeuHistorico(pessoaId: string, mes: string | null) {
  const consulta = useQuery({
    queryKey: [CHAVE, 'historico', pessoaId, mes],
    refetchInterval: RELEITURA_MS,
    queryFn: async (): Promise<RespostaHistorico> => {
      const args = { p_pessoa_id: pessoaId, ...(mes ? { p_mes: mes } : {}) }
      const { data, error } = await supabase.rpc('historico_do_executor', args)
      if (error) throw error
      return data as unknown as RespostaHistorico
    },
  })
  const ultimo = useRef<RespostaHistorico>(undefined)
  if (consulta.data) ultimo.current = consulta.data
  return { data: consulta.data ?? ultimo.current, atual: consulta.data !== undefined, isError: consulta.isError }
}

/** Relê a fila e o histórico. A releitura não apaga o que está na tela. */
export function useReler() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: [CHAVE] })
}

/**
 * Mantém a tela em dia (T-78 D10): mudança numa parte própria, aviso novo, volta à aba e reconexão. Voltar à
 * janela, voltar a rede e os 60 s já são das consultas acima.
 */
export function useServicosEmTempoReal(pessoaId: string) {
  const queryClient = useQueryClient()
  useEffect(() => {
    const atualizar = () => {
      void queryClient.invalidateQueries({ queryKey: [CHAVE] })
    }
    // Nome único por montagem: o canal anterior pode ainda estar sendo removido.
    const canal = supabase
      .channel(`meus-servicos-${pessoaId}-${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'job_etapa_partes', filter: `executor_id=eq.${pessoaId}` },
        atualizar,
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'avisos', filter: `pessoa_id=eq.${pessoaId}` },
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

function conferir(error: { code?: string; message?: string } | null): void {
  if (error) throw erroDaFuncao(error)
}

export async function iniciarParte(args: ArgumentosDeIniciar): Promise<void> {
  const { error } = await supabase.rpc('iniciar_parte', args)
  conferir(error)
}

export async function retomarParte(args: ArgumentosDeRetomar): Promise<void> {
  const { error } = await supabase.rpc('retomar_parte', args)
  conferir(error)
}

export async function concluirParte(args: ArgumentosDeConcluir): Promise<void> {
  const { error } = await supabase.rpc('concluir_parte', args)
  conferir(error)
}

/** T-81: conclui a conferência "com erros" e abre a nova editoração. Pedido repetido devolve a mesma rodada. */
export async function devolverParaEdt(args: ArgumentosDeDevolver): Promise<void> {
  const { error } = await supabase.rpc('devolver_para_edt', args)
  conferir(error)
}
