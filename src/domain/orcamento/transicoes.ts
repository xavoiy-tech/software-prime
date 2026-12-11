/**
 * Mudanças de situação do orçamento e cadastros pendentes (T-52, N-20).
 * docs/04 "Fluxo" 1 a 4 e "Numeração"; docs/14 §3.2, §5 e §12; protótipo `reservaNum` l. 1720,
 * `recusar` l. 1783, `arqMot` l. 1797, `desarq` l. 1798, `delPed` l. 1823, `apoPad` l. 1776,
 * `apoPadBtn` l. 454, `pasta` l. 413, `cliPorNome` l. 395.
 *
 * O banco só confere fatos simples (arquivado? enviado? tem job?); o status vem de `status.ts`
 * (D-06/D-18/D-19). Aqui ficam as regras que a tela usa para mostrar ou esconder cada botão e a
 * matriz de quem pode cada função, que o teste de permissão do banco percorre também.
 */

import { type Centavos, lerDecimalBR, ValorInvalido } from '../dinheiro'
import type { Perfil } from '../equipe'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '../tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '../verComo'
import type { MotivoArquivamento } from './gravacao'
import type { StatusCalculado } from './status'

export type { MotivoArquivamento }

/** Texto do motivo para a tela e o histórico (docs/04 "Fluxo" 3; "Excluir" virou "Descartar"). */
export const ROTULO_DO_MOTIVO: Readonly<Record<MotivoArquivamento, string>> = {
  recusado: 'O cliente recusou',
  sem_resposta: 'O cliente não respondeu',
  descartado: 'Descartado',
}

/** Motivos que a função de arquivar aceita. "Descartado" só pela função de descartar. */
export const MOTIVOS_AO_ARQUIVAR: readonly MotivoArquivamento[] = ['recusado', 'sem_resposta']

// ---------------------------------------------------------------------------
// Estados em que cada botão aparece

/** R7: arquivar só em "Aguardando aprovação" (igual a `acoesDaLista`). */
export function podeArquivar(status: StatusCalculado): boolean {
  return status === 'Aguardando aprovação'
}

/** R8: reabrir só o que está arquivado. */
export function podeReabrir(status: StatusCalculado): boolean {
  return status === 'Arquivado'
}

/**
 * R9: descartar só antes de enviar. Depois de enviado usa-se Arquivar (motivo certo no histórico);
 * aprovado e arquivado não se descartam.
 */
export function podeDescartar(status: StatusCalculado): boolean {
  return status === 'A completar' || status === 'Aguardando informação do fornecedor' || status === 'Pronto para envio'
}

// ---------------------------------------------------------------------------
// Quem pode (R13, provisório até a rodada N-03)

/** As funções do banco sobre o orçamento (nove da T-52 e a do documento final, T-59), com o mesmo nome de lá. */
export const FUNCOES_DO_ORCAMENTO = [
  'reservar_numero_orcamento',
  'criar_cliente_pendente',
  'acrescentar_solicitante',
  'criar_externo_pendente',
  'marcar_enviado',
  'arquivar_orcamento',
  'reabrir_orcamento',
  'descartar_orcamento',
  'salvar_padrao_cartorio',
  'receber_documento_final',
] as const

export type FuncaoDoOrcamento = (typeof FUNCOES_DO_ORCAMENTO)[number]

const COORDENACAO_E_COMERCIAL: readonly Perfil[] = ['coordenacao', 'comercial']

/**
 * A matriz única. Coordenação e comercial em todas; financeiro e executor em nenhuma (docs/03). O teste
 * de permissão contra o banco lê esta mesma tabela: mudar uma sem a outra quebra o teste.
 * Esconder botão é só conveniência; quem garante é o banco.
 */
