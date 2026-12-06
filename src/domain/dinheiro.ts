// Dinheiro: o único lugar que lê, formata, converte e arredonda valores (AGENTS.md regra 3, docs/14 §1.2).
//
// Escalas (sempre inteiros, nunca float):
// - escala 2 = centavos: totais, valores a receber e a pagar (banco: numeric(14,2)). R$ 1.234,56 = 123456.
// - escala 4 = preço unitário por palavra, lauda, página (banco: numeric(14,4)). R$ 0,0850 = 850; R$ 35,10 = 351000.
// - percentual na escala 2 (banco: numeric(6,2)): 15,5% = 1550; 100% = 10000.
//
// Por que não há float: 0,1 + 0,2 não dá 0,3 em float, e o protótipo lia "1.234,56" como 1,234
// (docs/12 §5 bug 1). Aqui o texto é lido em partes (inteira e fração) e as contas são entre inteiros
// seguros; a única divisão é a de `dividirArredondando`, feita com resto inteiro.
//
// Moedas: valor anda sempre com a moeda. Não existe conversão entre moedas e somar BRL com USD
// é erro (docs/12 §5 bug 2).

export type Moeda = 'BRL' | 'USD'

export const MOEDAS: readonly Moeda[] = ['BRL', 'USD']

/** Confere texto vindo do banco ou da tela antes de tratá-lo como moeda. */
export function ehMoeda(x: unknown): x is Moeda {
  return typeof x === 'string' && (MOEDAS as readonly string[]).includes(x)
}

/** Casas decimais suportadas: 2 (centavos) ou 4 (preço unitário). */
export type Casas = 2 | 4

export interface Valor {
  centavos: number
  moeda: Moeda
}

export type MotivoValorInvalido = 'formato' | 'casas' | 'negativo' | 'grande'

/** Valor que não pode ser aceito; a mensagem já está em português para a tela. */
export class ValorInvalido extends Error {
  readonly motivo: MotivoValorInvalido

  constructor(motivo: MotivoValorInvalido, casas?: Casas) {
    super(mensagemValorInvalido(motivo, casas))
    this.name = 'ValorInvalido'
    this.motivo = motivo
  }
}

function mensagemValorInvalido(motivo: MotivoValorInvalido, casas?: Casas): string {
  switch (motivo) {
    case 'formato':
      return 'Valor inválido'
    case 'casas':
      return `Use no máximo ${casas ?? 2} casas decimais`
    case 'negativo':
      return 'Valor negativo não é permitido'
    case 'grande':
      return 'Valor grande demais'
  }
}

/** Fator de cada escala (inteiro exato). */
const FATOR: Record<Casas, number> = { 2: 100, 4: 10000 }

/** numeric(14,x) guarda no máximo 14 dígitos: na escala, o valor absoluto fica abaixo de 10^14. */
const LIMITE_COLUNA = 100_000_000_000_000

function exigirInteiro(x: number, nome = 'valor'): void {
  if (!Number.isSafeInteger(x)) throw new Error(`${nome} precisa ser inteiro: ${x}`)
}

function exigirCasas(casas: number): asserts casas is Casas {
  if (casas !== 2 && casas !== 4) throw new Error(`casas decimais precisam ser 2 ou 4: ${casas}`)
}

/** Sem -0: o zero é sempre o mesmo. */
function semMenosZero(x: number): number {
  return x === 0 ? 0 : x
}

type Analise = { ok: true; valor: number } | { ok: false; motivo: MotivoValorInvalido }

/**
 * Monta o inteiro na escala a partir dos dígitos já separados (sem conta em float).
 * Recusa mais casas que o permitido (não arredonda) e valores acima do limite da coluna.
 */
function montar(negativo: boolean, digitosInteiros: string, fracao: string, casas: Casas): Analise {
  if (fracao.length > casas) return { ok: false, motivo: 'casas' }
  const inteiros = digitosInteiros.replace(/^0+(?=\d)/, '')
  if (inteiros.length > 14 - casas) return { ok: false, motivo: 'grande' }
  const valor = Number(inteiros) * FATOR[casas] + Number(fracao.padEnd(casas, '0'))
  if (valor >= LIMITE_COLUNA) return { ok: false, motivo: 'grande' }
  return { ok: true, valor: semMenosZero(negativo ? -valor : valor) }
}

