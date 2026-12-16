/**
 * Total do orçamento (T-44, R1 a R8, R11 e R17).
 * docs/04 "Cálculo de valores"; protótipo `bruto0` l. 476, `temUrg` l. 470, `SEMURG` l. 468,
 * `soApoP` l. 471, `minBase` l. 472, `minCli` l. 473, `bruto` l. 474, `minApl` l. 475, `dscVal` l. 478,
 * `totalCalc` l. 479, `total` l. 513, `arred` l. 1773, `bvValor` l. 520, `dscInfo` l. 522, `tInfo` l. 519.
 *
 * Tudo em inteiros: centavos para valores, escala 2 para percentuais. O único arredondamento é o de
 * `dividirArredondando`/`aplicarPercentual` (meio para cima); a exceção documentada é o "arredondar
 * para o próximo múltiplo de 5", que é um teto exato em inteiros (`arredondarParaCima5`).
 *
 * Nada fixo no código: urgência, mínimo, desconto e B.V. entram por argumento.
 */

import { aplicarPercentual, type Centavos, dividirArredondando, type Moeda } from '../dinheiro'
import { exigirPercentual } from './cotacao'
import { opcoesAtivas, type Servico } from './item'
import type { SubtotalDoItem, TipoDeLinha } from './subtotais'

/** Um item da lista com o subtotal já calculado (de `subtotaisDosItens`, na mesma ordem dos itens). */
export interface ItemComSubtotal {
  servico: Servico
  subtotal: SubtotalDoItem
  /**
   * Mínimo que vem da tabela padrão para este item (T-123; T-174: juramentada de francês), com as posições dos
   * destinos que a tabela marcou (`sujeitoAoMinimo`). Nulo ou ausente = sem mínimo. Vale só sobre o serviço desses
   * destinos (mais a urgência sobre ele), somados em todos os itens do bloco, e não sobre o total.
   */
  minimoDoPadrao?: { valor: Centavos; destinos: readonly number[] } | null
}

/** Serviços sem urgência (`SEMURG` l. 468). */
const SEM_URGENCIA: readonly Servico[] = ['interpretacao', 'apostilamento']

/** Linhas que nunca recebem urgência, em qualquer item: extras de cartório, taxa de serviço e envio (R1). */
const LINHAS_FORA_DA_URGENCIA: readonly TipoDeLinha[] = ['cdt', 'apostila', 'reconhecimento', 'taxa_servico', 'envio']

export type DescontoOuBV = { tipo: 'pct'; pct: number } | { tipo: 'valor'; valor: Centavos }

export interface MinimoDoCliente {
  valor: Centavos
  moeda: Moeda
}

export interface ParametrosDoBloco {
  moeda: Moeda
  urgencia: { ativa: boolean; pct: number | null }
  /** Mínimo vigente (`minimoVigente`); nulo = sem mínimo. */
  minimo: MinimoDoCliente | null
  /** "Não aplicar o mínimo" (`semMin`). */
  dispensarMinimo: boolean
  desconto: DescontoOuBV | null
}

export interface TotalDoBloco {
  moeda: Moeda
  /** A urgência vale neste bloco (`temUrg`): há item que não é Interpretação nem Apostilamento, ou não há itens. */
  urgenciaAplicavel: boolean
  /** O desconto vale neste bloco (zero só com Apostilamento, `soApoP`). */
  descontoPermitido: boolean
  sujeitoAUrgencia: Centavos
  foraDaUrgencia: Centavos
  urgencia: Centavos
  /** R2: sujeito + urgência + fora, antes do mínimo. */
  brutoSemMinimo: Centavos
  /** Mínimo do cliente (sobre o orçamento inteiro), em centavos; zero = sem mínimo. */
  minimoDoCliente: Centavos
  /** Maior mínimo da tabela padrão entre os itens (sobre o serviço dos destinos marcados), em centavos; zero = sem. */
  minimoDoPadrao: Centavos
  /** Soma do serviço dos destinos marcados com a urgência sobre ele: o que o mínimo da tabela padrão compara. */
  baseDoMinimoDoPadrao: Centavos
  /** Quanto falta para a base chegar ao mínimo da tabela padrão (zero se já chegou). Já está em `bruto` se aplicado. */
  elevacaoDoPadrao: Centavos
  /** Algum dos dois mínimos mudaria o total: a tela mostra a frase e a caixa (`minApl`). */
  minimoAplicavel: boolean
  /** O mínimo entrou de fato (aplicável e não dispensado). */
  minimoAplicado: boolean
  /** R3: bruto depois do mínimo, antes do desconto. */
  bruto: Centavos
  desconto: Centavos
  /** R5: bruto − desconto, nunca abaixo de zero. */
  calculado: Centavos
}

