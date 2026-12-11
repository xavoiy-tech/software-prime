/**
 * Cancelar o job (T-77, parte A). docs/05 (cancelar), docs/03 (quem cancela); protótipo `cancelar` l. 1804 (dois
 * cliques, `status = 'cancelado'`, sem motivo, nada se apaga). Rodada 4 da Fernanda (11/12/2026): ver a spec.
 *
 * Funções puras, sem banco e sem tela: o banco (`cancelar_job`) confere os mesmos fatos e grava.
 *
 * Regras (gestao/tarefas/T-77.md):
 * - R1. Quem cancela: o comercial; a coordenação também, provisório (ambiguidade G da T-35). Um só ponto: trocar a
 *   lista abaixo (e nada mais) muda o cancelamento na tela e no teste de permissão do banco.
 * - R2. Só job ativo: recusa o desfeito, o já cancelado e o já liberado.
 * - R3. Nada se apaga; o motivo é opcional.
 * - R5. Tradutor de fora que já fez parte: a coordenação decide caso a caso. O cancelamento não cria nem apaga custo
 *   e não paga nada; a janela só lista quem é.
 * - R6. Cancelado depois de pago: cancela, e o dinheiro recebido fica visível como "a devolver" (não bloqueia).
 * Dinheiro em centavos inteiros, moeda junto (regra 3 do AGENTS.md).
 */

import { type Centavos, somarValores, type Valor } from '../dinheiro'
import type { Perfil } from '../equipe'
import { type Estornavel, emVigor } from '../estorno'
import { formatarDinheiro } from '../formato'

// ---------------------------------------------------------------------------
// Quem cancela (R1) e em que estado (R2)

/** Provisório (T-77 R1; T-35, 4ª rodada, pergunta 13 e ambiguidade G): o comercial; a coordenação também. */
export const PERFIS_DO_CANCELAMENTO: readonly Perfil[] = ['comercial', 'coordenacao']

/** Frases iguais às das outras funções do job (`liberar_job`, `desfazer_aprovacao`). */
export const MSG_JOB_DESFEITO_NO_CANCELAMENTO = 'Este job não está mais ativo.'
export const MSG_JOB_JA_CANCELADO = 'Este job foi cancelado.'
export const MSG_JOB_JA_LIBERADO = 'Este job já foi liberado ao cliente.'

export interface EntradaDoCancelamento {
  perfil: Perfil | null
  /** Aprovação desfeita (`aprovacao_desfeita_em`). */
  desfeito: boolean
  /** `cancelado_em` preenchido. */
  cancelado: boolean
  /** `liberado_em` preenchido: já foi entregue ao cliente. */
  liberado: boolean
}

export function perfilPodeCancelar(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DO_CANCELAMENTO.includes(perfil)
}

/**
 * Por que o estado do job não deixa cancelar; nulo = pode. Não olha o perfil. A ordem é a do banco: desfeito, cancelado,
 * liberado.
 */
export function recusaDoEstadoNoCancelamento(
  e: Pick<EntradaDoCancelamento, 'desfeito' | 'cancelado' | 'liberado'>,
): string | null {
  if (e.desfeito) return MSG_JOB_DESFEITO_NO_CANCELAMENTO
  if (e.cancelado) return MSG_JOB_JA_CANCELADO
  if (e.liberado) return MSG_JOB_JA_LIBERADO
  return null
}

/** O botão "Cancelar job" aparece (perfil certo e job ativo). A garantia é o banco. */
export function podeCancelar(e: EntradaDoCancelamento): boolean {
  return perfilPodeCancelar(e.perfil) && recusaDoEstadoNoCancelamento(e) === null
}

/** O motivo é opcional (T-60, pergunta 1; provisório). Em branco vira nulo, como o banco grava. */
export function motivoDoCancelamento(texto: string | null | undefined): string | null {
  const limpo = (texto ?? '').trim()
  return limpo === '' ? null : limpo
}

// ---------------------------------------------------------------------------
// "A devolver" (R6)

export interface RecebimentoParaDevolver extends Estornavel {
  valor: Valor
}

export interface JobParaDevolver {
  cancelado: boolean
  recebimentos: readonly RecebimentoParaDevolver[]
}

/**
 * Quanto o job cancelado já recebeu e fica "a devolver": a soma dos recebimentos em vigor (o estornado não conta).
 * Job que não está cancelado devolve zero: o que ele recebeu é dele. Cancelado sem recebimento também é zero.
 */
export function aDevolverDoJob(job: JobParaDevolver, moeda: Valor['moeda'] = 'BRL'): Centavos {
  if (!job.cancelado) return 0
  return somarValores(
    job.recebimentos.filter(emVigor).map((r) => r.valor),
    moeda,
  ).centavos
}

/** O job cancelado aparece no financeiro como "A devolver" só se tem dinheiro em vigor para devolver. */
export function situacaoDoCancelado(job: JobParaDevolver): 'A devolver' | null {
  return aDevolverDoJob(job) > 0 ? 'A devolver' : null
}

/** O total "A devolver" das listas do financeiro: a soma do que cada job cancelado recebeu e não foi estornado. */
export function totalADevolver(jobs: readonly JobParaDevolver[]): Centavos {
  return jobs.reduce((total, j) => total + aDevolverDoJob(j), 0)
}

