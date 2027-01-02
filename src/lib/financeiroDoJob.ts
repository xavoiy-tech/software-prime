import { useQuery } from '@tanstack/react-query'
import { baixaEmVigor } from '@/domain/baixaSemNota'
import { type DataISO, dataDeInstante } from '@/domain/diasUteis'
import { type Centavos, deNumericBanco, type Moeda, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import type { ServicoItem } from '@/domain/etapas'
import type { DadosParaGravar } from '@/domain/financeiroDoJob'
import type { CustoGravadoComPagamento, QuandoPagar } from '@/domain/job/trabalhosComCusto'
import { rotuloBaseDoServico } from '@/domain/orcamento/item'
import type { ModoPagamento } from '@/domain/pagamentoFornecedor'
import { type BaseVencimento, type Parcela, versaoDaCobranca } from '@/domain/parcelas'
import type { RegraCobranca } from '@/domain/regrasCobranca'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { MENSAGEM_VER_COMO } from '@/domain/verComo'
import { lerAdiantados } from './adiantamentos'
import { lerAprovacoesDoPagamento } from './contasAPagar'
import { lerRegras } from './custos'
import { jaRegistrado, registrarErro } from './erros'
import { type FinanceiroDoJob, lerFinanceiroDosJobs } from './financeiro'
import { erroDaFuncao } from './orcamentoFuncoes'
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
  'id, numero, opcao_id, aprovado_em, liberado_em, prazo, prazo_cliente, atualizado_em, cancelado_em, aprovacao_desfeita_em, ' +
  'previsao_recebimento, pedido_compra, faturamento_mensal, comprovante_path, vencimento_base, ' +
  'valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, ' +
  'cliente_nome:orcamento_aprovado->cliente->>nome, cliente_tipo:orcamento_aprovado->cliente->>tipo, ' +
  'condicao_pagamento:orcamento_aprovado->orcamento->>condicao_pagamento, ' +
  'condicao_dias:orcamento_aprovado->orcamento->>condicao_dias, ' +
  'forma_pagamento:orcamento_aprovado->orcamento->>forma_pagamento, ' +
  'documento_fiscal:orcamento_aprovado->orcamento->>documento_fiscal, ' +
  'orcamentos!jobs_orcamento_id_fkey(id, numero, numero_legado, obs_faturamento, cliente_id, consultor_id, solicitante_id, solicitante_nome, ' +
  'clientes(vencimento_base), orcamento_opcoes(id, orcamento_itens(servico, ordem, idioma_origem, ' +
  'orcamento_item_destinos(idioma:idioma_destino)))), ' +
  'baixas_sem_nota(id, recebimento_id, motivo, criado_por, criado_em, estornado_em, estornado_por, motivo_estorno)'

/** Linha de `baixas_sem_nota` como a janela a lê (T-168). */
interface LinhaDaBaixa {
  id: string
  recebimento_id: string | null
  motivo: string | null
  criado_por: string
  criado_em: string
  estornado_em: string | null
  estornado_por: string | null
  motivo_estorno: string | null
}

interface LinhaDoJob {
  id: string
  numero: number | null
  opcao_id: string | null
  aprovado_em: string
  liberado_em: string | null
  prazo: string | null
  prazo_cliente: string | null
  atualizado_em: string
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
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
    orcamento_opcoes:
      | {
          id: string
          orcamento_itens: {
            servico: ServicoItem
            ordem: number
            idioma_origem: string | null
            orcamento_item_destinos: { idioma: string | null }[] | null
          }[]
        }[]
      | null
  }
  baixas_sem_nota: LinhaDaBaixa[]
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
  /** Prazo de entrega do job (`jobs.prazo`). */
  prazoDeEntrega: DataISO | null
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
  /** Serviços dos itens da opção aprovada, na ordem do orçamento, sem repetir. */
  /** Nomes como no resto do sistema ("Versão Juramentada"), sem repetir. */
  servicos: string[]
  orcamentoId: string
  orcamentoNumero: number | null
  numeroLegado: string | null
  condicaoPagamento: string | null
  condicaoDias: number | null
  formaPagamento: string | null
  /** Invoice de empresa de fora não tem imposto (`impostoDoJob`, T-168). */
  documentoFiscal: 'nf' | 'invoice' | 'sem'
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
  /** Baixa sem nota em vigor (T-168): o job está "Pago sem nota". */
  baixaSemNota: boolean
}

/**
 * Baixa sem nota do job (T-168), em vigor ou estornada, com quem e quando. `criadoPor`/`estornadoPor` são ids de
 * `pessoas` (a tela mostra o nome).
 */