export interface AjusteManual {
  /** Digitado − calculado. */
  diferenca: Centavos
  /** Diferença sobre o calculado, escala 2; nulo com calculado zero. */
  pct: number | null
  /** O mesmo percentual com uma casa (escala 1), arredondado uma só vez a partir dos valores: é o que a tela mostra. */
  pctUmaCasa: number | null
}

export interface ValorDoBV {
  valor: Centavos
  /** Total − B.V.; pode ficar negativo (pergunta 7). */
  liquido: Centavos
  /** Percentual sobre o total (escala 2); nulo com total zero. */
  pct: number | null
  /** O mesmo percentual com uma casa (escala 1), arredondado uma só vez a partir dos valores. */
  pctUmaCasa: number | null
}

export interface EquivalenteDoDesconto {
  /** Desconto em dinheiro. */
  valor: Centavos
  /** Desconto em % do bruto (escala 2); nulo com bruto zero ou sem desconto. */
  pct: number | null
  /** O mesmo percentual com uma casa (escala 1), arredondado uma só vez a partir dos valores: é o que a tela mostra. */
  pctUmaCasa: number | null
}

function exigirCentavos(x: number, nome: string): void {
  if (!Number.isSafeInteger(x)) throw new Error(`${nome} precisa ser inteiro: ${x}`)
  if (x < 0) throw new Error(`${nome} não pode ser negativo: ${x}`)
}

function somar(a: number, b: number): number {
  const s = a + b
  if (!Number.isSafeInteger(s)) throw new Error(`resultado fora do limite seguro: ${s}`)
  return s
}

/** Urgência só vale se há item que não seja Interpretação nem Apostilamento, ou se ainda não há itens (`temUrg`). */
export function urgenciaAplicavel(servicos: readonly Servico[]): boolean {
  return servicos.length === 0 || servicos.some((s) => !SEM_URGENCIA.includes(s))
}

/** Desconto zero em orçamento só de Apostilamento (`soApoP`); vale por opção. */
export function descontoPermitido(servicos: readonly Servico[]): boolean {
  return !(servicos.length > 0 && servicos.every((s) => s === 'apostilamento'))
}

/** Situação do registro, como no protótipo (`p.status`); sem situação = ainda orçamento. */
export type SituacaoParaMinimo = 'orcamento' | 'aprovado' | 'recusado' | 'cancelado' | 'entregue'

/**
 * Qual mínimo vale (`minBase` l. 472): o já congelado no orçamento; senão o do cadastro do cliente
 * só enquanto a situação é "orçamento" (ou ainda não há situação); aprovado, recusado, cancelado ou
 * entregue sem mínimo congelado = nenhum. O congelamento é da aprovação (N-31).
 */
export function minimoVigente(
  congelado: MinimoDoCliente | null,
  cadastro: MinimoDoCliente | null,
  situacao: SituacaoParaMinimo | null,
): MinimoDoCliente | null {
  if (congelado) return congelado
  return situacao === null || situacao === 'orcamento' ? cadastro : null
}

/** Quanto do subtotal está sujeito à urgência e quanto fica fora dela (R1). */
function separarPelaUrgencia(itens: readonly ItemComSubtotal[], moeda: Moeda): { sujeito: Centavos; fora: Centavos } {
  let sujeito = 0
  let fora = 0
  for (const { servico, subtotal } of itens) {
    if (subtotal.moeda !== moeda) throw new Error(`não é possível somar ${subtotal.moeda} com ${moeda}`)
    let soma = 0
    const itemSemUrgencia = SEM_URGENCIA.includes(servico)
    for (const l of subtotal.linhas) {
      exigirCentavos(l.centavos, 'valor da linha')
      soma = somar(soma, l.centavos)
      if (itemSemUrgencia || LINHAS_FORA_DA_URGENCIA.includes(l.tipo)) fora = somar(fora, l.centavos)
      else sujeito = somar(sujeito, l.centavos)
    }
    if (soma !== subtotal.total) throw new Error('o total do item não bate com a soma das linhas')
  }
  return { sujeito, fora }
}

