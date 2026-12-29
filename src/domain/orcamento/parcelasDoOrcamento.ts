/**
 * Parcelas combinadas no orçamento (T-83, parte B5-1; gestao/tarefas/T-83.md §12.7 e §15, P-47 a P-53).
 *
 * O consultor combina o valor de cada parcela **menos a última**; a última é sempre "o que sobrar":
 * valor aprovado menos as anteriores, em centavos inteiros (sem arredondar). Opção escolhida, mínimo do cliente,
 * desconto, urgência e total manual mudam o total, nunca as parcelas digitadas. Os prazos (dias) saem da
 * condição de pagamento, não do orçamento (`condicoes_pagamento.parcelas_dias`). Sem combinar nada, a lista fica
 * vazia: nada é gravado e o job nasce sem `job_parcelas` (vale o padrão da condição, `parcelas.ts`).
 *
 * Puro: valores em centavos inteiros e sempre em reais (T-140). Nenhuma conta de data aqui (o vencimento vem
 * depois da liberação, em `parcelas.ts`); stand by não é lido. `parcelasDoJob` é o espelho do gatilho
 * `job_parcelas_do_orcamento` do banco (parte B5-2): mesmos casos e mesmas frases nos dois testes.
 *
 * Cada decisão provisória mora num ponto só, marcada com "Provisório P-xx" (número do §15 da spec).
 */

import { type Centavos, deNumericBanco, lerDecimalBR, paraNumericBanco, ValorInvalido } from '../dinheiro'
import { formatarDinheiro } from '../formato'
import {
  type CondicaoDasParcelas,
  MAX_PARCELAS,
  MOEDA_DAS_PARCELAS,
  MSG_PARCELAS,
  type Parcela,
  podeTerParcelas,
} from '../parcelas'

/** Uma parcela combinada no orçamento. `valor` nulo só na última = "o que sobrar" (P-48). */
export interface ParcelaCombinada {
  numero: number
  valor: Centavos | null
}

/** O que o orçamento precisa saber da condição de pagamento para as parcelas. */
export type CondicaoDoOrcamento = Pick<CondicaoDasParcelas, 'modo' | 'parcelasDias'>

export const MSG_PARCELAS_DO_ORCAMENTO = {
  valorDasAnteriores: 'Informe o valor de cada parcela, menos a última.',
  ultimaSemValor: 'A última parcela não leva valor: ela é o que sobra.',
  outraCondicao: 'O número de parcelas não confere com a condição de pagamento. Refaça as parcelas do orçamento.',
  pessoaFisica:
    'Este cliente é pessoa física, que não tem parcelas, e o orçamento ainda guarda parcelas combinadas. Clique em "Editar orçamento", depois em "Salvar" (o sistema mostra o que sai) e aprove de novo.',
} as const

/** Frase de P-49: a aprovação é recusada, sem ajuste automático. */
export function msgSomaPassaDoValor(soma: Centavos, valorAprovado: Centavos): string {
  return `A soma das parcelas (${formatarDinheiro(soma, MOEDA_DAS_PARCELAS)}) precisa ficar abaixo do valor aprovado (${formatarDinheiro(valorAprovado, MOEDA_DAS_PARCELAS)}). Corrija as parcelas do orçamento.`
}

function exigirCentavos(valor: Centavos): void {
  if (!Number.isSafeInteger(valor) || valor < 0) throw new RangeError(`Valor inválido: ${valor}`)
}

// ---------------------------------------------------------------------------
// Quem pode combinar

/**
 * Prazos de cada parcela da condição, ou `null` se ela não tem parcelas.
 * Provisório P-47: só condição de nota por job com 2 ou mais prazos (hoje 30/60 e 30/60/90); os prazos vêm da
 * condição, não do orçamento (banco: `salvar_orcamento_e_parcelas`).
 */
