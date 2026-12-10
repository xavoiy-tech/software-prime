/**
 * Faturamento: "A faturar" e emissão de nota fiscal ou invoice (T-86, parte A). Funções puras, sem banco e sem tela.
 * docs/07 "Situação financeira" e "Telas"; protótipo `fatHtml` e `emitirForm`.
 *
 * A garantia é o banco (funções da T-86 parte B); aqui ficam a regra para a tela. Quem estorna a nota é
 * `podeEstornar`, de `estorno.ts`. Descrição sugerida e textos da pendência ficam em `financeiro-nota.ts`.
 */

import { type Calendario, type DataISO, dataEhValida } from './diasUteis'
import { type Centavos, somarValores, type Valor } from './dinheiro'
import type { Perfil } from './equipe'
import {
  type JobFinanceiro,
  notasEmVigorDoJob,
  parcelasDoJob,
  parcelasDoJobSemNota,
  regraDoVencimento,
  semEmissaoDeNota,
  situacaoFinanceira,
  somaEmReais,
  vencimentoCliente,
} from './financeiro'
import { agruparNotaMensal, type GrupoNotaMensal, type JobParaNotaMensal, rotuloDocumento } from './financeiro-nota'
import {
  dataBaseDoVencimento,
  type ModoDeEmissao,
  modosDeEmissao,
  type NotaDaParcela,
  type Parcela,
  vencimentoGravadoDaNotaUnica,
  vencimentoSugeridoDaParcela,
} from './parcelas'

export const PERFIS_DA_EMISSAO: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']

export function podeEmitir(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DA_EMISSAO.includes(perfil)
}

/** Registrar e resolver a pendência que impede a emissão: os mesmos perfis que emitem (T-86 R7). */
export function podeRegistrarPendencia(perfil: Perfil | null): boolean {
  return podeEmitir(perfil)
}

export interface JobParaFaturar extends JobFinanceiro {
  id: string
  clienteId: string
}

/**
 * O job como sai nas listas: `saldo` é o valor a faturar; `parcelas` são as que valem para o job, `parcelasSemNota`
 * as que ainda pedem nota e `modos` como a próxima nota pode sair (P-09).
 */
export type JobAFaturar<J extends JobParaFaturar> = J &
  JobParaNotaMensal & {
    parcelas: Parcela[]
    parcelasSemNota: Parcela[]
    modos: ModoDeEmissao[]
  }

/**
 * Valor a faturar do job: a soma das parcelas que ainda não têm nota. Sem nota nenhuma, é o valor do job (nota única
 * ou todas as parcelas); com a nota de alguma parcela já emitida, só o das que faltam. É o valor cheio, não o que falta
 * receber (R4; Provisório P-16): o antecipado já pago continua com o valor cheio.
 */
export function valorAFaturar(job: JobFinanceiro): Valor {
  const centavos = parcelasDoJobSemNota(job).reduce((soma, p) => soma + p.valor, 0)
  return { centavos, moeda: job.total.moeda }
}

/**
 * Valor da nota de um job (P-16): nota única = o valor do job; nota de uma parcela = o valor dessa parcela.
 * Parcela que o job não tem é erro (valide antes com `validarEmissao`).
 */
export function valorDaNotaDoJob(job: JobFinanceiro, parcelaNumero: number | null): Valor {
  if (parcelaNumero === null) return job.total
  const parcela = parcelasDoJob(job).find((p) => p.numero === parcelaNumero)
  if (!parcela) throw new Error(`O job não tem a parcela ${parcelaNumero}.`)
  return { centavos: parcela.valor, moeda: job.total.moeda }
}

type Documento = ReturnType<typeof rotuloDocumento>

/** "nota" ou "invoice", pelo documento fiscal do job (R10). */
export function documentoDoJob(job: Pick<JobFinanceiro, 'documentoFiscal'>): Documento {
  return rotuloDocumento(job.documentoFiscal, null)
}

/** Grupo da nota mensal: o cliente, o mês da liberação e o documento (uma nota tem um tipo só). */
export type GrupoMensalAFaturar<J extends JobParaNotaMensal> = GrupoNotaMensal<J> & { documento: Documento }

