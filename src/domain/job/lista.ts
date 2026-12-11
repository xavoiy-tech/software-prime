/**
 * Lista da aba Jobs (T-68, N-36; docs/05 "Aba Jobs"; protótipo `vJobs`).
 *
 * Recebe o job já convertido para a fila (`jobParaFila`) e os itens do orçamento aprovado, e devolve o que a tela
 * mostra: uma linha por item (job com vários itens), as etapas com o estado de cada uma, quem está com a etapa
 * atual, o prazo da etapa e o status. Filtros, busca e ordenação também ficam aqui. A tela só desenha.
 *
 * - Status e situação por etapa vêm de `andamento.ts`; nada é recalculado aqui.
 * - Sem dinheiro: o resumo do item traz serviço, idiomas e palavras.
 * - TJ (N-43, T-75): a coluna mostra o texto do TJ, "pendente", "na assinatura" ou "—"; a busca acha pelo número.
 */

import {
  andamentoDoJob,
  type EstadoNaLista,
  type StatusJob,
  type StatusParaConsultor,
  statusParaConsultor,
} from '../andamento'
import type { JobParaFila } from '../fila'
import type { CatalogoIdiomas, ItemOrcamento } from '../orcamento/item'
import { resumoDoOrcamento } from '../orcamento/resumo'
import { type JobParaLiberacao, jobDisponivelParaLiberar, jobParaLiberacao } from './liberacao'
import { aguardandoDocumentoFinal } from './resumo'
import {
  blocosDeTj,
  type CatalogoDoTj,
  type CelulaDoTj,
  celulaDoTj,
  type ItemDoTj,
  type RegistroDeTj,
  textoDeBuscaDoTj,
  tjDevidoAgora,
} from './tj'

export type FiltroDeJobs = 'alocar' | 'andamento' | 'stand_by' | 'liberados' | 'todos'
export type OrdemDeJobs = 'prazo' | 'etapa' | 'numero' | 'cliente'

export const FILTROS_DE_JOBS: readonly { filtro: FiltroDeJobs; rotulo: string }[] = [
  { filtro: 'alocar', rotulo: 'A alocar' },
  { filtro: 'andamento', rotulo: 'Em andamento' },
  { filtro: 'stand_by', rotulo: 'Stand by' },
  { filtro: 'liberados', rotulo: 'Liberados' },
  { filtro: 'todos', rotulo: 'Todos' },
]

export const ORDENS_DE_JOBS: readonly { ordem: OrdemDeJobs; rotulo: string }[] = [
  { ordem: 'prazo', rotulo: 'Prazo de entrega' },
  { ordem: 'etapa', rotulo: 'Prazo da etapa atual' },
  { ordem: 'numero', rotulo: 'Nº do job' },
  { ordem: 'cliente', rotulo: 'Cliente (A–Z)' },
]

/** O que a liberação precisa do orçamento e do job, além das etapas (T-84). */
export interface DadosParaLiberar {
  /** `orcamentos.consultor_id` (D1). */
  consultorDoOrcamentoId: string | null
  /** `clientes.atendente_id` do cliente do orçamento (T-156). */
  atendenteDoClienteId: string | null
  /** O comercial dono do job está ausente (`comercialDoJobAusente`, T-156). */
  comercialDoJobAusente: boolean
  previa: boolean
  /** Instante ISO de `jobs.documento_final_recebido_em`. */
  documentoFinalNoJobEm: string | null
  /** Instante ISO de `orcamentos.documento_final_em`. */
  documentoFinalNoOrcamentoEm: string | null
}

export interface EntradaJobDaLista {
  /** Job no formato da fila (`jobParaFila`); `itens` na ordem do orçamento. */
  job: JobParaFila
  numero: number
  clienteNome: string
  /** Itens da opção aprovada, na ordem do orçamento. */
  itens: readonly ItemOrcamento[]
  prazoTipo: 'fatal' | 'ideal' | null
  /** Instante ISO de `liberado_em`. */
  liberadoEm: string | null
  paraLiberar: DadosParaLiberar
  /** TJ do job (T-75): sem isto a coluna mostra "—" em todas as linhas. */
  tj?: {
    /** Itens da opção aprovada com os destinos gravados, na ordem do orçamento. */
    itens: readonly ItemDoTj[]
    /** TJs ativos do orçamento. */
    registros: readonly RegistroDeTj[]
    idiomas: CatalogoDoTj
  }
}

export interface EtapaDaLinha {
  id: string
  sigla: string
  estado: EstadoNaLista
}

export interface ExecutorDaLinha {
  executorId: string
  situacao: 'em andamento' | 'pausado' | 'na fila'
}

/**
 * O que a coluna do executor mostra na linha:
 * - `em_etapa`: etapa(s) atual(is) do item (executores e/ou "alocar");
 * - `aguardando`: item com etapas por fazer, mas nenhuma é a atual ("aguardando a etapa anterior");
 * - `concluido`: todas as etapas do item feitas;
 * - `nenhuma`: item sem etapas.
 */
