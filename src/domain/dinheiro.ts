// Dinheiro: o único lugar que lê, formata, converte e arredonda valores (AGENTS.md regra 3, docs/14 §1.2).
// Quem lida com valor (T-17, T-18, T-43, T-44, T-49 e as seguintes) importa daqui; não crie outro.
//
// DUAS escalas, ambas inteiras e NÃO intercambiáveis:
// - `Centavos` (escala 2): totais, valores a receber e a pagar (banco: numeric(14,2)). R$ 1.234,56 = 123456.
// - `Dezmilesimos` (escala 4): preço unitário por palavra, lauda, página (banco: numeric(14,4)).
//   R$ 0,0850 = 850; R$ 35,10 = 351000. É 100× maior que centavos: nunca trate como centavos.
//   Para virar total use `multiplicarPreco`; para exibir, `formatarValorUnitario` ou `escala4ParaCentavos`.
// Percentual usa a escala 2 (banco: numeric(6,2), até 999,99%): 15,5% = 1550; 100% = 10000.
//
// Por que não há float: 0,1 + 0,2 não dá 0,3 em float, e o protótipo lia "1.234,56" como 1,234
// (docs/12 §5 bug 1). Aqui o texto é lido em partes (inteira e fração) e as contas são entre inteiros
// seguros; a única divisão é a de `dividirArredondando`, feita com resto inteiro.
//
// Moedas: valor anda sempre com a moeda (regra 3 do AGENTS.md). Somar moedas diferentes é erro. Desde a T-140 o
// sistema só tem reais: não há conversão nem câmbio.

export type Moeda = 'BRL' | 'USD' | 'EUR' | 'CAD'

/** Todas as moedas, na ordem em que aparecem nas listas e nas somas (cadastro de externo e cotação). */
export const MOEDAS: readonly Moeda[] = ['BRL', 'USD', 'EUR', 'CAD']

/**
 * Moedas que se oferecem na escolha de cliente e de orçamento novos: só real. O US$ deixou de ser oferecido (T-139,
 * 09/12/2026); continua válido para ler, somar e gerar documentos de registros antigos (`MOEDAS`).
 */
export const MOEDAS_DO_CLIENTE: readonly Moeda[] = ['BRL']

/**
 * Moedas que se oferecem para o que o fornecedor cobra (cadastro de externo e cotação do orçamento). Sem o US$
 * (T-139); a regra ou a cotação que já está em US$ continua em US$ (`moedasParaEscolha`).
 */
export const MOEDAS_DO_FORNECEDOR: readonly Moeda[] = ['BRL', 'EUR', 'CAD']

/**
 * Moedas de uma lista de escolha: as oferecidas e, se for outra, a moeda **gravada** do registro aberto (a moeda
 * retirada só aparece para quem já a tem, para ver o que está gravado e poder trocar e voltar atrás). Ordem de `MOEDAS`.
 */
export function moedasParaEscolha(oferecidas: readonly Moeda[], gravada: Moeda | null): Moeda[] {
  return MOEDAS.filter((m) => oferecidas.includes(m) || m === gravada)
}

/**
 * A moeda retirada que algum dos valores abertos já tem (ex.: a da cotação e a do orçamento): é a que fica na lista.
 * Sem nenhuma, `null`.
 */
export function moedaRetiradaEntre(valores: readonly (Moeda | null)[], oferecidas: readonly Moeda[]): Moeda | null {
  return valores.find((m): m is Moeda => m !== null && !oferecidas.includes(m)) ?? null
}

/** Lista com uma única opção não aparece (docs/09 princípio 1: na dúvida, mostre menos). */
export function mostraEscolhaDeMoeda(opcoes: readonly Moeda[]): boolean {
  return opcoes.length > 1
}

export const ROTULO_MOEDA: Record<Moeda, string> = {
  BRL: 'Real',
  USD: 'Dólar',
  EUR: 'Euro',
  CAD: 'Dólar canadense',
}

/** Confere texto vindo do banco ou da tela antes de tratá-lo como moeda. */
export function ehMoeda(x: unknown): x is Moeda {
  return typeof x === 'string' && (MOEDAS as readonly string[]).includes(x)
}

export const MSG_MOEDA_FORA_DO_REAL = 'moeda fora do real'

/**
 * T-140: o sistema só tem reais. Ponto único de leitura de moeda vinda do banco (ou de qualquer texto): devolve `'BRL'`
 * ou lança "moeda fora do real". Nunca vira R$ em silêncio.
 */
export function moedaDoBanco(x: unknown): Moeda {
  if (x === 'BRL') return 'BRL'
  throw new Error(`${MSG_MOEDA_FORA_DO_REAL}: ${String(x)}`)
}

