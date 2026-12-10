/**
 * Financeiro do job (T-88, parte A). Funções puras, sem banco e sem tela: quem pode abrir e quem vê custos, valores e
 * margem em reais, linhas de custo com fornecedores, leitura do imposto, parcelas da cobrança e o que a janela grava.
 *
 * Regras: gestao/tarefas/T-88.md (R1 a R14 e o registro de 09/12/2026); docs/07 "Financeiro do job".
 * Tudo em reais (T-140): sem cotação, sem valor em reais à parte, sem moedas misturadas. Margem = líquido menos os
 * custos com fornecedores. A garantia de permissão e de gravação é o banco (parte B).
 *
 * Regras provisórias, cada uma num ponto só (mudar a decisão = mudar aqui e no teste):
 * - P-32: a única margem incompleta é a de custo sem valor ("a informar"); ela não é chutada, fica nula.
 * - P-33: a margem soma também o custo previsto das partes ainda abertas, como o protótipo.
 * - R2: gravar o imposto do job não muda o padrão da empresa.
 * - R10: coordenação, comercial e financeiro abrem e gravam; só coordenação e financeiro veem custos e margem.
 */

import { type Custo, type SituacaoDoCusto, situacaoDoCusto } from './custos'
import { type Calendario, type DataISO, dataEhValida, ehDiaUtil, proximoDiaUtil, validarData } from './diasUteis'
import { type Centavos, lerDecimalBR, ValorInvalido } from './dinheiro'
import type { Perfil } from './equipe'
import { calcularValoresDoJob, previsaoParaGravar } from './financeiro'
import { type PagamentoFornecedor, vencimentoFornecedor } from './pagamentoFornecedor'
import {
  type BaseVencimento,
  baseDoVencimento,
  dataBaseDoVencimento,
  type NotaDaParcela,
  type Parcela,
  type ParcelaNoResumo,
  type RegraDoVencimento,
  resumoDasParcelas,
  vencimentoSugeridoDaParcela,
} from './parcelas'

// ---------------------------------------------------------------------------
// Quem abre e quem vê

/** R10, provisório (pergunta 3): quem abre e grava o financeiro do job. O banco (`salvar_financeiro_job`) confere. */
export const PERFIS_DO_FINANCEIRO_DO_JOB: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro']

export function podeAbrirFinanceiroDoJob(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DO_FINANCEIRO_DO_JOB.includes(perfil)
}

/** R8 e R10: custos com fornecedores e margem só para coordenação e financeiro (a consulta nem é feita para o resto). */
export const PERFIS_QUE_VEEM_CUSTOS: readonly Perfil[] = ['coordenacao', 'financeiro']

export function podeVerCustos(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_QUE_VEEM_CUSTOS.includes(perfil)
}

// ---------------------------------------------------------------------------
// Imposto

export const MSG_IMPOSTO_FORA_DA_FAIXA = 'O imposto precisa estar entre 0% e 100%.'
export const MSG_IMPOSTO_CASAS = 'Use no máximo 2 casas decimais no imposto.'

/** Imposto em centésimos de ponto percentual (6,25% = 625); nulo = vale o padrão de Configurações. */
export type LeituraDoImposto = { ok: true; pct: number | null } | { ok: false; mensagem: string }

const IMPOSTO_MAXIMO = 10_000

/**
 * Lê o imposto digitado ("6", "6,25", "6%"). Vazio = nulo (vale o padrão da empresa); "0" é zero e vale (D2).
 * Fora de 0 a 100 ou com mais de 2 casas é recusado.
 */
export function lerImposto(texto: string): LeituraDoImposto {
  const limpo = texto.replace(/%\s*$/, '')
  let pct: number | null
  try {
    pct = lerDecimalBR(limpo, 2)
  } catch (e) {
    if (!(e instanceof ValorInvalido)) throw e
    return {
      ok: false,
      mensagem: e.motivo === 'casas' ? MSG_IMPOSTO_CASAS : MSG_IMPOSTO_FORA_DA_FAIXA,
    }
  }
  if (pct !== null && pct > IMPOSTO_MAXIMO) return { ok: false, mensagem: MSG_IMPOSTO_FORA_DA_FAIXA }
  return { ok: true, pct }
}

// ---------------------------------------------------------------------------
// Valores e margem

