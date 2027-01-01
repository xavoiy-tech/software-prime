import { useMemo, useRef } from 'react'
import { pagos } from '@/domain/contasAPagar'
import {
  type ContasAPagar,
  inicioDosLiberadosNoPagar,
  type JobParaAPagar,
  montarContasAPagar,
  type PagamentoFeito,
  pagamentosDosCustos,
  processoDoPago,
} from '@/domain/contasAPagarDosJobs'
import type { DataISO } from '@/domain/diasUteis'
import type { LinhaDeCusto } from '@/domain/job/custosDoJob'
import type { PagamentoFornecedor } from '@/domain/pagamentoFornecedor'
import type { RegraCobranca } from '@/domain/regrasCobranca'
import { useHoje } from '@/lib/calendario'
import { useClientes } from '@/lib/clientes'
import {
  type CustoPagoLido,
  chaveDaOrigem,
  useAdiantados,
  useAprovacoesDoPagamento,
  useCustosGravados,
  usePagosEmVigor,
} from '@/lib/contasAPagar'
import { filaParaCustos, usePartesParaCustos } from '@/lib/custosDosJobs'
import { usePessoas } from '@/lib/equipe'
import { useExternos } from '@/lib/externos'
import { useCalendario } from '@/lib/feriados'
import { dataDoBanco, type PrazosDoPagar } from '@/lib/fluxoPrevisto'
import { useJobsResumidos } from '@/lib/jobs'

/** Um serviço pago, com o que a lista "Pagos" escreve (o valor é o gravado ao pagar, nunca recalculado). */
export interface ServicoPago extends CustoPagoLido {
  fornecedorNome: string
  jobRotulo: string
  processo: string
}

export interface JobComProblema {
  id: string
  rotulo: string
}

export interface DadosDasContas {
  contas: ContasAPagar
  /** Os 150 serviços pagos mais recentes (R7), um por linha. */
  pagos: ServicoPago[]
  /** Os mesmos pagamentos, inteiros: a janela do estorno mostra todos os serviços de cada um. */
  pagamentos: PagamentoFeito<ServicoPago>[]
  nomeDoFornecedor: (id: string) => string
  /** "30 dias após a entrega", "Dia 20 do mês seguinte"…: o cadastro de cada fornecedor. */
  pagamentoDoFornecedor: (id: string) => PagamentoFornecedor | undefined
  /** Forma de pagamento do cadastro (código); nulo = não informada. */
  formaDoFornecedor: (id: string) => string | null
  clienteDoJob: (jobId: string) => string
  /** Jobs que não puderam ser lidos (dado inválido): ficam fora das listas e dos totais. */
  comProblema: JobComProblema[]
  /** Os jobs cujo custo foi lido (em produção e liberados no último ano), sem os que deram problema: o Resumo usa na margem. */
  jobsLidos: ReadonlySet<string>
  /** Prazos das partes e dos jobs lidos, para o fluxo previsto (T-92 B): sem leitura nova de etapas. */
  prazos: PrazosDoPagar
  hoje: DataISO
}

/**
 * Contas a pagar a fornecedores (T-89 C): lê os jobs, os custos gravados, os cadastros dos fornecedores e os pagamentos, e
 * entrega tudo pronto pelas regras de `contasAPagarDosJobs.ts`. Nenhuma regra fica aqui. Só coordenação e financeiro
 * chegam a esta tela (a RLS também nega a leitura aos outros).
 */
