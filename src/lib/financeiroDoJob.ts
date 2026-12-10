import { useQuery } from '@tanstack/react-query'
import { type DataISO, dataDeInstante } from '@/domain/diasUteis'
import { type Centavos, deNumericBanco, type Moeda, moedaDoBanco } from '@/domain/dinheiro'
import { type BaseVencimento, versaoDaCobranca } from '@/domain/parcelas'
import { type FinanceiroDoJob, lerFinanceiroDosJobs } from './financeiro'
import { supabase } from './supabase'

// Leitura da janela "Financeiro do job" (T-88, parte B): o job com o que a janela mostra e grava (cobrança, recebimento,
// pedido de compra, comprovante, informações para o financeiro), as notas e os recebimentos (reaproveita
// `lerFinanceiroDosJobs`, src/lib/financeiro.ts) e os links assinados dos arquivos. Só leitura: quem grava é o banco,
// pelas funções `salvar_financeiro_job` e `salvar_cobranca_job` (a tela, parte C, as chama).
//
// Os custos com fornecedores e os pagamentos NÃO são lidos aqui: só coordenação e financeiro os leem (RLS), e a parte C os
// monta com `useCustosDoJob` (src/lib/custos.ts) e as leituras de src/lib/contasAPagar.ts, ligadas só para esses perfis.
// A permissão é a RLS; nenhuma regra fica aqui (src/domain/financeiroDoJob.ts e parcelas.ts).

export const chaveDoFinanceiroDoJob = (jobId: string) => ['jobs', 'financeiro-do-job', jobId] as const

/** Buckets privados do financeiro do cliente (T-83 A2). */
export type BucketDoFinanceiro = 'notas' | 'comprovantes-recebimento'

/** Validade do link assinado do arquivo: curta (`docs/14` §13). */
const SEGUNDOS_DO_LINK = 60

const SELECAO_DO_JOB =
  'id, numero, aprovado_em, liberado_em, prazo_cliente, atualizado_em, cancelado_em, aprovacao_desfeita_em, ' +
  'imposto_pct, previsao_recebimento, pedido_compra, faturamento_mensal, comprovante_path, vencimento_base, ' +
  'valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, ' +
  'cliente_nome:orcamento_aprovado->cliente->>nome, cliente_tipo:orcamento_aprovado->cliente->>tipo, ' +
  'condicao_pagamento:orcamento_aprovado->orcamento->>condicao_pagamento, ' +
  'condicao_dias:orcamento_aprovado->orcamento->>condicao_dias, ' +
  'forma_pagamento:orcamento_aprovado->orcamento->>forma_pagamento, ' +
  'documento_fiscal:orcamento_aprovado->orcamento->>documento_fiscal, ' +
  'orcamentos!jobs_orcamento_id_fkey(id, numero, numero_legado, obs_faturamento, cliente_id, consultor_id, solicitante_id, solicitante_nome, ' +
  'clientes(vencimento_base))'

interface LinhaDoJob {
  id: string
  numero: number | null
  aprovado_em: string
  liberado_em: string | null
  prazo_cliente: string | null
  atualizado_em: string
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  imposto_pct: string | number | null
  previsao_recebimento: string | null
  pedido_compra: string | null
  faturamento_mensal: boolean | null
  comprovante_path: string | null
  vencimento_base: BaseVencimento | null
  valor: string | null
  moeda: string | null
  cliente_nome: string | null
  cliente_tipo: string | null
  condicao_pagamento: string | null
  condicao_dias: string | null
  forma_pagamento: string | null
  documento_fiscal: string | null
  orcamentos: {
    id: string
    numero: number | null
    numero_legado: string | null
    obs_faturamento: string | null
    cliente_id: string | null
    consultor_id: string | null
    solicitante_id: string | null
    solicitante_nome: string | null
    clientes: { vencimento_base: BaseVencimento } | null
  }
}

/** Parcela gravada vigente do job (as da condição, sem gravação, não aparecem aqui). */
export interface ParcelaGravadaLida {
  id: string
  numero: number
  dias: number
  valor: Centavos
}