export function prazosDaCondicao(condicao: CondicaoDoOrcamento): number[] | null {
  const prazos = condicao.parcelasDias
  if (condicao.modo !== 'nota' || !prazos || prazos.length < 2 || prazos.length > MAX_PARCELAS) return null
  return [...prazos]
}

/**
 * Provisório P-47: condição com prazos de parcela, nota por job, cliente que não é pessoa física e orçamento
 * comum (o interno é trabalho sem cobrança). O valor só é conhecido na aprovação: aqui conta como "maior que zero"
 * (a regra de modo e pessoa física é a de `podeTerParcelas`).
 */
export function podeCombinarParcelas({
  condicao,
  clientePessoaFisica,
  orcamentoInterno,
}: {
  condicao: CondicaoDoOrcamento
  clientePessoaFisica: boolean
  orcamentoInterno: boolean
}): boolean {
  if (orcamentoInterno) return false
  if (prazosDaCondicao(condicao) === null) return false
  return podeTerParcelas({ modo: condicao.modo, totalCentavos: 1, clientePessoaFisica })
}

// ---------------------------------------------------------------------------
// Leitura do que o consultor digitou

export type LeituraDasParcelasCombinadas =
  | { ok: true; parcelas: ParcelaCombinada[] }
  | { ok: false; mensagens: string[] }

/**
 * Lê os valores digitados nas parcelas **menos a última** (`valoresTexto` tem `nParcelas - 1` textos; a última não
 * tem campo) e devolve as `nParcelas` parcelas, a última com `valor: null`.
 * Provisório P-48: valor em reais, 2 casas, maior que zero. Vazio, zero, negativo, mais de 2 casas e texto livre
 * são recusados com a frase do campo; mensagem repetida aparece uma vez só.
 */
export function lerParcelasCombinadas(
  valoresTexto: readonly string[],
  nParcelas: number,
): LeituraDasParcelasCombinadas {
  if (!Number.isInteger(nParcelas) || nParcelas < 2 || nParcelas > MAX_PARCELAS)
    throw new RangeError(`Número de parcelas inválido: ${nParcelas}`)
  if (valoresTexto.length !== nParcelas - 1)
    throw new RangeError(`Esperados ${nParcelas - 1} valores (todos menos o da última), vieram ${valoresTexto.length}`)

  const mensagens = new Set<string>()
  const parcelas: ParcelaCombinada[] = []
  for (const [i, texto] of valoresTexto.entries()) {
    try {
      const valor = lerDecimalBR(texto, 2)
      if (valor === null) mensagens.add(MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores)
      else if (valor <= 0) mensagens.add(MSG_PARCELAS.maiorQueZero)
      else parcelas.push({ numero: i + 1, valor })
    } catch (e) {
      if (!(e instanceof ValorInvalido)) throw e
      mensagens.add(MSG_DO_VALOR[e.motivo])
    }
  }
  if (mensagens.size > 0) return { ok: false, mensagens: [...mensagens] }
  return { ok: true, parcelas: [...parcelas, { numero: nParcelas, valor: null }] }
}

const MSG_DO_VALOR: Record<ValorInvalido['motivo'], string> = {
  formato: MSG_PARCELAS.valorInvalido,
  casas: MSG_PARCELAS.casas,
  negativo: MSG_PARCELAS.maiorQueZero,
  grande: MSG_PARCELAS.valorGrande,
}

// ---------------------------------------------------------------------------
// A última parcela

export type ResultadoUltimaParcela =
  | { ok: true; valor: Centavos }
  | { ok: false; mensagem: string; motivo: 'semCobranca' | 'semSobra' | 'invalida' }