export type SituacaoDaLinha = 'em_etapa' | 'aguardando' | 'concluido' | 'nenhuma'

export interface LinhaDeJob {
  chave: string
  itemId: string
  servico: string
  /** "Português → Inglês", ou vazio. */
  idiomas: string
  palavras: number | null
  etapas: EtapaDaLinha[]
  situacao: SituacaoDaLinha
  executores: ExecutorDaLinha[]
  /** Há parte aberta sem executor: a tela mostra "alocar". */
  faltaAlocar: boolean
  /** TJ do item (R10): números, o que falta e o texto da célula. */
  tj: CelulaDoTj
  /** Menor prazo das partes abertas das etapas atuais do item. */
  prazoDaEtapa: { data: string; hora: string | null } | null
  /** Primeira linha do job: leva número, cliente e o botão/etiqueta de liberação. */
  primeira: boolean
}

export interface JobDaLista {
  id: string
  numero: number
  clienteNome: string
  status: StatusJob
  /** O que o comercial e o financeiro veem (status simplificado, docs/03). */
  statusSimples: StatusParaConsultor
  prazo: string | null
  prazoHora: string | null
  prazoTipo: 'fatal' | 'ideal' | null
  emStandBy: boolean
  motivoStandBy: string | null
  /** "AAAA-MM-DD" do dia da liberação (fuso de São Paulo); só em job liberado. */
  liberadoEm: string | null
  /** A coordenação já clicou "Disponível para liberar" e o job espera o comercial (R4). Não é o mesmo que "tudo concluído". */
  disponivelParaLiberar: boolean
  /** Para o botão e a etiqueta da liberação: `acoesDaLiberacao`. */
  liberacao: JobParaLiberacao
  /** Menor prazo de etapa entre as etapas atuais do job (para ordenar). */
  prazoDaEtapaAtual: string | null
  linhas: LinhaDeJob[]
  /** Texto de busca: número, cliente, serviços e números do TJ. */
  busca: string
}

/** O job com o que a liberação precisa dele (botões, etiquetas, faixas). */
export function liberacaoDoJob(job: JobParaFila, p: DadosParaLiberar): JobParaLiberacao {
  return jobParaLiberacao(job, {
    aguardandoDocumentoFinal: aguardandoDocumentoFinal({
      previa: p.previa,
      recebidoNoJobEm: p.documentoFinalNoJobEm,
      recebidoNoOrcamentoEm: p.documentoFinalNoOrcamentoEm,
    }),
    consultorDoOrcamentoId: p.consultorDoOrcamentoId,
    atendenteDoClienteId: p.atendenteDoClienteId,
    comercialDoJobAusente: p.comercialDoJobAusente,
  })
}

const chavePrazo = (data: string | null, hora: string | null): string => `${data ?? '9999'}${hora ?? ''}`

function resumoDoItem(item: ItemOrcamento, catalogo: CatalogoIdiomas) {
  const r = resumoDoOrcamento([item], false, catalogo)
  return {
    servico: r.servico,
    idiomas: r.de && r.para ? `${r.de} → ${r.para}` : r.de,
    palavras: r.palavras,
  }
}

