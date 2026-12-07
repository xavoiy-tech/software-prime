/**
 * Prazo do orçamento (T-37 / N-05): sugestão em dias úteis, prazo e prazo ao cliente,
 * opções, só interpretação, fornecedor externo, avisos, texto ao cliente e recálculo na aprovação.
 *
 * Regras: docs/04 "Prazo" e "E-mail", docs/02 "Prazo ideal"/"Prazo fatal", docs/12 §2 "Prazo",
 * docs/14 §4.13 (parâmetros) e o protótipo (sugPz, sugBreak, sugPzHtml, pzCliTxt, pzTxt, ferAviso,
 * updFer, cotPz, pzOpcUpd, aprova, aprovaOpc, salvaPed). Os números R1…R25 citados nos comentários
 * são os da spec gestao/tarefas/T-37.md.
 *
 * Tudo é puro: "hoje", o calendário de feriados e os parâmetros da configuração entram por argumento.
 * Contas sem ponto flutuante: laudas em centésimos e vídeo em segundos (R10).
 */

import {
  baseDeContagem,
  type Calendario,
  type DataISO,
  diaDaSemana,
  diasUteisEntre,
  feriadosNoPeriodo,
  somarDiasUteis,
} from './diasUteis'
import { formatarData } from './formato'
import { laudas } from './laudas'

// ---------------------------------------------------------------------------
// Tipos (nomes iguais aos enums de docs/14 §11)

export type Servico =
  | 'simples'
  | 'juramentada'
  | 'certificada'
  | 'revisao'
  | 'video'
  | 'transcricao'
  | 'interpretacao'
  | 'apostilamento'

export type Formatacao =
  | 'nao_aplicavel'
  | 'diagramacao'
  | 'imagens_diagramadas'
  | 'imagens_texto_corrido'
  | 'texto_corrido'
  | 'editoracao'

export type PrazoTipo = 'ideal' | 'fatal' | 'data'

/** Extras que acrescentam dias úteis ao prazo (R7). */
export type ExtraDePrazo = 'cdt' | 'apostila' | 'reconhecimento_firma' | 'correios'

export type TipoExtra = 'cdt' | 'apostila' | 'reconhecimento_firma' | 'envio' | 'etiqueta' | 'taxa_servico'

/** Parâmetros de `configuracao_empresa` (docs/14 §4.13). Nunca fixos no código (R9). */
export interface ParametrosPrazo {
  laudasPorDia: number
  paginasPorDia: number
  minutosPorDia: number
  folgaPrazoClienteDu: number
  /** "HH:MM" sugerida quando a pessoa desmarca "Sem horário definido" (R14). */
  horaPadrao: string
}

export interface DestinoParaPrazo {
  /** Destino feito por fornecedor externo (decidido por quem chama; regra da T-36). */
  externo: boolean
  /** Prazo informado pelo fornecedor, em dias úteis. */
  fornecedorPrazoDu: number | null
}

export interface ExtraDoItem {
  tipo: TipoExtra
  /** "+ dias úteis" informado no item; nulo = não informado. */
  diasUteis: number | null
  /** No envio, o meio ("Correios", "Sedex", "Motoboy"…). */
  descricao?: string | null
}

export interface ItemParaPrazo {
  servico: Servico
  palavras: number | null
  formatacao: Formatacao | null
  paginas: number | null
  /** Soma dos vídeos do item, em segundos (0 se não é vídeo). */
  segundosVideo: number
  /** Pelo menos 1; serviço sem destino = 1 entrada. */
  destinos: ReadonlyArray<DestinoParaPrazo>
  /** Só os extras ativos do item. */
  extras: ReadonlyArray<ExtraDoItem>
}

export interface EventoInterpretacao {
  data: DataISO | null
  /** "HH:MM". */
  inicio: string | null
}

export interface DiasDaSugestao {
  traducao: number
  formatacao: number
  video: number
  cdt: number
  apostila: number
  reconhecimento: number
  correios: number
}

