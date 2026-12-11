import { useQuery } from '@tanstack/react-query'
import { comercialDoJobAusente, type JobResumidoParaLiberar } from '@/domain/job/liberacao'
import { aguardandoDocumentoFinal } from '@/domain/job/resumo'
import { situacaoDoStandBy } from '@/domain/job/standby'
import { lerEquipeParaAusencia } from './equipe'
import { type LinhaStandBy, periodosDeStandBy, SELECAO_STANDBY } from './jobs'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Liberação do job ao cliente (T-84, parte C). Uma função aqui para cada função do banco (`marcar_disponivel_para_liberar`,
// `liberar_job`, `reabrir_job`): só chamam e traduzem o erro. Quem pode, e em que condições, o banco confere por dentro;
// as regras para a tela escolher os botões ficam em src/domain/job/liberacao.ts.

/** A coordenação avisa que o job está pronto ("Disponível para liberar", ou "Realizado" em job sem etapas). */
export async function marcarDisponivelParaLiberar(jobId: string): Promise<void> {
  const { error } = await supabase.rpc('marcar_disponivel_para_liberar', { p_job_id: jobId })
  if (error) throw erroDaFuncao(error)
}

/**
 * Marca o job como liberado ao cliente. `diasUteisParados` só vai com o job em stand by (a parada termina na
 * liberação); sem ele o banco recusa com "informe os dias úteis parados".
 */
export async function liberarJob(jobId: string, diasUteisParados: number | null): Promise<void> {
  const { error } = await supabase.rpc('liberar_job', {
    p_job_id: jobId,
    ...(diasUteisParados === null ? {} : { p_dias_uteis_parados: diasUteisParados }),
  })
  if (error) throw erroDaFuncao(error)
}

export async function reabrirJob(jobId: string): Promise<void> {
  const { error } = await supabase.rpc('reabrir_job', { p_job_id: jobId })
  if (error) throw erroDaFuncao(error)
}

/** O banco recusou a liberação por causa do stand by (a tela estava atrasada): a tela só pede para recarregar. */
export function recusaPorStandBy(mensagem: string): boolean {
  return mensagem.includes('dias úteis parados') || mensagem.includes('Dados inválidos (stand by)')
}

// ---------------------------------------------------------------------------
// O estado de agora dos jobs que os avisos citam

export interface JobDoAviso extends JobResumidoParaLiberar {
  id: string
  /** Início do stand by aberto; nulo = o job não está parado. */
  standByDesde: string | null
}

interface LinhaDoJobDoAviso {
  id: string
  pronto_em: string | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  documento_final_recebido_em: string | null
  standby_periodos: LinhaStandBy[]
  orcamentos: {
    previa: boolean
    documento_final_em: string | null
    consultor_id: string | null
    clientes: { atendente_id: string | null } | null
  } | null
}

/**
 * O estado atual de cada job citado por um aviso "pronto" (liberado? aguardando o documento final?). O aviso guarda só
 * a foto do momento do clique: a tela do aviso decide pelo estado de agora. Comercial e coordenação leem jobs (RLS);
 * quem não é, deixa `ativo` falso.
 */
export function useJobsDosAvisos(ids: readonly string[], ativo: boolean) {
  const chave = [...new Set(ids)].sort()
  return useQuery({
    enabled: ativo && chave.length > 0,
    queryKey: ['jobs', 'dos-avisos', chave],
    queryFn: async (): Promise<Map<string, JobDoAviso>> => {
      const equipe = await lerEquipeParaAusencia()
      const { data, error } = await supabase
        .from('jobs')
        .select(
          `id, pronto_em, liberado_em, cancelado_em, aprovacao_desfeita_em, documento_final_recebido_em, ${SELECAO_STANDBY}, orcamentos!jobs_orcamento_id_fkey(previa, documento_final_em, consultor_id, clientes(atendente_id))`,
        )
        .in('id', chave)
      if (error) throw error
      const mapa = new Map<string, JobDoAviso>()
      for (const j of data as unknown as LinhaDoJobDoAviso[]) {
        // Aprovação desfeita: não há mais job para liberar.
        if (j.aprovacao_desfeita_em || !j.orcamentos) continue
        mapa.set(j.id, {
          id: j.id,
          standByDesde: situacaoDoStandBy(periodosDeStandBy(j.standby_periodos)).desde,
          prontoMarcado: j.pronto_em !== null,
          liberado: j.liberado_em !== null,
          cancelado: j.cancelado_em !== null,
          aguardandoDocumentoFinal: aguardandoDocumentoFinal({
            previa: j.orcamentos.previa,
            recebidoNoJobEm: j.documento_final_recebido_em,
            recebidoNoOrcamentoEm: j.orcamentos.documento_final_em,
          }),
          consultorDoOrcamentoId: j.orcamentos.consultor_id,
          atendenteDoClienteId: j.orcamentos.clientes?.atendente_id ?? null,
          comercialDoJobAusente: comercialDoJobAusente({
            donos: [j.orcamentos.consultor_id, j.orcamentos.clientes?.atendente_id ?? null],
            equipe,
          }),
        })
      }
      return mapa
    },
  })
}
