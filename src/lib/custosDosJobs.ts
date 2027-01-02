import { useQuery } from '@tanstack/react-query'
import type { JobParaFila } from '@/domain/fila'
import type { OrigemEtapa } from '@/domain/job/leitura'
import { leituraParaCustos, type ParteExternaLida } from '@/domain/job/leituraParaCustos'
import type { Database } from './database.types'
import type { JobResumidoDoBanco } from './jobs'
import { supabase } from './supabase'

// O que o custo do fornecedor lê das partes (T-125, parte C). Coordenação e financeiro não leem as tabelas de etapas e
// partes direto (comercial e financeiro deixam de poder lê-las): as partes de executor EXTERNO vêm de
// `partes_externas_dos_jobs` e os destinos com etapa de `destinos_com_etapas_dos_jobs`, e `leituraParaCustos` monta com
// elas o job no formato que `custosDoJob`, `trabalhosDoJob` e `montarContasAPagar` esperam. A função do banco só aceita
// coordenação e financeiro. Este é o único arquivo que usa `leituraParaCustos` (a guarda do verify confere): o job que ele
// devolve não tem as etapas de quem não é externo e não serve para status nem lista.

/** Quantos jobs por chamada (as funções aceitam até 200; 100 é o tamanho das páginas da lista). */
const JOBS_POR_CHAMADA = 100
/** O Supabase corta a resposta em 1000 linhas (`max_rows`): chamada que chega nisso é dividida e refeita. */
const LINHAS_POR_RESPOSTA = 1000

/** Uma linha de `partes_externas_dos_jobs`, com os nulos que os tipos gerados não mostram. */
interface LinhaDaParte {
  parte_id: string
  job_id: string
  etapa_id: string
  etapa_cod: string
  item_id: string | null
  destino_id: string | null
  etapa_ordem: number
  etapa_removida: boolean
  etapa_origem: OrigemEtapa
  etapa_rodada: number
  numero: number
  partes_na_etapa: number
  partes_no_grupo_da_cotacao: number
  executor_id: string | null
  executor_externo: boolean
  concluida_em: string | null
  prazo: string | null
  palavras: number | null
  palavras_contadas: number | null
  parcial_id: string | null
  arquivo_ids: string[] | null
  versao: string
}

/** Falha de compilação se a função do banco ganhar, perder ou renomear uma coluna que esta leitura não acompanhou. */
type ColunasDaFuncao = keyof Database['public']['Functions']['partes_externas_dos_jobs']['Returns'][number]
type ConfereAsColunas<T extends true> = T
export type ColunasConferidas = ConfereAsColunas<
  [ColunasDaFuncao] extends [keyof LinhaDaParte]
    ? [keyof LinhaDaParte] extends [ColunasDaFuncao]
      ? true
      : false
    : false
>

interface LinhaDoDestino {
  job_id: string
  destino_id: string
}

/** O que o custo lê das partes de um conjunto de jobs. */
export interface PartesParaCustos {
  /** Por job: as partes de executor externo (e a parte paga cujo executor passou a ser interno). */
  partesPorJob: ReadonlyMap<string, ParteExternaLida[]>
  /** Por job: os destinos que têm etapa viva (de qualquer executor). */
  destinosPorJob: ReadonlyMap<string, string[]>
}

function daFuncao(l: LinhaDaParte): ParteExternaLida {
  return {
    parteId: l.parte_id,
    jobId: l.job_id,
    etapaId: l.etapa_id,
    etapaCod: l.etapa_cod,
    itemId: l.item_id,
    destinoId: l.destino_id,
    etapaOrdem: l.etapa_ordem,
    etapaRemovida: l.etapa_removida,
    etapaOrigem: l.etapa_origem,
    etapaRodada: l.etapa_rodada,
    numero: l.numero,
    partesNaEtapa: l.partes_na_etapa,
    partesNoGrupoDaCotacao: l.partes_no_grupo_da_cotacao,
    executorId: l.executor_id,
    executorExterno: l.executor_externo,
    concluidaEm: l.concluida_em,
    prazo: l.prazo,
    palavras: l.palavras,
    palavrasContadas: l.palavras_contadas,
    parcialId: l.parcial_id,
    arquivoIds: l.arquivo_ids ?? [],
    versao: l.versao,
  }
}

