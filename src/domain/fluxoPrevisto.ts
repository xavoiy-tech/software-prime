/**
 * Fluxo previsto de entradas e saídas (T-92, parte A; gestao/tarefas/T-92.md R1 a R12; docs/07 "Decisões da 1ª rodada").
 * Funções puras, sem banco e sem tela. O protótipo não tem fluxo de caixa: cada linha usa a regra que já está na main
 * (`recebimentos.ts`, `financeiro.ts`, `parcelas.ts`, `contasAPagar.ts`, `pagamentoFornecedor.ts`) e este arquivo só
 * junta as duas pontas por data. Nada é recalculado por conta própria: vencimento do cliente, parcelas, saldo e
 * vencimento do fornecedor vêm dessas funções.
 *
 * Tudo em reais (T-140) e em centavos inteiros (AGENTS.md regra 3): nenhuma divisão, nenhum `float`. "Hoje" e o
 * calendário de feriados chegam por parâmetro. Os vencimentos que vêm das funções acima já estão em dia útil; a previsão
 * manual e a data da aprovação passam por `paraDiaUtil` (R6).
 *
 * Regras provisórias (rodada 5 com a Fernanda; cada uma num ponto só, marcada "Provisório P-92-xx"):
 * - P-92-01: o saldo acumulado é só o movimento (entradas menos saídas), sem saldo de banco.
 * - P-92-02: horizontes e períodos (`HORIZONTES`; semana de segunda a domingo).
 * - P-92-03: job em produção entra como previsão (`confirmado: false`), pelo prazo do job mais os dias da condição.
 * - P-92-04: previsão manual em job com parcelas vale para a próxima parcela em aberto.
 * - P-92-05: parte de fornecedor ainda aberta vence no prazo da parte (ou do job) mais o "quando pagar".
 * - P-92-06: parcela sem nota conta da entrega; com base "nota" e sem nota, fica sem data.
 * - P-92-07: job em stand by fica fora das previsões (ver P-92-13 para o que continua).
 * - P-92-08: custo "a informar", equipe interna e o que já foi pago ficam fora.
 * - P-92-10: impostos e despesas fixas não entram.
 * Decisões extras do executor (revisão do PR #163, D3), para virarem perguntas abertas na spec:
 * - P-92-11: previsão (job em produção, parte aberta de fornecedor) que cairia antes de hoje vai para o primeiro dia útil
 *   de hoje em diante, em vez de inflar o "Atrasado" (job em produção não está vencido em lista nenhuma).
 * - P-92-12: cliente antecipado com saldo conta como confirmado (a data é a da aprovação, não depende da entrega).
 * - P-92-13: stand by tira do fluxo só as previsões de job em produção e as partes abertas de fornecedor. Continuam: o
 *   antecipado que ainda não pagou, as parcelas cobradas ou a faturar e os custos já concluídos a pagar (as listas
 *   atuais não escondem job em stand by).
 * - P-92-14: parcela "A faturar" (liberada, sem nota) já vencida não vai para "Atrasado" (a Prime ainda não emitiu a
 *   nota): conta como previsão de data e vai para o primeiro dia útil de hoje em diante. Continua confirmada (trabalho
 *   já entregue), então o botão "incluir jobs em produção" não a esconde.
 * - P-92-15: job ou trabalho com dado ruim (valor ou moeda inesperados, data inexistente) é ignorado e contado à parte
 *   (`comProblema`); nunca derruba a seção inteira.
 */

import { mesDe, nomeDoMes, segundaDaSemana, somarMeses, ultimoDiaDoMes } from './calendario'
import {
  aguardandoAprovacao,
  type ItemAPagar,
  itensAPagar,
  type OrigemAPagar,
  semValorCalculado,
  totalQueFalta,
  valorQueFalta,
} from './contasAPagar'
import {
  baseDeContagem,
  type Calendario,
  type DataISO,
  ehDiaUtil,
  proximoDiaUtil,
  somarDias,
  validarData,
} from './diasUteis'
import type { Centavos } from './dinheiro'
import {
  notasEmVigorDoJob,
  parcelasComVencimento,
  parcelasDoJob,
  previsaoRecebimento,
  regraDoVencimento,
  type SituacaoFinanceira,
  saldoDoJob,
  semEmissaoDeNota,
  situacaoFinanceira,
  somaEmReais,
  vencimentosDasParcelas,
} from './financeiro'
import { formatarDataCurta } from './formato'
import { vencimentoFornecedor } from './pagamentoFornecedor'
import type { JobDoReceber } from './recebimentos'

// ---------------------------------------------------------------------------
// Regras provisórias

