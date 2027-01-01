/**
 * Contas a pagar a fornecedores: das leituras dos jobs ao que a tela escreve (T-89, parte C). Funções puras, sem banco e
 * sem tela. As regras estão em `contasAPagar.ts` (itens, grupos, indicadores, custo por job) e `custos.ts` (custo de cada
 * parte); aqui só se monta a lista de trabalhos de todos os jobs e se separa o que cada filtro mostra.
 *
 * Tudo em reais (T-140). Regras provisórias, cada uma num ponto só (mudar a decisão = mudar aqui e no teste):
 * - `QUANDO_PAGAR_PADRAO` (em `pagamentoFornecedor.ts`): fornecedor externo sem "quando pagar" cadastrado vence em 30 dias.
 * - P-33: o "Custo por job" soma também o custo previsto das partes ainda abertas (como o protótipo).
 * - P-37: com custo "a informar" no job, a coluna "% custo" mostra "—" e o aviso (nunca 0%).
 * - Pagamento a um fornecedor: só a data (P-36); o valor de cada serviço é o que o domínio calculou ou o informado.
 */

import {
  agruparAdiantados,
  agruparAPagar,
  aguardandoAprovacao,
  type CustoPago,
  custoPorJob,
  type GrupoAdiantado,
  type GrupoAPagar,
  type IndicadoresAPagar,
  type ItemAdiantado,
  type ItemAPagar,
  indicadoresAPagar,
  itensAPagar,
  LIMITE_DE_JOBS,
  type OrigemAPagar,
  previstosEmProducao,
  semValorCalculado,
  totalQueFalta,
} from './contasAPagar'
import type { Custo } from './custos'
import { type Calendario, type DataISO, dataDeInstante, somarDias } from './diasUteis'
import { type Centavos, somarValores, type Valor } from './dinheiro'
import { somaEmReais } from './financeiro'
import { type CustoNaTela, custosDoJob, type EntradaDosCustos, type OrigemDaGravacao } from './job/custosDoJob'
import { aprovadoEmDaParte, type PagamentoFornecedor, QUANDO_PAGAR_PADRAO } from './pagamentoFornecedor'
import { textoDoPercentual } from './resumoFinanceiro'

/**
 * Provisório (revisão do PR #155, I1): a tela lê, além dos jobs em produção, só os liberados no último ano. Job liberado há
 * mais tempo e ainda sem pagar ao fornecedor não aparece até esta regra mudar (ou até haver leitura só do que tem custo
 * a pagar).
 */
export const DIAS_DOS_LIBERADOS_NO_PAGAR = 365

/** O dia (AAAA-MM-DD) em que começa a janela dos liberados lidos pela tela. */
export function inicioDosLiberadosNoPagar(hoje: DataISO): DataISO {
  return somarDias(hoje, -DIAS_DOS_LIBERADOS_NO_PAGAR)
}

/** O nome do bloco do pagamento antes de o serviço terminar (T-198). */
export const TITULO_DO_ADIANTADO = 'Adiantado (antes do trabalho)'

/** O que o bloco "Aguardando aprovação do cliente" diz ao financeiro (T-169 C). */
export const TEXTO_AGUARDANDO_APROVACAO = 'O consultor marca no job quando o cliente aprovar.'

export const MSG_JOB_ILEGIVEL = 'Não foi possível ler este job. Avise a coordenação.'

/** Um job lido, com o que o custo dos fornecedores precisa (a leitura monta `entrada`, `custosDoJob` a usa). */
export interface JobParaAPagar {
  id: string
  numero: number
  /** "21465_34395". */
  rotulo: string
  /** Aprovado e não cancelado. */
  ativo: boolean
  liberado: boolean
  /** Valor do job em reais; nulo = a cópia aprovada não tem valor. */
  total: Valor | null
  /** Instante em que o job foi marcado como "Realizado"; nulo = ainda não. */
  prontoEm: string | null
  /**
   * Quando o consultor marcou que o cliente aprovou, por parte (id da parte → instante). Só vale para tradutor "mediante
   * aprovação" (T-169 C); ausente = ninguém marcou.
   */
  aprovacoes?: ReadonlyMap<string, string>
  /**
   * A versão de cada parte como foi lida (id da parte → `versao` de `partes_externas_dos_jobs`): volta ao pagar, e o banco
   * recusa se o serviço foi dividido ou mudou depois da leitura (T-198).
   */
  versoes?: ReadonlyMap<string, string>
  entrada: Omit<EntradaDosCustos, 'incluirEmProducao'>
}

