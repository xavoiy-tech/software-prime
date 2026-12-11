/**
 * Alteração dos prazos do job (T-74, N-42, PR A). docs/03 (alteração de prazo), docs/05 "Stand by" e "Janela do job",
 * docs/12 §5 bug 8. Protótipo (prototipo/index.html): pzAltHtml l. 1561, pzReqHtml l. 1560, pzHistHtml l. 1559,
 * pzAplica l. 1562, pzAlt/pzAltGo l. 1790-1793, pzAutP l. 1794-1796, pzCliDe l. 485.
 *
 * Funções puras, sem banco e sem tela. As datas novas são calculadas aqui e o banco só as confere (PR B). Datas
 * "AAAA-MM-DD"; o calendário (feriados nacionais, da Prime e extras) vem por parâmetro. Nenhum valor em dinheiro entra nem sai.
 *
 * Regras (spec gestao/tarefas/T-74.md):
 * - R1: só o comercial altera o prazo ao cliente; a coordenação solicita (um pedido por job, de um prazo só).
 * - R3: o prazo ao cliente nunca é anterior ao prazo de entrega (o mesmo dia vale).
 * - R4: o prazo de entrega muda direto só pelo comercial (a coordenação sempre pede, T-161) e não move o prazo ao cliente.
 * - R5: "Prorrogar N dias úteis" (coordenação e comercial) move os dois prazos, N de 1 a 120; as etapas não andam.
 * - R6: com o job em stand by, desfeito, cancelado ou liberado, nada grava; recusar um pedido vale sempre.
 */

import { type Calendario, type DataISO, dataEhValida, somarDiasUteis } from '../diasUteis'
import type { Perfil } from '../equipe'
import { formatarDataCurta } from '../formato'
import { prazoParaCliente } from './resumo'
import {
  type LinhaDoHistoricoDePrazo,
  MOTIVO_DA_PRORROGACAO_DE_1_DIA,
  MOTIVO_DA_PRORROGACAO_DE_N_DIAS,
  MOTIVO_DO_CANCELAMENTO,
  motivoDaProrrogacao,
  PREFIXO_DA_PRORROGACAO,
  rotuloDoPrazo,
  textoDoHistoricoDePrazo,
} from './standby'

export type { LinhaDoHistoricoDePrazo }
export {
  MOTIVO_DA_PRORROGACAO_DE_1_DIA,
  MOTIVO_DA_PRORROGACAO_DE_N_DIAS,
  MOTIVO_DO_CANCELAMENTO,
  motivoDaProrrogacao,
  PREFIXO_DA_PRORROGACAO,
  rotuloDoPrazo,
  textoDoHistoricoDePrazo,
}

// ---------------------------------------------------------------------------
// Quem pode (R1, R2, R4, R5)

export const PERFIS_DO_PRAZO = {
  /** Prazo de entrega (interno), direto: só o comercial (4ª rodada, pergunta 11). A coordenação pede. */
  entrega: ['comercial'],
  /** Prazo ao cliente, direto. */
  clienteDireto: ['comercial'],
  /** Pedir ao comercial a mudança do prazo ao cliente ou do prazo de entrega (T-161). */
  pedir: ['coordenacao'],
  /** Autorizar o pedido (recusar também é do comercial). */
  responder: ['comercial'],
  prorrogar: ['coordenacao', 'comercial'],
} as const satisfies Record<string, readonly Perfil[]>

export const DIAS_MINIMO_DA_PRORROGACAO = 1
export const DIAS_MAXIMO_DA_PRORROGACAO = 120

export const MSG_MOTIVO_OBRIGATORIO = 'Informe o motivo.'
export const MSG_PRAZO_OBRIGATORIO = 'Informe o novo prazo.'
export const MSG_PRAZO_IGUAL = 'O novo prazo é igual ao atual.'
export const MSG_PRAZO_INVALIDO = 'Informe uma data válida.'
export const MSG_SEM_PRAZO_DE_ENTREGA = 'Este job não tem prazo de entrega.'
export const MSG_DIAS_DA_PRORROGACAO = `Informe um número inteiro de ${DIAS_MINIMO_DA_PRORROGACAO} a ${DIAS_MAXIMO_DA_PRORROGACAO} dias úteis.`
export const MSG_JOB_EM_STANDBY = 'Este job está em stand by. Tire do stand by antes de mudar os prazos.'
export const MSG_JOB_DESFEITO = 'Este job não está mais ativo.'
export const MSG_JOB_CANCELADO = 'Este job foi cancelado.'
export const MSG_JOB_LIBERADO = 'Este job já foi liberado ao cliente.'
export const MSG_PEDIDO_RESPONDIDO = 'Este pedido já foi respondido.'
export const MSG_JA_HA_PEDIDO = 'Já existe um pedido aguardando resposta do comercial.'
export const MSG_PECA_ANTES_O_PRAZO_CLIENTE = 'Peça antes a mudança do prazo ao cliente.'
export const MSG_RESPONDA_O_PEDIDO = 'Responda primeiro ao pedido da coordenação.'
export const MSG_PRORROGAR_COM_PEDIDO = 'Responda ou cancele o pedido de mudança de prazo antes de prorrogar.'

