/**
 * Contas a pagar a fornecedores (T-89, parte A). Funções puras, sem banco e sem tela.
 *
 * Regras: gestao/tarefas/T-89.md (R1 a R10, D3); docs/07 "Custos e fornecedores"; protótipo `aPagar` e `vForn`.
 * O custo de cada parte, intérprete ou destino vem pronto de `custos.ts` (T-85); aqui ele só é separado, agrupado
 * e somado. Tudo em reais (T-140): sem cotação do dia, sem valor em reais à parte e sem moedas misturadas (docs/12 §5
 * bug 2). A garantia é o banco (T-89, parte B).
 */

import { type Custo, faltaPagar, situacaoDoCusto } from './custos'
import { type Calendario, type DataISO, dataEhValida, validarData } from './diasUteis'
import { type Centavos, dividirArredondando, lerDecimalBR, somarValores, type Valor, ValorInvalido } from './dinheiro'
import type { Perfil } from './equipe'
import { type Estornavel, somenteEmVigor } from './estorno'
import { somaEmReais } from './financeiro'
import { dataBaseDoPagamento, type PagamentoFornecedor, vencimentoDoPagamento } from './pagamentoFornecedor'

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
  /**
   * Dia (de São Paulo) em que o consultor marcou que o cliente aprovou o trabalho; nulo ou ausente = não marcou. Só conta
   * para fornecedor "mediante aprovação" (T-169 C); nos demais modos o vencimento conta da conclusão.
   */
  aprovadoEm?: DataISO | null
  /** Job aprovado e ainda não liberado: só ele entra no "Previsto". */
  jobEmProducao: boolean
  /** `custoDaParte` ou `custoDoRealizado`: o valor inteiro do serviço. */
  custo: Custo
  /** Soma dos adiantamentos em vigor (T-198); ausente = nada adiantado. O que se paga é o que falta. */
  adiantado?: Centavos
}

/** Trabalho concluído, de um fornecedor. */
type Concluida<O extends OrigemAPagar> = O & { fornecedorId: string; concluidaEm: DataISO }

export type ItemAPagar<O extends OrigemAPagar = OrigemAPagar> = Concluida<O> & {
  /** O que falta pagar (o valor do serviço menos o adiantado). */
  valor: Valor
  vencimento: DataISO
}

/** O que falta pagar do serviço, em reais; nulo = o serviço ainda não tem valor. */
export function valorQueFalta({ custo, adiantado }: Pick<OrigemAPagar, 'custo' | 'adiantado'>): Valor | null {
  const { falta } = faltaPagar(custo, adiantado)
  return falta === null || custo.tipo !== 'valor' ? null : { centavos: falta, moeda: custo.valor.moeda }
}

const foiPago = (custo: Custo): boolean => custo.tipo === 'valor' && custo.origem === 'pago'

/** Concluído, de um fornecedor, na situação pedida. */
function estaConcluidaEm<O extends OrigemAPagar>(
  origem: O,
  situacao: 'a pagar' | 'a informar',
): origem is Concluida<O> {
  const { fornecedorId, concluidaEm, custo, adiantado } = origem
  if (fornecedorId === null || concluidaEm === null) return false
  return situacaoDoCusto({ concluida: true, pago: foiPago(custo), custo, adiantado }) === situacao
}

/**
 * R1. Concluídos, sem pagamento em vigor e com algo a pagar (T-198: só o que falta), com o vencimento de cada um (R4). O tradutor
 * "mediante aprovação" só entra depois que o consultor marca a aprovação do cliente (T-169 C); antes disso fica em
 * `aguardandoAprovacao`, sem vencimento.
 */
export function itensAPagar<O extends OrigemAPagar>(origens: readonly O[], cal: Calendario): ItemAPagar<O>[] {
  return origens.flatMap((origem): ItemAPagar<O>[] => {
    const valor = valorQueFalta(origem)
    if (!estaConcluidaEm(origem, 'a pagar') || valor === null) return []
    const { modo, dias } = origem.quandoPagar
    const vencimento = vencimentoDoPagamento(
      { modo, dias, concluidaEm: origem.concluidaEm, aprovadoEm: origem.aprovadoEm },
      cal,
    )
    return vencimento === null ? [] : [{ ...origem, valor, vencimento }]
  })
}

