/**
 * Regras da aba Arquivo (T-100, N-68): jobs concluídos e orçamentos arquivados. docs/07 "Arquivo";
 * protótipo `vArq` l. 679–683, `arqJob` l. 677, `antesTxt` l. 678 (não confundir com `arquivos.ts`).
 *
 * Funções puras: quem vê, quais jobs entram, o texto "antes do prazo", a montagem das linhas, a ordem e a busca.
 * "Hoje" e o calendário de feriados vêm por parâmetro.
 */

import { type Calendario, type DataISO, dataDeInstante, diasUteisEntre } from './diasUteis'
import type { Centavos, Moeda, Valor } from './dinheiro'
import type { Perfil } from './equipe'
import {
  type CondicaoCobranca,
  type JobFinanceiro,
  jobEstaNoArquivo,
  type SituacaoFinanceira,
  situacaoFinanceira,
} from './financeiro'
import { identificacaoPedido } from './numeracao'
import type { MotivoArquivamento } from './orcamento/gravacao'
import type { CatalogoIdiomas, ItemOrcamento } from './orcamento/item'
import { type ValorDaLista, valoresDaLista } from './orcamento/lista'
import { resumoDoOrcamento } from './orcamento/resumo'
import { ROTULO_DO_MOTIVO } from './orcamento/transicoes'
import { normalizarBusca } from './sugestoes'

export const PERFIS_DO_ARQUIVO: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']

export function podeVerArquivo(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DO_ARQUIVO.includes(perfil)
}

/** Linhas mostradas em cada lista; a busca e a contagem valem sobre todas. */
export const LIMITE_DO_ARQUIVO = 400

/**
 * Período lido do Arquivo (T-151, auditoria B-03). O Arquivo só cresce; abrir a tela baixava toda a história. Agora ela
 * abre com 12 meses e quem precisa de mais pede "Todo o histórico".
 */
export type PeriodoDoArquivo = '3m' | '12m' | 'tudo'

export const PERIODO_INICIAL_DO_ARQUIVO: PeriodoDoArquivo = '12m'

export const PERIODOS_DO_ARQUIVO: ReadonlyArray<{ valor: PeriodoDoArquivo; rotulo: string }> = [
  { valor: '3m', rotulo: '3 meses' },
  { valor: '12m', rotulo: '12 meses' },
  { valor: 'tudo', rotulo: 'Todo o histórico' },
]

const MESES_DO_PERIODO: Record<Exclude<PeriodoDoArquivo, 'tudo'>, number> = { '3m': 3, '12m': 12 }

/**
 * Primeiro dia lido: o dia 1 do mês de `hoje` menos os meses do período (3 meses: de 10/12 a leitura começa em 01/09).
 * Sempre no dia 1, para a leitura só mudar uma vez por mês. `null` = sem limite (todo o histórico).
 */
export function inicioDoPeriodoDoArquivo(periodo: PeriodoDoArquivo, hoje: DataISO): DataISO | null {
  if (periodo === 'tudo') return null
  const [ano, mes] = hoje.split('-').map(Number)
  const indice = ano * 12 + (mes - 1) - MESES_DO_PERIODO[periodo]
  return `${String(Math.floor(indice / 12)).padStart(4, '0')}-${String((indice % 12) + 1).padStart(2, '0')}-01`
}

/**
 * Texto sob "Liberado em": só quando a liberação foi antes do prazo. Dias úteis entre a liberação e o prazo
 * (feriados nacionais, da Prime e extras); sem nenhum no meio (ex.: sábado para domingo), sem número. Vazio = nada a mostrar.
 */
export function textoAntesDoPrazo(liberadoEm: DataISO | null, prazo: DataISO | null, cal: Calendario): string {
  if (!liberadoEm || !prazo || liberadoEm >= prazo) return ''
  const n = diasUteisEntre(liberadoEm, prazo, cal)
  if (n === 0) return 'liberado antes do prazo'
  return `liberado ${n} ${n === 1 ? 'dia útil' : 'dias úteis'} antes do prazo`
}

/**
 * O texto de R13 no resumo do job e no Arquivo (T-84), numa regra só. Job que já ficou em stand by não mostra: o prazo
 * não anda na liberação, e os dias parados fariam o número enganar. `semLiberado`: sem a palavra "liberado" no começo,
 * para quando a frase já diz "Liberado ao cliente em ...".
 */
export function textoDaLiberacaoNoPrazo(e: {
  liberadoEm: DataISO | null
  prazo: DataISO | null
  houveStandBy: boolean
  cal: Calendario
  semLiberado?: boolean
}): string {
  if (e.houveStandBy) return ''
  const texto = textoAntesDoPrazo(e.liberadoEm, e.prazo, e.cal)
  return e.semLiberado ? texto.replace(/^liberado /, '') : texto
}

// ---------------------------------------------------------------------------
// Jobs concluídos

