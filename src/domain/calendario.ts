/**
 * Regras do Calendário (T-40, spec gestao/tarefas/T-40.md; protótipo `calJobs`, `segDe`, `calCell`, `vCal`).
 *
 * Grade do mês (domingo a sábado), semana (segunda a domingo), totais de palavras, dia mais carregado,
 * média por dia útil, navegação e junção dos jobs do sistema com o histórico das planilhas.
 * Datas são 'YYYY-MM-DD' e toda conta usa as funções de `diasUteis.ts` (sem `Date` local).
 */

import {
  type Calendario,
  type DataISO,
  dataEhValida,
  diaDaSemana,
  ehDiaUtil,
  somarDias,
  validarData,
} from './diasUteis'
import { formatarData, formatarDataCurta, lerValor } from './formato'

/** Mês no formato 'YYYY-MM'. */
export type MesISO = string

export type TipoPrazo = 'fatal' | 'ideal' | null

/** Job do sistema, como chega da consulta da tela (T-99). */
export interface JobCalendarioEntrada {
  id: string
  jobNumero: number | null
  orcamentoNumero: number | null
  cliente: string
  palavras: number | null
  /** Prazo interno do job; aceita sufixo de hora (usa os 10 primeiros caracteres). */
  prazo: string | null
  hora: string | null
  tipoPrazo: string | null
  liberado: boolean
  cancelado: boolean
  standBy: boolean
}

/** Registro do histórico das planilhas, já adaptado pela T-93. */
export interface HistoricoCalendarioEntrada {
  id: string
  /** Texto original do job na planilha. */
  identificador: string
  jobNumero: number | null
  orcamentoNumero: number | null
  cliente: string | null
  palavras: number | string | null
  prazo: string | null
  hora: string | null
  /** 'LIB' = liberado, 'STBY' = stand by. */
  situacao: string | null
  tipoPrazo: string | null
}

export interface ItemCalendario {
  chave: string
  origem: 'sistema' | 'historico'
  rotulo: string
  cliente: string
  /** Inteiro ≥ 0. */
  palavras: number
  data: DataISO
  /** Hora como veio ('' se não tiver). */
  hora: string
  tipoPrazo: TipoPrazo
  liberado: boolean
  standBy: boolean
}

/** 'todos' = Todos os jobs; 'abertos' = Em andamento. */
export type FiltroCalendario = 'todos' | 'abertos'

export interface DiaCalendario {
  data: DataISO
  diaDoMes: number
  /** 0 = domingo … 6 = sábado. */
  diaDaSemana: number
  foraDoMes: boolean
  ehHoje: boolean
  fimDeSemana: boolean
  /** Nome do feriado (nacional ou extra; o nacional prevalece). */
  feriado: string | undefined
  /** Ordenados pela hora. */
  itens: ItemCalendario[]
  totalPalavras: number
}

export interface ResumoPeriodo {
  palavras: number
  jobs: number
  diaMaisCarregado: { data: DataISO; palavras: number } | null
  mediaPorDiaUtil: number
  diasUteis: number
}

export interface SemanaDoMes {
  /** 7 dias, de domingo a sábado. */
  dias: DiaCalendario[]
  palavras: number
  jobs: number
  /** Segunda-feira da linha (domingo + 1), usada pelo botão "Ver semana". */
  segunda: DataISO
}

export interface VisaoMes {
  titulo: string
  semanas: SemanaDoMes[]
  /** Só os dias do mês (sem os dias "fora"). */
  resumo: ResumoPeriodo
}

export interface VisaoSemana {
  titulo: string
  /** Segunda a sexta, mais sábado e domingo quando têm algum job. */
  dias: DiaCalendario[]
  resumo: ResumoPeriodo
}

export type ModoCalendario = 'mes' | 'semana'

export interface EstadoCalendario {
  modo: ModoCalendario
  mes: MesISO
  segunda: DataISO
}

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

const FORMATO_MES = /^(\d{4})-(\d{2})$/

function partesDoMes(mes: MesISO): [number, number] {
  const m = FORMATO_MES.exec(mes)
  const ano = m ? Number(m[1]) : Number.NaN
  const numero = m ? Number(m[2]) : Number.NaN
  if (!m || numero < 1 || numero > 12) throw new RangeError(`Mês inválido: "${mes}"`)
  return [ano, numero]
}

// ---------------------------------------------------------------------------
// Auxiliares de data

