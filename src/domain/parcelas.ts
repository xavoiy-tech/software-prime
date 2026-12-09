/**
 * Parcelas do job e base do vencimento do cliente (T-83, parte B1; gestao/tarefas/T-83.md §12.3 e §15).
 *
 * Puro: datas 'AAAA-MM-DD', "hoje" e calendário por parâmetro, valores em centavos inteiros e sempre em reais
 * (T-140: sem câmbio nem cotação). Nenhuma função aqui lê o stand by: job sem liberação não tem data-base.
 *
 * Regras provisórias: cada uma mora num ponto só deste arquivo, marcado com "Provisório P-xx" (o número do §15
 * da spec). Mudar a decisão = mudar esse ponto, o teste dele e, quando houver, o espelho no banco (parte B2).
 *
 * Ainda não está ligado ao resto do financeiro: `financeiro.ts`, `faturamento.ts` e `recebimentos.ts` passam a
 * usar estas funções na parte B3, depois da T-140 parte 2.
 */

import { type Calendario, type DataISO, validarData } from './diasUteis'
import { type Centavos, lerDecimalBR, type Moeda, ValorInvalido } from './dinheiro'
import type { Perfil } from './equipe'
import { type CondicaoCobranca, vencimentoCliente } from './financeiro'
import { formatarData, formatarDinheiro } from './formato'

/** Parcelas são sempre em reais (T-140; no banco, `job_parcelas_somente_reais`). */
export const MOEDA_DAS_PARCELAS: Moeda = 'BRL'

// ---------------------------------------------------------------------------
// Base do vencimento: de onde conta o prazo do cliente

/** "entrega" = dia em que o job foi liberado ao cliente; "nota" = emissão da nota que cobra a parcela. */
export type BaseVencimento = 'entrega' | 'nota'

/** Provisório P-01: sem nada marcado, o vencimento conta da entrega (banco: default de `clientes.vencimento_base`). */
export const BASE_VENCIMENTO_PADRAO: BaseVencimento = 'entrega'

/**
 * Base que vale para o job: a ajustada no job; senão a marca **atual** do cliente; senão o padrão.
 * Provisório P-02: o job sem ajuste segue o cliente (não congela a marca na aprovação).
 */
export function baseDoVencimento(doJob: BaseVencimento | null, doCliente: BaseVencimento | null): BaseVencimento {
  return doJob ?? doCliente ?? BASE_VENCIMENTO_PADRAO
}

export interface EntradaDataBase {
  base: BaseVencimento
  /** Dia em que o job foi liberado ao cliente; nulo = ainda não liberado. */
  liberadoEm: DataISO | null
  /** Emissão da nota que cobre a parcela; nulo = ainda sem nota. */
  emissaoNota: DataISO | null
  /** Cliente pessoa física ou documento fiscal "sem emissão". */
  semEmissao: boolean
}

/**
 * Data de onde a contagem parte. Sem a data (não liberado, ou base "nota" sem nota emitida) → `null`.
 * Provisório P-04: pessoa física e "sem emissão" contam sempre da liberação (não há nota).
 */
export function dataBaseDoVencimento({ base, liberadoEm, emissaoNota, semEmissao }: EntradaDataBase): DataISO | null {
  const data = semEmissao || base === 'entrega' ? liberadoEm : emissaoNota
  return data ? validarData(data) : null
}

/** O que o vencimento da parcela precisa saber da condição de pagamento e da base. */
export interface RegraDoVencimento {
  modo: CondicaoCobranca['modo']
  foraOMes: boolean
  base: BaseVencimento
}

/**
 * Vencimento de uma parcela: data-base + dias corridos, passando ao próximo dia útil (`vencimentoCliente`).
 * Provisório P-03: "fora o mês" = fim do mês da data-base + dias (sem dias, 30). Cliente mensal: com base
 * "entrega", fim do mês da entrega + dias (sem dias, 30); com base "nota", emissão + dias.
 * Sem data-base → `null`.
 */
export function vencimentoDaParcela(
  dataBase: DataISO | null,
  dias: number,
  { modo, foraOMes, base }: RegraDoVencimento,
  cal: Calendario,
): DataISO | null {
  if (!Number.isInteger(dias) || dias < 0) throw new RangeError(`Dias da parcela inválidos: ${dias}`)
  const contaDoFimDoMes = modo === 'mensal' ? base === 'entrega' : foraOMes
  return vencimentoCliente(dataBase, { dias, foraOMes: contaDoFimDoMes }, cal)
}

