/**
 * Recebimentos do cliente (T-87, parte A; docs/07 "Telas" e "Decisões"; protótipo `vFin` l. 799-813, `baixaForm`
 * l. 1525-1528, `salvaBaixa` l. 1839-1840). Funções puras, sem banco e sem tela.
 *
 * - Validar o que se digita ao registrar um pagamento (valor, data, forma).
 * - Baixa integral de um grupo: um recebimento por job com saldo.
 * - As cinco listas da aba Financeiro (Antecipados, A faturar, A receber, Vencidos, Pagos) e os indicadores.
 * - Aviso ao comercial quando a empresa paga adiantado sem nota emitida.
 * - Montar o job sem derrubar a lista quando ele tem dado errado.
 *
 * Tudo em reais (T-140): não há cotação do dia nem valor em reais à parte, e o bug 2 de docs/12 §5 (moedas misturadas)
 * não tem como acontecer. A garantia é o banco (funções da T-87, parte B).
 */

import { type Calendario, type DataISO, dataEhValida, validarData } from './diasUteis'
import { type Centavos, lerDecimalBR, type Valor, ValorInvalido } from './dinheiro'
import type { Perfil } from './equipe'
import { emVigor } from './estorno'
import { indicadorAFaturar } from './faturamento'
import {
  type CondicaoCobranca,
  type JobFinanceiro,
  notasEmVigorDoJob,
  parcelasComVencimento,
  type SituacaoFinanceira,
  saldoDoJob,
  semEmissaoDeNota,
  situacaoFinanceira,
  vencimentoDoJob,
} from './financeiro'
import { type LinhaRecebimento, pagamentosDoJob } from './financeiro-leitura'
import { agruparAReceber, type GrupoAReceber, type JobAReceber } from './financeiro-nota'
import { formatarDataCurta } from './formato'

// ---------------------------------------------------------------------------
// Quem registra

/**
 * Registrar pagamento de cliente: só o financeiro (T-197, resposta 7 de 30/12). A coordenação vê tudo e continua
 * estornando (`PERFIS_DO_ESTORNO`, estorno.ts); o comercial só vê, pela janela do job e pelo Arquivo.
 */
export const PERFIS_DO_RECEBIMENTO: readonly Perfil[] = ['financeiro']

export function podeRegistrarRecebimento(perfil: Perfil | null | undefined): boolean {
  return !!perfil && PERFIS_DO_RECEBIMENTO.includes(perfil)
}

// ---------------------------------------------------------------------------
// Validar o que se digita

export const MSG_INFORME_O_VALOR = 'Informe o valor.'
export const MSG_VALOR_MAIOR_QUE_ZERO = 'O valor precisa ser maior que zero.'
export const MSG_INFORME_A_DATA = 'Informe a data.'
export const MSG_ESCOLHA_A_FORMA = 'Escolha a forma de pagamento.'
/** A mesma frase do banco (`registrar_recebimentos`): a janela recusa antes de chamar (Provisório P-22). */
export const MSG_DATA_NO_FUTURO = 'A data do pagamento não pode ser no futuro.'
/** Primeira data aceita ao digitar um pagamento: pega o ano digitado errado (2002, 1926). A migração não passa por aqui. */
export const DATA_MAIS_ANTIGA_DO_PAGAMENTO: DataISO = '2020-01-01'
export const MSG_DATA_MUITO_ANTIGA = 'A data do pagamento está muito antiga. Confira o ano.'
export const MSG_SEM_SALDO = 'Este job não tem saldo a receber.'
export const MSG_NADA_A_RECEBER = 'Nenhum job do grupo tem saldo a receber.'

export interface EntradaRecebimento {
  /** Pagamento parcial: o texto digitado. Baixa integral: o saldo do job (sem digitar). */
  valor: { texto: string } | { saldo: Centavos }
  data: string
  forma: string
  /** Hoje: a data do pagamento não passa dele (Provisório P-22). */
  hoje: DataISO
}

export interface RecebimentoValidado {
  valor: Valor
  data: DataISO
  forma: string
}

export type LeituraRecebimento = ({ ok: true } & RecebimentoValidado) | { ok: false; mensagens: string[] }