/** Monta o que a lista mostra de um job. `dataDeInstante` converte o instante da liberação no dia (São Paulo). */
export function jobDaLista(
  e: EntradaJobDaLista,
  catalogo: CatalogoIdiomas,
  dataDeInstante: (instante: string) => string,
): JobDaLista {
  const { job } = e
  const andamento = andamentoDoJob(job)
  const status = andamento.status
  const etapasVivas = job.etapas.filter((x) => !x.removida)
  const porItem = new Map<string, typeof etapasVivas>()
  for (const et of etapasVivas) porItem.set(et.itemId, [...(porItem.get(et.itemId) ?? []), et])

  const itensComEtapa = e.itens.filter((i) => porItem.has(i.id))
  const itensDasLinhas = itensComEtapa.length > 0 ? itensComEtapa : e.itens.slice(0, 1)
  const blocosDeTjDoJob = e.tj ? blocosDeTj(e.tj.itens, e.tj.idiomas) : []
  const registrosDeTj = e.tj?.registros ?? []

  const linhas: LinhaDeJob[] = itensDasLinhas.map((item, n) => {
    const doItem = porItem.get(item.id) ?? []
    const etapas: EtapaDaLinha[] = doItem.map((et) => ({
      id: et.id,
      sigla: et.etapaCod,
      estado: andamento.porEtapa.get(et.id)?.estado ?? 'aguardando',
    }))
    const atuaisDoItem = doItem.filter((et) => andamento.porEtapa.get(et.id)?.estado === 'atual')
    const executores: ExecutorDaLinha[] = []
    let faltaAlocar = false
    let prazoDaEtapa: LinhaDeJob['prazoDaEtapa'] = null
    for (const et of atuaisDoItem) {
      const sit = andamento.porEtapa.get(et.id)
      if (!sit) continue
      for (const x of sit.executores) {
        if (!executores.some((o) => o.executorId === x.executorId && o.situacao === x.situacao)) executores.push(x)
      }
      faltaAlocar ||= sit.faltaAlocar
      for (const p of et.partes) {
        if (p.concluida || !p.prazo) continue
        if (!prazoDaEtapa || chavePrazo(p.prazo, p.hora ?? null) < chavePrazo(prazoDaEtapa.data, prazoDaEtapa.hora)) {
          prazoDaEtapa = { data: p.prazo, hora: p.hora ?? null }
        }
      }
    }
    const situacao: SituacaoDaLinha =
      doItem.length === 0
        ? 'nenhuma'
        : atuaisDoItem.length > 0
          ? 'em_etapa'
          : etapas.every((x) => x.estado === 'concluida')
            ? 'concluido'
            : 'aguardando'
    return {
      chave: `${job.id}:${item.id}`,
      itemId: item.id,
      ...resumoDoItem(item, catalogo),
      etapas,
      situacao,
      executores,
      faltaAlocar,
      tj: celulaDoTj(
        blocosDeTjDoJob.filter((b) => b.itemId === item.id),
        registrosDeTj,
        (b) => (e.tj ? tjDevidoAgora(b, e.tj.idiomas, job.etapas) : true),
      ),
      prazoDaEtapa,
      primeira: n === 0,
    }
  })

  const prazosAtuais = linhas
    .map((l) => l.prazoDaEtapa)
    .filter((x): x is { data: string; hora: string | null } => x !== null)
    .map((x) => chavePrazo(x.data, x.hora))
    .sort()

  const liberacao = liberacaoDoJob(job, e.paraLiberar)

  return {
    id: job.id,
    numero: e.numero,
    clienteNome: e.clienteNome,
    status,
    statusSimples: statusParaConsultor(status, job.motivoStandBy, job.prontoMarcado),
    prazo: job.prazo,
    prazoHora: job.prazoHora,
    prazoTipo: e.prazoTipo,
    emStandBy: job.emStandBy,
    motivoStandBy: job.motivoStandBy ?? null,
    liberadoEm: e.liberadoEm ? dataDeInstante(e.liberadoEm) : null,
    disponivelParaLiberar: jobDisponivelParaLiberar({ ...liberacao, desfeito: false }),
    liberacao,
    prazoDaEtapaAtual: prazosAtuais[0] ?? null,
    linhas,
    busca: [
      String(e.numero),
      e.clienteNome,
      ...linhas.map((l) => l.servico),
      textoDeBuscaDoTj(blocosDeTjDoJob, registrosDeTj),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
  }
}

/** Filtros do protótipo (`vJobs`): "Em andamento" inclui os a alocar e não inclui stand by. */
export function jobPassaNoFiltro(job: JobDaLista, filtro: FiltroDeJobs): boolean {
  const t = job.status.tipo
  switch (filtro) {
    case 'alocar':
      return t === 'a_alocar'
    case 'andamento':
      return t !== 'liberado' && t !== 'cancelado' && t !== 'stand_by'
    case 'stand_by':
      return t === 'stand_by'
    case 'liberados':
      return t === 'liberado'
    case 'todos':
      return true
  }
}

const texto = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

/** Filtra, busca e ordena. Em "Liberados" sem ordem escolhida, o mais recente primeiro. */
export function listarJobs(
  jobs: readonly JobDaLista[],
  filtro: FiltroDeJobs,
  busca: string,
  ordem: OrdemDeJobs | null,
): JobDaLista[] {
  const q = texto(busca.trim())
  const lista = jobs.filter((j) => jobPassaNoFiltro(j, filtro) && (q === '' || texto(j.busca).includes(q)))
  const porPrazo = (a: JobDaLista, b: JobDaLista) =>
    chavePrazo(a.prazo, a.prazoHora).localeCompare(chavePrazo(b.prazo, b.prazoHora))
  const comparar: Record<OrdemDeJobs, (a: JobDaLista, b: JobDaLista) => number> = {
    prazo: porPrazo,
    etapa: (a, b) => (a.prazoDaEtapaAtual ?? '9999').localeCompare(b.prazoDaEtapaAtual ?? '9999') || porPrazo(a, b),
    numero: (a, b) => b.numero - a.numero,
    cliente: (a, b) => a.clienteNome.localeCompare(b.clienteNome, 'pt') || porPrazo(a, b),
  }
  if (filtro === 'liberados' && ordem === null) {
    return lista.sort((a, b) => (b.liberadoEm ?? '').localeCompare(a.liberadoEm ?? '') || b.numero - a.numero)
  }
  return lista.sort(comparar[ordem ?? 'prazo'])
}