export interface SituacaoDoJobParaPrazo {
  liberado: boolean
  cancelado: boolean
  /** A aprovação do job foi desfeita. */
  desfeito: boolean
  emStandBy: boolean
}

export interface PermissoesDePrazo {
  /** Mudar o prazo de entrega direto (comercial). */
  alterarEntrega: boolean
  /** Mudar o prazo ao cliente direto (comercial). */
  alterarCliente: boolean
  /** Pedir ao comercial a mudança do prazo ao cliente (coordenação). */
  pedirCliente: boolean
  /** Pedir ao comercial a mudança do prazo de entrega (coordenação, T-161). */
  pedirEntrega: boolean
  /** Autorizar um pedido pendente (comercial). */
  responderPedido: boolean
  /** "Prorrogar N dias úteis" (coordenação e comercial). */
  prorrogar: boolean
  /** Recusar um pedido pendente: do comercial, vale em qualquer situação do job (R6). */
  recusarPedido: boolean
  /**
   * Cancelar o pedido pendente: qualquer pessoa da coordenação (não só quem pediu, porque o aviso do resultado vai a
   * toda ela); vale em qualquer situação do job.
   */
  cancelarPedido: boolean
  /** Frase do motivo de não haver botões, quando o job não aceita mudança de prazo. */
  motivoDoBloqueio: string | null
}

/** Por que o job não aceita mudança de prazo; nulo = aceita. A ordem é a das conferências do banco. */
export function bloqueioDoJobParaPrazo(job: SituacaoDoJobParaPrazo): string | null {
  if (job.desfeito) return MSG_JOB_DESFEITO
  if (job.cancelado) return MSG_JOB_CANCELADO
  if (job.liberado) return MSG_JOB_LIBERADO
  if (job.emStandBy) return MSG_JOB_EM_STANDBY
  return null
}

function ehDe(lista: readonly Perfil[], perfil: Perfil | null): boolean {
  return perfil !== null && lista.includes(perfil)
}

/**
 * O que cada perfil pode fazer com os prazos do job. Perfil nulo (visitante), financeiro e executor não podem nada
 * (e não recebem a frase do bloqueio: o banco lhes responde com a negativa de perfil).
 */
export function permissoesDePrazo(perfil: Perfil | null, job: SituacaoDoJobParaPrazo): PermissoesDePrazo {
  const motivoDoBloqueio = bloqueioDoJobParaPrazo(job)
  const aberto = motivoDoBloqueio === null
  return {
    alterarEntrega: aberto && ehDe(PERFIS_DO_PRAZO.entrega, perfil),
    alterarCliente: aberto && ehDe(PERFIS_DO_PRAZO.clienteDireto, perfil),
    pedirCliente: aberto && ehDe(PERFIS_DO_PRAZO.pedir, perfil),
    pedirEntrega: aberto && ehDe(PERFIS_DO_PRAZO.pedir, perfil),
    responderPedido: aberto && ehDe(PERFIS_DO_PRAZO.responder, perfil),
    prorrogar: aberto && ehDe(PERFIS_DO_PRAZO.prorrogar, perfil),
    recusarPedido: ehDe(PERFIS_DO_PRAZO.responder, perfil),
    cancelarPedido: ehDe(PERFIS_DO_PRAZO.pedir, perfil),
    // A frase do bloqueio só interessa a quem mexeria nos prazos; financeiro, executor e visitante não a recebem.
    motivoDoBloqueio: ehDe(PERFIS_DO_PRAZO.prorrogar, perfil) ? motivoDoBloqueio : null,
  }
}

// ---------------------------------------------------------------------------
// Conferências (R3, R4)

