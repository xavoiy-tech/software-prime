import { useQuery } from '@tanstack/react-query'
import type { JobParaSemCobranca } from '@/domain/job/semCobranca'
import { supabase } from './supabase'

// Trabalho sem cobrança (T-120, parte C): a leitura dos jobs ligados. Nenhuma regra aqui; elas ficam em
// src/domain/job/semCobranca.ts.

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