function lerValor(valor: EntradaRecebimento['valor']): { centavos: Centavos } | { mensagem: string } {
  if ('saldo' in valor) {
    return valor.saldo > 0 ? { centavos: valor.saldo } : { mensagem: MSG_SEM_SALDO }
  }
  let centavos: Centavos | null
  try {
    centavos = lerDecimalBR(valor.texto, 2)
  } catch (e) {
    if (e instanceof ValorInvalido) return { mensagem: e.message }
    throw e
  }
  if (centavos === null) return { mensagem: MSG_INFORME_O_VALOR }
  if (centavos <= 0) return { mensagem: MSG_VALOR_MAIOR_QUE_ZERO }
  return { centavos }
}

/**
 * R3, R4 e R10. Confere a janela "Registrar pagamento" (e, por job, o "Dar baixa").
 * - Valor maior que zero (T-83 R14). Acima do saldo é aceito: o saldo fica zero e a sobra não vira crédito (R10).
 * - Data real, não depois de hoje (P-22: a mesma regra do banco), e forma escolhida.
 * - Tudo em reais (T-140): não há cotação do dia nem valor em reais à parte.
 * As mensagens vêm todas de uma vez, na ordem da janela: valor, data, forma.
 */
export function validarRecebimento(e: EntradaRecebimento): LeituraRecebimento {
  const mensagens: string[] = []

  const leituraValor = lerValor(e.valor)
  if ('mensagem' in leituraValor) mensagens.push(leituraValor.mensagem)
  if (!dataEhValida(e.data)) mensagens.push(MSG_INFORME_A_DATA)
  else if (e.data > e.hoje) mensagens.push(MSG_DATA_NO_FUTURO)
  else if (e.data < DATA_MAIS_ANTIGA_DO_PAGAMENTO) mensagens.push(MSG_DATA_MUITO_ANTIGA)
  const forma = e.forma.trim()
  if (forma === '') mensagens.push(MSG_ESCOLHA_A_FORMA)

  if (mensagens.length > 0 || 'mensagem' in leituraValor) return { ok: false, mensagens }

  const valor: Valor = { centavos: leituraValor.centavos, moeda: 'BRL' }
  return { ok: true, valor, data: e.data as DataISO, forma }
}

// ---------------------------------------------------------------------------
// Baixa integral

export interface RecebimentoDaBaixa extends RecebimentoValidado {
  jobId: string
}

export type LeituraBaixaIntegral = { ok: true; recebimentos: RecebimentoDaBaixa[] } | { ok: false; mensagens: string[] }

/**
 * R3 e R4. "Dar baixa" num grupo: um recebimento por job com saldo maior que zero, cada um pelo seu saldo; os de saldo
 * zero são pulados. Uma data e uma forma para o grupo todo. Grupo sem nenhum saldo é recusado.
 * Passe os jobs do grupo (`gruposDoReceber`): no grupo de uma nota de parcela, o saldo é o daquela parcela, e a baixa
 * paga só o que falta dela (Provisório P-14).
 */
export function baixaIntegral(
  jobs: readonly { id: string; saldo: Valor }[],
  dados: { data: string; forma: string; hoje: DataISO },
): LeituraBaixaIntegral {
  const comSaldo = jobs.filter((j) => j.saldo.centavos > 0)
  if (comSaldo.length === 0) return { ok: false, mensagens: [MSG_NADA_A_RECEBER] }

  const mensagens = new Set<string>()
  const recebimentos: RecebimentoDaBaixa[] = []
  for (const job of comSaldo) {
    const r = validarRecebimento({
      valor: { saldo: job.saldo.centavos },
      ...dados,
    })
    if (r.ok) {
      const { ok: _ok, ...resto } = r
      recebimentos.push({ jobId: job.id, ...resto })
    } else for (const m of r.mensagens) mensagens.add(m)
  }
  return mensagens.size > 0 ? { ok: false, mensagens: [...mensagens] } : { ok: true, recebimentos }
}

// ---------------------------------------------------------------------------
// Listas e indicadores (aba Financeiro, "Clientes (a receber)")

/** O job como as listas do financeiro o leem. `ultimoRecebimentoEm` é a data do último recebimento em vigor. */
export interface JobDoReceber extends JobFinanceiro {
  id: string
  clienteId: string
  /** Nota ou invoice em vigor do job; nulo = sem nota. */
  notaId: string | null
  ultimoRecebimentoEm: DataISO | null
}

export type FiltroDoReceber = 'antecipados' | 'a-faturar' | 'a-receber' | 'vencidos' | 'pagos'