/** Segunda-feira da semana de `d` (semana de segunda a domingo; domingo fica com a segunda anterior). */
export function segundaDaSemana(d: DataISO): DataISO {
  return somarDias(d, -((diaDaSemana(d) + 6) % 7))
}

/** 'YYYY-MM' de uma data. */
export function mesDe(d: DataISO): MesISO {
  return validarData(d).slice(0, 7)
}

/** Soma `n` meses (pode ser negativo), virando o ano quando preciso. */
export function somarMeses(mes: MesISO, n: number): MesISO {
  if (!Number.isInteger(n)) throw new RangeError(`Número de meses inválido: ${n}`)
  const [ano, numero] = partesDoMes(mes)
  const total = ano * 12 + (numero - 1) + n
  const novoAno = Math.floor(total / 12)
  const novoMes = total - novoAno * 12 + 1
  return `${String(novoAno).padStart(4, '0')}-${String(novoMes).padStart(2, '0')}`
}

/** Último dia do mês. */
export function ultimoDiaDoMes(mes: MesISO): DataISO {
  return somarDias(`${somarMeses(mes, 1)}-01`, -1)
}

/** Grade do mês: do domingo igual ou anterior ao dia 1 ao sábado igual ou posterior ao último dia. */
export function intervaloDaGradeDoMes(mes: MesISO): { inicio: DataISO; fim: DataISO } {
  partesDoMes(mes)
  const primeiro = `${mes}-01`
  const ultimo = ultimoDiaDoMes(mes)
  return {
    inicio: somarDias(primeiro, -diaDaSemana(primeiro)),
    fim: somarDias(ultimo, 6 - diaDaSemana(ultimo)),
  }
}

// ---------------------------------------------------------------------------
// Itens

/** "<job>_<orçamento>" quando há os dois números; senão a alternativa. */
export function rotuloItem(jobNumero: number | null, orcamentoNumero: number | null, alternativa: string): string {
  return jobNumero && orcamentoNumero ? `${jobNumero}_${orcamentoNumero}` : alternativa
}

function dataDoPrazo(prazo: string | null): DataISO | null {
  if (typeof prazo !== 'string') return null
  const d = prazo.slice(0, 10)
  return dataEhValida(d) ? d : null
}

/** Palavras: número ≥ 0 arredondado; texto lido no formato brasileiro ("1.500" = 1500); inválido = 0. */
function lerPalavras(valor: number | string | null): number {
  if (typeof valor === 'string') {
    const centesimos = lerValor(valor)
    return centesimos === null ? 0 : Math.round(centesimos / 100)
  }
  const n = valor
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return 0
  return Math.round(n)
}

function lerTipoPrazo(tipo: string | null): TipoPrazo {
  const t = (tipo ?? '').trim().toLowerCase()
  if (t === 'fatal') return 'fatal'
  if (t === 'ideal') return 'ideal'
  return null
}

/**
 * Junta os jobs do sistema (ativos ou liberados, com prazo interno válido) com os registros do histórico
 * com prazo válido cujo nº de job não está entre os jobs do sistema que entraram. Cancelados não entram.
 */
export function montarItens(
  jobs: ReadonlyArray<JobCalendarioEntrada>,
  historico: ReadonlyArray<HistoricoCalendarioEntrada>,
): ItemCalendario[] {
  const itens: ItemCalendario[] = []
  const numeros = new Set<number>()

  for (const job of jobs) {
    if (job.cancelado) continue
    const data = dataDoPrazo(job.prazo)
    if (!data) continue
    if (job.jobNumero) numeros.add(job.jobNumero)
    itens.push({
      chave: job.id,
      origem: 'sistema',
      rotulo: rotuloItem(
        job.jobNumero,
        job.orcamentoNumero,
        String(job.jobNumero ?? job.orcamentoNumero ?? 'sem número'),
      ),
      cliente: job.cliente,
      palavras: lerPalavras(job.palavras),
      data,
      hora: job.hora ?? '',
      tipoPrazo: lerTipoPrazo(job.tipoPrazo),
      liberado: job.liberado,
      standBy: job.standBy,
    })
  }

  for (const registro of historico) {
    const data = dataDoPrazo(registro.prazo)
    if (!data) continue
    if (registro.jobNumero && numeros.has(registro.jobNumero)) continue
    const situacao = (registro.situacao ?? '').trim().toUpperCase()
    itens.push({
      chave: registro.id,
      origem: 'historico',
      rotulo: rotuloItem(registro.jobNumero, registro.orcamentoNumero, registro.identificador),
      cliente: registro.cliente ?? '',
      palavras: lerPalavras(registro.palavras),
      data,
      hora: registro.hora ?? '',
      tipoPrazo: lerTipoPrazo(registro.tipoPrazo),
      liberado: situacao === 'LIB',
      standBy: situacao === 'STBY',
    })
  }

  return itens
}

