/**
 * Contas a pagar a fornecedores (T-89, parte A). Funções puras, sem banco e sem tela.
 *
 * Regras: gestao/tarefas/T-89.md (R1 a R10, D3); docs/07 "Custos e fornecedores"; protótipo `aPagar` e `vForn`.
 * O custo de cada parte, intérprete ou destino vem pronto de `custos.ts` (T-85); aqui ele só é separado, agrupado
 * e somado. Moedas nunca se somam entre si (docs/12 §5 bug 2). A garantia é o banco (T-89, parte B).
 */

import { type LancamentoEmMoeda, lerCotacao, paraReais, somarEmReais } from './cambio'
import { type Custo, situacaoDoCusto } from './custos'
import { type Calendario, type DataISO, dataEhValida, validarData } from './diasUteis'
import { type Centavos, type Dezmilesimos, dividirArredondando, type Moeda, somarValores, type Valor } from './dinheiro'
import type { Perfil } from './equipe'
import { type Estornavel, somenteEmVigor } from './estorno'
import { type SomasPorMoeda, somarPorMoeda } from './financeiro'
import { type PagamentoFornecedor, vencimentoFornecedor } from './pagamentoFornecedor'

export const PERFIS_DO_A_PAGAR: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeVerAPagar(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DO_A_PAGAR.includes(perfil)
}

/**
 * Um trabalho que pode gerar pagamento: parte do job, intérprete ou destino de apostilamento.
 * Quem chama acrescenta o que a tela mostra (número do job, etapa, nome do fornecedor) e as funções devolvem junto.
 */
export interface OrigemAPagar {
  /** Executor externo; nulo = sem executor. */
  fornecedorId: string | null
  /** "Quando pagar" do cadastro do fornecedor. */
  quandoPagar: Pick<PagamentoFornecedor, 'modo' | 'dias'>
  /** Dia (de São Paulo) da conclusão da parte ou do "Realizado"; nulo = ainda não. */
  concluidaEm: DataISO | null
  /** Job aprovado e ainda não liberado: só ele entra no "Previsto". */
  jobEmProducao: boolean
  /** `custoDaParte` ou `custoDoRealizado`. */
  custo: Custo
}

/** Trabalho concluído, de um fornecedor. */
type Concluida<O extends OrigemAPagar> = O & { fornecedorId: string; concluidaEm: DataISO }

export type ItemAPagar<O extends OrigemAPagar = OrigemAPagar> = Concluida<O> & {
  valor: Valor
  vencimento: DataISO
}

const foiPago = (custo: Custo): boolean => custo.tipo === 'valor' && custo.origem === 'pago'

/** Concluído, de um fornecedor, na situação pedida. */
function estaConcluidaEm<O extends OrigemAPagar>(
  origem: O,
  situacao: 'a pagar' | 'a informar',
): origem is Concluida<O> {
  const { fornecedorId, concluidaEm, custo } = origem
  if (fornecedorId === null || concluidaEm === null) return false
  return situacaoDoCusto({ concluida: true, pago: foiPago(custo), custo }) === situacao
}

/** R1. Concluídos, sem pagamento em vigor e com valor diferente de zero, com o vencimento de cada um (R4). */
export function itensAPagar<O extends OrigemAPagar>(origens: readonly O[], cal: Calendario): ItemAPagar<O>[] {
  return origens.flatMap((origem): ItemAPagar<O>[] => {
    if (!estaConcluidaEm(origem, 'a pagar') || origem.custo.tipo !== 'valor') return []
    const { modo, dias } = origem.quandoPagar
    const vencimento = vencimentoFornecedor(origem.concluidaEm, modo, dias, cal)
    return [{ ...origem, valor: origem.custo.valor, vencimento }]
  })
}

/** R2. Os concluídos que ainda não têm valor: alguém precisa informar. */
export function semValorCalculado<O extends OrigemAPagar>(origens: readonly O[]): Concluida<O>[] {
  return origens.filter((origem): origem is Concluida<O> => estaConcluidaEm(origem, 'a informar'))
}