export type SugestaoPrazo =
  | { tipo: 'manual_fornecedor' }
  | { tipo: 'falta_dias_extra'; faltam: ExtraDePrazo[] }
  | { tipo: 'sem_dados' }
  | {
      tipo: 'calculada'
      laudasCentesimos: number
      paginas: number
      segundosVideo: number
      dias: DiasDaSugestao
      total: number
      data: DataISO
    }

// ---------------------------------------------------------------------------
// Auxiliares

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/
const DIAS_DA_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

/** Serviços sem formatação (protótipo NOFMT l. 160). */
const SEM_FORMATACAO: ReadonlySet<Servico> = new Set<Servico>([
  'revisao',
  'transcricao',
  'video',
  'juramentada',
  'interpretacao',
  'apostilamento',
])

const ORDEM_EXTRAS: ReadonlyArray<ExtraDePrazo> = ['cdt', 'apostila', 'reconhecimento_firma', 'correios']

const NOME_EXTRA_NA_FALTA: Record<ExtraDePrazo, string> = {
  cdt: 'CDT',
  apostila: 'Apostilamento',
  reconhecimento_firma: 'Reconhecimento de firma',
  correios: 'o envio pelos Correios',
}

function inteiroPositivo(n: number, nome: string): number {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError(`${nome} inválido: ${n}`)
  return n
}

function inteiroNaoNegativo(n: number, nome: string): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${nome} inválido: ${n}`)
  return n
}

/** Lança `RangeError` se algum parâmetro da configuração for inválido. */
export function validarParametros(p: ParametrosPrazo): ParametrosPrazo {
  inteiroPositivo(p.laudasPorDia, 'Laudas por dia')
  inteiroPositivo(p.paginasPorDia, 'Páginas por dia')
  inteiroPositivo(p.minutosPorDia, 'Minutos por dia')
  inteiroNaoNegativo(p.folgaPrazoClienteDu, 'Folga do prazo do cliente')
  if (!HORA.test(p.horaPadrao)) throw new RangeError(`Hora padrão inválida: "${p.horaPadrao}"`)
  return p
}

/** Teto de a ÷ b com inteiros (a ≥ 0, b > 0), sem ponto flutuante. */
function tetoDivisao(a: number, b: number): number {
  const resto = a % b
  return (a - resto) / b + (resto > 0 ? 1 : 0)
}

/** Dias úteis informados válidos (inteiro > 0) ou nulo. */
function diasValidos(n: number | null | undefined): number | null {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

function quantidade(n: number | null, nome: string): number {
  if (n === null) return 0
  return inteiroNaoNegativo(n, nome)
}

function laudasEmCentesimos(palavras: number | null): number {
  if (palavras === null) return 0
  return Math.round(laudas(palavras) * 100)
}

/** Extra do item que conta para o prazo. Envio só conta por Correios ou Sedex (R7). */
function extraDePrazo(extra: ExtraDoItem): ExtraDePrazo | null {
  switch (extra.tipo) {
    case 'cdt':
    case 'apostila':
    case 'reconhecimento_firma':
      return extra.tipo
    case 'envio':
      return /correios|sedex/i.test(extra.descricao ?? '') ? 'correios' : null
    default:
      return null
  }
}

/** "1 dia útil" / "N dias úteis". */
export function rotuloDiasUteis(n: number): string {
  return `${n} ${n === 1 ? 'dia útil' : 'dias úteis'}`
}

function rotuloAposAprovacao(n: number): string {
  return `${rotuloDiasUteis(n)} após a aprovação`
}

/** "A", "A e B", "A, B e C". */
function juntarComE(partes: ReadonlyArray<string>): string {
  if (partes.length <= 1) return partes.join('')
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`
}

function folgaDoTipo(tipo: PrazoTipo | null, parametros: ParametrosPrazo): number {
  return tipo === 'ideal' ? parametros.folgaPrazoClienteDu : 0
}

// ---------------------------------------------------------------------------
// Sugestão de prazo (R3–R10)

/**
 * Sugestão do sistema para o prazo, na ordem do protótipo (R3):
 * fornecedor externo → falta "+ dias úteis" de um extra → sem dados → calculada.
 */
