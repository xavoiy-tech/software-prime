import type { PostgrestError } from '@supabase/supabase-js'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { baixaEmVigor, type LinhaBaixaSemNota } from '@/domain/baixaSemNota'
import { type DataISO, dataDeInstante } from '@/domain/diasUteis'
import { deNumericBanco, moedaDoBanco } from '@/domain/dinheiro'
import { semEmissaoDeNota } from '@/domain/financeiro'
import {
  type LinhaNota,
  type LinhaParcela,
  type LinhaRecebimento,
  type LinhaVinculoNota,
  type NotaComParcela,
  type NotaDoJob,
  notaDoJob,
  notasDoJob,
  parcelasGravadas,
} from '@/domain/financeiro-leitura'
import { aDevolverDoJob, type JobCanceladoParaAListar, listaADevolver } from '@/domain/job/cancelamento'
import { identificacaoPedido } from '@/domain/numeracao'
import { type BaseVencimento, baseDoVencimento, type Parcela } from '@/domain/parcelas'
import {
  condicaoDoJob,
  type EntradaJobDoReceber,
  type PagoParaLer,
  pagosQueFicamDeFora,
  semNotaAPedirNaLeitura,
} from '@/domain/recebimentos'
import { useCondicoesPagamento } from './clientes'
import { dadosDoJobParaOFluxo } from './fluxoPrevisto'
import { type LinhaStandBy, SELECAO_STANDBY } from './jobs'
import { supabase } from './supabase'

// Leitura do financeiro do cliente (T-87, parte B): recebimentos e notas em vigor por job, e os jobs ativos com o que as
// listas da aba Financeiro e o Arquivo precisam. Só leitura; a permissão é a RLS (coordenação, comercial e financeiro).
// Nenhuma regra fica aqui: saldo, situação, filtros e a montagem segura por job estão em src/domain/.
//
// O RECEBIDO É DO JOB, não da nota: lê-se `recebimentos` por `job_id`. O pagamento ligado a uma nota estornada não passa
// para a nota nova (T-86, revisão da parte B), então contar pela nota deixaria a nota nova com R$ 0 recebido.
//
// Parcelas (T-83 B3): lê `job_parcelas` do job (as vigentes valem; as substituídas só dão o número da parcela de uma
// nota), `documento_fiscal_jobs.parcela_id` e a base do vencimento do job e do cliente.

const PAGINA = 1000
const LOTE_DE_IDS = 100
const PAGINA_DE_JOBS = 100

type Pagina<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>

/** Lê todas as linhas de uma consulta, em páginas (o servidor devolve no máximo 1000 por vez). A consulta precisa ordenar. */
async function todasAsLinhas<T>(consulta: (de: number, ate: number) => Pagina<T>): Promise<T[]> {
  const todas: T[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1)
    if (error) throw error
    todas.push(...(data ?? []))
    if ((data ?? []).length < PAGINA) return todas
  }
}

function emLotes<T>(itens: readonly T[], tamanho = LOTE_DE_IDS): T[][] {
  const lotes: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) lotes.push(itens.slice(i, i + tamanho))
  return lotes
}

/** Linha de `recebimentos` como o financeiro a lê (as estornadas vêm, com `estornado_em`; as regras as ignoram). */
export interface RecebimentoLido extends LinhaRecebimento {
  job_id: string
  data: DataISO
  forma_pagamento: string
  documento_fiscal_id: string | null
  motivo_estorno: string | null
  criado_em: string
}

export interface FinanceiroDoJob {
  /** Todos os recebimentos do job, da data mais recente para a mais antiga (inclui os estornados). */
  recebimentos: RecebimentoLido[]
  /** Nota ou invoice em vigor do job (a mais recente); nulo = sem nota. */
  nota: NotaDoJob | null
  /** Todas as notas em vigor do job, com a parcela de cada uma (nulo = nota única), da mais antiga para a mais nova. */
  notas: NotaComParcela[]
  /** Parcelas gravadas no job (vigentes); nulo = valem as da condição. */
  parcelas: Parcela[] | null
}

