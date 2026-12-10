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
import { type Calendario, type DataISO, dataEhValida, validarData } from './diasUteis'
import { type Centavos, formatarDecimalBR, lerDecimalBR, ValorInvalido } from './dinheiro'
import type { Perfil } from './equipe'
import { calcularValoresDoJob, previsaoParaGravar, vencimentosDasParcelas } from './financeiro'
import { type PagamentoFornecedor, vencimentoFornecedor } from './pagamentoFornecedor'
import {
  type BaseVencimento,
  baseDoVencimento,
  type CondicaoDasParcelas,
  lerParcelas,
  type NotaDaParcela,
  type Parcela,
  type ParcelaNoResumo,
  parcelasEfetivas,
  podeTerParcelas,
  type RegraDoVencimento,
  resumoDasParcelas,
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

export const ROTULO_DA_SITUACAO_DO_CUSTO: Record<SituacaoDoCusto, string> = {
  'em produção': 'Em produção',
  'a informar': 'A informar',
  'a pagar': 'A pagar',
  pago: 'Pago',
}

/** Os valores das linhas, na forma que `valoresDoJob` pede. */
export function custosDasLinhas(linhas: readonly LinhaDeCusto[]): (Centavos | null)[] {
  return linhas.map((l) => l.valor)
}

// ---------------------------------------------------------------------------
// Faturamento: nota individual ou cliente mensal

export type ModoDaCondicao = 'antecipado' | 'nota' | 'mensal'

/**
 * D1, provisório (R5, P-30): `jobs.faturamento_mensal` nulo segue a condição do cliente; verdadeiro entra na nota do
 * mês; falso é nota individual. Cliente que paga antes não entra na nota do mês, qualquer que seja a marca (espelho de
 * `job_modo_cobranca` no banco, que recusa gravar "mensal" para ele: revisão da T-88 B, item 3).
 */
export function faturamentoMensalEfetivo(modoDaCondicao: ModoDaCondicao, faturamentoMensal: boolean | null): boolean {
  if (modoDaCondicao === 'antecipado') return false
  return faturamentoMensal ?? modoDaCondicao === 'mensal'
}

export function textoDoFaturamento(modoDaCondicao: ModoDaCondicao, faturamentoMensal: boolean | null): string {
  return faturamentoMensalEfetivo(modoDaCondicao, faturamentoMensal) ? 'Cliente mensal' : 'Nota individual'
}

/** "Nota individual / Cliente mensal" só se escolhe quando o cliente não paga antes (revisão da T-88 A, item 4). */
export function podeEscolherFaturamento(modoDaCondicao: ModoDaCondicao): boolean {
  return modoDaCondicao !== 'antecipado'
}

/**
 * O que gravar em `jobs.faturamento_mensal` depois da escolha na tela. Escolher o que já vale (a condição do cliente,
 * ou a marca atual) não grava marca nova: o job continua seguindo o cliente (D1).
 */
export function faturamentoParaGravar(
  marcaAtual: boolean | null,
  escolheuMensal: boolean,
  modoDaCondicao: ModoDaCondicao,
): boolean | null {
  if (!podeEscolherFaturamento(modoDaCondicao)) return marcaAtual
  return escolheuMensal === faturamentoMensalEfetivo(modoDaCondicao, marcaAtual) ? marcaAtual : escolheuMensal
}

export type PassoDoSalvar = 'financeiro' | 'cobranca'

/**
 * Ordem das duas gravações da janela (revisão da T-88 B, item 2). Indo para "Cliente mensal", as parcelas ajustadas
 * têm de sair antes (o banco recusa o modo mensal com parcelas gravadas): cobrança primeiro. Nos outros casos, o
 * financeiro vai primeiro (o banco recusa parcelas enquanto o job ainda é mensal).
 */
export function ordemDosSalvamentos({
  mensalAntes,
  mensalDepois,
}: {
  mensalAntes: boolean
  mensalDepois: boolean
}): readonly [PassoDoSalvar, PassoDoSalvar] {
  return !mensalAntes && mensalDepois ? ['cobranca', 'financeiro'] : ['financeiro', 'cobranca']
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

/** O que o job tem gravado hoje, na forma que `salvar_financeiro_job` recebe (para saber se a janela mudou algo). */
export function dadosAtuaisDoJob(job: {
  impostoPct: number | null
  previsaoManual: DataISO | null
  pedidoCompra: string | null
  faturamentoMensal: boolean | null
  obsFaturamento: string | null
  comprovantePath: string | null
}): DadosParaGravar {
  return {
    impostoPct: job.impostoPct,
    previsaoRecebimento: job.previsaoManual,
    pedidoCompra: ounulo(job.pedidoCompra),
    faturamentoMensal: job.faturamentoMensal,
    obsFaturamento: ounulo(job.obsFaturamento),
    comprovantePath: ounulo(job.comprovantePath),
  }
}

/** Os dois conjuntos são iguais: a janela não mudou nada do financeiro e não precisa chamar o banco. */
export function dadosIguais(a: DadosParaGravar, b: DadosParaGravar): boolean {
  return (
    a.impostoPct === b.impostoPct &&
    a.previsaoRecebimento === b.previsaoRecebimento &&
    a.pedidoCompra === b.pedidoCompra &&
    a.faturamentoMensal === b.faturamentoMensal &&
    a.obsFaturamento === b.obsFaturamento &&
    a.comprovantePath === b.comprovantePath
  )
}

// ---------------------------------------------------------------------------
// Comprovante de pagamento do cliente (R6, P-26)

export const LIMITE_DO_COMPROVANTE = 10 * 1024 * 1024
export const MSG_COMPROVANTE = {
  tipo: 'O comprovante precisa ser um PDF ou uma imagem (PNG ou JPEG).',
  tamanho: 'O comprovante precisa ter no máximo 10 MB.',
} as const

type ExtensaoDoComprovante = 'pdf' | 'png' | 'jpg'

/** Tipo do arquivo pelo tipo informado e, na falta dele, pela extensão do nome; nulo = não serve. */
export function extensaoDoComprovante(arquivo: { name: string; type: string }): ExtensaoDoComprovante | null {
  if (arquivo.type === 'application/pdf') return 'pdf'
  if (arquivo.type === 'image/png') return 'png'
  if (arquivo.type === 'image/jpeg') return 'jpg'
  if (arquivo.type !== '') return null
  const nome = arquivo.name.toLowerCase()
  if (nome.endsWith('.pdf')) return 'pdf'
  if (nome.endsWith('.png')) return 'png'
  if (nome.endsWith('.jpg') || nome.endsWith('.jpeg')) return 'jpg'
  return null
}

/** Só PDF, PNG ou JPEG, até 10 MB (o bucket confere de novo). Devolve a frase do problema, ou `null`. */
export function validarComprovante(arquivo: { name: string; type: string; size: number }): string | null {
  if (extensaoDoComprovante(arquivo) === null) return MSG_COMPROVANTE.tipo
  if (arquivo.size > LIMITE_DO_COMPROVANTE) return MSG_COMPROVANTE.tamanho
  return null
}

/** Chave do comprovante no bucket `comprovantes-recebimento` (`AAAA/<código>.<ext>`), no formato que o banco aceita. */
export function chaveDoComprovante(hoje: DataISO, codigo: string, extensao: ExtensaoDoComprovante): string {
  return `${hoje.slice(0, 4)}/${codigo}.${extensao}`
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

/** Uma linha da tabela de parcelas como a pessoa a vê e digita. */
export interface LinhaDeParcelaDigitada {
  diasTexto: string
  valorTexto: string
}

export function linhasDigitadasDasParcelas(parcelas: readonly Parcela[]): LinhaDeParcelaDigitada[] {
  return parcelas.map((p) => ({ diasTexto: String(p.dias), valorTexto: formatarDecimalBR(p.valor, 2) }))
}

export interface EntradaDaCobranca {
  /** Base gravada no job (nulo = segue o cliente) e a escolhida na janela. */
  baseDoJob: BaseVencimento | null
  baseEscolhida: BaseVencimento | null
  /** As linhas da tabela como estão digitadas. */
  linhas: readonly LinhaDeParcelaDigitada[]
  /** "Voltar ao padrão da condição": ignora as linhas e vale o padrão (P-05). */
  noPadrao: boolean
  /** Parcelas gravadas no job (vigentes); nulo ou vazio = valem as da condição. */
  parcelasGravadas: readonly Parcela[] | null
  total: Centavos
  /** A condição como vale AGORA na janela (com o "Nota individual / Cliente mensal" escolhido). */
  condicao: CondicaoDasParcelas
}

export type CobrancaParaGravar =
  | {
      ok: true
      /** A cobrança é diferente da gravada: só então `salvar_cobranca_job` é chamada. */
      mudou: boolean
      base: BaseVencimento | null
      /** O que `salvar_cobranca_job` recebe; vazio = o padrão da condição. */
      parcelas: Parcela[]
      /** Há parcelas gravadas que a escolha da janela desfaz (o job deixou de poder ter parcelas). */
      desfazAjustadas: boolean
    }
  | { ok: false; mensagens: string[] }

function mesmasParcelas(a: readonly Parcela[], b: readonly Parcela[]): boolean {
  return a.length === b.length && a.every((p, i) => p.dias === b[i].dias && p.valor === b[i].valor)
}

/**
 * R13. O que a janela grava na cobrança (base e parcelas), conferido como o banco confere (`lerParcelas`).
 * - Job que não pode ter parcelas (cliente mensal, antecipado, pessoa física, sem valor): parcelas gravadas saem.
 * - Linhas iguais às que já valem (as gravadas, ou as da condição quando não há gravadas) não gravam nada: a cobrança
 *   não é congelada à toa.
 * - "Voltar ao padrão" (ou lista vazia) manda lista vazia: o banco volta às parcelas da condição.
 */
export function cobrancaParaGravar(e: EntradaDaCobranca): CobrancaParaGravar {
  const gravadas = [...(e.parcelasGravadas ?? [])].sort((a, b) => a.numero - b.numero)
  let parcelas: Parcela[]
  let desfazAjustadas = false
  const pode = podeTerParcelas({
    modo: e.condicao.modo,
    totalCentavos: e.total,
    clientePessoaFisica: e.condicao.clientePessoaFisica,
  })
  if (!pode) {
    parcelas = []
    desfazAjustadas = gravadas.length > 0
  } else {
    const lido = lerParcelas(e.noPadrao ? [] : e.linhas, e.total, e.condicao)
    if (!lido.ok) return lido
    if (lido.padrao) parcelas = []
    else if (mesmasParcelas(lido.parcelas, parcelasEfetivas(gravadas, e.total, e.condicao))) parcelas = gravadas
    else parcelas = lido.parcelas
  }
  const mudou = e.baseEscolhida !== e.baseDoJob || !mesmasParcelas(parcelas, gravadas)
  return { ok: true, mudou, base: e.baseEscolhida, parcelas, desfazAjustadas }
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

/**
 * R13. Linhas da tabela de parcelas: nº, dias, valor, vencimento previsto e situação (paga, a vencer, vencida,
 * sem vencimento). Os vencimentos são os de `vencimentosDasParcelas` (financeiro.ts), a mesma regra das listas do
 * financeiro (T-83 B3):
 * - base "entrega": liberação + dias; sem liberação, sem data. Base "nota": a emissão da nota que cobre a parcela
 *   (P-45); sem nota, sem data;
 * - nota da própria parcela com vencimento gravado: vale o gravado, em dia útil; parcela única com nota única de
 *   vencimento gravado, também; nota única com parcelas: calculado (P-10) e nunca antes da emissão (P-44).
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
  const vencimentos = vencimentosDasParcelas({ parcelas, regra, liberadoEm, semEmissao, notas, cal })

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