/**
 * T-169 C. Concluídos de tradutor "mediante aprovação", com valor, ainda não pagos e sem a marcação do consultor: o
 * pagamento só vence depois dela. Ficam fora de "A pagar" e "Vencido" e não têm vencimento. Valor zero, pago e
 * sem valor calculado ficam de fora, como em `itensAPagar` (o sem valor segue em `semValorCalculado`).
 */
export function aguardandoAprovacao<O extends OrigemAPagar>(origens: readonly O[]): Concluida<O>[] {
  return origens.filter((origem): origem is Concluida<O> => {
    if (!estaConcluidaEm(origem, 'a pagar') || origem.custo.tipo !== 'valor') return false
    return (
      dataBaseDoPagamento({
        modo: origem.quandoPagar.modo,
        concluidaEm: origem.concluidaEm,
        aprovadoEm: origem.aprovadoEm,
      }) === null
    )
  })
}

/** T-198. Quanto falta pagar de trabalhos já concluídos, em reais (o sem valor não soma). */
export function totalQueFalta(origens: readonly Pick<OrigemAPagar, 'custo' | 'adiantado'>[]): Centavos {
  return somaEmReais(origens.flatMap((o) => valorQueFalta(o) ?? []))
}

/** R2. Os concluídos que ainda não têm valor: alguém precisa informar. */
export function semValorCalculado<O extends OrigemAPagar>(origens: readonly O[]): Concluida<O>[] {
  return origens.filter((origem): origem is Concluida<O> => estaConcluidaEm(origem, 'a informar'))
}

/** Trabalho ainda aberto, de um fornecedor. */
type Aberta<O extends OrigemAPagar> = O & { fornecedorId: string; concluidaEm: null }

/**
 * T-198 (resposta de 30/12, pergunta 12). O que o financeiro pode pagar antes de o serviço terminar: parte aberta de job
 * em produção, de tradutor "adiantado" no cadastro, ainda não paga, com algo a pagar ou a informar. A que já teve uma
 * parte adiantada continua aqui com o que falta; a adiantada a mais continua só para avisar. Não tem
 * vencimento e não muda "A pagar", "Vencido" nem o "Previsto". O banco confere de novo
 * (`registrar_pagamento_fornecedor`). Intérprete e apostilamento só têm custo depois do "Realizado" e não entram aqui.
 */
export function adiantados<O extends OrigemAPagar>(origens: readonly O[]): Aberta<O>[] {
  return origens.filter((origem): origem is Aberta<O> => {
    const { fornecedorId, concluidaEm, jobEmProducao, quandoPagar, custo, adiantado } = origem
    if (fornecedorId === null || concluidaEm !== null || !jobEmProducao) return false
    if (quandoPagar.modo !== 'antecipado' || foiPago(custo) || custo.tipo === 'nao_se_aplica') return false
    const { falta, aMais } = faltaPagar(custo, adiantado)
    return falta !== 0 || aMais > 0
  })
}

export type ItemAdiantado<O extends OrigemAPagar = OrigemAPagar> = Aberta<O> & { valor: Valor }

export interface GrupoAdiantado<O extends OrigemAPagar = OrigemAPagar> {
  fornecedorId: string
  /** O adiantado não vence: é o que separa este grupo dos de "A pagar". */
  vencimento: null
  /** Com algo a pagar: o que o "Dar baixa" paga. `valor` é o que falta. */
  itens: ItemAdiantado<O>[]
  /** Todos os do fornecedor, com e sem valor, na ordem de entrada (a linha não muda de lugar ao informar o valor). */
  servicos: Aberta<O>[]
  /** A soma de `itens`. */
  total: Valor
}