export function useContasAPagar() {
  const abertos = useJobsResumidos(false)
  const diaDeHoje = useHoje() as DataISO
  const liberados = useJobsResumidos(true, true, inicioDosLiberadosNoPagar(diaDeHoje))
  // As partes dos externos vêm da função do banco, em lotes de 100 jobs (financeiro não lê as etapas direto, T-125).
  const idsDosJobs = [...(abertos.data ?? []), ...(liberados.data ?? [])].map((j) => j.job.id)
  const partes = usePartesParaCustos(idsDosJobs, abertos.data !== undefined && liberados.data !== undefined)
  const pessoas = usePessoas()
  const clientes = useClientes()
  const externos = useExternos(true)
  const custos = useCustosGravados()
  const adiantados = useAdiantados()
  const pagosLidos = usePagosEmVigor()
  const aprovacoes = useAprovacoesDoPagamento()
  const feriados = useCalendario()

  const calculados = useMemo((): DadosDasContas | undefined => {
    const calendario = feriados.calendario
    if (
      !abertos.data ||
      !liberados.data ||
      !partes.data ||
      !pessoas.data ||
      !clientes.data ||
      !externos.data ||
      !custos.data ||
      !adiantados.data ||
      !pagosLidos.data ||
      !aprovacoes.data ||
      !calendario
    )
      return undefined

    const externosIds = new Set(pessoas.data.flatMap((p) => (p.tipo === 'EXT' ? [p.id] : [])))
    const nomes = new Map(pessoas.data.map((p) => [p.id, p.nome]))
    const regras = new Map<string, readonly RegraCobranca[]>(externos.data.map((e) => [e.id, e.regras]))
    const cadastro = new Map(externos.data.map((e) => [e.id, e]))
    const nomeDoCliente = new Map(clientes.data.map((c) => [c.id, c.nome]))

    const gravadosPorJob = new Map<string, LinhaDeCusto[]>()
    for (const c of custos.data) {
      const lista = gravadosPorJob.get(c.jobId) ?? []
      lista.push({
        parteId: c.parteId,
        destinoId: c.destinoId,
        profissionalId: c.profissionalId,
        fornecedorId: c.fornecedorId,
        valorManual: c.valorManual,
        valorFinal: c.valorFinal,
        pago: c.pagamentoId !== null && !c.pagamentoEstornado,
      })
      gravadosPorJob.set(c.jobId, lista)
    }

    // O prazo de cada parte vem da mesma função do banco que as partes dos custos (T-125); a chave é a do trabalho.
    const prazoDaParte = new Map<string, DataISO | null>()
    const versoes = new Map<string, string>()
    for (const lista of partes.data.partesPorJob.values())
      for (const p of lista) {
        prazoDaParte.set(`parte:${p.parteId}`, dataDoBanco(p.prazo))
        versoes.set(p.parteId, p.versao)
      }
    const doJobParaOFluxo = new Map<string, { prazo: DataISO | null; emStandBy: boolean }>()

    const marcadaEm = new Map([...aprovacoes.data].map(([parteId, a]) => [parteId, a.aprovadaEm]))
    const clientePorJob = new Map<string, string>()
    const comProblema: JobComProblema[] = []
    const jobs: JobParaAPagar[] = []
    for (const j of [...abertos.data, ...liberados.data]) {
      try {
        const fila = filaParaCustos(j, partes.data)
        clientePorJob.set(j.job.id, (j.clienteId && nomeDoCliente.get(j.clienteId)) || '—')
        doJobParaOFluxo.set(j.job.id, { prazo: dataDoBanco(j.job.prazo), emStandBy: j.semEtapas.emStandBy })
        jobs.push({
          id: j.job.id,
          numero: j.numero,
          rotulo: j.rotulo,
          ativo: j.job.cancelado_em === null,
          liberado: j.job.liberado_em !== null,
          total: j.total,
          prontoEm: j.prontoEm,
          aprovacoes: marcadaEm,
          versoes,
          entrada: {
            fila,
            itens: j.paraCusto,
            regras,
            gravados: gravadosPorJob.get(j.job.id) ?? [],
            adiantados: adiantados.data,
            hoje: diaDeHoje,
            externos: externosIds,
            nomes,
          },
        })
      } catch {
        comProblema.push({ id: j.job.id, rotulo: j.rotulo })
      }
    }

    const contas = montarContasAPagar({
      jobs,
      quandoPagarDe: (id) => cadastro.get(id)?.pagamento,
      hoje: diaDeHoje,
      calendario,
    })

    const jobDe = new Map(jobs.map((j) => [j.id, j]))
    const processoDe = new Map(contas.origens.map((o) => [o.chave, o.processo]))
    const servicos = pagosLidos.data.map(
      (c): ServicoPago => ({
        ...c,
        fornecedorNome: nomes.get(c.fornecedorId) ?? '—',
        jobRotulo: jobDe.get(c.jobId)?.rotulo ?? '—',
        processo: processoDoPago(processoDe.get(chaveDaOrigem(c)) ?? '—', c.adiantamento),
      }),
    )
    return {
      contas,
      pagos: pagos(servicos),
      pagamentos: pagamentosDosCustos(servicos),
      nomeDoFornecedor: (id) => nomes.get(id) ?? '—',
      pagamentoDoFornecedor: (id) => cadastro.get(id)?.pagamento,
      formaDoFornecedor: (id) => cadastro.get(id)?.formaPagamento ?? null,
      clienteDoJob: (id) => clientePorJob.get(id) ?? '—',
      comProblema: [...comProblema, ...contas.comProblema],
      jobsLidos: new Set(jobs.map((j) => j.id).filter((id) => !contas.comProblema.some((p) => p.id === id))),
      prazos: {
        prazoDaParte: (chave) => prazoDaParte.get(chave) ?? null,
        doJob: (id) => doJobParaOFluxo.get(id),
      },
      hoje: diaDeHoje,
    }
  }, [
    abertos.data,
    liberados.data,
    partes.data,
    pessoas.data,
    clientes.data,
    externos.data,
    custos.data,
    adiantados.data,
    pagosLidos.data,
    aprovacoes.data,
    feriados.calendario,
    diaDeHoje,
  ])

  // Quando o conjunto de jobs muda (alguém aprova ou libera um job), as partes dos jobs novos ainda estão sendo lidas: as
  // antigas não servem para eles (o custo sairia incompleto). Enquanto isso fica na tela o último resultado completo: a
  // janela de pagamento ou de estorno aberta não é desmontada e o que foi digitado não se perde.
  const anteriores = useRef<DadosDasContas | undefined>(undefined)
  if (calculados) anteriores.current = calculados
  const dados = calculados ?? anteriores.current

  const consultas = [
    abertos,
    liberados,
    partes,
    pessoas,
    clientes,
    externos,
    custos,
    adiantados,
    pagosLidos,
    aprovacoes,
  ]
  return {
    dados,
    // Só a primeira leitura mostra "Carregando"; as seguintes atualizam por baixo, mantendo a tela.
    carregando: (!anteriores.current && consultas.some((c) => c.isLoading)) || !feriados.pronto,
    /** Releitura em andamento: `dados` continua com a resposta anterior até a nova chegar. */
    atualizando: consultas.some((c) => c.isFetching),
    erro: consultas.find((c) => c.error)?.error ?? feriados.erro,
  }
}
