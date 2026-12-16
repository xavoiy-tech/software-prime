// Regras do financeiro do cliente (T-49; docs/07, docs/14 §8): saldo, situação, Arquivo, vencimento,
// previsão de recebimento, valores com imposto e margem, somas. Tudo em reais (T-140).
// Tudo puro: datas 'YYYY-MM-DD', "hoje" sempre por parâmetro, valor em centavos junto da moeda.
// A referência de comportamento é o protótipo (finSt, arqJob, vencDe, recPrev, finCalc, sums); onde a
// spec (gestao/tarefas/T-49.md) escolheu um padrão provisório, ele está indicado no comentário da função.

import { mesDe, ultimoDiaDoMes } from './calendario'
import { type Calendario, type DataISO, ehDiaUtil, proximoDiaUtil, somarDias, validarData } from './diasUteis'
import { aplicarPercentual, type Centavos, somarValores, type Valor } from './dinheiro'
import { formatarDinheiro } from './formato'
// Ciclo de importação intencional: parcelas.ts usa `vencimentoCliente` daqui. Os dois lados só usam o outro dentro de
// funções (nada no carregamento do módulo), então a ordem de carga não importa.
import {
  type BaseVencimento,
  baseDoVencimento,
  dataBaseDoVencimento,
  distribuirPagamentos,
  type NotaDaParcela,
  type Parcela,
  type ParcelaPaga,
  parcelasEfetivas,
  parcelasSemNota,
  type RegraDoVencimento,
  regraDaCobranca,
  resumoDasParcelas,
  vencimentoSugeridoDaParcela,
} from './parcelas'

export type SituacaoFinanceira = 'Em produção' | 'Aguardando pagamento' | 'A faturar' | 'A receber' | 'Vencido' | 'Pago'

/**
 * Condição de cobrança do cliente (docs/14: `condicao_modo`, `condicao_dias`, `fora_o_mes`, `parcelas_dias`).
 * "30/60" e "30/60/90" trazem os prazos de cada parcela em `parcelasDias` (T-83 B3): viram 2 ou 3 parcelas
 * (`parcelasDoJob`), não mais um vencimento só em 30 dias.
 */
export interface CondicaoCobranca {
  modo: 'antecipado' | 'nota' | 'mensal'
  /** Dias da condição (parcela única; nas condições em parcelas, o da 1ª). */
  dias: number | null
  foraOMes: boolean
  /** Prazos de cada parcela (`condicoes_pagamento.parcelas_dias`): "30/60" = [30, 60]; nulo ou ausente = uma só. */
  parcelasDias?: readonly number[] | null
}

/** Nota ou invoice em vigor do job, com a parcela que ela cobre (T-83 B3). */
export interface NotaEmVigor {
  id: string
  /** Nulo = nota única (cobre o job inteiro, todas as parcelas). */
  parcelaNumero: number | null
  emissao: DataISO
  /** Vencimento gravado na nota; nulo = sem. */
  vencimento: DataISO | null
}

/** Tudo o que as regras de situação precisam saber do job. `pagamentos` traz só os não estornados. */
export interface JobFinanceiro {
  /** Aprovado (ou já liberado), sem cancelamento e sem aprovação desfeita. */
  ativo: boolean
  total: Valor
  pagamentos: readonly Valor[]
  condicao: CondicaoCobranca
  documentoFiscal: 'nf' | 'invoice' | 'sem'
  clientePessoaFisica: boolean
  /** Data em que o job foi liberado ao cliente; nulo = ainda não liberado. */
  liberadoEm: DataISO | null
  /** Nota ou invoice em vigor mais recente (o vencimento mora na nota, docs/14 §8). */
  nota: { vencimento: DataISO | null } | null
  /**
   * Todas as notas em vigor do job, com a parcela de cada uma (T-83 B3). Ausente = só a `nota`, como nota única
   * (o comportamento de antes das parcelas).
   */
  notas?: readonly NotaEmVigor[]
  /** Parcelas gravadas no job (`job_parcelas` vigentes); nulo, vazio ou ausente = as da condição (P-05). */
  parcelas?: readonly Parcela[] | null
  /** De onde conta o vencimento, já resolvido (`baseDoVencimento`: job, senão cliente); ausente = o padrão (P-01). */
  baseVencimento?: BaseVencimento
  /**
   * Baixa sem nota em vigor (T-168, `baixas_sem_nota` não estornada): o cliente pagou e não precisa de nota. Ausente =
   * falso. O job deixa de pedir nota (`semEmissaoDeNota`) e fica sem imposto (`impostoDoJob`).
   */
  baixaSemNota?: boolean
}

