import { useMemo } from 'react'
import { type DadosDoFluxo, dadosDoFluxo } from '@/lib/fluxoPrevisto'
import { useContasAPagar } from './useContasAPagar'
import { useJobsDoReceber } from './useJobsDoReceber'

export type { DadosDoFluxo } from '@/lib/fluxoPrevisto'

/**
 * Leitura do fluxo previsto (T-92, parte B): reaproveita `useJobsDoReceber` (jobs, parcelas, notas e recebimentos) e
 * `useContasAPagar` (trabalhos dos fornecedores, com o prazo das partes vindo de `partes_externas_dos_jobs`), de modo que o
 * React Query não repete nenhuma leitura. Nenhuma regra fica aqui: a junção é `dadosDoFluxo` e a conta é
 * `montarFluxoPrevisto`. Só coordenação e financeiro (a RLS nega a leitura aos outros).
 *
 * Janelas: as entradas cobrem os jobs ativos do "A receber"; as saídas, só os jobs em produção e os liberados desde
 * `liberadosDesde` (365 dias). Com `erro`, `dados` vem vazio: uma releitura que falha deixaria a resposta antiga na tela
 * como se fosse completa. Enquanto jobs novos têm as partes ainda carregando, a mistura "entradas novas, saídas antigas"
 * dura segundos: a tela C pode usar o `isFetching` das leituras se quiser esconder isso.
 */
export function useFluxoPrevisto() {
  const receber = useJobsDoReceber()
  const pagar = useContasAPagar()
  const aReceber = receber.dados
  const aPagar = pagar.dados
  const erro = receber.erro ?? pagar.erro

  const dados = useMemo((): DadosDoFluxo | undefined => {
    if (!aReceber || !aPagar) return undefined
    return dadosDoFluxo({
      receber: aReceber,
      pagar: { origens: aPagar.contas.origens, prazos: aPagar.prazos, comProblema: aPagar.comProblema },
      hoje: aReceber.hoje,
      calendario: aReceber.calendario,
    })
  }, [aReceber, aPagar])

  return {
    dados: erro ? undefined : dados,
    carregando: receber.carregando || pagar.carregando,
    erro,
  }
}