const COLUNAS_DO_RECEBIMENTO =
  'id, job_id, valor, moeda, data, forma_pagamento, documento_fiscal_id, estornado_em, motivo_estorno, criado_em'
const COLUNAS_DA_NOTA = 'id, tipo, numero, emissao, vencimento, valor, moeda, criado_em, estornado_em'
const COLUNAS_DA_PARCELA = 'id, job_id, numero, dias, valor, moeda, substituida_em'

/**
 * Recebimentos e nota em vigor de cada job dado. Todo job pedido volta no mapa, mesmo sem nada (recebimentos vazios,
 * sem nota). Os recebimentos vêm por `job_id`, nunca pela nota.
 */
export async function lerFinanceiroDosJobs(jobIds: readonly string[]): Promise<Map<string, FinanceiroDoJob>> {
  const porJob = new Map<string, FinanceiroDoJob>()
  for (const id of jobIds) porJob.set(id, { recebimentos: [], nota: null, notas: [], parcelas: null })

  for (const lote of emLotes([...new Set(jobIds)])) {
    const recebimentos = await todasAsLinhas<RecebimentoLido>(
      (de, ate) =>
        supabase
          .from('recebimentos')
          .select(COLUNAS_DO_RECEBIMENTO)
          .in('job_id', lote)
          .order('id')
          .range(de, ate) as unknown as Pagina<RecebimentoLido>,
    )
    for (const r of recebimentos) porJob.get(r.job_id)?.recebimentos.push(r)

    const vinculos = await todasAsLinhas<LinhaVinculoNota>(
      (de, ate) =>
        supabase
          .from('documento_fiscal_jobs')
          .select('documento_fiscal_id, job_id, parcela_id')
          .in('job_id', lote)
          .order('id')
          .range(de, ate) as unknown as Pagina<LinhaVinculoNota>,
    )
    const idsDasNotas = [...new Set(vinculos.map((v) => v.documento_fiscal_id))]
    const notas: LinhaNota[] = []
    for (const loteDeNotas of emLotes(idsDasNotas)) {
      const { data, error } = await supabase
        .from('documentos_fiscais')
        .select(COLUNAS_DA_NOTA)
        .in('id', loteDeNotas)
        .is('estornado_em', null)
      if (error) throw error
      notas.push(...(data as unknown as LinhaNota[]))
    }
    const parcelas = await todasAsLinhas<LinhaParcela & { job_id: string }>(
      (de, ate) =>
        supabase
          .from('job_parcelas')
          .select(COLUNAS_DA_PARCELA)
          .in('job_id', lote)
          .order('id')
          .range(de, ate) as unknown as Pagina<LinhaParcela & { job_id: string }>,
    )
    for (const id of lote) {
      const atual = porJob.get(id)
      if (!atual) continue
      const doJob = vinculos.filter((v) => v.job_id === id)
      const parcelasDoJob = parcelas.filter((p) => p.job_id === id)
      atual.nota = notaDoJob(doJob, notas)
      atual.notas = notasDoJob(doJob, notas, parcelasDoJob)
      atual.parcelas = parcelasGravadas(parcelasDoJob)
    }
  }

  for (const f of porJob.values()) f.recebimentos.sort((a, b) => b.data.localeCompare(a.data))
  return porJob
}

// ---------------------------------------------------------------------------
// Jobs ativos para as listas do financeiro