export const PERFIS_POR_FUNCAO: Readonly<Record<FuncaoDoOrcamento, readonly Perfil[]>> = {
  reservar_numero_orcamento: COORDENACAO_E_COMERCIAL,
  criar_cliente_pendente: COORDENACAO_E_COMERCIAL,
  acrescentar_solicitante: COORDENACAO_E_COMERCIAL,
  criar_externo_pendente: COORDENACAO_E_COMERCIAL,
  marcar_enviado: COORDENACAO_E_COMERCIAL,
  arquivar_orcamento: COORDENACAO_E_COMERCIAL,
  reabrir_orcamento: COORDENACAO_E_COMERCIAL,
  descartar_orcamento: COORDENACAO_E_COMERCIAL,
  salvar_padrao_cartorio: COORDENACAO_E_COMERCIAL,
  receber_documento_final: COORDENACAO_E_COMERCIAL,
}

/** `perfil` nulo = sem login ou login desativado: não pode nada. */
export function perfilPode(funcao: FuncaoDoOrcamento, perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_POR_FUNCAO[funcao].includes(perfil)
}

// ---------------------------------------------------------------------------
// Nome como chave (cliente, solicitante e fornecedor digitados)

/**
 * Chave para achar o cadastro que já existe: sem espaço sobrando e sem diferença de maiúscula.
 * **Acento diferente continua diferente** ("José" ≠ "Jose"), como o protótipo (`cliPorNome` l. 395).
 * O SQL do banco calcula a mesma chave (`lower` + espaços juntos); o teste do banco confere os mesmos casos.
 */