// ---------------------------------------------------------------------------
// Parcelas do job

export interface Parcela {
  /** 1ª, 2ª, … (ordem de vencimento e de abatimento). */
  numero: number
  /** Dias corridos a partir da data-base. */
  dias: number
  valor: Centavos
}

export const MAX_PARCELAS = 12

/** O que as parcelas precisam saber da condição de pagamento do job e do cliente. */
export interface CondicaoDasParcelas {
  modo: CondicaoCobranca['modo']
  /** Dias da condição (parcela única); nulo = sem dias. */
  dias: number | null
  /** Prazos de cada parcela da condição (`condicoes_pagamento.parcelas_dias`): "30/60" = [30, 60]; nulo = uma só. */
  parcelasDias: readonly number[] | null
  clientePessoaFisica: boolean
}

function exigirCentavos(total: Centavos): void {
  if (!Number.isSafeInteger(total) || total < 0) throw new RangeError(`Valor inválido: ${total}`)
}

/**
 * Divide o total em `n` valores iguais em centavos; o centavo que sobra vai na última.
 * Total menor que `n` centavos → uma parcela só. Total zero → nenhuma (trabalho sem cobrança, DD4).
 * Provisório P-05 (banco: `job_parcelas_efetivas` faz a mesma conta).
 */
export function dividirEmParcelas(total: Centavos, n: number): Centavos[] {
  exigirCentavos(total)
  if (!Number.isInteger(n) || n < 1 || n > MAX_PARCELAS) throw new RangeError(`Número de parcelas inválido: ${n}`)
  if (total === 0) return []
  if (total < n) return [total]
  const resto = total % n
  const igual = (total - resto) / n
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? igual + resto : igual))
}

/**
 * Só "nota por job" (nem mensal, nem antecipado), com valor maior que zero e cliente que não é pessoa física
 * tem parcelas. Provisório P-06 (banco: `salvar_cobranca_job`); P-43 para o valor zero.
 */
export function podeTerParcelas({
  modo,
  totalCentavos,
  clientePessoaFisica,
}: {
  modo: CondicaoCobranca['modo']
  totalCentavos: Centavos
  clientePessoaFisica: boolean
}): boolean {
  return modo === 'nota' && totalCentavos > 0 && !clientePessoaFisica
}

/**
 * Parcelas quando ninguém registrou valores: as da condição ("30/60" = 2, "30/60/90" = 3), valores iguais
 * (`dividirEmParcelas`); nos demais casos, parcela única com o valor do job e os dias da condição.
 * Trabalho sem cobrança (total zero) não tem parcela (P-43).
 */
export function parcelasPadrao(total: Centavos, condicao: CondicaoDasParcelas): Parcela[] {
  exigirCentavos(total)
  if (total === 0) return []
  const prazos = condicao.parcelasDias ?? []
  const podeDividir =
    prazos.length >= 2 &&
    podeTerParcelas({ modo: condicao.modo, totalCentavos: total, clientePessoaFisica: condicao.clientePessoaFisica })
  if (podeDividir) {
    const valores = dividirEmParcelas(total, prazos.length)
    if (valores.length === prazos.length) return valores.map((valor, i) => ({ numero: i + 1, dias: prazos[i], valor }))
  }
  return [{ numero: 1, dias: condicao.dias ?? 0, valor: total }]
}

function emOrdem(parcelas: readonly Parcela[]): Parcela[] {
  return [...parcelas].sort((a, b) => a.numero - b.numero)
}

/** As parcelas gravadas no job valem; sem nenhuma gravada, as da condição (`parcelasPadrao`). */
export function parcelasEfetivas(
  gravadas: readonly Parcela[] | null,
  total: Centavos,
  condicao: CondicaoDasParcelas,
): Parcela[] {
  return gravadas && gravadas.length > 0 ? emOrdem(gravadas) : parcelasPadrao(total, condicao)
}