/** R2. Os cinco filtros, na ordem dos botões. */
export const FILTROS_DO_RECEBER: readonly { codigo: FiltroDoReceber; rotulo: string }[] = [
  { codigo: 'antecipados', rotulo: 'Antecipados' },
  { codigo: 'a-faturar', rotulo: 'A faturar' },
  { codigo: 'a-receber', rotulo: 'A receber' },
  { codigo: 'vencidos', rotulo: 'Vencidos' },
  { codigo: 'pagos', rotulo: 'Pagos' },
]

/** R2. Quantos jobs a lista "Pagos" mostra. */
export const LIMITE_DOS_PAGOS = 100

/**
 * R2. Antecipado ainda com saldo: "Aguardando pagamento" e também o adiantado pago em parte que já está em "A faturar"
 * (sem esse segundo caso ele sumiria da lista e do indicador, sem botão para registrar o restante: T-86, revisão 3).
 */
function antecipadoComSaldo(job: JobFinanceiro, situacao: SituacaoFinanceira | null): boolean {
  if (situacao === 'Aguardando pagamento') return true
  return situacao === 'A faturar' && job.condicao.modo === 'antecipado' && saldoDoJob(job) > 0
}

/** Os dois filtros que mostram o que falta receber, linha a linha (`linhasAReceber`). */
export type FiltroAReceber = 'a-receber' | 'vencidos'

function pertenceAoFiltro(
  filtro: FiltroDoReceber,
  job: JobDoReceber,
  situacao: SituacaoFinanceira | null,
  hoje: DataISO,
  cal: Calendario,
): boolean {
  switch (filtro) {
    case 'antecipados':
      return antecipadoComSaldo(job, situacao)
    case 'a-faturar':
      return situacao === 'A faturar'
    case 'a-receber':
    case 'vencidos':
      return linhasAReceber(job, hoje, cal).some((l) => l.filtro === filtro)
    case 'pagos':
      return situacao === 'Pago'
  }
}

/**
 * R2. "Pagos": pela data do último recebimento, do mais recente para o mais antigo, os últimos 100. Sem data vai para
 * o fim; empates mantêm a ordem de entrada.
 */
export function ordenarPagos<J extends { ultimoRecebimentoEm: DataISO | null }>(
  jobs: readonly J[],
  limite = LIMITE_DOS_PAGOS,
): J[] {
  return [...jobs]
    .sort((a, b) => (b.ultimoRecebimentoEm ?? '').localeCompare(a.ultimoRecebimentoEm ?? ''))
    .slice(0, limite)
}

/**
 * R2. Os jobs de um filtro, pela situação financeira (`situacaoFinanceira`, T-86). Job inativo ou sem cobrança não
 * entra. "Pagos" já vem ordenado e cortado em 100. Stand by não entra na conta.
 * Um adiantado pago em parte, esperando a nota, aparece em "Antecipados" e em "A faturar".
 * "A receber" e "Vencidos" olham as linhas do job (`linhasAReceber`): job em parcelas pode estar nos dois (uma parcela
 * vencida e outra a vencer) e também em "A faturar" (a parcela já faturada é cobrada; a outra ainda pede nota).
 */
export function filtrarFinanceiroCliente<J extends JobDoReceber>(
  jobs: readonly J[],
  filtro: FiltroDoReceber,
  hoje: DataISO,
  cal: Calendario,
): J[] {
  const doFiltro = jobs.filter((j) => pertenceAoFiltro(filtro, j, situacaoFinanceira(j, hoje, cal), hoje, cal))
  return filtro === 'pagos' ? ordenarPagos(doFiltro) : doFiltro
}

/** O que falta receber de um job numa lista: a nota que cobra, o vencimento e o saldo. */
export interface LinhaAReceber {
  filtro: FiltroAReceber
  /** Nota que cobra a linha; nulo = sem nota (pessoa física, "sem emissão"). */
  notaId: string | null
  /** Preenchido = a linha é a parcela que tem nota própria; nulo = o job (ou as parcelas da nota única). */
  parcelaNumero: number | null
  /** Primeiro vencimento da linha. */
  vencimento: DataISO | null
  saldo: Centavos
}

