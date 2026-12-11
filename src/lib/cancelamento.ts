import { motivoDoCancelamento } from '@/domain/job/cancelamento'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Cancelar o job (T-77). Só chama `cancelar_job` e traduz o erro; quem pode e em que estado o banco confere por dentro
// (as regras para a tela escolher o botão ficam em src/domain/job/cancelamento.ts). A tela do cancelamento é a parte C1.

export interface PedidoDeCancelamento {
  jobId: string
  /** Opcional; em branco vai como "sem motivo". */
  motivo?: string | null
  /** Só com o job em stand by: os dias úteis parados (`contagemDoPeriodo`); o banco recusa sem eles. */
  diasUteisParados?: number | null
  /** Versão do job que a tela mostra (`atualizado_em`); o banco recusa se outra pessoa mexeu antes. */
  atualizadoEmEsperado?: string | null
}

export async function cancelarJob({
  jobId,
  motivo,
  diasUteisParados,
  atualizadoEmEsperado,
}: PedidoDeCancelamento): Promise<void> {
  const texto = motivoDoCancelamento(motivo)
  const { error } = await supabase.rpc('cancelar_job', {
    p_job_id: jobId,
    ...(texto !== null ? { p_motivo: texto } : {}),
    ...(diasUteisParados != null ? { p_dias_uteis_parados: diasUteisParados } : {}),
    ...(atualizadoEmEsperado ? { p_atualizado_em_esperado: atualizadoEmEsperado } : {}),
  })
  if (error) throw erroDaFuncao(error)
}