export type VisaoDoFluxo = 'semana' | 'mes'

/** A Fernanda quer a previsão por mês (T-159): a tela abre em 6 meses; a visão por semana é a segunda opção. */
export const VISAO_INICIAL: VisaoDoFluxo = 'mes'

/**
 * Provisório P-92-02: por semana, as próximas 13 semanas (opções 4, 8 e 13); por mês, os próximos 6 meses (opções 3, 6
 * e 12). O período que contém hoje conta como o primeiro.
 */
export const HORIZONTES: Record<VisaoDoFluxo, { opcoes: readonly number[]; padrao: number }> = {
  semana: { opcoes: [4, 8, 13], padrao: 13 },
  mes: { opcoes: [3, 6, 12], padrao: 6 },
}

/** Janela dos indicadores do alto da seção ("nos próximos 30 dias"). */
export const DIAS_DOS_INDICADORES = 30

// ---------------------------------------------------------------------------
// Lançamentos

export type SentidoDoLancamento = 'entrada' | 'saida'

/**
 * De onde vem a entrada: `cobrada` = nota emitida (ou cliente sem emissão já liberado), `a-faturar` = job liberado
 * ainda sem nota, `em-producao` = previsão de job ainda em produção, `antecipado` = cliente que paga antes de produzir.
 */
export type FaseDaEntrada = 'cobrada' | 'a-faturar' | 'em-producao' | 'antecipado'

export interface OrigemDaEntrada {
  tipo: 'cliente'
  fase: FaseDaEntrada
  jobId: string
  clienteId: string
  /** Nota que cobra a parcela; nulo = sem nota. */
  notaId: string | null
  /** Número da parcela ("2ª de 3"); nulo = o job tem uma só (ou é antecipado). */
  parcelaNumero: number | null
  totalDeParcelas: number
}

export interface OrigemDaSaida {
  tipo: 'fornecedor'
  /** Nulo só na previsão de parte ainda sem executor. */
  fornecedorId: string | null
  jobId: string
  jobNumero: number
  jobRotulo: string
  processo: string
  /** Chave única do trabalho (`OrigemDoJob.chave`). */
  chave: string
}

export interface LancamentoPrevisto {
  sentido: SentidoDoLancamento
  /** Dia útil do vencimento ou da previsão; nulo = sem data (fica fora do fluxo e é avisado, R7). */
  data: DataISO | null
  /** Sempre maior que zero (R7: nunca R$ 0,00). */
  valor: Centavos
  /**
   * Falso = só previsão de job ainda em produção (P-92-03, P-92-05); `incluirPrevisoes: false` tira esses.
   * Verdadeiro = nota emitida, trabalho já entregue ou pago adiantado (a data não depende de adivinhar a entrega).
   */
  confirmado: boolean
  origem: OrigemDaEntrada | OrigemDaSaida
}

/** Sábado, domingo e feriado passam ao próximo dia útil (R6). */
function paraDiaUtil(data: DataISO, cal: Calendario): DataISO {
  return ehDiaUtil(data, cal) ? data : proximoDiaUtil(data, cal)
}

/**
 * Provisório P-92-11 (vale para P-92-03, P-92-05 e, na parcela a faturar, P-92-14): data que não é de nota emitida nunca
 * cai antes de hoje. Job ainda em produção (ou sem nota) não deve nada vencido; a data atrasada vai para o primeiro dia
 * útil de hoje em diante, em vez de inflar o "Atrasado", que assim bate com os "Vencidos" das listas.
 */
function previsaoDeHojeEmDiante(data: DataISO | null, hoje: DataISO, cal: Calendario): DataISO | null {
  if (data === null) return null
  return data < hoje ? baseDeContagem(hoje, cal) : data
}

// ---------------------------------------------------------------------------
// Entradas

/** O job como o fluxo o lê: o do "A receber" mais o que falta para prever (T-92 B estende a leitura). */
export interface JobParaOFluxo extends JobDoReceber {
  /** Dia da aprovação (a data do cliente antecipado). */
  aprovadoEm: DataISO | null
  /** Prazo do job; nulo = sem prazo (a previsão conta de hoje). */
  prazo: DataISO | null
  /** Previsão de recebimento informada à mão (`jobs.previsao_recebimento`, T-49). */
  previsaoManual: DataISO | null
  /** Provisório P-92-13: job em stand by perde só as previsões de job em produção. */
  emStandBy: boolean
}

/**
 * Números das parcelas com saldo que o cliente já está cobrado, pelo mesmo critério das listas "A receber" e
 * "Vencidos" (`linhasAReceber`): parcela única na situação "A receber" ou "Vencido"; em parcelas, a que tem nota
 * (própria ou única) ou é de cliente "sem emissão" já liberado. O resto ainda espera nota ou entrega.
 */
