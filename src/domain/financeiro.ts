// Regras do financeiro do cliente (T-49; docs/07, docs/14 §8): saldo, situação, Arquivo, vencimento,
// previsão de recebimento, valores com imposto e margem, somas por moeda.
// Tudo puro: datas 'YYYY-MM-DD', "hoje" sempre por parâmetro, valor em centavos junto da moeda.
// A referência de comportamento é o protótipo (finSt, arqJob, vencDe, recPrev, finCalc, sums); onde a
// spec (gestao/tarefas/T-49.md) escolheu um padrão provisório, ele está indicado no comentário da função.

import { mesDe, ultimoDiaDoMes } from './calendario'
import { type Calendario, type DataISO, ehDiaUtil, proximoDiaUtil, somarDias, validarData } from './diasUteis'
import { aplicarPercentual, type Centavos, MOEDAS, type Moeda, somarValores, type Valor } from './dinheiro'
import { formatarDinheiro } from './formato'

export type SituacaoFinanceira = 'Em produção' | 'Aguardando pagamento' | 'A faturar' | 'A receber' | 'Vencido' | 'Pago'

/**
 * Condição de cobrança do cliente (docs/14: `condicao_modo`, `condicao_dias`, `fora_o_mes`).
 * "30/60 dias" entra como um vencimento só, em 30 dias (padrão provisório, pergunta 4 da T-49).
 */
export interface CondicaoCobranca {
  modo: 'antecipado' | 'nota' | 'mensal'
  dias: number | null
  foraOMes: boolean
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
  /** Nota ou invoice já emitida (o vencimento mora na nota, docs/14 §8). */
  nota: { vencimento: DataISO | null } | null
}

/**
 * R1. Saldo = total menos pagamentos não estornados, nunca abaixo de zero. Job não ativo tem saldo 0.
 * Pagamento em moeda diferente da do job é erro (não há conversão, docs/12 §5 bug 2).
 * Pagamento acima do total dá saldo 0 (a sobra não vira crédito).
 */