/** R5. Valores já calculados do que ainda está em produção (o que não tem valor não soma). */
export function previstosEmProducao(origens: readonly OrigemAPagar[]): Valor[] {
  return origens.flatMap(({ concluidaEm, jobEmProducao, custo }) => {
    if (concluidaEm !== null || !jobEmProducao || foiPago(custo) || custo.tipo !== 'valor') return []
    return custo.valor.centavos === 0 ? [] : [custo.valor]
  })
}

export interface GrupoAPagar<I extends ItemAPagar = ItemAPagar> {
  fornecedorId: string
  vencimento: DataISO
  moeda: Moeda
  itens: I[]
  total: Valor
}

/** R3. Um grupo por fornecedor, vencimento e moeda, do vencimento mais antigo para o mais novo. */
export function agruparAPagar<I extends ItemAPagar>(itens: readonly I[]): GrupoAPagar<I>[] {
  const porChave = new Map<string, I[]>()
  for (const item of itens) {
    const chave = `${item.fornecedorId}|${item.vencimento}|${item.valor.moeda}`
    const grupo = porChave.get(chave)
    if (grupo) grupo.push(item)
    else porChave.set(chave, [item])
  }
  return [...porChave.values()]
    .map((doGrupo): GrupoAPagar<I> => {
      const [{ fornecedorId, vencimento, valor }] = doGrupo
      const total = somarValores(
        doGrupo.map((i) => i.valor),
        valor.moeda,
      )
      return { fornecedorId, vencimento, moeda: valor.moeda, itens: doGrupo, total }
    })
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
}

export interface IndicadoresAPagar {
  /** "A pagar (concluído)". */
  aPagar: SomasPorMoeda
  /** Vencimento anterior a hoje (o que vence hoje ainda não venceu). */
  vencido: SomasPorMoeda
  temVencido: boolean
  /** "Previsto (em produção)". */
  previsto: SomasPorMoeda
}

/** R5. Os três indicadores, somados por moeda. */
export function indicadoresAPagar(
  itens: readonly Pick<ItemAPagar, 'valor' | 'vencimento'>[],
  previstos: readonly Valor[],
  hoje: DataISO,
): IndicadoresAPagar {
  validarData(hoje)
  const vencidos = itens.filter((i) => i.vencimento < hoje)
  return {
    aPagar: somarPorMoeda(itens.map((i) => i.valor)),
    vencido: somarPorMoeda(vencidos.map((i) => i.valor)),
    temVencido: vencidos.length > 0,
    previsto: somarPorMoeda(previstos),
  }
}

/** R5. Complemento do indicador "A pagar (concluído)". */
export function textoSemValorCalculado(quantos: number): string {
  return quantos > 0 ? `${quantos} sem valor calculado` : 'tudo calculado'
}

export const MSG_DATA_DO_PAGAMENTO = 'Informe a data do pagamento.'
export const MSG_REAIS_SEM_COTACAO = 'Pagamento em reais não tem cotação.'

export type LeituraBaixaFornecedor =
  | { ok: true; data: DataISO; cotacao: Dezmilesimos | null; valorBrl: Centavos | null }
  | { ok: false; mensagens: string[] }

/**
 * R6. Confere a janela "Pagamento a <fornecedor>". Em reais não há cotação nem valor em reais à parte; em outra
 * moeda a cotação do dia é obrigatória e o valor em reais sai dela (D1, provisório: pergunta 11).
 */
export function validarBaixaFornecedor({
  data,
  total,
  cotacaoTexto,
}: {
  data: string
  total: Valor
  cotacaoTexto: string
}): LeituraBaixaFornecedor {
  const mensagens: string[] = []
  if (!dataEhValida(data)) mensagens.push(MSG_DATA_DO_PAGAMENTO)

  let cotacao: Dezmilesimos | null = null
  if (total.moeda === 'BRL') {
    if (cotacaoTexto.trim() !== '') mensagens.push(MSG_REAIS_SEM_COTACAO)
  } else {
    const leitura = lerCotacao(cotacaoTexto)
    if (leitura.ok) cotacao = leitura.cotacao
    else mensagens.push(leitura.mensagem)
  }

  if (mensagens.length > 0) return { ok: false, mensagens }
  return { ok: true, data, cotacao, valorBrl: cotacao === null ? null : paraReais(total, cotacao) }
}