/**
 * O que falta receber do job, em linhas de "A receber" e "Vencidos".
 * - Parcela única: uma linha, como antes: o saldo e o vencimento do job, na lista da situação ("A receber" ou
 *   "Vencido"); nas outras situações, nenhuma.
 * - Duas ou mais parcelas: cada parcela com saldo (o pago abate na ordem, P-12) e já cobrada (com nota própria, coberta
 *   pela nota única, ou de cliente "sem emissão" já liberado) vai para "Vencidos" se venceu, senão para "A receber". A
 *   parcela ainda sem nota não é cobrada (fica em "A faturar", P-11). As parcelas da mesma nota na mesma lista viram uma
 *   linha só (o saldo somado, o primeiro vencimento): assim "Vencidos" soma só o saldo das parcelas vencidas e a baixa
 *   dessa linha paga só elas (Provisório P-14).
 */
export function linhasAReceber(job: JobDoReceber, hoje: DataISO, cal: Calendario): LinhaAReceber[] {
  validarData(hoje)
  if (!job.ativo || job.total.centavos === 0) return []
  const parcelas = parcelasComVencimento(job, cal)
  if (parcelas.length < 2) {
    const situacao = situacaoFinanceira(job, hoje, cal)
    if (situacao !== 'A receber' && situacao !== 'Vencido') return []
    const filtro: FiltroAReceber = situacao === 'Vencido' ? 'vencidos' : 'a-receber'
    return [
      {
        filtro,
        notaId: job.notaId,
        parcelaNumero: null,
        vencimento: vencimentoDoJob(job, cal),
        saldo: saldoDoJob(job),
      },
    ]
  }

  const semEmissao = semEmissaoDeNota(job)
  if (semEmissao && job.liberadoEm === null) return []
  const notas = notasEmVigorDoJob(job)
  const unica = notas.find((n) => n.parcelaNumero === null)
  const linhas: LinhaAReceber[] = []
  for (const p of parcelas) {
    if (p.saldo === 0) continue
    const propria = notas.find((n) => n.parcelaNumero === p.numero)
    const nota = propria ?? unica
    if (!semEmissao && !nota) continue
    const filtro: FiltroAReceber = p.vencimento !== null && p.vencimento < hoje ? 'vencidos' : 'a-receber'
    const notaId = nota ? (nota.id ?? job.notaId) : null
    const parcelaNumero = propria ? p.numero : null
    const junta = linhas.find((l) => l.filtro === filtro && l.notaId === notaId && l.parcelaNumero === parcelaNumero)
    if (junta) junta.saldo += p.saldo
    else linhas.push({ filtro, notaId, parcelaNumero, vencimento: p.vencimento, saldo: p.saldo })
  }
  return linhas
}

/**
 * Uma linha do grupo. `parcelaNumero` preenchido = a linha é a parcela que tem nota própria (o `notaId`, o `saldo` e o
 * `vencimento` são os dela); nulo = o job (ou as parcelas da nota única que estão nesta lista). O mesmo job pode
 * aparecer em mais de um grupo, uma vez por nota de parcela: na tela, a chave da linha é `notaId` + `id`.
 */
export type JobDoGrupo<J extends JobDoReceber> = J & JobAReceber & { parcelaNumero: number | null }

/**
 * R2. "A receber" ou "Vencidos" (`filtro`): agrupa as linhas dos jobs (`linhasAReceber`) por cliente + nota (job sem
 * nota fica sozinho) e ordena pelo vencimento do primeiro. Cada linha leva o saldo e o vencimento só do que está nesta
 * lista: parcela única, o job inteiro; em parcelas, só as parcelas vencidas (em "Vencidos") ou só as a vencer (em
 * "A receber"); com uma nota por parcela, uma linha por nota de parcela. "Dar baixa" no grupo paga esse saldo (P-14).
 */
export function gruposDoReceber<J extends JobDoReceber>(
  jobs: readonly J[],
  filtro: FiltroAReceber,
  hoje: DataISO,
  cal: Calendario,
): GrupoAReceber<JobDoGrupo<J>>[] {
  return agruparAReceber(
    jobs.flatMap((j) =>
      linhasAReceber(j, hoje, cal)
        .filter((l) => l.filtro === filtro)
        .map(
          (l): JobDoGrupo<J> => ({
            ...j,
            notaId: l.notaId,
            parcelaNumero: l.parcelaNumero,
            vencimento: l.vencimento,
            saldo: { centavos: l.saldo, moeda: j.total.moeda },
          }),
        ),
    ),
  )
}