/** T-198. Um grupo por fornecedor, na ordem em que cada um aparece. */
export function agruparAdiantados<O extends OrigemAPagar>(origens: readonly O[]): GrupoAdiantado<O>[] {
  const porFornecedor = new Map<string, { itens: ItemAdiantado<O>[]; servicos: Aberta<O>[] }>()
  for (const origem of adiantados(origens)) {
    const grupo = porFornecedor.get(origem.fornecedorId) ?? { itens: [], servicos: [] }
    porFornecedor.set(origem.fornecedorId, grupo)
    grupo.servicos.push(origem)
    const valor = valorQueFalta(origem)
    if (valor !== null && valor.centavos > 0) grupo.itens.push({ ...origem, valor })
  }
  return [...porFornecedor].map(([fornecedorId, { itens, servicos }]) => ({
    fornecedorId,
    vencimento: null,
    itens,
    servicos,
    total: somarValores(
      itens.map((i) => i.valor),
      'BRL',
    ),
  }))
}

/** R5. O que falta pagar do que ainda está em produção (o que não tem valor não soma). */
export function previstosEmProducao(origens: readonly OrigemAPagar[]): Valor[] {
  return origens.flatMap((origem) => {
    if (origem.concluidaEm !== null || !origem.jobEmProducao) return []
    const valor = valorQueFalta(origem)
    return valor === null || valor.centavos === 0 ? [] : [valor]
  })
}

export interface GrupoAPagar<I extends ItemAPagar = ItemAPagar> {
  fornecedorId: string
  vencimento: DataISO
  itens: I[]
  total: Valor
}

/** R3. Um grupo por fornecedor e vencimento, do vencimento mais antigo para o mais novo. */
export function agruparAPagar<I extends ItemAPagar>(itens: readonly I[]): GrupoAPagar<I>[] {
  const porChave = new Map<string, I[]>()
  for (const item of itens) {
    const chave = `${item.fornecedorId}|${item.vencimento}`
    const grupo = porChave.get(chave)
    if (grupo) grupo.push(item)
    else porChave.set(chave, [item])
  }
  return [...porChave.values()]
    .map((doGrupo): GrupoAPagar<I> => {
      const [{ fornecedorId, vencimento }] = doGrupo
      const total = somarValores(
        doGrupo.map((i) => i.valor),
        'BRL',
      )
      return { fornecedorId, vencimento, itens: doGrupo, total }
    })
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento))
}

export interface IndicadoresAPagar {
  /** "A pagar (concluído)". */
  aPagar: Centavos
  /** Vencimento anterior a hoje (o que vence hoje ainda não venceu). */
  vencido: Centavos
  temVencido: boolean
  /** "Previsto (em produção)". */
  previsto: Centavos
}

/** R5. Os três indicadores, somados em reais. */
export function indicadoresAPagar(
  itens: readonly Pick<ItemAPagar, 'valor' | 'vencimento'>[],
  previstos: readonly Valor[],
  hoje: DataISO,
): IndicadoresAPagar {
  validarData(hoje)
  const vencidos = itens.filter((i) => i.vencimento < hoje)
  return {
    aPagar: somaEmReais(itens.map((i) => i.valor)),
    vencido: somaEmReais(vencidos.map((i) => i.valor)),
    temVencido: vencidos.length > 0,
    previsto: somaEmReais(previstos),
  }
}

/** R5. Complemento do indicador "A pagar (concluído)". */
export function textoSemValorCalculado(quantos: number): string {
  return quantos > 0 ? `${quantos} sem valor calculado` : 'tudo calculado'
}

export const MSG_DATA_DO_PAGAMENTO = 'Informe a data do pagamento.'
export const MSG_DATA_DO_PAGAMENTO_NO_FUTURO = 'A data do pagamento não pode ser no futuro.'

export type LeituraBaixaFornecedor = { ok: true; data: DataISO } | { ok: false; mensagens: string[] }

/**
 * R6. Confere a janela "Pagamento a <fornecedor>": só a data (sem cotação do dia nem valor em reais, T-140).
 * Com `hoje`, recusa data no futuro, com a mesma frase do banco (P-22).
 */
