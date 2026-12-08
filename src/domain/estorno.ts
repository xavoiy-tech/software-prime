/**
 * Estorno de lançamento do financeiro (T-83, parte A1). Funções puras, sem banco e sem tela.
 *
 * Regras (gestao/tarefas/T-83.md R5, D3, D4; docs/03 e docs/07 "Decisões da 1ª rodada"):
 * - Recebimento, nota/invoice e pagamento a fornecedor podem ser estornados pela coordenação e pelo financeiro.
 * - Estornar não apaga: o lançamento fica registrado, com quando, quem e o motivo, e deixa de valer nas contas.
 * - O motivo é obrigatório. Lançamento registrado com erro não se edita: estorna e registra de novo.
 * A garantia é o banco (funções das T-86, T-87 e T-89); aqui ficam a regra para a tela e a leitura do que vale.
 */

import type { Perfil } from './equipe'

export const PERFIS_DO_ESTORNO: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeEstornar(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DO_ESTORNO.includes(perfil)
}

export const MSG_MOTIVO_DO_ESTORNO = 'Informe o motivo do estorno.'

/** Motivo vazio ou só com espaços não estorna. Devolve a mensagem de erro, ou `null` quando está certo. */
export function validarMotivoEstorno(texto: string): string | null {
  return texto.trim() === '' ? MSG_MOTIVO_DO_ESTORNO : null
}

/** O que basta saber de um lançamento para dizer se ele vale: `estornadoEm` nulo = em vigor. */
export interface Estornavel {
  /** Instante do estorno, como vem do banco; nulo = não estornado. */
  estornadoEm: string | null
}

/** O lançamento vale (não foi estornado). */
export function emVigor(lancamento: Estornavel): boolean {
  return lancamento.estornadoEm === null
}

/** Só os lançamentos que valem, na mesma ordem. */
export function somenteEmVigor<T extends Estornavel>(lista: readonly T[]): T[] {
  return lista.filter(emVigor)
}