export function sugerirPrazo(
  itens: ReadonlyArray<ItemParaPrazo>,
  parametros: ParametrosPrazo,
  hoje: DataISO,
  cal: Calendario,
): SugestaoPrazo {
  validarParametros(parametros)

  // (a) item que não é interpretação com destino externo → prazo manual
  if (itens.some((it) => it.servico !== 'interpretacao' && it.destinos.some((d) => d.externo))) {
    return { tipo: 'manual_fornecedor' }
  }

  // (b) extras: o maior "+ dias úteis" de cada tipo; marcado sem dias em todos os itens → falta (R7)
  const extras = new Map<ExtraDePrazo, { marcado: boolean; maior: number | null }>()
  for (const it of itens) {
    for (const extra of it.extras) {
      const tipo = extraDePrazo(extra)
      if (!tipo) continue
      const atual = extras.get(tipo) ?? { marcado: true, maior: null }
      if (extra.diasUteis !== null) {
        const d = inteiroNaoNegativo(extra.diasUteis, 'Dias úteis do extra')
        atual.maior = atual.maior === null ? d : Math.max(atual.maior, d)
      }
      extras.set(tipo, atual)
    }
  }
  const faltam = ORDEM_EXTRAS.filter((t) => extras.has(t) && extras.get(t)?.maior === null)
  if (faltam.length) return { tipo: 'falta_dias_extra', faltam }

  // (c) laudas, páginas e vídeo
  let laudasCentesimos = 0
  let paginas = 0
  let segundosVideo = 0
  for (const it of itens) {
    const nDestinos = Math.max(1, it.destinos.length)
    if (!SEM_FORMATACAO.has(it.servico)) {
      if (it.formatacao === 'diagramacao') paginas += quantidade(it.paginas, 'Páginas')
      if (it.formatacao === 'editoracao') paginas += quantidade(it.paginas, 'Páginas') * nDestinos
    }
    if (it.servico === 'video') {
      segundosVideo += inteiroNaoNegativo(it.segundosVideo, 'Duração do vídeo') * nDestinos
      continue
    }
    if (it.servico === 'interpretacao' || it.servico === 'apostilamento') continue
    const porDestino = laudasEmCentesimos(it.palavras)
    const destinosInternos = it.destinos.length ? it.destinos.filter((d) => !d.externo).length : 1
    laudasCentesimos += porDestino * destinosInternos
  }
  if (!laudasCentesimos && !paginas && !segundosVideo) return { tipo: 'sem_dados' }

  // (d) dias de cada parcela e total (R4–R8)
  const dias: DiasDaSugestao = {
    traducao: laudasCentesimos ? Math.max(1, tetoDivisao(laudasCentesimos, parametros.laudasPorDia * 100)) : 0,
    formatacao: paginas ? tetoDivisao(paginas, parametros.paginasPorDia) : 0,
    video: segundosVideo ? tetoDivisao(segundosVideo, parametros.minutosPorDia * 60) : 0,
    cdt: extras.get('cdt')?.maior ?? 0,
    apostila: extras.get('apostila')?.maior ?? 0,
    reconhecimento: extras.get('reconhecimento_firma')?.maior ?? 0,
    correios: extras.get('correios')?.maior ?? 0,
  }
  const total =
    dias.traducao + dias.formatacao + dias.video + dias.cdt + dias.apostila + dias.reconhecimento + dias.correios
  const data = somarDiasUteis(baseDeContagem(hoje, cal), total, cal)
  return { tipo: 'calculada', laudasCentesimos, paginas, segundosVideo, dias, total, data }
}

/** "Tradução e revisão: 2 dias úteis · Vídeo: 1 dia útil · …" (R8, protótipo sugBreak). */
export function decomposicaoSugestao(s: SugestaoPrazo): string {
  if (s.tipo !== 'calculada') return ''
  const partes: Array<[number, string]> = [
    [s.dias.traducao, 'Tradução e revisão'],
    [s.dias.video, 'Vídeo'],
    [s.dias.formatacao, 'Diagramação/editoração'],
    [s.dias.cdt, 'CDT'],
    [s.dias.apostila, 'Apostilamento'],
    [s.dias.reconhecimento, 'Reconhecimento de firma'],
    [s.dias.correios, 'Envio pelos Correios'],
  ]
  return partes
    .filter(([n]) => n > 0)
    .map(([n, nome]) => `${nome}: ${rotuloDiasUteis(n)}`)
    .join(' · ')
}