/** Um custo dentro de um pagamento. `estornadoEm` é o do pagamento. */
export interface CustoPago extends Estornavel {
  /** Dia do pagamento. */
  data: DataISO
  /** O valor gravado ao pagar: nunca é recalculado (docs/12 §5 bug 4). */
  valor: Valor
}

export const LIMITE_DE_PAGOS = 150

/** R7. Os pagamentos em vigor, do mais recente para o mais antigo. */
export function pagos<P extends CustoPago>(lancamentos: readonly P[], limite = LIMITE_DE_PAGOS): P[] {
  return somenteEmVigor(lancamentos)
    .sort((a, b) => b.data.localeCompare(a.data))
    .slice(0, limite)
}

export interface CustoDoJob {
  custo: Custo
  /** Cotação do pagamento em vigor; nulo em reais ou sem pagamento. */
  cotacaoDoPagamento: Dezmilesimos | null
}

export interface JobComCustos {
  numero: number
  /** Aprovado ou liberado, sem cancelamento e sem aprovação desfeita. */
  ativo: boolean
  total: Valor
  /** Recebimentos em vigor (estornado não entra), na moeda do job. */
  recebimentos: readonly LancamentoEmMoeda[]
  custos: readonly CustoDoJob[]
}

export type LinhaCustoPorJob<J extends JobComCustos = JobComCustos> = J & {
  /** Em reais; nulo = ainda não dá para converter. */
  valorDoJob: Centavos | null
  /** Em reais, só o que já tem valor; nulo = há custo que ainda não dá para converter. */
  custoExterno: Centavos | null
  /** Escala 2 (2500 = 25%); nulo quando falta um dos dois valores ou o job vale zero. */
  pct: number | null
  /** Quantos custos ainda não têm valor (não estão em `custoExterno`). */
  aInformar: number
}

export const LIMITE_DE_JOBS = 200

/**
 * Valor do job em reais. Em outra moeda vale o que entrou em reais, só depois do recebimento inteiro
 * (provisório: pergunta 11, a mesma regra das T-88 e T-90).
 */
function valorDoJobEmReais({ total, recebimentos }: JobComCustos): Centavos | null {
  if (total.moeda === 'BRL') return total.centavos
  const recebido = somarValores(
    recebimentos.map((r) => ({ centavos: r.valor, moeda: r.moeda })),
    total.moeda,
  )
  if (recebido.centavos < total.centavos) return null
  const emReais = somarEmReais(recebimentos)
  return emReais.semValorEmReais > 0 ? null : emReais.total.centavos
}

function custoExternoEmReais(custos: readonly CustoDoJob[]): Centavos | null {
  let soma = 0
  for (const { custo, cotacaoDoPagamento } of custos) {
    if (custo.tipo !== 'valor') continue
    const { valor } = custo
    // Zero é zero em qualquer moeda.
    if (valor.moeda === 'BRL' || valor.centavos === 0) soma += valor.centavos
    else if (cotacaoDoPagamento === null) return null
    else soma += paraReais(valor, cotacaoDoPagamento)
  }
  return soma
}

/**
 * R8. "Custo por job": os jobs ativos do número maior para o menor, com valor, custo externo e percentual em reais.
 * Entram também os custos calculados do que está em produção e os zerados (D3), como no protótipo.
 */
export function custoPorJob<J extends JobComCustos>(
  jobs: readonly J[],
  limite = LIMITE_DE_JOBS,
): LinhaCustoPorJob<J>[] {
  return jobs
    .filter((job) => job.ativo)
    .sort((a, b) => b.numero - a.numero)
    .slice(0, limite)
    .map((job) => {
      const valorDoJob = valorDoJobEmReais(job)
      const custoExterno = custoExternoEmReais(job.custos)
      const pct =
        valorDoJob === null || valorDoJob === 0 || custoExterno === null
          ? null
          : dividirArredondando(custoExterno * 10_000, valorDoJob)
      const aInformar = job.custos.filter((c) => c.custo.tipo === 'sem_valor').length
      return { ...job, valorDoJob, custoExterno, pct, aInformar }
    })
}
