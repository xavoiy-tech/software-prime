/**
 * Lista simples da aba Jobs, para o comercial e o financeiro (T-125, parte A; docs/03 linhas 8, 9 e 26).
 *
 * Mesma lista de `lista.ts` (`jobDaLista`), mas sem etapas, sem executores e sem prazo de etapa: o banco deixa de
 * entregar essas tabelas a esses dois perfis (parte D), e a tela passa a ler só o job, o orçamento aprovado e o stand by.
 * `jobDaLista` completo fica só para a coordenação.
 *
 * - A situação vem de `situacaoSimplesDoJob`; nada é recalculado a partir de etapas.
 * - Os filtros são os de hoje menos "A alocar" (que depende de etapa e executor): "Em andamento" continua incluindo o
 *   job disponível para liberar e o que a coordenação ainda não alocou (como já é hoje).
 * - A ordem "Prazo da etapa atual" não existe aqui (depende de etapa interna; pergunta 4 da T-125, provisório).
 * - Uma linha por item do orçamento aprovado. Hoje, num job com etapas, o item que não tem etapa (interpretação ou
 *   apostilamento junto de traduções) fica fora da lista; sem etapas não há como saber, então ele aparece. É a única
 *   diferença de conteúdo em relação à lista completa.
 * - Sem dinheiro: o resumo do item traz serviço, idiomas e palavras.
 */

import type { StatusParaConsultor } from '../andamento'
import type { JobParaFila } from '../fila'
import type { CatalogoIdiomas, ItemOrcamento } from '../orcamento/item'
import { resumoDoOrcamento } from '../orcamento/resumo'
import { disponivelNoResumo, type JobResumidoParaLiberar } from './liberacao'
import type { DadosParaLiberar } from './lista'
import { aguardandoDocumentoFinal } from './resumo'
import { situacaoSimplesDoJob } from './situacaoSimples'

export type FiltroDeJobsSimples = 'andamento' | 'stand_by' | 'liberados' | 'todos'
export type OrdemDeJobsSimples = 'prazo' | 'numero' | 'cliente'

export const FILTROS_DE_JOBS_SIMPLES: readonly { filtro: FiltroDeJobsSimples; rotulo: string }[] = [
  { filtro: 'andamento', rotulo: 'Em andamento' },
  { filtro: 'stand_by', rotulo: 'Stand by' },
  { filtro: 'liberados', rotulo: 'Liberados' },
  { filtro: 'todos', rotulo: 'Todos' },
]

export const ORDENS_DE_JOBS_SIMPLES: readonly { ordem: OrdemDeJobsSimples; rotulo: string }[] = [
  { ordem: 'prazo', rotulo: 'Prazo de entrega' },
  { ordem: 'numero', rotulo: 'Nº do job' },
  { ordem: 'cliente', rotulo: 'Cliente (A–Z)' },
]

/** O job só com colunas de `jobs` e o stand by: nenhuma etapa. */
export interface JobSemEtapas {
  id: string
  /** 'AAAA-MM-DD'. */
  prazo: string | null
  /** 'HH:MM'. */
  prazoHora: string | null
  liberado: boolean
  cancelado: boolean
  /** Existe período aberto em `standby_periodos`. */
  emStandBy: boolean
  motivoStandBy?: string | null
  /** `pronto_em` preenchido. */
  prontoMarcado: boolean
}

export interface EntradaJobDaListaSimples {
  job: JobSemEtapas
  numero: number
  clienteNome: string
  /** Itens da opção aprovada, na ordem do orçamento. */
  itens: readonly ItemOrcamento[]
  prazoTipo: 'fatal' | 'ideal' | null
  /** Instante ISO de `liberado_em`. */
  liberadoEm: string | null
  paraLiberar: DadosParaLiberar
}

export interface LinhaSimplesDeJob {
  chave: string
  itemId: string
  servico: string
  /** "Português → Inglês", ou vazio. */
  idiomas: string
  palavras: number | null
  /** Primeira linha do job: leva número, cliente e o botão/etiqueta de liberação. */
  primeira: boolean
}

export interface JobDaListaSimples {
  id: string
  numero: number
  clienteNome: string
  /** O que o comercial e o financeiro veem (docs/03). */
  situacao: StatusParaConsultor
  prazo: string | null
  prazoHora: string | null
  prazoTipo: 'fatal' | 'ideal' | null
  emStandBy: boolean
  motivoStandBy: string | null
  /** "AAAA-MM-DD" do dia da liberação (fuso de São Paulo); só em job liberado. */
  liberadoEm: string | null
  /** A coordenação já clicou "Disponível para liberar" e o job espera o comercial. */
  disponivelParaLiberar: boolean
  /** Para o botão "Marcar como liberado": `podeLiberarNoResumo`. */
  liberacao: JobResumidoParaLiberar
  linhas: LinhaSimplesDeJob[]
  /** Texto de busca: número, cliente e serviços. */
  busca: string
}