function parcelasCobradas(
  job: JobParaOFluxo,
  parcelas: ReturnType<typeof parcelasComVencimento>,
  hoje: DataISO,
  cal: Calendario,
): Set<number> {
  const comSaldo = parcelas.filter((p) => p.saldo > 0)
  if (parcelas.length < 2) {
    const situacao: SituacaoFinanceira | null = situacaoFinanceira(job, hoje, cal)
    return situacao === 'A receber' || situacao === 'Vencido' ? new Set(comSaldo.map((p) => p.numero)) : new Set()
  }
  const semEmissao = semEmissaoDeNota(job)
  if (semEmissao && job.liberadoEm === null) return new Set()
  const notas = notasEmVigorDoJob(job)
  const temUnica = notas.some((n) => n.parcelaNumero === null)
  return new Set(
    comSaldo
      .filter((p) => semEmissao || temUnica || notas.some((n) => n.parcelaNumero === p.numero))
      .map((p) => p.numero),
  )
}

/** A nota que cobra a parcela: a própria, senão a única, senão a do job. */
function notaDaParcela(job: JobParaOFluxo, numero: number): string | null {
  const notas = notasEmVigorDoJob(job)
  const nota = notas.find((n) => n.parcelaNumero === numero) ?? notas.find((n) => n.parcelaNumero === null)
  return nota ? (nota.id ?? job.notaId) : job.notaId
}

function entradasDoJob(job: JobParaOFluxo, hoje: DataISO, cal: Calendario): LancamentoPrevisto[] {
  const lancamentos = entradasDoJobSemStandBy(job, hoje, cal)
  // Provisório P-92-13: stand by tira só a previsão de job em produção; o resto continua devido.
  return job.emStandBy ? lancamentos.filter((l) => (l.origem as OrigemDaEntrada).fase !== 'em-producao') : lancamentos
}

function entradasDoJobSemStandBy(job: JobParaOFluxo, hoje: DataISO, cal: Calendario): LancamentoPrevisto[] {
  if (!job.ativo || job.total.centavos <= 0) return []
  somaEmReais([job.total]) // só reais (T-140): outra moeda é erro, nunca é somada em silêncio
  const base = { sentido: 'entrada' as const }
  const origemBase = { tipo: 'cliente' as const, jobId: job.id, clienteId: job.clienteId }

  // Cliente antecipado: o que falta pagar vence na aprovação (ou na previsão manual); parcelas não existem aqui.
  if (job.condicao.modo === 'antecipado') {
    const saldo = saldoDoJob(job)
    if (saldo <= 0) return []
    const data = previsaoRecebimento(
      {
        manual: job.previsaoManual,
        vencimentoNota: null,
        condicao: job.condicao,
        aprovadoEm: job.aprovadoEm,
        liberadoEm: null,
        prazo: null,
      },
      hoje,
      cal,
    )
    return [
      {
        ...base,
        data: data === null ? null : paraDiaUtil(data, cal),
        valor: saldo,
        confirmado: true, // Provisório P-92-12
        origem: { ...origemBase, fase: 'antecipado', notaId: job.notaId, parcelaNumero: null, totalDeParcelas: 1 },
      },
    ]
  }

  const parcelas = parcelasComVencimento(job, cal)
  const comSaldo = parcelas.filter((p) => p.saldo > 0)
  if (comSaldo.length === 0) return []
  const cobradas = parcelasCobradas(job, parcelas, hoje, cal)
  const liberado = job.liberadoEm !== null
  const semNota = vencimentosDasParcelas({
    parcelas: parcelasDoJob(job),
    regra: regraDoVencimento(job),
    liberadoEm: job.liberadoEm,
    semEmissao: semEmissaoDeNota(job),
    notas: [],
    cal,
  })
  const proximaEmAberto = comSaldo[0].numero

  return comSaldo.map((p): LancamentoPrevisto => {
    const cobrada = cobradas.has(p.numero)
    const fase: FaseDaEntrada = cobrada ? 'cobrada' : liberado ? 'a-faturar' : 'em-producao'
    const confirmado = fase !== 'em-producao'

    let data: DataISO | null
    if (job.previsaoManual && p.numero === proximaEmAberto) {
      // Provisório P-92-04: a previsão manual vale para a próxima parcela em aberto; as seguintes seguem o cálculo.
      data = paraDiaUtil(job.previsaoManual, cal)
    } else if (cobrada) {
      data = p.vencimento
    } else if (liberado) {
      // Provisório P-92-06: sem nota, conta da entrega + dias da parcela; base "nota" sem nota fica sem data.
      data = semNota[parcelas.findIndex((x) => x.numero === p.numero)] ?? null
    } else {
      // Provisório P-92-03: prazo do job (ou hoje) + dias da parcela, na mesma conta de `previsaoRecebimento`.
      data = previsaoRecebimento(
        {
          manual: null,
          vencimentoNota: null,
          condicao: { ...job.condicao, dias: p.dias },
          aprovadoEm: job.aprovadoEm,
          liberadoEm: null,
          prazo: job.prazo,
        },
        hoje,
        cal,
      )
    }
    // Provisório P-92-11 e P-92-14: o que ainda não tem nota não fica em "Atrasado".
    if (fase !== 'cobrada') data = previsaoDeHojeEmDiante(data, hoje, cal)

    return {
      ...base,
      data,
      valor: p.saldo,
      confirmado,
      origem: {
        ...origemBase,
        fase,
        notaId: cobrada ? notaDaParcela(job, p.numero) : null,
        parcelaNumero: parcelas.length > 1 ? p.numero : null,
        totalDeParcelas: parcelas.length,
      },
    }
  })
}

