import type { PostgrestError } from '@supabase/supabase-js'
import { useQuery } from '@tanstack/react-query'
import type { CustoPago } from '@/domain/contasAPagar'
import type { CustoGravado } from '@/domain/custos'
import { type Centavos, deNumericBanco, moedaDoBanco, paraNumericBanco, type Valor } from '@/domain/dinheiro'
import type { ModoPagamento } from '@/domain/pagamentoFornecedor'
import { lerAdiantados } from './adiantamentos'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Leitura e gravação das contas a pagar a fornecedores (T-89, parte B). Só coordenação e financeiro leem estas
// tabelas (RLS); quem grava é o banco, pelas funções `registrar_pagamento_fornecedor`,
// `registrar_adiantamento_fornecedor` e `estornar_pagamento_fornecedor`.
// Nenhuma regra fica aqui: o custo de cada parte, a lista "A pagar", o vencimento e os indicadores estão em
// src/domain/ (custos.ts, contasAPagar.ts). A tela (parte C) junta as leituras abaixo com as regras dos fornecedores
// (`useExternos(true)`, src/lib/externos.ts), os recebimentos em vigor (`lerFinanceiroDosJobs`, src/lib/financeiro.ts;
// o domínio filtra os estornados com `somenteEmVigor`) e as partes dos jobs.
//
// Tudo em reais (decisão de 09/12/2026): o banco não aceita pagamento em outra moeda.

const PAGINA = 1000
const LOTE_DE_IDS = 100

type Pagina<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>

async function todasAsLinhas<T>(consulta: (de: number, ate: number) => Pagina<T>): Promise<T[]> {
  const todas: T[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1)
    if (error) throw error
    todas.push(...(data ?? []))
    if ((data ?? []).length < PAGINA) return todas
  }
}

function emLotes<T>(itens: readonly T[]): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < itens.length; i += LOTE_DE_IDS) lotes.push(itens.slice(i, i + LOTE_DE_IDS))
  return lotes
}

function valorDe(centavos: string | number, moeda: string): Valor {
  const c = deNumericBanco(centavos, 2)
  if (c === null) throw new Error('Valor do custo ilegível.')
  return { centavos: c, moeda: moedaDoBanco(moeda) }
}

// ---------------------------------------------------------------------------
// Custos gravados

/** Linha de `custos` com o estado do pagamento (as estornadas vêm com `pagamentoEstornado`). */
export interface CustoLido {
  id: string
  jobId: string
  parteId: string | null
  destinoId: string | null
  profissionalId: string | null
  fornecedorId: string
  regraId: string | null
  valorManual: Valor | null
  valorFinal: Valor
  vencimento: string | null
  pagamentoId: string | null
  /** O pagamento foi estornado: o custo voltou a "a pagar" (o banco mantém o vínculo, só histórico). */
  pagamentoEstornado: boolean
}

interface LinhaDoCusto {
  id: string
  job_id: string
  parte_id: string | null
  destino_id: string | null
  profissional_id: string | null
  fornecedor_id: string
  regra_id: string | null
  valor_manual: number | string | null
  valor_final: number | string
  moeda: string
  vencimento: string | null
  pagamento_id: string | null
  pagamentos_fornecedores: { estornado_em: string | null } | null
}

const COLUNAS_DO_CUSTO =
  'id, job_id, parte_id, destino_id, profissional_id, fornecedor_id, regra_id, valor_manual, valor_final, moeda, vencimento, pagamento_id, pagamentos_fornecedores(estornado_em)'

export function custoLidoDe(l: LinhaDoCusto): CustoLido {
  return {
    id: l.id,
    jobId: l.job_id,
    parteId: l.parte_id,
    destinoId: l.destino_id,
    profissionalId: l.profissional_id,
    fornecedorId: l.fornecedor_id,
    regraId: l.regra_id,
    valorManual: l.valor_manual === null ? null : valorDe(l.valor_manual, l.moeda),
    valorFinal: valorDe(l.valor_final, l.moeda),
    vencimento: l.vencimento,
    pagamentoId: l.pagamento_id,
    pagamentoEstornado: l.pagamentos_fornecedores?.estornado_em != null,
  }
}

/** O que `custoDaParte` e `custoDoRealizado` esperam: "pago" só com o pagamento em vigor (estornado não conta). */
export function custoGravadoDe(c: CustoLido): CustoGravado {
  return {
    fornecedorId: c.fornecedorId,
    valorManual: c.valorManual,
    pago: c.pagamentoId !== null && !c.pagamentoEstornado,
    valorFinal: c.valorFinal,
  }
}