// Valor, moeda, condição, documento fiscal e tipo do cliente vêm da cópia congelada na aprovação (como o Arquivo lê).
// A base do vencimento é a do job e, sem ela, a marca ATUAL do cadastro do cliente (P-02), não a da cópia.
// `orcamentos!jobs_orcamento_id_fkey`: o orçamento do job. Com `orcamentos.job_original_id` (T-120) há duas ligações
// entre as tabelas e o nome simples deixa de valer ("more than one relationship").
// T-92 B: `prazo`, `previsao_recebimento` e o stand by também chegam, para o fluxo previsto (sem tabela nova).
// T-168: as baixas sem nota do job (em vigor e estornadas), embutidas na mesma leitura, para a marca "Pago sem nota".
const SELECAO_JOB_FINANCEIRO =
  'id, numero, aprovado_em, liberado_em, prazo, previsao_recebimento, vencimento_base, pedido_compra, faturamento_mensal, ' +
  'valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, ' +
  'condicao_pagamento:orcamento_aprovado->orcamento->>condicao_pagamento, ' +
  'condicao_dias:orcamento_aprovado->orcamento->>condicao_dias, ' +
  'documento_fiscal:orcamento_aprovado->orcamento->>documento_fiscal, ' +
  'cliente_tipo:orcamento_aprovado->cliente->>tipo, ' +
  'orcamentos!jobs_orcamento_id_fkey(cliente_id, numero, numero_legado, clientes(vencimento_base)), ' +
  'baixas_sem_nota(estornado_em), ' +
  SELECAO_STANDBY

interface LinhaDoJobFinanceiro {
  id: string
  numero: number | null
  aprovado_em: string
  liberado_em: string | null
  /** `jobs.prazo` (AAAA-MM-DD): o prazo de entrega, de onde se conta a previsão do job em produção. */
  prazo: string | null
  /** `jobs.previsao_recebimento` (AAAA-MM-DD): a previsão informada à mão (T-49). */
  previsao_recebimento: string | null
  vencimento_base: BaseVencimento | null
  pedido_compra: string | null
  /** `jobs.faturamento_mensal`: verdadeiro = cliente mensal, falso = nota individual, nulo = o que a condição diz (P-30). */
  faturamento_mensal: boolean | null
  valor: string | null
  moeda: string | null
  condicao_pagamento: string | null
  condicao_dias: string | null
  documento_fiscal: string | null
  cliente_tipo: string | null
  orcamentos: {
    cliente_id: string | null
    numero: number | null
    numero_legado: string | null
    clientes: { vencimento_base: BaseVencimento } | null
  }
  standby_periodos: LinhaStandBy[]
  /** `baixas_sem_nota` do job (T-168); a em vigor faz o job "Pago sem nota". */
  baixas_sem_nota: LinhaBaixaSemNota[]
}

/** O job como a lista o mostra, com o que a tela precisa para o rótulo (número do pedido, cliente) e o recebimento lido. */
export interface JobDoFinanceiro {
  entrada: EntradaJobDoReceber
  numero: number | null
  orcamentoNumero: number | null
  numeroLegado: string | null
  aprovadoEm: string
  /** Prazo de entrega do job (`jobs.prazo`); nulo = sem prazo. Só o fluxo previsto lê (T-92). */
  prazo: DataISO | null
  /** Previsão de recebimento informada à mão (`jobs.previsao_recebimento`); nulo = a automática. */
  previsaoManual: DataISO | null
  /** Há um período de stand by aberto (`situacaoDoStandBy`, a mesma leitura da lista de jobs). */
  emStandBy: boolean
  /** `jobs.pedido_compra`. */
  pedidoCompra: string | null
  /** Código da condição de pagamento congelada no orçamento do job. */
  condicaoCodigo: string | null
  /** Recebimentos do job, com forma e estorno, para a janela do financeiro do job. */
  recebimentos: RecebimentoLido[]
  /** Nota em vigor, com número, emissão e vencimento. */
  nota: NotaDoJob | null
  /** Todas as notas em vigor do job, com a parcela de cada uma (nulo = nota única). */
  notas: NotaComParcela[]
}

/** As notas em vigor como as regras do financeiro as leem (`JobFinanceiro.notas`). */
export function notasEmVigor(financeiro: FinanceiroDoJob): NonNullable<EntradaJobDoReceber['notas']> {
  return financeiro.notas.map((n) => ({
    id: n.id,
    parcelaNumero: n.parcelaNumero,
    emissao: n.emissao as DataISO,
    vencimento: n.vencimento as DataISO | null,
  }))
}

interface JobBruto {
  linha: LinhaDoJobFinanceiro
  financeiro: FinanceiroDoJob
}