/**
 * R3 e R10. O que falta receber dos clientes, uma linha por parcela com saldo (parcela única = uma linha).
 * - Cobrada (nota emitida, ou cliente "sem emissão" liberado): o vencimento de `parcelasComVencimento`, o mesmo das listas
 *   "A receber" e "Vencidos".
 * - Liberada e ainda sem nota ("A faturar"): entrega + dias da parcela (P-92-06); base "nota" sem nota = sem data. Já
 *   vencida, vai para o primeiro dia útil de hoje em diante, nunca para "Atrasado" (P-92-14).
 * - Job ainda em produção: prazo do job + dias da parcela (sem prazo, de hoje), marcada como previsão (P-92-03).
 * - Cliente antecipado com saldo: a data da aprovação (a que já passou cai em "Atrasado").
 * - Previsão manual do job: vale para a próxima parcela em aberto (P-92-04), em dia útil.
 * Fica de fora: job inativo, a previsão de job em stand by (P-92-13), sem cobrança (valor zero, P-43) e o que já foi pago. O pago abate
 * as parcelas na ordem (P-12); o recebimento estornado já não vem em `pagamentos`, então a parcela volta a ser prevista.
 */
export function entradasPrevistas(
  jobs: readonly JobParaOFluxo[],
  hoje: DataISO,
  cal: Calendario,
): LancamentoPrevisto[] {
  return lerEntradas(jobs, hoje, cal).lancamentos
}

/** Um job (ou trabalho de fornecedor) que não pôde ser lido: fica fora do fluxo e é contado (P-92-15). */
export interface ItemComProblema {
  jobId: string
  /** `OrigemParaOFluxo.chave` do trabalho; nulo quando o problema é do job inteiro (entradas). */
  chave: string | null
}

/**
 * `entradasPrevistas` com o aviso do que não foi lido. Provisório P-92-15: job com dado ruim (moeda ou valor inesperados,
 * data inexistente) é ignorado inteiro e vai para `comProblema`; os demais seguem. `hoje` inválido continua sendo erro
 * (é de quem chama, não do job).
 */
export function lerEntradas(
  jobs: readonly JobParaOFluxo[],
  hoje: DataISO,
  cal: Calendario,
): { lancamentos: LancamentoPrevisto[]; comProblema: ItemComProblema[] } {
  validarData(hoje)
  const lancamentos: LancamentoPrevisto[] = []
  const comProblema: ItemComProblema[] = []
  for (const job of jobs) {
    try {
      lancamentos.push(...entradasDoJob(job, hoje, cal))
    } catch {
      comProblema.push({ jobId: job.id, chave: null })
    }
  }
  return { lancamentos, comProblema }
}

// ---------------------------------------------------------------------------
// Saídas

/** O trabalho do fornecedor como o fluxo o lê: o de `OrigemDoJob` mais o prazo da parte e do job (T-92 B estende). */
export interface OrigemParaOFluxo extends OrigemAPagar {
  /** Única entre todos os trabalhos. */
  chave: string
  jobId: string
  jobNumero: number
  jobRotulo: string
  processo: string
  /** `job_etapa_partes.prazo`; nulo = sem prazo na parte. */
  prazoDaParte: DataISO | null
  /** Prazo do job, a segunda opção para a data prevista de conclusão. */
  prazoDoJob: DataISO | null
  /** Provisório P-92-13: parte aberta de job em stand by fica fora da previsão (o concluído continua devido). */
  emStandBy: boolean
}