/** Um trabalho de um job que pode gerar pagamento, com o que a tela escreve e o que a gravação precisa. */
export interface OrigemDoJob extends OrigemAPagar {
  /** Única entre todos os trabalhos. */
  chave: string
  jobId: string
  jobNumero: number
  jobRotulo: string
  /** "TRD", "REV"… (partes); nulo nos serviços sem etapa. */
  etapaCod: string | null
  /** O que a coluna "Processo" escreve: o código da etapa ou "Intérprete", "Apostilamento". */
  processo: string
  /** O idioma do pedido a que o trabalho pertence (`job_valores_pendentes`); nulo na etapa sem idioma e no intérprete. */
  destinoId: string | null
  /** De onde vem o custo: o que as funções do banco recebem. */
  gravacao: OrigemDaGravacao
  /** O custo como a janela do job o mostra (valor, origem e o campo para informar à mão). */
  naTela: CustoNaTela
  /** A versão da parte que esta tela leu; nula nos serviços sem etapa. */
  versao: string | null
}

export interface TrabalhosDoJob {
  origens: OrigemDoJob[]
  /** Todos os custos de fornecedor do job, em produção ou concluídos, pagos ou não. */
  custos: Custo[]
}

function chaveDe(gravacao: OrigemDaGravacao): string {
  if (gravacao.parteId !== undefined) return `parte:${gravacao.parteId}`
  if (gravacao.destinoId !== undefined) return `destino:${gravacao.destinoId}`
  return `profissional:${gravacao.profissionalId}`
}

/**
 * Os trabalhos do job que têm custo de fornecedor externo: cada parte (também a ainda aberta, para o "Previsto"), e o
 * intérprete ou apostilamento depois do "Realizado". `quandoPagarDe` dá o "quando pagar" do cadastro do fornecedor.
 */
export function trabalhosDoJob(
  job: JobParaAPagar,
  quandoPagarDe: (fornecedorId: string) => Pick<PagamentoFornecedor, 'modo' | 'dias'> | undefined,
): TrabalhosDoJob {
  const { fila } = job.entrada
  const custos = custosDoJob({ ...job.entrada, incluirEmProducao: true })
  const emProducao = job.ativo && !fila.liberado && !fila.cancelado
  const comum = { jobId: job.id, jobNumero: job.numero, jobRotulo: job.rotulo, jobEmProducao: emProducao }
  const quandoPagar = (fornecedorId: string | null) =>
    (fornecedorId === null ? undefined : quandoPagarDe(fornecedorId)) ?? QUANDO_PAGAR_PADRAO

  const origens: OrigemDoJob[] = []
  for (const etapa of fila.etapas) {
    if (etapa.removida) continue
    for (const p of etapa.partes) {
      const naTela = custos.partes.get(p.id)
      if (!naTela) continue
      const concluidaEm = p.concluidaEm ? dataDeInstante(p.concluidaEm) : null
      origens.push({
        ...comum,
        chave: chaveDe(naTela.origem),
        fornecedorId: p.executorId,
        quandoPagar: quandoPagar(p.executorId),
        concluidaEm,
        aprovadoEm: aprovadoEmDaParte({
          marcadaEm: job.aprovacoes?.get(p.id) ?? null,
          concluidaEm: p.concluidaEm ?? null,
          jobCancelado: fila.cancelado,
        }),
        custo: naTela.custo,
        adiantado: naTela.adiantado,
        versao: job.versoes?.get(p.id) ?? null,
        etapaCod: etapa.etapaCod,
        processo: etapa.etapaCod,
        destinoId: etapa.destinoId,
        gravacao: naTela.origem,
        naTela,
      })
    }
  }
  const realizadoEm = job.prontoEm ? dataDeInstante(job.prontoEm) : null
  for (const s of custos.servicos) {
    origens.push({
      ...comum,
      chave: chaveDe(s.origem),
      fornecedorId: s.fornecedorId,
      quandoPagar: quandoPagar(s.fornecedorId),
      concluidaEm: realizadoEm,
      // Intérprete e apostilamento não têm parte para o consultor marcar: vencem do dia do "Realizado" (T-169, P-5).
      aprovadoEm: realizadoEm,
      custo: s.custo,
      adiantado: s.adiantado,
      versao: null,
      etapaCod: null,
      processo: s.processo,
      destinoId: s.origem.destinoId ?? null,
      gravacao: s.origem,
      naTela: s,
    })
  }
  return { origens, custos: origens.map((o) => o.custo) }
}