/**
 * R1 e R2. As duas listas de "A faturar": nota mensal (cliente + mês da liberação) e por job.
 * O valor a faturar é `valorAFaturar` (P-16). Job em parcelas fica na lista enquanto alguma parcela não tem nota (P-11).
 * A nota mensal se divide também por documento: uma nota cobre só notas ou só invoices (revisão da parte A, item 4).
 */
export function listasAFaturar<J extends JobParaFaturar>(
  jobs: readonly J[],
  hoje: DataISO,
  cal: Calendario,
): { mensais: GrupoMensalAFaturar<JobAFaturar<J>>[]; porJob: JobAFaturar<J>[] } {
  const aFaturar = jobs
    .filter((job) => situacaoFinanceira(job, hoje, cal) === 'A faturar')
    .map((job): JobAFaturar<J> => {
      const parcelas = parcelasDoJob(job)
      return {
        ...job,
        modo: job.condicao.modo,
        saldo: valorAFaturar(job),
        parcelas,
        parcelasSemNota: parcelasDoJobSemNota(job),
        modos: modosDeEmissao(parcelas, notasEmVigorDoJob(job)),
      }
    })
  const { mensais, porJob } = agruparNotaMensal(aFaturar)
  const porDocumento = mensais.flatMap((grupo) => {
    const docs = new Map<Documento, JobAFaturar<J>[]>()
    for (const j of grupo.jobs) docs.set(documentoDoJob(j), [...(docs.get(documentoDoJob(j)) ?? []), j])
    return [...docs].map(
      ([documento, doDocumento]): GrupoMensalAFaturar<JobAFaturar<J>> => ({
        ...grupo,
        documento,
        jobs: doDocumento,
        saldoTotal: somaEmReais(doDocumento.map((j) => j.saldo)),
      }),
    )
  })
  return { mensais: porDocumento, porJob }
}

/**
 * Quando o mesmo cliente e mês têm uma nota mensal de nota e outra de invoice, as duas linhas ficariam iguais:
 * devolve "Nota" ou "Invoice" para distinguir. Sem o par, `null` (nenhuma etiqueta redundante).
 */
export function documentoQueDistingueOGrupo(
  grupo: Pick<GrupoMensalAFaturar<JobParaNotaMensal>, 'clienteId' | 'mes' | 'documento'>,
  todos: readonly Pick<GrupoMensalAFaturar<JobParaNotaMensal>, 'clienteId' | 'mes' | 'documento'>[],
): 'Nota' | 'Invoice' | null {
  const par = todos.some(
    (g) => g.clienteId === grupo.clienteId && g.mes === grupo.mes && g.documento !== grupo.documento,
  )
  if (!par) return null
  return grupo.documento === 'invoice' ? 'Invoice' : 'Nota'
}

/** Texto da linha do job em parcelas ("3 parcelas · 1 com nota"); job de parcela única não tem. */
export function resumoDeParcelasNaLista(job: {
  parcelas: readonly Parcela[]
  parcelasSemNota: readonly Parcela[]
}): string | null {
  const n = job.parcelas.length
  if (n < 2) return null
  const comNota = n - job.parcelasSemNota.length
  return comNota > 0 ? `${n} parcelas · ${comNota} com nota` : `${n} parcelas`
}

/**
 * "Conta da entrega" ou "Conta da nota": de onde o vencimento sugerido conta (R5'). O antecipado conta da nota
 * (Provisório P-46, o mesmo de `vencimentoSugerido`).
 */
export function fraseDaBaseDoVencimento(job: Pick<JobFinanceiro, 'condicao' | 'baseVencimento'>): string {
  if (job.condicao.modo === 'antecipado') return 'Conta da nota'
  return regraDoVencimento(job).base === 'nota' ? 'Conta da nota' : 'Conta da entrega'
}

/**
 * "Registrar pendência" só aparece em job que está em "A faturar" e ainda não tem nenhuma nota em vigor: o banco
 * recusa pendência em job com nota (revisão da parte B, item 3). Quem chama passa jobs das listas de "A faturar".
 */
export function podeRegistrarPendenciaNoJob(job: JobFinanceiro): boolean {
  return notasEmVigorDoJob(job).length === 0
}

// ---------------------------------------------------------------------------
// PDF da nota (R12; Provisório P-20)

/** Tamanho máximo do PDF da nota: o do bucket `notas` (10 MB). */
export const LIMITE_DO_PDF_DA_NOTA = 10 * 1024 * 1024