/** Custo sem valor ainda: a margem fica incompleta e diz o que falta (P-32). */
export type FaltaNaMargem = 'custo_a_informar'

export interface ValoresDoFinanceiro {
  bruto: Centavos
  imposto: Centavos
  liquido: Centavos
  /** Soma dos custos que já têm valor, inclusive o previsto das partes abertas (P-33). */
  custos: Centavos
  /** Líquido menos custos; nula quando algum custo ainda não tem valor. Negativa aparece como negativa. */
  margem: Centavos | null
  falta: FaltaNaMargem | null
}

/**
 * R2 e R3'. `impostoPct` é o que vale (o do job ou o padrão: `impostoEfetivoPct`), em centésimos de ponto percentual.
 * `custos`: um item por custo de fornecedor; `null` = custo "a informar". Stand by não muda valores.
 * Valor zero (trabalho sem cobrança) tem imposto zero e margem igual a menos os custos.
 */
export function valoresDoJob({
  total,
  impostoPct,
  custos,
}: {
  total: Centavos
  impostoPct: number
  custos: readonly (Centavos | null)[]
}): ValoresDoFinanceiro {
  const conhecidos = custos.flatMap((c) => (c === null ? [] : [{ centavos: c, moeda: 'BRL' as const }]))
  const v = calcularValoresDoJob({
    total: { centavos: total, moeda: 'BRL' },
    impostoPct,
    custos: conhecidos,
  })
  const incompleta = custos.some((c) => c === null)
  return {
    bruto: v.bruto.centavos,
    imposto: v.imposto.centavos,
    liquido: v.liquido.centavos,
    custos: v.custos.centavos,
    margem: incompleta ? null : v.margem.centavos,
    falta: incompleta ? 'custo_a_informar' : null,
  }
}

export const TEXTO_DA_FALTA: Record<FaltaNaMargem, string> = {
  custo_a_informar: 'Margem incompleta: falta informar o custo de algum fornecedor.',
}

// ---------------------------------------------------------------------------
// Custos com fornecedores

/** Um trabalho do job que pode ter custo: parte de etapa, intérprete ou apostilamento (T-85 R7). */
export interface TrabalhoComCusto {
  /** Como a janela mostra o processo: "TRD · Contrato", "Intérprete"… */
  processo: string
  /** Executor externo; nulo = sem fornecedor. */
  fornecedorId: string | null
  /** `custoDaParte` ou `custoDoRealizado` (T-85), já calculado por quem chama. */
  custo: Custo
  /** Dia da conclusão da parte ou do "Realizado"; nulo = ainda não concluída. */
  concluidaEm: DataISO | null
  /** Prazo da parte (a previsão enquanto não concluída); nulo = sem prazo. */
  prazo: DataISO | null
  /** Dia do pagamento em vigor (estornado não conta); nulo = não pago. */
  pagoEm: DataISO | null
  /** "Quando pagar" do cadastro do fornecedor. */
  quandoPagar: Pick<PagamentoFornecedor, 'modo' | 'dias'>
}

export interface LinhaDeCusto {
  processo: string
  fornecedorId: string | null
  /** Em centavos; nulo = "a informar". */
  valor: Centavos | null
  /** Pago: a data do pagamento; concluído: o vencimento do fornecedor; senão o prazo da parte. */
  previsao: DataISO | null
  /** Nulo = nada a destacar (custo zero de trabalho terminado). */
  situacao: SituacaoDoCusto | null
}

/**
 * R8. Uma linha por trabalho que tem custo de fornecedor, na ordem recebida; o que não tem custo
 * (`nao_se_aplica`: equipe interna, sem executor) não vira linha (T-83 DD5).
 */
export function linhasDeCusto(trabalhos: readonly TrabalhoComCusto[], cal: Calendario): LinhaDeCusto[] {
  return trabalhos.flatMap((t): LinhaDeCusto[] => {
    if (t.custo.tipo === 'nao_se_aplica') return []
    const pago = t.pagoEm !== null
    const concluida = t.concluidaEm !== null
    const situacao = situacaoDoCusto({ concluida, pago, custo: t.custo })
    let previsao: DataISO | null
    if (t.pagoEm !== null) previsao = t.pagoEm
    else if (t.concluidaEm !== null)
      previsao = vencimentoFornecedor(t.concluidaEm, t.quandoPagar.modo, t.quandoPagar.dias, cal)
    else previsao = t.prazo
    return [
      {
        processo: t.processo,
        fornecedorId: t.fornecedorId,
        valor: t.custo.tipo === 'valor' ? t.custo.valor.centavos : null,
        previsao,
        situacao,
      },
    ]
  })
}