/**
 * R1 a R5: total de um bloco (o orçamento sem opções, ou uma opção). Chame `subtotaisDosItens`
 * uma vez para a lista inteira e só depois separe por opção.
 */
export function totalDoBloco(itens: readonly ItemComSubtotal[], p: ParametrosDoBloco): TotalDoBloco {
  const servicos = itens.map((i) => i.servico)
  const { sujeito, fora } = separarPelaUrgencia(itens, p.moeda)

  // R1: urgência só sobre a parte sujeita, arredondada em centavos (pergunta 1)
  const temUrgencia = urgenciaAplicavel(servicos)
  let urgencia = 0
  const urgenciaVale = p.urgencia.ativa && temUrgencia && p.urgencia.pct !== null
  if (urgenciaVale && p.urgencia.pct !== null) {
    exigirPercentual(p.urgencia.pct)
    urgencia = aplicarPercentual(sujeito, p.urgencia.pct)
  }
  const brutoSemMinimo = somar(somar(sujeito, urgencia), fora)

  // R3: mínimos depois da urgência e antes do desconto
  let minimoDoCliente = 0
  if (p.minimo) {
    exigirCentavos(p.minimo.valor, 'valor mínimo do cliente')
    minimoDoCliente = p.minimo.valor
  }
  // T-174: o mínimo da tabela padrão vale só sobre o serviço dos destinos que a tabela marcou, somados no bloco, mais a
  // urgência sobre essa base (um só arredondamento). Os extras e a legendagem somam por fora, depois do mínimo.
  let minimoDoPadrao = 0
  let baseDoPadrao = 0
  let baseSujeitaAUrgencia = 0
  for (const i of itens) {
    const m = i.minimoDoPadrao
    if (m == null || m.destinos.length === 0) continue
    exigirCentavos(m.valor, 'valor mínimo da tabela padrão')
    minimoDoPadrao = Math.max(minimoDoPadrao, m.valor)
    for (const l of i.subtotal.linhas) {
      if (l.tipo !== 'servico' || !m.destinos.includes(l.destino ?? 0)) continue
      baseDoPadrao = somar(baseDoPadrao, l.centavos)
      if (!SEM_URGENCIA.includes(i.servico)) baseSujeitaAUrgencia = somar(baseSujeitaAUrgencia, l.centavos)
    }
  }
  const urgenciaDaBase =
    urgenciaVale && p.urgencia.pct !== null ? aplicarPercentual(baseSujeitaAUrgencia, p.urgencia.pct) : 0
  const baseDoMinimoDoPadrao = somar(baseDoPadrao, urgenciaDaBase)
  const elevacaoDoPadrao = Math.max(0, minimoDoPadrao - baseDoMinimoDoPadrao)
  const aposPadrao = somar(brutoSemMinimo, elevacaoDoPadrao)
  const comMinimoDoCliente = Math.max(aposPadrao, minimoDoCliente)
  const minimoAplicavel = comMinimoDoCliente > brutoSemMinimo
  const minimoAplicado = minimoAplicavel && !p.dispensarMinimo
  const bruto = minimoAplicado ? comMinimoDoCliente : brutoSemMinimo

  // R4: desconto (zero só com Apostilamento)
  const permitido = descontoPermitido(servicos)
  let desconto = 0
  if (permitido && p.desconto) {
    if (p.desconto.tipo === 'pct') {
      exigirPercentual(p.desconto.pct)
      desconto = aplicarPercentual(bruto, p.desconto.pct)
    } else {
      exigirCentavos(p.desconto.valor, 'desconto')
      desconto = p.desconto.valor
    }
  }

  // R5: nunca abaixo de zero
  const calculado = Math.max(0, bruto - desconto)
  return {
    moeda: p.moeda,
    urgenciaAplicavel: temUrgencia,
    descontoPermitido: permitido,
    sujeitoAUrgencia: sujeito,
    foraDaUrgencia: fora,
    urgencia,
    brutoSemMinimo,
    minimoDoCliente,
    minimoDoPadrao,
    baseDoMinimoDoPadrao,
    elevacaoDoPadrao,
    minimoAplicavel,
    minimoAplicado,
    bruto,
    desconto,
    calculado,
  }
}