export interface BaixaSemNotaLida {
  id: string
  /** O recebimento que a baixa gravou com o saldo; nulo = o job já estava pago e só recebeu a marca. */
  recebimentoId: string | null
  /** Observação de quem deu a baixa; nula = sem. */
  motivo: string | null
  criadoPor: string
  criadoEm: string
  estornadoEm: string | null
  estornadoPor: string | null
  motivoEstorno: string | null
}

export interface FinanceiroDoJobLido {
  job: JobParaOFinanceiro
  /** Recebimentos (com os estornados), nota em vigor e notas por parcela, como as listas do financeiro as leem. */
  financeiro: FinanceiroDoJob
  /** Arquivo PDF de cada nota em vigor. */
  arquivosDasNotas: ArquivoDaNota[]
  /** Baixas sem nota do job (T-168), da mais recente para a mais antiga; no máximo uma em vigor. */
  baixas: BaixaSemNotaLida[]
}

function dataOuNula(texto: string | null): DataISO | null {
  return texto === null ? null : (texto as DataISO)
}

function servicosDaOpcao(opcoes: LinhaDoJob['orcamentos']['orcamento_opcoes'], opcaoId: string | null): string[] {
  const itens = (opcoes ?? []).find((o) => o.id === opcaoId)?.orcamento_itens ?? []
  const nomes = [...itens]
    .sort((a, b) => a.ordem - b.ordem)
    .map((i) =>
      rotuloBaseDoServico({
        servico: i.servico,
        idiomaOrigem: i.idioma_origem,
        destinos: (i.orcamento_item_destinos ?? []) as Parameters<typeof rotuloBaseDoServico>[0]['destinos'],
      }),
    )
  return [...new Set(nomes)]
}

function jobDoBanco(l: LinhaDoJob, parcelas: ParcelaGravadaLida[]): JobParaOFinanceiro {
  const o = l.orcamentos
  return {
    id: l.id,
    numero: l.numero,
    ativo: l.cancelado_em === null && l.aprovacao_desfeita_em === null,
    aprovadoEm: l.aprovado_em,
    liberadoEm: l.liberado_em === null ? null : dataDeInstante(l.liberado_em),
    prazoDeEntrega: dataOuNula(l.prazo),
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
    servicos: servicosDaOpcao(o.orcamento_opcoes, l.opcao_id),
    orcamentoId: o.id,
    orcamentoNumero: o.numero,
    numeroLegado: o.numero_legado,
    condicaoPagamento: l.condicao_pagamento,
    condicaoDias: l.condicao_dias === null ? null : Number(l.condicao_dias),
    formaPagamento: l.forma_pagamento,
    documentoFiscal: l.documento_fiscal === 'sem' || l.documento_fiscal === 'invoice' ? l.documento_fiscal : 'nf',
    previsaoManual: dataOuNula(l.previsao_recebimento),
    pedidoCompra: l.pedido_compra,
    faturamentoMensal: l.faturamento_mensal,
    obsFaturamento: o.obs_faturamento,
    comprovantePath: l.comprovante_path,
    baseDoJob: l.vencimento_base,
    baseDoCliente: o.clientes?.vencimento_base ?? null,
    parcelasGravadas: parcelas,
    versaoDaCobranca: versaoDaCobranca(l.vencimento_base, parcelas),
    baixaSemNota: baixaEmVigor(l.baixas_sem_nota),
  }
}

function baixasDoBanco(linhas: readonly LinhaDaBaixa[] | null | undefined): BaixaSemNotaLida[] {
  return [...(linhas ?? [])]
    .sort((a, b) => b.criado_em.localeCompare(a.criado_em))
    .map((b) => ({
      id: b.id,
      recebimentoId: b.recebimento_id,
      motivo: b.motivo,
      criadoPor: b.criado_por,
      criadoEm: b.criado_em,
      estornadoEm: b.estornado_em,
      estornadoPor: b.estornado_por,
      motivoEstorno: b.motivo_estorno,
    }))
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
  return {
    job: jobDoBanco(linha, parcelas),
    financeiro,
    arquivosDasNotas,
    baixas: baixasDoBanco(linha.baixas_sem_nota),
  }
}

