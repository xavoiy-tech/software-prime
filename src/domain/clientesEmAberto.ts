// "Em aberto" da lista de clientes (T-91; docs/07; protótipo vCli): quanto cada cliente ainda deve,
// somando o saldo dos jobs dele, tudo em reais (T-140). Puro: valor em centavos junto da moeda.
// O saldo é o do financeiro (`saldoDoJob`) e a soma também (`somaEmReais`).

import { type Centavos, somarValores, type Valor } from './dinheiro'
import { saldoDoJob, somaEmReais } from './financeiro'
import { formatarDinheiro } from './formato'

export interface JobEmAberto {
  clienteId: string
  /** Sem cancelamento e sem aprovação desfeita. Job ainda em produção (não liberado) é ativo e conta. */
  ativo: boolean
  total: Valor
  /** Só os recebimentos em vigor: o estornado não entra na lista. */
  recebimentos: readonly Valor[]
}

export interface EmAbertoDoCliente {
  /** Soma do saldo dos jobs ativos, em reais. */
  emAberto: Centavos
  /** Jobs ativos com dado errado, que ficaram fora da soma. */
  comErro: number
}

/** Saldo do job; nulo quando o dado está errado (ex.: total ou pagamento fora do real). */
function saldoConferido(job: JobEmAberto): Valor | null {
  try {
    somarValores([job.total], 'BRL') // total quebrado (não inteiro) ou fora do real também é dado errado
    return { centavos: saldoDoJob({ ativo: job.ativo, total: job.total, pagamentos: job.recebimentos }), moeda: 'BRL' }
  } catch {
    return null
  }
}

/**
 * Em aberto por cliente: soma o saldo dos jobs ativos. Pagamento a mais num job não abate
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
    [...porCliente].map(([id, { saldos, comErro }]) => [id, { emAberto: somaEmReais(saldos), comErro }] as const),
  )
}

/** Texto da coluna: "R$ 600,00"; nada em aberto (ou cliente sem jobs) → "R$ 0,00". */
export function textoEmAberto(emAberto: Centavos | undefined): string {
  return formatarDinheiro(emAberto ?? 0, 'BRL')
}
