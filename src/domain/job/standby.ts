/**
 * Stand by do job (T-73, N-41, PR A). docs/05 "Stand by" e "Status do job"; docs/03 (só a coordenação); docs/11
 * (stand by congela o prazo). Protótipo (prototipo/index.html): stbyDU l. 1393, stbyTrack l. 1395, stbyInfo l. 1396,
 * pzHistHtml l. 1559, stPill l. 595, stbyProrroga l. 1654, qsalva l. 1681.
 *
 * Funções puras, sem banco e sem tela. As datas novas são calculadas aqui e o banco só as confere (PR B). Dias parados
 * = dias úteis no intervalo (início, hoje]: o dia em que parou não conta, o dia em que voltou conta. "Hoje" vem por
 * parâmetro e é a data de São Paulo (`hoje()` de diasUteis.ts). Nenhum valor em dinheiro entra nem sai.
 *
 * Diferenças deliberadas em relação ao protótipo:
 * - O que já foi prorrogado com o botão é descontado na saída (docs/12 §5 bug 8: o protótipo adiava em dobro).
 * - "Prorrogar" só existe com o job parado; depois de encerrado o período não há o que prorrogar.
 * - Os dias de um período encerrado são os que foram gravados na saída (o protótipo os recontava a cada vez).
 */

import {
  type Calendario,
  type DataISO,
  dataDeInstante,
  diasCorridosEntre,
  diasUteisEntre,
  somarDiasUteis,
} from '../diasUteis'
import type { Perfil } from '../equipe'
import { formatarData, formatarDataCurta } from '../formato'

// ---------------------------------------------------------------------------
// Quem mexe (R2, R3)

export const PERFIS_DO_STANDBY: readonly Perfil[] = ['coordenacao']

/** Só a coordenação, e só job em andamento (também se já estiver PRONTO). O banco recusa ainda o job desfeito. */
export function podeMexerNoStandBy(perfil: Perfil | null, job: { liberado: boolean; cancelado: boolean }): boolean {
  return perfil !== null && PERFIS_DO_STANDBY.includes(perfil) && !job.liberado && !job.cancelado
}

// ---------------------------------------------------------------------------
// Situação e contagem (R4, R5)

export interface PeriodoDeStandBy {
  id: string
  inicio: DataISO
  /** Nulo = período aberto (o job está parado). */
  fim: DataISO | null
  motivo: string
  /** Gravado na saída; nulo enquanto aberto. */
  diasUteisParados: number | null
  /** Dias já adiados no prazo de entrega pelo botão Prorrogar. */
  diasUteisProrrogados: number
}

export interface SituacaoDoStandBy {
  emStandBy: boolean
  motivoStandBy: string | null
  desde: DataISO | null
  periodoId: string | null
}

function periodoAberto(periodos: readonly PeriodoDeStandBy[]): PeriodoDeStandBy | undefined {
  return periodos.find((p) => p.fim === null)
}

/** A única leitura do stand by: lista, resumo, janela e indicadores usam esta função. */
export function situacaoDoStandBy(periodos: readonly PeriodoDeStandBy[]): SituacaoDoStandBy {
  const aberto = periodoAberto(periodos)
  if (!aberto) return { emStandBy: false, motivoStandBy: null, desde: null, periodoId: null }
  return { emStandBy: true, motivoStandBy: aberto.motivo, desde: aberto.inicio, periodoId: aberto.id }
}

/** Dias úteis e corridos parados até `hoje` (zero no mesmo dia). */
export function contagemDoPeriodo(
  inicio: DataISO,
  hoje: DataISO,
  cal: Calendario,
): { uteis: number; corridos: number } {
  return { uteis: diasUteisEntre(inicio, hoje, cal), corridos: Math.max(0, diasCorridosEntre(inicio, hoje)) }
}

// ---------------------------------------------------------------------------
// Sair do stand by (R6) e Prorrogar (R9)