/**
 * Percentual `parte` de `base` com `casas` decimais (2 ou 1), arredondado UMA vez (meio para cima) direto
 * dos valores. Nunca derive a escala 1 da escala 2: 12,449% viraria 12,45% e depois 12,5%, e não 12,4%.
 */
function percentualDe(parte: Centavos, base: Centavos, casas: 1 | 2 = 2): number | null {
  if (base === 0) return null
  const fator = casas === 2 ? 10_000 : 1_000
  const x = parte * fator
  if (!Number.isSafeInteger(x)) throw new Error(`resultado fora do limite seguro: ${x}`)
  return dividirArredondando(x, base)
}

/**
 * R4 (`dscInfo` l. 522): desconto em % mostra o valor em dinheiro; desconto em valor mostra o % do bruto.
 * `permitido` vem de `TotalDoBloco.descontoPermitido`: em orçamento só de Apostilamento o desconto
 * não existe, então nada é mostrado (zero e sem percentual).
 */
export function equivalenteDoDesconto(
  desconto: DescontoOuBV | null,
  bruto: Centavos,
  permitido: boolean,
): EquivalenteDoDesconto {
  exigirCentavos(bruto, 'bruto')
  if (!desconto || !permitido) return { valor: 0, pct: null, pctUmaCasa: null }
  if (desconto.tipo === 'pct') {
    exigirPercentual(desconto.pct)
    return {
      valor: aplicarPercentual(bruto, desconto.pct),
      pct: desconto.pct,
      pctUmaCasa: dividirArredondando(desconto.pct, 10),
    }
  }
  exigirCentavos(desconto.valor, 'desconto')
  return {
    valor: desconto.valor,
    pct: percentualDe(desconto.valor, bruto),
    pctUmaCasa: percentualDe(desconto.valor, bruto, 1),
  }
}

/** R6 (`tInfo` l. 519): diferença entre o digitado e o calculado, em valor e em % do calculado. */
export function ajusteManual(calculado: Centavos, digitado: Centavos): AjusteManual {
  exigirCentavos(calculado, 'total calculado')
  exigirCentavos(digitado, 'total digitado')
  const diferenca = digitado - calculado
  return { diferenca, pct: percentualDe(diferenca, calculado), pctUmaCasa: percentualDe(diferenca, calculado, 1) }
}

/** Valor de R$ 5,00, em centavos. */
const CINCO_UNIDADES = 500

/**
 * R7 (`arred` l. 1773): próximo múltiplo de R$ 5,00, para cima; múltiplo exato fica igual.
 * É teto exato em inteiros, sem divisão arredondada: 10499 → 10500; 10500 → 10500; 10501 → 11000.
 * Vale sobre o total CALCULADO (quem chama passa o calculado, nunca o digitado).
 */
export function arredondarParaCima5(centavos: Centavos): Centavos {
  exigirCentavos(centavos, 'total')
  const resto = centavos % CINCO_UNIDADES
  return resto === 0 ? centavos : somar(centavos, CINCO_UNIDADES - resto)
}

/** R8 (`bvValor` l. 520, `bvInfo` l. 521): B.V. sobre o total final e o líquido da empresa. Sem B.V. = zero. */
export function valorDoBV(total: Centavos, bv: DescontoOuBV | null): ValorDoBV {
  exigirCentavos(total, 'total')
  if (!bv) return { valor: 0, liquido: total, pct: null, pctUmaCasa: null }
  let valor: Centavos
  let pct: number | null
  let pctUmaCasa: number | null
  if (bv.tipo === 'pct') {
    exigirPercentual(bv.pct)
    valor = aplicarPercentual(total, bv.pct)
    pct = bv.pct
    pctUmaCasa = dividirArredondando(bv.pct, 10)
  } else {
    exigirCentavos(bv.valor, 'B.V.')
    valor = bv.valor
    pct = percentualDe(valor, total)
    pctUmaCasa = percentualDe(valor, total, 1)
  }
  return { valor, liquido: total - valor, pct, pctUmaCasa }
}

/** R6 e R17: o total digitado não existe com opções nem com valor por arquivo. */
export function podeDigitarTotal(comOpcoes: boolean, itens: readonly unknown[], valorPorArquivo: boolean): boolean {
  return !opcoesAtivas(comOpcoes, itens) && !valorPorArquivo
}