export const MSG_PARCELAS = {
  semCobranca: 'Trabalho sem cobrança não tem parcelas.',
  soNotaPorJob: 'Parcelas só valem para nota por job.',
  maximo: `No máximo ${MAX_PARCELAS} parcelas.`,
  dias: 'Informe os dias de cada parcela.',
  crescentes: 'Os dias das parcelas precisam ser crescentes.',
  valor: 'Informe o valor de cada parcela.',
  maiorQueZero: 'O valor de cada parcela precisa ser maior que zero.',
} as const

export function msgSomaDasParcelas(soma: Centavos, total: Centavos): string {
  return `A soma das parcelas (${formatarDinheiro(soma, MOEDA_DAS_PARCELAS)}) precisa ser igual ao valor do job (${formatarDinheiro(total, MOEDA_DAS_PARCELAS)}).`
}

/** `padrao` verdadeiro: a lista veio vazia e vale o padrão da condição (nada a gravar no job). */
export type LeituraDasParcelas = { ok: true; parcelas: Parcela[]; padrao: boolean } | { ok: false; mensagens: string[] }

const DIAS = /^\d{1,4}$/

/** Valor digitado de uma parcela, em centavos, ou a mensagem do que está errado. */
function lerValorDaParcela(texto: string): { valor: Centavos } | { erro: string } {
  try {
    const valor = lerDecimalBR(texto, 2)
    if (valor === null) return { erro: MSG_PARCELAS.valor }
    return valor > 0 ? { valor } : { erro: MSG_PARCELAS.maiorQueZero }
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    return { erro: e.motivo === 'negativo' ? MSG_PARCELAS.maiorQueZero : e.message }
  }
}

/**
 * Lê as parcelas digitadas no job (dias e valor de cada linha). Lista vazia = volta ao padrão da condição.
 * Confere: quem pode ter parcelas (P-06), no máximo 12, dias inteiros e crescentes, valor maior que zero com
 * até 2 casas e soma igual ao valor do job. O banco (`salvar_cobranca_job`) confere o mesmo, com as mesmas frases.
 */
export function lerParcelas(
  linhas: readonly { diasTexto: string; valorTexto: string }[],
  total: Centavos,
  condicao: CondicaoDasParcelas,
): LeituraDasParcelas {
  exigirCentavos(total)
  if (linhas.length === 0) return { ok: true, parcelas: parcelasPadrao(total, condicao), padrao: true }
  if (total === 0) return { ok: false, mensagens: [MSG_PARCELAS.semCobranca] }
  if (
    !podeTerParcelas({ modo: condicao.modo, totalCentavos: total, clientePessoaFisica: condicao.clientePessoaFisica })
  )
    return { ok: false, mensagens: [MSG_PARCELAS.soNotaPorJob] }
  if (linhas.length > MAX_PARCELAS) return { ok: false, mensagens: [MSG_PARCELAS.maximo] }

  const mensagens = new Set<string>()
  const parcelas: Parcela[] = []
  let anterior: number | null = null
  let soma: Centavos = 0
  let todosOsValores = true
  for (const [i, linha] of linhas.entries()) {
    const diasTexto = linha.diasTexto.trim()
    const dias = DIAS.test(diasTexto) ? Number(diasTexto) : null
    if (dias === null) mensagens.add(MSG_PARCELAS.dias)
    else {
      if (anterior !== null && dias <= anterior) mensagens.add(MSG_PARCELAS.crescentes)
      anterior = dias
    }
    const lido = lerValorDaParcela(linha.valorTexto)
    if ('erro' in lido) {
      mensagens.add(lido.erro)
      todosOsValores = false
      continue
    }
    soma += lido.valor
    if (dias !== null) parcelas.push({ numero: i + 1, dias, valor: lido.valor })
  }

  if (todosOsValores && soma !== total) mensagens.add(msgSomaDasParcelas(soma, total))
  if (mensagens.size > 0) return { ok: false, mensagens: [...mensagens] }
  return { ok: true, parcelas, padrao: false }
}

// ---------------------------------------------------------------------------
// Quem ajusta a cobrança do job

/** Provisório P-07: coordenação, comercial e financeiro ajustam parcelas e base (banco: `salvar_cobranca_job`). */
export const PERFIS_DA_COBRANCA: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']

