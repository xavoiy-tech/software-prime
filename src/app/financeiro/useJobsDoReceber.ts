import { useMemo } from 'react'
import type { Calendario, DataISO } from '@/domain/diasUteis'
import { identificacaoPedido } from '@/domain/numeracao'
import { type JobDoReceber, montarJobDoReceber } from '@/domain/recebimentos'
import { useHoje } from '@/lib/calendario'
import { useClientes, useCondicoesPagamento } from '@/lib/clientes'
import { type PendenciaAberta, usePendenciasAbertas } from '@/lib/faturamento'
import { useCalendario } from '@/lib/feriados'
import { type JobDoFinanceiro, useJobsDoFinanceiro } from '@/lib/financeiro'

/** O job como as listas do financeiro o mostram: as regras do financeiro mais o que a linha escreve. */
export interface JobDaLista extends JobDoReceber {
  numero: number | null
  /** "21465_34395": o número do pedido, como aparece na nota (`identificacaoPedido`). */
  rotulo: string
  clienteNome: string
  pedidoCompra: string | null
  /** "Financeiro: …" do cadastro do cliente (`particularidades_financeiro`). */
  regrasDoCliente: string | null
  condicaoNome: string
  pendencia: PendenciaAberta | null
}

/** Job que não pôde ser montado (dado inválido): fica fora das listas e aparece à parte, com a frase do erro (R8). */
export interface JobComErro {
  id: string
  rotulo: string
  clienteNome: string
  erro: string
}

export interface JobsDoReceber {
  /** Os jobs que montaram, prontos para as listas e os indicadores. */
  jobs: JobDaLista[]
  comErro: JobComErro[]
  /** O que a leitura trouxe de cada job (recebimentos com forma e motivo do estorno, notas com número). */
  leitura: ReadonlyMap<string, JobDoFinanceiro>
  calendario: Calendario
  hoje: DataISO
}

/**
 * Lê os jobs do financeiro, os clientes, as condições, as pendências abertas e os feriados, e entrega os jobs montados
 * pelas regras de `recebimentos.ts` (T-87 R8: o job com dado inválido não derruba a lista). Nenhuma regra fica aqui.
 * É a base de "A faturar" (aba Orçamentos e aba Financeiro) e das listas de recebimentos.
 */
export function useJobsDoReceber() {
  const jobs = useJobsDoFinanceiro()
  const clientes = useClientes()
  const condicoes = useCondicoesPagamento()
  const pendencias = usePendenciasAbertas()
  const feriados = useCalendario()
  const calendario = feriados.calendario
  const diaDeHoje = useHoje() as DataISO

  const dados = useMemo((): JobsDoReceber | undefined => {
    if (!jobs.jobs || !clientes.data || !condicoes.data || !pendencias.data || !calendario) return undefined
    const cliente = new Map(clientes.data.map((c) => [c.id, c]))
    const nomeDaCondicao = new Map(condicoes.data.map((c) => [c.codigo, c.nome]))
    const comErro: JobComErro[] = []
    const montados: JobDaLista[] = []
    const leitura = new Map<string, JobDoFinanceiro>()
    for (const j of jobs.jobs) {
      leitura.set(j.entrada.id, j)
      const c = cliente.get(j.entrada.clienteId)
      const rotulo = identificacaoPedido(j.orcamentoNumero ?? j.numeroLegado ?? '', j.numero)
      const montado = montarJobDoReceber(j.entrada)
      if ('erro' in montado) {
        comErro.push({ id: j.entrada.id, rotulo, clienteNome: c?.nome ?? '', erro: montado.erro })
        continue
      }
      montados.push({
        ...montado.ok,
        numero: j.numero,
        rotulo,
        clienteNome: c?.nome ?? '',
        pedidoCompra: j.pedidoCompra,
        regrasDoCliente: c?.particularidadesFinanceiro?.trim() || null,
        condicaoNome: (j.condicaoCodigo ? nomeDaCondicao.get(j.condicaoCodigo) : undefined) ?? c?.condicaoTexto ?? '',
        pendencia: pendencias.data.get(j.entrada.id) ?? null,
      })
    }
    return { jobs: montados, comErro, leitura, calendario, hoje: diaDeHoje }
  }, [jobs.jobs, clientes.data, condicoes.data, pendencias.data, calendario, diaDeHoje])

  return {
    dados,
    carregando: jobs.isLoading || clientes.isLoading || condicoes.isLoading || pendencias.isLoading || !feriados.pronto,
    /** Releitura em andamento: `dados` continua com a resposta anterior até a nova chegar. */
    atualizando: jobs.isFetching || clientes.isFetching || condicoes.isFetching || pendencias.isFetching,
    erro: jobs.error ?? clientes.error ?? condicoes.error ?? pendencias.error ?? feriados.erro,
  }
}