export const MSG_PDF_DA_NOTA = {
  tipo: 'O arquivo da nota precisa ser um PDF.',
  tamanho: 'O PDF da nota pode ter no máximo 10 MB.',
} as const

/** R12. Só PDF, até 10 MB. Devolve a frase do problema, ou `null` quando o arquivo serve. */
export function validarPdfDaNota(arquivo: { name: string; type: string; size: number }): string | null {
  if (arquivo.type !== 'application/pdf' && !/\.pdf$/i.test(arquivo.name)) return MSG_PDF_DA_NOTA.tipo
  if (arquivo.size > LIMITE_DO_PDF_DA_NOTA) return MSG_PDF_DA_NOTA.tamanho
  return null
}

/** Chave do PDF no bucket `notas` (`AAAA/<código>.pdf`), no formato que `registrar_emissao` aceita. */
export function chaveDoPdfDaNota(hoje: DataISO, codigo: string): string {
  return `${hoje.slice(0, 4)}/${codigo}.pdf`
}

/** Total a faturar, em reais (`valorAFaturar` de cada um). Recebe os jobs que já estão nas listas de "A faturar". */
export function indicadorAFaturar(aFaturar: readonly JobFinanceiro[]): Centavos {
  return somaEmReais(aFaturar.map(valorAFaturar))
}

/**
 * R5. Vencimento sugerido na janela de emissão (a pessoa pode trocar), passando ao próximo dia útil e nunca antes da
 * emissão (P-44). Conta da base do job (`baseVencimento`: "entrega" por padrão, P-01, = a liberação; "nota" = a
 * emissão), com os dias da parcela (Provisório P-03 para "fora o mês" e mensal):
 * - nota única: o vencimento da última parcela (P-10); com parcela única, o dela;
 * - nota de uma parcela (`parcelaNumero`): o daquela parcela.
 * Provisório P-46: o antecipado continua contando da emissão, como antes das parcelas (a nota sai depois do
 * pagamento, e com base "entrega" o job ainda não liberado ficaria sem sugestão). Sem data de emissão, ou parcela que o
 * job não tem, não há sugestão.
 */
export function vencimentoSugerido(
  job: JobFinanceiro,
  emissao: DataISO | null,
  cal: Calendario,
  parcelaNumero: number | null = null,
): DataISO | null {
  if (emissao === null || emissao === '') return null
  if (job.condicao.modo === 'antecipado') return vencimentoCliente(emissao, job.condicao, cal) // P-46
  const regra = regraDoVencimento(job)
  const dataBase = dataBaseDoVencimento({
    base: regra.base,
    liberadoEm: job.liberadoEm,
    emissaoNota: emissao,
    semEmissao: semEmissaoDeNota(job),
  })
  const parcelas = parcelasDoJob(job)
  if (parcelaNumero === null) return vencimentoGravadoDaNotaUnica(parcelas, dataBase, regra, emissao, cal)
  const parcela = parcelas.find((p) => p.numero === parcelaNumero)
  return parcela ? vencimentoSugeridoDaParcela(dataBase, parcela.dias, regra, emissao, cal) : null
}

export const MSG_EMISSAO = {
  numero: 'Informe o número da nota/fatura',
  emissao: 'Informe a data de emissão',
  emissaoFutura: 'A data de emissão não pode ser no futuro.',
  pendencia: 'Há pendência registrada: clique em “Pendência resolvida” antes de emitir',
  clientes: 'Jobs de clientes diferentes não entram na mesma nota',
  jaTemNota: 'Este job já tem nota emitida',
  // Mesmas frases de `registrar_emissao` (T-83 B2).
  vencimentoAntes: 'O vencimento não pode ser anterior à data de emissão.',
  parcelaUmJob: 'Nota de parcela é de um job só.',
  semParcelas: 'Este job não tem parcelas.',
  parcelaNaoEncontrada: 'Parcela não encontrada.',
  parcelaComNota: 'Esta parcela já tem nota emitida.',
} as const

