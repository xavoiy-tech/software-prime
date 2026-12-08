/**
 * Faturamento: "A faturar" e emissão de nota fiscal ou invoice (T-86, parte A). Funções puras, sem banco e sem tela.
 * docs/07 "Situação financeira" e "Telas"; protótipo `fatHtml` e `emitirForm`.
 *
 * A garantia é o banco (funções da T-86 parte B); aqui ficam a regra para a tela. Quem estorna a nota é
 * `podeEstornar`, de `estorno.ts`. Descrição sugerida e textos da pendência ficam em `financeiro-nota.ts`.
 */

import { type Calendario, type DataISO, dataEhValida } from './diasUteis'
import { type Moeda, somarValores, type Valor } from './dinheiro'
import type { Perfil } from './equipe'
import {
  type CondicaoCobranca,
  type JobFinanceiro,
  type SomasPorMoeda,
  situacaoFinanceira,
  somarPorMoeda,
  vencimentoCliente,
} from './financeiro'
import {
  agruparNotaMensal,
  type GrupoNotaMensal,
  type JobParaNotaMensal,
  type rotuloDocumento,
} from './financeiro-nota'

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

/** O job como sai nas listas: `saldo` é o valor a faturar. */
export type JobAFaturar<J extends JobParaFaturar> = J & JobParaNotaMensal

/**
 * R1 e R2. As duas listas de "A faturar": nota mensal (cliente + mês da liberação) e por job.
 * O valor a faturar é o valor do job, não o que falta receber (R4): o antecipado já pago continua com o valor cheio.
 * Cliente com jobs em moedas diferentes no mesmo mês tem uma linha por moeda, porque uma nota não mistura moedas.
 */
export function listasAFaturar<J extends JobParaFaturar>(
  jobs: readonly J[],
  hoje: DataISO,
  cal: Calendario,
): { mensais: GrupoNotaMensal<JobAFaturar<J>>[]; porJob: JobAFaturar<J>[] } {
  const aFaturar = jobs
    .filter((job) => situacaoFinanceira(job, hoje, cal) === 'A faturar')
    .map((job): JobAFaturar<J> => ({ ...job, modo: job.condicao.modo, saldo: job.total }))
  const { mensais, porJob } = agruparNotaMensal(aFaturar)
  return { mensais: mensais.flatMap(separarPorMoeda), porJob }
}

function separarPorMoeda<J extends JobParaNotaMensal>(grupo: GrupoNotaMensal<J>): GrupoNotaMensal<J>[] {
  const moedas = [...new Set(grupo.jobs.map((j) => j.saldo.moeda))]
  return moedas.map((moeda) => {
    const jobs = grupo.jobs.filter((j) => j.saldo.moeda === moeda)
    return { ...grupo, jobs, saldos: somarPorMoeda(jobs.map((j) => j.saldo)) }
  })
}

/** Total a faturar por moeda. Recebe os jobs que já estão nas listas de "A faturar". */
export function indicadorAFaturar(aFaturar: readonly Pick<JobFinanceiro, 'total'>[]): SomasPorMoeda {
  return somarPorMoeda(aFaturar.map((j) => j.total))
}

/**
 * R5. Vencimento sugerido na janela de emissão (a pessoa pode trocar): a condição do cliente contada da emissão
 * (provisório, pergunta 13), passando ao próximo dia útil. Sem data de emissão não há sugestão.
 */
export function vencimentoSugerido(
  emissao: DataISO | null,
  condicao: CondicaoCobranca,
  cal: Calendario,
): DataISO | null {
  return vencimentoCliente(emissao, condicao, cal)
}

export const MSG_EMISSAO = {
  numero: 'Informe o número da nota/fatura',
  emissao: 'Informe a data de emissão',
  pendencia: 'Há pendência registrada: clique em “Pendência resolvida” antes de emitir',
  clientes: 'Jobs de clientes diferentes não entram na mesma nota',
  moedas: 'Jobs em moedas diferentes não entram na mesma nota',
  jaTemNota: 'Este job já tem nota emitida',
} as const

export interface EntradaEmissao {
  numero: string
  emissao: DataISO | null
  jobs: readonly {
    clienteId: string
    moeda: Moeda
    pendenciaAberta: boolean
    /** Já está numa nota não estornada. */
    notaEmVigor: boolean
  }[]
}

/**
 * R4 e R6. O que impede registrar a emissão; lista vazia = pode registrar.
 * Número repetido só o banco sabe (parte B).
 */
export function validarEmissao({ numero, emissao, jobs }: EntradaEmissao): string[] {
  const erros: string[] = []
  if (numero.trim() === '') erros.push(MSG_EMISSAO.numero)
  if (!dataEhValida(emissao)) erros.push(MSG_EMISSAO.emissao)
  if (jobs.some((j) => j.pendenciaAberta)) erros.push(MSG_EMISSAO.pendencia)
  if (new Set(jobs.map((j) => j.clienteId)).size > 1) erros.push(MSG_EMISSAO.clientes)
  if (new Set(jobs.map((j) => j.moeda)).size > 1) erros.push(MSG_EMISSAO.moedas)
  if (jobs.some((j) => j.notaEmVigor)) erros.push(MSG_EMISSAO.jaTemNota)
  return erros
}

export interface ValoresDaNota {
  vinculos: { jobId: string; valor: Valor }[]
  total: Valor
}

/**
 * R4. Cada job entra na nota pelo seu valor; o valor da nota é a soma.
 * Sem job ou com moedas diferentes é erro (valide antes com `validarEmissao`).
 */
export function valoresDaNota(jobs: readonly { id: string; total: Valor }[]): ValoresDaNota {
  if (jobs.length === 0) throw new Error('Nota sem job.')
  const vinculos = jobs.map((j) => ({ jobId: j.id, valor: j.total }))
  return {
    vinculos,
    total: somarValores(
      vinculos.map((v) => v.valor),
      jobs[0].total.moeda,
    ),
  }
}

type Documento = ReturnType<typeof rotuloDocumento>

/** R3 e R10. Título da janela de emissão. */
export function tituloDaEmissao(documento: Documento): string {
  return documento === 'invoice' ? 'Emitir invoice/fatura' : 'Emitir nota fiscal'
}

/** R10. Botão da lista; na nota mensal o texto é um só (como no protótipo). */
export function rotuloDoBotaoEmitir(documento: Documento, mensal: boolean): string {
  if (mensal) return 'Emitir nota do mês'
  return documento === 'invoice' ? 'Emitir invoice' : 'Emitir nota'
}