/** Lê o financeiro do job ao abrir a janela. Sempre relido agora (a versão da cobrança tem de ser a do banco). */
export function useFinanceiroDoJob(jobId: string | null) {
  return useQuery({
    enabled: jobId !== null,
    queryKey: chaveDoFinanceiroDoJob(jobId ?? ''),
    staleTime: 0,
    gcTime: 0,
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

// ---------------------------------------------------------------------------
// Custos com fornecedores (só coordenação e financeiro: a consulta nem é feita para o comercial)

export const chaveDosCustosDoFinanceiro = (jobId: string) => ['jobs', 'financeiro-do-job-custos', jobId] as const

export interface CustosParaOFinanceiro {
  /** Linhas de `custos` do job, com o dia do pagamento em vigor (estornado não conta). */
  gravados: CustoGravadoComPagamento[]
  /** Regras de cobrança ativas dos fornecedores das partes. */
  regras: Map<string, RegraCobranca[]>
  /** "Quando pagar" do cadastro de cada fornecedor lido. */
  quandoPagar: Map<string, QuandoPagar>
  /** Quando o consultor marcou que o cliente aprovou, por parte (id da parte → instante; T-169 C). */
  aprovacoes: Map<string, string>
  /** Quanto cada parte já tem adiantado (T-198). */
  adiantados: Map<string, Centavos>
}

interface LinhaDoCustoComPagamento {
  parte_id: string | null
  destino_id: string | null
  profissional_id: string | null
  fornecedor_id: string
  valor_manual: string | number | null
  valor_final: string | number
  moeda: string
  pagamento_id: string | null
  pagamentos_fornecedores: { estornado_em: string | null; data: string } | null
}

function valorDoCusto(v: string | number, moeda: string) {
  const centavos = deNumericBanco(v, 2)
  if (centavos === null) throw new Error('Não foi possível ler o valor de um custo.')
  return { centavos, moeda: moedaDoBanco(moeda) }
}

async function lerCustosComPagamento(jobId: string): Promise<CustoGravadoComPagamento[]> {
  const { data, error } = await supabase
    .from('custos')
    .select(
      'parte_id, destino_id, profissional_id, fornecedor_id, valor_manual, valor_final, moeda, pagamento_id, pagamentos_fornecedores(estornado_em, data)',
    )
    .eq('job_id', jobId)
  if (error) throw error
  return (data as unknown as LinhaDoCustoComPagamento[]).map((c) => {
    const pago = c.pagamento_id !== null && c.pagamentos_fornecedores?.estornado_em === null
    return {
      parteId: c.parte_id,
      destinoId: c.destino_id,
      profissionalId: c.profissional_id,
      fornecedorId: c.fornecedor_id,
      valorManual: c.valor_manual === null ? null : valorDoCusto(c.valor_manual, c.moeda),
      valorFinal: valorDoCusto(c.valor_final, c.moeda),
      pago,
      pagoEm: pago ? (c.pagamentos_fornecedores?.data as DataISO) : null,
    }
  })
}

async function lerQuandoPagar(fornecedores: readonly string[]): Promise<Map<string, QuandoPagar>> {
  const mapa = new Map<string, QuandoPagar>()
  if (fornecedores.length === 0) return mapa
  const { data, error } = await supabase
    .from('externos')
    .select('pessoa_id, pagamento_modo, pagamento_dias')
    .in('pessoa_id', [...fornecedores])
  if (error) throw error
  for (const e of data) mapa.set(e.pessoa_id, { modo: e.pagamento_modo as ModoPagamento, dias: e.pagamento_dias })
  return mapa
}

/**
 * O que o custo do job precisa do banco para a janela do financeiro: as linhas gravadas (com o dia do pagamento), as
 * regras de cobrança dos fornecedores das partes e o "quando pagar" de cada fornecedor. Sempre lido agora.
 * `fornecedores`: executores externos das partes e fornecedores das cotações do orçamento aprovado.
 */
export function useCustosParaOFinanceiro(jobId: string, fornecedores: readonly string[], habilitado: boolean) {
  const ids = [...new Set(fornecedores)].sort()
  return useQuery({
    enabled: habilitado,
    queryKey: [...chaveDosCustosDoFinanceiro(jobId), ids],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<CustosParaOFinanceiro> => {
      const gravados = await lerCustosComPagamento(jobId)
      const todos = [...new Set([...ids, ...gravados.map((g) => g.fornecedorId)])]
      const [regras, quandoPagar, aprovacoes, adiantados] = await Promise.all([
        lerRegras(ids),
        lerQuandoPagar(todos),
        lerAprovacoesDoPagamento(),
        lerAdiantados(jobId),
      ])
      return {
        gravados,
        regras,
        quandoPagar,
        adiantados,
        aprovacoes: new Map([...aprovacoes].map(([parteId, a]) => [parteId, a.aprovadaEm])),
      }
    },
  })
}

// ---------------------------------------------------------------------------
// Gravar (funções do banco da parte B)

// Os tipos gerados do banco tratam todo argumento sem valor padrão como obrigatório, mas estas funções aceitam nulo
// ("vazio grava nulo", `salvar_financeiro_job`; "base nula = segue o cliente", `salvar_cobranca_job`).
const aceitaNulo = <T>(valor: T | null): T => valor as T

export interface JobGravado {
  /** O `jobs.atualizado_em` depois de gravar: a próxima gravação da mesma janela manda este. */
  atualizadoEm: string
}

/**
 * Grava o financeiro do job (estado completo, `salvar_financeiro_job`). `atualizadoEmEsperado`: o `jobs.atualizado_em` que
 * a janela leu; outra pessoa ter gravado antes recusa com "Este job foi alterado por outra pessoa". Previsão manual,
 * pedido, nota individual/mensal, informações para o financeiro e comprovante vão juntos (o imposto não é do job:
 * `salvar_imposto_padrao`, T-168).
 */
export async function salvarFinanceiroDoJob(
  jobId: string,
  dados: DadosParaGravar,
  atualizadoEmEsperado: string,
): Promise<JobGravado> {
  const { data, error } = await supabase.rpc('salvar_financeiro_job', {
    p_job_id: jobId,
    p_previsao_recebimento: aceitaNulo(dados.previsaoRecebimento),
    p_pedido_compra: aceitaNulo(dados.pedidoCompra),
    p_faturamento_mensal: aceitaNulo(dados.faturamentoMensal),
    p_obs_faturamento: aceitaNulo(dados.obsFaturamento),
    p_comprovante_path: aceitaNulo(dados.comprovantePath),
    p_atualizado_em_esperado: atualizadoEmEsperado,
  })
  if (error) throw erroDaFuncao(error)
  const atualizadoEm = (data as { atualizado_em?: string } | null)?.atualizado_em
  if (!atualizadoEm) throw new Error('O financeiro foi salvo, mas o banco não devolveu a versão. Atualize a tela.')
  return { atualizadoEm }
}

/**
 * Grava a cobrança do job (`salvar_cobranca_job`): a base do vencimento (nula = segue o cliente) e as parcelas (lista
 * vazia = o padrão da condição). `versaoEsperada`: a versão que a janela leu ao abrir (`versaoDaCobranca`). Devolve a
 * versão nova (a próxima gravação da mesma janela a manda).
 */
export async function salvarCobrancaDoJob(
  jobId: string,
  base: BaseVencimento | null,
  parcelas: readonly Parcela[],
  versaoEsperada: string,
): Promise<string> {
  const { data, error } = await supabase.rpc('salvar_cobranca_job', {
    p_job_id: jobId,
    p_vencimento_base: aceitaNulo(base),
    p_parcelas: parcelas.map((p) => ({ dias: p.dias, valor: paraNumericBanco(p.valor, 2) })),
    p_versao_esperada: versaoEsperada,
  })
  if (error) throw erroDaFuncao(error)
  const versao = (data as { versao?: string } | null)?.versao
  if (!versao) throw new Error('A cobrança foi salva, mas o banco não devolveu a versão. Atualize a tela.')
  return versao
}

/** As "informações para o financeiro" como estão no banco agora (a janela confere antes de gravar a observação). */
export async function lerObsFaturamento(orcamentoId: string): Promise<string | null> {
  const { data, error } = await supabase.from('orcamentos').select('obs_faturamento').eq('id', orcamentoId).single()
  if (error) throw error
  return data.obs_faturamento
}

/** Envia o comprovante ao bucket privado `comprovantes-recebimento` (objeto novo; ninguém troca nem apaga). */
export async function enviarComprovante(arquivo: File, chave: string): Promise<void> {
  const { error } = await supabase.storage
    .from('comprovantes-recebimento')
    .upload(chave, arquivo, { contentType: arquivo.type || undefined, upsert: false })
  if (error) {
    registrarErro(error, 'gravacao')
    const traduzido = new Error(
      error.message === MENSAGEM_VER_COMO
        ? MENSAGEM_VER_COMO
        : ehTempoEsgotado(error)
          ? MENSAGEM_TEMPO_ESGOTADO
          : 'Não foi possível enviar o comprovante. Tente de novo.',
    )
    jaRegistrado(traduzido)
    throw traduzido
  }
}
