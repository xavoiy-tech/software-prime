/**
 * Dias úteis e feriados (docs/04 "Prazo", docs/05 "Stand by", docs/12 §2 "Prazo").
 *
 * Dia útil = não é sábado, domingo, feriado nacional, feriado do calendário da Prime (Carnaval, Corpus
 * Christi, aniversário de São Paulo, Revolução de 1932; T-154) nem feriado extra cadastrado pela coordenação.
 * Datas são strings 'YYYY-MM-DD', sem fuso: toda a conta é feita em UTC puro para não sofrer
 * com horário de verão ou com o fuso do navegador. "Hoje" e instantes do banco viram data
 * no fuso America/Sao_Paulo.
 */

/** Data de calendário no formato 'YYYY-MM-DD'. */
export type DataISO = string

/** Feriado extra cadastrado pela coordenação (tabela `feriados_extras`, só os ativos). */
export interface FeriadoExtra {
  data: DataISO
  nome: string
}

/** Calendário de feriados usado pelas contas de dias úteis. */
export interface Calendario {
  nomeDoFeriado(data: DataISO): string | undefined
}

export const FUSO_PRIME = 'America/Sao_Paulo'
const FORMATO_DATA = /^(\d{4})-(\d{2})-(\d{2})$/

// ---------------------------------------------------------------------------
// Auxiliares de calendário

function partes(d: DataISO): [number, number, number] {
  const m = FORMATO_DATA.exec(d)
  if (!m) throw new RangeError(`Data inválida: "${d}"`)
  const ano = Number(m[1])
  const mes = Number(m[2])
  const dia = Number(m[3])
  const t = new Date(Date.UTC(ano, mes - 1, dia))
  if (t.getUTCFullYear() !== ano || t.getUTCMonth() !== mes - 1 || t.getUTCDate() !== dia) {
    throw new RangeError(`Data inválida: "${d}"`)
  }
  return [ano, mes, dia]
}

function paraISO(ano: number, mes: number, dia: number): DataISO {
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
}