export interface JobCanceladoParaAListar {
  id: string
  /** "21465_34395": o número do pedido, como aparece na nota. */
  rotulo: string
  /** `jobs.cancelado_em`. */
  canceladoEm: string
  /** O que o job cancelado recebeu e não foi estornado, em centavos (`aDevolverDoJob`). */
  aDevolver: Centavos
}

/**
 * A lista "A devolver" do financeiro (T-77 C2; muda o P-27 da T-83): só o job cancelado com dinheiro em vigor, o
 * cancelado há menos tempo primeiro, e o total próprio. Esse total nunca entra em "A receber", "A faturar", margem,
 * realizado nem previsão: quem soma essas coisas continua não lendo o cancelado. Cancelado sem recebimento (ou com o
 * recebimento já estornado, que é como a devolução se registra) sai da lista.
 */
export function listaADevolver<J extends JobCanceladoParaAListar>(
  jobs: readonly J[],
): {
  jobs: J[]
  total: Centavos
} {
  const comValor = jobs
    .filter((j) => j.aDevolver > 0)
    .sort((a, b) => b.canceladoEm.localeCompare(a.canceladoEm) || a.rotulo.localeCompare(b.rotulo, 'pt-BR'))
  return { jobs: comValor, total: comValor.reduce((soma, j) => soma + j.aDevolver, 0) }
}

// ---------------------------------------------------------------------------
// Tradutor de fora que já fez parte (R5)

export interface ParteParaCancelar {
  executorId: string | null
  executorNome: string
  /** `pessoas.tipo = 'EXT'`. */
  executorExterno: boolean
  iniciadaEm: string | null
  concluidaEm: string | null
  /** A etapa da parte foi tirada (`removida_em`): não conta. */
  etapaRemovida: boolean
}

export interface ExternoComTrabalho {
  id: string
  nome: string
}

/**
 * Os tradutores de fora com parte iniciada ou concluída, sem repetir. A coordenação decide caso a caso: o sistema não
 * paga nada sozinho. Interno, parte nem iniciada e etapa tirada não entram.
 */
export function externosComTrabalho(partes: readonly ParteParaCancelar[]): ExternoComTrabalho[] {
  const achados = new Map<string, ExternoComTrabalho>()
  for (const p of partes) {
    if (p.etapaRemovida || !p.executorExterno || p.executorId === null) continue
    if (p.iniciadaEm === null && p.concluidaEm === null) continue
    if (!achados.has(p.executorId)) achados.set(p.executorId, { id: p.executorId, nome: p.executorNome })
  }
  return [...achados.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}

// ---------------------------------------------------------------------------
// O que a janela mostra antes de confirmar

export interface EntradaDoResumoDoCancelamento {
  emStandBy: boolean
  pedidoDePrazoPendente: boolean
  /** Soma dos recebimentos em vigor do job, em centavos. */
  recebidoEmVigor: Centavos
  notaEmVigor: boolean
  externosComTrabalho: readonly ExternoComTrabalho[]
}

/**
 * As linhas do aviso da janela de confirmação, em português simples. Só o que existe aparece; job sem nada disso
 * devolve lista vazia (a janela mostra só a confirmação).
 */
export function resumoDoCancelamento(e: EntradaDoResumoDoCancelamento): string[] {
  const linhas: string[] = []
  if (e.emStandBy) linhas.push('O stand by termina.')
  if (e.pedidoDePrazoPendente) linhas.push('O pedido de mudança de prazo que está esperando será encerrado.')
  if (e.recebidoEmVigor > 0) {
    linhas.push(`O valor já recebido (${formatarDinheiro(e.recebidoEmVigor, 'BRL')}) ficará marcado como "a devolver".`)
  }
  if (e.notaEmVigor) linhas.push('Há nota emitida para este job: o financeiro precisa conferir.')
  if (e.externosComTrabalho.length > 0) {
    const nomes = e.externosComTrabalho.map((x) => x.nome).join(', ')
    linhas.push(
      `Já fizeram parte do trabalho: ${nomes}. A coordenação decide o que fazer; nada é pago automaticamente.`,
    )
  }
  return linhas
}

// ---------------------------------------------------------------------------
// Aviso (R9): o texto não leva dinheiro. Os mesmos textos estão em `cancelar_job`
// (supabase/migrations/20261211210000_cancelar_job_aviso_a_devolver.sql); o teste confere que os dois batem.

export const TEXTO_DO_AVISO_JOB_CANCELADO = 'Job cancelado.'
export const TEXTO_DO_AVISO_COM_NOTA = 'Job cancelado: conferir a nota emitida.'
export const TEXTO_DO_AVISO_A_DEVOLVER = 'Job cancelado: há valor recebido a devolver.'
export const TEXTO_DO_AVISO_A_DEVOLVER_E_NOTA = 'Job cancelado: há valor recebido a devolver e nota emitida a conferir.'

/** O texto do aviso a financeiro, coordenação e comercial; o executor só recebe o simples (nunca dinheiro). */
export function textoDoAvisoDoCancelamento(situacao: { notaEmVigor: boolean; recebimentoEmVigor: boolean }): string {
  if (situacao.recebimentoEmVigor && situacao.notaEmVigor) return TEXTO_DO_AVISO_A_DEVOLVER_E_NOTA
  if (situacao.recebimentoEmVigor) return TEXTO_DO_AVISO_A_DEVOLVER
  return situacao.notaEmVigor ? TEXTO_DO_AVISO_COM_NOTA : TEXTO_DO_AVISO_JOB_CANCELADO
}
