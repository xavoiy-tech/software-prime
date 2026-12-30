import type { ReactNode } from 'react'
import { Botao, Etiqueta } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { blocoDoJobSemCobranca, type JobParaSemCobranca, perfilVeJobs, rotuloDoLigado } from '@/domain/job/semCobranca'
import type { JobDoResumoSimples } from '@/lib/jobs'
import { useJobsLigados } from '@/lib/semCobranca'

interface Props {
  job: JobDoResumoSimples
  perfil: Perfil | null
  /** Ir para outro job (o original ou um trabalho sem cobrança): quem chama decide se pode sair deste agora. */
  aoAbrirJob: (jobId: string) => void
}

/**
 * Trabalho sem cobrança na janela do job e no resumo (T-120, parte C): a etiqueta "Sem cobrança, do job N" e o caminho
 * entre o original e os ligados. Criar um novo saiu do sistema em 30/12/2026 (T-194). Nulo quando não há nada a mostrar.
 * As regras estão em `src/domain/job/semCobranca.ts`.
 */
export function useSemCobranca({ job, perfil, aoAbrirJob }: Props): ReactNode {
  const jobId = job.job.id
  // Quem não lê jobs (executor) nem chega aqui; a leitura é só para quem vê o job.
  const ligados = useJobsLigados(jobId, job.jobOriginalId, perfilVeJobs(perfil))
  const esteJob: JobParaSemCobranca = {
    id: jobId,
    numero: job.numero,
    jobOriginalId: job.jobOriginalId,
    cancelado: job.job.cancelado_em !== null,
    desfeita: job.job.aprovacao_desfeita_em !== null,
  }
  const { rotulo, ligados: filhos, textoLigados } = blocoDoJobSemCobranca({ job: esteJob, jobs: ligados.data })

  if (rotulo === null && textoLigados === null) return null
  return (
    <div className="orc-faixa">
      {rotulo && <Etiqueta tom="mudo">{rotulo}</Etiqueta>}
      {rotulo && job.jobOriginalId && (
        <Botao tamanho="pequeno" onClick={() => aoAbrirJob(job.jobOriginalId as string)}>
          Ver job original
        </Botao>
      )}
      {textoLigados && <span>{textoLigados}</span>}
      {filhos.map((f, i) => (
        <Botao key={f.id} tamanho="pequeno" onClick={() => aoAbrirJob(f.id)}>
          {rotuloDoLigado(i + 1, filhos.length)}
        </Botao>
      ))}
    </div>
  )
}