/** Frase da sugestão para a tela (protótipo sugPzHtml). */
export function textoSugestao(s: SugestaoPrazo): string {
  switch (s.tipo) {
    case 'manual_fornecedor':
      return 'Prazo definido manualmente: há idioma com tradutor externo. Use o prazo informado pelo fornecedor (com folga para revisão).'
    case 'falta_dias_extra':
      return `Sugestão de prazo: informe quantos dias úteis a mais ${juntarComE(
        s.faltam.map((f) => NOME_EXTRA_NA_FALTA[f]),
      )} acrescenta${s.faltam.length > 1 ? 'm' : ''} (campo "+ dias úteis" na entrega).`
    case 'sem_dados':
      return 'Sugestão de prazo: informe as palavras (ou a duração dos vídeos) dos serviços.'
    case 'calculada':
      return `Sugestão do sistema: ${rotuloDiasUteis(s.total)}`
  }
}

// ---------------------------------------------------------------------------
// Prazo e prazo ao cliente (R11–R14)

/**
 * Dias do prazo (R12): acompanham a sugestão enquanto a pessoa não digitou um número.
 * Digitado e preenchido → vale o digitado; campo apagado → volta à sugestão.
 */
export function diasDoPrazo(
  entrada: { manual: boolean; diasInformados: number | null },
  sugestao: SugestaoPrazo | null,
): number | null {
  const informados = diasValidos(entrada.diasInformados)
  if (entrada.manual && informados !== null) return informados
  if (sugestao?.tipo === 'calculada') return sugestao.total
  return informados
}

export interface AcompanhamentoData {
  data: DataISO | null
  /** Nova "última sugestão aplicada" para guardar. */
  ultimoAutomatico: DataISO | null
  atualizado: boolean
  mensagem: string | null
}

/**
 * Tipo data (R12): a data acompanha a sugestão enquanto for igual à última sugestão aplicada.
 * Se a pessoa digitou outra data, nada muda.
 */
export function acompanharSugestao(
  valorAtual: DataISO | null,
  ultimoAutomatico: DataISO | null,
  novaData: DataISO | null,
): AcompanhamentoData {
  if (novaData && ultimoAutomatico && valorAtual === ultimoAutomatico && novaData !== ultimoAutomatico) {
    return {
      data: novaData,
      ultimoAutomatico: novaData,
      atualizado: true,
      mensagem: `Prazo atualizado para ${formatarData(novaData)} conforme a nova sugestão.`,
    }
  }
  return { data: valorAtual, ultimoAutomatico, atualizado: false, mensagem: null }
}

export interface DatasDoPrazo {
  prazo: DataISO | null
  prazoHora: string | null
  prazoDias: number | null
  prazoCliente: DataISO | null
  prazoClienteDias: number | null
}

const PRAZO_VAZIO: DatasDoPrazo = {
  prazo: null,
  prazoHora: null,
  prazoDias: null,
  prazoCliente: null,
  prazoClienteDias: null,
}

/**
 * Prazo e prazo ao cliente (R11, R14).
 * Ideal: cliente = dias + folga. Fatal: cliente = mesmos dias. Data: os dois são a data; só aqui há hora.
 */
export function datasDoPrazo(
  entrada: { tipo: PrazoTipo | null; dias: number | null; data: DataISO | null; hora: string | null },
  parametros: ParametrosPrazo,
  hoje: DataISO,
  cal: Calendario,
): DatasDoPrazo {
  validarParametros(parametros)
  if (entrada.tipo === 'data') {
    if (!entrada.data) return PRAZO_VAZIO
    return {
      prazo: entrada.data,
      prazoHora: entrada.hora || null,
      prazoDias: null,
      prazoCliente: entrada.data,
      prazoClienteDias: null,
    }
  }
  const dias = diasValidos(entrada.dias)
  if (entrada.tipo === null || dias === null) return PRAZO_VAZIO
  const base = baseDeContagem(hoje, cal)
  const clienteDias = dias + folgaDoTipo(entrada.tipo, parametros)
  return {
    prazo: somarDiasUteis(base, dias, cal),
    prazoHora: null,
    prazoDias: dias,
    prazoCliente: somarDiasUteis(base, clienteDias, cal),
    prazoClienteDias: clienteDias,
  }
}