/** "Em andamento" tira os liberados (stand by continua); "Todos os jobs" mostra tudo. */
export function filtrarItens(itens: ReadonlyArray<ItemCalendario>, filtro: FiltroCalendario): ItemCalendario[] {
  return filtro === 'abertos' ? itens.filter((x) => !x.liberado) : [...itens]
}

/** "9:00", "09:00" ou "18:00:00" (o Postgres devolve `time` com segundos). */
const FORMATO_HORA = /^(\d{1,2}):(\d{2})(?::\d{2})?$/

function chaveDaHora(hora: string): string | null {
  const m = FORMATO_HORA.exec(hora.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${m[2]}`
}

/** Ordena pela hora ("9:00" antes de "10:00"); sem hora (ou fora do formato) vai para o fim; estável. */
export function ordenarPorHora(itens: ReadonlyArray<ItemCalendario>): ItemCalendario[] {
  return itens
    .map((item, i) => ({ item, i, chave: chaveDaHora(item.hora) }))
    .sort((a, b) => {
      if (a.chave !== b.chave) {
        if (a.chave === null) return 1
        if (b.chave === null) return -1
        return a.chave < b.chave ? -1 : 1
      }
      return a.i - b.i
    })
    .map((x) => x.item)
}

/** Itens de cada dia entre `inicio` e `fim` (inclusive), já ordenados pela hora. */
export function agruparPorDia(
  itens: ReadonlyArray<ItemCalendario>,
  inicio: DataISO,
  fim: DataISO,
): Map<DataISO, ItemCalendario[]> {
  validarData(inicio)
  validarData(fim)
  const porDia = new Map<DataISO, ItemCalendario[]>()
  for (const item of itens) {
    if (item.data < inicio || item.data > fim) continue
    const lista = porDia.get(item.data)
    if (lista) lista.push(item)
    else porDia.set(item.data, [item])
  }
  for (const [data, lista] of porDia) porDia.set(data, ordenarPorHora(lista))
  return porDia
}

/** Célula de um dia. `mes` (se informado) marca os dias de outro mês como "fora". */
export function montarDia(
  data: DataISO,
  itensDoDia: ReadonlyArray<ItemCalendario>,
  opcoes: { mes?: MesISO; hoje: DataISO; cal: Calendario },
): DiaCalendario {
  const itens = ordenarPorHora(itensDoDia)
  const semana = diaDaSemana(data)
  return {
    data,
    diaDoMes: Number(data.slice(8, 10)),
    diaDaSemana: semana,
    foraDoMes: opcoes.mes !== undefined && mesDe(data) !== opcoes.mes,
    ehHoje: data === opcoes.hoje,
    fimDeSemana: semana === 0 || semana === 6,
    feriado: opcoes.cal.nomeDoFeriado(data),
    itens,
    totalPalavras: itens.reduce((s, x) => s + x.palavras, 0),
  }
}

// ---------------------------------------------------------------------------
// Resumos e visões

/** Palavras, jobs, dia mais carregado (o primeiro em empate; nenhum se tudo 0) e média por dia útil. */
export function resumir(dias: ReadonlyArray<DiaCalendario>, cal: Calendario): ResumoPeriodo {
  let palavras = 0
  let jobs = 0
  let diasUteis = 0
  let diaMaisCarregado: ResumoPeriodo['diaMaisCarregado'] = null
  for (const dia of dias) {
    palavras += dia.totalPalavras
    jobs += dia.itens.length
    if (dia.totalPalavras > (diaMaisCarregado?.palavras ?? 0)) {
      diaMaisCarregado = { data: dia.data, palavras: dia.totalPalavras }
    }
    if (ehDiaUtil(dia.data, cal)) diasUteis++
  }
  return { palavras, jobs, diaMaisCarregado, mediaPorDiaUtil: Math.round(palavras / Math.max(1, diasUteis)), diasUteis }
}

/** "dezembro de 2026". */
export function tituloMes(mes: MesISO): string {
  const [ano, numero] = partesDoMes(mes)
  return `${MESES[numero - 1]} de ${ano}`
}

/** "Semana de 30/11 a 04/12/2026": da segunda à sexta. */
export function tituloSemana(segunda: DataISO): string {
  return `Semana de ${formatarDataCurta(validarData(segunda))} a ${formatarData(somarDias(segunda, 4))}`
}

/** Mês em grade de domingo a sábado, com o resumo de cada linha e o do mês. `itens` já filtrados. */
export function visaoDoMes(
  itens: ReadonlyArray<ItemCalendario>,
  mes: MesISO,
  hoje: DataISO,
  cal: Calendario,
): VisaoMes {
  const { inicio, fim } = intervaloDaGradeDoMes(mes)
  const porDia = agruparPorDia(itens, inicio, fim)
  const semanas: SemanaDoMes[] = []
  const diasDoMes: DiaCalendario[] = []
  for (let domingo = inicio; domingo <= fim; domingo = somarDias(domingo, 7)) {
    const dias: DiaCalendario[] = []
    for (let k = 0; k < 7; k++) {
      const data = somarDias(domingo, k)
      const dia = montarDia(data, porDia.get(data) ?? [], { mes, hoje, cal })
      dias.push(dia)
      if (!dia.foraDoMes) diasDoMes.push(dia)
    }
    semanas.push({
      dias,
      palavras: dias.reduce((s, d) => s + d.totalPalavras, 0),
      jobs: dias.reduce((s, d) => s + d.itens.length, 0),
      segunda: somarDias(domingo, 1),
    })
  }
  return { titulo: tituloMes(mes), semanas, resumo: resumir(diasDoMes, cal) }
}

/** Semana de segunda a sexta, mais sábado e domingo quando têm job. `itens` já filtrados. */
export function visaoDaSemana(
  itens: ReadonlyArray<ItemCalendario>,
  segunda: DataISO,
  hoje: DataISO,
  cal: Calendario,
): VisaoSemana {
  if (diaDaSemana(segunda) !== 1) throw new RangeError(`Não é segunda-feira: "${segunda}"`)
  const porDia = agruparPorDia(itens, segunda, somarDias(segunda, 6))
  const dias: DiaCalendario[] = []
  for (let k = 0; k < 7; k++) {
    const data = somarDias(segunda, k)
    const doDia = porDia.get(data) ?? []
    if (k < 5 || doDia.length > 0) dias.push(montarDia(data, doDia, { hoje, cal }))
  }
  return { titulo: tituloSemana(segunda), dias, resumo: resumir(dias, cal) }
}

// ---------------------------------------------------------------------------
// Navegação

function mesDaQuinta(segunda: DataISO): MesISO {
  return mesDe(somarDias(segunda, 3))
}

/** Abre no mês de hoje; a semana guardada é a de hoje. */
export function estadoInicial(hoje: DataISO): EstadoCalendario {
  return { modo: 'mes', mes: mesDe(hoje), segunda: segundaDaSemana(hoje) }
}

/**
 * Mês → semana: a semana de hoje se o mês mostrado é o de hoje; senão, a semana do dia 1.
 * Semana → mês: o mês da quinta-feira. Escolher o modo já ativo não muda nada.
 */
export function trocarModo(estado: EstadoCalendario, modo: ModoCalendario, hoje: DataISO): EstadoCalendario {
  if (modo === estado.modo) return estado
  if (modo === 'semana') {
    const segunda = estado.mes === mesDe(hoje) ? segundaDaSemana(hoje) : segundaDaSemana(`${estado.mes}-01`)
    return { ...estado, modo, segunda }
  }
  return { ...estado, modo, mes: mesDaQuinta(estado.segunda) }
}

/** Anterior (−1), Hoje (0) e Próximo (+1), conforme o modo. Na semana, o mês passa a ser o da quinta-feira. */
export function navegar(estado: EstadoCalendario, passo: -1 | 0 | 1, hoje: DataISO): EstadoCalendario {
  if (estado.modo === 'semana') {
    const segunda = passo === 0 ? segundaDaSemana(hoje) : somarDias(estado.segunda, 7 * passo)
    return { ...estado, segunda, mes: mesDaQuinta(segunda) }
  }
  return { ...estado, mes: passo === 0 ? mesDe(hoje) : somarMeses(estado.mes, passo) }
}

/** "Ver semana" de uma linha do mês: abre a semana da segunda indicada (o mês fica como está). */
export function verSemana(estado: EstadoCalendario, segunda: DataISO): EstadoCalendario {
  if (diaDaSemana(segunda) !== 1) throw new RangeError(`Não é segunda-feira: "${segunda}"`)
  return { ...estado, modo: 'semana', segunda }
}
