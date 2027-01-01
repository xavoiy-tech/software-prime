import { useQuery } from '@tanstack/react-query'
import { type Centavos, deNumericBanco, moedaDoBanco, paraNumericBanco, type Valor } from '@/domain/dinheiro'
import { type LinhaDeCusto, MOEDA_DO_CUSTO_INFORMADO, type OrigemDaGravacao } from '@/domain/job/custosDoJob'
import type { RegraCobranca } from '@/domain/regrasCobranca'
import { lerAdiantados } from './adiantamentos'
import { COLUNAS_DA_REGRA, regraDoBanco } from './externos'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Custos de fornecedor externo (T-85, parte C): leitura do que está gravado e as duas funções do banco
// (`informar_custo` e `limpar_custo_manual`). Só coordenação e financeiro leem e gravam (RLS e perfil conferido na
// função); quem chama só liga a consulta para esses perfis. Nenhuma regra de custo aqui: está em src/domain/custos.ts.

export const chaveDosCustos = (jobId: string) => ['jobs', 'custos', jobId] as const

/** Valor ilegível nunca vira R$ 0,00 em silêncio: a leitura falha e a janela avisa. */
function valorDe(v: string | number, moeda: unknown): Valor {
  const centavos = deNumericBanco(v, 2)
  if (centavos === null) throw new Error('Não foi possível ler o valor de um custo.')
  return { centavos, moeda: moedaDoBanco(moeda) }
}

/** Linhas de `custos` do job, com o pagamento em vigor de cada uma (o estornado não conta). */
async function lerCustos(jobId: string): Promise<LinhaDeCusto[]> {
  const { data, error } = await supabase
    .from('custos')
    .select('parte_id, destino_id, profissional_id, fornecedor_id, valor_manual, valor_final, moeda, pagamento_id')
    .eq('job_id', jobId)
  if (error) throw error

  const pagamentos = [...new Set(data.flatMap((c) => (c.pagamento_id ? [c.pagamento_id] : [])))]
  /** Pagamento em vigor → instante em que foi registrado. */
  const emVigor = new Map<string, string>()
  if (pagamentos.length > 0) {
    const r = await supabase
      .from('pagamentos_fornecedores')
      .select('id, criado_em')
      .in('id', pagamentos)
      .is('estornado_em', null)
    if (r.error) throw r.error
    for (const p of r.data) emVigor.set(p.id, p.criado_em)
  }

  return data.map(
    (c): LinhaDeCusto => ({
      parteId: c.parte_id,
      destinoId: c.destino_id,
      profissionalId: c.profissional_id,
      fornecedorId: c.fornecedor_id,
      valorManual: c.valor_manual === null ? null : valorDe(c.valor_manual, c.moeda),
      valorFinal: valorDe(c.valor_final, c.moeda),
      pago: c.pagamento_id !== null && emVigor.has(c.pagamento_id),
      pagoRegistradoEm: c.pagamento_id === null ? undefined : emVigor.get(c.pagamento_id),
    }),
  )
}

/** Regras de cobrança ativas dos fornecedores, por fornecedor. */
export async function lerRegras(fornecedores: readonly string[]): Promise<Map<string, RegraCobranca[]>> {
  const porFornecedor = new Map<string, RegraCobranca[]>()
  if (fornecedores.length === 0) return porFornecedor
  const { data, error } = await supabase
    .from('regras_cobranca')
    .select(COLUNAS_DA_REGRA)
    .in('pessoa_id', fornecedores)
    .eq('ativo', true)
  if (error) throw error
  for (const linha of data) {
    const regra = regraDoBanco(linha)
    porFornecedor.set(linha.pessoa_id, [...(porFornecedor.get(linha.pessoa_id) ?? []), regra])
  }
  return porFornecedor
}

export interface CustosLidos {
  gravados: LinhaDeCusto[]
  /** Quanto cada parte já tem adiantado (T-198). */
  adiantados: Map<string, Centavos>
  regras: Map<string, RegraCobranca[]>
}

/**
 * O que o custo do job precisa do banco: as linhas gravadas e as regras de cobrança dos fornecedores. Sempre lido
 * agora (nunca a cópia guardada): o valor que vai para a tela tem de ser o que está gravado.
 */
export function useCustosDoJob(jobId: string, fornecedores: readonly string[], habilitado: boolean) {
  const ids = [...new Set(fornecedores)].sort()
  return useQuery({
    enabled: habilitado,
    queryKey: [...chaveDosCustos(jobId), ids],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<CustosLidos> => {
      const [gravados, regras, adiantados] = await Promise.all([lerCustos(jobId), lerRegras(ids), lerAdiantados(jobId)])
      return { gravados, regras, adiantados }
    },
  })
}

function argumentosDa(origem: OrigemDaGravacao) {
  return {
    ...(origem.parteId ? { p_parte_id: origem.parteId } : {}),
    ...(origem.destinoId ? { p_destino_id: origem.destinoId } : {}),
    ...(origem.profissionalId ? { p_profissional_id: origem.profissionalId } : {}),
  }
}

/** Grava o custo informado à mão. Provisório (decisão de 09/12): sempre em reais, sem escolha de moeda. O banco confere perfil, fornecedor externo e pagamento. */
export async function informarCusto(origem: OrigemDaGravacao, centavos: Centavos): Promise<void> {
  const { error } = await supabase.rpc('informar_custo', {
    ...argumentosDa(origem),
    p_valor: Number(paraNumericBanco(centavos, 2)),
    p_moeda: MOEDA_DO_CUSTO_INFORMADO,
  })
  if (error) throw erroDaFuncao(error)
}

/** "Voltar ao calculado": manda o valor e a regra que o domínio calculou (a regra é nula na cotação). */
export async function voltarAoCalculado(
  origem: OrigemDaGravacao,
  calculado: { centavos: Centavos; regraId: string | null },
): Promise<void> {
  const { error } = await supabase.rpc('limpar_custo_manual', {
    ...argumentosDa(origem),
    p_valor_calculado: Number(paraNumericBanco(calculado.centavos, 2)),
    ...(calculado.regraId ? { p_regra_id: calculado.regraId } : {}),
  })
  if (error) throw erroDaFuncao(error)
}
