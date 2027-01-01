/**
 * Correções (T-76, N-44; T-81, N-49): a "rodada de correção" (do tradutor e da editoração), "Pedir correção ao
 * tradutor", "Desfazer correção" e "devolver para EDT" (quem confere a editoração).
 *
 * Fontes: docs/12 §2 "Correções"; specs gestao/tarefas/T-76.md (R1 a R5) e T-81.md (R1 a R4). Protótipo: `qExtras`
 * l. 1547-1551, `qdesfaz` l. 1656, `qvolta` l. 1659-1662, `antDe` l. 1541, `lrow` l. 737, `confErro` l. 1800.
 *
 * `planoDaRodada` e `planoDeDesfazer` são o espelho das funções do banco (T-76, parte B; migração
 * 20261208150000_correcoes.sql: criar_rodada_de_correcao e desfazer_correcao; mudar uma exige mudar a outra,
 * inclusive as mensagens). `podeDevolverParaEdt` é o espelho das conferências de devolver_para_edt (T-81, parte B;
 * migração 20261208170000_devolver_para_edt.sql). T-176 (resposta 27 da Fernanda): a correção do tradutor também vale
 * com a revisão dividida por documento (serviço inteiro); a editoração dividida segue recusada (migração
 * 20261216160000_correcao_do_servico_inteiro.sql). Toda etapa criada aqui é sem custo (contrato para a T-85) e sem prazo: não há campo para
 * nenhum dos dois.
 *
 * Diferenças deliberadas em relação ao protótipo: com o job em stand by não se pede correção (desfazer pode); não se
 * desfaz rodada com etapa já concluída, nem rodada que já gerou outra ainda viva (primeiro a mais nova); desfazer
 * devolve à revisão a caixa "o revisor também finaliza"; não se abre segunda rodada a partir da mesma etapa enquanto a
 * primeira existir.
 *
 * Puro: sem Supabase, sem relógio. Nada da entrada é alterado.
 */

import { type EtapaParaAndamento, etapaAnteriorDoCodigo, etapaConcluida, type ParteParaAndamento } from '../andamento'
import type { Perfil, PessoaEquipe } from '../equipe'
import { ETAPA_REVISAO, ETAPA_TRADUCAO } from '../executores'
import type { LinhaDaFila } from '../fila'
import { executorPrincipal, type Resultado } from '../partes'
import { acoesDaParte, type ContextoDaAcao, etapaDividida, type ParteParaAcoes } from '../trabalho'

export const ETAPA_EDITORACAO = 'EDT'
export const ETAPA_CONFERENCIA_EDT = 'CONF EDT'

// ---------------------------------------------------------------------------
// Textos

export const BOTAO_PEDIR_CORRECAO = 'Pedir correção ao tradutor'
export const DICA_PEDIR_CORRECAO = 'Abre uma etapa de correção para o tradutor e, depois, nova conferência'
export const CONFIRMAR_PEDIR_CORRECAO = 'Confirmar: pedir correção'
/** Revisão dividida por documento (T-176, resposta 27 da Fernanda): o pedido vale para o serviço inteiro. */
export const DICA_PEDIR_CORRECAO_SERVICO_INTEIRO =
  'Abre uma correção para todos os documentos do serviço: uma tradução e uma nova revisão'
export const CONFIRMAR_PEDIR_CORRECAO_SERVICO_INTEIRO = 'Confirmar: pedir correção do serviço inteiro'
export const BOTAO_DESFAZER_CORRECAO = 'Desfazer correção'
export const DICA_DESFAZER_CORRECAO = 'Remove esta rodada de correção e volta a etapa anterior para pendente'
export const CONFIRMAR_DESFAZER_CORRECAO = 'Confirmar: desfazer correção'
export const MSG_SALVE_ANTES_DA_CORRECAO = 'Salve as alterações antes'
export const MSG_CORRECAO_CRIADA = 'Etapa de correção do tradutor criada'
export const MSG_CORRECAO_DESFEITA = 'Correção desfeita'

export const BOTAO_DEVOLVER_PARA_EDT = 'Correções a fazer → devolver para EDT'
export const DICA_DEVOLVER_PARA_EDT = 'A conferência encontrou erros: volta para a editoração'
export const CONFIRMAR_DEVOLVER_PARA_EDT = 'Confirmar: devolver para EDT'
/** Sem o segundo clique neste prazo, o botão volta ao texto normal. */
export const PRAZO_PARA_CONFIRMAR_MS = 5000

