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
// Duas pessoas no mesmo job (revisão do PR #78): a janela só mexe no stand by se a pessoa mexeu

/** A caixa e o motivo da janela, e o que estava gravado quando a pessoa os viu. */
export interface StandByNaJanela {
  visto: SituacaoDoStandBy
  marcado: boolean
  motivo: string
}

export function standByAoAbrir(gravado: SituacaoDoStandBy): StandByNaJanela {
  return { visto: gravado, marcado: gravado.emStandBy, motivo: gravado.motivoStandBy ?? '' }
}

/** Logo depois de o próprio Salvar encerrar o stand by: é o que a pessoa passa a ter visto. */
export const STANDBY_ENCERRADO: StandByNaJanela = {
  visto: { emStandBy: false, motivoStandBy: null, desde: null, periodoId: null },
  marcado: false,
  motivo: '',
}

export interface StandByRelido {
  janela: StandByNaJanela
  /** O que outra pessoa fez, para mostrar; nulo = nada que a pessoa precise saber. */
  aviso: string | null
  /** A pessoa tinha mexido na caixa ou no motivo, e isso foi deixado de lado: o Salvar para. */
  descartou: boolean
  /** Outra pessoa deixou o job parado. */
  passouAParar: boolean
}

const mesmoStandBy = (a: SituacaoDoStandBy, b: SituacaoDoStandBy): boolean =>
  a.emStandBy === b.emStandBy && a.periodoId === b.periodoId && a.motivoStandBy === b.motivoStandBy

/**
 * Depois de reler o job. Sem isto, a caixa antiga comparada com o gravado novo viraria "tirar" ou "recolocar" o stand
 * by no Salvar seguinte, sem ninguém pedir.
 * - Nada mudou no banco: fica o que a pessoa editou.
 * - O gravado já é o que a caixa mostra (foi o próprio Salvar, ou outra pessoa fez o mesmo): adota o gravado.
 * - Outra pessoa mudou: a caixa e o motivo passam a mostrar o gravado; se a pessoa tinha mexido, avisa e descarta.
 */
export function standByDepoisDaLeitura(janela: StandByNaJanela, gravado: SituacaoDoStandBy): StandByRelido {
  const quieto = { aviso: null, descartou: false, passouAParar: false }
  if (mesmoStandBy(janela.visto, gravado)) return { ...quieto, janela: { ...janela, visto: gravado } }
  const novo = standByAoAbrir(gravado)
  if (acaoDoStandBy(gravado, janela.marcado, janela.motivo) === 'nada') return { ...quieto, janela: novo }

  const descartou = acaoDoStandBy(janela.visto, janela.marcado, janela.motivo) !== 'nada'
  const passouAParar = gravado.emStandBy && !janela.visto.emStandBy
  const oQue = passouAParar
    ? 'Outra pessoa deixou o job em stand by.'
    : gravado.emStandBy
      ? 'Outra pessoa mudou o stand by do job.'
      : 'Outra pessoa tirou o job do stand by.'
  const meuMotivo =
    janela.marcado && janela.motivo.trim() ? ` O motivo que você escreveu: "${janela.motivo.trim()}".` : ''
  const aviso = descartou
    ? `${oQue} O que você mudou no stand by não foi aplicado: a caixa mostra o que está gravado. Confira antes de salvar de novo.${meuMotivo}`
    : oQue
  return { janela: novo, aviso, descartou, passouAParar }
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
  /** T-74: qual prazo mudou. Ausente = prazo de entrega (as linhas da T-73). */
  campo?: 'entrega' | 'cliente'
  /** T-74. Ausente = não importa para o texto. */
  origem?: 'manual' | 'standby' | 'pedido'
  /** T-74: nome de quem fez a mudança ou o pedido. */
  solicitadoPorNome?: string | null
  /** T-74: nome de quem respondeu (autorizou, recusou ou cancelou o pedido). */
  respondidoPorNome?: string | null
  /** T-74: instante da resposta. */
  respondidoEm?: string | null
  /** T-74: motivo da recusa (opcional) ou o texto fixo do cancelamento. */
  motivoResposta?: string | null
}

/** Texto gravado em `motivo_resposta` quando quem pediu cancela o próprio pedido (T-74, D5). */
export const MOTIVO_DO_CANCELAMENTO = 'Pedido cancelado por quem pediu.'