/** Chave de uma origem (parte, destino sem etapa ou intérprete), para achar o custo gravado dela. */
export function chaveDaOrigem(o: {
  parteId: string | null
  destinoId: string | null
  profissionalId: string | null
}): string {
  if (o.parteId !== null) return `parte:${o.parteId}`
  if (o.destinoId !== null) return `destino:${o.destinoId}`
  return `profissional:${o.profissionalId}`
}

/** Raiz das consultas da tela de contas a pagar: pagar, estornar ou informar um custo relê só isto (não as listas de jobs). */
export const chaveDasContasAPagar = ['contas-a-pagar'] as const

/** Todas as linhas de `custos` (só existem quando alguém informou o valor ou houve pagamento): poucas, lidas de uma vez. */
export async function lerTodosOsCustos(): Promise<CustoLido[]> {
  const linhas = await todasAsLinhas<LinhaDoCusto>(
    (de, ate) =>
      supabase.from('custos').select(COLUNAS_DO_CUSTO).order('id').range(de, ate) as unknown as Pagina<LinhaDoCusto>,
  )
  return linhas.map(custoLidoDe)
}

/** Os custos gravados, sempre lidos agora: o valor que vai para a tela e para o pagamento é o que está no banco. */
export function useCustosGravados(habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: [...chaveDasContasAPagar, 'custos'],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: lerTodosOsCustos,
  })
}

/** Quanto cada parte já tem adiantado em vigor (T-198), sempre lido agora. */
export function useAdiantados(habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: [...chaveDasContasAPagar, 'adiantados'],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => lerAdiantados(),
  })
}

/** Custos gravados dos jobs dados, por chave da origem (uma linha por origem, o banco garante). */
export async function lerCustosGravados(jobIds: readonly string[]): Promise<Map<string, CustoLido>> {
  const porOrigem = new Map<string, CustoLido>()
  for (const lote of emLotes([...new Set(jobIds)])) {
    const linhas = await todasAsLinhas<LinhaDoCusto>(
      (de, ate) =>
        supabase
          .from('custos')
          .select(COLUNAS_DO_CUSTO)
          .in('job_id', lote)
          .order('id')
          .range(de, ate) as unknown as Pagina<LinhaDoCusto>,
    )
    for (const l of linhas) {
      const c = custoLidoDe(l)
      porOrigem.set(chaveDaOrigem(c), c)
    }
  }
  return porOrigem
}

// ---------------------------------------------------------------------------
// Aprovação do cliente (tradutor "mediante aprovação", T-169 C)

/** O que o consultor marcou: quando e por quem (nulo = a pessoa não pôde ser lida). */
export interface AprovacaoDoPagamentoLida {
  parteId: string
  /** Instante da marcação (o dia de São Paulo é calculado pelo domínio). */
  aprovadaEm: string
  aprovadaPor: string | null
}

/** As marcações em vigor (as desfeitas ficam de fora): poucas, lidas de uma vez. Coordenação, comercial e financeiro. */
export async function lerAprovacoesDoPagamento(): Promise<Map<string, AprovacaoDoPagamentoLida>> {
  const linhas = await todasAsLinhas<{ parte_id: string; aprovada_em: string; aprovada_por: string | null }>(
    (de, ate) =>
      supabase
        .from('parte_aprovacoes_pagamento')
        .select('parte_id, aprovada_em, aprovada_por')
        .not('aprovada_em', 'is', null)
        .order('parte_id')
        .range(de, ate) as unknown as Pagina<{ parte_id: string; aprovada_em: string; aprovada_por: string | null }>,
  )
  return new Map(
    linhas.map((l) => [l.parte_id, { parteId: l.parte_id, aprovadaEm: l.aprovada_em, aprovadaPor: l.aprovada_por }]),
  )
}

/** As marcações do consultor, sempre lidas agora (o vencimento do "mediante aprovação" depende delas). */
export function useAprovacoesDoPagamento(habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: [...chaveDasContasAPagar, 'aprovacoes'],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: lerAprovacoesDoPagamento,
  })
}