/** Provisório P-07: só antes da nota; com nota em vigor, estorna a nota primeiro. */
export function podeAjustarCobranca(perfil: Perfil | null, temNotaEmVigor: boolean): boolean {
  return perfil !== null && PERFIS_DA_COBRANCA.includes(perfil) && !temNotaEmVigor
}

// ---------------------------------------------------------------------------
// Notas das parcelas

/** Nota em vigor do job: `parcelaNumero` nulo = nota única (cobre o job inteiro). */
export interface NotaDaParcela {
  parcelaNumero: number | null
}

/**
 * Parcelas que ainda pedem nota. Nota única em vigor cobre todas; senão, as que não têm nota própria.
 * Provisório P-11: o job fica em "A faturar" enquanto esta lista não estiver vazia (ligado na B3).
 */
export function parcelasSemNota(parcelas: readonly Parcela[], notas: readonly NotaDaParcela[]): Parcela[] {
  if (notas.some((n) => n.parcelaNumero === null)) return []
  const comNota = new Set(notas.map((n) => n.parcelaNumero))
  return emOrdem(parcelas).filter((p) => !comNota.has(p.numero))
}

/** Falta nota de alguma parcela (P-11). */
export function faltaNotaDeParcela(parcelas: readonly Parcela[], notas: readonly NotaDaParcela[]): boolean {
  return parcelasSemNota(parcelas, notas).length > 0
}

export type ModoDeEmissao = 'unica' | 'parcela'

/**
 * Como a próxima nota pode ser emitida. Provisório P-09: com 2 ou mais parcelas e nenhuma nota, quem emite
 * escolhe "uma nota com todas" ou "nota desta parcela"; com alguma parcela já faturada sozinha, só por parcela;
 * parcela única, só nota única. Nada mais a faturar → nenhum modo.
 */
export function modosDeEmissao(parcelas: readonly Parcela[], notas: readonly NotaDaParcela[]): ModoDeEmissao[] {
  if (!faltaNotaDeParcela(parcelas, notas)) return []
  if (parcelas.length < 2) return ['unica']
  if (notas.some((n) => n.parcelaNumero !== null)) return ['parcela']
  return ['unica', 'parcela']
}

/**
 * Vencimento de cada parcela de uma nota única, na mesma posição de cada parcela: data-base + dias de cada uma.
 * Provisório P-10: calculado, não digitado.
 */
export function vencimentosDaNotaUnica(
  parcelas: readonly Parcela[],
  dataBase: DataISO | null,
  regra: RegraDoVencimento,
  cal: Calendario,
): (DataISO | null)[] {
  return parcelas.map((p) => vencimentoDaParcela(dataBase, p.dias, regra, cal))
}

/** Provisório P-10: a nota única guarda o vencimento da última parcela. Sem parcela → `null`. */
export function vencimentoGravadoDaNotaUnica(
  parcelas: readonly Parcela[],
  dataBase: DataISO | null,
  regra: RegraDoVencimento,
  cal: Calendario,
): DataISO | null {
  const ordenadas = emOrdem(parcelas)
  if (ordenadas.length === 0) return null
  return vencimentoDaParcela(dataBase, ordenadas[ordenadas.length - 1].dias, regra, cal)
}

/**
 * Texto acrescentado à descrição da nota única: "Parcelas: 1ª R$ 1.000,00, vence 07/04/2027; 2ª …".
 * `vencimentos[i]` é o da `parcelas[i]`. Provisório P-15.
 */
export function textoDasParcelas(parcelas: readonly Parcela[], vencimentos: readonly (DataISO | null)[]): string {
  const itens = comVencimentos(parcelas, vencimentos).map(({ parcela, vencimento }) => {
    const quando = vencimento ? `vence ${formatarData(vencimento)}` : 'sem vencimento'
    return `${parcela.numero}ª ${formatarDinheiro(parcela.valor, MOEDA_DAS_PARCELAS)}, ${quando}`
  })
  return `Parcelas: ${itens.join('; ')}`
}

/** Junta cada parcela ao seu vencimento (mesma posição nas duas listas) e põe na ordem dos números. */
function comVencimentos(
  parcelas: readonly Parcela[],
  vencimentos: readonly (DataISO | null)[],
): { parcela: Parcela; vencimento: DataISO | null }[] {
  if (parcelas.length !== vencimentos.length)
    throw new RangeError(`São ${parcelas.length} parcelas e ${vencimentos.length} vencimentos`)
  return parcelas
    .map((parcela, i) => ({ parcela, vencimento: vencimentos[i] }))
    .sort((a, b) => a.parcela.numero - b.parcela.numero)
}

