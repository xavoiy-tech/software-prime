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
// O que as telas mostram (parte C): botão de marcar, botão de liberar e botão de reabrir, num lugar só.

/**
 * Onde a tela só lê o job, sem as etapas (aba Orçamentos, avisos): o banco apaga `pronto_em` quando volta a haver
 * serviço aberto (R11), então "marcado" já quer dizer "tudo concluído".
 */
export interface JobResumidoParaLiberar {
  prontoMarcado: boolean
  liberado: boolean
  cancelado: boolean
  /** De `aguardandoDocumentoFinal`, recalculado com o estado de agora (não com a foto do aviso). */
  aguardandoDocumentoFinal: boolean
  consultorDoOrcamentoId: string | null
}

/** O job está disponível para liberar, olhando só o resumo (R4, R6, R11). */
export function disponivelNoResumo(j: JobResumidoParaLiberar): boolean {
  return jobDisponivelParaLiberar({ ...j, todasConcluidas: j.prontoMarcado, desfeito: false })
}

/** R5 com D1: quem vê o botão "Marcar como liberado" num job só lido em resumo. */
export function podeLiberarNoResumo(e: {
  perfil: Perfil | null
  pessoaId: string | null
  job: JobResumidoParaLiberar
}): boolean {
  return podeLiberar({
    perfil: e.perfil,
    disponivel: disponivelNoResumo(e.job),
    daCoordenadora: ehJobDaCoordenadora({ consultorDoOrcamentoId: e.job.consultorDoOrcamentoId, pessoaId: e.pessoaId }),
  })
}

/** O job com as etapas, como as telas de jobs o têm. */
export interface JobParaLiberacao extends JobResumidoParaLiberar {
  /** De `statusSemStandBy`. */
  statusSemStandBy: StatusJob
  /** Há etapa viva (o botão se chama "Disponível para liberar"); sem etapas, "Realizado". */
  temEtapasVivas: boolean
  todasConcluidas: boolean
}

export function jobParaLiberacao(
  job: JobParaAndamento,
  extras: { aguardandoDocumentoFinal: boolean; consultorDoOrcamentoId: string | null },
): JobParaLiberacao {
  const vivas = job.etapas.filter((e) => !e.removida)
  return {
    statusSemStandBy: statusSemStandBy(job),
    temEtapasVivas: vivas.length > 0,
    todasConcluidas: todasAsEtapasConcluidas(job.etapas),
    prontoMarcado: job.prontoMarcado,
    liberado: job.liberado,
    cancelado: job.cancelado,
    ...extras,
  }
}

export interface AcoesDaLiberacao {
  /** Rótulo do botão da coordenação; nulo = sem botão. */
  marcar: 'Disponível para liberar' | 'Realizado' | null
  /** Coordenação já clicou e o job espera o comercial (R4). */
  disponivel: boolean
  /** Botão "Marcar como liberado". */
  liberar: boolean
  /** Botão "Reabrir job". */
  reabrir: boolean
}

/** Tudo o que a pessoa pode fazer com o job agora. O banco confere as mesmas condições por dentro. */
export function acoesDaLiberacao(e: {
  perfil: Perfil | null
  pessoaId: string | null
  job: JobParaLiberacao
}): AcoesDaLiberacao {
  const { job, perfil } = e
  const daCoordenadora = ehJobDaCoordenadora({
    consultorDoOrcamentoId: job.consultorDoOrcamentoId,
    pessoaId: e.pessoaId,
  })
  const disponivel = jobDisponivelParaLiberar({ ...job, desfeito: false })
  const marcavel = podeMarcarDisponivel({
    perfil,
    status: job.statusSemStandBy,
    prontoMarcado: job.prontoMarcado,
    liberado: job.liberado,
    cancelado: job.cancelado,
    desfeito: false,
  })
  return {
    marcar: marcavel ? rotuloDoBotaoPronto(job.temEtapasVivas) : null,
    disponivel,
    liberar: podeLiberar({ perfil, disponivel, daCoordenadora }),
    reabrir: podeReabrir({
      perfil,
      liberado: job.liberado,
      cancelado: job.cancelado,
      desfeito: false,
      daCoordenadora,
    }),
  }
}

/**
 * As mesmas ações para quem só lê o job em resumo, sem etapas (T-125, parte C: comercial e financeiro já não leem
 * etapas, e o resumo do job passa a ler assim para todo perfil). `marcar` é nulo: o botão "Disponível para liberar" /
 * "Realizado" é da coordenação e fica na janela do job, que lê as etapas. Para os outros três campos o resultado é o de
 * `acoesDaLiberacao`, pois "pronto marcado" já quer dizer "tudo concluído" (R11); o "Reabrir job" do comercial não pode
 * se perder.
 */
export function acoesDaLiberacaoNoResumo(e: {
  perfil: Perfil | null
  pessoaId: string | null
  job: JobResumidoParaLiberar
}): AcoesDaLiberacao {
  const { job, perfil } = e
  const daCoordenadora = ehJobDaCoordenadora({
    consultorDoOrcamentoId: job.consultorDoOrcamentoId,
    pessoaId: e.pessoaId,
  })
  const disponivel = disponivelNoResumo(job)
  return {
    marcar: null,
    disponivel,
    liberar: podeLiberar({ perfil, disponivel, daCoordenadora }),
    reabrir: podeReabrir({
      perfil,
      liberado: job.liberado,
      cancelado: job.cancelado,
      desfeito: false,
      daCoordenadora,
    }),
  }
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
