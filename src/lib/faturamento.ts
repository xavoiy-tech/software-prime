import { useQuery } from '@tanstack/react-query'
import type { DataISO } from '@/domain/diasUteis'
import { deNumericBanco } from '@/domain/dinheiro'
import type { TipoPendencia } from '@/domain/financeiro-nota'
import type { LinhaOrcamento } from '@/domain/orcamento/gravacao'
import { deLinhas, itemDoDominio } from '@/domain/orcamento/gravacao'
import type { ItemOrcamento } from '@/domain/orcamento/item'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { MENSAGEM_VER_COMO } from '@/domain/verComo'
import type { Database } from './database.types'
import { jaRegistrado, registrarErro } from './erros'
import { erroDaFuncao } from './orcamentoFuncoes'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Faturamento (T-86, parte C): ler o que a janela de emissão precisa e chamar as funções do banco da parte B
// (`registrar_emissao`, `registrar_pendencia`, `resolver_pendencia`, `anexar_pdf_nota`). Só chamam e traduzem o erro;
// perfil, número repetido, pendência aberta e as demais recusas o banco confere por dentro e as telas mostram a
// frase dele. As regras para a tela escolher e conferir estão em src/domain/faturamento.ts e emissaoDaNota.ts.

const BUCKET_DAS_NOTAS = 'notas'

// ---------------------------------------------------------------------------
// Pendências abertas

export interface PendenciaAberta {
  jobId: string
  tipo: TipoPendencia
  texto: string | null
}

/** Chave das pendências abertas; gravar uma pendência invalida esta chave. */
export const CHAVE_PENDENCIAS = ['faturamento', 'pendencias'] as const

/** Uma pendência aberta por job (índice único no banco). Coordenação, comercial e financeiro leem. */
export function usePendenciasAbertas() {
  return useQuery({
    queryKey: CHAVE_PENDENCIAS,
    queryFn: async (): Promise<Map<string, PendenciaAberta>> => {
      const { data, error } = await supabase
        .from('pendencias_faturamento')
        .select('job_id, tipo, texto')
        .is('resolvida_em', null)
      if (error) throw error
      return new Map(data.map((p) => [p.job_id, { jobId: p.job_id, tipo: p.tipo, texto: p.texto }]))
    },
  })
}

// ---------------------------------------------------------------------------
// O que a janela de emissão lê dos jobs

export interface JobParaEmitir {
  jobId: string
  /** Itens aprovados do job, na ordem do orçamento. */
  itens: ItemOrcamento[]
  pedidoCompra: string | null
  /** Imposto do job na escala 2 (550 = 5,5%); nulo = vale o padrão da empresa. */
  impostoPct: number | null
  /** "Informações para o financeiro" do orçamento. */
  informacoesParaOFinanceiro: string | null
  /** Número do orçamento como aparece (o novo, ou o antigo com "U"); nulo = sem número. */
  orcamentoNumero: string | null
  /** Quem pediu: o nome escrito no orçamento; senão a janela busca o solicitante cadastrado pelo `solicitanteId`. */
  solicitanteNome: string | null
  solicitanteId: string | null
}

const SELECAO_PARA_EMITIR = `id, opcao_id, pedido_compra, imposto_pct, orcamentos!jobs_orcamento_id_fkey(${SELECAO_ARVORE})`

interface LinhaParaEmitir {
  id: string
  opcao_id: string | null
  pedido_compra: string | null
  imposto_pct: number | string | null
  orcamentos: LinhaOrcamento
}

/** Os itens da opção aprovada, o pedido de compra e o imposto de cada job dado. Só abre quando a janela abre. */
export function useJobsParaEmitir(jobIds: readonly string[], ativo: boolean) {
  const chave = [...new Set(jobIds)].sort()
  return useQuery({
    enabled: ativo && chave.length > 0,
    queryKey: ['jobs', 'para-emitir', chave],
    queryFn: async (): Promise<Map<string, JobParaEmitir>> => {
      const { data, error } = await supabase.from('jobs').select(SELECAO_PARA_EMITIR).in('id', chave)
      if (error) throw error
      const mapa = new Map<string, JobParaEmitir>()
      for (const l of data as unknown as LinhaParaEmitir[]) {
        // Como a lista de jobs: só a opção aprovada entra, sem as que o cliente não escolheu.
        const opcoes = (l.orcamentos.orcamento_opcoes ?? []).filter((o) => o.id === l.opcao_id)
        const orc = deLinhas({ ...l.orcamentos, com_opcoes: false, orcamento_opcoes: opcoes })
        mapa.set(l.id, {
          jobId: l.id,
          itens: orc.itens.map(itemDoDominio),
          pedidoCompra: l.pedido_compra,
          impostoPct: deNumericBanco(l.imposto_pct, 2),
          informacoesParaOFinanceiro: orc.obsFaturamento,
          orcamentoNumero: orc.numero !== null ? String(orc.numero) : (orc.numeroLegado ?? null),
          solicitanteNome: orc.solicitanteNome,
          solicitanteId: orc.solicitanteId,
        })
      }
      return mapa
    },
  })
}