/**
 * Leitura leve para decidir quais jobs precisam ser lidos por inteiro (P-47): só duas colunas de cada recebimento em
 * vigor e o código do job de cada nota, em páginas de 1000 (e não 3 consultas a cada 100 jobs). Recebimento fora do
 * real ou ilegível deixa o job como "a ler": o erro aparece nele, na tela, e não some em silêncio.
 */
async function leituraLeveDosPagos(jobs: readonly LinhaDoJobFinanceiro[]): Promise<PagoParaLer[]> {
  const recebimentos = await todasAsLinhas<{ job_id: string; valor: string | number; moeda: string; data: DataISO }>(
    (de, ate) =>
      supabase
        .from('recebimentos')
        .select('job_id, valor, moeda, data')
        .is('estornado_em', null)
        .order('id')
        .range(de, ate) as unknown as Pagina<{ job_id: string; valor: string | number; moeda: string; data: DataISO }>,
  )
  const recebido = new Map<string, { centavos: number; ultima: DataISO | null; ilegivel: boolean }>()
  for (const r of recebimentos) {
    const atual = recebido.get(r.job_id) ?? { centavos: 0, ultima: null, ilegivel: false }
    recebido.set(r.job_id, atual)
    try {
      moedaDoBanco(r.moeda)
      atual.centavos += deNumericBanco(r.valor, 2) ?? 0
    } catch {
      atual.ilegivel = true
    }
    if (atual.ultima === null || r.data > atual.ultima) atual.ultima = r.data
  }
  // Só as notas em vigor: a ligação de uma nota estornada continua na tabela, mas o job volta a pedir nota.
  const vinculos = await todasAsLinhas<{ job_id: string; parcela_id: string | null }>(
    (de, ate) =>
      supabase
        .from('documento_fiscal_jobs')
        .select('job_id, parcela_id, documentos_fiscais!inner(estornado_em)')
        .is('documentos_fiscais.estornado_em', null)
        .order('id')
        .range(de, ate) as unknown as Pagina<{ job_id: string; parcela_id: string | null }>,
  )
  const notasDoJobNaLeitura = new Map<string, { parcelaId: string | null }[]>()
  for (const v of vinculos) {
    const lista = notasDoJobNaLeitura.get(v.job_id) ?? []
    lista.push({ parcelaId: v.parcela_id })
    notasDoJobNaLeitura.set(v.job_id, lista)
  }
  return jobs.flatMap((l): PagoParaLer[] => {
    const total = deNumericBanco(l.valor, 2)
    const feito = recebido.get(l.id)
    if (total === null || !feito || feito.ilegivel) return []
    return [
      {
        id: l.id,
        totalCentavos: total,
        recebidoCentavos: feito.centavos,
        ultimoRecebimentoEm: feito.ultima,
        semNotaAPedir: semNotaAPedirNaLeitura({
          semEmissao: semEmissaoDeNota({
            clientePessoaFisica: l.cliente_tipo === 'pf',
            documentoFiscal:
              l.documento_fiscal === 'sem' || l.documento_fiscal === 'invoice' ? l.documento_fiscal : 'nf',
            baixaSemNota: baixaEmVigor(l.baixas_sem_nota),
          }),
          notasEmVigor: notasDoJobNaLeitura.get(l.id) ?? [],
        }),
      },
    ]
  })
}

/**
 * Jobs aprovados e ativos (sem cancelamento nem aprovação desfeita) com valor gravado, e o recebimento e a nota de cada
 * um. Job sem valor na cópia congelada fica de fora (não há o que cobrar). Sob a chave `jobs`: registrar, estornar ou
 * emitir nota em qualquer tela relê.
 */
