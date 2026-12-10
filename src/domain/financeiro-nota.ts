// Nota, invoice e agrupamentos do financeiro (T-49 R8; docs/07). Funções puras, sem tela e sem banco.
// O rótulo do serviço (`rotSv` do protótipo) chega pronto de quem chama: ele é da Fase 2.

import { type MesISO, mesDe } from './calendario'
import type { DataISO } from './diasUteis'
import type { Centavos, Valor } from './dinheiro'
import { somaEmReais } from './financeiro'

/** Um trajeto de idiomas. `destino` nulo = serviço de um idioma só (ex.: revisão, transcrição). */
export interface TrajetoNota {
  origem: string
  destino: string | null
}

/** Item de serviço de um job, como entra na descrição da nota. */
export interface ItemDescricaoNota {
  /** Rótulo pronto do serviço (ex.: "Tradução Juramentada"). */
  rotuloServico: string
  /** Quantidade de documentos; 0 = não contados (a frase omite "de N documento"). */
  documentos: number
  /** Versão dupla traz dois trajetos (ida e volta). */
  trajetos: readonly TrajetoNota[]
}

export interface JobDescricaoNota {
  /** Número do job como aparece na nota (ex.: "J-120"). */
  rotulo: string
  pedidoCompra: string | null
}

function textoItem(item: ItemDescricaoNota): string {
  const documentos = item.documentos > 0 ? ` de ${item.documentos} documento${item.documentos > 1 ? 's' : ''}` : ''
  const trajetos = item.trajetos
    .map((t) => (t.destino === null ? t.origem : `do ${t.origem.toLowerCase()} para o ${t.destino.toLowerCase()}`))
    .join(' e ')
  return `${item.rotuloServico}${documentos}${trajetos ? ` ${trajetos}` : ''}`
}

/**
 * R8. Descrição sugerida da nota: itens (sem repetir) separados por "; ", depois " – Job(s) A, B" e, se algum
 * job tem pedido de compra, " – Pedido de compra X, Y" (sem repetir).
 * Serviço de um idioma só usa o idioma de origem como vem (como o protótipo, ex.: "Revisão de 2 documentos Inglês").
 */
export function descricaoNota(itens: readonly ItemDescricaoNota[], jobs: readonly JobDescricaoNota[]): string {
  const frases = [...new Set(itens.map(textoItem))].join('; ')
  const jobsTxt = ` – Job${jobs.length > 1 ? 's' : ''} ${jobs.map((j) => j.rotulo).join(', ')}`
  const pedidos = [...new Set(jobs.map((j) => j.pedidoCompra).filter((p): p is string => !!p))]
  const pedidosTxt = pedidos.length > 0 ? ` – Pedido de compra ${pedidos.join(', ')}` : ''
  return `${frases}${jobsTxt}${pedidosTxt}`
}

export interface JobParaNotaMensal {
  id: string
  clienteId: string
  modo: 'antecipado' | 'nota' | 'mensal'
  liberadoEm: DataISO | null
  /** Saldo a faturar (em reais). */
  saldo: Valor
}

export interface GrupoNotaMensal<J extends JobParaNotaMensal = JobParaNotaMensal> {
  clienteId: string
  /** Mês da liberação; nulo = "sem data". */
  mes: MesISO | null
  jobs: J[]
  /** Soma do saldo dos jobs do grupo. */
  saldoTotal: Centavos
}

/**
 * R8. Nota mensal: jobs "mensal" agrupados por cliente + mês da liberação (sem liberação: mês nulo, "sem data"),
 * somando o saldo. Os demais ficam em `porJob`. A ordem é a de entrada.
 */
export function agruparNotaMensal<J extends JobParaNotaMensal>(
  jobs: readonly J[],
): { mensais: GrupoNotaMensal<J>[]; porJob: J[] } {
  const grupos = new Map<string, GrupoNotaMensal<J>>()
  const porJob: J[] = []
  for (const job of jobs) {
    if (job.modo !== 'mensal') {
      porJob.push(job)
      continue
    }
    const mes = job.liberadoEm ? mesDe(job.liberadoEm) : null
    const chave = `${job.clienteId}|${mes ?? ''}`
    let grupo = grupos.get(chave)
    if (!grupo) {
      grupo = { clienteId: job.clienteId, mes, jobs: [], saldoTotal: 0 }
      grupos.set(chave, grupo)
    }
    grupo.jobs.push(job)
  }
  const mensais = [...grupos.values()]
  for (const g of mensais) g.saldoTotal = somaEmReais(g.jobs.map((j) => j.saldo))
  return { mensais, porJob }
}