/**
 * R1. Saldo = total menos pagamentos não estornados, nunca abaixo de zero. Job não ativo tem saldo 0.
 * Pagamento acima do total dá saldo 0 (a sobra não vira crédito).
 */
export function saldoDoJob(job: Pick<JobFinanceiro, 'ativo' | 'total' | 'pagamentos'>): Centavos {
  if (!job.ativo) return 0
  const pago = somarValores(job.pagamentos, job.total.moeda).centavos
  return Math.max(0, job.total.centavos - pago)
}

/**
 * T-177 (resposta 5 da Fernanda, rodada 5). Pago a mais = o que o cliente pagou (pagamentos não estornados) acima do valor do
 * job, em centavos; zero quando pagou até o valor. O sistema só avisa: guardar como crédito ou devolver é decisão do
 * financeiro. Não mexe no saldo (que nunca fica negativo).  A tela só mostra o aviso em job ativo (o cancelado tem a lista "A devolver").
 */
export function pagoAMais(job: Pick<JobFinanceiro, 'total' | 'pagamentos'>): Centavos {
  const pago = somarValores(job.pagamentos, job.total.moeda).centavos
  return Math.max(0, pago - job.total.centavos)
}

/** "Pago a mais: R$ 20,00"; nulo quando não pagou a mais. */
export function avisoPagoAMais(job: Pick<JobFinanceiro, 'total' | 'pagamentos'>): string | null {
  const sobra = pagoAMais(job)
  return sobra > 0 ? `Pago a mais: ${formatarDinheiro(sobra, job.total.moeda)}` : null
}

/** Vencimento em sábado, domingo ou feriado passa ao próximo dia útil (T-86 R5; docs/07 "Decisões"). */
function emDiaUtil(data: DataISO, cal: Calendario): DataISO {
  return ehDiaUtil(data, cal) ? data : proximoDiaUtil(data, cal)
}

/**
 * R4. Vencimento do cliente: a contagem é em DIAS CORRIDOS (padrão provisório, pergunta 1 da T-49).
 * - "fora o mês": parte do último dia do mês da emissão e soma os dias (sem dias, vale 30).
 * - sem "fora o mês": emissão + dias; sem dias, vence na própria data.
 * O resultado passa por `emDiaUtil`.
 * Emissão vazia → null. Data inexistente (ex.: 31/02) lança erro.
 */
export function vencimentoCliente(
  emissao: DataISO | null,
  { dias, foraOMes }: { dias: number | null; foraOMes: boolean },
  cal: Calendario,
): DataISO | null {
  if (emissao === null || emissao === '') return null
  validarData(emissao)
  const corrido = foraOMes ? somarDias(ultimoDiaDoMes(mesDe(emissao)), dias || 30) : somarDias(emissao, dias || 0)
  return emDiaUtil(corrido, cal)
}

// ---------------------------------------------------------------------------
// Parcelas e base do vencimento (T-83 B3; as regras provisórias moram em parcelas.ts)

/**
 * O job não pede nota: cliente pessoa física ou documento fiscal "sem emissão" (não recebe nota e conta da liberação,
 * P-04), ou job com baixa sem nota em vigor (T-168). Ponto único de "não pede nota": a situação, as linhas de
 * "A receber", o fluxo previsto e a leitura leve herdam daqui. Com a baixa o saldo é zero (ela quita o job, P-168-04),
 * então a conta do vencimento pela liberação não chega a aparecer.
 */
export function semEmissaoDeNota(
  job: Pick<JobFinanceiro, 'clientePessoaFisica' | 'documentoFiscal' | 'baixaSemNota'>,
): boolean {
  return job.clientePessoaFisica || job.documentoFiscal === 'sem' || job.baixaSemNota === true
}