/**
 * O valor deste serviço ainda é provisório (T-196, D8): o idioma tem valor do fornecedor a confirmar e o custo não vem de
 * outra conta (regra de cobrança, correção ou assinatura, que não dependem da cotação). Só avisa; não impede a baixa.
 */
export function valorAConfirmarNoPagar(
  origem: Pick<OrigemDoJob, 'destinoId'> & { custo: Custo },
  destinosAConfirmar: ReadonlySet<string>,
): boolean {
  if (origem.destinoId === null || !destinosAConfirmar.has(origem.destinoId)) return false
  const { custo } = origem
  return custo.tipo !== 'valor' || custo.origem === 'cotacao' || custo.origem === 'manual'
}

export type FiltroDoPagar = 'a-pagar' | 'pagos' | 'custo-por-job'

/** Os três filtros da seção, na ordem da tela (R3 a R8). */
export const FILTROS_DO_PAGAR: readonly { codigo: FiltroDoPagar; rotulo: string }[] = [
  { codigo: 'a-pagar', rotulo: 'A pagar' },
  { codigo: 'pagos', rotulo: 'Pagos' },
  { codigo: 'custo-por-job', rotulo: 'Custo por job' },
]

export const VAZIO_DO_PAGAR: Record<FiltroDoPagar, string> = {
  'a-pagar': 'Nada a pagar a fornecedores no momento.',
  pagos: 'Nenhum pagamento a fornecedor registrado.',
  'custo-por-job': 'Nenhum job ainda.',
}

// ---------------------------------------------------------------------------
// Custo por job

export type SituacaoDoJobNoCusto = 'Em produção' | 'Liberado'

export interface LinhaDoCustoPorJob {
  jobId: string
  rotulo: string
  numero: number
  situacao: SituacaoDoJobNoCusto
  /** Nulo = o job não tem valor gravado. */
  valorDoJob: Centavos | null
  /** Soma dos custos que já têm valor, inclusive o previsto das partes abertas (P-33). */
  custoExterno: Centavos
  /** Escala 2 (2500 = 25%); nulo quando o job não vale nada ou falta informar algum custo (P-37). */
  pct: number | null
  /** Quantos custos ainda não têm valor. */
  aInformar: number
}

export const AVISO_CUSTO_A_INFORMAR = 'falta informar o custo'

/** R8 e P-37. "% custo" em texto; com custo a informar ou sem valor do job, "—". */
export function textoDoPctDoCusto(linha: Pick<LinhaDoCustoPorJob, 'pct' | 'aInformar'>): string {
  return linha.aInformar > 0 ? '—' : textoDoPercentual(linha.pct)
}

/** Os jobs ativos, do número maior para o menor (R8). Job cancelado não entra. */
export function linhasDoCustoPorJob(
  jobs: readonly (JobParaAPagar & { custos: readonly Custo[] })[],
  limite = LIMITE_DE_JOBS,
): LinhaDoCustoPorJob[] {
  const ZERO: Valor = { centavos: 0, moeda: 'BRL' }
  const porId = new Map(jobs.map((j) => [j.id, j]))
  return custoPorJob(
    jobs.map((j) => ({
      id: j.id,
      numero: j.numero,
      ativo: j.ativo,
      total: j.total ?? ZERO,
      custos: j.custos.filter((c) => c.tipo !== 'nao_se_aplica'),
    })),
    limite,
  ).map((l) => {
    const job = porId.get(l.id) as JobParaAPagar
    const semValor = job.total === null
    return {
      jobId: job.id,
      rotulo: job.rotulo,
      numero: job.numero,
      situacao: job.liberado ? 'Liberado' : 'Em produção',
      valorDoJob: semValor ? null : l.valorDoJob,
      custoExterno: l.custoExterno,
      pct: semValor ? null : l.pct,
      aInformar: l.aInformar,
    }
  })
}