export interface EntradaEmissao {
  numero: string
  emissao: DataISO | null
  /** Hoje; com ele, emissão depois de hoje é recusada (só a tela confere: o banco aceita). */
  hoje?: DataISO
  /** Vencimento escolhido; nulo ou ausente = sem vencimento. */
  vencimento?: DataISO | null
  /** Nota de uma parcela (P-09); nulo ou ausente = nota única. */
  parcelaNumero?: number | null
  jobs: readonly {
    clienteId: string
    pendenciaAberta: boolean
    /** Já está numa nota não estornada (de qualquer parcela). */
    notaEmVigor: boolean
    /** Parcelas que valem para o job (`parcelasDoJob`); só a nota de parcela precisa. */
    parcelas?: readonly Parcela[]
    /** Notas em vigor do job, com a parcela de cada uma; só a nota de parcela precisa. */
    notas?: readonly NotaDaParcela[]
  }[]
}

/** Regras da nota de uma parcela (as mesmas de `registrar_emissao`). */
function errosDaParcela(parcelaNumero: number, jobs: EntradaEmissao['jobs']): string[] {
  if (jobs.length > 1) return [MSG_EMISSAO.parcelaUmJob]
  const job = jobs[0]
  if (!job) return []
  const parcelas = job.parcelas ?? []
  if (parcelas.length < 2) return [MSG_EMISSAO.semParcelas]
  if (!parcelas.some((p) => p.numero === parcelaNumero)) return [MSG_EMISSAO.parcelaNaoEncontrada]
  const notas = job.notas ?? []
  if (notas.some((n) => n.parcelaNumero === null)) return [MSG_EMISSAO.jaTemNota]
  if (notas.some((n) => n.parcelaNumero === parcelaNumero)) return [MSG_EMISSAO.parcelaComNota]
  return []
}

/**
 * R4 e R6. O que impede registrar a emissão; lista vazia = pode registrar.
 * - Nota única: nenhum job pode ter nota em vigor (nem de parcela).
 * - Nota de parcela (P-09): um job só, com 2 ou mais parcelas, a parcela existe, sem nota única e sem nota dessa
 *   parcela em vigor; as outras parcelas podem já ter nota.
 * - Vencimento antes da emissão é recusado (Provisório P-22, a frase do banco).
 * Número repetido só o banco sabe (parte B).
 */
export function validarEmissao({ numero, emissao, hoje, vencimento, parcelaNumero, jobs }: EntradaEmissao): string[] {
  const erros: string[] = []
  if (numero.trim() === '') erros.push(MSG_EMISSAO.numero)
  const emissaoValida = dataEhValida(emissao)
  if (!emissaoValida) erros.push(MSG_EMISSAO.emissao)
  else if (hoje && emissao > hoje) erros.push(MSG_EMISSAO.emissaoFutura)
  if (emissaoValida && dataEhValida(vencimento) && vencimento < emissao) erros.push(MSG_EMISSAO.vencimentoAntes)
  if (jobs.some((j) => j.pendenciaAberta)) erros.push(MSG_EMISSAO.pendencia)
  if (new Set(jobs.map((j) => j.clienteId)).size > 1) erros.push(MSG_EMISSAO.clientes)
  if (parcelaNumero === null || parcelaNumero === undefined) {
    if (jobs.some((j) => j.notaEmVigor)) erros.push(MSG_EMISSAO.jaTemNota)
  } else erros.push(...errosDaParcela(parcelaNumero, jobs))
  return erros
}

export interface ValoresDaNota {
  vinculos: { jobId: string; valor: Valor }[]
  total: Valor
}

/**
 * R4. Cada job entra na nota pelo seu valor; o valor da nota é a soma.
 * Sem job é erro (valide antes com `validarEmissao`).
 */
export function valoresDaNota(jobs: readonly { id: string; total: Valor }[]): ValoresDaNota {
  if (jobs.length === 0) throw new Error('Nota sem job.')
  const vinculos = jobs.map((j) => ({ jobId: j.id, valor: j.total }))
  return {
    vinculos,
    total: somarValores(
      vinculos.map((v) => v.valor),
      'BRL',
    ),
  }
}

/** R3 e R10. Título da janela de emissão. */
export function tituloDaEmissao(documento: Documento): string {
  return documento === 'invoice' ? 'Emitir invoice/fatura' : 'Emitir nota fiscal'
}

/** R10. Botão da lista; na nota mensal o texto é um só (como no protótipo). */
export function rotuloDoBotaoEmitir(documento: Documento, mensal: boolean): string {
  if (mensal) return 'Emitir nota do mês'
  return documento === 'invoice' ? 'Emitir invoice' : 'Emitir nota'
}