/** A forma de pagar do cadastro de cada fornecedor dado (coordenação, comercial e financeiro leem `externos`). */
export async function lerModosDePagamento(fornecedorIds: readonly string[]): Promise<Map<string, ModoPagamento>> {
  const modos = new Map<string, ModoPagamento>()
  for (const lote of emLotes([...new Set(fornecedorIds)])) {
    const { data, error } = await supabase.from('externos').select('pessoa_id, pagamento_modo').in('pessoa_id', lote)
    if (error) throw error
    for (const e of data) modos.set(e.pessoa_id, e.pagamento_modo as ModoPagamento)
  }
  return modos
}

/** As formas de pagar dos fornecedores do job, sempre lidas agora (mudar a forma no cadastro muda quem aguarda). */
export function useModosDePagamento(fornecedorIds: readonly string[], habilitado = true) {
  const ids = [...new Set(fornecedorIds)].sort()
  return useQuery({
    enabled: habilitado && ids.length > 0,
    queryKey: [...chaveDasContasAPagar, 'modos-de-pagamento', ids.join(',')],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => lerModosDePagamento(ids),
  })
}

/**
 * Marca (ou desfaz) que o cliente aprovou o trabalho das partes. Só coordenação e comercial; tudo ou nada. Devolve quantas
 * partes mudaram. A mensagem de erro do banco já é para a tela.
 */
export async function marcarAprovacaoDoPagamento(parteIds: readonly string[], aprovada: boolean): Promise<number> {
  const { data, error } = await supabase.rpc('marcar_aprovacao_pagamento', {
    p_parte_ids: [...parteIds],
    p_aprovada: aprovada,
  })
  if (error) throw erroDaFuncao(error)
  return Number(data)
}

// ---------------------------------------------------------------------------
// Pagamentos em vigor ("Pagos")

/** Um custo dentro de um pagamento em vigor, no formato de `pagos()` (src/domain/contasAPagar.ts). */
export interface CustoPagoLido extends CustoPago {
  custoId: string
  pagamentoId: string
  fornecedorId: string
  jobId: string
  parteId: string | null
  destinoId: string | null
  profissionalId: string | null
  /** Forma de pagamento do cadastro do fornecedor na hora do pagamento; nulo = o cadastro não informava. */
  formaPagamento: string | null
  /** Foi uma parte antes (T-198); falso = o pagamento que quitou o serviço (ou o resto dele). */
  adiantamento: boolean
}

interface LinhaDoPagamento {
  id: string
  fornecedor_id: string
  data: string
  forma_pagamento: string | null
  estornado_em: string | null
  custos: {
    id: string
    job_id: string
    parte_id: string | null
    destino_id: string | null
    profissional_id: string | null
    valor_final: number | string
    adiantado: number | string
    moeda: string
  }[]
  /** No máximo um: o pagamento é de um adiantamento (T-198) ou quita custos, nunca os dois. */
  custo_adiantamentos: LinhaDoAdiantamentoPago[] | LinhaDoAdiantamentoPago | null
}

interface LinhaDoAdiantamentoPago {
  id: string
  job_id: string
  parte_id: string
  valor: number | string
  moeda: string
}

const COLUNAS_DO_PAGAMENTO =
  'id, fornecedor_id, data, forma_pagamento, estornado_em, custos(id, job_id, parte_id, destino_id, profissional_id, valor_final, adiantado, moeda), ' +
  'custo_adiantamentos(id, job_id, parte_id, valor, moeda)'

export function custosPagosDe(pagamento: LinhaDoPagamento): CustoPagoLido[] {
  const comum = {
    pagamentoId: pagamento.id,
    fornecedorId: pagamento.fornecedor_id,
    formaPagamento: pagamento.forma_pagamento,
    data: pagamento.data,
    estornadoEm: pagamento.estornado_em,
  }
  const quitados = pagamento.custos.map((c): CustoPagoLido => {
    const inteiro = valorDe(c.valor_final, c.moeda)
    return {
      ...comum,
      custoId: c.id,
      jobId: c.job_id,
      parteId: c.parte_id,
      destinoId: c.destino_id,
      profissionalId: c.profissional_id,
      adiantamento: false,
      // O que este pagamento pagou, gravado ao pagar e nunca recalculado (docs/12 §5 bug 4): o custo menos o que já
      // estava adiantado.
      valor: { ...inteiro, centavos: inteiro.centavos - valorDe(c.adiantado, c.moeda).centavos },
    }
  })
  const adiantamentos = [pagamento.custo_adiantamentos ?? []].flat().map(
    (a): CustoPagoLido => ({
      ...comum,
      custoId: a.id,
      jobId: a.job_id,
      parteId: a.parte_id,
      destinoId: null,
      profissionalId: null,
      adiantamento: true,
      valor: valorDe(a.valor, a.moeda),
    }),
  )
  return [...quitados, ...adiantamentos]
}