// ---------------------------------------------------------------------------
// A pagar

export interface ContasAPagar {
  /** Todos os trabalhos com custo de fornecedor, de todos os jobs. */
  origens: OrigemDoJob[]
  /** Grupos por fornecedor e vencimento, do mais antigo para o mais novo (R3). */
  grupos: GrupoAPagar<ItemAPagar<OrigemDoJob>>[]
  /** Concluídos sem valor calculado (R2). */
  semValor: ReturnType<typeof semValorCalculado<OrigemDoJob>>
  /** Concluídos de tradutor "mediante aprovação" à espera de o consultor marcar que o cliente aprovou (T-169 C). */
  aguardando: ReturnType<typeof aguardandoAprovacao<OrigemDoJob>>
  /** Soma dos valores de `aguardando`, em reais. */
  totalAguardando: Centavos
  /** Partes abertas de tradutor "adiantado", por fornecedor, sem vencimento, do job mais antigo ao mais novo (T-198). */
  adiantados: GrupoAdiantado<OrigemDoJob>[]
  /** Soma dos valores de `adiantados`, em reais (o que está a informar não soma). */
  totalAdiantado: Centavos
  indicadores: IndicadoresAPagar
  custoPorJob: LinhaDoCustoPorJob[]
  /** Jobs cujo custo não pôde ser calculado (dado estranho): ficam fora das listas e dos totais. */
  comProblema: { id: string; rotulo: string }[]
}

/** R1 a R5 e R8 sobre os jobs lidos. Um job com dado ruim não derruba a lista: vai para `comProblema`. */
export function montarContasAPagar({
  jobs,
  quandoPagarDe,
  hoje,
  calendario,
}: {
  jobs: readonly JobParaAPagar[]
  quandoPagarDe: (fornecedorId: string) => Pick<PagamentoFornecedor, 'modo' | 'dias'> | undefined
  hoje: DataISO
  calendario: Calendario
}): ContasAPagar {
  const comProblema: { id: string; rotulo: string }[] = []
  const doJob = jobs.flatMap((job) => {
    try {
      return [{ job, ...trabalhosDoJob(job, quandoPagarDe) }]
    } catch {
      comProblema.push({ id: job.id, rotulo: job.rotulo })
      return []
    }
  })
  const origens = doJob.flatMap((d) => d.origens)
  const itens = itensAPagar(origens, calendario)
  const semValor = semValorCalculado(origens).sort(
    (a, b) => a.concluidaEm.localeCompare(b.concluidaEm) || a.jobNumero - b.jobNumero,
  )
  const aguardando = aguardandoAprovacao(origens).sort(
    (a, b) => a.concluidaEm.localeCompare(b.concluidaEm) || a.jobNumero - b.jobNumero,
  )
  const grupoDoAdiantado = agruparAdiantados([...origens].sort((a, b) => a.jobNumero - b.jobNumero))
  return {
    origens,
    grupos: agruparAPagar(itens),
    adiantados: grupoDoAdiantado,
    totalAdiantado: somaEmReais(grupoDoAdiantado.map((g) => g.total)),
    semValor,
    aguardando,
    totalAguardando: totalQueFalta(aguardando),
    indicadores: indicadoresAPagar(itens, previstosEmProducao(origens), hoje),
    custoPorJob: linhasDoCustoPorJob(doJob.map((d) => ({ ...d.job, custos: d.custos }))),
    comProblema,
  }
}

// ---------------------------------------------------------------------------
// Dar baixa e estornar

/** Um serviço dentro do pagamento, no que as funções do banco esperam. */
export interface ServicoParaPagar {
  origem: OrigemDaGravacao
  /** O valor inteiro do serviço: o pagamento é dele menos `adiantado`. */
  centavos: Centavos
  /** O que esta tela leu como já adiantado: o banco recusa se mudou (T-198). */
  adiantado: Centavos
  /** A versão da parte que esta tela leu; nula nos serviços sem etapa. */
  versao: string | null
  /** Regra de cobrança que calculou o valor; nulo quando vem da cotação, do orçamento ou foi informado. */
  regraId: string | null
  /** Nulo no pagamento adiantado (T-198): o serviço ainda não terminou. */
  vencimento: DataISO | null
}