/** Os valores das linhas, na forma que `valoresDoJob` pede. */
export function custosDasLinhas(linhas: readonly LinhaDeCusto[]): (Centavos | null)[] {
  return linhas.map((l) => l.valor)
}

// ---------------------------------------------------------------------------
// Faturamento: nota individual ou cliente mensal

/**
 * D1, provisório (R5): `jobs.faturamento_mensal` nulo segue a condição do cliente; verdadeiro entra na nota do mês;
 * falso é nota individual.
 */
export function faturamentoMensalEfetivo(
  modoDaCondicao: 'antecipado' | 'nota' | 'mensal',
  faturamentoMensal: boolean | null,
): boolean {
  return faturamentoMensal ?? modoDaCondicao === 'mensal'
}

export function textoDoFaturamento(
  modoDaCondicao: 'antecipado' | 'nota' | 'mensal',
  faturamentoMensal: boolean | null,
): string {
  return faturamentoMensalEfetivo(modoDaCondicao, faturamentoMensal) ? 'Cliente mensal' : 'Nota individual'
}

// ---------------------------------------------------------------------------
// O que gravar

export interface EntradaParaGravar {
  /** Imposto como digitado; vazio = vale o padrão. */
  impostoTexto: string
  pedidoCompra: string
  /** Previsão digitada à mão ('AAAA-MM-DD'); vazia = automática. */
  previsaoManual: string
  /** A que o sistema calcularia (`previsaoRecebimento`). */
  previsaoAutomatica: DataISO | null
  /** Nulo = segue a condição do cliente. */
  faturamentoMensal: boolean | null
  obsFaturamento: string
  comprovantePath: string | null
}

/** O que `salvar_financeiro_job` recebe (parte B). Vazio vira nulo em todos os campos. */
export interface DadosParaGravar {
  /** Escala 2 (625 = 6,25%); nulo = vale o padrão da empresa. */
  impostoPct: number | null
  /** Só a manual e só quando difere da automática. */
  previsaoRecebimento: DataISO | null
  pedidoCompra: string | null
  faturamentoMensal: boolean | null
  obsFaturamento: string | null
  comprovantePath: string | null
}

export const MSG_PREVISAO_INVALIDA = 'Informe uma data de previsão válida.'

export type LeituraDosDados = { ok: true; dados: DadosParaGravar } | { ok: false; mensagens: string[] }

const ounulo = (texto: string | null): string | null => {
  const limpo = (texto ?? '').trim()
  return limpo === '' ? null : limpo
}

/**
 * R2, R4, R7 e D2. O imposto vazio grava nulo (vale o padrão); o digitado grava o número, mesmo igual ao padrão,
 * e nunca muda o padrão da empresa. A previsão só grava quando difere da automática (`previsaoParaGravar`).
 */
export function dadosParaGravar(entrada: EntradaParaGravar): LeituraDosDados {
  const mensagens: string[] = []
  const imposto = lerImposto(entrada.impostoTexto)
  if (!imposto.ok) mensagens.push(imposto.mensagem)

  const manualTexto = entrada.previsaoManual.trim()
  let manual: DataISO | null = null
  if (manualTexto !== '') {
    if (dataEhValida(manualTexto)) manual = manualTexto
    else mensagens.push(MSG_PREVISAO_INVALIDA)
  }

  if (mensagens.length > 0 || !imposto.ok) return { ok: false, mensagens }
  return {
    ok: true,
    dados: {
      impostoPct: imposto.pct,
      previsaoRecebimento: previsaoParaGravar(manual, entrada.previsaoAutomatica),
      pedidoCompra: ounulo(entrada.pedidoCompra),
      faturamentoMensal: entrada.faturamentoMensal,
      obsFaturamento: ounulo(entrada.obsFaturamento),
      comprovantePath: ounulo(entrada.comprovantePath),
    },
  }
}

// ---------------------------------------------------------------------------
// Cobrança: base do vencimento e parcelas (R13)

