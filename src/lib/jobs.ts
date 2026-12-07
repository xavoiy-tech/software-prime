import { useQuery } from '@tanstack/react-query'
import type { IdiomaRaro } from '@/domain/executores'
import type { MudancasDaAlocacao } from '@/domain/job/alocacao'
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
import type { LinhaOrcamento, OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { deLinhas, itemDoDominio } from '@/domain/orcamento/gravacao'
import type { ItemOrcamento } from '@/domain/orcamento/item'
import { mensagemDeErroFuncaoOrcamento } from '@/domain/orcamento/transicoes'
import { ErroDoOrcamento } from './orcamentoFuncoes'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Leitura da aba Jobs (T-68, N-36) e do resumo do job (T-69, N-37). Só leitura: a permissão é a RLS (coordenação, comercial e financeiro leem; o
// executor não lê jobs). Aqui só se busca e se entrega no formato das regras (`jobParaFila`, em src/domain/job):
// nenhum status ou cálculo é feito neste arquivo.

const TAMANHO_PAGINA = 100

const SELECAO_JOB =
  `*, orcamentos(${SELECAO_ARVORE}), ` +
  'job_etapas(*, job_etapa_partes(*, parte_arquivos(parte_id, arquivo_id))), job_parciais(*)'

/** Um job só (resumo e janela do job): também as palavras por arquivo informadas ao concluir. */
const SELECAO_JOB_UM =
  `*, orcamentos(${SELECAO_ARVORE}), ` +
  'job_etapas(*, job_etapa_partes(*, parte_arquivos(parte_id, arquivo_id), parte_arquivo_palavras(arquivo_id))), ' +
  'job_parciais(*)'

export interface JobDoBanco {
  /** Colunas do job lidas pelas regras, mais o que a lista mostra. */
  job: LinhaJob
  numero: number
  prazoTipo: 'ideal' | 'fatal' | 'data' | null
  /** Itens da opção aprovada, na ordem do orçamento (para serviço, idiomas e palavras). */
  itensDoOrcamento: ItemOrcamento[]
  clienteId: string | null
  /** Entrada pronta para `jobParaFila`; `tipoDoExecutor` entra na tela (vem das pessoas). */
  leitura: Omit<EntradaLeituraJob, 'tiposEtapa' | 'tipoDoExecutor'>
}

interface LinhaDoBanco {
  id: string
  numero: number | null
  opcao_id: string | null
  prazo: string | null
  prazo_hora: string | null
  prazo_tipo: 'ideal' | 'fatal' | 'data' | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  orcamentos: LinhaOrcamento
  job_etapas: (LinhaEtapa & {
    job_etapa_partes: (LinhaParte & { parte_arquivos: { parte_id: string; arquivo_id: string | null }[] })[]
  })[]
  job_parciais: LinhaParcial[]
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
function orcamentoAprovado(l: LinhaDoBanco): OrcamentoGravavel {
  const opcoes = (l.orcamentos.orcamento_opcoes ?? []).filter((o) => o.id === l.opcao_id)
  return deLinhas({ ...l.orcamentos, com_opcoes: false, orcamento_opcoes: opcoes })
}

function converter(l: LinhaDoBanco): JobDoBanco | null {
  // Job com a aprovação desfeita não é job; sem opção ou sem número não há o que mostrar.
  if (l.aprovacao_desfeita_em || l.numero === null || l.opcao_id === null) return null
  const opcoes = (l.orcamentos.orcamento_opcoes ?? []).filter((o) => o.id === l.opcao_id)
  const orc = orcamentoAprovado(l)
  const linhasDosItens = [...(opcoes[0]?.orcamento_itens ?? [])].sort((a, b) => a.ordem - b.ordem)
  const itens = linhasDosItens.map((li) => {
    const gravavel = orc.itens.find((i) => i.id === li.id)
    const item = gravavel ? itemDoDominio(gravavel) : undefined
    return item ? { item, linha: li } : null
  })
  const validos = itens.filter((x): x is { item: ItemOrcamento; linha: LinhaDeItem } => x !== null)

  const etapas = l.job_etapas
  const partes = etapas.flatMap((e) => e.job_etapa_partes)
  const parteArquivos: LinhaParteArquivo[] = partes.flatMap((p) => p.parte_arquivos ?? [])
  return {
    job: {
      id: l.id,
      prazo: l.prazo,
      prazo_hora: l.prazo_hora,
      liberado_em: l.liberado_em,
      cancelado_em: l.cancelado_em,
      aprovacao_desfeita_em: l.aprovacao_desfeita_em,
    },
    numero: l.numero,
    prazoTipo: l.prazo_tipo,
    itensDoOrcamento: validos.map((v) => v.item),
    clienteId: l.orcamentos.cliente_id,
    leitura: {
      job: {
        id: l.id,
        prazo: l.prazo,
        prazo_hora: l.prazo_hora,
        liberado_em: l.liberado_em,
        cancelado_em: l.cancelado_em,
        aprovacao_desfeita_em: l.aprovacao_desfeita_em,
      },
      etapas,
      partes,
      parteArquivos,
      parciais: l.job_parciais,
      itens: validos.map((v) => itemDoJob(v.item, v.linha)),
    },
  }
}

/** Jobs com aprovação em vigor (em aberto, ou só os liberados), com etapas, partes, parciais e o orçamento aprovado. Lê em páginas. */
export function useJobsDaLista(liberados: boolean, habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: ['jobs', 'lista', liberados ? 'liberados' : 'abertos'],
    queryFn: async (): Promise<JobDoBanco[]> => {
      const todos: LinhaDoBanco[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        // Os liberados (o histórico, que só cresce) vêm separados: só se buscam quando a tela os pede.
        const base = supabase.from('jobs').select(SELECAO_JOB).is('aprovacao_desfeita_em', null)
        const { data, error } = await (liberados ? base.not('liberado_em', 'is', null) : base.is('liberado_em', null))
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        todos.push(...(data as unknown as LinhaDoBanco[]))
        if (data.length < TAMANHO_PAGINA) break
      }
      return todos.map(converter).filter((x): x is JobDoBanco => x !== null)
    },
  })
}

export interface JobDoResumo extends JobDoBanco {
  aprovadoEm: string
  prazoCliente: string | null
  pedidoCompra: string | null
  documentoFinalRecebidoEm: string | null
  arquivosRenomeados: boolean
  pastaTransferida: boolean
  /** Só a opção aprovada. */
  orcamento: OrcamentoGravavel
  /** `atualizado_em` de cada etapa e parte: a versão que a janela do job manda ao salvar (T-70). */
  versoes: Map<string, string>
  /** Arquivos com palavras informadas ao concluir (`parte_arquivo_palavras`), por parte. */
  arquivosContados: Map<string, number>
  /** Itens da opção aprovada com os destinos (id, idioma, fornecedor cotado), para a lista de executores. */
  itensDaAlocacao: ItemParaAlocacao[]
}

type LinhaDoResumo = Omit<LinhaDoBanco, 'job_etapas'> & {
  job_etapas: (LinhaDoBanco['job_etapas'][number] & {
    atualizado_em: string
    job_etapa_partes: (LinhaDoBanco['job_etapas'][number]['job_etapa_partes'][number] & {
      atualizado_em: string
      parte_arquivo_palavras: { arquivo_id: string | null }[]
    })[]
  })[]
  aprovado_em: string
  prazo_cliente: string | null
  pedido_compra: string | null
  documento_final_recebido_em: string | null
  arquivos_renomeados: boolean
  pasta_transferida: boolean
}

/**
 * Um job para o resumo; `null` quando não existe, a aprovação foi desfeita ou a pessoa não pode ler.
 * `lerAoAbrir`: lê do banco toda vez que a tela abre, mesmo com cópia guardada (janela do job, T-70).
 */
export function useJob(jobId: string, lerAoAbrir = false) {
  return useQuery({
    queryKey: ['jobs', 'resumo', jobId],
    ...(lerAoAbrir ? { refetchOnMount: 'always' as const } : {}),
    queryFn: async (): Promise<JobDoResumo | null> => {
      const { data, error } = await supabase
        .from('jobs')
        .select(SELECAO_JOB_UM)
        .eq('id', jobId)
        .is('aprovacao_desfeita_em', null)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      const linha = data as unknown as LinhaDoResumo
      const base = converter(linha)
      if (!base) return null
      return {
        ...base,
        aprovadoEm: linha.aprovado_em,
        prazoCliente: linha.prazo_cliente,
        pedidoCompra: linha.pedido_compra,
        documentoFinalRecebidoEm: linha.documento_final_recebido_em,
        arquivosRenomeados: linha.arquivos_renomeados,
        pastaTransferida: linha.pasta_transferida,
        orcamento: orcamentoAprovado(linha),
        ...paraAlocacao(linha),
      }
    },
  })
}

/** O que só a janela do job usa: versões, contagem por arquivo e os destinos dos itens aprovados. */
function paraAlocacao(l: LinhaDoResumo): Pick<JobDoResumo, 'versoes' | 'arquivosContados' | 'itensDaAlocacao'> {
  const versoes = new Map<string, string>()
  const arquivosContados = new Map<string, number>()
  for (const e of l.job_etapas) {
    versoes.set(e.id, e.atualizado_em)
    for (const p of e.job_etapa_partes) {
      versoes.set(p.id, p.atualizado_em)
      arquivosContados.set(p.id, (p.parte_arquivo_palavras ?? []).length)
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
  return { versoes, arquivosContados, itensDaAlocacao }
}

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
 * "Salvar" da janela do job (T-70): manda só as linhas que mudaram, com a versão lida. O banco (`salvar_alocacao`)
 * confere permissão, versão de cada linha e executor; as recusas já vêm em português.
 */
export async function salvarAlocacao(jobId: string, mudancas: MudancasDaAlocacao): Promise<void> {
  const { error } = await supabase.rpc('salvar_alocacao', {
    p_job_id: jobId,
    p_etapas: mudancas.etapas as unknown as never,
    p_partes: mudancas.partes as unknown as never,
  })
  if (error) throw new ErroDoOrcamento(mensagemDeErroFuncaoOrcamento(error), error.code ?? null)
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