// ---------------------------------------------------------------------------
// Gravar

export interface PedidoDeEmissao {
  jobIds: readonly string[]
  tipo: Database['public']['Enums']['tipo_nota']
  numero: string
  emissao: DataISO
  vencimento: DataISO | null
  descricao: string
  /** Parcela da nota por parcela; nulo = nota única. */
  parcelaNumero: number | null
}

/** Registra a emissão da nota ou invoice. O banco confere tudo de novo e recusa em português. */
/** Devolve o código da nota criada (para anexar o PDF depois). */
export async function registrarEmissao(p: PedidoDeEmissao): Promise<string> {
  const { data, error } = await supabase.rpc('registrar_emissao', {
    p_job_ids: [...p.jobIds],
    p_tipo: p.tipo,
    p_numero: p.numero.trim(),
    p_emissao: p.emissao,
    ...(p.vencimento ? { p_vencimento: p.vencimento } : {}),
    ...(p.descricao.trim() ? { p_descricao: p.descricao.trim() } : {}),
    ...(p.parcelaNumero === null ? {} : { p_parcela_numero: p.parcelaNumero }),
  })
  if (error) throw erroDaFuncao(error)
  const id = (data as { documento_fiscal_id?: string } | null)?.documento_fiscal_id
  if (!id) throw new Error('A nota foi registrada, mas o banco não devolveu o código dela. Atualize a tela.')
  return id
}

/** Registra a pendência em todos os jobs dados; a nova substitui a aberta (Provisório D2, P-21). */
export async function registrarPendencia(
  jobIds: readonly string[],
  tipo: TipoPendencia,
  texto: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('registrar_pendencia', {
    p_job_ids: [...jobIds],
    p_tipo: tipo,
    ...(texto?.trim() ? { p_texto: texto.trim() } : {}),
  })
  if (error) throw erroDaFuncao(error)
}

export async function resolverPendencia(jobIds: readonly string[]): Promise<void> {
  const { error } = await supabase.rpc('resolver_pendencia', { p_job_ids: [...jobIds] })
  if (error) throw erroDaFuncao(error)
}

/**
 * Envia o PDF da nota ao bucket privado `notas` com a chave dada (`chaveDoPdfDaNota`). Só depois de a nota estar
 * registrada (o bucket não deixa apagar nem trocar: enviar antes deixaria arquivo sem nota se a emissão fosse recusada).
 */
export async function enviarPdfDaNota(arquivo: File, chave: string): Promise<void> {
  const { error } = await supabase.storage
    .from(BUCKET_DAS_NOTAS)
    .upload(chave, arquivo, { contentType: 'application/pdf', upsert: false })
  if (error) {
    registrarErro(error, 'gravacao')
    const traduzido = new Error(
      error.message === MENSAGEM_VER_COMO
        ? MENSAGEM_VER_COMO
        : ehTempoEsgotado(error)
          ? MENSAGEM_TEMPO_ESGOTADO
          : 'Não foi possível enviar o PDF. Tente de novo.',
    )
    jaRegistrado(traduzido)
    throw traduzido
  }
}

/** Liga o PDF já enviado à nota (`anexar_pdf_nota`). */
export async function anexarPdfNaNota(notaId: string, chave: string): Promise<void> {
  const { error } = await supabase.rpc('anexar_pdf_nota', { p_nota_id: notaId, p_pdf_path: chave })
  if (error) throw erroDaFuncao(error)
}

/** Estorna a nota ou invoice (motivo obrigatório): ela deixa de valer e o job volta a "A faturar". Nada se apaga. */
export async function estornarNota(notaId: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('estornar_nota', { p_nota_id: notaId, p_motivo: motivo.trim() })
  if (error) throw erroDaFuncao(error)
}