const ROTULO_DA_BASE: Record<BaseVencimento, string> = {
  entrega: 'Entrega do serviço',
  nota: 'Emissão da nota',
}

/**
 * "Vencimento conta da": a base do job com o texto da tela. Sem ajuste no job, diz que segue o cadastro do cliente.
 * Provisório P-02: o job sem ajuste segue a marca atual do cliente.
 */
export function textoDaBase(doJob: BaseVencimento | null, doCliente: BaseVencimento | null): string {
  const base = ROTULO_DA_BASE[baseDoVencimento(doJob, doCliente)]
  return doJob === null ? `${base} (como no cadastro do cliente)` : base
}

/** As três escolhas do campo "Vencimento conta da"; nulo = como no cadastro do cliente. */
export function opcoesDaBase(doCliente: BaseVencimento | null): { valor: BaseVencimento | null; rotulo: string }[] {
  const doCadastro = ROTULO_DA_BASE[baseDoVencimento(null, doCliente)]
  return [
    { valor: null, rotulo: `Como no cadastro do cliente: ${doCadastro}` },
    { valor: 'entrega', rotulo: ROTULO_DA_BASE.entrega },
    { valor: 'nota', rotulo: ROTULO_DA_BASE.nota },
  ]
}

/** Nota em vigor do job, com o que a tabela de parcelas precisa: nota única tem `parcelaNumero` nulo. */
export interface NotaDaCobranca extends NotaDaParcela {
  emissao: DataISO
  /** Vencimento gravado na nota; nulo = sem. */
  vencimento: DataISO | null
}

export interface LinhaDaCobranca extends ParcelaNoResumo {
  /** Há nota em vigor cobrindo esta parcela (a dela ou a nota única). */
  comNota: boolean
}

function emDiaUtil(data: DataISO, cal: Calendario): DataISO {
  return ehDiaUtil(data, cal) ? data : proximoDiaUtil(data, cal)
}

/**
 * R13. Linhas da tabela de parcelas: nº, dias, valor, vencimento previsto e situação (paga, a vencer, vencida,
 * sem vencimento). Os vencimentos usam só `parcelas.ts`:
 * - base "entrega": liberação + dias; sem liberação, sem data. Base "nota": a emissão da nota que cobre a parcela
 *   (P-45); sem nota, sem data;
 * - nota da própria parcela com vencimento gravado: vale o gravado, em dia útil; nota única: calculado (P-10) e
 *   nunca antes da emissão (P-44).
 * O que foi pago abate as parcelas na ordem (P-12). Stand by não muda as datas.
 */
export function linhasDaCobranca({
  parcelas,
  regra,
  liberadoEm,
  semEmissao,
  notas,
  pagoCentavos,
  hoje,
  cal,
}: {
  parcelas: readonly Parcela[]
  /** Condição do cliente e base que vale (`baseDoVencimento`). */
  regra: RegraDoVencimento
  liberadoEm: DataISO | null
  /** Cliente pessoa física ou documento fiscal "sem emissão": conta sempre da liberação (P-04). */
  semEmissao: boolean
  notas: readonly NotaDaCobranca[]
  pagoCentavos: Centavos
  hoje: DataISO
  cal: Calendario
}): LinhaDaCobranca[] {
  validarData(hoje)
  if (parcelas.length === 0) return []
  const unica = notas.find((n) => n.parcelaNumero === null) ?? null
  const daParcela = (numero: number) => notas.find((n) => n.parcelaNumero === numero) ?? null

  const vencimentos = parcelas.map((p): DataISO | null => {
    const propria = daParcela(p.numero)
    const nota = propria ?? unica
    if (propria?.vencimento) return emDiaUtil(propria.vencimento, cal)
    const emissao = nota?.emissao ?? null
    const dataBase = dataBaseDoVencimento({
      base: regra.base,
      liberadoEm,
      emissaoNota: emissao,
      semEmissao,
    })
    return vencimentoSugeridoDaParcela(dataBase, p.dias, regra, emissao, cal)
  })

  const resumo = resumoDasParcelas({
    parcelas,
    vencimentos,
    pagoCentavos,
    hoje,
  })
  return resumo.parcelas.map((p) => ({
    ...p,
    comNota: unica !== null || daParcela(p.numero) !== null,
  }))
}
