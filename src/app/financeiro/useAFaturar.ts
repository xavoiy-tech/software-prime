import { useMemo } from 'react'
import { hoje } from '@/domain/diasUteis'
import { type GrupoMensalAFaturar, type JobAFaturar, listasAFaturar } from '@/domain/faturamento'
import { identificacaoPedido } from '@/domain/numeracao'
import { type JobDoReceber, montarJobDoReceber } from '@/domain/recebimentos'
import { useClientes, useCondicoesPagamento } from '@/lib/clientes'
import { type PendenciaAberta, usePendenciasAbertas } from '@/lib/faturamento'
import { useCalendario } from '@/lib/feriados'
import { useJobsDoFinanceiro } from '@/lib/financeiro'

/** O job como as listas de "A faturar" o mostram: as regras do financeiro mais o que a linha escreve. */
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
 * As duas listas de "A faturar" (T-86 R2): lê os jobs do financeiro, os clientes, as condições, as pendências abertas
 * e os feriados, e entrega as listas prontas de `listasAFaturar`. Nenhuma regra fica aqui; a Aba Orçamentos e, depois,
 * a aba Financeiro (T-87 C) usam o mesmo resultado.
 */
export function useAFaturar() {
  const jobs = useJobsDoFinanceiro()
  const clientes = useClientes()
  const condicoes = useCondicoesPagamento()
  const pendencias = usePendenciasAbertas()
  const feriados = useCalendario()
  const calendario = feriados.calendario
  const diaDeHoje = hoje()

  const dados = useMemo((): AFaturar | undefined => {
    if (!jobs.jobs || !clientes.data || !condicoes.data || !pendencias.data || !calendario) return undefined
    const cliente = new Map(clientes.data.map((c) => [c.id, c]))
    const nomeDaCondicao = new Map(condicoes.data.map((c) => [c.codigo, c.nome]))
    let comErro = 0
    const montados: JobDaLista[] = []
    for (const j of jobs.jobs) {
      const montado = montarJobDoReceber(j.entrada)
      if ('erro' in montado) {
        comErro++
        continue
      }
      const c = cliente.get(j.entrada.clienteId)
      montados.push({
        ...montado.ok,
        numero: j.numero,
        rotulo: identificacaoPedido(j.orcamentoNumero ?? j.numeroLegado ?? '', j.numero),
        clienteNome: c?.nome ?? '',
        pedidoCompra: j.pedidoCompra,
        regrasDoCliente: c?.particularidadesFinanceiro?.trim() || null,
        condicaoNome: (j.condicaoCodigo ? nomeDaCondicao.get(j.condicaoCodigo) : undefined) ?? c?.condicaoTexto ?? '',
        pendencia: pendencias.data.get(j.entrada.id) ?? null,
      })
    }
    const { porJob, mensais } = listasAFaturar(montados, diaDeHoje, calendario)
    // Liberado há mais tempo primeiro; o que ainda não foi liberado (adiantado já pago) vai para o fim.
    const antes = (a: JobNaLista, b: JobNaLista) =>
      (a.liberadoEm ?? '9999-12-31').localeCompare(b.liberadoEm ?? '9999-12-31') || (a.numero ?? 0) - (b.numero ?? 0)
    porJob.sort(antes)
    for (const g of mensais) g.jobs.sort(antes)
    mensais.sort((a, b) => (a.mes ?? '9999-12').localeCompare(b.mes ?? '9999-12'))
    const quantidade = porJob.length + mensais.reduce((soma, g) => soma + g.jobs.length, 0)
    return { porJob, mensais, quantidade, comErro }
  }, [jobs.jobs, clientes.data, condicoes.data, pendencias.data, calendario, diaDeHoje])

  return {
    dados,
    carregando: jobs.isLoading || clientes.isLoading || condicoes.isLoading || pendencias.isLoading || !feriados.pronto,
    erro: jobs.error ?? clientes.error ?? condicoes.error ?? pendencias.error ?? feriados.erro,
  }
}
