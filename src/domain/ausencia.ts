/**
 * Ausência por período (T-164; antes T-156 era uma marca sem data). Resposta 6 da Fernanda (rodada 4b, 11/12/2026): a
 * ausência é marcada no sistema com as datas, vale só nesse período e "seria bom prever férias de qualquer funcionário".
 *
 * Quem marca: a coordenação (`PERFIS_DA_AUSENCIA`). Para o comercial ausente, a coordenação libera os jobs dele
 * (`src/domain/job/liberacao.ts`); para os demais perfis o efeito é só mostrar a ausência (pergunta (c) da T-35, em
 * aberto). Datas 'YYYY-MM-DD' no dia de São Paulo; o início e o fim contam (inclusive). O banco (`definir_ausencia`,
 * `job_e_da_coordenadora`) confere os mesmos fatos e usa as mesmas frases.
 */

import { type DataISO, dataEhValida } from './diasUteis'
import type { Perfil } from './equipe'
import { formatarData } from './formato'

/** Quem liga e retira a ausência: só a coordenação (o banco confere por dentro). */
export const PERFIS_DA_AUSENCIA: readonly Perfil[] = ['coordenacao']

/** Os dois campos juntos (ou nenhum): `pessoas.ausente_de` e `pessoas.ausente_ate`. */
export interface PeriodoDeAusencia {
  de: DataISO | null
  ate: DataISO | null
}

/** As mesmas frases de `definir_ausencia` (supabase/migrations/20261211220000_ausencia_por_periodo.sql). */
export const MSG_AUSENCIA_DATAS_PELA_METADE = 'Informe o primeiro e o último dia da ausência.'
export const MSG_AUSENCIA_FIM_ANTES_DO_INICIO = 'O último dia da ausência não pode vir antes do primeiro.'
export const MSG_AUSENCIA_FIM_NO_PASSADO = 'O último dia da ausência não pode estar no passado.'

/** A ausência vale no dia `dia`? O início e o fim contam. Período vazio ou incompleto não vale em dia nenhum. */
export function ausenteNoDia(periodo: PeriodoDeAusencia, dia: DataISO): boolean {
  return periodo.de !== null && periodo.ate !== null && periodo.de <= dia && dia <= periodo.ate
}

/**
 * Confere o período digitado antes de gravar; nulo = pode gravar. Os dois campos em branco é "retirar a ausência" (vale).
 * O fim não pode estar no passado (a ausência de ontem já acabou); o início no passado vale (quem já começou as férias).
 */
export function validarPeriodoDeAusencia(periodo: PeriodoDeAusencia, hoje: DataISO): string | null {
  const { de, ate } = periodo
  if (de === null && ate === null) return null
  if (de === null || ate === null) return MSG_AUSENCIA_DATAS_PELA_METADE
  if (!dataEhValida(de) || !dataEhValida(ate)) return 'Informe datas válidas para a ausência.'
  if (ate < de) return MSG_AUSENCIA_FIM_ANTES_DO_INICIO
  if (ate < hoje) return MSG_AUSENCIA_FIM_NO_PASSADO
  return null
}

/**
 * Os parâmetros de `definir_ausencia(p_pessoa_id, p_de, p_ate)`. A função não tem valor padrão: para retirar a ausência
 * os DOIS campos de data vão como nulo explícito (omiti-los faz a API responder "função não encontrada").
 */
export function argumentosDaAusencia(
  pessoaId: string,
  periodo: PeriodoDeAusencia,
): { p_pessoa_id: string; p_de: DataISO | null; p_ate: DataISO | null } {
  const completo = periodo.de !== null && periodo.ate !== null
  return { p_pessoa_id: pessoaId, p_de: completo ? periodo.de : null, p_ate: completo ? periodo.ate : null }
}

export type SituacaoDaAusencia = 'agora' | 'futura' | 'encerrada'

/** Onde o período está em relação a hoje; nulo = sem ausência marcada. */
export function situacaoDaAusencia(periodo: PeriodoDeAusencia, hoje: DataISO): SituacaoDaAusencia | null {
  if (periodo.de === null || periodo.ate === null) return null
  if (periodo.ate < hoje) return 'encerrada'
  return periodo.de > hoje ? 'futura' : 'agora'
}

/** "de 20/12/2026 a 05/01/2027", para as telas. */
export function textoDoPeriodoDeAusencia(periodo: PeriodoDeAusencia): string {
  return `de ${formatarData(periodo.de)} a ${formatarData(periodo.ate)}`
}