/**
 * Parcelas que valem para o job: as gravadas no job; sem elas, as da condição ("30/60" = 2, "30/60/90" = 3, valores
 * iguais com o centavo a mais na última, P-05); senão parcela única com o valor do job. Valor zero: nenhuma (P-43).
 */
export function parcelasDoJob(job: JobFinanceiro): Parcela[] {
  return parcelasEfetivas(job.parcelas ?? null, job.total.centavos, {
    modo: job.condicao.modo,
    dias: job.condicao.dias,
    parcelasDias: job.condicao.parcelasDias ?? null,
    clientePessoaFisica: job.clientePessoaFisica,
  })
}

/** Nota como as regras de vencimento a leem; `emissao` nula só quando o job veio sem a lista `notas`. */
export interface NotaParaVencimento extends NotaDaParcela {
  emissao: DataISO | null
  vencimento: DataISO | null
}

/** As notas em vigor do job; sem a lista `notas`, a `nota` como nota única (sem `id` nem emissão). */
export function notasEmVigorDoJob(job: JobFinanceiro): readonly (NotaParaVencimento & { id: string | null })[] {
  if (job.notas) return job.notas
  return job.nota ? [{ id: null, parcelaNumero: null, emissao: null, vencimento: job.nota.vencimento }] : []
}

/**
 * Condição do job e base que vale (`baseDoVencimento`; ausente no job = padrão P-01). Em "30 dias fora o mês" a base é
 * sempre a entrega (`regraDaCobranca`).
 */
export function regraDoVencimento(job: Pick<JobFinanceiro, 'condicao' | 'baseVencimento'>): RegraDoVencimento {
  return regraDaCobranca(job.condicao, baseDoVencimento(job.baseVencimento ?? null, null))
}

/**
 * Vencimento de cada parcela, na mesma posição de `parcelas` (regra única para as listas e a janela do job):
 * - nota da própria parcela com vencimento gravado: o gravado, em dia útil;
 * - parcela única com nota única de vencimento gravado: o gravado, em dia útil (como antes das parcelas);
 * - senão data-base + dias da parcela (`vencimentoDaParcela`), nunca antes da emissão da nota (P-44). Base "entrega"
 *   = liberação; base "nota" = emissão da nota que cobre a parcela (P-45); pessoa física e "sem emissão", sempre a
 *   liberação (P-04). Nota única com 2 ou mais parcelas: cada uma calculada (P-10). Sem a data-base: nulo.
 * Stand by não muda as datas.
 */
export function vencimentosDasParcelas({
  parcelas,
  regra,
  liberadoEm,
  semEmissao,
  notas,
  cal,
}: {
  parcelas: readonly Parcela[]
  regra: RegraDoVencimento
  liberadoEm: DataISO | null
  semEmissao: boolean
  notas: readonly NotaParaVencimento[]
  cal: Calendario
}): (DataISO | null)[] {
  const unica = notas.find((n) => n.parcelaNumero === null) ?? null
  return parcelas.map((p): DataISO | null => {
    const propria = notas.find((n) => n.parcelaNumero === p.numero) ?? null
    if (propria?.vencimento) return emDiaUtil(propria.vencimento, cal)
    if (parcelas.length === 1 && propria === null && unica?.vencimento) return emDiaUtil(unica.vencimento, cal)
    const emissao = (propria ?? unica)?.emissao ?? null
    const dataBase = dataBaseDoVencimento({ base: regra.base, liberadoEm, emissaoNota: emissao, semEmissao })
    return vencimentoSugeridoDaParcela(dataBase, p.dias, regra, emissao, cal)
  })
}

/** Parcela do job com o que já foi pago dela (abatido na ordem, P-12) e o vencimento. */
export interface ParcelaDoJob extends ParcelaPaga {
  vencimento: DataISO | null
}

/** Total recebido em vigor, em centavos (os pagamentos já vêm sem os estornados). */
function recebido(job: Pick<JobFinanceiro, 'pagamentos' | 'total'>): Centavos {
  return somarValores(job.pagamentos, job.total.moeda).centavos
}