/** Nota em vigor do job com o arquivo guardado (o link assinado sai de `linkAssinadoDoArquivo`). */
export interface ArquivoDaNota {
  notaId: string
  pdfPath: string | null
}

export interface JobParaOFinanceiro {
  id: string
  numero: number | null
  /** Job ativo: sem cancelamento nem aprovação desfeita. A tela só deixa gravar com ele ativo. */
  ativo: boolean
  aprovadoEm: string
  liberadoEm: DataISO | null
  prazoDoCliente: DataISO | null
  /** O `atualizado_em` do job que a tela leu: vai a `salvar_financeiro_job` (p_atualizado_em_esperado). */
  atualizadoEm: string
  /** Em reais; nulo = a cópia aprovada não tem valor (a tela mostra "a informar"). */
  valor: Centavos | null
  moeda: Moeda | null
  clienteId: string | null
  clienteNome: string | null
  clientePessoaFisica: boolean
  solicitanteId: string | null
  solicitanteNome: string | null
  consultorId: string | null
  orcamentoId: string
  orcamentoNumero: number | null
  numeroLegado: string | null
  condicaoPagamento: string | null
  condicaoDias: number | null
  formaPagamento: string | null
  documentoFiscal: 'nf' | 'invoice' | 'sem'
  /** Em centésimos de ponto percentual (625 = 6,25%); nulo = vale o padrão de Configurações. */
  impostoPct: number | null
  /** Só a previsão manual; nulo = a automática. */
  previsaoManual: DataISO | null
  pedidoCompra: string | null
  /** Nulo = segue a condição; verdadeiro = nota do mês; falso = nota individual (P-30). */
  faturamentoMensal: boolean | null
  /** "Informações para o financeiro" (`orcamentos.obs_faturamento`). */
  obsFaturamento: string | null
  comprovantePath: string | null
  /** A base do vencimento do job (nulo = segue o cliente) e a do cadastro do cliente. */
  baseDoJob: BaseVencimento | null
  baseDoCliente: BaseVencimento | null
  parcelasGravadas: ParcelaGravadaLida[]
  /** O que `salvar_cobranca_job` espera em `p_versao_esperada`: a cobrança como a janela a leu (parcelas.ts). */
  versaoDaCobranca: string
}

export interface FinanceiroDoJobLido {
  job: JobParaOFinanceiro
  /** Recebimentos (com os estornados), nota em vigor e notas por parcela, como as listas do financeiro as leem. */
  financeiro: FinanceiroDoJob
  /** Arquivo PDF de cada nota em vigor. */
  arquivosDasNotas: ArquivoDaNota[]
}

function dataOuNula(texto: string | null): DataISO | null {
  return texto === null ? null : (texto as DataISO)
}

function jobDoBanco(l: LinhaDoJob, parcelas: ParcelaGravadaLida[]): JobParaOFinanceiro {
  const o = l.orcamentos
  return {
    id: l.id,
    numero: l.numero,
    ativo: l.cancelado_em === null && l.aprovacao_desfeita_em === null,
    aprovadoEm: l.aprovado_em,
    liberadoEm: l.liberado_em === null ? null : dataDeInstante(l.liberado_em),
    prazoDoCliente: dataOuNula(l.prazo_cliente),
    atualizadoEm: l.atualizado_em,
    valor: l.valor === null ? null : deNumericBanco(l.valor, 2),
    moeda: l.moeda === null ? null : moedaDoBanco(l.moeda),
    clienteId: o.cliente_id,
    clienteNome: l.cliente_nome,
    clientePessoaFisica: l.cliente_tipo === 'pf',
    solicitanteId: o.solicitante_id,
    solicitanteNome: o.solicitante_nome,
    consultorId: o.consultor_id,
    orcamentoId: o.id,
    orcamentoNumero: o.numero,
    numeroLegado: o.numero_legado,
    condicaoPagamento: l.condicao_pagamento,
    condicaoDias: l.condicao_dias === null ? null : Number(l.condicao_dias),
    formaPagamento: l.forma_pagamento,
    documentoFiscal: l.documento_fiscal === 'sem' || l.documento_fiscal === 'invoice' ? l.documento_fiscal : 'nf',
    impostoPct: l.imposto_pct === null ? null : deNumericBanco(l.imposto_pct, 2),
    previsaoManual: dataOuNula(l.previsao_recebimento),
    pedidoCompra: l.pedido_compra,
    faturamentoMensal: l.faturamento_mensal,
    obsFaturamento: o.obs_faturamento,
    comprovantePath: l.comprovante_path,
    baseDoJob: l.vencimento_base,
    baseDoCliente: o.clientes?.vencimento_base ?? null,
    parcelasGravadas: parcelas,
    versaoDaCobranca: versaoDaCobranca(l.vencimento_base, parcelas),
  }
}

