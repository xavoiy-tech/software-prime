import { useMemo } from 'react'
import type { Calendario, DataISO } from '@/domain/diasUteis'
import type { JobParaOFluxo, OrigemParaOFluxo } from '@/domain/fluxoPrevisto'
import { jobParaOFluxo, origemParaOFluxo } from '@/lib/fluxoPrevisto'
import { useContasAPagar } from './useContasAPagar'
import { useJobsDoReceber } from './useJobsDoReceber'

/** O que `montarFluxoPrevisto` (src/domain/fluxoPrevisto.ts) recebe da leitura; a tela acrescenta visão e horizonte. */
export interface DadosDoFluxo {
  jobs: JobParaOFluxo[]
  origens: OrigemParaOFluxo[]
  hoje: DataISO
  calendario: Calendario
  /** Jobs que nem chegaram a ser montados na leitura (dado inválido): ficam fora do fluxo e a tela os conta (P-92-15). */
  jobsIgnoradosNaLeitura: string[]
}

/**
 * Leitura do fluxo previsto (T-92, parte B): reaproveita `useJobsDoReceber` (jobs, parcelas, notas e recebimentos) e
 * `useContasAPagar` (trabalhos dos fornecedores, com o prazo das partes vindo de `partes_externas_dos_jobs`), de modo que o
 * React Query não repete nenhuma leitura. Nenhuma regra fica aqui: só se junta o que cada lado sabe do job, e a conta
 * é `montarFluxoPrevisto`. Só coordenação e financeiro (a RLS nega a leitura aos outros).
 */
export function useFluxoPrevisto() {
  const receber = useJobsDoReceber()
  const pagar = useContasAPagar()
  const aReceber = receber.dados
  const aPagar = pagar.dados

  const dados = useMemo((): DadosDoFluxo | undefined => {
    if (!aReceber || !aPagar) return undefined
    return {
      jobs: aReceber.jobs.flatMap((job) => {
        const leitura = aReceber.leitura.get(job.id)
        return leitura ? [jobParaOFluxo(job, leitura)] : []
      }),
      origens: aPagar.contas.origens.map((o) => origemParaOFluxo(o, aPagar.prazos)),
      hoje: aReceber.hoje,
      calendario: aReceber.calendario,
      jobsIgnoradosNaLeitura: [
        ...new Set([...aReceber.comErro.map((j) => j.id), ...aPagar.comProblema.map((j) => j.id)]),
      ].sort(),
    }
  }, [aReceber, aPagar])

  return {
    dados,
    carregando: receber.carregando || pagar.carregando,
    erro: receber.erro ?? pagar.erro,
  }
}