/** Vencimento do job de parcela única: a regra de antes das parcelas (`vencimentoDoJob`). */
function vencimentoDaParcelaUnica(job: JobFinanceiro, cal: Calendario): DataISO | null {
  if (job.nota) return job.nota.vencimento ? emDiaUtil(job.nota.vencimento, cal) : null
  if (semEmissaoDeNota(job)) return vencimentoCliente(job.liberadoEm, job.condicao, cal)
  return null
}

/**
 * As parcelas do job com pago, saldo e vencimento, na ordem. Parcela única: o vencimento do job como antes das parcelas
 * (o da nota; sem nota, só pessoa física e "sem emissão", da liberação). Duas ou mais: `vencimentosDasParcelas`.
 */
export function parcelasComVencimento(job: JobFinanceiro, cal: Calendario): ParcelaDoJob[] {
  const parcelas = parcelasDoJob(job)
  const pagas = distribuirPagamentos(parcelas, recebido(job))
  const vencimentos =
    parcelas.length < 2
      ? parcelas.map(() => vencimentoDaParcelaUnica(job, cal))
      : vencimentosDasParcelas({
          parcelas,
          regra: regraDoVencimento(job),
          liberadoEm: job.liberadoEm,
          semEmissao: semEmissaoDeNota(job),
          notas: notasEmVigorDoJob(job),
          cal,
        })
  return pagas.map((p, i) => ({ ...p, vencimento: vencimentos[i] }))
}

/**
 * Vencimento que vale para o job.
 * - Parcela única (e job sem cobrança): o da nota, quando há nota; sem nota, só cliente pessoa física ou "sem emissão"
 *   têm vencimento (R4 sobre a liberação); os demais ainda não têm. O vencimento da nota é digitável: caindo em dia
 *   não útil, vale o próximo dia útil.
 * - Duas ou mais parcelas: o da próxima parcela em aberto (P-12); tudo pago, o da última.
 */
export function vencimentoDoJob(job: JobFinanceiro, cal: Calendario): DataISO | null {
  if (job.total.centavos <= 0) return vencimentoDaParcelaUnica(job, cal)
  const parcelas = parcelasComVencimento(job, cal)
  if (parcelas.length < 2) return vencimentoDaParcelaUnica(job, cal)
  return (parcelas.find((p) => p.saldo > 0) ?? parcelas[parcelas.length - 1]).vencimento
}

/** Parcelas que ainda pedem nota (P-11): nota única em vigor cobre todas; senão as sem nota própria. */
export function parcelasDoJobSemNota(job: JobFinanceiro): Parcela[] {
  return parcelasSemNota(parcelasDoJob(job), notasEmVigorDoJob(job))
}

function vencidoOuAReceber(vencimento: DataISO | null, hoje: DataISO): SituacaoFinanceira {
  return vencimento !== null && vencimento < hoje ? 'Vencido' : 'A receber'
}

/**
 * R2. Situação financeira, na ordem em que a primeira regra que servir vale:
 * 1) job não ativo ou total zero → null (P-43);
 * 2) PJ com nota ou invoice e alguma parcela sem nota em vigor → A faturar, mesmo pago por inteiro (T-86 R1 e R7;
 *    Provisório P-11 e P-17): no antecipado, a partir do primeiro recebimento (docs/12 §5 bug 21); nos demais, a
 *    partir da liberação. Assim a nota paga e depois estornada volta a ser pedida, e o job em "30/60" com a nota só
 *    da 1ª parcela continua em A faturar;
 * 3) saldo zero → Pago; 4) antecipado → Aguardando pagamento;
 * 5) sem nota em vigor: Em produção (não liberado) ou, para pessoa física e "sem emissão", Vencido/A receber;
 * 6) com nota → Vencido ou A receber. Com duas ou mais parcelas, Vencido quando alguma parcela vencida ainda tem
 *    saldo (o pago abate na ordem; Provisório P-12); parcela única, pelo vencimento do job, como antes.
 * Stand by não entra na conta (padrão provisório, pergunta 6 da T-49; P-28).
 */
