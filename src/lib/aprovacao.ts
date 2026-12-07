import { useQuery } from '@tanstack/react-query'
import type { IdiomaParaEtapas, TipoEtapaParaGeracao } from '@/domain/etapas'
import type { EnvioAprovacao } from '@/domain/job/aprovacao'
import { mensagemDeErroFuncaoOrcamento } from '@/domain/orcamento/transicoes'
import { ErroDoOrcamento } from './orcamentoFuncoes'
import { supabase } from './supabase'

// A "porta" do botão Aprovado (T-64, N-32): chama `aprovar_orcamento` (T-63) e lê o que a geração das etapas
// precisa. Nenhuma regra aqui; o domínio monta o envio (`montarAprovacao`) e o banco confere e grava.

export interface JobCriado {
  jobId: string
  /** Número do job. */
  numero: number
  aprovadoEm: string
  /** A próxima gravação do orçamento manda este valor como o lido. */
  orcamentoAtualizadoEm: string
}

interface RespostaAprovar {
  job_id: string
  numero: number
  aprovado_em: string
  orcamento_atualizado_em: string
}

/**
 * Aprova o orçamento e cria o job. O valor aprovado vai como texto decimal exato ("250.50"), nunca como número
 * de ponto flutuante: o tipo gerado pelo Supabase diz `number`, mas o banco lê o texto como `numeric`.
 */
export async function aprovarOrcamento(envio: EnvioAprovacao): Promise<JobCriado> {
  const { data, error } = await supabase.rpc('aprovar_orcamento', {
    p_orcamento_id: envio.p_orcamento_id,
    p_opcao_id: envio.p_opcao_id,
    p_etapas: envio.p_etapas as unknown as never,
    p_prazo: envio.p_prazo as unknown as never,
    p_valor: envio.p_valor as unknown as number,
    ...(envio.p_atualizado_em_esperado ? { p_atualizado_em_esperado: envio.p_atualizado_em_esperado } : {}),
  })
  if (error) throw new ErroDoOrcamento(mensagemDeErroFuncaoOrcamento(error), error.code ?? null)
  const r = data as unknown as RespostaAprovar
  return {
    jobId: r.job_id,
    numero: r.numero,
    aprovadoEm: r.aprovado_em,
    orcamentoAtualizadoEm: r.orcamento_atualizado_em,
  }
}

/**
 * "Fechar" da janela "Job criado": grava as confirmações e as observações (em branco mantém o texto gravado) e
 * avisa o financeiro uma vez só.
 */
export async function confirmarJobCriado(
  jobId: string,
  obs: string | null,
  obsFaturamento: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('confirmar_job_criado', {
    p_job_id: jobId,
    ...(obs !== null ? { p_obs: obs } : {}),
    ...(obsFaturamento !== null ? { p_obs_faturamento: obsFaturamento } : {}),
  })
  if (error) throw new ErroDoOrcamento(mensagemDeErroFuncaoOrcamento(error), error.code ?? null)
}

/** "Documento final recebido" do job de orçamento prévio (T-63). O banco recusa a segunda vez. */
export async function marcarDocumentoFinalRecebido(jobId: string): Promise<void> {
  const { error } = await supabase.rpc('marcar_documento_final_recebido', { p_job_id: jobId })
  if (error) throw new ErroDoOrcamento(mensagemDeErroFuncaoOrcamento(error), error.code ?? null)
}

/** "Cancelar aprovação": o orçamento volta para a lista e o número do job é liberado. */
export async function desfazerAprovacao(jobId: string): Promise<void> {
  const { error } = await supabase.rpc('desfazer_aprovacao', { p_job_id: jobId })
  if (error) throw new ErroDoOrcamento(mensagemDeErroFuncaoOrcamento(error), error.code ?? null)
}

export interface DadosParaEtapas {
  idiomas: IdiomaParaEtapas[]
  tiposEtapa: TipoEtapaParaGeracao[]
}

/** Idiomas (origem rara) e tipos de etapa (preparação) que `gerarEtapas` usa. */
export function useDadosParaEtapas(ligado: boolean) {
  return useQuery({
    queryKey: ['aprovacao', 'dados-para-etapas'],
    enabled: ligado,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<DadosParaEtapas> => {
      const [idiomas, tipos] = await Promise.all([
        supabase.from('idiomas').select('codigo, raro_juramentada, alfabeto_latino'),
        supabase.from('tipos_etapa').select('codigo, preparacao'),
      ])
      if (idiomas.error) throw idiomas.error
      if (tipos.error) throw tipos.error
      return {
        idiomas: idiomas.data.map((i) => ({
          codigo: i.codigo,
          raroJuramentada: i.raro_juramentada,
          alfabetoLatino: i.alfabeto_latino,
        })),
        tiposEtapa: tipos.data.map((t) => ({ codigo: t.codigo, preparacao: t.preparacao })),
      }
    },
  })
}