/** `pedido` é o número como aparece na tela; `rodada`, a da nova editoração. */
export const mensagemDeDevolvido = (pedido: string, rodada: number): string =>
  `${pedido}: devolvido para EDT (${rodada}ª rodada)`

export const MSG_CORRECAO_JA_ABERTA = 'Já há uma correção aberta para esta revisão. Use Desfazer correção.'
/** Para quem confere a editoração, que não tem o botão de desfazer. */
export const MSG_CONFERENCIA_JA_DEVOLVIDA = 'Esta conferência já foi devolvida para a editoração. Avise a coordenação.'
export const MSG_HA_CORRECAO_MAIS_NOVA = 'Há uma correção mais nova: desfaça primeiro a mais nova.'
export const MSG_SO_NA_REVISAO = 'A correção ao tradutor é pedida na revisão.'
export const MSG_SO_NA_CONFERENCIA = 'A volta para a editoração é pedida na conferência.'
export const MSG_ETAPA_JA_CONCLUIDA = 'Esta etapa já foi concluída.'
export const MSG_ETAPA_DIVIDIDA = 'A correção não vale para etapa dividida.'
export const MSG_SEM_TRADUCAO_ANTES = 'Não há tradução antes desta revisão.'
export const MSG_NAO_E_CORRECAO = 'Esta etapa não é de uma correção.'
export const MSG_CORRECAO_COM_CONCLUSAO = 'Esta correção já tem trabalho concluído: não dá para desfazer.'
export const MSG_ETAPA_NAO_ENCONTRADA = 'Etapa não encontrada.'
export const MSG_CORRECAO_PAGA = 'Esta correção tem parte já paga ao fornecedor. Estorne o pagamento antes de desfazer.'

// ---------------------------------------------------------------------------
// Tipos

export type TipoDeRodada = 'tradutor' | 'edt'

export interface ParteDaCorrecao extends ParteParaAndamento {
  arquivoIds: readonly string[]
  parcialNumero: number | null
  /** job_etapa_partes.concluida_em (ISO). Só o "Desfazer" de revisão dividida precisa dele (T-176). */
  concluidaEm?: string | null
}

/** A fila (`EtapaDaFila`) e a janela do job (`EtapaDaAlocacao`) servem como entrada. */
export interface EtapaDaCorrecao extends EtapaParaAndamento {
  partes: readonly ParteDaCorrecao[]
  rodada: number
  /** origem = 'correcao'. */
  correcao: boolean
  /** job_etapas.correcao_de_id: a etapa que pediu a correção. */
  correcaoDeId?: string | null
  revisorFinaliza: boolean
  /** job_etapas.criado_em (ISO). Só o "Desfazer" de revisão dividida precisa dele (T-176). */
  criadaEm?: string | null
}

export interface ContextoDaCorrecao {
  /** Perfil do login (nulo = sem acesso). */
  perfil: Perfil | null
  jobLiberado: boolean
  jobCancelado: boolean
  emStandBy: boolean
}

export interface EtapaNova {
  etapaCod: string
  itemId: string
  destinoId: string | null
  cadeia: number
  ordem: number
  origem: 'correcao' | 'rodada'
  rodada: number
  correcaoDeId: string
  executorId: string | null
  /** 0 = não soma na carga; nulo = em branco. */
  palavras: number | null
  revisorFinaliza: boolean
}

export interface PlanoDaRodada {
  /** O serviço refeito e a nova conferência, nesta ordem, logo depois da etapa que pediu. */
  novas: [EtapaNova, EtapaNova]
  /**
   * A etapa que pediu: as partes abertas (começadas ou não) ficam concluídas "com erros" (mesmo sem executor ou sem
   * início) e a etapa perde a caixa do revisor; as que já estavam concluídas seguem como estão (T-176, P-176-03).
   */
  pedinte: { etapaId: string; partesAConcluir: string[]; comErros: true; revisorFinaliza: false }
  /** Etapas seguintes do job (inclusive removidas) com a nova posição. */
  renumeradas: { etapaId: string; ordem: number }[]
}