/**
 * Lê um conjunto de jobs; se a resposta chegar ao corte do servidor (1000 linhas), divide o conjunto ao meio e junta. Um job
 * só que chega ao corte falha: resposta cortada em silêncio daria custo errado (destino sem etapa vira "serviço sem etapa").
 */
async function lerDividindo<T>(ids: readonly string[], ler: (ids: readonly string[]) => Promise<T[]>): Promise<T[]> {
  const linhas = await ler(ids)
  if (linhas.length < LINHAS_POR_RESPOSTA) return linhas
  if (ids.length < 2) throw new Error('A resposta do servidor chegou ao limite de linhas e pode estar cortada.')
  const meio = Math.ceil(ids.length / 2)
  return [...(await lerDividindo(ids.slice(0, meio), ler)), ...(await lerDividindo(ids.slice(meio), ler))]
}

async function lerPartes(ids: readonly string[]): Promise<LinhaDaParte[]> {
  const { data, error } = await supabase.rpc('partes_externas_dos_jobs', { p_job_ids: [...ids] })
  if (error) throw error
  return data as unknown as LinhaDaParte[]
}

async function lerDestinos(ids: readonly string[]): Promise<LinhaDoDestino[]> {
  const { data, error } = await supabase.rpc('destinos_com_etapas_dos_jobs', { p_job_ids: [...ids] })
  if (error) throw error
  return data as unknown as LinhaDoDestino[]
}

/** Lê, em chamadas de até 100 jobs, as partes de externos e os destinos com etapa dos jobs pedidos. */
export async function lerPartesParaCustos(jobIds: readonly string[]): Promise<PartesParaCustos> {
  const partesPorJob = new Map<string, ParteExternaLida[]>()
  const destinosPorJob = new Map<string, string[]>()
  for (let de = 0; de < jobIds.length; de += JOBS_POR_CHAMADA) {
    const ids = jobIds.slice(de, de + JOBS_POR_CHAMADA)
    const [daParte, doDestino] = await Promise.all([lerDividindo(ids, lerPartes), lerDividindo(ids, lerDestinos)])
    for (const l of daParte) partesPorJob.set(l.job_id, [...(partesPorJob.get(l.job_id) ?? []), daFuncao(l)])
    for (const d of doDestino) destinosPorJob.set(d.job_id, [...(destinosPorJob.get(d.job_id) ?? []), d.destino_id])
  }
  return { partesPorJob, destinosPorJob }
}

/**
 * Partes e destinos para o custo dos jobs dados. Só coordenação e financeiro (a função do banco recusa os outros). Sem ids
 * não lê nada. A chave leva os ids em ordem: a mesma lista não é lida duas vezes.
 */
export function usePartesParaCustos(jobIds: readonly string[], habilitado = true) {
  const ordenados = [...new Set(jobIds)].sort()
  return useQuery({
    enabled: habilitado,
    queryKey: ['jobs', 'partes-para-custos', ordenados.join(',')],
    queryFn: () => lerPartesParaCustos(ordenados),
  })
}

/**
 * O job no formato da fila só com o que o custo precisa (partes de externos e as ocultas que as contagens pedem). Lança o
 * erro de `jobParaFila` se a aprovação do job foi desfeita. Não use para status, lista nem janela do job.
 */
export function filaParaCustos(job: JobResumidoDoBanco, lidas: PartesParaCustos): JobParaFila {
  return leituraParaCustos({
    ...job.paraCustos,
    partes: lidas.partesPorJob.get(job.job.id) ?? [],
    destinosComEtapas: lidas.destinosPorJob.get(job.job.id) ?? [],
  })
}
