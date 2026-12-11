/**
 * O "Salvar" da janela do job (T-72, revisão do PR #78): a ordem dos passos e o que dizer quando ele para no meio.
 * Funções puras; quem grava e relê é a tela.
 *
 * Ordem: a alocação primeiro; ao tirar o stand by, DESMARCAR antes (a saída só adia o prazo do que está em aberto
 * naquele instante) e corrigir e concluir depois (parado não se conclui); nos outros casos, as conclusões antes de
 * entrar em stand by ou mudar o motivo.
 */

import { MSG_ALOCACAO_SALVA } from './alocacao'
import type { AcaoDeConclusao } from './conclusao'
import type { AcaoDoStandBy, StandByRelido } from './standby'

export type PassoDoSalvar =
  | { tipo: 'alocacao' }
  | { tipo: 'tj' }
  | { tipo: 'conclusoes'; acoes: AcaoDeConclusao[] }
  | { tipo: 'sair' }
  | { tipo: 'entrar' }
  | { tipo: 'mudar_motivo' }

/**
 * `acao` é o que a pessoa pediu para o stand by (`acaoDoStandBy` sobre o que ela viu). Lista vazia = nada a gravar.
 * `temTj`: há TJ a gravar (T-75). Vem logo depois da alocação: o juramentado que assina já está gravado quando o TJ é salvo,
 * e o TJ não depende de conclusão nem de stand by.
 */
export function passosDoSalvar(
  temAlocacao: boolean,
  acao: AcaoDoStandBy,
  conclusoes: readonly AcaoDeConclusao[],
  temTj = false,
): PassoDoSalvar[] {
  const lote = (acoes: AcaoDeConclusao[]): PassoDoSalvar[] => (acoes.length > 0 ? [{ tipo: 'conclusoes', acoes }] : [])
  const stand: PassoDoSalvar[] =
    acao === 'sair'
      ? [
          ...lote(conclusoes.filter((a) => a.acao === 'reabrir')),
          { tipo: 'sair' },
          ...lote(conclusoes.filter((a) => a.acao !== 'reabrir')),
        ]
      : [...lote([...conclusoes]), ...(acao === 'nada' ? [] : [{ tipo: acao }])]
  return [
    ...(temAlocacao ? [{ tipo: 'alocacao' as const }] : []),
    ...(temTj ? [{ tipo: 'tj' as const }] : []),
    ...stand,
  ]
}

export const MSG_TJ_SALVO = 'TJ salvo.'

/** O aviso de quando o Salvar chega ao fim: só o TJ foi gravado (job liberado) ou, nos outros casos, a alocação. */
export function mensagemDoSalvo(passos: readonly PassoDoSalvar[]): string {
  return passos.every((p) => p.tipo === 'tj') ? MSG_TJ_SALVO : MSG_ALOCACAO_SALVA
}

/** Por que o Salvar parou. */
export interface Parada {
  aviso: string
  /** O que a pessoa tinha pedido para o stand by foi deixado de lado (o aviso já diz). */
  standByDescartado: boolean
}

/** Parada logo depois de reler: junta o que outra pessoa fez no stand by. */
export function parada(aviso: string, relido: { standBy: StandByRelido }): Parada {
  const { aviso: doStandBy, descartou } = relido.standBy
  return { aviso: doStandBy ? `${doStandBy} ${aviso}` : aviso, standByDescartado: descartou }
}

const concluiAlgo = (passos: readonly PassoDoSalvar[]): boolean =>
  passos.some((p) => p.tipo === 'conclusoes' && p.acoes.some((a) => a.acao === 'concluir'))

/**
 * Depois de reler no meio do Salvar: parar porque outra pessoa mexeu no stand by? Para quando a pessoa também tinha
 * mexido, ou quando o job passou a estar parado e ainda faltava concluir. Nulo = pode seguir.
 */
export function pararPeloStandBy(relido: StandByRelido, restantes: readonly PassoDoSalvar[]): string | null {
  if (relido.descartou) {
    const pendentes = restantes.some((p) => p.tipo === 'conclusoes')
    return pendentes ? `${relido.aviso} As marcações de "concluído" não foram gravadas.` : relido.aviso
  }
  if (relido.passouAParar && concluiAlgo(restantes)) {
    return `${relido.aviso} Com o job parado não dá para concluir: as marcações de "concluído" não foram gravadas.`
  }
  return null
}

export const MSG_STANDBY_NAO_APLICADO = 'O stand by que você pediu não foi aplicado: salve de novo.'

/**
 * O aviso completo de quem parou no meio: se o stand by já tinha sido encerrado (`saida`), diz; se o que a pessoa
 * pediu para o stand by ainda não foi gravado, diz também. `restantes` começa no passo que parou.
 */
export function avisoDaParada(p: Parada, saida: string | null, restantes: readonly PassoDoSalvar[]): string {
  const faltou = restantes.some((x) => x.tipo === 'sair' || x.tipo === 'entrar' || x.tipo === 'mudar_motivo')
  return [saida, p.aviso, faltou && !p.standByDescartado ? MSG_STANDBY_NAO_APLICADO : null]
    .filter((x): x is string => !!x)
    .join(' ')
}