/** Parcelas gravadas vigentes do job, na ordem do número (as substituídas são só histórico). */
async function lerParcelasGravadas(jobId: string): Promise<ParcelaGravadaLida[]> {
  const { data, error } = await supabase
    .from('job_parcelas')
    .select('id, numero, dias, valor')
    .eq('job_id', jobId)
    .is('substituida_em', null)
    .order('numero')
  if (error) throw error
  return data.map((p) => {
    const valor = deNumericBanco(p.valor, 2)
    if (valor === null) throw new Error('Não foi possível ler o valor de uma parcela.')
    return { id: p.id, numero: p.numero, dias: p.dias, valor }
  })
}

/** PDF guardado de cada nota em vigor dada (nulo = a nota ainda não tem arquivo). */
async function lerArquivosDasNotas(notaIds: readonly string[]): Promise<ArquivoDaNota[]> {
  if (notaIds.length === 0) return []
  const { data, error } = await supabase
    .from('documentos_fiscais')
    .select('id, pdf_path')
    .in('id', [...notaIds])
  if (error) throw error
  return data.map((n) => ({ notaId: n.id, pdfPath: n.pdf_path }))
}

/**
 * O job com tudo o que a janela "Financeiro do job" lê do cliente: dados do job e do orçamento, cobrança (base e parcelas
 * gravadas, com a versão), recebimentos, notas e arquivos. Job inexistente (ou que a pessoa não lê): erro claro.
 * Valor ilegível ou fora do real nunca vira R$ 0,00 em silêncio.
 */
export async function lerFinanceiroDoJob(jobId: string): Promise<FinanceiroDoJobLido> {
  const { data, error } = await supabase.from('jobs').select(SELECAO_DO_JOB).eq('id', jobId).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Job não encontrado.')
  const linha = data as unknown as LinhaDoJob
  const [parcelas, financeiros] = await Promise.all([lerParcelasGravadas(jobId), lerFinanceiroDosJobs([jobId])])
  const financeiro = financeiros.get(jobId) as FinanceiroDoJob
  const arquivosDasNotas = await lerArquivosDasNotas(financeiro.notas.map((n) => n.id))
  return { job: jobDoBanco(linha, parcelas), financeiro, arquivosDasNotas }
}

/** Lê o financeiro do job ao abrir a janela. Sempre relido agora (a versão da cobrança tem de ser a do banco). */
export function useFinanceiroDoJob(jobId: string | null) {
  return useQuery({
    enabled: jobId !== null,
    queryKey: chaveDoFinanceiroDoJob(jobId ?? ''),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: () => lerFinanceiroDoJob(jobId as string),
  })
}

/**
 * Link assinado e curto de um arquivo do financeiro do cliente (PDF da nota, comprovante). O bucket é privado e a leitura
 * é só de coordenação, comercial e financeiro (política do Storage).
 */
export async function linkAssinadoDoArquivo(bucket: BucketDoFinanceiro, caminho: string): Promise<string> {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(caminho, SEGUNDOS_DO_LINK)
  if (error) throw error
  return data.signedUrl
}