/** R3: o prazo ao cliente nunca é anterior ao de entrega. Vazio em qualquer um dos dois não gera erro. */
export function erroDoPrazoCliente(prazoEntrega: DataISO | null, prazoCliente: DataISO | null): string | null {
  if (!prazoEntrega || !prazoCliente) return null
  if (prazoCliente >= prazoEntrega) return null
  return `O prazo ao cliente (${formatarDataCurta(prazoCliente)}) não pode ser anterior ao prazo de entrega (${formatarDataCurta(prazoEntrega)}).`
}

export interface EntradaDaMudancaDePrazo {
  campo: 'entrega' | 'cliente'
  /** O prazo que a pessoa viu (o gravado). */
  de: DataISO | null
  para: DataISO | null
  motivo: string
  /** Os dois prazos gravados agora; o conjunto novo é montado aqui. */
  prazoEntrega: DataISO | null
  prazoCliente: DataISO | null
  /**
   * Direto (comercial, padrão) ou pedido (coordenação, T-161). Só muda a frase quando a entrega nova passa do prazo ao
   * cliente: o comercial altera antes o prazo ao cliente; a coordenação pede antes a mudança dele.
   */
  quem?: 'direto' | 'pedido'
}

/**
 * Mudança de um prazo (direta ou pedido). Devolve o texto do erro ou nulo. R3 vale sobre o conjunto novo; quando
 * o que passa do limite é o prazo de entrega, a frase manda alterar (ou pedir) antes o prazo ao cliente (R4).
 */
export function validarMudancaDePrazo(entrada: EntradaDaMudancaDePrazo): string | null {
  const { campo, de, para, motivo, prazoEntrega, prazoCliente, quem = 'direto' } = entrada
  if (motivo.trim() === '') return MSG_MOTIVO_OBRIGATORIO
  if (!para) return MSG_PRAZO_OBRIGATORIO
  if (!dataEhValida(para)) return MSG_PRAZO_INVALIDO
  if (para === de) return MSG_PRAZO_IGUAL
  const novoEntrega = campo === 'entrega' ? para : prazoEntrega
  const novoCliente = campo === 'cliente' ? para : prazoCliente
  const erro = erroDoPrazoCliente(novoEntrega, novoCliente)
  if (erro === null) return null
  if (campo !== 'entrega') return erro
  return quem === 'pedido' ? `${erro} ${MSG_PECA_ANTES_O_PRAZO_CLIENTE}` : `${erro} Altere antes o prazo ao cliente.`
}

// ---------------------------------------------------------------------------
// Prorrogar N dias úteis (R5)

export interface EntradaDaProrrogacaoDePrazos {
  /** N de 1 a 120; vazio ou não numérico é recusado. */
  dias: number | null
  /** Prazo de entrega gravado. */
  prazo: DataISO | null
  /** Prazo ao cliente gravado. */
  prazoCliente: DataISO | null
  cal: Calendario
}

export interface MudancaDeUmPrazo {
  de: DataISO | null
  para: DataISO | null
}

export interface PlanoDeProrrogacao {
  dias: number
  entrega: { de: DataISO; para: DataISO }
  /** Prazo ao cliente vazio continua vazio (`de` e `para` nulos). */
  cliente: MudancaDeUmPrazo
  /**
   * Dado antigo: o prazo ao cliente já estava antes do prazo de entrega. A prorrogação segue (não piora nada), mas a
   * tela deve mostrar esta frase. Nulo quando os prazos estavam em ordem.
   */
  aviso: string | null
}

export type ResultadoDaProrrogacao = PlanoDeProrrogacao | { erro: string }

export function diasDaProrrogacaoValidos(dias: number | null): dias is number {
  return (
    typeof dias === 'number' &&
    Number.isInteger(dias) &&
    dias >= DIAS_MINIMO_DA_PRORROGACAO &&
    dias <= DIAS_MAXIMO_DA_PRORROGACAO
  )
}

/**
 * O que muda ao prorrogar: os dois prazos andam o mesmo N de dias úteis (sábado, domingo, feriados nacionais, da Prime e extras
 * não contam). A hora não entra na conta. As etapas não andam. Datas fora do calendário (dado antigo em fim de semana)
 * andam pelo mesmo critério de `somarDiasUteis`.
 */