export function useJobsDoFinanceiro() {
  const brutos = useQuery({
    queryKey: ['jobs', 'financeiro'],
    // Sempre fresca (T-151): o saldo desta lista é o que a janela "Registrar pagamento" sugere; lista velha levaria a
    // registrar o mesmo recebimento duas vezes. Relê ao abrir a tela e ao voltar para a aba.
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<JobBruto[]> => {
      const linhas: LinhaDoJobFinanceiro[] = []
      for (let de = 0; ; de += PAGINA_DE_JOBS) {
        const { data, error } = await supabase
          .from('jobs')
          .select(SELECAO_JOB_FINANCEIRO)
          .is('aprovacao_desfeita_em', null)
          .is('cancelado_em', null)
          .order('id')
          .range(de, de + PAGINA_DE_JOBS - 1)
        if (error) throw error
        linhas.push(...(data as unknown as LinhaDoJobFinanceiro[]))
        if (data.length < PAGINA_DE_JOBS) break
      }
      const comValor = linhas.filter((l) => l.valor !== null && l.moeda !== null)
      for (const l of comValor) moedaDoBanco(l.moeda) // fora do real: erro claro, nunca R$ em silêncio
      // Provisório P-47: os pagos antigos que "Pagos" não mostraria não são lidos por inteiro (histórico grande).
      const fora = pagosQueFicamDeFora(await leituraLeveDosPagos(comValor))
      const lidos = comValor.filter((l) => !fora.has(l.id))
      const financeiro = await lerFinanceiroDosJobs(lidos.map((l) => l.id))
      return lidos.map((linha) => ({ linha, financeiro: financeiro.get(linha.id) as FinanceiroDoJob }))
    },
  })
  const condicoes = useCondicoesPagamento()

  const jobs = useMemo((): JobDoFinanceiro[] | undefined => {
    if (!brutos.data || !condicoes.data) return undefined
    const porCodigo = new Map(condicoes.data.map((c) => [c.codigo, c]))
    return brutos.data.flatMap(({ linha: l, financeiro }): JobDoFinanceiro[] => {
      const moeda = l.moeda === null ? null : moedaDoBanco(l.moeda)
      const clienteId = l.orcamentos.cliente_id
      const valor = deNumericBanco(l.valor, 2)
      if (moeda === null || valor === null || clienteId === null) return []
      return [
        {
          entrada: {
            id: l.id,
            clienteId,
            notaId: financeiro.nota?.id ?? null,
            ativo: true,
            total: { centavos: valor, moeda },
            condicao: condicaoDoJob(
              l.condicao_pagamento,
              l.condicao_dias === null ? null : Number(l.condicao_dias),
              porCodigo,
              l.faturamento_mensal,
            ),
            documentoFiscal:
              l.documento_fiscal === 'sem' || l.documento_fiscal === 'invoice' ? l.documento_fiscal : 'nf',
            clientePessoaFisica: l.cliente_tipo === 'pf',
            liberadoEm: l.liberado_em === null ? null : dataDeInstante(l.liberado_em),
            nota: financeiro.nota ? { vencimento: financeiro.nota.vencimento as DataISO | null } : null,
            notas: notasEmVigor(financeiro),
            parcelas: financeiro.parcelas,
            baseVencimento: baseDoVencimento(l.vencimento_base, l.orcamentos.clientes?.vencimento_base ?? null),
            baixaSemNota: baixaEmVigor(l.baixas_sem_nota),
            recebimentos: financeiro.recebimentos,
          },
          numero: l.numero,
          orcamentoNumero: l.orcamentos.numero,
          numeroLegado: l.orcamentos.numero_legado,
          aprovadoEm: l.aprovado_em,
          ...dadosDoJobParaOFluxo(l),
          pedidoCompra: l.pedido_compra,
          condicaoCodigo: l.condicao_pagamento,
          recebimentos: financeiro.recebimentos,
          nota: financeiro.nota,
          notas: financeiro.notas,
        },
      ]
    })
  }, [brutos.data, condicoes.data])

  return {
    jobs,
    isLoading: brutos.isLoading || condicoes.isLoading,
    /** Releitura em andamento (os dados antigos continuam na tela até chegarem os novos). */
    isFetching: brutos.isFetching || condicoes.isFetching,
    error: brutos.error ?? condicoes.error,
  }
}