export function chaveDeNome(texto: string | null | undefined): string {
  return (texto ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
}

// ---------------------------------------------------------------------------
// Padrão do cartório (apostila e reconhecimento de firma)

export type MotivoPadraoInvalido = 'vazio' | 'formato' | 'zero' | 'negativo' | 'casas' | 'grande'

export type ValorPadraoCartorio =
  | { ok: true; centavos: Centavos }
  | { ok: false; motivo: MotivoPadraoInvalido; mensagem: string }

const MENSAGEM_PADRAO: Readonly<Record<MotivoPadraoInvalido, string>> = {
  vazio: 'Informe o valor',
  formato: 'Valor inválido',
  zero: 'O valor precisa ser maior que zero',
  negativo: 'Valor negativo não é permitido',
  casas: 'Use no máximo 2 casas decimais',
  grande: 'Valor grande demais',
}

/**
 * Lê o valor digitado para o padrão do cartório: maior que zero e com no máximo 2 casas
 * (protótipo `apoCartPad` só aceita valor maior que zero; nunca arredonda calado).
 */
export function validarValorPadraoCartorio(texto: string): ValorPadraoCartorio {
  const falha = (motivo: MotivoPadraoInvalido): ValorPadraoCartorio => ({
    ok: false,
    motivo,
    mensagem: MENSAGEM_PADRAO[motivo],
  })
  try {
    const centavos = lerDecimalBR(texto, 2)
    if (centavos === null) return falha('vazio')
    if (centavos === 0) return falha('zero')
    return { ok: true, centavos }
  } catch (e) {
    if (e instanceof ValorInvalido) return falha(e.motivo)
    throw e
  }
}

/**
 * Botão "Salvar R$ X como novo valor padrão" (protótipo `apoPadBtn` l. 454): só com valor maior que
 * zero e diferente do padrão. Padrão ainda não configurado (nulo) com valor maior que zero: aparece.
 */
export function deveOferecerSalvarPadrao(valor: Centavos | null, padrao: Centavos | null): boolean {
  return valor !== null && valor > 0 && valor !== padrao
}

// ---------------------------------------------------------------------------
// Nome da pasta

/**
 * Nome da pasta do trabalho (protótipo `pasta` l. 413; docs/04 "Fluxo" 4): "34396 - Maria"; com job,
 * "21466_34396 - Maria". Sem cliente fica "34396 -", aparado.
 */
export function nomeDaPasta(p: {
  numero: number | string
  clienteNome: string | null | undefined
  numeroJob?: number | string | null
}): string {
  const prefixo = p.numeroJob !== null && p.numeroJob !== undefined && p.numeroJob !== '' ? `${p.numeroJob}_` : ''
  return `${prefixo}${p.numero} - ${p.clienteNome ?? ''}`.trim()
}

// ---------------------------------------------------------------------------
// Mensagem de erro das funções do banco

/**
 * Texto para a tela a partir do erro de uma função do orçamento. As mensagens do banco já vêm em português
 * (`raise exception`): usadas como estão em `P0001` (regra), `PT409` (outra pessoa alterou) e `55P03`
 * (numeração ocupada). Permissão (`42501`) só usa o texto do banco se for o dele ("Você não tem permissão ...");
 * um "permission denied ..." do Postgres (em inglês) vira a frase padrão. Qualquer outro erro vira frase genérica.
 */
export function mensagemDeErroFuncaoOrcamento(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  const mensagem = e?.message ?? ''
  if (e?.code === '42501') {
    return mensagem.startsWith('Você não tem permissão') ? mensagem : 'Você não tem permissão para esta ação.'
  }
  if (['P0001', 'PT409', '55P03'].includes(e?.code ?? '') && mensagem) return mensagem
  return 'Não foi possível concluir. Tente de novo.'
}

// ---------------------------------------------------------------------------
// Botões do rodapé do formulário (N-26)

export type AcaoDoOrcamento = 'enviado' | 'arquivar' | 'reabrir' | 'descartar'

export const ROTULO_DA_ACAO_DO_ORCAMENTO: Readonly<Record<AcaoDoOrcamento, string>> = {
  enviado: 'Enviado',
  arquivar: 'Arquivar',
  reabrir: 'Reabrir',
  descartar: 'Descartar',
}

const FUNCAO_DA_ACAO: Readonly<Record<AcaoDoOrcamento, FuncaoDoOrcamento>> = {
  enviado: 'marcar_enviado',
  arquivar: 'arquivar_orcamento',
  reabrir: 'reabrir_orcamento',
  descartar: 'descartar_orcamento',
}

/**
 * Botões que o orçamento salvo mostra, pelo status e pelo perfil (docs/04 "Fluxo" 2 e 3; protótipo `vOrc` l. 690).
 * "Enviado" só em "Pronto para envio" (nunca enquanto aguarda o fornecedor); "Arquivar" só depois de enviado;
 * "Descartar" só antes de enviar; "Reabrir" só no arquivado. "Aprovado" é da N-32.
 */
export function acoesDoOrcamento(status: StatusCalculado, perfil: Perfil | null): AcaoDoOrcamento[] {
  const todas: AcaoDoOrcamento[] = []
  if (status === 'Pronto para envio') todas.push('enviado')
  if (podeArquivar(status)) todas.push('arquivar')
  if (podeReabrir(status)) todas.push('reabrir')
  if (podeDescartar(status)) todas.push('descartar')
  return todas.filter((a) => perfilPode(FUNCAO_DA_ACAO[a], perfil))
}

/**
 * Confirmação antes de uma ação de um clique que muda a situação do orçamento (T-150, C-02): diz o que acontece.
 * Só o "Enviado" usa este texto; "Arquivar" já pede o motivo e "Descartar" tem a confirmação própria. Nulo = sem
 * confirmação. Não há "voltar" de "Aguardando aprovação" para "Pronto para envio" (ver Perguntas abertas da T-150): o texto não promete desfazer.
 */
export function confirmacaoDaAcao(acao: AcaoDoOrcamento): { pergunta: string; botao: string } | null {
  if (acao !== 'enviado') return null
  return {
    pergunta:
      'Marcar como enviado ao cliente hoje? O orçamento sai de "Pronto para envio", passa para "Aguardando aprovação" e começa a contar os dias sem resposta. O sistema não envia nada ao cliente: só registra o envio. Depois de confirmar, não dá para voltar para "Pronto para envio"; se foi engano, só dá para arquivar, escolhendo um dos motivos disponíveis.',
    botao: 'Confirmar: marcar como enviado',
  }
}

/** Quanto tempo o botão "Descartar" fica pedindo confirmação antes de desarmar sozinho. */
export const TEMPO_DO_DESCARTE_ARMADO_MS = 5000

/** O pedido de confirmação do descarte ainda vale? (desarma depois do tempo; `armadoEm` nulo = não armado). */
export function descarteArmadoVale(armadoEm: number | null, agora: number): boolean {
  return armadoEm !== null && agora - armadoEm < TEMPO_DO_DESCARTE_ARMADO_MS
}