/** Começo do motivo gravado nas duas linhas do registro de uma prorrogação (T-74, R5 e R8). */
export const PREFIXO_DA_PRORROGACAO = 'prorrogado em '

/** O motivo da prorrogação de 1 dia útil, literal para o banco (PR B): sem "(s)" nem "(eis)". */
export const MOTIVO_DA_PRORROGACAO_DE_1_DIA = 'prorrogado em 1 dia útil'

/** Com N dias: `prorrogado em N dias úteis` (N diferente de 1). Literal para o banco (PR B). */
export const MOTIVO_DA_PRORROGACAO_DE_N_DIAS = 'prorrogado em N dias úteis'

/** Motivo gravado nas duas linhas do registro de uma prorrogação (T-74, R5 e R8). */
export function motivoDaProrrogacao(dias: number): string {
  return dias === 1 ? MOTIVO_DA_PRORROGACAO_DE_1_DIA : MOTIVO_DA_PRORROGACAO_DE_N_DIAS.replace('N', String(dias))
}

function dataEHora(data: DataISO | null, hora: string | null): string {
  return formatarDataCurta(data) + (hora ? ` ${hora.slice(0, 5)}` : '')
}

/** "prazo ao cliente" ou "prazo de entrega" (o rótulo do campo no meio de uma frase). */
export function rotuloDoPrazo(campo: 'entrega' | 'cliente' | undefined): string {
  return campo === 'cliente' ? 'prazo ao cliente' : 'prazo de entrega'
}

/**
 * Frase do registro (R8 da T-74). Devolve nulo para o pedido pendente: ele aparece na faixa, não na lista.
 * - aplicado (stand by, mudança direta, prorrogação): "Prazo [ao cliente ]alterado de A para B em dd/mm · motivo"
 * - autorizado: igual, mais " · autorizado por Nome" (a data é a da resposta)
 * - recusado: "Pedido de alteração do prazo ao cliente para dd/mm recusado por Nome em dd/mm[ · motivo]"
 * - cancelado por quem pediu: o mesmo texto com "cancelado".
 */
export function textoDoHistoricoDePrazo(linha: LinhaDoHistoricoDePrazo): string | null {
  if (linha.situacao === 'pendente') return null
  const cliente = linha.campo === 'cliente'
  if (linha.situacao === 'recusado') {
    const cancelado = linha.motivoResposta === MOTIVO_DO_CANCELAMENTO
    const verbo = cancelado ? 'cancelado' : 'recusado'
    const quando = formatarDataCurta(dataDeInstante(linha.respondidoEm ?? linha.solicitadoEm))
    const quem = linha.respondidoPorNome ? ` por ${linha.respondidoPorNome}` : ''
    const motivo = !cancelado && linha.motivoResposta?.trim() ? ` · ${linha.motivoResposta.trim()}` : ''
    return `Pedido de alteração do ${rotuloDoPrazo(linha.campo)} para ${dataEHora(linha.paraData, linha.paraHora)} ${verbo}${quem} em ${quando}${motivo}`
  }
  const autorizado = linha.situacao === 'autorizado'
  const de = dataEHora(linha.deData, linha.deHora)
  const para = dataEHora(linha.paraData, linha.paraHora)
  const instante = autorizado ? (linha.respondidoEm ?? linha.solicitadoEm) : linha.solicitadoEm
  const quando = formatarDataCurta(dataDeInstante(instante))
  const inicio = cliente ? 'Prazo ao cliente alterado' : 'Prazo alterado'
  let texto = `${inicio} de ${de} para ${para} em ${quando} · ${linha.motivo}`
  if (autorizado && linha.respondidoPorNome) texto += ` · autorizado por ${linha.respondidoPorNome}`
  // A prorrogação fica sem o nome, como no exemplo da R8; a mudança direta do comercial mostra quem fez.
  const prorrogacao = linha.motivo.startsWith(PREFIXO_DA_PRORROGACAO)
  if (!autorizado && !prorrogacao && linha.origem === 'manual' && linha.solicitadoPorNome) {
    texto += ` · por ${linha.solicitadoPorNome}`
  }
  return texto
}

/** Dica da etiqueta na lista, para a coordenação: "motivo (desde dd/mm)". */
export function dicaDoStandBy(motivo: string | null, desde: DataISO | null): string {
  const texto = motivo ?? ''
  if (!desde) return texto
  return `${texto} (desde ${formatarDataCurta(desde)})`.trim()
}