/**
 * Os pagamentos em vigor mais recentes (até `limite`), com todos os custos de cada um. Estornado não vem. O corte é por
 * pagamento, não por custo: assim a janela do estorno nunca mostra um pagamento pela metade (revisão da T-89 A, D-b).
 */
export async function lerPagosEmVigor(limite = 150): Promise<CustoPagoLido[]> {
  const { data, error } = await supabase
    .from('pagamentos_fornecedores')
    .select(COLUNAS_DO_PAGAMENTO)
    .is('estornado_em', null)
    .order('data', { ascending: false })
    .order('criado_em', { ascending: false })
    .limit(limite)
  if (error) throw error
  return (data as unknown as LinhaDoPagamento[]).flatMap(custosPagosDe)
}

/** Os pagamentos em vigor mais recentes, sempre lidos agora (a tela "Pagos" e a janela do estorno). */
export function usePagosEmVigor(habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: [...chaveDasContasAPagar, 'pagos'],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => lerPagosEmVigor(),
  })
}

// ---------------------------------------------------------------------------
// Gravação (funções do banco)

export interface CustoParaPagar {
  /** Exatamente uma das três origens. */
  parteId?: string
  destinoId?: string
  profissionalId?: string
  /** Reais, com até duas casas: o valor inteiro do serviço (do domínio ou informado à mão). Paga-se ele menos `adiantado`. */
  valor: string
  /** O que a tela leu como já adiantado (T-198); ausente = nada. */
  adiantado?: string
  /** A versão da parte que a tela leu (`partes_externas_dos_jobs`). */
  versao?: string
  regraId?: string
  vencimento?: string
}

export interface PagamentoRegistrado {
  pagamentoId: string
  valor: string
  custos: number
}

function objeto(json: unknown): Record<string, unknown> {
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new Error('Resposta inesperada do banco.')
  return json as Record<string, unknown>
}

/** Registra o pagamento (em reais) a um fornecedor externo. A mensagem de erro do banco já é para a tela. */
export async function registrarPagamentoFornecedor(
  fornecedorId: string,
  data: string,
  custos: readonly CustoParaPagar[],
): Promise<PagamentoRegistrado> {
  const { data: r, error } = await supabase.rpc('registrar_pagamento_fornecedor', {
    p_fornecedor_id: fornecedorId,
    p_data: data,
    p_custos: custos.map((c) => ({
      parte_id: c.parteId,
      destino_id: c.destinoId,
      profissional_id: c.profissionalId,
      valor: c.valor,
      adiantado: c.adiantado,
      versao: c.versao,
      regra_id: c.regraId,
      vencimento: c.vencimento,
    })),
  })
  if (error) throw erroDaFuncao(error)
  const o = objeto(r)
  return { pagamentoId: String(o.pagamento_id), valor: String(o.valor), custos: Number(o.custos) }
}

/**
 * T-198. Registra que o tradutor recebeu `centavos` de um serviço ainda não terminado. `jaAdiantado` e `versao` são os que a
 * tela leu: se outra pessoa adiantou ou dividiu o serviço antes, o banco recusa. A mensagem de erro já é para a tela.
 */
export async function registrarAdiantamentoFornecedor(pedido: {
  parteId: string
  data: string
  centavos: Centavos
  jaAdiantado: Centavos
  versao: string
}): Promise<void> {
  const { error } = await supabase.rpc('registrar_adiantamento_fornecedor', {
    p_parte_id: pedido.parteId,
    p_data: pedido.data,
    p_valor: Number(paraNumericBanco(pedido.centavos, 2)),
    p_ja_adiantado: Number(paraNumericBanco(pedido.jaAdiantado, 2)),
    p_versao: pedido.versao,
  })
  if (error) throw erroDaFuncao(error)
}

/** Estorna o pagamento (motivo obrigatório); os custos voltam a "a pagar". */
export async function estornarPagamentoFornecedor(pagamentoId: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('estornar_pagamento_fornecedor', { p_id: pagamentoId, p_motivo: motivo.trim() })
  if (error) throw erroDaFuncao(error)
}