export function validarBaixaFornecedor({ data, hoje }: { data: string; hoje?: DataISO }): LeituraBaixaFornecedor {
  if (!dataEhValida(data)) return { ok: false, mensagens: [MSG_DATA_DO_PAGAMENTO] }
  if (hoje !== undefined && data > hoje) return { ok: false, mensagens: [MSG_DATA_DO_PAGAMENTO_NO_FUTURO] }
  return { ok: true, data }
}

/** Um custo dentro de um pagamento. `estornadoEm` é o do pagamento. */
export interface CustoPago extends Estornavel {
  /** Dia do pagamento. */
  data: DataISO
  /** O que este pagamento pagou do serviço, gravado ao pagar: nunca é recalculado (docs/12 §5 bug 4). */
  valor: Valor
}

export const MSG_VALOR_PAGO_AGORA = 'Informe o valor pago agora.'
export const MSG_VALOR_PAGO_MAIOR_QUE_ZERO = 'O valor pago agora precisa ser maior que zero.'
export const MSG_VALOR_PASSA_DO_QUE_FALTA = 'O valor pago agora passa do que falta pagar deste serviço.'

/**
 * T-198. O campo "Valor pago agora" de um serviço ainda não terminado: menor que o que falta = uma parte antes
 * (`adiantamento`); igual = paga o que falta (`resto`); maior = recusado.
 */
export type LeituraDoValorPago =
  | { ok: true; tipo: 'adiantamento' | 'resto'; centavos: Centavos }
  | { ok: false; mensagem: string }

export function lerValorPagoAgora(texto: string, falta: Centavos): LeituraDoValorPago {
  let centavos: Centavos | null
  try {
    centavos = lerDecimalBR(texto, 2, { permitirNegativo: true })
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    return { ok: false, mensagem: e.message }
  }
  if (centavos === null) return { ok: false, mensagem: MSG_VALOR_PAGO_AGORA }
  if (centavos <= 0) return { ok: false, mensagem: MSG_VALOR_PAGO_MAIOR_QUE_ZERO }
  if (centavos > falta) return { ok: false, mensagem: MSG_VALOR_PASSA_DO_QUE_FALTA }
  return { ok: true, tipo: centavos === falta ? 'resto' : 'adiantamento', centavos }
}

export const LIMITE_DE_PAGOS = 150

/** R7. Os pagamentos em vigor, do mais recente para o mais antigo. */
export function pagos<P extends CustoPago>(lancamentos: readonly P[], limite = LIMITE_DE_PAGOS): P[] {
  return somenteEmVigor(lancamentos)
    .sort((a, b) => b.data.localeCompare(a.data))
    .slice(0, limite)
}

export interface JobComCustos {
  numero: number
  /** Aprovado ou liberado, sem cancelamento e sem aprovação desfeita. */
  ativo: boolean
  total: Valor
  custos: readonly Custo[]
}

export type LinhaCustoPorJob<J extends JobComCustos = JobComCustos> = J & {
  /** Valor do job, em reais. */
  valorDoJob: Centavos
  /** Soma dos custos que já têm valor, em reais. */
  custoExterno: Centavos
  /** Escala 2 (2500 = 25%); nulo quando o job vale zero. */
  pct: number | null
  /** Quantos custos ainda não têm valor (não estão em `custoExterno`). */
  aInformar: number
}

export const LIMITE_DE_JOBS = 200

/** Soma dos custos que já têm valor (zero é zero); os sem valor ficam de fora. */
function custoExterno(custos: readonly Custo[]): Centavos {
  return somaEmReais(custos.flatMap((custo) => (custo.tipo === 'valor' ? [custo.valor] : [])))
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
      const valorDoJob = somaEmReais([job.total])
      const custo = custoExterno(job.custos)
      const pct = valorDoJob === 0 ? null : dividirArredondando(custo * 10_000, valorDoJob)
      const aInformar = job.custos.filter((c) => c.tipo === 'sem_valor').length
      return { ...job, valorDoJob, custoExterno: custo, pct, aInformar }
    })
}