function saidaDe(o: OrigemParaOFluxo, data: DataISO | null, valor: Centavos, confirmado: boolean): LancamentoPrevisto {
  return {
    sentido: 'saida',
    data,
    valor,
    confirmado,
    origem: {
      tipo: 'fornecedor',
      fornecedorId: o.fornecedorId,
      jobId: o.jobId,
      jobNumero: o.jobNumero,
      jobRotulo: o.jobRotulo,
      processo: o.processo,
      chave: o.chave,
    },
  }
}

/**
 * R4. O que falta pagar aos fornecedores externos.
 * - Concluído, ainda não pago e com valor (`itensAPagar`): vence na data do fornecedor, já em dia útil. O pago e o custo
 *   zero ficam fora; o pagamento estornado volta a ser previsto (o custo deixa de ser "pago"). O de tradutor "mediante
 *   aprovação" ainda sem a marcação do consultor (T-169 C) entra com o valor e sem data (`aguardandoAprovacao`).
 * - Parte ainda aberta de job em produção, com valor calculado (a mesma conta de `previstosEmProducao`, "Previsto (em
 *   produção)"): prazo da parte, senão o do job, mais o "quando pagar" do fornecedor (`vencimentoFornecedor`); sem
 *   nenhum prazo, sem data (P-92-05). Marcada como previsão. A de tradutor "adiantado" cai hoje e, com
 *   uma parte já adiantada, o resto cai no prazo (T-198).
 * Fica de fora o concluído sem valor calculado (`semValorCalculado`, que a tela só conta), a equipe interna (sem custo) e
 * a parte aberta de job em stand by (P-92-13). O concluído em job em stand by continua devido ao fornecedor.
 */
export function saidasPrevistas(
  origens: readonly OrigemParaOFluxo[],
  hoje: DataISO,
  cal: Calendario,
): LancamentoPrevisto[] {
  return lerSaidas(origens, hoje, cal).lancamentos
}

/** Parte aberta de job em produção, com valor: a previsão (a mesma conta de `previstosEmProducao`). */
function saidaAberta(o: OrigemParaOFluxo, hoje: DataISO, cal: Calendario): LancamentoPrevisto[] {
  const { concluidaEm, jobEmProducao } = o
  if (concluidaEm !== null || !jobEmProducao || o.emStandBy) return []
  const falta = valorQueFalta(o)
  const valor = falta === null ? 0 : somaEmReais([falta])
  if (valor <= 0) return []
  // Provisório (T-198): o tradutor "adiantado" recebe antes do trabalho: o que ainda não foi pago cai hoje, não no prazo.
  // Depois da primeira parte adiantada, o resto cai no dia previsto de conclusão ("uma parte antes e o resto depois").
  const semAdiantamento = (o.adiantado ?? 0) === 0
  const dataPrevista = o.quandoPagar.modo === 'antecipado' && semAdiantamento ? hoje : (o.prazoDaParte ?? o.prazoDoJob)
  const vencimento =
    dataPrevista === null ? null : vencimentoFornecedor(dataPrevista, o.quandoPagar.modo, o.quandoPagar.dias, cal)
  return [saidaDe(o, previsaoDeHojeEmDiante(vencimento, hoje, cal), valor, false)]
}

/**
 * `saidasPrevistas` com o aviso do que não foi lido. Provisório P-92-15: trabalho com dado ruim (moeda ou valor
 * inesperados, data inexistente) é ignorado e vai para `comProblema`; os demais seguem. Primeiro vêm os concluídos, depois
 * as previsões.
 */
export function lerSaidas(
  origens: readonly OrigemParaOFluxo[],
  hoje: DataISO,
  cal: Calendario,
): { lancamentos: LancamentoPrevisto[]; comProblema: ItemComProblema[] } {
  validarData(hoje)
  const concluidas: LancamentoPrevisto[] = []
  const abertas: LancamentoPrevisto[] = []
  const comProblema: ItemComProblema[] = []
  for (const o of origens) {
    try {
      const doTrabalho = itensAPagar([o], cal).map((i: ItemAPagar<OrigemParaOFluxo>) =>
        saidaDe(i, i.vencimento, somaEmReais([i.valor]), true),
      )
      // T-169 C: "mediante aprovação" concluído e sem a marcação do consultor: o valor entra sem data (não se inventa).
      const semData = aguardandoAprovacao([o]).map((a) => saidaDe(a, null, totalQueFalta([a]), true))
      const previstas = saidaAberta(o, hoje, cal)
      concluidas.push(...doTrabalho, ...semData)
      abertas.push(...previstas)
    } catch {
      comProblema.push({ jobId: o.jobId, chave: o.chave })
    }
  }
  return { lancamentos: [...concluidas, ...abertas], comProblema }
}