/** Hora ao desmarcar "Sem horário definido" (R14): mantém a digitada; senão a hora padrão. */
export function horaAoDefinirHorario(horaAtual: string | null, parametros: ParametrosPrazo): string {
  return horaAtual || validarParametros(parametros).horaPadrao
}

// ---------------------------------------------------------------------------
// Só interpretação (R15)

/** Verdadeiro se há itens e todos são interpretação. */
export function ehSoInterpretacao(itens: ReadonlyArray<{ servico: Servico }>): boolean {
  return itens.length > 0 && itens.every((it) => it.servico === 'interpretacao')
}

/** Prazo = data e início do primeiro evento com data; sem evento com data = nulo. */
export function prazoSoInterpretacao(
  eventos: ReadonlyArray<EventoInterpretacao>,
): { tipo: 'data'; prazo: DataISO; prazoHora: string | null } | null {
  const comData = eventos
    .filter((e): e is EventoInterpretacao & { data: DataISO } => !!e.data)
    .sort((a, b) => (a.data + (a.inicio ?? '')).localeCompare(b.data + (b.inicio ?? '')))
  const primeiro = comData[0]
  if (!primeiro) return null
  return { tipo: 'data', prazo: primeiro.data, prazoHora: primeiro.inicio || null }
}

// ---------------------------------------------------------------------------
// Fornecedor externo (R13)

export interface InfoFornecedor {
  dias: number
  /** Entrega do fornecedor se o orçamento for aprovado hoje. */
  data: DataISO
  prazoOrcamento: DataISO | null
  /** O prazo do orçamento não é posterior à entrega do fornecedor. */
  prazoNaoPosterior: boolean
}

/** Entrega do fornecedor contada da base de hoje; nulo se o fornecedor não informou o prazo. */
export function infoFornecedor(
  fornecedorPrazoDu: number | null,
  prazoOrcamento: DataISO | null,
  hoje: DataISO,
  cal: Calendario,
): InfoFornecedor | null {
  const dias = diasValidos(fornecedorPrazoDu)
  if (dias === null) return null
  const data = somarDiasUteis(baseDeContagem(hoje, cal), dias, cal)
  return { dias, data, prazoOrcamento, prazoNaoPosterior: !!prazoOrcamento && prazoOrcamento <= data }
}

/** Frase do fornecedor e, separado, o aviso quando o prazo do orçamento não é posterior (protótipo cotPz). */
export function textoInfoFornecedor(info: InfoFornecedor | null): { texto: string; aviso: string | null } {
  if (!info) {
    return {
      texto: 'O prazo ao cliente é definido manualmente, a partir do prazo que o fornecedor informar.',
      aviso: null,
    }
  }
  return {
    texto: `Fornecedor entrega em ${rotuloDiasUteis(info.dias)} (se aprovado hoje, ${formatarData(
      info.data,
    )}). Defina o prazo ao cliente com folga para revisão e possíveis atrasos.`,
    aviso:
      info.prazoNaoPosterior && info.prazoOrcamento
        ? `O prazo do orçamento (${formatarData(info.prazoOrcamento)}) não é posterior à entrega do fornecedor.`
        : null,
  }
}

// ---------------------------------------------------------------------------
// Opções (R16, R17)

export interface OpcaoParaPrazo {
  itens: ReadonlyArray<ItemParaPrazo>
  /** A pessoa digitou os dias da opção (`orcamento_opcoes.prazo_manual`). */
  manual: boolean
  diasInformados: number | null
}

export interface PrazoDaOpcao {
  sugestao: SugestaoPrazo
  dias: number | null
  prazo: DataISO | null
  clienteDias: number | null
}

/**
 * Com opções e tipo ideal ou fatal: cada opção tem sugestão, dias, data e dias ao cliente;
 * o prazo geral é a maior data. Com tipo data, use `datasDoPrazo` (uma data só).
 */