/**
 * Quando "Dar baixa" num grupo de "A receber" quita primeiro a parcela vencida: o pagamento entra no job e abate as
 * parcelas na ordem (P-12), então um job que também tem parcela vencida (linha em "Vencidos") paga essa antes da que
 * está a vencer. A janela avisa (T-83 B3, revisão, detalhe). Em "Vencidos" não há o que avisar.
 */
export function baixaQuitaPrimeiroOVencido(
  jobs: readonly JobDoReceber[],
  filtro: FiltroAReceber,
  hoje: DataISO,
  cal: Calendario,
): boolean {
  if (filtro !== 'a-receber') return false
  return jobs.some((j) => linhasAReceber(j, hoje, cal).some((l) => l.filtro === 'vencidos'))
}

/**
 * "2ª de 3 · vence 04/01": a parcela do job que a linha cobra, para o job em parcelas; parcela única não tem texto.
 * Nota por parcela: a parcela da própria nota. Nota única: a primeira parcela com saldo que cai na lista da linha
 * (vencida em "Vencidos", a vencer em "A receber"). Sem vencimento conhecido, só "2ª de 3".
 */
export function textoDaParcelaDaLinha(
  job: JobDoReceber,
  linha: { filtro: FiltroAReceber; parcelaNumero: number | null },
  hoje: DataISO,
  cal: Calendario,
): string | null {
  const parcelas = parcelasComVencimento(job, cal)
  if (parcelas.length < 2) return null
  const parcela = parcelas.find((p) => {
    if (p.saldo === 0) return false
    if (linha.parcelaNumero !== null) return p.numero === linha.parcelaNumero
    return (p.vencimento !== null && p.vencimento < hoje ? 'vencidos' : 'a-receber') === linha.filtro
  })
  if (!parcela) return null
  const quem = `${parcela.numero}ª de ${parcelas.length}`
  return parcela.vencimento ? `${quem} · vence ${formatarDataCurta(parcela.vencimento)}` : quem
}

/** O que a leitura leve sabe de um job para decidir se ele precisa ser lido por inteiro. */
export interface PagoParaLer {
  id: string
  totalCentavos: Centavos
  recebidoCentavos: Centavos
  ultimoRecebimentoEm: DataISO | null
  /** O job já tem nota (ou invoice) ou não recebe nota (pessoa física, "sem emissão"): nada a faturar. */
  semNotaAPedir: boolean
}

/**
 * Na leitura leve (P-47): o job já não tem nota a pedir? Só vale a resposta "sim" quando é certa, porque dela depende
 * o job sair da leitura completa e, com ele, do "A faturar".
 * - Sem emissão de nota (pessoa física, "sem emissão"): nada a faturar.
 * - Nota única em vigor (não estornada, sem parcela): cobre o job inteiro.
 * - Só notas por parcela: não dá para saber aqui se cobrem todas; o job é lido por inteiro (resposta "não").
 * - Sem nenhuma nota em vigor, mesmo com nota estornada: ainda precisa de nota (resposta "não").
 */
export function semNotaAPedirNaLeitura(e: {
  semEmissao: boolean
  /** Ligações do job com notas EM VIGOR (as estornadas não entram); `parcelaId` nulo = nota única. */
  notasEmVigor: readonly { parcelaId: string | null }[]
}): boolean {
  if (e.semEmissao) return true
  return e.notasEmVigor.some((n) => n.parcelaId === null)
}

/**
 * Provisório P-47 (T-87 C, revisão da parte B): com o histórico grande, a aba não lê por inteiro os jobs pagos que
 * "Pagos" não mostraria. Fora ficam os quitados, com nota resolvida, depois dos `limite` de recebimento mais recente
 * (a lista mostra só esses). Job com saldo, sem nota ou sem data de recebimento é sempre lido. Estornar um pagamento
 * tira o job desta conta na leitura seguinte.
 */
export function pagosQueFicamDeFora(jobs: readonly PagoParaLer[], limite = LIMITE_DOS_PAGOS): Set<string> {
  const quitados = jobs.filter(
    (j) =>
      j.totalCentavos > 0 && j.recebidoCentavos >= j.totalCentavos && j.ultimoRecebimentoEm !== null && j.semNotaAPedir,
  )
  const maisRecentesPrimeiro = [...quitados].sort((a, b) =>
    (b.ultimoRecebimentoEm ?? '').localeCompare(a.ultimoRecebimentoEm ?? ''),
  )
  return new Set(maisRecentesPrimeiro.slice(limite).map((j) => j.id))
}

