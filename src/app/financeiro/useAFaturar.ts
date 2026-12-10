import { useMemo } from 'react'
import { type GrupoMensalAFaturar, type JobAFaturar, listasAFaturar } from '@/domain/faturamento'
import type { JobDaLista, JobsDoReceber } from './useJobsDoReceber'
import { useJobsDoReceber } from './useJobsDoReceber'

export type JobNaLista = JobAFaturar<JobDaLista>

export interface AFaturar {
  /** "Nota ou fatura por job", do job liberado há mais tempo para o mais novo. */
  porJob: JobNaLista[]
  /** "Nota mensal, por cliente e mês de entrega". */
  mensais: GrupoMensalAFaturar<JobNaLista>[]
  /** Quantos jobs esperam nota (as duas listas). */
  quantidade: number
  /** Jobs que não puderam ser lidos (dado inválido): ficam fora das listas. */
  comErro: number
}

/**
 * As duas listas de "A faturar" (T-86 R2) a partir dos jobs já montados (`useJobsDoReceber`). Nenhuma regra fica aqui:
 * a seleção e os valores são de `listasAFaturar`; aqui só a ordem das linhas.
 */
export function aFaturarDosJobs({ jobs, comErro, calendario, hoje }: JobsDoReceber): AFaturar {
  const { porJob, mensais } = listasAFaturar(jobs, hoje, calendario)
  // Liberado há mais tempo primeiro; o que ainda não foi liberado (adiantado já pago) vai para o fim.
  const antes = (a: JobNaLista, b: JobNaLista) =>
    (a.liberadoEm ?? '9999-12-31').localeCompare(b.liberadoEm ?? '9999-12-31') || (a.numero ?? 0) - (b.numero ?? 0)
  porJob.sort(antes)
  for (const g of mensais) g.jobs.sort(antes)
  mensais.sort((a, b) => (a.mes ?? '9999-12').localeCompare(b.mes ?? '9999-12'))
  const quantidade = porJob.length + mensais.reduce((soma, g) => soma + g.jobs.length, 0)
  return { porJob, mensais, quantidade, comErro: comErro.length }
}

/**
 * As duas listas de "A faturar" (T-86 R2) para a aba Orçamentos. A aba Financeiro usa os mesmos jobs
 * (`useJobsDoReceber`) e `aFaturarDosJobs`.
 */
export function useAFaturar() {
  const { dados: base, carregando, erro } = useJobsDoReceber()
  const dados = useMemo((): AFaturar | undefined => (base ? aFaturarDosJobs(base) : undefined), [base])
  return { dados, carregando, erro }
}