export function situacaoFinanceira(job: JobFinanceiro, hoje: DataISO, cal: Calendario): SituacaoFinanceira | null {
  validarData(hoje)
  if (!job.ativo || job.total.centavos === 0) return null
  const saldo = saldoDoJob(job)
  const antecipado = job.condicao.modo === 'antecipado'
  const semEmissao = semEmissaoDeNota(job)
  const liberado = job.liberadoEm !== null
  const pedeNota = antecipado ? job.pagamentos.length > 0 : liberado
  const semNota = notasEmVigorDoJob(job).length === 0
  if (!semEmissao && pedeNota && parcelasDoJobSemNota(job).length > 0) return 'A faturar'
  if (saldo === 0) return 'Pago'
  if (antecipado) return 'Aguardando pagamento'
  if (semNota && !liberado) return 'Em produção'
  // Aqui só chega job com nota (de todas as parcelas), ou liberado de pessoa física ou "sem emissão".
  const parcelas = parcelasComVencimento(job, cal)
  if (parcelas.length < 2) return vencidoOuAReceber(vencimentoDoJob(job, cal), hoje)
  const resumo = resumoDasParcelas({
    parcelas,
    vencimentos: parcelas.map((p) => p.vencimento),
    pagoCentavos: recebido(job),
    hoje,
  })
  return resumo.temVencida ? 'Vencido' : 'A receber'
}

/**
 * R3. Vai para o Arquivo o job ativo e liberado cuja situação existe e não é "A faturar".
 * Job sem cobrança (valor zero) liberado também vai: não tem situação e nunca entra em "A faturar"
 * (decisão de 07/12/2026, docs/07 "Arquivo"; docs/12 §5 item 20).
 * Ficam fora: A faturar, não liberado e job não ativo.
 */
export function jobEstaNoArquivo(job: JobFinanceiro, hoje: DataISO, cal: Calendario): boolean {
  const situacao = situacaoFinanceira(job, hoje, cal)
  if (!job.ativo || job.liberadoEm === null) return false
  if (job.total.centavos === 0) return true
  return situacao !== null && situacao !== 'A faturar'
}

/** R3. "Liberados" da aba Orçamentos: job ativo, liberado e fora do Arquivo (inclui A faturar). */
export function jobEstaEmLiberados(job: JobFinanceiro, hoje: DataISO, cal: Calendario): boolean {
  return job.ativo && job.liberadoEm !== null && !jobEstaNoArquivo(job, hoje, cal)
}

export interface EntradaPrevisao {
  /** Previsão informada à mão. */
  manual: DataISO | null
  /** Vencimento da nota, se já emitida. */
  vencimentoNota: DataISO | null
  condicao: CondicaoCobranca
  aprovadoEm: DataISO | null
  /** Dia da liberação ao cliente; nulo = ainda não liberado. */
  liberadoEm: DataISO | null
  /** Prazo do job; sem prazo, a base é hoje. */
  prazo: DataISO | null
}

/**
 * R5. Previsão de recebimento, nesta ordem: a informada à mão; o vencimento da nota; antecipado = data da
 * aprovação; senão base = liberação (job liberado), ou o prazo (não liberado), ou hoje (sem prazo), e, no modo
 * mensal, fim do mês da base + dias (padrão 30), nos demais, R4 sobre a base. Valor de dias 0 ou vazio no mensal
 * vale 30 (pergunta 7 da T-49). Provisório P-34: liberado conta da liberação; não liberado, do prazo.
 */
export function previsaoRecebimento(entrada: EntradaPrevisao, hoje: DataISO, cal: Calendario): DataISO | null {
  validarData(hoje)
  if (entrada.manual) return entrada.manual
  if (entrada.vencimentoNota) return emDiaUtil(entrada.vencimentoNota, cal)
  const { condicao } = entrada
  if (condicao.modo === 'antecipado') return entrada.aprovadoEm
  const base = entrada.liberadoEm || entrada.prazo || hoje
  if (condicao.modo === 'mensal') return vencimentoCliente(base, { dias: condicao.dias, foraOMes: true }, cal)
  return vencimentoCliente(base, { dias: condicao.dias, foraOMes: condicao.foraOMes }, cal)
}

