/**
 * Liberação do job ao cliente (T-84, parte A). docs/05 "Liberação ao cliente"; docs/03; protótipo `prontoCel` l. 593,
 * `lpronto` l. 1676, `libCli` l. 690 e 1679, `reabre` l. 1818.
 *
 * Caminho: a coordenação marca "Disponível para liberar" (ou "Realizado", em job sem etapas), o comercial marca como
 * liberado, e o job liberado pode ser reaberto. Funções puras: o banco (parte B) confere as mesmas condições.
 *
 * Não se reproduz o "Salvar e liberar" do protótipo, que pulava o comercial (docs/12 §3 #9).
 *
 * Provisórios (perguntas abertas da T-84): D1 (quais são os jobs "da coordenadora") e D3 (quem reabre).
 */

import {
  type EtapaParaAndamento,
  etapaConcluida,
  type JobParaAndamento,
  type StatusJob,
  statusDoJob,
} from '../andamento'
import type { DocumentoFiscal } from '../clientes'
import type { Perfil } from '../equipe'
import type { CondicaoCobranca } from '../financeiro'

// ---------------------------------------------------------------------------
// "Disponível para liberar" / "Realizado" (R1 a R3)

export const PERFIS_DO_DISPONIVEL: readonly Perfil[] = ['coordenacao']

/**
 * O status do trabalho em si, sem olhar o stand by: job parado também pode ser marcado e liberado (D4). É o `status`
 * que `podeMarcarDisponivel` espera.
 */
export function statusSemStandBy(job: JobParaAndamento): StatusJob {
  return statusDoJob({ ...job, emStandBy: false })
}

/** Nenhuma etapa por fazer. Job sem etapas (interpretação, apostilamento) não tem nada pendente. */
export function todasAsEtapasConcluidas(etapas: readonly EtapaParaAndamento[]): boolean {
  return etapas.filter((e) => !e.removida).every(etapaConcluida)
}

export interface EntradaDoDisponivel {
  perfil: Perfil | null
  /** De `statusSemStandBy`. */
  status: StatusJob
  /** `jobs.pronto_em` preenchido. */
  prontoMarcado: boolean
  liberado: boolean
  cancelado: boolean
  /** Aprovação desfeita. */
  desfeito: boolean
}

export function podeMarcarDisponivel(e: EntradaDoDisponivel): boolean {
  if (e.perfil === null || !PERFIS_DO_DISPONIVEL.includes(e.perfil)) return false
  if (e.prontoMarcado || e.liberado || e.cancelado || e.desfeito) return false
  return e.status.tipo === 'pronto' || e.status.tipo === 'sem_etapas'
}

/** O botão é o mesmo; em job sem etapas ele se chama "Realizado" (R3, D5). */
export function rotuloDoBotaoPronto(temEtapasVivas: boolean): 'Disponível para liberar' | 'Realizado' {
  return temEtapasVivas ? 'Disponível para liberar' : 'Realizado'
}

// ---------------------------------------------------------------------------
// Liberar ao cliente (R4 a R7)

export interface EntradaDaDisponibilidade {
  prontoMarcado: boolean
  /** De `todasAsEtapasConcluidas`: etapa reaberta ou acrescentada depois do clique desfaz o "disponível" (R11). */
  todasConcluidas: boolean
  liberado: boolean
  cancelado: boolean
  desfeito: boolean
  /** De `aguardandoDocumentoFinal` (resumo.ts): orçamento prévio sem o documento final não é liberado (R6). */
  aguardandoDocumentoFinal: boolean
}

export function jobDisponivelParaLiberar(e: EntradaDaDisponibilidade): boolean {
  if (e.liberado || e.cancelado || e.desfeito || e.aguardandoDocumentoFinal) return false
  return e.prontoMarcado && e.todasConcluidas
}

/** D1 (provisório): é da coordenadora o job do orçamento em que ela é a consultora. Trocar só aqui e no banco. */
export function ehJobDaCoordenadora(e: { consultorDoOrcamentoId: string | null; pessoaId: string | null }): boolean {
  return e.pessoaId !== null && e.consultorDoOrcamentoId === e.pessoaId
}

/** R5: o comercial libera o que está disponível; a coordenação, só os jobs dos clientes dela. */
export function podeLiberar(e: { perfil: Perfil | null; disponivel: boolean; daCoordenadora: boolean }): boolean {
  if (!e.disponivel) return false
  if (e.perfil === 'comercial') return true
  return e.perfil === 'coordenacao' && e.daCoordenadora
}

// ---------------------------------------------------------------------------
// Reabrir (R10)

/** D3 (provisório): reabre a coordenação (é quem edita jobs) e quem pode liberar aquele job. */
export function podeReabrir(e: {
  perfil: Perfil | null
  liberado: boolean
  cancelado: boolean
  desfeito: boolean
  daCoordenadora: boolean
}): boolean {
  if (!e.liberado || e.cancelado || e.desfeito) return false
  return (
    e.perfil === 'coordenacao' || podeLiberar({ perfil: e.perfil, disponivel: true, daCoordenadora: e.daCoordenadora })
  )
}

// ---------------------------------------------------------------------------
// Quem chama cada função do banco (parte B). A coordenação só libera os jobs dela: o banco confere por dentro.

export const PERFIS_DA_LIBERACAO: Readonly<
  Record<'marcar_disponivel_para_liberar' | 'liberar_job' | 'reabrir_job', readonly Perfil[]>
> = {
  marcar_disponivel_para_liberar: PERFIS_DO_DISPONIVEL,
  liberar_job: ['coordenacao', 'comercial'],
  reabrir_job: ['coordenacao', 'comercial'],
}

// ---------------------------------------------------------------------------
// Aviso ao comercial na liberação (R9)

export const AVISOS_DA_LIBERACAO = {
  notaFiscal: 'Liberado ao cliente: emitir nota fiscal',
  invoice: 'Liberado ao cliente: emitir invoice',
  notaDoMes: 'Liberado ao cliente: entra na nota do mês',
} as const

export interface EntradaDoAviso {
  modo: CondicaoCobranca['modo']
  documentoFiscal: DocumentoFiscal
  clientePessoaFisica: boolean
  valorCentavos: number
  notaEmitida: boolean
}

/**
 * Sem aviso: pessoa física, "sem emissão", pagamento antecipado (a nota sai quando o dinheiro entra, T-87), valor
 * zero ou nota já emitida.
 */
export function avisoNaLiberacao(e: EntradaDoAviso): { texto: string } | null {
  if (e.clientePessoaFisica || e.documentoFiscal === 'sem') return null
  if (e.modo === 'antecipado' || e.valorCentavos <= 0 || e.notaEmitida) return null
  if (e.modo === 'mensal') return { texto: AVISOS_DA_LIBERACAO.notaDoMes }
  return { texto: e.documentoFiscal === 'invoice' ? AVISOS_DA_LIBERACAO.invoice : AVISOS_DA_LIBERACAO.notaFiscal }
}