/** O job com o que a liberação precisa dele, sem etapas (`disponivelNoResumo`, `podeLiberarNoResumo`). */
export function liberacaoDoJobSimples(job: JobSemEtapas, p: DadosParaLiberar): JobResumidoParaLiberar {
  return {
    prontoMarcado: job.prontoMarcado,
    liberado: job.liberado,
    cancelado: job.cancelado,
    aguardandoDocumentoFinal: aguardandoDocumentoFinal({
      previa: p.previa,
      recebidoNoJobEm: p.documentoFinalNoJobEm,
      recebidoNoOrcamentoEm: p.documentoFinalNoOrcamentoEm,
    }),
    consultorDoOrcamentoId: p.consultorDoOrcamentoId,
    atendenteDoClienteId: p.atendenteDoClienteId,
    comercialDoJobAusente: p.comercialDoJobAusente,
  }
}

/**
 * O job sem nenhuma etapa, no formato da fila, só para o painel "Próximos prazos" de comercial e financeiro
 * (`juntarJobsDoPainel`, `proximosPrazos`): sem etapas, `statusDoJob` + `statusParaConsultor` dão a mesma situação que
 * `situacaoSimplesDoJob`. Nunca serve para a fila, a lista completa ou a janela do job: faltam as etapas (o teste
 * confere a equivalência com a situação simples).
 */
export function jobSemEtapasParaFila(j: JobSemEtapas): JobParaFila {
  return {
    id: j.id,
    prazo: j.prazo,
    prazoHora: j.prazoHora,
    liberado: j.liberado,
    cancelado: j.cancelado,
    emStandBy: j.emStandBy,
    motivoStandBy: j.motivoStandBy ?? null,
    prontoMarcado: j.prontoMarcado,
    etapas: [],
    itens: [],
  }
}

// Repetidos de `lista.ts` (que não os exporta) para não mexer nele nesta parte.
const chavePrazo = (data: string | null, hora: string | null): string => `${data ?? '9999'}${hora ?? ''}`

const texto = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

function resumoDoItem(item: ItemOrcamento, catalogo: CatalogoIdiomas) {
  const r = resumoDoOrcamento([item], false, catalogo)
  return {
    servico: r.servico,
    idiomas: r.de && r.para ? `${r.de} → ${r.para}` : r.de,
    palavras: r.palavras,
  }
}

/** Monta o que a lista simples mostra de um job. `dataDeInstante` converte o instante da liberação no dia (São Paulo). */
export function jobDaListaSimples(
  e: EntradaJobDaListaSimples,
  catalogo: CatalogoIdiomas,
  dataDeInstante: (instante: string) => string,
): JobDaListaSimples {
  const { job } = e
  const linhas: LinhaSimplesDeJob[] = e.itens.map((item, n) => ({
    chave: `${job.id}:${item.id}`,
    itemId: item.id,
    ...resumoDoItem(item, catalogo),
    primeira: n === 0,
  }))
  const liberacao = liberacaoDoJobSimples(job, e.paraLiberar)
  return {
    id: job.id,
    numero: e.numero,
    clienteNome: e.clienteNome,
    situacao: situacaoSimplesDoJob(job),
    prazo: job.prazo,
    prazoHora: job.prazoHora,
    prazoTipo: e.prazoTipo,
    emStandBy: job.emStandBy,
    motivoStandBy: job.motivoStandBy ?? null,
    liberadoEm: e.liberadoEm ? dataDeInstante(e.liberadoEm) : null,
    disponivelParaLiberar: disponivelNoResumo(liberacao),
    liberacao,
    linhas,
    busca: [String(e.numero), e.clienteNome, ...linhas.map((l) => l.servico)].join(' ').toLowerCase(),
  }
}

/** Mesmos filtros do protótipo (`vJobs`) que a lista completa tem, sem "A alocar". */
export function jobPassaNoFiltroSimples(job: JobDaListaSimples, filtro: FiltroDeJobsSimples): boolean {
  const r = job.situacao.rotulo
  switch (filtro) {
    case 'andamento':
      return r !== 'Liberado' && r !== 'Cancelado' && r !== 'Stand by'
    case 'stand_by':
      return r === 'Stand by'
    case 'liberados':
      return r === 'Liberado'
    case 'todos':
      return true
  }
}

/** Filtra, busca e ordena. Em "Liberados" sem ordem escolhida, o mais recente primeiro. */
export function listarJobsSimples(
  jobs: readonly JobDaListaSimples[],
  filtro: FiltroDeJobsSimples,
  busca: string,
  ordem: OrdemDeJobsSimples | null,
): JobDaListaSimples[] {
  const q = texto(busca.trim())
  const lista = jobs.filter((j) => jobPassaNoFiltroSimples(j, filtro) && (q === '' || texto(j.busca).includes(q)))
  const porPrazo = (a: JobDaListaSimples, b: JobDaListaSimples) =>
    chavePrazo(a.prazo, a.prazoHora).localeCompare(chavePrazo(b.prazo, b.prazoHora))
  const comparar: Record<OrdemDeJobsSimples, (a: JobDaListaSimples, b: JobDaListaSimples) => number> = {
    prazo: porPrazo,
    numero: (a, b) => b.numero - a.numero,
    cliente: (a, b) => a.clienteNome.localeCompare(b.clienteNome, 'pt') || porPrazo(a, b),
  }
  if (filtro === 'liberados' && ordem === null) {
    return lista.sort((a, b) => (b.liberadoEm ?? '').localeCompare(a.liberadoEm ?? '') || b.numero - a.numero)
  }
  return lista.sort(comparar[ordem ?? 'prazo'])
}
