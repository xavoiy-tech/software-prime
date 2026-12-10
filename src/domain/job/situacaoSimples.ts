/**
 * Situação simples do job, sem etapas nem executores (T-125, parte A; docs/03 linhas 8, 9 e 26).
 *
 * O comercial e o financeiro veem do job só a situação: Liberado, Cancelado, Stand by, Disponível para liberar ou Em
 * andamento. Hoje ela sai de `statusParaConsultor(statusDoJob(...))`, que lê as etapas. Aqui sai só de colunas do job
 * (`liberado_em`, `cancelado_em`, `pronto_em`) e de `standby_periodos`, para que o banco possa deixar de entregar as
 * etapas a esses perfis.
 *
 * Por que "pronto marcado" basta: o banco apaga `jobs.pronto_em` quando volta a haver serviço aberto (migrações
 * 20261207180000, 20261208150000 e 20261208180000), então marcado já quer dizer "tudo concluído". Job sem etapas
 * (interpretação, apostilamento) ganha o "Realizado" da coordenação e cai no mesmo caso.
 *
 * Precedência, igual à de `statusDoJob` + `statusParaConsultor`: liberado, cancelado, stand by, pronto marcado, o resto.
 * O único dado que não vira o mesmo resultado é incoerente (pronto marcado com etapa ainda aberta, que o banco não
 * deixa existir): o domínio completo diria "Em andamento", este diria "Disponível para liberar".
 */

import type { StatusParaConsultor } from '../andamento'

export interface EntradaSituacaoSimples {
  /** `liberado_em` preenchido. */
  liberado: boolean
  /** `cancelado_em` preenchido. */
  cancelado: boolean
  /** Existe período aberto em `standby_periodos`. */
  emStandBy: boolean
  /** Motivo do período aberto, para a dica da etiqueta. */
  motivoStandBy?: string | null
  /** `pronto_em` preenchido. */
  prontoMarcado: boolean
}

export function situacaoSimplesDoJob(e: EntradaSituacaoSimples): StatusParaConsultor {
  if (e.liberado) return { rotulo: 'Liberado', dica: '' }
  if (e.cancelado) return { rotulo: 'Cancelado', dica: '' }
  if (e.emStandBy) return { rotulo: 'Stand by', dica: e.motivoStandBy ?? '' }
  if (e.prontoMarcado) return { rotulo: 'Disponível para liberar', dica: '' }
  return { rotulo: 'Em andamento', dica: '' }
}
