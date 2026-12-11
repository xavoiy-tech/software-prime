// "Em aberto" da lista de clientes (T-91; docs/07; protótipo vCli): quanto cada cliente ainda deve,
// somando o saldo dos jobs dele, tudo em reais (T-140). Puro: valor em centavos junto da moeda.
// O saldo é o do financeiro (`saldoDoJob`) e a soma também (`somaEmReais`).

import { type Centavos, deNumericBanco, moedaDoBanco, somarValores, type Valor } from './dinheiro'
import { saldoDoJob, somaEmReais } from './financeiro'
import { formatarDinheiro } from './formato'

export interface JobEmAberto {
  clienteId: string
  /** Sem cancelamento e sem aprovação desfeita. Job ainda em produção (não liberado) é ativo e conta. */
  ativo: boolean
  total: Valor
  /** Só os recebimentos em vigor: o estornado não entra na lista. */
  recebimentos: readonly Valor[]
  /** Valor ou recebimento ilegível na leitura: o job fica fora da soma e é contado em `comErro`. */
  dadoInvalido?: boolean
}

export interface EmAbertoDoCliente {
  /** Soma do saldo dos jobs ativos, em reais. */
  emAberto: Centavos
  /** Jobs ativos com dado errado, que ficaram fora da soma. */
  comErro: number
}

/** Saldo do job; nulo quando o dado está errado (ex.: total ou pagamento fora do real). */
function saldoConferido(job: JobEmAberto): Valor | null {
  if (job.dadoInvalido) return null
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

/** O job como a leitura leve o traz (T-151): valor e moeda da cópia congelada na aprovação, ainda em texto do banco. */
export interface LinhaJobEmAberto {
  id: string
  clienteId: string | null
  valor: string | null
  moeda: string | null
  /** Job cancelado ou com a aprovação desfeita não conta (o banco devolve a coluna; a regra é daqui). */
  canceladoEm: string | null
  aprovacaoDesfeitaEm: string | null
}

/** Recebimento como a leitura leve o traz: só o que a soma precisa. O estornado não entra na soma. */
export interface LinhaRecebimentoEmAberto {
  jobId: string
  valor: string | number
  moeda: string
  estornadoEm: string | null
}

/**
 * Monta os jobs para `emAbertoPorCliente` a partir das duas leituras leves (jobs; recebimentos). Fica de fora o job
 * cancelado ou com a aprovação desfeita, e o recebimento estornado não abate nada. Mesma seleção da lista do financeiro: job sem valor gravado ou sem cliente fica de fora (não há o que cobrar do
 * cliente). Job com valor, moeda ou recebimento ilegível (inclusive fora do real) entra marcado como dado inválido:
 * não derruba a lista, aparece como "conferir job".
 */
export function jobsEmAbertoDasLeituras(
  jobs: readonly LinhaJobEmAberto[],
  recebimentos: readonly LinhaRecebimentoEmAberto[],
): JobEmAberto[] {
  const porJob = new Map<string, LinhaRecebimentoEmAberto[]>()
  for (const r of recebimentos) {
    if (r.estornadoEm !== null) continue
    const lista = porJob.get(r.jobId) ?? []
    lista.push(r)
    porJob.set(r.jobId, lista)
  }
  return jobs.flatMap((j): JobEmAberto[] => {
    if (j.canceladoEm !== null || j.aprovacaoDesfeitaEm !== null) return []
    if (j.clienteId === null || j.valor === null || j.moeda === null) return []
    try {
      const centavos = deNumericBanco(j.valor, 2)
      if (centavos === null) return []
      return [
        {
          clienteId: j.clienteId,
          ativo: true,
          total: { centavos, moeda: moedaDoBanco(j.moeda) },
          recebimentos: (porJob.get(j.id) ?? []).map((r) => ({
            centavos: deNumericBanco(r.valor, 2) ?? 0,
            moeda: moedaDoBanco(r.moeda),
          })),
        },
      ]
    } catch {
      return [
        {
          clienteId: j.clienteId,
          ativo: true,
          total: { centavos: 0, moeda: 'BRL' },
          recebimentos: [],
          dadoInvalido: true,
        },
      ]
    }
  })
}

/** Texto da coluna: "R$ 600,00"; nada em aberto (ou cliente sem jobs) → "R$ 0,00". */
export function textoEmAberto(emAberto: Centavos | undefined): string {
  return formatarDinheiro(emAberto ?? 0, 'BRL')
}