/** Anteriores com valor inteiro maior que zero e última sem valor; devolve a soma das anteriores ou a frase do erro. */
function somarAnteriores(combinadas: readonly ParcelaCombinada[]): { soma: Centavos } | { erro: string } {
  if (combinadas.length === 0) throw new RangeError('Sem parcelas combinadas: não há última parcela.')
  const emOrdem = [...combinadas].sort((a, b) => a.numero - b.numero)
  const ultima = emOrdem[emOrdem.length - 1]
  if (ultima.valor !== null) return { erro: MSG_PARCELAS_DO_ORCAMENTO.ultimaSemValor }
  let soma: Centavos = 0
  for (const p of emOrdem.slice(0, -1)) {
    if (p.valor === null) return { erro: MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores }
    exigirCentavos(p.valor)
    if (p.valor === 0) return { erro: MSG_PARCELAS.maiorQueZero }
    soma += p.valor
  }
  return { soma }
}

/**
 * Valor da última parcela = valor aprovado menos as anteriores, em centavos inteiros.
 * Provisório P-49: se não sobrar ao menos R$ 0,01, recusa (não se ajusta dinheiro sozinho). Valor aprovado zero
 * (trabalho sem cobrança, P-43) não tem parcelas. `combinadas` precisa ter ao menos uma parcela (sem combinar
 * nada, quem chama nem chega aqui).
 */
export function ultimaParcela(combinadas: readonly ParcelaCombinada[], total: Centavos): ResultadoUltimaParcela {
  exigirCentavos(total)
  const anteriores = somarAnteriores(combinadas)
  if ('erro' in anteriores) return { ok: false, mensagem: anteriores.erro, motivo: 'invalida' }
  if (total === 0) return { ok: false, mensagem: MSG_PARCELAS.semCobranca, motivo: 'semCobranca' }
  if (anteriores.soma >= total)
    return { ok: false, mensagem: msgSomaPassaDoValor(anteriores.soma, total), motivo: 'semSobra' }
  return { ok: true, valor: total - anteriores.soma }
}

// ---------------------------------------------------------------------------
// Do orçamento para o job

export type ResultadoParcelasDoJob = { ok: true; parcelas: Parcela[] } | { ok: false; mensagem: string }

/**
 * As parcelas que o job recebe na aprovação (`job_parcelas`): dias da condição, valores combinados e a última
 * com o que sobra. Espelho do gatilho `job_parcelas_do_orcamento` (P-47 a P-49, P-53): sem parcelas combinadas
 * devolve lista vazia (o job nasce sem `job_parcelas`, vale o padrão da condição, P-48). Cada aprovação usa as
 * parcelas do orçamento **daquele momento**, com o valor da aprovação (P-53). O resultado passa em `lerParcelas`.
 */
export function parcelasDoJob(
  combinadas: readonly ParcelaCombinada[],
  total: Centavos,
  prazos: readonly number[],
): ResultadoParcelasDoJob {
  exigirCentavos(total)
  if (combinadas.length === 0) return { ok: true, parcelas: [] }
  if (total === 0) return { ok: false, mensagem: MSG_PARCELAS.semCobranca }
  if (prazos.length < 2 || prazos.length > MAX_PARCELAS) return { ok: false, mensagem: MSG_PARCELAS.soNotaPorJob }
  if (combinadas.length !== prazos.length) return { ok: false, mensagem: MSG_PARCELAS_DO_ORCAMENTO.outraCondicao }
  const ultima = ultimaParcela(combinadas, total)
  if (!ultima.ok) return { ok: false, mensagem: ultima.mensagem }
  const emOrdem = [...combinadas].sort((a, b) => a.numero - b.numero)
  const parcelas = emOrdem.map((p, i) => ({
    numero: i + 1,
    dias: prazos[i],
    valor: i === emOrdem.length - 1 ? ultima.valor : (p.valor as Centavos),
  }))
  return { ok: true, parcelas }
}

export type ConferenciaDaAprovacao = { ok: true } | { ok: false; mensagem: string }

/**
 * Confere antes de aprovar (botão Aprovar, com o valor que vai ser enviado): sem parcelas combinadas, aprova
 * sempre; com elas, recusa valor zero, condição sem prazos de parcela (ou trocada para outro número de parcelas
 * depois de gravar), pessoa física e última sem sobra (P-47, P-49, P-52). O banco confere de novo no gatilho.
 */