function deUTC(t: Date): DataISO {
  return paraISO(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

/** Verdadeiro se `d` está no formato 'YYYY-MM-DD' e é uma data que existe. */
export function dataEhValida(d: unknown): d is DataISO {
  if (typeof d !== 'string') return false
  try {
    partes(d)
    return true
  } catch {
    return false
  }
}

/** Lança `RangeError` se `d` não for uma data 'YYYY-MM-DD' existente. */
export function validarData(d: DataISO): DataISO {
  partes(d)
  return d
}

/** Soma `n` dias corridos (pode ser negativo). */
export function somarDias(d: DataISO, n: number): DataISO {
  if (!Number.isInteger(n)) throw new RangeError(`Número de dias inválido: ${n}`)
  const [ano, mes, dia] = partes(d)
  return deUTC(new Date(Date.UTC(ano, mes - 1, dia + n)))
}

/**
 * Dias corridos de `de` até `ate` (inteiro; negativo se `ate` vem antes). Usado onde docs/
 * pede dias corridos, ex.: "sem resposta há X dias" do orçamento (T-36, R33).
 */
export function diasCorridosEntre(de: DataISO, ate: DataISO): number {
  const [a1, m1, d1] = partes(de)
  const [a2, m2, d2] = partes(ate)
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000)
}

/** Dia da semana: 0 = domingo … 6 = sábado. */
export function diaDaSemana(d: DataISO): number {
  const [ano, mes, dia] = partes(d)
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay()
}

function ehFimDeSemana(d: DataISO): boolean {
  const w = diaDaSemana(d)
  return w === 0 || w === 6
}

const formatoSaoPaulo = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO_PRIME,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Data (no fuso de São Paulo) de um instante, ex.: `criado_em` do banco. */
export function dataDeInstante(instante: Date | string): DataISO {
  const t = instante instanceof Date ? instante : new Date(instante)
  if (Number.isNaN(t.getTime())) throw new RangeError(`Instante inválido: "${String(instante)}"`)
  const p = Object.fromEntries(formatoSaoPaulo.formatToParts(t).map((x) => [x.type, x.value]))
  return paraISO(Number(p.year), Number(p.month), Number(p.day))
}

/** Data de hoje em São Paulo. O relógio vem por parâmetro para ser testável. */
export function hoje(agora: Date = new Date()): DataISO {
  return dataDeInstante(agora)
}

// ---------------------------------------------------------------------------
// Feriados

/** Domingo de Páscoa (algoritmo gregoriano anônimo de Meeus/Jones/Butcher, igual ao protótipo). */
export function pascoa(ano: number): DataISO {
  if (!Number.isInteger(ano) || ano < 1583 || ano > 9999) throw new RangeError(`Ano inválido: ${ano}`)
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return paraISO(ano, mes, dia)
}

const FERIADOS_FIXOS: ReadonlyArray<[string, string]> = [
  ['01-01', 'Confraternização Universal'],
  ['04-21', 'Tiradentes'],
  ['05-01', 'Dia do Trabalho'],
  ['09-07', 'Independência'],
  ['10-12', 'Nossa Senhora Aparecida'],
  ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'],
  ['12-25', 'Natal'],
]

/** Feriados nacionais móveis. Hoje só a Sexta-feira Santa (Páscoa − 2), como no protótipo. */
export function feriadosMoveis(ano: number): Array<[DataISO, string]> {
  return [[somarDias(pascoa(ano), -2), 'Sexta-feira Santa']]
}

/** Feriados fixos do calendário da Prime (além dos nacionais): valem para todos os prazos (T-154). */
const FERIADOS_FIXOS_PRIME: ReadonlyArray<[string, string]> = [
  ['01-25', 'Aniversário da cidade de São Paulo'],
  ['07-09', 'Revolução de 1932'],
]

/**
 * Feriados do calendário da Prime que não são nacionais: aniversário de São Paulo (25/01),
 * Revolução de 1932 (09/07), Carnaval (segunda e terça, Páscoa − 48 e − 47) e Corpus Christi
 * (Páscoa + 60). A Quarta-feira de Cinzas segue como dia útil (T-154, pergunta aberta 1).
 */
export function feriadosDaPrime(ano: number): Map<DataISO, string> {
  const mapa = new Map<DataISO, string>(
    FERIADOS_FIXOS_PRIME.map(([md, nome]) => [`${String(ano).padStart(4, '0')}-${md}`, nome]),
  )
  const p = pascoa(ano)
  mapa.set(somarDias(p, -48), 'Carnaval')
  mapa.set(somarDias(p, -47), 'Carnaval')
  mapa.set(somarDias(p, 60), 'Corpus Christi')
  return mapa
}

/** Os 9 feriados nacionais do ano: 8 fixos + Sexta-feira Santa. A Consciência Negra (20/11) é dia útil na Prime (T-165). */
export function feriadosNacionais(ano: number): Map<DataISO, string> {
  const mapa = new Map<DataISO, string>(
    FERIADOS_FIXOS.map(([md, nome]) => [`${String(ano).padStart(4, '0')}-${md}`, nome]),
  )
  for (const [data, nome] of feriadosMoveis(ano)) mapa.set(data, nome)
  return mapa
}

/**
 * Calendário com os feriados nacionais e os da Prime (calculados por ano, com cache) e os extras ativos.
 * Se um extra coincidir com um feriado nacional ou da Prime, prevalece o nome deste; nacional vence Prime.
 */
export function criarCalendario(extras: ReadonlyArray<FeriadoExtra> = []): Calendario {
  const mapaExtras = new Map<DataISO, string>()
  for (const extra of extras) mapaExtras.set(validarData(extra.data), extra.nome)
  const porAno = new Map<number, Map<DataISO, string>>()

  return {
    nomeDoFeriado(data) {
      const [ano] = partes(data)
      let doAno = porAno.get(ano)
      if (!doAno) {
        doAno = new Map([...feriadosDaPrime(ano), ...feriadosNacionais(ano)])
        porAno.set(ano, doAno)
      }
      return doAno.get(data) ?? mapaExtras.get(data)
    },
  }
}

// ---------------------------------------------------------------------------
// Dias úteis

/** Falso em sábado, domingo e feriado (nacional, da Prime ou extra). */
export function ehDiaUtil(d: DataISO, cal: Calendario): boolean {
  return !ehFimDeSemana(d) && cal.nomeDoFeriado(d) === undefined
}

/** Avança `n` dias úteis a partir de `d`. Com `n = 0` devolve `d`, mesmo que não seja útil. */
export function somarDiasUteis(d: DataISO, n: number, cal: Calendario): DataISO {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Número de dias úteis inválido: ${n}`)
  let atual = validarData(d)
  let contados = 0
  while (contados < n) {
    atual = somarDias(atual, 1)
    if (ehDiaUtil(atual, cal)) contados++
  }
  return atual
}

/** Primeiro dia útil estritamente depois de `d`. */
export function proximoDiaUtil(d: DataISO, cal: Calendario): DataISO {
  return somarDiasUteis(d, 1, cal)
}

/** Base de contagem dos prazos: `hoje` se for dia útil; senão, o próximo dia útil. */
export function baseDeContagem(diaDeHoje: DataISO, cal: Calendario): DataISO {
  return ehDiaUtil(validarData(diaDeHoje), cal) ? diaDeHoje : proximoDiaUtil(diaDeHoje, cal)
}

/**
 * Dias úteis no intervalo (de, ate]: exclui o dia inicial e inclui o final.
 * Se `ate <= de`, devolve 0. Usado também para o stand by (dias úteis parados).
 */
export function diasUteisEntre(de: DataISO, ate: DataISO, cal: Calendario): number {
  validarData(de)
  validarData(ate)
  let n = 0
  for (let d = somarDias(de, 1); d <= ate; d = somarDias(d, 1)) {
    if (ehDiaUtil(d, cal)) n++
  }
  return n
}

/** Feriados que caem em dia de semana no intervalo (de, ate], em ordem de data. */
export function feriadosNoPeriodo(de: DataISO, ate: DataISO, cal: Calendario): Array<[DataISO, string]> {
  validarData(de)
  validarData(ate)
  const lista: Array<[DataISO, string]> = []
  for (let d = somarDias(de, 1); d <= ate; d = somarDias(d, 1)) {
    if (ehFimDeSemana(d)) continue
    const nome = cal.nomeDoFeriado(d)
    if (nome !== undefined) lista.push([d, nome])
  }
  return lista
}