export interface IndicadoresDoReceber {
  /** Saldo dos adiantados ainda não pagos por inteiro. */
  antecipadoPendente: Centavos
  /** Valor que ainda espera nota (R4 da T-86: o valor cheio, não o saldo; em parcelas, só as sem nota). */
  aFaturar: Centavos
  /** Saldo das linhas a vencer (em parcelas, só das parcelas a vencer já cobradas). */
  aReceber: Centavos
  /** Saldo das linhas vencidas (em parcelas, só das parcelas vencidas). */
  vencido: Centavos
  /** Há algo vencido: o indicador "Vencido" fica em destaque. */
  haVencido: boolean
}

/** R2. Somas (em reais) dos quatro indicadores do alto da aba. */
export function indicadoresDoReceber(
  jobs: readonly JobDoReceber[],
  hoje: DataISO,
  cal: Calendario,
): IndicadoresDoReceber {
  const linhas = jobs.flatMap((j) => linhasAReceber(j, hoje, cal))
  const soma = (filtro: FiltroAReceber): Centavos =>
    linhas.filter((l) => l.filtro === filtro).reduce((total, l) => total + l.saldo, 0)
  return {
    antecipadoPendente: filtrarFinanceiroCliente(jobs, 'antecipados', hoje, cal).reduce(
      (total, j) => total + saldoDoJob(j),
      0,
    ),
    aFaturar: indicadorAFaturar(filtrarFinanceiroCliente(jobs, 'a-faturar', hoje, cal)),
    aReceber: soma('a-receber'),
    vencido: soma('vencidos'),
    haVencido: linhas.some((l) => l.filtro === 'vencidos'),
  }
}

// ---------------------------------------------------------------------------
// Aviso ao comercial

export const AVISOS_DO_RECEBIMENTO = {
  notaFiscal: 'Pagamento recebido: emitir nota fiscal',
  invoice: 'Pagamento recebido: emitir invoice',
} as const

export interface EntradaDoAvisoNoRecebimento {
  modo: CondicaoCobranca['modo']
  documentoFiscal: JobFinanceiro['documentoFiscal']
  clientePessoaFisica: boolean
  /** O job já tem nota ou invoice em vigor. */
  notaEmitida: boolean
  /** O job já recebeu algum aviso `faturar` (lido ou não): a liberação e o recebimento não avisam duas vezes. */
  jaTemAviso: boolean
  /** O valor do job é zero (ou não está gravado): não há nota a emitir. */
  valorZero: boolean
}

/**
 * R7. Empresa que paga adiantado, com nota ou invoice: ao registrar o recebimento sem nota emitida, o comercial é
 * avisado para emitir (docs/12 §5 bug 21: o aviso sai da entrega e vai para o recebimento). Sem aviso: pessoa física,
 * "sem emissão", valor zero, cliente fora do adiantado (o aviso dele sai na liberação, T-84), nota já emitida e job
 * que já tem aviso `faturar` (mesma regra de `avisoNaLiberacao`, docs/14 §13: pagar em duas parcelas, ou estornar e
 * pagar de novo, avisa uma vez só). O banco aplica a mesma regra em `registrar_recebimentos`.
 */
export function avisoNoRecebimento(e: EntradaDoAvisoNoRecebimento): string | null {
  if (e.modo !== 'antecipado' || e.clientePessoaFisica || e.documentoFiscal === 'sem') return null
  if (e.notaEmitida || e.jaTemAviso || e.valorZero) return null
  return e.documentoFiscal === 'invoice' ? AVISOS_DO_RECEBIMENTO.invoice : AVISOS_DO_RECEBIMENTO.notaFiscal
}

// ---------------------------------------------------------------------------
// Montagem segura por job

export const MSG_RECEBIMENTO_COM_ERRO = 'Os recebimentos deste job têm dado inválido.'

export interface EntradaJobFinanceiro extends Omit<JobFinanceiro, 'pagamentos'> {
  /** Linhas de `recebimentos` do job (as estornadas são ignoradas). */
  recebimentos: readonly LinhaRecebimento[]
}