export function prazosDasOpcoes(
  opcoes: ReadonlyArray<OpcaoParaPrazo>,
  tipo: 'ideal' | 'fatal',
  parametros: ParametrosPrazo,
  hoje: DataISO,
  cal: Calendario,
): { opcoes: PrazoDaOpcao[]; prazoGeral: DataISO | null } {
  validarParametros(parametros)
  const base = baseDeContagem(hoje, cal)
  const folga = folgaDoTipo(tipo, parametros)
  const resultado = opcoes.map((o): PrazoDaOpcao => {
    const sugestao = sugerirPrazo(o.itens, parametros, hoje, cal)
    const dias = diasDoPrazo({ manual: o.manual, diasInformados: o.diasInformados }, sugestao)
    return {
      sugestao,
      dias,
      prazo: dias === null ? null : somarDiasUteis(base, dias, cal),
      clienteDias: dias === null ? null : dias + folga,
    }
  })
  let prazoGeral: DataISO | null = null
  for (const o of resultado) if (o.prazo && (!prazoGeral || o.prazo > prazoGeral)) prazoGeral = o.prazo
  return { opcoes: resultado, prazoGeral }
}

// ---------------------------------------------------------------------------
// Avisos (R18, R19)

/** "⚠ Feriado no período: Nome (DD/MM/AAAA, sexta) — esse dia não conta no prazo." ou nulo. */
export function avisoFeriados(hoje: DataISO, prazo: DataISO | null, cal: Calendario): string | null {
  if (!prazo || prazo <= hoje) return null
  const feriados = feriadosNoPeriodo(hoje, prazo, cal)
  if (!feriados.length) return null
  const varios = feriados.length > 1
  const lista = feriados
    .map(([d, nome]) => `${nome} (${formatarData(d)}, ${DIAS_DA_SEMANA[diaDaSemana(d)]})`)
    .join(', ')
  return `⚠ ${varios ? 'Feriados' : 'Feriado'} no período: ${lista} — ${
    varios ? 'esses dias não contam' : 'esse dia não conta'
  } no prazo.`
}

/** Sem opções, alerta quando o prazo informado é anterior à data sugerida. */
export function alertaPrazoAntesDaSugestao(
  prazo: DataISO | null,
  dataSugerida: DataISO | null,
  comOpcoes: boolean,
): string | null {
  if (comOpcoes || !prazo || !dataSugerida || prazo >= dataSugerida) return null
  return `⚠ O prazo informado (${formatarData(prazo)}) é anterior à sugestão (${formatarData(
    dataSugerida,
  )}). Confira se está correto.`
}

// ---------------------------------------------------------------------------
// Texto ao cliente (R20, R21)

export interface EntradaTextoPrazoCliente {
  tipo: PrazoTipo | null
  /** Dias do prazo (do orçamento ou da opção). */
  prazoDias: number | null
  prazo: DataISO | null
  prazoHora: string | null
  soInterpretacao: boolean
  /** Orçamento antigo sem dias gravados: resultado de `diasPrazoLegado`. */
  diasLegado?: number | null
}

/**
 * Texto do prazo para o cliente (e-mail e orçamento): "até 15/12/2026 às 18:00",
 * "2-3 dias úteis após a aprovação", "1 dia útil após a aprovação" ou "a combinar".
 * Só interpretação: nulo (o e-mail não tem linha de prazo).
 */
export function textoPrazoCliente(entrada: EntradaTextoPrazoCliente, parametros: ParametrosPrazo): string | null {
  validarParametros(parametros)
  if (entrada.soInterpretacao) return null
  if (entrada.tipo === 'data') {
    if (!entrada.prazo) return 'a combinar'
    return `até ${formatarData(entrada.prazo)}${entrada.prazoHora ? ` às ${entrada.prazoHora}` : ''}`
  }
  const dias = diasValidos(entrada.prazoDias)
  if (dias !== null) {
    const n = dias + folgaDoTipo(entrada.tipo, parametros)
    return entrada.tipo === 'ideal' && n > 1 ? `${n - 1}-${n} dias úteis após a aprovação` : rotuloAposAprovacao(n)
  }
  const legado = diasValidos(entrada.diasLegado)
  return legado === null ? 'a combinar' : rotuloAposAprovacao(legado)
}