export interface PlanoDeDesfazer {
  /** Etapas da rodada que saem (exclusão lógica: nada é apagado). */
  removidas: string[]
  /** A etapa que pediu volta a ficar pendente, sem "com erros". */
  pedinte: { etapaId: string; partesAReabrir: string[]; comErros: false; revisorFinaliza: boolean }
}

// ---------------------------------------------------------------------------
// Ajudantes

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor })
const erro = (mensagem: string): Resultado<never> => ({ ok: false, erro: mensagem })

const porOrdem = <T extends { ordem: number }>(etapas: readonly T[]): T[] =>
  [...etapas].sort((a, b) => a.ordem - b.ordem)

const coordenacaoEmJobAberto = (c: ContextoDaCorrecao): boolean =>
  c.perfil === 'coordenacao' && !c.jobLiberado && !c.jobCancelado

/** Etapas vivas criadas pelo pedido feito naquela etapa. */
const rodadaPedidaPor = <T extends EtapaDaCorrecao>(etapas: readonly T[], pedinteId: string): T[] =>
  porOrdem(etapas.filter((e) => !e.removida && e.correcaoDeId === pedinteId))

/** A rodada pedida por `pedinteId` já gerou outra, ainda viva (pedido feito numa etapa dela). */
const haRodadaMaisNova = <T extends EtapaDaCorrecao>(etapas: readonly T[], pedinteId: string): boolean =>
  rodadaPedidaPor(etapas, pedinteId).some((e) => rodadaPedidaPor(etapas, e.id).length > 0)

/** R5: a tradução de correção, ou a editoração de rodada 2 ou maior. */
function abreRodada(e: EtapaDaCorrecao): boolean {
  if (e.etapaCod === ETAPA_TRADUCAO) return e.correcao
  return e.etapaCod === ETAPA_EDITORACAO && e.rodada > 1
}

// ---------------------------------------------------------------------------
// R2 a R4: a rodada

/**
 * O que muda ao pedir uma correção na etapa `etapaId` (a revisão, para o tradutor; a conferência, para a EDT).
 * Confere só a situação da etapa; quem pode pedir é de `podePedirCorrecaoAoTradutor` (e da T-81, para a EDT).
 */
export function planoDaRodada(
  etapas: readonly EtapaDaCorrecao[],
  etapaId: string,
  tipo: TipoDeRodada,
): Resultado<PlanoDaRodada> {
  const ordenadas = porOrdem(etapas)
  const pedinte = ordenadas.find((e) => e.id === etapaId)
  if (!pedinte || pedinte.removida) return erro(MSG_ETAPA_NAO_ENCONTRADA)
  const tradutor = tipo === 'tradutor'
  const conferencia = tradutor ? ETAPA_REVISAO : ETAPA_CONFERENCIA_EDT
  if (pedinte.etapaCod !== conferencia) return erro(tradutor ? MSG_SO_NA_REVISAO : MSG_SO_NA_CONFERENCIA)
  if (rodadaPedidaPor(ordenadas, pedinte.id).length > 0) {
    return erro(tradutor ? MSG_CORRECAO_JA_ABERTA : MSG_CONFERENCIA_JA_DEVOLVIDA)
  }
  if (etapaConcluida(pedinte)) return erro(MSG_ETAPA_JA_CONCLUIDA)
  // A editoração dividida segue recusada (T-176, P-176-05); a correção do tradutor vale para o serviço inteiro.
  if (!tradutor && etapaDividida(pedinte)) return erro(MSG_ETAPA_DIVIDIDA)

  const servico = tradutor ? ETAPA_TRADUCAO : ETAPA_EDITORACAO
  const anterior = etapaAnteriorDoCodigo(ordenadas, pedinte, servico)
  if (tradutor && !anterior) return erro(MSG_SEM_TRADUCAO_ANTES)

  const rodada = pedinte.rodada + 1
  const palavras = tradutor ? 0 : null
  const comum = {
    itemId: pedinte.itemId,
    destinoId: pedinte.destinoId,
    cadeia: pedinte.cadeia,
    correcaoDeId: pedinte.id,
    palavras,
  }
  const refeita: EtapaNova = {
    ...comum,
    etapaCod: servico,
    ordem: pedinte.ordem + 1,
    origem: tradutor ? 'correcao' : 'rodada',
    // A tradução de correção é "· correção", sem número; a editoração é "· 2ª".
    rodada: tradutor ? 1 : rodada,
    executorId: anterior ? executorPrincipal(anterior.partes) : null,
    revisorFinaliza: false,
  }
  const novaConferencia: EtapaNova = {
    ...comum,
    etapaCod: conferencia,
    ordem: pedinte.ordem + 2,
    origem: 'rodada',
    rodada,
    // Parte única: o executor dela. Revisão dividida: o principal (quem tem mais partes; empate, o da menor parte).
    executorId: executorPrincipal(pedinte.partes),
    revisorFinaliza: tradutor && pedinte.revisorFinaliza,
  }
  return ok({
    novas: [refeita, novaConferencia],
    pedinte: {
      etapaId: pedinte.id,
      partesAConcluir: pedinte.partes.filter((p) => !p.concluida).map((p) => p.id),
      comErros: true,
      revisorFinaliza: false,
    },
    renumeradas: ordenadas.filter((e) => e.ordem > pedinte.ordem).map((e) => ({ etapaId: e.id, ordem: e.ordem + 2 })),
  })
}