/** R7. Quantos trabalhos concluídos ainda não têm valor calculado: não entram no fluxo, só no aviso. */
export function contarSemValorCalculado(origens: readonly OrigemParaOFluxo[]): number {
  return semValorCalculado(origens).length
}

// ---------------------------------------------------------------------------
// Períodos

export interface TotaisDoFluxo {
  entradas: Centavos
  saidas: Centavos
  /** Entradas menos saídas (pode ser negativo). */
  saldo: Centavos
}

export interface LinhaDoFluxo extends TotaisDoFluxo {
  /** Saldo corrente desde a coluna "Atrasado" até esta (P-92-01: só movimento, sem saldo de banco). */
  acumulado: Centavos
  /** Os lançamentos da linha, por data (entrada antes de saída no mesmo dia). */
  lancamentos: LancamentoPrevisto[]
}

/** R8. Primeira coluna: o que venceu antes de hoje e não foi pago. Abre o saldo acumulado. */
export type Atrasado = LinhaDoFluxo

export interface Periodo extends LinhaDoFluxo {
  visao: VisaoDoFluxo
  /** Primeiro dia do período (o primeiro período começa em hoje). */
  inicio: DataISO
  /** Último dia do período (domingo na visão por semana, último dia do mês na por mês). */
  fim: DataISO
  /** `textoDoPeriodo`. */
  rotulo: string
}

/** Lançamentos que ficam fora dos totais, só avisados. */
export interface ForaDoFluxo {
  quantidade: number
  entradas: Centavos
  saidas: Centavos
}

export interface FluxoPrevisto {
  visao: VisaoDoFluxo
  atrasado: Atrasado
  /** Seguidos, sem buracos: período sem lançamento aparece com zeros. */
  periodos: Periodo[]
  /** R7. Sem data: não entram nos totais (a tela avisa com a contagem e o valor das entradas). */
  semData: ForaDoFluxo
  /** Depois do último período mostrado: não entram nos totais. */
  alemDoHorizonte: ForaDoFluxo
  /** Atrasado mais todos os períodos mostrados. O saldo é o acumulado do último período. */
  total: TotaisDoFluxo
}

/** Rótulo curto de uma data, com o ano quando ele muda ao longo do período. */
function textoDeDatas(inicio: DataISO, fim: DataISO): string {
  return inicio.slice(0, 4) === fim.slice(0, 4)
    ? `${formatarDataCurta(inicio)} a ${formatarDataCurta(fim)}`
    : `${formatarDataCurta(inicio)}/${inicio.slice(0, 4)} a ${formatarDataCurta(fim)}/${fim.slice(0, 4)}`
}

/**
 * "Semana de 14/12 a 20/12" (com o ano dos dois lados quando a semana vira o ano) ou "Dezembro de 2026". O mês usa o
 * mês civil do início do período.
 */
export function textoDoPeriodo(periodo: Pick<Periodo, 'visao' | 'inicio' | 'fim'>): string {
  if (periodo.visao === 'semana') return `Semana de ${textoDeDatas(periodo.inicio, periodo.fim)}`
  const mes = mesDe(periodo.inicio)
  const nome = nomeDoMes(mes)
  return `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${mes.slice(0, 4)}`
}

/**
 * Os `horizonte` períodos a partir de hoje, sem buracos. Semana: de segunda a domingo; o primeiro começa em hoje e vai
 * até o domingo. Mês: civil; o primeiro começa em hoje e vai até o último dia do mês (Provisório P-92-02).
 */
function periodosAPartirDe(hoje: DataISO, visao: VisaoDoFluxo, horizonte: number): Omit<Periodo, keyof LinhaDoFluxo>[] {
  const lista: Omit<Periodo, keyof LinhaDoFluxo>[] = []
  if (visao === 'semana') {
    let inicio = hoje
    for (let i = 0; i < horizonte; i++) {
      const fim = somarDias(segundaDaSemana(inicio), 6)
      lista.push({ visao, inicio, fim, rotulo: textoDoPeriodo({ visao, inicio, fim }) })
      inicio = somarDias(fim, 1)
    }
    return lista
  }
  let mes = mesDe(hoje)
  for (let i = 0; i < horizonte; i++) {
    const inicio = i === 0 ? hoje : `${mes}-01`
    const fim = ultimoDiaDoMes(mes)
    lista.push({ visao, inicio, fim, rotulo: textoDoPeriodo({ visao, inicio, fim }) })
    mes = somarMeses(mes, 1)
  }
  return lista
}