// ---------------------------------------------------------------------------
// Jobs cancelados que já receberam dinheiro: "A devolver" (T-77 C2; muda o P-27 da T-83)

const SELECAO_JOB_CANCELADO =
  'id, numero, cancelado_em, orcamentos!jobs_orcamento_id_fkey(cliente_id, numero, numero_legado)'

interface LinhaDoJobCancelado {
  id: string
  numero: number | null
  cancelado_em: string
  orcamentos: { cliente_id: string | null; numero: number | null; numero_legado: string | null }
}

export interface JobADevolverLido extends JobCanceladoParaAListar {
  clienteId: string | null
}

export interface JobCanceladoComErro {
  id: string
  rotulo: string
  erro: string
}

/**
 * Os jobs cancelados (a aprovação não desfeita) com recebimento em vigor: o que fica "a devolver" ao cliente. É uma
 * leitura à parte, de propósito: `useJobsDoFinanceiro` segue sem trazer o cancelado, então ele não entra em "A receber",
 * "A faturar", margem, realizado nem previsão. A soma e a ordem são de `listaADevolver` (src/domain/job/cancelamento.ts).
 * Sob a chave `jobs`: estornar o recebimento (a devolução se registra assim) relê a lista.
 */
export function useJobsADevolver() {
  return useQuery({
    queryKey: ['jobs', 'financeiro-a-devolver'],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async (): Promise<{ jobs: JobADevolverLido[]; total: number; comErro: JobCanceladoComErro[] }> => {
      const linhas: LinhaDoJobCancelado[] = []
      for (let de = 0; ; de += PAGINA_DE_JOBS) {
        const { data, error } = await supabase
          .from('jobs')
          .select(SELECAO_JOB_CANCELADO)
          .is('aprovacao_desfeita_em', null)
          .not('cancelado_em', 'is', null)
          .order('id')
          .range(de, de + PAGINA_DE_JOBS - 1)
        if (error) throw error
        linhas.push(...(data as unknown as LinhaDoJobCancelado[]))
        if (data.length < PAGINA_DE_JOBS) break
      }
      const financeiro = await lerFinanceiroDosJobs(linhas.map((l) => l.id))
      const lidos: JobADevolverLido[] = []
      const comErro: JobCanceladoComErro[] = []
      for (const l of linhas) {
        const rotulo = identificacaoPedido(l.orcamentos.numero ?? l.orcamentos.numero_legado ?? '', l.numero)
        try {
          const recebimentos = (financeiro.get(l.id)?.recebimentos ?? []).map((r) => ({
            valor: { centavos: deNumericBanco(r.valor, 2) ?? 0, moeda: moedaDoBanco(r.moeda) },
            estornadoEm: r.estornado_em,
          }))
          lidos.push({
            id: l.id,
            rotulo,
            clienteId: l.orcamentos.cliente_id,
            canceladoEm: l.cancelado_em,
            aDevolver: aDevolverDoJob({ cancelado: true, recebimentos }),
          })
        } catch (e) {
          comErro.push({ id: l.id, rotulo, erro: e instanceof Error ? e.message : 'Valor ilegível.' })
        }
      }
      const lista = listaADevolver(lidos)
      return { jobs: lista.jobs, total: lista.total, comErro }
    },
  })
}

/**
 * Há nota emitida em vigor para o job? (T-181: o "Desfazer conclusão" da coordenação fica desligado com nota, mesmo
 * que o job tenha sido reaberto depois da liberação.) Sem a leitura (carregando ou falha) vale "não": o botão fica
 * ligado e o banco recusa com a frase dele. Sob a chave `jobs`: emitir ou estornar a nota relê.
 */
export function useNotaEmVigorDoJob(jobId: string, habilitado: boolean): boolean {
  const consulta = useQuery({
    enabled: habilitado,
    queryKey: ['jobs', 'nota-em-vigor', jobId],
    queryFn: async () => (await lerFinanceiroDosJobs([jobId])).get(jobId)?.nota != null,
  })
  return consulta.data === true
}