export function conferirNaAprovacao({
  combinadas,
  valorAprovado,
  condicao,
  clientePessoaFisica,
}: {
  combinadas: readonly ParcelaCombinada[]
  valorAprovado: Centavos
  condicao: CondicaoDoOrcamento
  clientePessoaFisica: boolean
}): ConferenciaDaAprovacao {
  exigirCentavos(valorAprovado)
  if (combinadas.length === 0) return { ok: true }
  if (valorAprovado === 0) return { ok: false, mensagem: MSG_PARCELAS.semCobranca }
  if (clientePessoaFisica) return { ok: false, mensagem: MSG_PARCELAS_DO_ORCAMENTO.pessoaFisica }
  const prazos = prazosDaCondicao(condicao)
  if (prazos === null) return { ok: false, mensagem: MSG_PARCELAS.soNotaPorJob }
  const r = parcelasDoJob(combinadas, valorAprovado, prazos)
  return r.ok ? { ok: true } : { ok: false, mensagem: r.mensagem }
}

/**
 * Avisos do formulário, por opção do orçamento ("Na Opção 2 a soma das parcelas passa do valor."): só as opções
 * em que as anteriores não deixam sobrar R$ 0,01. Só avisa; quem bloqueia é a aprovação (P-49). Sem parcelas
 * combinadas ou com opção de valor zero, não há aviso.
 */
export function avisosPorOpcao(
  combinadas: readonly ParcelaCombinada[],
  totais: readonly { rotulo: string; total: Centavos }[],
): string[] {
  if (combinadas.length === 0) return []
  return totais
    .filter(({ total }) => {
      const r = ultimaParcela(combinadas, total)
      return !r.ok && r.motivo === 'semSobra'
    })
    .map(({ rotulo }) => `Na ${rotulo} a soma das parcelas passa do valor.`)
}

// ---------------------------------------------------------------------------
// Trocar a condição ou o cliente

/**
 * Provisório P-52: ao trocar a condição (ou o cliente), as parcelas combinadas só ficam se a condição nova tem o
 * mesmo número de prazos e o cliente ainda pode ter parcelas; senão somem (a lista vazia volta ao padrão).
 */
export function parcelasAoMudarCondicao(
  combinadas: readonly ParcelaCombinada[],
  condicaoNova: CondicaoDoOrcamento,
  clientePessoaFisica: boolean,
): ParcelaCombinada[] {
  const prazos = prazosDaCondicao(condicaoNova)
  const elegivel = podeCombinarParcelas({ condicao: condicaoNova, clientePessoaFisica, orcamentoInterno: false })
  if (!elegivel || prazos === null || prazos.length !== combinadas.length) return []
  return combinadas.map((p) => ({ ...p }))
}

// ---------------------------------------------------------------------------
// Ida e volta com o banco (`orcamento_parcelas`: numero e valor numeric(14,2), nulo = o que sobrar)

/** Linha como o banco guarda: `valor` em texto decimal exato ("1000.00"), nulo na última. */
export interface ParcelaParaEnvio {
  numero: number
  valor: string | null
}

/** Para gravar: centavos viram texto decimal exato (`paraNumericBanco`), sem passar por float. */
export function parcelasParaEnvio(combinadas: readonly ParcelaCombinada[]): ParcelaParaEnvio[] {
  return combinadas.map((p) => ({ numero: p.numero, valor: p.valor === null ? null : paraNumericBanco(p.valor, 2) }))
}

/** Do banco para o formulário (aceita texto ou número JSON do PostgREST), em ordem de `numero`. */
export function parcelasDeLinhas(
  linhas: readonly { numero: number; valor: string | number | null }[] | null | undefined,
): ParcelaCombinada[] {
  return [...(linhas ?? [])]
    .sort((a, b) => a.numero - b.numero)
    .map((l) => ({ numero: l.numero, valor: deNumericBanco(l.valor, 2) }))
}
