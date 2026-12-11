import { inicioDosLiberadosNoPagar, type OrigemDoJob } from '@/domain/contasAPagarDosJobs'
import { type Calendario, type DataISO, dataDeInstante } from '@/domain/diasUteis'
import type { JobParaOFluxo, OrigemParaOFluxo } from '@/domain/fluxoPrevisto'
import { situacaoDoStandBy } from '@/domain/job/standby'
import type { JobDoReceber } from '@/domain/recebimentos'
import type { JobDoFinanceiro } from './financeiro'
import { type LinhaStandBy, periodosDeStandBy } from './jobs'

// Leitura do fluxo previsto (T-92, parte B): só junta, sem regra nenhuma, o que as leituras do "A receber" e do "A pagar"
// já trazem com o que o domínio do fluxo (`src/domain/fluxoPrevisto.ts`) pede a mais: prazo do job, previsão manual,
// stand by e o prazo de cada parte de fornecedor. Nenhuma tabela nova e nenhuma leitura nova de etapas: comercial e
// financeiro não leem `job_etapas` nem `job_etapa_partes` (T-125); as partes vêm de `partes_externas_dos_jobs`
// (`src/lib/custosDosJobs.ts`). Os cálculos (datas, parcelas, períodos) ficam no domínio.

/** Uma data do banco (AAAA-MM-DD) como `DataISO`; nulo continua nulo. Data inexistente o domínio recusa (P-92-15). */
export function dataDoBanco(texto: string | null | undefined): DataISO | null {
  return texto === null || texto === undefined ? null : (texto as DataISO)
}

/** O que a leitura do job do financeiro traz a mais para o fluxo: prazo, previsão manual e se está em stand by. */
export function dadosDoJobParaOFluxo(linha: {
  prazo: string | null
  previsao_recebimento: string | null
  standby_periodos: readonly LinhaStandBy[]
}): { prazo: DataISO | null; previsaoManual: DataISO | null; emStandBy: boolean } {
  return {
    prazo: dataDoBanco(linha.prazo),
    previsaoManual: dataDoBanco(linha.previsao_recebimento),
    emStandBy: situacaoDoStandBy(periodosDeStandBy([...linha.standby_periodos])).emStandBy,
  }
}

/** O job da lista "A receber" com o que o fluxo prevê a mais (a aprovação, o prazo, a previsão manual e o stand by). */
export function jobParaOFluxo<J extends JobDoReceber>(
  job: J,
  leitura: Pick<JobDoFinanceiro, 'aprovadoEm' | 'prazo' | 'previsaoManual' | 'emStandBy'>,
): J & JobParaOFluxo {
  return {
    ...job,
    aprovadoEm: dataDeInstante(leitura.aprovadoEm),
    prazo: leitura.prazo,
    previsaoManual: leitura.previsaoManual,
    emStandBy: leitura.emStandBy,
  }
}

/** O que a leitura das contas a pagar sabe de cada job e de cada parte, para a data prevista das partes abertas. */
export interface PrazosDoPagar {
  /** `job_etapa_partes.prazo` pela chave do trabalho (`parte:<id>`); nulo = a parte não tem prazo. */
  prazoDaParte: (chave: string) => DataISO | null
  /** Prazo e stand by do job; nulo se o job não foi lido. */
  doJob: (jobId: string) => { prazo: DataISO | null; emStandBy: boolean } | undefined
}

/** O trabalho do fornecedor com o prazo da parte, o do job e o stand by. Job não lido: sem prazo e fora do stand by. */
export function origemParaOFluxo(origem: OrigemDoJob, prazos: PrazosDoPagar): OrigemParaOFluxo {
  const job = prazos.doJob(origem.jobId)
  return {
    ...origem,
    prazoDaParte: prazos.prazoDaParte(origem.chave),
    prazoDoJob: job?.prazo ?? null,
    emStandBy: job?.emStandBy ?? false,
  }
}

/** De que lado da leitura um job ficou fora do fluxo: só as entradas, só as saídas, ou os dois (P-92-15). */
export type LadoIgnorado = 'entradas' | 'saidas' | 'ambos'

export interface JobIgnoradoNaLeitura {
  jobId: string
  lado: LadoIgnorado
}

/** O que `montarFluxoPrevisto` (src/domain/fluxoPrevisto.ts) recebe da leitura; a tela acrescenta visão e horizonte. */
export interface DadosDoFluxo {
  jobs: JobParaOFluxo[]
  origens: OrigemParaOFluxo[]
  hoje: DataISO
  calendario: Calendario
  /**
   * Jobs que ficaram fora da leitura (dado inválido), com o lado: o job de um lado só continua no outro. A tela soma isto
   * ao `comProblema` de `montarFluxoPrevisto` e escreve "parte ou tudo fora do fluxo" (P-92-15).
   */
  jobsIgnoradosNaLeitura: JobIgnoradoNaLeitura[]
  /**
   * As saídas só vêm de jobs em produção e dos liberados desde este dia (janela das contas a pagar, 365 dias, PR #155): job
   * liberado antes e ainda não pago ao fornecedor fica fora das saídas. As entradas não têm esse corte.
   */
  liberadosDesde: DataISO
}

/**
 * Junta o que o "A receber" e o "A pagar" leram na entrada de `montarFluxoPrevisto`. Job ou trabalho que não se deixa
 * mapear (data ilegível) é ignorado e contado, nunca derruba a tela (P-92-15). Sem regra de cálculo.
 */
export function dadosDoFluxo<J extends JobDoReceber>({
  receber,
  pagar,
  hoje,
  calendario,
}: {
  receber: {
    jobs: readonly J[]
    leitura: ReadonlyMap<string, Pick<JobDoFinanceiro, 'aprovadoEm' | 'prazo' | 'previsaoManual' | 'emStandBy'>>
    comErro: readonly { id: string }[]
  }
  pagar: { origens: readonly OrigemDoJob[]; prazos: PrazosDoPagar; comProblema: readonly { id: string }[] }
  hoje: DataISO
  calendario: Calendario
}): DadosDoFluxo {
  const entradasFora = new Set(receber.comErro.map((j) => j.id))
  const saidasFora = new Set(pagar.comProblema.map((j) => j.id))

  const jobs: JobParaOFluxo[] = []
  for (const job of receber.jobs) {
    const leitura = receber.leitura.get(job.id)
    try {
      if (!leitura) throw new Error('Job sem leitura.')
      jobs.push(jobParaOFluxo(job, leitura))
    } catch {
      entradasFora.add(job.id)
    }
  }
  const origens: OrigemParaOFluxo[] = []
  for (const o of pagar.origens) {
    try {
      origens.push(origemParaOFluxo(o, pagar.prazos))
    } catch {
      saidasFora.add(o.jobId)
    }
  }

  const jobsIgnoradosNaLeitura = [...new Set([...entradasFora, ...saidasFora])].sort().map(
    (jobId): JobIgnoradoNaLeitura => ({
      jobId,
      lado:
        entradasFora.has(jobId) && saidasFora.has(jobId) ? 'ambos' : entradasFora.has(jobId) ? 'entradas' : 'saidas',
    }),
  )
  return { jobs, origens, hoje, calendario, jobsIgnoradosNaLeitura, liberadosDesde: inicioDosLiberadosNoPagar(hoje) }
}