const DECIMAL_BR = /^(-)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?$/

function analisar(texto: string, casas: Casas, permitirNegativo: boolean): Analise {
  const limpo = texto.replace(/US\$|R\$/gi, '').replace(/[\s ]/g, '')
  const m = DECIMAL_BR.exec(limpo)
  if (!m) return { ok: false, motivo: 'formato' }
  const r = montar(Boolean(m[1]), m[2].replace(/\./g, ''), m[3] ?? '', casas)
  if (r.ok && m[1] && !permitirNegativo) return { ok: false, motivo: 'negativo' }
  return r
}

/**
 * Lê um valor digitado no formato brasileiro e devolve o inteiro na escala pedida.
 * Aceita "1.234,56", "1234,5", "12", com ou sem "R$"/"US$"; ponto só vale como milhar.
 * Vazio (ou só espaços) → null. Inválido → lança `ValorInvalido` com o motivo.
 * Mais casas que `casas` é recusado (o banco não guardaria a casa extra).
 */
export function lerDecimalBR(
  texto: string,
  casas: Casas,
  { permitirNegativo = false }: { permitirNegativo?: boolean } = {},
): number | null {
  exigirCasas(casas)
  if (texto.trim() === '') return null
  const r = analisar(texto, casas, permitirNegativo)
  if (!r.ok) throw new ValorInvalido(r.motivo, casas)
  return r.valor
}

/** Separa |inteiro| em parte inteira e fração, só com resto inteiro (exato). */
function separar(inteiro: number, casas: Casas): { negativo: boolean; parteInteira: number; fracao: string } {
  const negativo = inteiro < 0
  const absoluto = Math.abs(inteiro)
  const resto = absoluto % FATOR[casas]
  return {
    negativo,
    parteInteira: (absoluto - resto) / FATOR[casas],
    fracao: String(resto).padStart(casas, '0'),
  }
}

/**
 * Inteiro na escala → texto brasileiro sem símbolo.
 * (123456, 2) → "1.234,56"; (850, 4, { minimoCasas: 2 }) → "0,085"; (355000, 4, { minimoCasas: 2 }) → "35,50".
 * Zeros à direita da fração são tirados só até `minimoCasas` (padrão: todas as casas).
 */