/**
 * R8. Monta o `JobFinanceiro` a partir das linhas do banco sem derrubar a lista: linha com dado inválido (ou fora do
 * real) vira erro só daquele job, que a tela mostra nele.
 */
export function montarJobFinanceiroSeguro(entrada: EntradaJobFinanceiro): { ok: JobFinanceiro } | { erro: string } {
  const { recebimentos, ...resto } = entrada
  try {
    return { ok: { ...resto, pagamentos: pagamentosDoJob(recebimentos) } }
  } catch {
    return { erro: MSG_RECEBIMENTO_COM_ERRO }
  }
}

/**
 * A condição de cobrança do job: o modo, o "fora o mês" e os prazos das parcelas são os do cadastro da condição (sem
 * cadastro, "nota" e parcela única); os dias são os congelados no orçamento do job, ou os do cadastro. Mesma regra de
 * `jobFinanceiroDoArquivo` (arquivo.ts) e de `job_cobranca` no banco.
 *
 * T-88 B (P-30, provisório): `faturamentoMensal` é a marca do job (`jobs.faturamento_mensal`): verdadeiro = cliente
 * mensal, falso = nota individual, nulo = o que a condição diz. Cliente antecipado não muda. Espelho de
 * `job_modo_cobranca` no banco.
 */
export function condicaoDoJob(
  codigo: string | null,
  diasDoJob: number | null,
  condicoes: ReadonlyMap<string, CondicaoCobranca>,
  faturamentoMensal: boolean | null = null,
): CondicaoCobranca {
  const condicao = codigo ? condicoes.get(codigo) : undefined
  const modoDaCondicao = condicao?.modo ?? 'nota'
  const modo =
    modoDaCondicao === 'antecipado' || faturamentoMensal === null
      ? modoDaCondicao
      : faturamentoMensal
        ? 'mensal'
        : 'nota'
  return {
    modo,
    dias: diasDoJob ?? condicao?.dias ?? null,
    foraOMes: condicao?.foraOMes ?? false,
    parcelasDias: condicao?.parcelasDias ?? null,
  }
}

export interface EntradaJobDoReceber extends EntradaJobFinanceiro {
  id: string
  clienteId: string
  /** Nota ou invoice em vigor do job; nulo = sem nota. */
  notaId: string | null
  /** Todas as linhas de `recebimentos` do job (o recebido é do JOB, não da nota: T-86, revisão da parte B). */
  recebimentos: readonly (LinhaRecebimento & { data: DataISO })[]
}

/**
 * R8. O job como as listas do financeiro o leem, ou o erro só dele. O recebido sai de todos os recebimentos em vigor do
 * job, mesmo os que apontam para uma nota estornada (a nota nova do job não zera o que já foi pago).
 */
export function montarJobDoReceber(e: EntradaJobDoReceber): { ok: JobDoReceber } | { erro: string } {
  const { id, clienteId, notaId, ...entrada } = e
  const r = montarJobFinanceiroSeguro(entrada)
  if ('erro' in r) return r
  return { ok: { ...r.ok, id, clienteId, notaId, ultimoRecebimentoEm: dataDoUltimoRecebimento(e.recebimentos) } }
}

/** R8. Em lote: os jobs que montaram vão para as listas e os indicadores; os com dado errado ficam à parte, com o erro. */
export function separarJobsDoReceber(entradas: readonly EntradaJobDoReceber[]): {
  jobs: JobDoReceber[]
  comErro: { id: string; erro: string }[]
} {
  const jobs: JobDoReceber[] = []
  const comErro: { id: string; erro: string }[] = []
  for (const e of entradas) {
    const r = montarJobDoReceber(e)
    if ('erro' in r) comErro.push({ id: e.id, erro: r.erro })
    else jobs.push(r.ok)
  }
  return { jobs, comErro }
}

/** Data do último recebimento em vigor (a mais recente); nulo sem recebimento. Base de "Pagos" e "Pago em". */
export function dataDoUltimoRecebimento(
  recebimentos: readonly { data: DataISO; estornado_em: string | null }[],
): DataISO | null {
  let ultima: DataISO | null = null
  for (const r of recebimentos) {
    if (!emVigor({ estornadoEm: r.estornado_em })) continue
    if (ultima === null || r.data > ultima) ultima = r.data
  }
  return ultima
}