/** Um job como o Arquivo o lê. Valor, condição, documento fiscal e tipo do cliente são os congelados na aprovação. */
export interface EntradaJobDoArquivo {
  id: string
  numero: number | null
  orcamentoNumero: number | null
  numeroLegado: string | null
  clienteNome: string
  /** Itens da opção aprovada. */
  itens: readonly ItemOrcamento[]
  /** Instantes ISO do banco. */
  aprovadoEm: string
  liberadoEm: string | null
  canceladoEm: string | null
  aprovacaoDesfeitaEm: string | null
  prazo: DataISO | null
  prazoCliente: DataISO | null
  /** Valor aprovado; nulo = não gravado (não é o mesmo que valor zero). */
  valor: Centavos | null
  moeda: Moeda
  condicaoCodigo: string | null
  condicaoDias: number | null
  documentoFiscal: JobFinanceiro['documentoFiscal']
  clientePessoaFisica: boolean
  /** O job teve algum período de stand by: o "N dias úteis antes do prazo" não vale (T-84 R13). */
  houveStandBy: boolean
  /** Recebimentos em vigor (os estornados já ficaram de fora), um `Valor` cada. */
  recebimentos: readonly Valor[]
  /** Nota ou invoice em vigor do job; nulo = sem nota. O vencimento mora na nota. */
  nota: { vencimento: DataISO | null } | null
  /** Todas as notas em vigor, com a parcela de cada uma (T-83 B3; ausente = só a `nota`, como nota única). */
  notas?: JobFinanceiro['notas']
  /** Parcelas gravadas no job (vigentes); nulo ou ausente = as da condição. */
  parcelas?: JobFinanceiro['parcelas']
  /** De onde conta o vencimento, já resolvido; ausente = o padrão. */
  baseVencimento?: JobFinanceiro['baseVencimento']
  /** Baixa sem nota em vigor (T-168); ausente = não. */
  baixaSemNota?: boolean
}

export interface ContextoDosJobs {
  /** Condições de pagamento pelo código (`condicoes_pagamento`). */
  condicoes: ReadonlyMap<string, CondicaoCobranca>
  catalogo: CatalogoIdiomas
  calendario: Calendario
  hoje: DataISO
}

export interface JobConcluido {
  id: string
  /** "job_orçamento". */
  numero: string
  numeroOrdem: number
  clienteNome: string
  servico: string
  aprovadoEm: DataISO
  prazo: DataISO | null
  liberadoEm: DataISO
  /** Instante da liberação, para a ordem. */
  liberadoNoInstante: string
  antesDoPrazo: string
  moeda: Moeda
  valor: Centavos
  /** Coluna "Financeiro" (T-87 R9): a situação do pagamento; nulo = sem cobrança (valor zero). */
  situacao: SituacaoFinanceira | null
  /** Baixa sem nota em vigor (T-168): o "Pago" aparece como "Pago sem nota". */
  baixaSemNota: boolean
}

/**
 * O que as regras do financeiro precisam do job. Único ponto da montagem: recebimentos em vigor, as notas, as parcelas
 * e a base do vencimento (T-87; T-83 B3).
 * Sem valor gravado devolve `null`. Tudo em reais (T-140): recebimento em outra moeda nem chega aqui, a leitura do
 * banco recusa (`moedaDoBanco`).
 */
export function jobFinanceiroDoArquivo(
  e: EntradaJobDoArquivo,
  condicoes: ReadonlyMap<string, CondicaoCobranca>,
): JobFinanceiro | null {
  if (e.valor === null) return null
  const condicao = e.condicaoCodigo ? condicoes.get(e.condicaoCodigo) : undefined
  return {
    ativo: e.canceladoEm === null && e.aprovacaoDesfeitaEm === null,
    total: { centavos: e.valor, moeda: e.moeda },
    pagamentos: e.recebimentos,
    condicao: {
      modo: condicao?.modo ?? 'nota',
      dias: e.condicaoDias ?? condicao?.dias ?? null,
      foraOMes: condicao?.foraOMes ?? false,
      parcelasDias: condicao?.parcelasDias ?? null,
    },
    documentoFiscal: e.documentoFiscal,
    clientePessoaFisica: e.clientePessoaFisica,
    liberadoEm: e.liberadoEm ? dataDeInstante(e.liberadoEm) : null,
    nota: e.nota,
    notas: e.notas,
    parcelas: e.parcelas,
    baseVencimento: e.baseVencimento,
    baixaSemNota: e.baixaSemNota,
  }
}