/** R5. A previsão só é gravada quando difere da automática; igual (ou vazia) → null. */
export function previsaoParaGravar(manual: DataISO | null, automatica: DataISO | null): DataISO | null {
  return manual && manual !== automatica ? manual : null
}

/**
 * Imposto padrão inicial (escala 2: 18% = 1800), o mesmo número que a migração da T-168 grava em Configurações.
 * Só documenta o valor inicial e serve aos testes: NUNCA usar como reserva quando o padrão vier vazio (AGENTS 10:
 * configuração mora no banco). O banco garante que o padrão nunca é vazio (`not null default 18`, migração
 * 20261214200000_imposto_padrao_fixo.sql); padrão ausente na leitura é erro a mostrar, não 18% em silêncio.
 */
export const IMPOSTO_PADRAO_INICIAL = 1800

/** Por que o job não tem imposto: invoice de empresa de fora ou baixa sem nota em vigor; nulo = tem imposto. */
export type MotivoSemImposto = 'invoice' | 'sem-nota'

/**
 * Imposto do job (T-168; escala 2): o padrão de Configurações, igual para todo job. Zero, com o motivo, em invoice de
 * empresa de fora e em job com baixa sem nota em vigor (a baixa vence: invoice pago sem nota diz "sem-nota").
 * - Provisório P-168-01 (pergunta a): pessoa física paga o imposto.
 * - Provisório P-168-02 (pergunta d): cliente "sem emissão de nota" paga o imposto (só invoice e baixa sem nota ficaram
 *   de fora).
 * - Provisório P-168-03 (pergunta c): todo job usa o padrão ATUAL, inclusive os já faturados; mudar o padrão muda as
 *   contas dos jobs antigos. O percentual gravado no job (`jobs.imposto_pct`, só dado de teste da homologação) não entra
 *   aqui: fica no banco, sem uso, e nenhuma linha é apagada nem reescrita.
 * Padrão fora de 0 a 100% (ou com mais de 2 casas) é erro de quem chama: o banco não deixa gravar.
 */
export function impostoDoJob(e: {
  padraoPct: number
  documentoFiscal: JobFinanceiro['documentoFiscal']
  baixaSemNota?: boolean
}): { pct: number; semImposto: MotivoSemImposto | null } {
  if (!Number.isSafeInteger(e.padraoPct) || e.padraoPct < 0 || e.padraoPct > 10000) {
    throw new RangeError(`Imposto padrão inválido: ${e.padraoPct}`)
  }
  if (e.baixaSemNota === true) return { pct: 0, semImposto: 'sem-nota' }
  if (e.documentoFiscal === 'invoice') return { pct: 0, semImposto: 'invoice' }
  return { pct: e.padraoPct, semImposto: null }
}

export interface ValoresDoJob {
  bruto: Valor
  imposto: Valor
  liquido: Valor
  /** Custos com fornecedor, somados. */
  custos: Valor
  /** Líquido menos custos. */
  margem: Valor
}

/**
 * R6. Bruto = total; imposto = bruto × % (meio centavo para cima); líquido = bruto − imposto;
 * margem = líquido − custos (tudo em reais).
 */
export function calcularValoresDoJob(entrada: {
  total: Valor
  impostoPct: number
  custos: readonly Valor[]
}): ValoresDoJob {
  const { total, impostoPct, custos } = entrada
  const moeda = total.moeda
  const imposto = aplicarPercentual(total.centavos, impostoPct)
  const liquido = total.centavos - imposto
  const totalCustos = somarValores(custos, moeda).centavos
  return {
    bruto: { centavos: total.centavos, moeda },
    imposto: { centavos: imposto, moeda },
    liquido: { centavos: liquido, moeda },
    custos: { centavos: totalCustos, moeda },
    margem: { centavos: liquido - totalCustos, moeda },
  }
}

/** R7. Soma em reais de uma lista de valores (cada um já é R$; outra moeda é erro, nunca é somada em silêncio). */
export function somaEmReais(valores: readonly Valor[]): Centavos {
  return somarValores(valores, 'BRL').centavos
}