// ---------------------------------------------------------------------------
// Pagamentos e situação das parcelas

export interface ParcelaPaga extends Parcela {
  pago: Centavos
  saldo: Centavos
}

/**
 * Abate o que o cliente pagou nas parcelas, na ordem (1ª, 2ª, …). O que passa do total não vira crédito.
 * Provisório P-12 (e P-25 para o que passa do total).
 */
export function distribuirPagamentos(parcelas: readonly Parcela[], pagoCentavos: Centavos): ParcelaPaga[] {
  exigirCentavos(pagoCentavos)
  let restante = pagoCentavos
  return emOrdem(parcelas).map((p) => {
    const pago = Math.min(p.valor, restante)
    restante -= pago
    return { ...p, pago, saldo: p.valor - pago }
  })
}

export type SituacaoDaParcela = 'paga' | 'a vencer' | 'vencida' | 'sem vencimento'

export interface ParcelaNoResumo extends ParcelaPaga {
  vencimento: DataISO | null
  situacao: SituacaoDaParcela
}

export interface ResumoDasParcelas {
  parcelas: ParcelaNoResumo[]
  /** Primeira parcela com saldo; nula quando tudo foi pago. */
  proxima: ParcelaNoResumo | null
  /** Vencimento da primeira parcela com saldo (pode ser nulo: sem data-base ainda). */
  proximoVencimento: DataISO | null
  /** Alguma parcela com saldo já venceu. */
  temVencida: boolean
}

/**
 * Situação de cada parcela: sem saldo = paga; sem data = sem vencimento; "vencida" só a partir do dia seguinte
 * ao vencimento (no próprio dia, a vencer). `vencimentos[i]` é o da `parcelas[i]`. Provisório P-12.
 */
export function resumoDasParcelas({
  parcelas,
  vencimentos,
  pagoCentavos,
  hoje,
}: {
  parcelas: readonly Parcela[]
  vencimentos: readonly (DataISO | null)[]
  pagoCentavos: Centavos
  hoje: DataISO
}): ResumoDasParcelas {
  validarData(hoje)
  const pares = comVencimentos(parcelas, vencimentos)
  const pagas = distribuirPagamentos(
    pares.map((x) => x.parcela),
    pagoCentavos,
  )
  const lista = pagas.map((p, i): ParcelaNoResumo => {
    const vencimento = pares[i].vencimento
    let situacao: SituacaoDaParcela
    if (p.saldo === 0) situacao = 'paga'
    else if (vencimento === null) situacao = 'sem vencimento'
    else situacao = vencimento < hoje ? 'vencida' : 'a vencer'
    return { ...p, vencimento, situacao }
  })
  const proxima = lista.find((p) => p.saldo > 0) ?? null
  return {
    parcelas: lista,
    proxima,
    proximoVencimento: proxima?.vencimento ?? null,
    temVencida: lista.some((p) => p.situacao === 'vencida'),
  }
}

export type SituacaoDaCobranca = 'A faturar' | 'Pago' | 'Vencido' | 'A receber'

/**
 * Situação do job liberado, de cliente que recebe nota, olhando as parcelas (a B3 liga em `situacaoFinanceira`,
 * que continua cuidando de job inativo, valor zero, antecipado, pessoa física e "Em produção"):
 * falta nota de alguma parcela → "A faturar", mesmo já pago (P-11, P-17); tudo pago → "Pago";
 * alguma parcela vencida com saldo → "Vencido" (P-12); senão "A receber".
 */
export function situacaoDaCobranca(entrada: {
  parcelas: readonly Parcela[]
  notas: readonly NotaDaParcela[]
  vencimentos: readonly (DataISO | null)[]
  pagoCentavos: Centavos
  hoje: DataISO
}): SituacaoDaCobranca {
  if (faltaNotaDeParcela(entrada.parcelas, entrada.notas)) return 'A faturar'
  const resumo = resumoDasParcelas(entrada)
  if (resumo.proxima === null) return 'Pago'
  return resumo.temVencida ? 'Vencido' : 'A receber'
}