export interface MudancaDePrazo {
  de: DataISO | null
  para: DataISO | null
}

export interface ParteParaStandBy {
  id: string
  prazo: DataISO | null
  concluida: boolean
  /** A etapa da parte foi removida ou desfeita. */
  etapaRemovida: boolean
}

export interface EntradaDaProrrogacao {
  /** Início do período aberto. */
  inicio: DataISO
  /** `diasUteisProrrogados` do período aberto. */
  prorrogados: number
  hoje: DataISO
  cal: Calendario
  /** Prazo de entrega do job. */
  prazo: DataISO | null
}

export interface EntradaDaSaida extends EntradaDaProrrogacao {
  prazoCliente: DataISO | null
  /** Todas as partes do job; a função escolhe as que andam. */
  partes: readonly ParteParaStandBy[]
}

export interface PlanoDeSaida {
  /** Dias úteis parados no período todo. */
  diasUteis: number
  prazo: MudancaDePrazo
  prazoCliente: MudancaDePrazo
  /** Só as partes abertas, de etapa viva e com prazo; vazio quando não houve dia útil parado. */
  partes: { id: string; de: DataISO; para: DataISO }[]
}

/** Data vazia continua vazia; com zero dias, a data fica como está. A hora não entra na conta. */
function adiar(data: DataISO | null, dias: number, cal: Calendario): MudancaDePrazo {
  if (!data) return { de: null, para: null }
  return { de: data, para: dias > 0 ? somarDiasUteis(data, dias, cal) : data }
}

/**
 * O que muda ao tirar o job do stand by. O prazo do cliente e as partes andam o total de dias parados; o prazo de
 * entrega anda só o que o botão Prorrogar ainda não adiou. `partes` deve trazer os prazos já gravados nesta mesma
 * vez (o adiamento vale sobre os valores novos).
 */
export function planoDeSaida(entrada: EntradaDaSaida): PlanoDeSaida {
  const { inicio, prorrogados, hoje, cal, prazo, prazoCliente, partes } = entrada
  const diasUteis = diasUteisEntre(inicio, hoje, cal)
  const abertas =
    diasUteis === 0
      ? []
      : partes.flatMap((p) =>
          p.concluida || p.etapaRemovida || !p.prazo
            ? []
            : [{ id: p.id, de: p.prazo, para: somarDiasUteis(p.prazo, diasUteis, cal) }],
        )
  return {
    diasUteis,
    prazo: adiar(prazo, Math.max(0, diasUteis - prorrogados), cal),
    prazoCliente: adiar(prazoCliente, diasUteis, cal),
    partes: abertas,
  }
}

/** Botão "Prorrogar prazo": só o prazo de entrega, pelos dias parados ainda não adiados. Nulo = sem botão. */
export function prorrogacaoDisponivel(
  entrada: EntradaDaProrrogacao,
): { dias: number; de: DataISO; para: DataISO } | null {
  const { inicio, prorrogados, hoje, cal, prazo } = entrada
  if (!prazo) return null
  const dias = diasUteisEntre(inicio, hoje, cal) - prorrogados
  if (dias <= 0) return null
  return { dias, de: prazo, para: somarDiasUteis(prazo, dias, cal) }
}

// ---------------------------------------------------------------------------
// Salvar da janela (R1)

export type AcaoDoStandBy = 'nada' | 'entrar' | 'mudar_motivo' | 'sair'

export const MSG_MOTIVO_DO_STANDBY = 'Informe o motivo do stand by.'

/** Marcado sem motivo não grava nada. Conferir antes de usar `acaoDoStandBy`. */
export function erroDoStandBy(marcado: boolean, motivo: string): string | null {
  return marcado && motivo.trim() === '' ? MSG_MOTIVO_DO_STANDBY : null
}