export function formatarDecimalBR(
  inteiro: number,
  casas: Casas,
  { minimoCasas = casas }: { minimoCasas?: number } = {},
): string {
  exigirInteiro(inteiro)
  exigirCasas(casas)
  if (!Number.isInteger(minimoCasas) || minimoCasas < 0 || minimoCasas > casas)
    throw new Error(`minimoCasas precisa estar entre 0 e ${casas}: ${minimoCasas}`)
  const { negativo, parteInteira, fracao } = separar(inteiro, casas)
  let f = fracao
  while (f.length > minimoCasas && f.endsWith('0')) f = f.slice(0, -1)
  const milhar = String(parteInteira).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${negativo ? '-' : ''}${milhar}${f ? `,${f}` : ''}`
}

/** "R$" para BRL, "US$" para USD (igual ao Intl pt-BR). */
export function simboloMoeda(moeda: Moeda): string {
  return moeda === 'USD' ? 'US$' : 'R$'
}

/** Espaço inseparável entre símbolo e número, como o Intl pt-BR. */
const ESPACO = ' '

/**
 * Preço unitário (escala 4) com símbolo, mostrando as casas extras só quando existem:
 * (850, 'BRL') → "R$ 0,085"; (355000, 'USD') → "US$ 35,50"; negativo "-R$ …".
 */
export function formatarValorUnitario(valor4: number, moeda: Moeda): string {
  exigirInteiro(valor4)
  const sinal = valor4 < 0 ? '-' : ''
  return `${sinal}${simboloMoeda(moeda)}${ESPACO}${formatarDecimalBR(Math.abs(valor4), 4, { minimoCasas: 2 })}`
}

const DECIMAL_BANCO = /^(-)?(\d+)(?:\.(\d+))?$/

/**
 * Valor de coluna `numeric` (texto, ou número JSON do PostgREST) → inteiro na escala.
 * Como numeric(14,x) tem no máximo 14 dígitos significativos, `String(numero)` devolve
 * exatamente o decimal gravado. Recusa notação com "e", NaN, Infinity e casas a mais.
 */
export function deNumericBanco(valor: string | number | null | undefined, casas: Casas): number | null {
  exigirCasas(casas)
  if (valor === null || valor === undefined) return null
  if (typeof valor === 'number' && !Number.isFinite(valor)) throw new ValorInvalido('formato', casas)
  const m = DECIMAL_BANCO.exec(String(valor).trim())
  if (!m) throw new ValorInvalido('formato', casas)
  const r = montar(Boolean(m[1]), m[2], m[3] ?? '', casas)
  if (!r.ok) throw new ValorInvalido(r.motivo, casas)
  return r.valor
}

/** Inteiro na escala → texto para gravar em coluna `numeric`: (850, 4) → "0.0850"; (-1000, 2) → "-10.00". */
export function paraNumericBanco(inteiro: number, casas: Casas): string {
  exigirInteiro(inteiro)
  exigirCasas(casas)
  if (Math.abs(inteiro) >= LIMITE_COLUNA) throw new ValorInvalido('grande', casas)
  const { negativo, parteInteira, fracao } = separar(inteiro, casas)
  return `${negativo ? '-' : ''}${parteInteira}.${fracao}`
}

function exigirResultadoSeguro(x: number): number {
  if (!Number.isSafeInteger(x)) throw new Error(`resultado fora do limite seguro: ${x}`)
  return semMenosZero(x)
}

/**
 * Divisão inteira com meio para cima, igual ao Math.round do protótipo:
 * 5 ÷ 10 → 1; −5 ÷ 10 → 0; −15 ÷ 10 → −1. Divisor positivo obrigatório.
 * É o único ponto de arredondamento: mudar a regra do meio centavo é mudar aqui.
 */
export function dividirArredondando(numerador: number, divisor: number): number {
  exigirInteiro(numerador, 'numerador')
  exigirInteiro(divisor, 'divisor')
  if (divisor <= 0) throw new Error(`divisor precisa ser positivo: ${divisor}`)
  const resto = ((numerador % divisor) + divisor) % divisor
  const quociente = (numerador - resto) / divisor
  return semMenosZero(resto >= divisor - resto ? quociente + 1 : quociente)
}

/** Centavos → escala 4 (exato): 1234 → 123400. */
export function centavosParaEscala4(centavos: number): number {
  exigirInteiro(centavos, 'centavos')
  return exigirResultadoSeguro(centavos * 100)
}

/** Escala 4 → centavos, com meio para cima: 850 (R$ 0,085) → 9 (R$ 0,09). */
export function escala4ParaCentavos(valor4: number): number {
  return dividirArredondando(valor4, 100)
}

/**
 * Quantidade inteira (palavras, páginas, minutos) × preço unitário (escala 4) → centavos,
 * arredondando só no total: 1.234 × 850 (R$ 0,0850) → 10489 (R$ 104,89).
 */
export function multiplicarPreco(quantidade: number, precoEscala4: number): number {
  exigirInteiro(quantidade, 'quantidade')
  exigirInteiro(precoEscala4, 'preço')
  return dividirArredondando(exigirResultadoSeguro(quantidade * precoEscala4), 100)
}

/** Centavos × percentual (escala 2) → centavos: (10000, 1550) → 1550 (15,5% de R$ 100,00). */
export function aplicarPercentual(centavos: number, pctEscala2: number): number {
  exigirInteiro(centavos, 'centavos')
  exigirInteiro(pctEscala2, 'percentual')
  return dividirArredondando(exigirResultadoSeguro(centavos * pctEscala2), 10000)
}

/** Soma valores da mesma moeda. Moeda diferente lança erro (não há conversão). Lista vazia → zero. */
export function somarValores(valores: readonly Valor[], moeda: Moeda): Valor {
  let total = 0
  for (const v of valores) {
    if (v.moeda !== moeda) throw new Error(`não é possível somar ${v.moeda} com ${moeda}`)
    exigirInteiro(v.centavos, 'centavos')
    total = exigirResultadoSeguro(total + v.centavos)
  }
  return { centavos: total, moeda }
}