function exigirLancamento(l: LancamentoPrevisto): void {
  if (!Number.isSafeInteger(l.valor) || l.valor < 0) throw new RangeError(`Valor do lançamento inválido: ${l.valor}`)
  if (l.data !== null) validarData(l.data)
}

function totaisDe(lancamentos: readonly LancamentoPrevisto[]): TotaisDoFluxo {
  let entradas = 0
  let saidas = 0
  for (const l of lancamentos) {
    if (l.sentido === 'entrada') entradas += l.valor
    else saidas += l.valor
  }
  return { entradas, saidas, saldo: entradas - saidas }
}

function emOrdemDeData(lancamentos: LancamentoPrevisto[]): LancamentoPrevisto[] {
  return lancamentos
    .map((l, i) => ({ l, i }))
    .sort(
      (a, b) =>
        (a.l.data ?? '').localeCompare(b.l.data ?? '') ||
        (a.l.sentido === b.l.sentido ? 0 : a.l.sentido === 'entrada' ? -1 : 1) ||
        a.i - b.i,
    )
    .map(({ l }) => l)
}

/** Lançamentos de valor zero não existem no fluxo (R7); `incluirPrevisoes: false` tira o que não é confirmado. */
function doFluxo(lancamentos: readonly LancamentoPrevisto[], incluirPrevisoes: boolean): LancamentoPrevisto[] {
  for (const l of lancamentos) exigirLancamento(l)
  return lancamentos.filter((l) => l.valor > 0 && (incluirPrevisoes || l.confirmado))
}

/**
 * R5 a R8. Junta entradas e saídas por período.
 * - "Atrasado": data antes de hoje (R8), abre o saldo acumulado.
 * - Períodos seguidos a partir de hoje (`horizonte` deles); a data de cada lançamento já é dia útil, então cai sempre na
 *   semana ou no mês certo.
 * - Sem data: contados à parte, fora dos totais (R7). Depois do último período: idem.
 * - `incluirPrevisoes: false` tira o que é só previsão (`confirmado: false`), antes de qualquer conta.
 * Somas em centavos inteiros. O acumulado de cada período é o do anterior mais o saldo dele (começando em "Atrasado").
 */
export function periodosDoFluxo({
  lancamentos,
  hoje,
  visao,
  horizonte,
  incluirPrevisoes,
}: {
  lancamentos: readonly LancamentoPrevisto[]
  hoje: DataISO
  visao: VisaoDoFluxo
  horizonte: number
  incluirPrevisoes: boolean
}): FluxoPrevisto {
  validarData(hoje)
  if (!Number.isInteger(horizonte) || horizonte < 1) throw new RangeError(`Horizonte inválido: ${horizonte}`)
  const valem = doFluxo(lancamentos, incluirPrevisoes)

  const atrasados: LancamentoPrevisto[] = []
  const semData: LancamentoPrevisto[] = []
  const alem: LancamentoPrevisto[] = []
  const porPeriodo = periodosAPartirDe(hoje, visao, horizonte).map((p) => ({
    p,
    lancamentos: [] as LancamentoPrevisto[],
  }))
  const ultimoDia = porPeriodo[porPeriodo.length - 1].p.fim
  for (const l of valem) {
    if (l.data === null) semData.push(l)
    else if (l.data < hoje) atrasados.push(l)
    else if (l.data > ultimoDia) alem.push(l)
    else
      (
        porPeriodo.find(
          ({ p }) => l.data !== null && l.data >= p.inicio && l.data <= p.fim,
        ) as (typeof porPeriodo)[number]
      ).lancamentos.push(l)
  }

  const fora = (lista: LancamentoPrevisto[]): ForaDoFluxo => {
    const { entradas, saidas } = totaisDe(lista)
    return { quantidade: lista.length, entradas, saidas }
  }
  const atrasado: Atrasado = {
    ...totaisDe(atrasados),
    acumulado: totaisDe(atrasados).saldo,
    lancamentos: emOrdemDeData(atrasados),
  }
  let acumulado = atrasado.acumulado
  const periodos = porPeriodo.map(({ p, lancamentos: doPeriodo }): Periodo => {
    const totais = totaisDe(doPeriodo)
    acumulado += totais.saldo
    return { ...p, ...totais, acumulado, lancamentos: emOrdemDeData(doPeriodo) }
  })
  const entradas = periodos.reduce((soma, p) => soma + p.entradas, atrasado.entradas)
  const saidas = periodos.reduce((soma, p) => soma + p.saidas, atrasado.saidas)
  return {
    visao: visao,
    atrasado,
    periodos,
    semData: fora(semData),
    alemDoHorizonte: fora(alem),
    total: { entradas, saidas, saldo: entradas - saidas },
  }
}