// ---------------------------------------------------------------------------
// R1: o botão "Pedir correção ao tradutor"

/**
 * Só a coordenação, job em andamento e fora de stand by; revisão aberta (inteira, ou dividida por documento: o pedido
 * vale para o serviço inteiro, T-176) e sem correção já aberta; a tradução anterior do mesmo item e destino com
 * executor principal de fora.
 */
export function podePedirCorrecaoAoTradutor(
  etapas: readonly EtapaDaCorrecao[],
  etapaId: string,
  pessoas: readonly Pick<PessoaEquipe, 'id' | 'tipo'>[],
  contexto: ContextoDaCorrecao,
): boolean {
  if (!coordenacaoEmJobAberto(contexto) || contexto.emStandBy) return false
  const plano = planoDaRodada(etapas, etapaId, 'tradutor')
  if (!plano.ok) return false
  const tradutorId = plano.valor.novas[0].executorId
  return pessoas.some((p) => p.id === tradutorId && p.tipo === 'EXT')
}

// ---------------------------------------------------------------------------
// T-81 R1 e R2: o botão "devolver para EDT"

/**
 * Só na conferência da editoração em andamento e sem divisão (nem linha por documento, nem parte), e só para quem
 * veria "Conferência concluída": o executor dono do serviço ou a coordenação na lista dele, fora de stand by.
 * O que muda ao confirmar é `planoDaRodada(etapas, etapaId, 'edt')`.
 */
export function podeDevolverParaEdt(
  etapa: Pick<EtapaDaCorrecao, 'etapaCod' | 'partes' | 'removida'>,
  parte: ParteParaAcoes,
  linha: Pick<LinhaDaFila, 'situacao' | 'linhaPorArquivo'>,
  contexto: Omit<ContextoDaAcao, 'etapaRemovida'>,
): boolean {
  if (etapa.etapaCod !== ETAPA_CONFERENCIA_EDT || etapaDividida(etapa)) return false
  if (linha.situacao !== 'em_andamento' || linha.linhaPorArquivo) return false
  return acoesDaParte(parte, { ...contexto, etapaRemovida: etapa.removida ?? false }).concluir
}

// ---------------------------------------------------------------------------
// R5: desfazer

/**
 * As partes da etapa que pediu que o pedido concluiu. Sem divisão: a parte única, se concluída. Com revisão dividida
 * (T-176): só as concluídas no instante em que a rodada nasceu ou depois; as que os revisores já tinham concluído
 * antes ficam como estão. Sem a data de uma parte ou da rodada, a parte concluída não entra (nunca reabre às cegas).
 */
function partesConcluidasPeloPedido(pedinte: EtapaDaCorrecao, rodada: readonly EtapaDaCorrecao[]): string[] {
  const concluidas = pedinte.partes.filter((p) => p.concluida)
  if (!etapaDividida(pedinte)) return concluidas.map((p) => p.id)
  const nascimentos = rodada.map((e) => (e.criadaEm ? Date.parse(e.criadaEm) : Number.NaN))
  if (nascimentos.length === 0 || nascimentos.some(Number.isNaN)) return []
  const inicio = Math.min(...nascimentos)
  return concluidas.filter((p) => p.concluidaEm != null && Date.parse(p.concluidaEm) >= inicio).map((p) => p.id)
}