export function planoDeProrrogacao(entrada: EntradaDaProrrogacaoDePrazos): ResultadoDaProrrogacao {
  const { dias, prazo, prazoCliente, cal } = entrada
  if (!diasDaProrrogacaoValidos(dias)) return { erro: MSG_DIAS_DA_PRORROGACAO }
  if (!prazo) return { erro: MSG_SEM_PRAZO_DE_ENTREGA }
  const entrega = { de: prazo, para: somarDiasUteis(prazo, dias, cal) }
  const cliente: MudancaDeUmPrazo = prazoCliente
    ? { de: prazoCliente, para: somarDiasUteis(prazoCliente, dias, cal) }
    : { de: null, para: null }
  // R3 só recusa quando a prorrogação PIORA a relação (estava em ordem e deixaria de estar). Job antigo com o cliente já
  // antes da entrega anda normalmente, com aviso, para não travar a coordenação nem o comercial. Mesma regra no SQL.
  const estavaEmOrdem = erroDoPrazoCliente(entrega.de, cliente.de) === null
  const erro = erroDoPrazoCliente(entrega.para, cliente.para)
  if (erro !== null && estavaEmOrdem) return { erro }
  const aviso = estavaEmOrdem
    ? null
    : `${erroDoPrazoCliente(entrega.de, cliente.de)} Peça ao comercial para corrigir o prazo ao cliente.`
  return { dias, entrega, cliente, aviso }
}

/** Prévia antes de confirmar: "Entrega 10/12 → 14/12 · Cliente 11/12 → 15/12" (sem o cliente quando vazio). */
export function textoDaPrevia(plano: PlanoDeProrrogacao): string {
  const entrega = `Entrega ${formatarDataCurta(plano.entrega.de)} → ${formatarDataCurta(plano.entrega.para)}`
  if (!plano.cliente.de) return entrega
  return `${entrega} · Cliente ${formatarDataCurta(plano.cliente.de)} → ${formatarDataCurta(plano.cliente.para)}`
}

// ---------------------------------------------------------------------------
// Pedido pendente (R2)

export interface LinhaComSituacao {
  situacao: LinhaDoHistoricoDePrazo['situacao']
  origem?: LinhaDoHistoricoDePrazo['origem']
  solicitadoEm?: string
}

/**
 * O pedido que aguarda resposta, ou nulo. Só pode haver um por job (o banco garante); se vierem mais, vale o mais
 * antigo. Pendente é só pedido, mas a origem, quando vem, é conferida.
 */
export function pedidoPendente<T extends LinhaComSituacao>(historico: readonly T[]): T | null {
  const pendentes = historico.filter(
    (l) => l.situacao === 'pendente' && (l.origem === undefined || l.origem === 'pedido'),
  )
  if (pendentes.length === 0) return null
  return pendentes.reduce((a, b) => ((b.solicitadoEm ?? '') < (a.solicitadoEm ?? '') ? b : a))
}

/** Faixa do pedido: "Pedido de alteração do prazo ao cliente para 15/12 · motivo · pedido por Fulano". */
export function textoDoPedido(
  linha: Pick<LinhaDoHistoricoDePrazo, 'paraData' | 'motivo' | 'campo' | 'solicitadoPorNome'>,
): string {
  const base = `Pedido de alteração do ${rotuloDoPrazo(linha.campo)} para ${formatarDataCurta(linha.paraData)} · ${linha.motivo}`
  return linha.solicitadoPorNome ? `${base} · pedido por ${linha.solicitadoPorNome}` : base
}

/**
 * O que o pedido pendente faz com as ações (R2, R5): impede outro pedido (de qualquer prazo), impede a alteração direta
 * do prazo ao cliente (qualquer pedido) e a do prazo de entrega (só pedido de entrega, T-161) e a prorrogação. Devolve a
 * frase de quem tentou, ou nulo.
 */
export function erroPorPedidoPendente(
  acao: 'pedir' | 'alterarCliente' | 'alterarEntrega' | 'prorrogar',
  pendente: { campo?: LinhaDoHistoricoDePrazo['campo'] } | null,
): string | null {
  if (!pendente) return null
  if (acao === 'pedir') return MSG_JA_HA_PEDIDO
  if (acao === 'alterarCliente') return MSG_RESPONDA_O_PEDIDO
  if (acao === 'alterarEntrega') return pendente.campo === 'entrega' ? MSG_RESPONDA_O_PEDIDO : null
  return MSG_PRORROGAR_COM_PEDIDO
}

/** Autorizar usa o prazo que o pedido viu: se esse prazo mudou desde então, recusa (o banco confere igual). */
export function pedidoDesatualizado(pedidoDe: DataISO | null, prazoAtual: DataISO | null): boolean {
  return (pedidoDe ?? null) !== (prazoAtual ?? null)
}

