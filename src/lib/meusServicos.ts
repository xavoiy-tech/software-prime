import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type {
  ArgumentosDeConcluir,
  ArgumentosDeDevolver,
  ArgumentosDeIniciar,
  ArgumentosDeRetomar,
} from '@/domain/job/meusServicos'
import type { RespostaHistorico, RespostaMinhasTarefas } from '@/domain/job/minhasTarefas'
import { chaveDasContasAPagar } from './contasAPagar'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// "Meus serviços" (T-79) e o trabalho de uma pessoa visto pela coordenação (T-82): só chama o banco
// (`fila_do_executor`, `historico_do_executor`, `iniciar_parte`, `retomar_parte`, `concluir_parte`, `devolver_para_edt`, T-78 e T-81;
// `desfazer_conclusao` e `segundos_para_desfazer_conclusao`, T-181). Quem pode cada coisa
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

/**
 * Quantos segundos o executor tem para desfazer o que concluiu (T-181): o número vem do banco (Configurações), porque o
 * executor não lê a configuração da empresa. Nulo enquanto não foi lido ou se a leitura falhou: a tela então não promete
 * um tempo, e o banco continua decidindo.
 */
export function useSegundosParaDesfazer(habilitado = true): number | null {
  const consulta = useQuery({
    enabled: habilitado,
    queryKey: [CHAVE, 'segundos-para-desfazer'],
    staleTime: 30_000,
    queryFn: async (): Promise<number> => {
      const { data, error } = await supabase.rpc('segundos_para_desfazer_conclusao')
      if (error) throw error
      return data
    },
  })
  return consulta.data ?? null
}

/** Desfaz a conclusão de uma parte. O banco confere quem, o tempo e o que já aconteceu depois (R1 a R3). */
export async function desfazerConclusao(parteId: string): Promise<void> {
  const { error } = await supabase.rpc('desfazer_conclusao', { p_parte_id: parteId })
  conferir(error)
}

/**
 * `desfazerConclusao` e a releitura das telas que mostram o resultado: fila do executor, jobs, indicadores, "A pagar"
 * (a parte reaberta sai de lá) e avisos. A releitura vale também quando o banco recusa: a recusa costuma ser a tela
 * atrasada.
 */
export function useDesfazerConclusao() {
  const qc = useQueryClient()
  return async (parteId: string): Promise<void> => {
    try {
      await desfazerConclusao(parteId)
    } finally {
      await Promise.all([
        qc.invalidateQueries({ queryKey: [CHAVE] }),
        qc.invalidateQueries({ queryKey: ['jobs'] }),
        qc.invalidateQueries({ queryKey: ['orcamentos', 'indicadores'] }),
        qc.invalidateQueries({ queryKey: chaveDasContasAPagar }),
        qc.invalidateQueries({ queryKey: ['avisos'] }),
      ])
    }
  }
}