/**
 * Orçamento antigo sem dias gravados (R21): dias úteis entre a criação e o prazo do cliente.
 * `criadoEm` já convertido para data (use `dataDeInstante`). N ≤ 0 → nulo ("a combinar").
 */
export function diasPrazoLegado(criadoEm: DataISO, prazoCliente: DataISO | null, cal: Calendario): number | null {
  if (!prazoCliente) return null
  const n = diasUteisEntre(criadoEm, prazoCliente, cal)
  return n > 0 ? n : null
}

// ---------------------------------------------------------------------------
// Completo para salvar (R22)

export type FaltaNoPrazo = 'prazo' | 'tipo' | 'prazo_cliente'

export function faltaNoPrazo(entrada: {
  soInterpretacao: boolean
  tipo: PrazoTipo | null
  prazo: DataISO | null
  prazoCliente: DataISO | null
  comOpcoes: boolean
}): FaltaNoPrazo | null {
  if (entrada.soInterpretacao) return null
  if (!entrada.prazo) return 'prazo'
  if (!entrada.tipo) return 'tipo'
  if (entrada.tipo !== 'data' && !entrada.comOpcoes && !entrada.prazoCliente) return 'prazo_cliente'
  return null
}

const MENSAGEM_FALTA: Record<FaltaNoPrazo, string> = {
  prazo: 'Informe o prazo',
  tipo: 'Escolha o tipo de prazo',
  prazo_cliente: 'Informe o prazo para o cliente',
}

export function mensagemFaltaNoPrazo(falta: FaltaNoPrazo): string {
  return MENSAGEM_FALTA[falta]
}

// ---------------------------------------------------------------------------
// Aprovação (R23, R24)

export interface EntradaAprovacao {
  tipo: PrazoTipo | null
  prazoDias: number | null
  prazo: DataISO | null
  prazoHora: string | null
  prazoCliente: DataISO | null
  /** Opção escolhida, quando o orçamento tem opções. */
  opcao?: { prazoDias: number | null; prazo: DataISO | null } | null
}

export interface PrazoAprovado {
  prazo: DataISO | null
  prazoHora: string | null
  prazoDias: number | null
  prazoCliente: DataISO | null
}

/**
 * Na aprovação, ideal e fatal são recontados a partir do dia da aprovação, e o prazo do cliente
 * junto (R24, segue docs/04; o protótipo não recalcula o do cliente). Tipo data mantém data e hora.
 * Opção sem dias e com data mantém a data da opção. Opção escolhida sem dias e sem data devolve tudo
 * nulo: quem aprova pede o prazo antes de criar o job, nunca herda o de outra opção (T-63, nota da T-37).
 */
export function prazoNaAprovacao(
  entrada: EntradaAprovacao,
  dataAprovacao: DataISO,
  parametros: ParametrosPrazo,
  cal: Calendario,
): PrazoAprovado {
  validarParametros(parametros)
  const mantido: PrazoAprovado = {
    prazo: entrada.prazo,
    prazoHora: entrada.prazoHora,
    prazoDias: entrada.prazoDias,
    prazoCliente: entrada.prazoCliente,
  }
  if (entrada.tipo !== 'ideal' && entrada.tipo !== 'fatal') return mantido

  const dias = diasValidos(entrada.opcao ? entrada.opcao.prazoDias : entrada.prazoDias)
  if (dias === null) {
    if (entrada.opcao?.prazo) return { ...mantido, prazo: entrada.opcao.prazo, prazoDias: null }
    if (entrada.opcao) return { prazo: null, prazoHora: null, prazoDias: null, prazoCliente: null }
    return mantido
  }
  const base = baseDeContagem(dataAprovacao, cal)
  return {
    prazo: somarDiasUteis(base, dias, cal),
    prazoHora: null,
    prazoDias: dias,
    prazoCliente: somarDiasUteis(base, dias + folgaDoTipo(entrada.tipo, parametros), cal),
  }
}
