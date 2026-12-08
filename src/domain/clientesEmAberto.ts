// "Em aberto" da lista de clientes (T-91; docs/07; protótipo vCli): quanto cada cliente ainda deve,
// somando o saldo dos jobs dele, separado por moeda. Puro: valor em centavos junto da moeda.
// O saldo é o do financeiro (`saldoDoJob`) e as somas também (`somarPorMoeda`, `formatarSomas`).

import { ehMoeda, somarValores, type Valor } from './dinheiro'
import { formatarSomas, type SomasPorMoeda, saldoDoJob, somarPorMoeda } from './financeiro'

export interface JobEmAberto {
  clienteId: string
  /** Sem cancelamento e sem aprovação desfeita. Job ainda em produção (não liberado) é ativo e conta. */
  ativo: boolean
  total: Valor
  /** Só os recebimentos em vigor: o estornado não entra na lista. */
  recebimentos: readonly Valor[]
}

export interface EmAbertoDoCliente {
  somas: SomasPorMoeda
  /** Jobs ativos com dado errado, que ficaram fora da soma. */
  comErro: number
}

/** Saldo do job com a moeda; nulo quando o dado está errado (ex.: pagamento em outra moeda). */
function saldoConferido(job: JobEmAberto): Valor | null {
  const { moeda } = job.total
  if (!ehMoeda(moeda)) return null
  try {
    somarValores([job.total], moeda) // total quebrado (não inteiro) também é dado errado
    return { centavos: saldoDoJob({ ativo: job.ativo, total: job.total, pagamentos: job.recebimentos }), moeda }
  } catch {
    return null
  }
}

/**
 * Em aberto por cliente: soma, por moeda, o saldo dos jobs ativos. Pagamento a mais num job não abate
 * os outros. Um job com dado errado não derruba a lista: fica fora da soma e é contado em `comErro`.
 * Cliente sem nenhum job não aparece no mapa (`textoEmAberto` mostra "R$ 0,00").
 */
export function emAbertoPorCliente(jobs: readonly JobEmAberto[]): Map<string, EmAbertoDoCliente> {
  const porCliente = new Map<string, { saldos: Valor[]; comErro: number }>()
  for (const job of jobs) {
    const cliente = porCliente.get(job.clienteId) ?? { saldos: [], comErro: 0 }
    porCliente.set(job.clienteId, cliente)
    if (!job.ativo) continue
    const saldo = saldoConferido(job)
    if (saldo) cliente.saldos.push(saldo)
    else cliente.comErro += 1
  }
  return new Map(
    [...porCliente].map(([id, { saldos, comErro }]) => [id, { somas: somarPorMoeda(saldos), comErro }] as const),
  )
}

/** Texto da coluna: "R$ 600,00 · US$ 50,00"; nada em aberto (ou cliente sem jobs) → "R$ 0,00". */
export function textoEmAberto(somas: SomasPorMoeda | undefined): string {
  return formatarSomas(somas ?? somarPorMoeda([]))
}
