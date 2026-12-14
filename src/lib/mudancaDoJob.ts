import { useQuery } from '@tanstack/react-query'
import { type Centavos, deNumericBanco, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import {
  type AlvoRetirada,
  type EstruturaDoJob,
  type EtapaDaMudanca,
  estruturaDoBanco,
  type SituacaoDaMudancaNoBanco,
} from '@/domain/job/mudanca'
import type { DadosSalvarOrcamento } from '@/domain/orcamento/gravacao'
import type { Json } from './database.types'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// A "porta" da mudança no pedido depois de aprovado (T-162, parte C1): lê o job do orçamento e a mudança aguardando o
// cliente, e chama `estrutura_do_job_para_mudanca`, `guardar_mudanca_do_job`, `descartar_mudanca_do_job` e
// `aprovar_mudanca_do_job` (partes B3 e B5). Nenhuma regra aqui (ficam em src/domain/job/mudanca*.ts); o banco
// confere perfil, estado do job, versões e valores.

export const CHAVE_MUDANCA_DO_PEDIDO = ['mudanca-do-pedido'] as const

export interface JobDoPedido {
  id: string
  numero: number | null
  /** Valor em vigor do job (a cópia congelada), em centavos. */
  valor: Centavos
  /** `itens_aprovados` da cópia. */
  itensDoJob: string[]
  cancelado: boolean
  liberado: boolean
}

export interface MudancaAguardando {
  id: string
  situacao: SituacaoDaMudancaNoBanco
  valorDe: Centavos
  valorPara: Centavos
  /** O envio do formulário guardado; nulo quando a mudança é só de retirada. */
  proposta: unknown
  /** A versão da mudança (vai como `p_mudanca_versao`). */
  atualizadoEm: string
  retiradas: { alvo: AlvoRetirada }[]
}

export interface MudancaDoPedido {
  /** Nulo: o orçamento não tem job em vigor (aprovação desfeita). */
  job: JobDoPedido | null
  mudanca: MudancaAguardando | null
}

const centavos = (v: string | number | null | undefined): Centavos => {
  const c = deNumericBanco(v ?? null, 2)
  if (c === null) throw new Error('Dados inválidos (valor do job).')
  return c
}

/** O job em vigor do orçamento e a mudança que aguarda o cliente (coordenação, comercial e financeiro leem). */
export function useMudancaDoPedido(orcamentoId: string | null, ligado: boolean) {
  return useQuery({
    queryKey: [...CHAVE_MUDANCA_DO_PEDIDO, orcamentoId],
    enabled: ligado && orcamentoId !== null,
    refetchOnMount: 'always',
    queryFn: async (): Promise<MudancaDoPedido> => {
      const { data: job, error } = await supabase
        .from('jobs')
        .select(
          'id, numero, cancelado_em, liberado_em, valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, itens:orcamento_aprovado->itens_aprovados',
        )
        .eq('orcamento_id', orcamentoId ?? '')
        .is('aprovacao_desfeita_em', null)
        .maybeSingle()
      if (error) throw error
      if (!job) return { job: null, mudanca: null }
      moedaDoBanco(job.moeda)
      const itens = Array.isArray(job.itens) ? job.itens.filter((x): x is string => typeof x === 'string') : []
      const jobDoPedido: JobDoPedido = {
        id: job.id,
        numero: job.numero,
        valor: centavos(job.valor),
        itensDoJob: itens,
        cancelado: job.cancelado_em !== null,
        liberado: job.liberado_em !== null,
      }
      const { data: m, error: e2 } = await supabase
        .from('job_mudancas')
        .select('id, situacao, valor_de, valor_para, proposta, atualizado_em, job_retiradas(alvo)')
        .eq('job_id', job.id)
        .eq('situacao', 'aguardando')
        .maybeSingle()
      if (e2) throw e2
      return {
        job: jobDoPedido,
        mudanca: m
          ? {
              id: m.id,
              situacao: m.situacao,
              valorDe: centavos(m.valor_de),
              valorPara: centavos(m.valor_para),
              proposta: m.proposta,
              atualizadoEm: m.atualizado_em,
              retiradas: (m.job_retiradas ?? []).map((r) => ({ alvo: r.alvo })),
            }
          : null,
      }
    },
  })
}

/** Os fatos do job (sem nomes nem valores) que decidem onde entra o arquivo a mais e se o valor pode mudar. */
export async function lerEstruturaDoJob(jobId: string): Promise<EstruturaDoJob> {
  const { data, error } = await supabase.rpc('estrutura_do_job_para_mudanca', { p_job_id: jobId })
  if (error) throw erroDaFuncao(error)
  return estruturaDoBanco(data)
}

/** "Guardar mudança": cria ou troca a proposta aguardando o cliente. Não toca o pedido nem o job. */
export async function guardarMudanca(p: {
  jobId: string
  proposta: DadosSalvarOrcamento
  valorPara: Centavos
  orcamentoVersao: string
  mudancaVersao: string | null
}): Promise<void> {
  const { error } = await supabase.rpc('guardar_mudanca_do_job', {
    p_job_id: p.jobId,
    p_proposta: p.proposta as unknown as Json,
    p_valor_para: paraNumericBanco(p.valorPara, 2) as unknown as number,
    p_orcamento_versao: p.orcamentoVersao,
    ...(p.mudancaVersao ? { p_mudanca_versao: p.mudancaVersao } : {}),
  })
  if (error) throw erroDaFuncao(error)
}

/** "Descartar mudança": apaga a proposta guardada; `valorDoPedido` é o valor do job pelo pedido gravado. */
export async function descartarMudanca(p: {
  mudancaId: string
  atualizadoEm: string
  valorDoPedido: Centavos | null
}): Promise<void> {
  const { error } = await supabase.rpc('descartar_mudanca_do_job', {
    p_mudanca_id: p.mudancaId,
    p_atualizado_em: p.atualizadoEm,
    ...(p.valorDoPedido !== null ? { p_valor_para: paraNumericBanco(p.valorDoPedido, 2) as unknown as number } : {}),
  })
  if (error) throw erroDaFuncao(error)
}

/** "Cliente aprovou": grava a proposta no pedido, cria as etapas novas e troca o valor do job. */
export async function aprovarMudanca(p: {
  mudancaId: string
  etapas: readonly EtapaDaMudanca[]
  valorNovo: Centavos
  mudancaVersao: string
}): Promise<{ valor: Centavos; etapasCriadas: number }> {
  const { data, error } = await supabase.rpc('aprovar_mudanca_do_job', {
    p_mudanca_id: p.mudancaId,
    p_etapas: p.etapas as unknown as Json,
    p_valor_novo: paraNumericBanco(p.valorNovo, 2) as unknown as number,
    p_mudanca_versao: p.mudancaVersao,
  })
  if (error) throw erroDaFuncao(error)
  const r = data as { valor?: string | number; etapas_criadas?: number }
  return { valor: centavos(r.valor), etapasCriadas: r.etapas_criadas ?? 0 }
}