/** Casas decimais suportadas: 2 (centavos) ou 4 (preço unitário). */
export type Casas = 2 | 4

/** Inteiro na escala 2: R$ 1,00 = 100. */
export type Centavos = number

/** Inteiro na escala 4 (preço unitário): R$ 1,00 = 10000; R$ 0,085 = 850. Não é centavos. */
export type Dezmilesimos = number

export interface Valor {
  centavos: Centavos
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

/** numeric(6,2): no máximo 999,99% (99999 na escala 2). */
const LIMITE_PERCENTUAL = 99_999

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
  // Símbolo só no começo (depois do sinal, se houver): "R$ 10", "-R$ 10", "R$ -10"; "1R$2" é inválido.
  const limpo = texto.replace(/[\s ]/g, '').replace(/^(-?)(?:US\$|CA\$|R\$|€)/i, '$1')
  const m = DECIMAL_BR.exec(limpo)
  if (!m) return { ok: false, motivo: 'formato' }
  // Sinal antes das casas: "-1,234" sem permitirNegativo avisa do negativo primeiro.
  if (m[1] && !permitirNegativo) return { ok: false, motivo: 'negativo' }
  return montar(Boolean(m[1]), m[2].replace(/\./g, ''), m[3] ?? '', casas)
}

/**
 * Lê um valor digitado no formato brasileiro e devolve o inteiro na escala pedida.
 * Aceita "1.234,56", "1234,5", "12", com ou sem "R$", "US$", "€" ou "CA$"; ponto só vale como milhar.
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

const SIMBOLO_MOEDA: Record<Moeda, string> = { BRL: 'R$', USD: 'US$', EUR: '€', CAD: 'CA$' }

/** "R$", "US$", "€" ou "CA$" (igual ao Intl pt-BR). */
export function simboloMoeda(moeda: Moeda): string {
  return SIMBOLO_MOEDA[moeda]
}

/** Opções de um campo de escolha de moeda, com nome e símbolo: "Dólar canadense (CA$)". */
export function opcoesDeMoeda(moedas: readonly Moeda[]): { valor: Moeda; rotulo: string }[] {
  return moedas.map((m) => ({ valor: m, rotulo: `${ROTULO_MOEDA[m]} (${simboloMoeda(m)})` }))
}

/** Espaço inseparável entre símbolo e número, como o Intl pt-BR. */
const ESPACO = ' '

/**
 * Preço unitário (escala 4) com símbolo, mostrando as casas extras só quando existem:
 * (850, 'BRL') → "R$ 0,085"; (355000, 'USD') → "US$ 35,50"; negativo "-R$ …".
 */
export function formatarValorUnitario(dezmilesimos: Dezmilesimos, moeda: Moeda): string {
  exigirInteiro(dezmilesimos)
  const sinal = dezmilesimos < 0 ? '-' : ''
  return `${sinal}${simboloMoeda(moeda)}${ESPACO}${formatarDecimalBR(Math.abs(dezmilesimos), 4, { minimoCasas: 2 })}`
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
export function centavosParaEscala4(centavos: Centavos): Dezmilesimos {
  exigirInteiro(centavos, 'centavos')
  return exigirResultadoSeguro(centavos * 100)
}

/** Escala 4 → centavos, com meio para cima: 850 (R$ 0,085) → 9 (R$ 0,09). */
export function escala4ParaCentavos(dezmilesimos: Dezmilesimos): Centavos {
  return dividirArredondando(dezmilesimos, 100)
}

/**
 * Quantidade inteira (palavras, páginas, minutos) × preço unitário (escala 4) → centavos,
 * arredondando só no total: 1.234 × 850 (R$ 0,0850) → 10489 (R$ 104,89). Quantidade negativa é erro.
 */
export function multiplicarPreco(quantidade: number, preco: Dezmilesimos): Centavos {
  exigirInteiro(quantidade, 'quantidade')
  exigirInteiro(preco, 'preço')
  if (quantidade < 0) throw new Error(`quantidade não pode ser negativa: ${quantidade}`)
  return dividirArredondando(exigirResultadoSeguro(quantidade * preco), 100)
}

/**
 * Centavos × percentual (escala 2) → centavos: (10000, 1550) → 1550 (15,5% de R$ 100,00).
 * Percentual limitado a ±999,99% (coluna numeric(6,2)).
 */
export function aplicarPercentual(centavos: Centavos, pctEscala2: number): Centavos {
  exigirInteiro(centavos, 'centavos')
  exigirInteiro(pctEscala2, 'percentual')
  if (Math.abs(pctEscala2) > LIMITE_PERCENTUAL) throw new Error(`percentual acima de 999,99%: ${pctEscala2}`)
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
