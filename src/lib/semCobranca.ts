import { useQuery } from '@tanstack/react-query'
import type { JobParaSemCobranca } from '@/domain/job/semCobranca'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Trabalho sem cobrança (T-120, parte C): a "porta" da criação e a leitura dos jobs ligados. Nenhuma regra aqui; elas
// ficam em src/domain/job/semCobranca.ts e o banco confere tudo de novo.

export interface CriadoSemCobranca {
  orcamentoId: string
  numero: number
  /** O job de onde o trabalho parte (a raiz da ligação). */
  jobOriginalId: string
}

interface RespostaCriar {
  orcamento_id: string
  numero: number
  job_original_id: string
}

/**
 * Cria o orçamento interno do trabalho sem cobrança a partir de um job, com os serviços marcados (e os ligados a eles,
 * que o banco acrescenta). Depois dele vem a aprovação normal do orçamento.
 */
export async function criarOrcamentoSemCobranca(jobId: string, itens: readonly string[]): Promise<CriadoSemCobranca> {
  const { data, error } = await supabase.rpc('criar_orcamento_sem_cobranca', {
    p_job_original_id: jobId,
    p_itens: [...itens],
  })
  if (error) throw erroDaFuncao(error)
  const r = data as unknown as RespostaCriar
  return { orcamentoId: r.orcamento_id, numero: r.numero, jobOriginalId: r.job_original_id }
}

export interface JobLigado extends JobParaSemCobranca {
  aprovadoEm: string
}

/**
 * A raiz da ligação e todos os trabalhos sem cobrança ligados a ela (inclusive o job aberto, em qualquer um dos dois
 * papéis). Fica sob a chave dos jobs: invalidar os jobs recarrega a lista. Quem não lê jobs recebe lista vazia.
 */
export function useJobsLigados(jobId: string, jobOriginalId: string | null, habilitado = true) {
  const raiz = jobOriginalId ?? jobId
  return useQuery({
    enabled: habilitado,
    queryKey: ['jobs', 'ligados', raiz],
    queryFn: async (): Promise<JobLigado[]> => {
      const { data, error } = await supabase
        .from('jobs')
        .select('id, numero, job_original_id, cancelado_em, aprovacao_desfeita_em, aprovado_em')
        .or(`id.eq.${raiz},job_original_id.eq.${raiz}`)
        .order('aprovado_em')
        .order('id')
      if (error) throw error
      return data.map((j) => ({
        id: j.id,
        numero: j.numero,
        jobOriginalId: j.job_original_id,
        cancelado: j.cancelado_em !== null,
        desfeita: j.aprovacao_desfeita_em !== null,
        aprovadoEm: j.aprovado_em,
      }))
    },
  })
}