export const MSG_PEDIDO_DESATUALIZADO = 'O prazo mudou desde o pedido. Recuse e peça de novo.'

// ---------------------------------------------------------------------------
// Tela dos prazos (T-74, PR C): o que a janela e o resumo do job mostram e conferem antes de chamar o banco

/** Tamanho máximo do motivo digitado (provisório, T-74 PR C): o motivo vai inteiro no texto do aviso. */
export const LIMITE_DO_MOTIVO_DO_PRAZO = 300

export const MSG_PEDIDO_ENVIADO = 'Pedido enviado ao comercial.'
export const MSG_PRAZO_CLIENTE_ALTERADO = 'Prazo ao cliente alterado.'
export const MSG_PRAZO_ENTREGA_ALTERADO = 'Prazo de entrega alterado.'
export const MSG_PEDIDO_AUTORIZADO = 'Pedido autorizado: prazo ao cliente alterado.'
export const MSG_PEDIDO_AUTORIZADO_ENTREGA = 'Pedido autorizado: prazo de entrega alterado.'
export const MSG_PEDIDO_RECUSADO = 'Pedido recusado.'
export const MSG_PEDIDO_CANCELADO = 'Pedido cancelado.'
/** Frase do pedido autorizado, conforme o prazo que o pedido mudou. */
export function mensagemDoPedidoAutorizado(campo: 'entrega' | 'cliente' | undefined): string {
  return campo === 'entrega' ? MSG_PEDIDO_AUTORIZADO_ENTREGA : MSG_PEDIDO_AUTORIZADO
}
export const MSG_FERIADOS_DOS_PRAZOS = 'Os feriados ainda estão carregando. Tente de novo.'

/** Só a coordenação e o comercial mexem nos prazos; financeiro e executor só leem (o executor nem vê). */
export function perfilMexeNosPrazos(perfil: Perfil | null): boolean {
  return ehDe(PERFIS_DO_PRAZO.prorrogar, perfil)
}

/**
 * Prazo ao cliente que a tela mostra: o de sempre (só quando existe e difere do de entrega, T-69 R4) ou, para quem
 * mexe nele, também quando é igual (senão não haveria o que mudar). Com pedido pendente, sempre.
 */
export function prazoClienteVisivel(entrada: {
  prazo: DataISO | null
  prazoCliente: DataISO | null
  podeMexer: boolean
  haPedido: boolean
  /** Executor nunca vê o prazo ao cliente (T-124 R3), mesmo que um dia leia o job. */
  perfil?: Perfil | null
}): DataISO | null {
  const { prazo, prazoCliente, podeMexer, haPedido, perfil } = entrada
  if (!prazoCliente || perfil === 'executor') return null
  return podeMexer || haPedido ? prazoCliente : prazoParaCliente(prazo, prazoCliente)
}

/** Dias digitados na prorrogação: vazio vira nulo; vírgula vale como ponto; o que não for número vira NaN (recusado). */
export function lerDiasDaProrrogacao(texto: string): number | null {
  const limpo = texto.trim().replace(',', '.')
  return limpo === '' ? null : Number(limpo)
}

/**
 * Antes de autorizar: o pedido ainda vale (o prazo que ele muda é o que ele viu) e a relação entre os dois prazos
 * continua em ordem: pedido do prazo ao cliente, o novo prazo não fica antes do de entrega de agora; pedido do prazo de
 * entrega (T-161), o novo prazo não passa do prazo ao cliente de agora. O banco confere igual; aqui só se poupa a ida e
 * volta. Nulo = pode autorizar. Sem `campo`, vale o pedido do prazo ao cliente.
 */
export function erroAoAutorizarPedido(entrada: {
  campo?: 'entrega' | 'cliente'
  pedidoDe: DataISO | null
  pedidoPara: DataISO
  prazoEntrega: DataISO | null
  prazoCliente: DataISO | null
}): string | null {
  if (entrada.campo === 'entrega') {
    if (pedidoDesatualizado(entrada.pedidoDe, entrada.prazoEntrega)) return MSG_PEDIDO_DESATUALIZADO
    return erroDoPrazoCliente(entrada.pedidoPara, entrada.prazoCliente)
  }
  if (pedidoDesatualizado(entrada.pedidoDe, entrada.prazoCliente)) return MSG_PEDIDO_DESATUALIZADO
  return erroDoPrazoCliente(entrada.prazoEntrega, entrada.pedidoPara)
}