export function saldoDoJob(job: Pick<JobFinanceiro, 'ativo' | 'total' | 'pagamentos'>): Centavos {
  if (!job.ativo) return 0
  const pago = somarValores(job.pagamentos, job.total.moeda).centavos
  return Math.max(0, job.total.centavos - pago)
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

/**
 * Vencimento que vale para o job: o da nota, quando há nota; sem nota, só cliente pessoa física
 * ou "sem emissão" têm vencimento (R4 sobre a liberação); os demais ainda não têm.
 * O vencimento da nota é digitável: caindo em dia não útil, vale o próximo dia útil.
 */
export function vencimentoDoJob(job: JobFinanceiro, cal: Calendario): DataISO | null {
  if (job.nota) return job.nota.vencimento ? emDiaUtil(job.nota.vencimento, cal) : null
  if (job.clientePessoaFisica || job.documentoFiscal === 'sem') {
    return vencimentoCliente(job.liberadoEm, job.condicao, cal)
  }
  return null
}

function vencidoOuAReceber(vencimento: DataISO | null, hoje: DataISO): SituacaoFinanceira {
  return vencimento !== null && vencimento < hoje ? 'Vencido' : 'A receber'
}

/**
 * R2. Situação financeira, na ordem em que a primeira regra que servir vale:
 * 1) job não ativo ou total zero → null;
 * 2) PJ com nota ou invoice e sem nota em vigor → A faturar, mesmo pago por inteiro (T-86 R1 e R7): no antecipado,
 *    a partir do primeiro recebimento (docs/12 §5 bug 21); nos demais, a partir da liberação. Assim a nota paga e
 *    depois estornada volta a ser pedida;
 * 3) saldo zero → Pago; 4) antecipado → Aguardando pagamento;
 * 5) sem nota em vigor: Em produção (não liberado) ou, para pessoa física e "sem emissão", Vencido/A receber;
 * 6) com nota → Vencido ou A receber.
 * Stand by não entra na conta (padrão provisório, pergunta 6 da T-49).
 */
export function situacaoFinanceira(job: JobFinanceiro, hoje: DataISO, cal: Calendario): SituacaoFinanceira | null {
  validarData(hoje)
  if (!job.ativo || job.total.centavos === 0) return null
  const saldo = saldoDoJob(job)
  const antecipado = job.condicao.modo === 'antecipado'
  const semEmissao = job.clientePessoaFisica || job.documentoFiscal === 'sem'
  const liberado = job.liberadoEm !== null
  const pedeNota = antecipado ? job.pagamentos.length > 0 : liberado
  if (!semEmissao && job.nota === null && pedeNota) return 'A faturar'
  if (saldo === 0) return 'Pago'
  if (antecipado) return 'Aguardando pagamento'
  if (job.nota === null && !liberado) return 'Em produção'
  // Aqui só chega job com nota, ou liberado de pessoa física ou "sem emissão".
  return vencidoOuAReceber(vencimentoDoJob(job, cal), hoje)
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
  /** Prazo do job; sem prazo, a base é hoje. */
  prazo: DataISO | null
}

/**
 * R5. Previsão de recebimento, nesta ordem: a informada à mão; o vencimento da nota; antecipado = data da
 * aprovação; senão base = prazo (ou hoje) e, no modo mensal, fim do mês da base + dias (padrão 30), nos
 * demais, R4 sobre a base. Valor de dias 0 ou vazio no mensal vale 30 (pergunta 7 da T-49).
 */
export function previsaoRecebimento(entrada: EntradaPrevisao, hoje: DataISO, cal: Calendario): DataISO | null {
  validarData(hoje)
  if (entrada.manual) return entrada.manual
  if (entrada.vencimentoNota) return emDiaUtil(entrada.vencimentoNota, cal)
  const { condicao } = entrada
  if (condicao.modo === 'antecipado') return entrada.aprovadoEm
  const base = entrada.prazo || hoje
  if (condicao.modo === 'mensal') return vencimentoCliente(base, { dias: condicao.dias, foraOMes: true }, cal)
  return vencimentoCliente(base, { dias: condicao.dias, foraOMes: condicao.foraOMes }, cal)
}

/** R5. A previsão só é gravada quando difere da automática; igual (ou vazia) → null. */
export function previsaoParaGravar(manual: DataISO | null, automatica: DataISO | null): DataISO | null {
  return manual && manual !== automatica ? manual : null
}

/** R6. Imposto efetivo (escala 2): o do job, senão o padrão da empresa, senão 0. Zero digitado vale. */
export function impostoEfetivoPct(doJob: number | null | undefined, padrao: number | null | undefined): number {
  return doJob ?? padrao ?? 0
}

export interface ValoresDoJob {
  bruto: Valor
  imposto: Valor
  liquido: Valor
  /** Custos com fornecedor somados por moeda; só as moedas que aparecem nos custos. */
  custosPorMoeda: Valor[]
  /** Líquido menos custos; nulo quando algum custo está em outra moeda (sem câmbio, pergunta 5 da T-49). */
  margem: Valor | null
}

/**
 * R6. Bruto = total; imposto = bruto × % (meio centavo para cima); líquido = bruto − imposto;
 * margem = líquido − custos, só quando todos os custos estão na moeda do job.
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
  const custosPorMoeda = MOEDAS.filter((m) => custos.some((c) => c.moeda === m)).map((m) =>
    somarValores(
      custos.filter((c) => c.moeda === m),
      m,
    ),
  )
  const todosNaMoedaDoJob = custos.every((c) => c.moeda === moeda)
  const totalCustos = somarValores(todosNaMoedaDoJob ? custos : [], moeda).centavos
  return {
    bruto: { centavos: total.centavos, moeda },
    imposto: { centavos: imposto, moeda },
    liquido: { centavos: liquido, moeda },
    custosPorMoeda,
    margem: todosNaMoedaDoJob ? { centavos: liquido - totalCustos, moeda } : null,
  }
}

export type SomasPorMoeda = Record<Moeda, Centavos>

/** R7. Soma por moeda: moedas diferentes nunca se misturam. */
export function somarPorMoeda(valores: readonly Valor[]): SomasPorMoeda {
  return Object.fromEntries(
    MOEDAS.map((m) => [
      m,
      somarValores(
        valores.filter((v) => v.moeda === m),
        m,
      ).centavos,
    ]),
  ) as SomasPorMoeda
}

/** R7. "R$ 1.000,00 · US$ 50,00": só moedas com valor maior que zero; tudo zero mostra "R$ 0,00". */
export function formatarSomas(somas: SomasPorMoeda): string {
  const partes = MOEDAS.filter((m) => somas[m] > 0).map((m) => formatarDinheiro(somas[m], m))
  return partes.length > 0 ? partes.join(' · ') : formatarDinheiro(0, 'BRL')
}