/** O que o Salvar faz com o stand by, comparando a caixa e o motivo com o que está gravado. */
export function acaoDoStandBy(
  situacao: Pick<SituacaoDoStandBy, 'emStandBy' | 'motivoStandBy'>,
  marcado: boolean,
  motivo: string,
): AcaoDoStandBy {
  if (!marcado) return situacao.emStandBy ? 'sair' : 'nada'
  if (!situacao.emStandBy) return 'entrar'
  return motivo.trim() === (situacao.motivoStandBy ?? '').trim() ? 'nada' : 'mudar_motivo'
}

// ---------------------------------------------------------------------------
// Textos (R7, R8, R10)

/** "1 dia útil", "4 dias úteis". */
export function diasUteisPorExtenso(n: number): string {
  return n === 1 ? '1 dia útil' : `${n} dias úteis`
}

/** Aviso depois de tirar o job do stand by. */
export function mensagemDaSaida(diasUteis: number): string {
  if (diasUteis === 0) return 'Stand by encerrado.'
  return `Stand by encerrado. Prazos adiados em ${diasUteisPorExtenso(diasUteis)}.`
}

/** Linhas de informação abaixo da caixa; vazio quando o job nunca esteve em stand by. */
export function informacoesDoStandBy(periodos: readonly PeriodoDeStandBy[], hoje: DataISO, cal: Calendario): string[] {
  const linhas: string[] = []
  const aberto = periodoAberto(periodos)
  if (aberto) {
    const { uteis, corridos } = contagemDoPeriodo(aberto.inicio, hoje, cal)
    linhas.push(`Em stand by desde ${formatarData(aberto.inicio)} · ${uteis} dia(s) útil(eis) (${corridos} corrido(s))`)
  }

  const anteriores = periodos
    .flatMap((p) => (p.fim === null ? [] : [{ ...p, fim: p.fim }]))
    .sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fim.localeCompare(b.fim))
    .map((p) => {
      const dias = p.diasUteisParados ?? diasUteisEntre(p.inicio, p.fim, cal)
      return `${formatarDataCurta(p.inicio)} a ${formatarDataCurta(p.fim)} (${dias} d.u.)`
    })
  if (anteriores.length > 0) linhas.push(`Períodos anteriores: ${anteriores.join('; ')}`)

  if (aberto && aberto.diasUteisProrrogados > 0) {
    linhas.push(`Já compensado no prazo: ${aberto.diasUteisProrrogados} d.u.`)
  }
  return linhas
}

export interface LinhaDoHistoricoDePrazo {
  deData: DataISO | null
  /** "HH:MM" ou "HH:MM:SS", como vem do banco. */
  deHora: string | null
  paraData: DataISO
  paraHora: string | null
  motivo: string
  situacao: 'pendente' | 'autorizado' | 'recusado' | 'aplicado'
  /** Instante em que a linha foi gravada; vira data no fuso de São Paulo. */
  solicitadoEm: string
}

function dataEHora(data: DataISO | null, hora: string | null): string {
  return formatarDataCurta(data) + (hora ? ` ${hora.slice(0, 5)}` : '')
}

/** Frase do registro. Só linhas aplicadas; as outras situações chegam com a T-74 (devolve nulo). */
export function textoDoHistoricoDePrazo(linha: LinhaDoHistoricoDePrazo): string | null {
  if (linha.situacao !== 'aplicado') return null
  const de = dataEHora(linha.deData, linha.deHora)
  const para = dataEHora(linha.paraData, linha.paraHora)
  const quando = formatarDataCurta(dataDeInstante(linha.solicitadoEm))
  return `Prazo alterado de ${de} para ${para} em ${quando} · ${linha.motivo}`
}

/** Dica da etiqueta na lista, para a coordenação: "motivo (desde dd/mm)". */
export function dicaDoStandBy(motivo: string | null, desde: DataISO | null): string {
  const texto = motivo ?? ''
  if (!desde) return texto
  return `${texto} (desde ${formatarDataCurta(desde)})`.trim()
}