// ---------------------------------------------------------------------------
// Indicadores e textos

export interface IndicadoresDoFluxo {
  /** Entradas de hoje até hoje + `dias`, inclusive. */
  aReceber: Centavos
  /** Saídas da mesma janela. */
  aPagar: Centavos
  /** `aReceber` menos `aPagar`. */
  saldo: Centavos
  /** Entradas e saídas atrasadas e o saldo delas (a receber menos a pagar). */
  atrasado: TotaisDoFluxo
}

/**
 * Os quatro números do alto da seção: a receber, a pagar e saldo dos próximos `DIAS_DOS_INDICADORES` dias, e o atrasado.
 * Mesmas regras de `periodosDoFluxo`: sem data fica fora, valor zero não existe e `incluirPrevisoes: false` tira o que
 * é só previsão.
 */
export function indicadoresDoFluxo({
  lancamentos,
  hoje,
  incluirPrevisoes,
  dias = DIAS_DOS_INDICADORES,
}: {
  lancamentos: readonly LancamentoPrevisto[]
  hoje: DataISO
  incluirPrevisoes: boolean
  dias?: number
}): IndicadoresDoFluxo {
  validarData(hoje)
  const valem = doFluxo(lancamentos, incluirPrevisoes).filter(
    (l): l is LancamentoPrevisto & { data: DataISO } => l.data !== null,
  )
  const ate = somarDias(hoje, dias)
  const naJanela = totaisDe(valem.filter((l) => l.data >= hoje && l.data <= ate))
  return {
    aReceber: naJanela.entradas,
    aPagar: naJanela.saidas,
    saldo: naJanela.saldo,
    atrasado: totaisDe(valem.filter((l) => l.data < hoje)),
  }
}

/** R7. "3 lançamentos sem data, fora do fluxo"; nenhum = nulo (a tela não escreve nada). */
export function textoDosSemData(quantidade: number): string | null {
  if (quantidade <= 0) return null
  return `${quantidade} ${quantidade === 1 ? 'lançamento sem data, fora' : 'lançamentos sem data, fora'} do fluxo`
}

/** R7. "2 trabalhos concluídos sem valor calculado, fora do fluxo"; nenhum = nulo. */
export function textoDosSemValor(quantidade: number): string | null {
  if (quantidade <= 0) return null
  return `${quantidade} ${quantidade === 1 ? 'trabalho concluído sem valor calculado, fora' : 'trabalhos concluídos sem valor calculado, fora'} do fluxo`
}

/** P-92-15. "1 job com dado inválido, fora do fluxo"; nenhum = nulo. */
export function textoDosComProblema(quantidade: number): string | null {
  if (quantidade <= 0) return null
  return `${quantidade} ${quantidade === 1 ? 'job com dado inválido, fora' : 'jobs com dado inválido, fora'} do fluxo`
}

/**
 * Tudo junto, na ordem da tela: entradas, saídas, períodos e o aviso do que ficou de fora. É a função que a leitura
 * (parte B) chama, só com o que leu do banco.
 */
export function montarFluxoPrevisto({
  jobs,
  origens,
  hoje,
  calendario,
  visao,
  horizonte,
  incluirPrevisoes,
}: {
  jobs: readonly JobParaOFluxo[]
  origens: readonly OrigemParaOFluxo[]
  hoje: DataISO
  calendario: Calendario
  visao: VisaoDoFluxo
  horizonte: number
  incluirPrevisoes: boolean
}): FluxoPrevisto & { semValorCalculado: number; comProblema: string[]; indicadores: IndicadoresDoFluxo } {
  const entradas = lerEntradas(jobs, hoje, calendario)
  const saidas = lerSaidas(origens, hoje, calendario)
  const lancamentos = [...entradas.lancamentos, ...saidas.lancamentos]
  return {
    ...periodosDoFluxo({ lancamentos, hoje, visao, horizonte, incluirPrevisoes }),
    semValorCalculado: contarSemValorCalculado(origens),
    // Provisório P-92-15: os jobs ignorados por dado ruim, sem repetir (as entradas e as saídas podem ser do mesmo job).
    comProblema: [...new Set([...entradas.comProblema, ...saidas.comProblema].map((x) => x.jobId))].sort(),
    indicadores: indicadoresDoFluxo({ lancamentos, hoje, incluirPrevisoes }),
  }
}
