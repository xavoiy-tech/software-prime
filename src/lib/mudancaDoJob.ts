import { useQuery } from '@tanstack/react-query'
import { type Centavos, deNumericBanco, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import {
  type Alvo,
  type AlvoRetirada,
  type EstruturaDoJob,
  type EtapaDaMudanca,
  estruturaDoBanco,
  type SituacaoDaMudancaNoBanco,
} from '@/domain/job/mudanca'
import type { MudancaNoHistorico } from '@/domain/job/mudancaNoJob'
import type { ResolucaoDoValor, ValorNovoInformado, ValorPendente } from '@/domain/job/valorNovoDoFornecedor'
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
  /** Todas as mudanças do job, da mais antiga para a mais nova (histórico da janela do job, T-162 C2). */
  historico: MudancaNoHistorico[]
  /** Alguma mudança foi fechada com "Manter o valor" (a diferença mantida vai junto nas seguintes). */
  temValorMantido: boolean
}

interface LinhaDaMudanca {
  id: string
  situacao: SituacaoDaMudancaNoBanco
  valor_de: number | string
  valor_para: number | string
  proposta: unknown
  atualizado_em: string
  criada_em: string
  etapas_criadas: number
  valor_mantido_motivo: string | null
  aprovada_por: string | null
  aprovada_em: string | null
  descartada_por: string | null
  descartada_em: string | null
  motivo_descarte: string | null
  job_retiradas:
    | { alvo: AlvoRetirada; descricao: string; motivo: string | null; feita_por: string | null; feita_em: string }[]
    | null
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
      if (!job) return { job: null, mudanca: null, historico: [], temValorMantido: false }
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
      const { data: todas, error: e2 } = await supabase
        .from('job_mudancas')
        .select(
          'id, situacao, valor_de, valor_para, proposta, atualizado_em, criada_em, etapas_criadas, ' +
            'valor_mantido_motivo, aprovada_por, aprovada_em, descartada_por, descartada_em, motivo_descarte, ' +
            'job_retiradas(alvo, descricao, motivo, feita_por, feita_em)',
        )
        .eq('job_id', job.id)
        .order('criada_em')
      if (e2) throw e2
      const linhas = todas as unknown as LinhaDaMudanca[]
      const m = linhas.find((x) => x.situacao === 'aguardando') ?? null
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
        historico: linhas.map(
          (x): MudancaNoHistorico => ({
            situacao: x.situacao,
            valorDe: centavos(x.valor_de),
            valorPara: centavos(x.valor_para),
            etapasCriadas: x.etapas_criadas,
            valorMantidoMotivo: x.valor_mantido_motivo,
            aprovadaPor: x.aprovada_por,
            aprovadaEm: x.aprovada_em,
            descartadaPor: x.descartada_por,
            descartadaEm: x.descartada_em,
            motivoDescarte: x.motivo_descarte,
            retiradas: (x.job_retiradas ?? []).map((r) => ({
              alvo: r.alvo,
              descricao: r.descricao,
              motivo: r.motivo,
              feitaPor: r.feita_por,
              feitaEm: r.feita_em,
            })),
          }),
        ),
        temValorMantido: linhas.some((x) => x.situacao === 'aprovada' && x.valor_mantido_motivo !== null),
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

/**
 * "Tirar do job" (parte B4): as etapas do que sai deixam a fila na hora; a linha sai do pedido e o valor espera o
 * cliente (com o valor igual, a mudança já fecha). `pedido` = o pedido sem o que sai (`retiradaDoPedido` + `paraEnvio`).
 */
export async function retirarDoJob(p: {
  jobId: string
  alvos: readonly Alvo[]
  pedido: DadosSalvarOrcamento
  valorPara: Centavos
  motivo: string | null
  orcamentoVersao: string
  /** O valor novo (ou "pendente") de cada idioma de preço fechado que usa o arquivo que sai (T-196). */
  valoresNovos: ReadonlyMap<string, ValorNovoInformado>
}): Promise<{ situacao: SituacaoDaMudancaNoBanco; valorPara: Centavos }> {
  const { data, error } = await supabase.rpc('retirar_do_job', {
    p_job_id: p.jobId,
    p_alvos: p.alvos.map((a) => ({ alvo: a.alvo, id: a.id })) as unknown as Json,
    p_pedido: p.pedido as unknown as Json,
    p_valor_para: paraNumericBanco(p.valorPara, 2) as unknown as number,
    p_motivo: p.motivo ?? (null as unknown as string),
    p_orcamento_versao: p.orcamentoVersao,
    p_cotacoes: [...p.valoresNovos].map(([destino_id, v]) =>
      v === 'pendente' ? { destino_id, pendente: true } : { destino_id, valor: paraNumericBanco(v, 2) },
    ) as unknown as Json,
  })
  if (error) throw erroDaFuncao(error)
  const r = data as { situacao?: SituacaoDaMudancaNoBanco; valor_para?: string | number }
  return { situacao: r.situacao ?? 'aguardando', valorPara: centavos(r.valor_para) }
}

/**
 * "Manter o valor" (parte B5, pergunta 1, provisório): a coordenação fecha a mudança só de retirada com o valor de
 * antes, com motivo, quando nota, pagamento ou baixa sem nota impedem o valor novo. Nada financeiro muda.
 */
export async function manterValorDaMudanca(p: {
  mudancaId: string
  motivo: string
  mudancaVersao: string
}): Promise<void> {
  const { error } = await supabase.rpc('manter_valor_da_mudanca', {
    p_mudanca_id: p.mudancaId,
    p_motivo: p.motivo,
    p_mudanca_versao: p.mudancaVersao,
  })
  if (error) throw erroDaFuncao(error)
}

/**
 * Jobs com mudança no pedido aguardando o cliente (marca discreta nas listas de Jobs e Orçamentos). Fica sob a chave
 * dos jobs: invalidar os jobs relê. Quem não lê `job_mudancas` (executor) recebe a lista vazia.
 */
export function useJobsComMudancaAguardando(ligado = true) {
  return useQuery({
    queryKey: ['jobs', 'mudancas-aguardando'],
    enabled: ligado,
    queryFn: async (): Promise<Set<string>> => {
      const { data, error } = await supabase.from('job_mudancas').select('job_id').eq('situacao', 'aguardando')
      if (error) throw error
      return new Set(data.map((m) => m.job_id))
    },
  })
}

/**
 * Os valores do fornecedor a confirmar (T-196, D8) dos jobs que valem: aprovação em vigor e não cancelados (o liberado
 * continua: o fornecedor ainda será pago). Marca nas listas, no "A pagar", no "Cliente aprovou" e ao liberar. Fica sob a
 * chave dos jobs: invalidar os jobs relê. Quem não lê a tabela (executor) recebe a lista vazia.
 */
export function useValoresAConfirmar(ligado = true) {
  return useQuery({
    queryKey: ['jobs', 'valores-a-confirmar'],
    enabled: ligado,
    queryFn: async (): Promise<ValorPendente[]> => {
      const { data, error } = await supabase
        .from('job_valores_pendentes')
        .select('id, job_id, destino_id, valor_mantido, da_equipe, resolucao, jobs!inner(id)')
        .is('resolvida_em', null)
        .is('jobs.cancelado_em', null)
        .is('jobs.aprovacao_desfeita_em', null)
        .order('criada_em')
      if (error) throw error
      return data.map((v) => ({
        id: v.id,
        jobId: v.job_id,
        destinoId: v.destino_id,
        valorMantido: centavos(v.valor_mantido),
        daEquipe: v.da_equipe,
        resolucao: v.resolucao as ResolucaoDoValor | null,
      }))
    },
  })
}

/** "O valor continua o mesmo": fecha a pendência sem mudar valor nenhum. */
export async function confirmarValorDoFornecedor(pendenciaId: string): Promise<void> {
  const { error } = await supabase.rpc('confirmar_valor_do_fornecedor', { p_pendencia_id: pendenciaId })
  if (error) throw erroDaFuncao(error)
}