export interface JobAReceber {
  id: string
  clienteId: string
  /** Identificador da nota ou invoice; nulo = job sem nota (fica sozinho). */
  notaId: string | null
  /** Vencimento do job (da nota; sem nota, o calculado, ver `vencimentoDoJob`). */
  vencimento: DataISO | null
  saldo: Valor
}

export interface GrupoAReceber<J extends JobAReceber = JobAReceber> {
  clienteId: string
  notaId: string | null
  /** Vencimento do primeiro job do grupo (como o protótipo). */
  vencimento: DataISO | null
  jobs: J[]
  /** Soma do saldo dos jobs do grupo. */
  saldoTotal: Centavos
}

/**
 * R8. "A receber": agrupa por cliente + nota (job sem nota fica sozinho) e ordena por vencimento crescente;
 * grupo sem vencimento vem primeiro (como o protótipo, que ordena o texto vazio antes) e empates mantêm a ordem de entrada.
 */
export function agruparAReceber<J extends JobAReceber>(jobs: readonly J[]): GrupoAReceber<J>[] {
  const grupos = new Map<string, GrupoAReceber<J>>()
  for (const job of jobs) {
    const chave = `${job.clienteId}|${job.notaId ?? job.id}`
    let grupo = grupos.get(chave)
    if (!grupo) {
      grupo = {
        clienteId: job.clienteId,
        notaId: job.notaId,
        vencimento: job.vencimento,
        jobs: [],
        saldoTotal: 0,
      }
      grupos.set(chave, grupo)
    }
    grupo.jobs.push(job)
  }
  const lista = [...grupos.values()]
  for (const g of lista) g.saldoTotal = somaEmReais(g.jobs.map((j) => j.saldo))
  return lista.sort((a, b) => (a.vencimento ?? '').localeCompare(b.vencimento ?? ''))
}

/** R8. "invoice" quando o documento fiscal do cliente é invoice ou a condição legada é "fatura"; senão "nota". */
export function rotuloDocumento(documentoFiscal: string | null, modoLegado: string | null): 'nota' | 'invoice' {
  return documentoFiscal === 'invoice' || modoLegado === 'fatura' ? 'invoice' : 'nota'
}

export type TipoPendencia = 'pc' | 'dados' | 'aprov' | 'outro'

const TEXTO_PENDENCIA: Record<Exclude<TipoPendencia, 'outro'>, string> = {
  pc: 'Aguardando pedido de compra',
  dados: 'Aguardando dados do cliente (CNPJ, razão social, endereço…)',
  aprov: 'Aguardando aprovação da medição/valor pelo cliente',
}

/** R8. Texto completo da pendência de faturamento; "outro" sem texto vira "Pendência". */
export function textoPendencia(tipo: TipoPendencia, texto?: string | null): string {
  const extra = texto?.trim() ?? ''
  if (tipo === 'outro') return extra || 'Pendência'
  return extra ? `${TEXTO_PENDENCIA[tipo]} — ${extra}` : TEXTO_PENDENCIA[tipo]
}

/** R8. Rótulo curto da pendência (para a etiqueta): o texto sem o que vem entre parênteses. */
export function rotuloCurtoPendencia(tipo: TipoPendencia, texto?: string | null): string {
  if (tipo === 'outro') return texto?.trim() || 'Pendência'
  return TEXTO_PENDENCIA[tipo].split(' (')[0]
}

/**
 * R8. Forma de pagamento sugerida ao registrar: sempre Transferência/Pix (tudo em reais, T-140; Provisório P-23).
 * Devolve o CÓDIGO de `formas_pagamento` (é o que `registrar_recebimentos` recebe), não o nome. Wire/Swift continua
 * na lista de formas, mas não é mais sugerida por moeda (docs/12 §5 bug 19 não tem mais objeto).
 */
export function formaPagamentoPadrao(): string {
  return 'transferencia_pix'
}