/** O que a janela "Pagamento a <fornecedor>" paga: um grupo de "A pagar" ou o do adiantado. */
export type GrupoParaPagar = GrupoAPagar<ItemAPagar<OrigemDoJob>> | GrupoAdiantado<OrigemDoJob>

/**
 * T-198. O grupo do adiantado só com os serviços marcados na janela (o financeiro registra só o que foi pago de fato), com
 * o total refeito.
 */
export function soOsServicos(
  grupo: GrupoAdiantado<OrigemDoJob>,
  marcados: ReadonlySet<string>,
): GrupoAdiantado<OrigemDoJob> {
  const itens = grupo.itens.filter((i) => marcados.has(i.chave))
  return {
    ...grupo,
    itens,
    total: somarValores(
      itens.map((i) => i.valor),
      'BRL',
    ),
  }
}

/** Os serviços do grupo, com o valor inteiro que o domínio calculou (ou o informado à mão) e o que já foi adiantado. */
export function servicosDoGrupo(grupo: GrupoParaPagar): ServicoParaPagar[] {
  return grupo.itens.map((i) => ({
    origem: i.gravacao,
    centavos: i.custo.tipo === 'valor' ? i.custo.valor.centavos : 0,
    adiantado: i.adiantado ?? 0,
    versao: i.versao,
    regraId: i.custo.tipo === 'valor' && i.custo.origem === 'regra' ? (i.custo.regraId ?? null) : null,
    vencimento: grupo.vencimento,
  }))
}

export const MSG_VALORES_MUDARAM = 'Os valores mudaram enquanto esta janela estava aberta. Confira e tente de novo.'

/**
 * T-198. Serviços, valores e adiantados do grupo num texto só: a janela aberta compara o que a pessoa viu com o que a
 * releitura trouxe, para ninguém pagar um valor que mudou sem perceber.
 */
export function valoresDoGrupo(grupo: GrupoParaPagar): string {
  return grupo.itens.map((i) => `${i.chave}=${i.valor.centavos}/${i.adiantado ?? 0}`).join(';')
}

/**
 * T-198. O serviço que pode receber só uma parte agora: o único do pagamento adiantado (com mais de um marcado, paga-se o
 * que falta de cada um). Nulo = o pagamento é sempre do que falta.
 */
export function servicoComValorAberto(grupo: GrupoParaPagar): ItemAdiantado<OrigemDoJob> | null {
  return grupo.vencimento === null && grupo.itens.length === 1 ? grupo.itens[0] : null
}

/** "1 processo", "3 processos". */
export function textoDeProcessos(quantos: number): string {
  return quantos === 1 ? '1 processo' : `${quantos} processos`
}

/** T-198. O processo na lista "Pagos": "TRD" ou, na parte paga antes, "TRD · adiantado". */
export function processoDoPago(processo: string, adiantamento: boolean): string {
  return adiantamento ? `${processo} · adiantado` : processo
}

export interface PagamentoFeito<C extends CustoPago & { pagamentoId: string; fornecedorId: string }> {
  pagamentoId: string
  fornecedorId: string
  data: DataISO
  /** A soma dos valores gravados. */
  total: Valor
  /** Todos os serviços do pagamento (o estorno é do pagamento inteiro). */
  custos: C[]
}

/** Os custos pagos reunidos por pagamento, do mais recente para o mais antigo. Estornado não vem. */
export function pagamentosDosCustos<C extends CustoPago & { pagamentoId: string; fornecedorId: string }>(
  custos: readonly C[],
): PagamentoFeito<C>[] {
  const porPagamento = new Map<string, C[]>()
  for (const c of custos) {
    if (c.estornadoEm !== null) continue
    const lista = porPagamento.get(c.pagamentoId)
    if (lista) lista.push(c)
    else porPagamento.set(c.pagamentoId, [c])
  }
  return [...porPagamento.values()]
    .map(
      (doPagamento): PagamentoFeito<C> => ({
        pagamentoId: doPagamento[0].pagamentoId,
        fornecedorId: doPagamento[0].fornecedorId,
        data: doPagamento[0].data,
        total: somarValores(
          doPagamento.map((c) => c.valor),
          'BRL',
        ),
        custos: doPagamento,
      }),
    )
    .sort((a, b) => b.data.localeCompare(a.data))
}
