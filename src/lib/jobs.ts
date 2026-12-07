import { useQuery } from '@tanstack/react-query'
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
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Leitura da aba Jobs (T-68, N-36) e do resumo do job (T-69, N-37). Só leitura: a permissão é a RLS (coordenação, comercial e financeiro leem; o
// executor não lê jobs). Aqui só se busca e se entrega no formato das regras (`jobParaFila`, em src/domain/job):
// nenhum status ou cálculo é feito neste arquivo.

const TAMANHO_PAGINA = 100

const SELECAO_JOB =
  `*, orcamentos(${SELECAO_ARVORE}), ` +
  'job_etapas(*, job_etapa_partes(*, parte_arquivos(parte_id, arquivo_id))), job_parciais(*)'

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
}

type LinhaDoResumo = LinhaDoBanco & {
  aprovado_em: string
  prazo_cliente: string | null
  pedido_compra: string | null
  documento_final_recebido_em: string | null
  arquivos_renomeados: boolean
  pasta_transferida: boolean
}

/** Um job para o resumo; `null` quando não existe, a aprovação foi desfeita ou a pessoa não pode ler. */
export function useJob(jobId: string) {
  return useQuery({
    queryKey: ['jobs', 'resumo', jobId],
    queryFn: async (): Promise<JobDoResumo | null> => {
      const { data, error } = await supabase
        .from('jobs')
        .select(SELECAO_JOB)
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
      }
    },
  })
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