/** A linha do job, ou `null` quando ele não é do Arquivo. */
export function jobConcluidoDaLista(e: EntradaJobDoArquivo, ctx: ContextoDosJobs): JobConcluido | null {
  const financeiro = jobFinanceiroDoArquivo(e, ctx.condicoes)
  if (!financeiro || e.numero === null || e.liberadoEm === null) return null
  if (!jobEstaNoArquivo(financeiro, ctx.hoje, ctx.calendario)) return null
  const liberadoEm = dataDeInstante(e.liberadoEm)
  const prazo = e.prazoCliente ?? e.prazo
  return {
    id: e.id,
    numero: identificacaoPedido(e.orcamentoNumero ?? e.numeroLegado ?? '', e.numero),
    numeroOrdem: e.numero,
    clienteNome: e.clienteNome,
    servico: resumoDoOrcamento(e.itens, false, ctx.catalogo).servico,
    aprovadoEm: dataDeInstante(e.aprovadoEm),
    prazo,
    liberadoEm,
    liberadoNoInstante: e.liberadoEm,
    antesDoPrazo: textoDaLiberacaoNoPrazo({ liberadoEm, prazo, houveStandBy: e.houveStandBy, cal: ctx.calendario }),
    moeda: financeiro.total.moeda,
    valor: financeiro.total.centavos,
    situacao: situacaoFinanceira(financeiro, ctx.hoje, ctx.calendario),
    baixaSemNota: e.baixaSemNota === true,
  }
}

// ---------------------------------------------------------------------------
// Orçamentos arquivados

export interface EntradaOrcamentoArquivado {
  id: string
  numero: number | null
  numeroLegado: string | null
  /** `atualizado_em` lido: o "Reabrir" o manda para o banco recusar se outra pessoa mexeu depois. */
  atualizadoEm: string | null
  clienteNome: string
  consultorNome: string | null
  itens: readonly ItemOrcamento[]
  comOpcoes: boolean
  opcoesPorServico?: boolean
  valorPorArquivo: boolean
  totalManual: Centavos | null
  /** `orcamento_opcoes.total_sistema` na ordem das opções. */
  totaisPorOpcao: readonly (Centavos | null)[]
  moeda: Moeda
  /** Instantes ISO do banco. */
  enviadoEm: string | null
  arquivadoEm: string | null
  motivo: MotivoArquivamento | null
}

export interface OrcamentoArquivado {
  id: string
  numero: string
  numeroOrdem: number | null
  atualizadoEm: string | null
  clienteNome: string
  consultorNome: string | null
  servico: string
  enviadoEm: DataISO | null
  arquivadoEm: DataISO
  /** Instante do arquivamento, para a ordem. */
  arquivadoNoInstante: string
  motivo: string
  moeda: Moeda
  valores: ValorDaLista[]
}

/** A linha do orçamento arquivado, ou `null` quando ele não está arquivado. */
export function orcamentoArquivadoDaLista(
  e: EntradaOrcamentoArquivado,
  catalogo: CatalogoIdiomas,
): OrcamentoArquivado | null {
  if (!e.arquivadoEm) return null
  return {
    id: e.id,
    numero: e.numero !== null ? identificacaoPedido(e.numero, null) : (e.numeroLegado ?? ''),
    numeroOrdem: e.numero,
    atualizadoEm: e.atualizadoEm,
    clienteNome: e.clienteNome,
    consultorNome: e.consultorNome,
    servico: resumoDoOrcamento(e.itens, e.comOpcoes, catalogo, e.opcoesPorServico).servico,
    enviadoEm: e.enviadoEm ? dataDeInstante(e.enviadoEm) : null,
    arquivadoEm: dataDeInstante(e.arquivadoEm),
    arquivadoNoInstante: e.arquivadoEm,
    motivo: e.motivo ? ROTULO_DO_MOTIVO[e.motivo] : '—',
    moeda: e.moeda,
    valores: valoresDaLista(
      e.itens,
      e.comOpcoes,
      e.valorPorArquivo,
      e.totalManual,
      e.totaisPorOpcao,
      e.opcoesPorServico,
    ),
  }
}

// ---------------------------------------------------------------------------
// Ordem e busca

/** Instante mais recente primeiro; empate pelo número, do maior para o menor (sem número novo vai para o fim). */
function maisRecentePrimeiro(a: [string, number | null], b: [string, number | null]): number {
  return Date.parse(b[0]) - Date.parse(a[0]) || (b[1] ?? -1) - (a[1] ?? -1)
}

export function ordenarJobsConcluidos(jobs: readonly JobConcluido[]): JobConcluido[] {
  return [...jobs].sort((a, b) =>
    maisRecentePrimeiro([a.liberadoNoInstante, a.numeroOrdem], [b.liberadoNoInstante, b.numeroOrdem]),
  )
}

export function ordenarOrcamentosArquivados(orcamentos: readonly OrcamentoArquivado[]): OrcamentoArquivado[] {
  return [...orcamentos].sort((a, b) =>
    maisRecentePrimeiro([a.arquivadoNoInstante, a.numeroOrdem], [b.arquivadoNoInstante, b.numeroOrdem]),
  )
}

/** Busca por número (do job e do orçamento), cliente ou serviço, sem diferenciar acento nem maiúscula. */
export function filtrarArquivo<T extends { numero: string; clienteNome: string; servico: string }>(
  linhas: readonly T[],
  busca: string,
): T[] {
  const q = normalizarBusca(busca)
  if (!q) return [...linhas]
  return linhas.filter((l) => normalizarBusca(`${l.numero} ${l.clienteNome} ${l.servico}`).includes(q))
}
