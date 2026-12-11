import { useMemo } from 'react'
import { type DadosDoFluxo, dadosDoFluxo } from '@/lib/fluxoPrevisto'
import { useContasAPagar } from './useContasAPagar'
import { useJobsDoReceber } from './useJobsDoReceber'

export type { DadosDoFluxo } from '@/lib/fluxoPrevisto'

/** Como a lista de lançamentos escreve cada job, cliente, nota e fornecedor (só leitura de nomes; nenhuma regra). */
export interface NomesDoFluxo {
  /** "21465_34395"; job que não se leu: "job sem identificação". */
  rotuloDoJob: (jobId: string) => string
  clienteDoJob: (jobId: string) => string
  /** "Nota 123" ou "Invoice 123"; nulo = sem nota. */
  textoDaNota: (notaId: string | null) => string | null
  /** Fornecedor pelo código; nulo = parte ainda sem executor. */
  fornecedor: (fornecedorId: string | null) => string
}

/**
 * Leitura do fluxo previsto (T-92, parte B): reaproveita `useJobsDoReceber` (jobs, parcelas, notas e recebimentos) e
 * `useContasAPagar` (trabalhos dos fornecedores, com o prazo das partes vindo de `partes_externas_dos_jobs`), de modo que o
 * React Query não repete nenhuma leitura. Nenhuma regra fica aqui: a junção é `dadosDoFluxo` e a conta é
 * `montarFluxoPrevisto`. Só coordenação e financeiro (a RLS nega a leitura aos outros).
 *
 * Janelas: as entradas cobrem os jobs ativos do "A receber" (menos os pagos há muito tempo, P-47); as saídas, só os jobs em
 * produção e os liberados desde `liberadosDesde` (365 dias). Com `erro`, `dados` vem vazio: uma releitura que falha deixaria
 * a resposta antiga na tela como se fosse completa. `atualizando` avisa que há releitura em andamento (a tela antiga segue
 * visível até a nova chegar; enquanto jobs novos têm as partes ainda carregando, "entradas novas, saídas antigas" dura
 * segundos). `nomes` só escreve os nomes da lista de lançamentos.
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

  const nomes = useMemo((): NomesDoFluxo => {
    const rotulos = new Map<string, string>()
    const clientes = new Map<string, string>()
    const notas = new Map<string, { numero: string; tipo: 'nf' | 'invoice' }>()
    for (const o of aPagar?.contas.origens ?? []) rotulos.set(o.jobId, o.jobRotulo)
    for (const j of aPagar?.comProblema ?? []) rotulos.set(j.id, j.rotulo)
    for (const j of aReceber?.comErro ?? []) {
      rotulos.set(j.id, j.rotulo)
      clientes.set(j.id, j.clienteNome)
    }
    for (const j of aReceber?.jobs ?? []) {
      rotulos.set(j.id, j.rotulo)
      clientes.set(j.id, j.clienteNome)
    }
    for (const l of aReceber?.leitura.values() ?? []) for (const n of l.notas) notas.set(n.id, n)
    return {
      rotuloDoJob: (id) => rotulos.get(id) ?? 'job sem identificação',
      clienteDoJob: (id) => clientes.get(id) ?? aPagar?.clienteDoJob(id) ?? '—',
      textoDaNota: (notaId) => {
        const nota = notaId ? notas.get(notaId) : undefined
        return nota ? `${nota.tipo === 'invoice' ? 'Invoice' : 'Nota'} ${nota.numero}` : null
      },
      fornecedor: (id) => (id === null ? 'A definir' : (aPagar?.nomeDoFornecedor(id) ?? '—')),
    }
  }, [aReceber, aPagar])

  return {
    dados: erro ? undefined : dados,
    nomes,
    carregando: receber.carregando || pagar.carregando,
    atualizando: receber.atualizando || pagar.atualizando,
    erro,
  }
}