/** O botão "Desfazer correção": só a coordenação (também com stand by), na etapa aberta e sem divisão. */
export function podeDesfazerCorrecao(
  etapas: readonly EtapaDaCorrecao[],
  etapaId: string,
  contexto: ContextoDaCorrecao,
): boolean {
  if (!coordenacaoEmJobAberto(contexto)) return false
  const etapa = etapas.find((e) => e.id === etapaId)
  if (!etapa || etapa.removida || !etapa.correcaoDeId || !abreRodada(etapa)) return false
  // Com uma rodada mais nova viva o banco recusa ("desfaça primeiro a mais nova"): o botão fica só nela.
  if (haRodadaMaisNova(etapas, etapa.correcaoDeId)) return false
  return !etapaConcluida(etapa) && !etapaDividida(etapa)
}

/**
 * O que muda ao desfazer a rodada da etapa `etapaId`, ou o motivo da recusa. Vale para tradutor e editoração. `pagas`:
 * partes com pagamento ao tradutor em vigor (T-198: rodada com parte paga não se desfaz).
 */
export function planoDeDesfazer(
  etapas: readonly EtapaDaCorrecao[],
  etapaId: string,
  pagas: ReadonlySet<string> = new Set(),
): Resultado<PlanoDeDesfazer> {
  const etapa = etapas.find((e) => e.id === etapaId)
  if (!etapa || etapa.removida) return erro(MSG_ETAPA_NAO_ENCONTRADA)
  if (!etapa.correcaoDeId || !abreRodada(etapa)) return erro(MSG_NAO_E_CORRECAO)
  const rodada = rodadaPedidaPor(etapas, etapa.correcaoDeId)
  if (haRodadaMaisNova(etapas, etapa.correcaoDeId)) return erro(MSG_HA_CORRECAO_MAIS_NOVA)
  if (rodada.some((e) => e.partes.some((p) => p.concluida))) return erro(MSG_CORRECAO_COM_CONCLUSAO)
  if (rodada.some((e) => e.partes.some((p) => pagas.has(p.id)))) return erro(MSG_CORRECAO_PAGA)
  if (etapaDividida(etapa)) return erro(MSG_ETAPA_DIVIDIDA)
  const pedinte = etapas.find((e) => e.id === etapa.correcaoDeId)
  if (!pedinte) return erro(MSG_ETAPA_NAO_ENCONTRADA)
  return ok({
    removidas: rodada.map((e) => e.id),
    pedinte: {
      etapaId: pedinte.id,
      partesAReabrir: partesConcluidasPeloPedido(pedinte, rodada),
      comErros: false,
      revisorFinaliza: pedinte.revisorFinaliza || rodada.some((e) => e.revisorFinaliza),
    },
  })
}

// ---------------------------------------------------------------------------
// Os botões da janela do job

export interface BotoesDeCorrecao {
  /** "Pedir correção ao tradutor" (na revisão). */
  pedir: boolean
  /** "Desfazer correção" (na tradução de correção ou na editoração de rodada 2 ou maior). */
  desfazer: boolean
}

/**
 * Os botões de cada etapa da janela, calculados sobre o que está GRAVADO (não sobre o que a pessoa está digitando):
 * as funções do banco leem o gravado. Só as etapas com algum botão entram no mapa.
 */
export function botoesDeCorrecao(
  etapas: readonly EtapaDaCorrecao[],
  pessoas: readonly Pick<PessoaEquipe, 'id' | 'tipo'>[],
  contexto: ContextoDaCorrecao,
): ReadonlyMap<string, BotoesDeCorrecao> {
  const botoes = new Map<string, BotoesDeCorrecao>()
  for (const e of etapas) {
    const b = {
      pedir: podePedirCorrecaoAoTradutor(etapas, e.id, pessoas, contexto),
      desfazer: podeDesfazerCorrecao(etapas, e.id, contexto),
    }
    if (b.pedir || b.desfazer) botoes.set(e.id, b)
  }
  return botoes
}
