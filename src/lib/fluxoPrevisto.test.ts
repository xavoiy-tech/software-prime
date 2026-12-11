import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))

import type { OrigemDoJob } from '@/domain/contasAPagarDosJobs'
import type { DataISO } from '@/domain/diasUteis'
import type { JobDoReceber } from '@/domain/recebimentos'
import { dadosDoJobParaOFluxo, dataDoBanco, jobParaOFluxo, origemParaOFluxo } from './fluxoPrevisto'

const padrao = { prazo: '2026-12-18', previsao_recebimento: null, standby_periodos: [] }
const periodo = (fim: string | null) => ({
  id: 'p1',
  inicio: '2026-12-01',
  fim,
  motivo: 'Cliente pediu pausa',
  dias_uteis_parados: fim === null ? null : 3,
  dias_uteis_prorrogados: 0,
})

describe('dadosDoJobParaOFluxo', () => {
  it('traz o prazo e a previsão manual como datas, e nulo quando não há', () => {
    expect(dadosDoJobParaOFluxo({ ...padrao, previsao_recebimento: '2027-01-05' })).toEqual({
      prazo: '2026-12-18',
      previsaoManual: '2027-01-05',
      emStandBy: false,
    })
    expect(dadosDoJobParaOFluxo({ ...padrao, prazo: null })).toMatchObject({ prazo: null, previsaoManual: null })
  })

  it('só o stand by aberto conta: o encerrado não', () => {
    expect(dadosDoJobParaOFluxo({ ...padrao, standby_periodos: [periodo(null)] }).emStandBy).toBe(true)
    expect(dadosDoJobParaOFluxo({ ...padrao, standby_periodos: [periodo('2026-12-04')] }).emStandBy).toBe(false)
    expect(
      dadosDoJobParaOFluxo({ ...padrao, standby_periodos: [periodo('2026-12-04'), { ...periodo(null), id: 'p2' }] })
        .emStandBy,
    ).toBe(true)
  })
})

describe('dataDoBanco', () => {
  it('nulo e indefinido ficam nulos', () => {
    expect(dataDoBanco(null)).toBeNull()
    expect(dataDoBanco(undefined)).toBeNull()
    expect(dataDoBanco('2026-12-10')).toBe('2026-12-10')
  })
})

describe('jobParaOFluxo', () => {
  const job = { id: 'j1', clienteId: 'c1', notaId: null, ativo: true } as unknown as JobDoReceber

  it('acrescenta ao job do A receber a aprovação (dia de São Paulo), o prazo, a previsão manual e o stand by', () => {
    const r = jobParaOFluxo(job, {
      aprovadoEm: '2026-12-03T02:30:00Z', // 23h30 do dia 2 em São Paulo
      prazo: '2026-12-18' as DataISO,
      previsaoManual: '2027-01-05' as DataISO,
      emStandBy: true,
    })
    expect(r).toMatchObject({
      id: 'j1',
      aprovadoEm: '2026-12-02',
      prazo: '2026-12-18',
      previsaoManual: '2027-01-05',
      emStandBy: true,
    })
  })
})

describe('origemParaOFluxo', () => {
  const origem = { chave: 'parte:p1', jobId: 'j1', jobNumero: 7, jobRotulo: '1_7', processo: 'TRD' } as OrigemDoJob

  it('junta o prazo da parte, o do job e o stand by do job', () => {
    const prazos = {
      prazoDaParte: (c: string) => (c === 'parte:p1' ? ('2026-12-15' as DataISO) : null),
      doJob: (id: string) => (id === 'j1' ? { prazo: '2026-12-18' as DataISO, emStandBy: true } : undefined),
    }
    expect(origemParaOFluxo(origem, prazos)).toMatchObject({
      chave: 'parte:p1',
      prazoDaParte: '2026-12-15',
      prazoDoJob: '2026-12-18',
      emStandBy: true,
    })
  })

  it('parte sem prazo e job não lido: sem datas e fora do stand by', () => {
    const r = origemParaOFluxo(origem, { prazoDaParte: () => null, doJob: () => undefined })
    expect(r).toMatchObject({ prazoDaParte: null, prazoDoJob: null, emStandBy: false })
  })
})
