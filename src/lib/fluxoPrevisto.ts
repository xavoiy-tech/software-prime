import type { OrigemDoJob } from '@/domain/contasAPagarDosJobs'
import { type DataISO, dataDeInstante } from '@/domain/diasUteis'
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
