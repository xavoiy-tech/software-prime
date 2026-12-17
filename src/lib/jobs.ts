import { useQuery } from '@tanstack/react-query'
import { deNumericBanco, moedaDoBanco, type Valor } from '@/domain/dinheiro'
import type { IdiomaRaro } from '@/domain/executores'
import type { MudancasDaAlocacao } from '@/domain/job/alocacao'
import { type AcaoDeConclusao, acoesParaOEnvio } from '@/domain/job/conclusao'
import { type ItemParaCusto, itensParaCusto } from '@/domain/job/custosDoJob'
import type { ItemParaAlocacao } from '@/domain/job/janelaDoJob'
import type {
  EntradaLeituraJob,
  ItemDoJob,
  LinhaEtapa,
  LinhaJob,
  LinhaParcial,
  LinhaParte,
  LinhaParteArquivo,
  LinhaTipoEtapa,
} from '@/domain/job/leitura'
import type { EntradaLeituraParaCustos } from '@/domain/job/leituraParaCustos'
import { comercialDoJobAusente, type PessoaParaAusencia } from '@/domain/job/liberacao'
import type { DadosParaLiberar } from '@/domain/job/lista'
import type { JobSemEtapas } from '@/domain/job/listaSimples'
import type { PlanoDeProrrogacao } from '@/domain/job/prazos'
import { type ServicoCopiavel, servicosParaRefazer as servicosParaRefazerDoDominio } from '@/domain/job/semCobranca'
import {
  type LinhaDoHistoricoDePrazo,
  type ParteParaStandBy,
  type PeriodoDeStandBy,
  type PlanoDeSaida,
  situacaoDoStandBy,
} from '@/domain/job/standby'
import type { ItemDoTj, RegistroDeTj } from '@/domain/job/tj'
import { identificacaoPedido } from '@/domain/numeracao'
import type { LinhaOrcamento, OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { deLinhas, itemDoDominio } from '@/domain/orcamento/gravacao'
import type { ItemOrcamento } from '@/domain/orcamento/item'
import { lerEquipeParaAusencia } from './equipe'
import { erroDaFuncao } from './orcamentoFuncoes'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'
import { type LinhaDoTj, registrosDeTj, SELECAO_TJS } from './tj'

// Leitura da aba Jobs (T-68, N-36) e do resumo do job (T-69, N-37). Só leitura: a permissão é a RLS (coordenação, comercial e
// financeiro leem; o executor não lê jobs). Aqui só se busca e se entrega no formato das regras: nenhum status ou cálculo é
// feito neste arquivo.
//
// Duas leituras (T-125): a RESUMIDA (o job, o orçamento aprovado, o stand by e as entregas parciais) serve a todo perfil e é a
// única que comercial e financeiro podem usar; a COMPLETA (etapas, partes e executores, `jobParaFila`) é só da coordenação e
// fica nos blocos marcados `[leitura-completa]`. A guarda do `npm run verify` (scripts/guarda-etapas.mjs) falha se as tabelas
// de etapas e partes aparecerem fora desses blocos: sem etapas, a leitura devolveria lista vazia sem erro e o status sairia
// errado em silêncio.

const TAMANHO_PAGINA = 100

/** Colunas de `standby_periodos` que as regras leem (T-73). */
export const SELECAO_STANDBY = 'standby_periodos(id, inicio, fim, motivo, dias_uteis_parados, dias_uteis_prorrogados)'

/**
 * Registro dos prazos do job (T-74): o que mudou, o pedido e a resposta, com o nome de quem pediu e de quem respondeu.
 * `pessoas` é legível pela coordenação, pelo comercial e pelo financeiro (o executor só lê a própria linha, T-152), e
 * só eles abrem o job, então a leitura não depende de política nova. Duas ligações com `pessoas`: sempre pelo nome da
 * chave.
 */
const SELECAO_HISTORICO_DE_PRAZO =
  'prazo_historico(id, campo, origem, situacao, de_data, de_hora, para_data, para_hora, motivo, solicitado_em, ' +
  'respondido_em, motivo_resposta, ' +
  'solicitante:pessoas!prazo_historico_solicitado_por_fkey(nome), ' +
  'respondente:pessoas!prazo_historico_respondido_por_fkey(nome))'

/**
 * O orçamento do job: a árvore da opção aprovada e o cliente; com `comTjs`, também os TJs (T-75), que só a janela do job,
 * o resumo e a lista da coordenação mostram.
 */
const orcamentoDoJob = (comTjs: boolean) =>
  `orcamentos!jobs_orcamento_id_fkey(${SELECAO_ARVORE}, clientes(atendente_id)${comTjs ? `, ${SELECAO_TJS}` : ''})`

/** A leitura resumida da lista: sem etapas, partes nem executores (T-125). */
const SELECAO_RESUMIDA = `*, ${orcamentoDoJob(false)}, ${SELECAO_STANDBY}, job_parciais(*)`

/** Um job só, resumido (resumo do job e janela do financeiro): a lista mais o registro dos prazos e os TJs (T-75). */
const SELECAO_RESUMIDA_UM = `*, ${orcamentoDoJob(true)}, ${SELECAO_STANDBY}, job_parciais(*), ${SELECAO_HISTORICO_DE_PRAZO}`

// [leitura-completa:inicio]
const SELECAO_JOB =
  `*, ${orcamentoDoJob(true)}, ${SELECAO_STANDBY}, ` +
  'job_etapas(*, job_etapa_partes(*, parte_arquivos(parte_id, arquivo_id))), job_parciais(*)'

/**
 * Um job só (janela do job): também as palavras por arquivo informadas ao concluir e se a parte tem evento de trabalho ou
 * prazo registrado (a janela não oferece remover parte com histórico, T-71 D4).
 */
const SELECAO_JOB_UM =
  `*, ${orcamentoDoJob(true)}, ${SELECAO_STANDBY}, ` +
  `${SELECAO_HISTORICO_DE_PRAZO}, ` +
  'job_etapas(*, job_etapa_partes(*, parte_arquivos(parte_id, arquivo_id), parte_arquivo_palavras(arquivo_id, palavras), ' +
  'trabalho_eventos(id), prazo_historico(id))), ' +
  'job_parciais(*)'
// [leitura-completa:fim]

/** O job lido sem etapas: tudo o que a lista, o resumo e o custo do fornecedor precisam (T-125). */
export interface JobResumidoDoBanco {
  /** Colunas do job lidas pelas regras, mais o que a lista mostra. */
  job: LinhaJob
  numero: number
  /** Trabalho sem cobrança (T-120): o job de onde ele parte; nulo no job comum. */
  jobOriginalId: string | null
  prazoTipo: 'ideal' | 'fatal' | 'data' | null
  /** Itens da opção aprovada, na ordem do orçamento (para serviço, idiomas e palavras). */
  itensDoOrcamento: ItemOrcamento[]
  /** Os mesmos itens com o id de cada destino, que é onde o TJ se guarda (T-75). */
  itensParaTj: ItemDoTj[]
  /** TJs ativos do orçamento; vazio quando a leitura não os pede (lista de comercial e financeiro). */
  tjs: RegistroDeTj[]
  clienteId: string | null
  /** O que a liberação precisa do orçamento (T-84). */
  paraLiberar: DadosParaLiberar
  /** Início do stand by aberto; nulo = o job não está parado. */
  standByDesde: string | null
  /** "21465_34395": o número do pedido como aparece na nota (T-89 C: contas a pagar). */
  rotulo: string
  /** Valor do job na cópia congelada na aprovação, em reais; nulo = a cópia não tem valor. */
  total: Valor | null
  /** Quando o job foi marcado como "Realizado" (instante); nulo = ainda não. */
  prontoEm: string | null
  /** Itens da opção aprovada com o que o custo do fornecedor lê (cotações e intérpretes). */
  paraCusto: ItemParaCusto[]
  /** O job só com colunas de `jobs` e o stand by: a situação simples da lista e do resumo (T-125). */
  semEtapas: JobSemEtapas
  /** O que `leituraParaCustos` precisa do job, sem as partes (que vêm de `partes_externas_dos_jobs`). */
  paraCustos: Omit<EntradaLeituraParaCustos, 'partes' | 'destinosComEtapas'>
}

/** O job com as etapas, só da coordenação (T-125). */
export interface JobDoBanco extends JobResumidoDoBanco {
  /** Entrada pronta para `jobParaFila`; `tipoDoExecutor` entra na tela (vem das pessoas). */
  leitura: Omit<EntradaLeituraJob, 'tiposEtapa' | 'tipoDoExecutor'>
}

interface LinhaResumida {
  id: string
  numero: number | null
  job_original_id: string | null
  opcao_id: string | null
  prazo: string | null
  prazo_hora: string | null
  prazo_tipo: 'ideal' | 'fatal' | 'data' | null
  pronto_em: string | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  documento_final_recebido_em: string | null
  /** Cópia congelada na aprovação (`valor` em texto e `moeda`). */
  orcamento_aprovado: { valor?: string | number | null; moeda?: string | null } | null
  orcamentos: LinhaOrcamento & { clientes: { atendente_id: string | null } | null; tjs?: LinhaDoTj[] }
  job_parciais: LinhaParcial[]
  standby_periodos: LinhaStandBy[]
}

export interface LinhaStandBy {
  id: string
  inicio: string
  fim: string | null
  motivo: string
  dias_uteis_parados: number | null
  dias_uteis_prorrogados: number
}

export function periodosDeStandBy(linhas: readonly LinhaStandBy[]): PeriodoDeStandBy[] {
  return linhas.map((s) => ({
    id: s.id,
    inicio: s.inicio,
    fim: s.fim,
    motivo: s.motivo,
    diasUteisParados: s.dias_uteis_parados,
    diasUteisProrrogados: s.dias_uteis_prorrogados,
  }))
}

/** O valor do job em reais, ou nulo quando a cópia não o tem (ou não está em reais): nada de R$ 0,00 em silêncio. */
function totalDoJob(copia: LinhaResumida['orcamento_aprovado']): Valor | null {
  if (copia?.valor === undefined || copia.valor === null || !copia.moeda) return null
  try {
    const centavos = deNumericBanco(copia.valor, 2)
    return centavos === null ? null : { centavos, moeda: moedaDoBanco(copia.moeda) }
  } catch {
    return null
  }
}

type LinhaDeItem = NonNullable<LinhaOrcamento['orcamento_opcoes']>[number]['orcamento_itens'][number]

function itemDoJob(item: ItemOrcamento, linha: LinhaDeItem): ItemDoJob {
  const arquivos = [
    ...((linha as { orcamento_item_arquivos?: ItemDoJob['arquivos'][number][] }).orcamento_item_arquivos ?? []),
  ]
  return {
    id: item.id,
    palavras: linha.palavras,
    formatacao: linha.formatacao,
    imagens: linha.imagens,
    arquivos: arquivos.map((a) => ({
      id: a.id,
      ordem: a.ordem,
      nome: a.nome,
      paginas: a.paginas,
      palavras: a.palavras,
      palavras_word: a.palavras_word,
      selecao_paginas: a.selecao_paginas,
    })),
  }
}

/** O orçamento do job só com a opção aprovada: o job não mistura as opções que o cliente não escolheu. */
function orcamentoAprovado(l: LinhaResumida): OrcamentoGravavel {
  const opcoes = (l.orcamentos.orcamento_opcoes ?? []).filter((o) => o.id === l.opcao_id)
  return deLinhas({ ...l.orcamentos, com_opcoes: false, orcamento_opcoes: opcoes })
}

/** O job sem etapas: serve a todo perfil. */
function converterResumida(
  l: LinhaResumida,
  equipe: ReadonlyMap<string, PessoaParaAusencia>,
): JobResumidoDoBanco | null {
  // Job com a aprovação desfeita não é job; sem opção ou sem número não há o que mostrar.
  if (l.aprovacao_desfeita_em || l.numero === null || l.opcao_id === null) return null
  const opcoes = (l.orcamentos.orcamento_opcoes ?? []).filter((o) => o.id === l.opcao_id)
  const orc = orcamentoAprovado(l)
  const linhasDosItens = [...(opcoes[0]?.orcamento_itens ?? [])].sort((a, b) => a.ordem - b.ordem)
  const itens = linhasDosItens.map((li) => {
    const gravavel = orc.itens.find((i) => i.id === li.id)
    const item = gravavel ? itemDoDominio(gravavel) : undefined
    return gravavel && item
      ? { item, linha: li, destinos: gravavel.destinos.map((d) => ({ id: d.id, idioma: d.idioma })) }
      : null
  })
  const validos = itens.filter(
    (x): x is { item: ItemOrcamento; linha: LinhaDeItem; destinos: ItemDoTj['destinos'][number][] } => x !== null,
  )

  const standBy = situacaoDoStandBy(periodosDeStandBy(l.standby_periodos))
  const linhaDoJob: LinhaJob = {
    id: l.id,
    prazo: l.prazo,
    prazo_hora: l.prazo_hora,
    pronto_em: l.pronto_em,
    liberado_em: l.liberado_em,
    cancelado_em: l.cancelado_em,
    aprovacao_desfeita_em: l.aprovacao_desfeita_em,
  }
  return {
    job: linhaDoJob,
    numero: l.numero,
    rotulo: identificacaoPedido(l.orcamentos.numero ?? l.orcamentos.numero_legado ?? '', l.numero),
    total: totalDoJob(l.orcamento_aprovado),
    prontoEm: l.pronto_em,
    paraCusto: itensParaCusto(orc.itens),
    jobOriginalId: l.job_original_id,
    prazoTipo: l.prazo_tipo,
    itensDoOrcamento: validos.map((v) => v.item),
    itensParaTj: validos.map((v) => ({ item: v.item, destinos: v.destinos })),
    tjs: registrosDeTj(l.orcamentos.tjs),
    clienteId: l.orcamentos.cliente_id,
    paraLiberar: {
      atendenteDoClienteId: l.orcamentos.clientes?.atendente_id ?? null,
      comercialDoJobAusente: comercialDoJobAusente({
        donos: [l.orcamentos.consultor_id, l.orcamentos.clientes?.atendente_id ?? null],
        equipe,
      }),
      previa: l.orcamentos.previa,
      documentoFinalNoJobEm: l.documento_final_recebido_em,
      documentoFinalNoOrcamentoEm: l.orcamentos.documento_final_em,
    },
    standByDesde: standBy.desde,
    semEtapas: {
      id: l.id,
      prazo: l.prazo,
      prazoHora: l.prazo_hora ? l.prazo_hora.slice(0, 5) : null,
      liberado: l.liberado_em !== null,
      cancelado: l.cancelado_em !== null,
      emStandBy: standBy.emStandBy,
      motivoStandBy: standBy.motivoStandBy,
      prontoMarcado: l.pronto_em !== null,
    },
    paraCustos: {
      job: linhaDoJob,
      itens: validos.map((v) => itemDoJob(v.item, v.linha)),
      parciais: l.job_parciais,
      emStandBy: standBy.emStandBy,
      motivoStandBy: standBy.motivoStandBy,
    },
  }
}

/** Lê os jobs com aprovação em vigor (em aberto, ou só os liberados) em páginas, na seleção pedida. */
export async function lerEmPaginas<T>(selecao: string, liberados: boolean, liberadosDesde?: string): Promise<T[]> {
  const todos: T[] = []
  for (let de = 0; ; de += TAMANHO_PAGINA) {
    // Os liberados (o histórico, que só cresce) vêm separados: só se buscam quando a tela os pede.
    // A consulta do supabase-js é mutável: cada filtro altera o próprio objeto, então só se aplica o do ramo usado (T-172).
    let consulta = supabase.from('jobs').select(selecao).is('aprovacao_desfeita_em', null)
    if (!liberados) consulta = consulta.is('liberado_em', null)
    else {
      consulta = consulta.not('liberado_em', 'is', null)
      if (liberadosDesde) consulta = consulta.gte('liberado_em', liberadosDesde)
    }
    const { data, error } = await consulta.order('id').range(de, de + TAMANHO_PAGINA - 1)
    if (error) throw error
    todos.push(...(data as unknown as T[]))
    if (data.length < TAMANHO_PAGINA) break
  }
  return todos
}

export const chaveDaLista = (tipo: string, liberados: boolean, liberadosDesde?: string) =>
  ['jobs', tipo, liberados ? 'liberados' : 'abertos', ...(liberados && liberadosDesde ? [liberadosDesde] : [])] as const

/**
 * As chaves das duas listas de jobs em aberto (completa e resumida): a releitura automática da Visão Geral invalida as
 * duas, para que a lista de comercial e financeiro também se atualize (T-125).
 */
export const CHAVES_DAS_LISTAS_ABERTAS = [chaveDaLista('lista', false), chaveDaLista('lista-resumida', false)] as const

/**
 * Jobs com aprovação em vigor, SEM etapas: o job, o orçamento aprovado, o stand by e as entregas parciais. É a leitura
 * de comercial e financeiro (T-125) e serve também à coordenação onde ela não precisa de etapas. `liberadosDesde`
 * (AAAA-MM-DD, só com `liberados`) limita aos liberados daquele dia em diante.
 */
export function useJobsResumidos(liberados: boolean, habilitado = true, liberadosDesde?: string) {
  return useQuery({
    enabled: habilitado,
    queryKey: chaveDaLista('lista-resumida', liberados, liberadosDesde),
    queryFn: async (): Promise<JobResumidoDoBanco[]> => {
      const [linhas, equipe] = await Promise.all([
        lerEmPaginas<LinhaResumida>(SELECAO_RESUMIDA, liberados, liberadosDesde),
        lerEquipeParaAusencia(),
      ])
      return linhas.map((l) => converterResumida(l, equipe)).filter((x): x is JobResumidoDoBanco => x !== null)
    },
  })
}

// [leitura-completa:inicio]
interface LinhaDoBanco extends LinhaResumida {
  job_etapas: (LinhaEtapa & {
    job_etapa_partes: (LinhaParte & { parte_arquivos: { parte_id: string; arquivo_id: string | null }[] })[]
  })[]
}

function converter(l: LinhaDoBanco, equipe: ReadonlyMap<string, PessoaParaAusencia>): JobDoBanco | null {
  const base = converterResumida(l, equipe)
  if (!base) return null
  const etapas = l.job_etapas
  const partes = etapas.flatMap((e) => e.job_etapa_partes)
  const parteArquivos: LinhaParteArquivo[] = partes.flatMap((p) => p.parte_arquivos ?? [])
  return {
    ...base,
    leitura: {
      emStandBy: base.paraCustos.emStandBy,
      motivoStandBy: base.paraCustos.motivoStandBy,
      job: base.job,
      etapas,
      partes,
      parteArquivos,
      parciais: l.job_parciais,
      itens: base.paraCustos.itens,
    },
  }
}

/**
 * Jobs com aprovação em vigor (em aberto, ou só os liberados), COM etapas, partes, parciais e o orçamento aprovado. Só da
 * coordenação (T-125): comercial e financeiro usam `useJobsResumidos`. `liberadosDesde` (AAAA-MM-DD, só com `liberados`)
 * limita aos liberados daquele dia em diante.
 */
export function useJobsDaLista(liberados: boolean, habilitado = true, liberadosDesde?: string) {
  return useQuery({
    enabled: habilitado,
    queryKey: chaveDaLista('lista', liberados, liberadosDesde),
    queryFn: async (): Promise<JobDoBanco[]> => {
      const [linhas, equipe] = await Promise.all([
        lerEmPaginas<LinhaDoBanco>(SELECAO_JOB, liberados, liberadosDesde),
        lerEquipeParaAusencia(),
      ])
      return linhas.map((l) => converter(l, equipe)).filter((x): x is JobDoBanco => x !== null)
    },
  })
}
// [leitura-completa:fim]

/** O que o resumo do job mostra além da lista, sem etapas (T-125): serve a todo perfil. */
export interface JobDoResumoSimples extends JobResumidoDoBanco {
  aprovadoEm: string
  /** `jobs.atualizado_em`: a versão que a tela manda ao cancelar o job (T-77 C1). */
  atualizadoEm: string
  prazoCliente: string | null
  pedidoCompra: string | null
  documentoFinalRecebidoEm: string | null
  arquivosRenomeados: boolean
  pastaTransferida: boolean
  /** Só a opção aprovada. */
  orcamento: OrcamentoGravavel
  /** Serviços aprovados que se podem refazer num trabalho sem cobrança (T-120), na ordem do job. */
  servicosParaRefazer: ServicoCopiavel[]
  /** Períodos de stand by, abertos e encerrados (T-73). */
  periodosDeStandBy: PeriodoDeStandBy[]
  /** Registro das mudanças de prazo, da mais antiga para a mais nova. */
  historicoDePrazo: (LinhaDoHistoricoDePrazo & { id: string })[]
}

/** O job da janela do job, só da coordenação: o resumo mais as etapas e o que a alocação usa. */
export interface JobDoResumo extends JobDoBanco, JobDoResumoSimples {
  /** `atualizado_em` de cada etapa e parte: a versão que a janela do job manda ao salvar (T-70). */
  versoes: Map<string, string>
  /** Arquivos com palavras informadas ao concluir (`parte_arquivo_palavras`), por parte. */
  arquivosContados: Map<string, number>
  /** Essas palavras, por arquivo, por parte (T-72). */
  palavrasPorParte: Map<string, Map<string, number>>
  /** Partes com evento de trabalho ou prazo registrado (T-71 C): o banco não as apaga. */
  partesComHistorico: Set<string>
  /** `concluida_em` e `concluida_por` das partes concluídas, por id da parte (T-72). */
  concluidasEm: Map<string, string>
  concluidasPor: Map<string, string>
  /** Itens da opção aprovada com os destinos (id, idioma, fornecedor cotado), para a lista de executores. */
  itensDaAlocacao: ItemParaAlocacao[]
  /** Todas as partes, no formato de `planoDeSaida`. */
  partesParaStandBy: ParteParaStandBy[]
}

type LinhaDoResumoSimples = LinhaResumida & {
  aprovado_em: string
  atualizado_em: string
  /** Cópia congelada na aprovação; nula no job importado. */
  orcamento_aprovado: unknown
  prazo_cliente: string | null
  pedido_compra: string | null
  documento_final_recebido_em: string | null
  arquivos_renomeados: boolean
  pasta_transferida: boolean
  prazo_historico: {
    id: string
    campo: 'entrega' | 'cliente'
    origem: 'manual' | 'standby' | 'pedido'
    situacao: LinhaDoHistoricoDePrazo['situacao']
    de_data: string | null
    de_hora: string | null
    para_data: string
    para_hora: string | null
    motivo: string
    solicitado_em: string
    respondido_em: string | null
    motivo_resposta: string | null
    solicitante: { nome: string } | null
    respondente: { nome: string } | null
  }[]
}

/** O que o resumo usa além da lista, sem etapas. */
function doResumo(l: LinhaDoResumoSimples): Omit<JobDoResumoSimples, keyof JobResumidoDoBanco> {
  return {
    aprovadoEm: l.aprovado_em,
    atualizadoEm: l.atualizado_em,
    prazoCliente: l.prazo_cliente,
    pedidoCompra: l.pedido_compra,
    documentoFinalRecebidoEm: l.documento_final_recebido_em,
    arquivosRenomeados: l.arquivos_renomeados,
    pastaTransferida: l.pasta_transferida,
    orcamento: orcamentoAprovado(l),
    servicosParaRefazer: servicosParaRefazer(l),
    periodosDeStandBy: periodosDeStandBy(l.standby_periodos),
    historicoDePrazo: [...l.prazo_historico]
      .sort((a, b) => a.solicitado_em.localeCompare(b.solicitado_em))
      .map((h) => ({
        id: h.id,
        deData: h.de_data,
        deHora: h.de_hora,
        paraData: h.para_data,
        paraHora: h.para_hora,
        motivo: h.motivo,
        situacao: h.situacao,
        solicitadoEm: h.solicitado_em,
        campo: h.campo,
        origem: h.origem,
        solicitadoPorNome: h.solicitante?.nome ?? null,
        respondidoPorNome: h.respondente?.nome ?? null,
        respondidoEm: h.respondido_em,
        motivoResposta: h.motivo_resposta,
      })),
  }
}

/** Chave da leitura resumida de um job (resumo do job e janela do financeiro). */
export const chaveDoJobResumido = (jobId: string) => ['jobs', 'resumo-resumido', jobId] as const

/**
 * Um job para o resumo, SEM etapas (T-125): serve a todo perfil. `null` quando não existe, a aprovação foi desfeita ou a
 * pessoa não pode ler. `lerAoAbrir`: lê do banco toda vez que a tela abre, mesmo com cópia guardada.
 */
export function useJobResumido(jobId: string, lerAoAbrir = false) {
  return useQuery({
    queryKey: chaveDoJobResumido(jobId),
    ...(lerAoAbrir ? { refetchOnMount: 'always' as const } : {}),
    queryFn: () => lerJobResumido(jobId),
  })
}

async function lerJobResumido(jobId: string): Promise<JobDoResumoSimples | null> {
  const { data, error } = await supabase
    .from('jobs')
    .select(SELECAO_RESUMIDA_UM)
    .eq('id', jobId)
    .is('aprovacao_desfeita_em', null)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const linha = data as unknown as LinhaDoResumoSimples
  const base = converterResumida(linha, await lerEquipeParaAusencia())
  if (!base) return null
  return { ...base, ...doResumo(linha) }
}

// [leitura-completa:inicio]
type LinhaDoResumo = Omit<LinhaDoBanco, 'job_etapas'> &
  LinhaDoResumoSimples & {
    job_etapas: (LinhaDoBanco['job_etapas'][number] & {
      atualizado_em: string
      job_etapa_partes: (LinhaDoBanco['job_etapas'][number]['job_etapa_partes'][number] & {
        atualizado_em: string
        concluida_por: string | null
        parte_arquivo_palavras: { arquivo_id: string | null; palavras: number }[]
        trabalho_eventos: { id: string }[]
        prazo_historico: { id: string }[]
      })[]
    })[]
  }

/** Todas as partes, no formato de `planoDeSaida`. */
function partesParaStandBy(l: LinhaDoResumo): ParteParaStandBy[] {
  return l.job_etapas.flatMap((e) =>
    e.job_etapa_partes.map((p) => ({
      id: p.id,
      prazo: p.prazo,
      concluida: p.concluida_em !== null,
      etapaRemovida: e.removida_em !== null || e.desfeita_em !== null,
    })),
  )
}

/**
 * Um job para a janela do job (coordenação), COM etapas; `null` quando não existe, a aprovação foi desfeita ou a pessoa
 * não pode ler. `lerAoAbrir`: lê do banco toda vez que a tela abre, mesmo com cópia guardada (janela do job, T-70).
 */
export function useJob(jobId: string, lerAoAbrir = false) {
  return useQuery({
    queryKey: chaveDoJob(jobId),
    ...(lerAoAbrir ? { refetchOnMount: 'always' as const } : {}),
    queryFn: () => lerJob(jobId),
  })
}

/** Chave da leitura completa de um job (janela do job). */
export const chaveDoJob = (jobId: string) => ['jobs', 'resumo', jobId] as const

/** Lê um job do banco agora. A janela usa para reler depois de gravar, sem passar pela cópia guardada. */
export async function lerJob(jobId: string): Promise<JobDoResumo | null> {
  const { data, error } = await supabase
    .from('jobs')
    .select(SELECAO_JOB_UM)
    .eq('id', jobId)
    .is('aprovacao_desfeita_em', null)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const linha = data as unknown as LinhaDoResumo
  const base = converter(linha, await lerEquipeParaAusencia())
  if (!base) return null
  return {
    ...base,
    ...doResumo(linha),
    ...paraAlocacao(linha),
    partesParaStandBy: partesParaStandBy(linha),
  }
}
// [leitura-completa:fim]

/**
 * Os serviços que a coordenação pode marcar para refazer (T-120, R7): os aprovados da cópia congelada; o job importado,
 * sem cópia, usa os itens da opção aprovada. Quem decide o que se copia é o banco; aqui só se lê.
 */
function servicosParaRefazer(l: LinhaDoResumoSimples): ServicoCopiavel[] {
  return servicosParaRefazerDoDominio(
    l.orcamento_aprovado,
    orcamentoAprovado(l).itens.map((i) => ({
      id: i.id,
      servico: i.servico,
      origemExtraDe: i.origemExtraDe ?? null,
      duplaGrupo: i.dupla?.grupo ?? null,
    })),
  )
}

// [leitura-completa:inicio]
type DaAlocacao = Pick<
  JobDoResumo,
  | 'versoes'
  | 'arquivosContados'
  | 'palavrasPorParte'
  | 'partesComHistorico'
  | 'concluidasEm'
  | 'concluidasPor'
  | 'itensDaAlocacao'
>

/** O que só a janela do job usa: versões, contagem por arquivo, conclusões e os destinos dos itens aprovados. */
function paraAlocacao(l: LinhaDoResumo): DaAlocacao {
  const versoes = new Map<string, string>()
  const arquivosContados = new Map<string, number>()
  const palavrasPorParte = new Map<string, Map<string, number>>()
  const concluidasEm = new Map<string, string>()
  const concluidasPor = new Map<string, string>()
  const partesComHistorico = new Set<string>()
  for (const e of l.job_etapas) {
    versoes.set(e.id, e.atualizado_em)
    for (const p of e.job_etapa_partes) {
      versoes.set(p.id, p.atualizado_em)
      const contagens = p.parte_arquivo_palavras ?? []
      arquivosContados.set(p.id, contagens.length)
      const porArquivo = new Map(contagens.flatMap((w) => (w.arquivo_id ? [[w.arquivo_id, w.palavras] as const] : [])))
      if (porArquivo.size > 0) palavrasPorParte.set(p.id, porArquivo)
      if (p.concluida_em) concluidasEm.set(p.id, p.concluida_em)
      if (p.concluida_por) concluidasPor.set(p.id, p.concluida_por)
      if ((p.trabalho_eventos?.length ?? 0) > 0 || (p.prazo_historico?.length ?? 0) > 0) partesComHistorico.add(p.id)
    }
  }
  const opcao = (l.orcamentos.orcamento_opcoes ?? []).find((o) => o.id === l.opcao_id)
  const itensDaAlocacao = [...(opcao?.orcamento_itens ?? [])]
    .sort((a, b) => a.ordem - b.ordem)
    .map(
      (it): ItemParaAlocacao => ({
        id: it.id,
        servico: it.servico,
        idiomaOrigem: it.idioma_origem,
        destinos: (it.orcamento_item_destinos ?? []).map((d) => ({
          id: d.id,
          ordem: d.ordem,
          idioma: d.idioma_destino,
          fornecedorId: d.fornecedor_id,
        })),
      }),
    )
  return {
    versoes,
    arquivosContados,
    palavrasPorParte,
    partesComHistorico,
    concluidasEm,
    concluidasPor,
    itensDaAlocacao,
  }
}
// [leitura-completa:fim]

/** Códigos dos tipos de etapa que exigem palavras ao concluir (etapas de preparação). */
export function useEtapasQueExigemPalavras() {
  return useQuery({
    queryKey: ['tipos_etapa', 'exige_palavras'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await supabase.from('tipos_etapa').select('codigo').eq('exige_palavras', true)
      if (error) throw error
      return new Set(data.map((t) => t.codigo))
    },
  })
}

/** Idiomas com as marcas de raro (lista de executores, T-47). */
export function useIdiomasRaros() {
  return useQuery({
    queryKey: ['idiomas', 'raros'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<IdiomaRaro[]> => {
      const { data, error } = await supabase.from('idiomas').select('codigo, nome, raro_juramentada, raro_simples')
      if (error) throw error
      return data.map((i) => ({
        codigo: i.codigo,
        nome: i.nome,
        raroJuramentada: i.raro_juramentada,
        raroSimples: i.raro_simples,
      }))
    },
  })
}

/**
 * "Salvar" da janela do job (T-70): manda só as linhas que mudaram, com a versão lida, e as etapas com a divisão
 * mudada, inteiras (T-71 C, `p_divisoes`). O banco (`salvar_alocacao`) confere permissão, versão de cada linha,
 * executor e andamento das partes, tudo numa transação; as recusas já vêm em português.
 */
export async function salvarAlocacao(jobId: string, mudancas: MudancasDaAlocacao): Promise<void> {
  const { error } = await supabase.rpc('salvar_alocacao', {
    p_job_id: jobId,
    p_etapas: mudancas.etapas as unknown as never,
    p_partes: mudancas.partes as unknown as never,
    p_divisoes: mudancas.divisoes as unknown as never,
  })
  recusar(error)
}

/** As recusas das funções do banco já vêm em português. */
function recusar(error: { code?: string; message?: string } | null): void {
  if (error) throw erroDaFuncao(error)
}

/**
 * O que a coordenação marcou, desmarcou e corrigiu na janela (T-72): `salvar_conclusoes` grava tudo ou nada e devolve
 * quantas concluiu (uma parte que outra pessoa acabou de concluir é ignorada e não entra na conta).
 */
export async function salvarConclusoes(
  jobId: string,
  acoes: readonly AcaoDeConclusao[],
): Promise<{ concluidas: number }> {
  const { data, error } = await supabase.rpc('salvar_conclusoes', {
    p_job_id: jobId,
    p_acoes: acoesParaOEnvio(acoes) as unknown as never,
  })
  recusar(error)
  return data as unknown as { concluidas: number }
}

// Correções (T-76): gravam na hora, fora do "Salvar". O banco confere perfil, versão, situação do job e a regra; as
// recusas já vêm em português. Pedido repetido devolve a mesma rodada sem gravar (`nova = false`).

/**
 * Pede a correção ao tradutor na revisão `parteId` (a primeira parte da revisão), com a versão lida da parte. Com a
 * revisão dividida por documento (T-176) o pedido vale para o serviço inteiro e vão junto `partesLidas`: todas as
 * partes da revisão, com a versão lida de cada uma (o banco recusa se alguém mexeu).
 */
export async function pedirCorrecaoAoTradutor(
  parteId: string,
  atualizadoEm: string,
  partesLidas?: readonly { id: string; atualizadoEm: string }[],
): Promise<{ nova: boolean }> {
  const { data, error } = await supabase.rpc('pedir_correcao_ao_tradutor', {
    p_parte_id: parteId,
    p_atualizado_em: atualizadoEm,
    ...(partesLidas
      ? { p_partes_lidas: partesLidas.map((p) => ({ id: p.id, atualizado_em: p.atualizadoEm })) as unknown as never }
      : {}),
  })
  recusar(error)
  return { nova: (data as { criada?: boolean } | null)?.criada !== false }
}

/** Desfaz a rodada da etapa de correção `etapaId`, com a versão lida da etapa. */
export async function desfazerCorrecao(etapaId: string, atualizadoEm: string): Promise<{ desfeita: boolean }> {
  const { data, error } = await supabase.rpc('desfazer_correcao', {
    p_etapa_id: etapaId,
    p_atualizado_em: atualizadoEm,
  })
  recusar(error)
  return { desfeita: (data as { desfeita?: boolean } | null)?.desfeita !== false }
}

// Stand by (T-73): o banco confere quem, quando e os valores "de"; as datas novas vêm de src/domain/job/standby.ts.

/** Sem `periodoId`, deixa o job em stand by; com ele, corrige o motivo do período aberto. */
export async function entrarStandBy(jobId: string, motivo: string, periodoId: string | null): Promise<void> {
  const { error } = await supabase.rpc('entrar_standby', {
    p_job_id: jobId,
    p_motivo: motivo,
    ...(periodoId ? { p_periodo_id: periodoId } : {}),
  })
  recusar(error)
}

/**
 * Tira o job do stand by e devolve os dias úteis que o BANCO gravou: se outra pessoa já tinha encerrado, nada é
 * gravado e valem os dias dela, não os calculados nesta tela.
 */
export async function sairStandBy(periodoId: string, hoje: string, plano: PlanoDeSaida): Promise<number> {
  const { data, error } = await supabase.rpc('sair_standby', {
    p_periodo_id: periodoId,
    p_hoje: hoje,
    p_dias_uteis: plano.diasUteis,
    p_job: {
      prazo_de: plano.prazo.de,
      prazo_para: plano.prazo.para,
      prazo_cliente_de: plano.prazoCliente.de,
      prazo_cliente_para: plano.prazoCliente.para,
    },
    p_partes: plano.partes,
  })
  recusar(error)
  return data?.dias_uteis_parados ?? plano.diasUteis
}

// Prazos do job (T-74): o banco confere perfil, situação do job, o "de" e a regra do prazo ao cliente; as datas novas da
// prorrogação vêm de src/domain/job/prazos.ts. Prazo vazio vai como nulo (os tipos gerados não marcam o nulo).
const nulo = null as unknown as string

/** Coordenação: pede ao comercial a mudança do prazo ao cliente (fica pendente; um por job). */
export async function solicitarPrazoCliente(
  jobId: string,
  de: string | null,
  para: string,
  motivo: string,
): Promise<void> {
  const { error } = await supabase.rpc('solicitar_prazo_cliente', {
    p_job_id: jobId,
    p_de: de ?? nulo,
    p_para: para,
    p_motivo: motivo,
  })
  recusar(error)
}

/** Coordenação: pede ao comercial a mudança do prazo de entrega (fica pendente; um pedido por job, de qualquer prazo). */
export async function solicitarPrazoEntrega(jobId: string, de: string, para: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('solicitar_prazo_entrega', {
    p_job_id: jobId,
    p_de: de,
    p_para: para,
    p_motivo: motivo,
  })
  recusar(error)
}

/** Comercial: muda o prazo ao cliente na hora, com motivo. */
export async function alterarPrazoCliente(
  jobId: string,
  de: string | null,
  para: string,
  motivo: string,
): Promise<void> {
  const { error } = await supabase.rpc('alterar_prazo_cliente', {
    p_job_id: jobId,
    p_de: de ?? nulo,
    p_para: para,
    p_motivo: motivo,
  })
  recusar(error)
}

/** Comercial: muda o prazo de entrega na hora, com motivo (a coordenação pede; o comercial altera). A hora não muda. */
export async function alterarPrazoEntrega(jobId: string, de: string, para: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('alterar_prazo_entrega', {
    p_job_id: jobId,
    p_de: de,
    p_para: para,
    p_motivo: motivo,
  })
  recusar(error)
}

/** Comercial: autoriza (aplica o prazo) ou recusa o pedido pendente; o motivo da recusa é opcional. */
export async function responderPedidoDePrazo(
  pedidoId: string,
  autorizar: boolean,
  motivoDaResposta?: string,
): Promise<void> {
  const { error } = await supabase.rpc('responder_prazo_cliente', {
    p_pedido_id: pedidoId,
    p_autorizar: autorizar,
    ...(motivoDaResposta?.trim() ? { p_motivo_resposta: motivoDaResposta } : {}),
  })
  recusar(error)
}

/** Coordenação: cancela o pedido pendente. */
export async function cancelarPedidoDePrazo(pedidoId: string): Promise<void> {
  const { error } = await supabase.rpc('cancelar_pedido_prazo', { p_pedido_id: pedidoId })
  recusar(error)
}

/** Coordenação e comercial: "Prorrogar N dias úteis", exatamente o que a prévia mostrou. */
export async function prorrogarPrazos(jobId: string, plano: PlanoDeProrrogacao): Promise<void> {
  const { error } = await supabase.rpc('prorrogar_prazos', {
    p_job_id: jobId,
    p_dias: plano.dias,
    p_entrega_de: plano.entrega.de,
    p_entrega_para: plano.entrega.para,
    p_cliente_de: plano.cliente.de ?? nulo,
    p_cliente_para: plano.cliente.para ?? nulo,
  })
  recusar(error)
}

/** Marcas de cada tipo de etapa (conta como tarefa, mostra imagens, replica parcial). */
export function useTiposDeEtapa() {
  return useQuery({
    queryKey: ['tipos_etapa', 'marcas'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<LinhaTipoEtapa[]> => {
      const { data, error } = await supabase
        .from('tipos_etapa')
        .select('codigo, conta_como_tarefa, mostra_imagens, replica_parcial')
      if (error) throw error
      return data
    },
  })
}
