import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))

import type { OrigemDoJob } from '@/domain/contasAPagarDosJobs'
import type { DataISO } from '@/domain/diasUteis'
import { criarCalendario } from '@/domain/diasUteis'
import { montarFluxoPrevisto } from '@/domain/fluxoPrevisto'
import type { JobDoReceber } from '@/domain/recebimentos'
import { dadosDoFluxo, dadosDoJobParaOFluxo, dataDoBanco, jobParaOFluxo, origemParaOFluxo } from './fluxoPrevisto'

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

// ---------------------------------------------------------------------------
// O que o hook junta, e a saída da leitura entrando na conta do domínio

const HOJE = '2026-12-10' as DataISO // quinta-feira
const calendario = criarCalendario()

/** Job liberado em 01/12, cliente de 30 dias, R$ 1.000,00, sem nota: a faturar. */
function jobAFaturar(id: string): JobDoReceber {
  return {
    id,
    clienteId: 'c1',
    notaId: null,
    ultimoRecebimentoEm: null,
    ativo: true,
    total: { centavos: 100000, moeda: 'BRL' },
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: '2026-12-01',
    nota: null,
  } as JobDoReceber
}

/** Parte aberta de um job em produção, R$ 500,00, fornecedor de 30 dias. */
function parteAberta(jobId: string, chave: string): OrigemDoJob {
  return {
    fornecedorId: 'f1',
    quandoPagar: { modo: 'dias', dias: 30 },
    concluidaEm: null,
    jobEmProducao: true,
    custo: { tipo: 'valor', valor: { centavos: 50000, moeda: 'BRL' }, origem: 'regra' },
    chave,
    jobId,
    jobNumero: 7,
    jobRotulo: '21465_7',
    processo: 'TRD',
  } as unknown as OrigemDoJob
}

const leitura = { aprovadoEm: '2026-12-01T12:00:00Z', prazo: null, previsaoManual: null, emStandBy: false }
const semPrazos = { prazoDaParte: () => null, doJob: () => undefined }

describe('dadosDoFluxo', () => {
  it('junta jobs e trabalhos e entrega o dia de corte dos liberados (365 dias antes de hoje)', () => {
    const d = dadosDoFluxo({
      receber: { jobs: [jobAFaturar('j1')], leitura: new Map([['j1', leitura]]), comErro: [] },
      pagar: { origens: [parteAberta('j2', 'parte:p1')], prazos: semPrazos, comProblema: [] },
      hoje: HOJE,
      calendario,
    })
    expect(d.jobs.map((j) => j.id)).toEqual(['j1'])
    expect(d.origens.map((o) => o.chave)).toEqual(['parte:p1'])
    expect(d.jobsIgnoradosNaLeitura).toEqual([])
    expect(d.liberadosDesde).toBe('2025-12-10')
  })

  it('diz de que lado cada job ficou fora, sem repetir: entradas, saídas ou ambos', () => {
    const d = dadosDoFluxo({
      receber: { jobs: [], leitura: new Map(), comErro: [{ id: 'b' }, { id: 'a' }, { id: 'c' }] },
      pagar: { origens: [], prazos: semPrazos, comProblema: [{ id: 'c' }, { id: 'd' }] },
      hoje: HOJE,
      calendario,
    })
    expect(d.jobsIgnoradosNaLeitura).toEqual([
      { jobId: 'a', lado: 'entradas' },
      { jobId: 'b', lado: 'entradas' },
      { jobId: 'c', lado: 'ambos' },
      { jobId: 'd', lado: 'saidas' },
    ])
  })

  it('job sem leitura ou com data de aprovação ilegível fica fora das entradas, sem derrubar os outros', () => {
    const d = dadosDoFluxo({
      receber: {
        jobs: [jobAFaturar('ok'), jobAFaturar('sem-leitura'), jobAFaturar('ruim')],
        leitura: new Map([
          ['ok', leitura],
          ['ruim', { ...leitura, aprovadoEm: 'não é data' }],
        ]),
        comErro: [],
      },
      pagar: { origens: [], prazos: semPrazos, comProblema: [] },
      hoje: HOJE,
      calendario,
    })
    expect(d.jobs.map((j) => j.id)).toEqual(['ok'])
    expect(d.jobsIgnoradosNaLeitura).toEqual([
      { jobId: 'ruim', lado: 'entradas' },
      { jobId: 'sem-leitura', lado: 'entradas' },
    ])
  })

  it('o prazo da parte chega pela chave parte:<id>, e a leitura entra em montarFluxoPrevisto (uma entrada e uma saída)', () => {
    const d = dadosDoFluxo({
      receber: { jobs: [jobAFaturar('j1')], leitura: new Map([['j1', leitura]]), comErro: [] },
      pagar: {
        origens: [parteAberta('j2', 'parte:p1')],
        prazos: {
          prazoDaParte: (chave) => (chave === 'parte:p1' ? ('2026-12-14' as DataISO) : null),
          doJob: (id) => (id === 'j2' ? { prazo: '2026-12-30' as DataISO, emStandBy: false } : undefined),
        },
        comProblema: [],
      },
      hoje: HOJE,
      calendario,
    })
    const f = montarFluxoPrevisto({ ...d, visao: 'mes', horizonte: 3, incluirPrevisoes: true })
    expect(f.comProblema).toEqual([])
    // Job liberado em 01/12 + 30 dias = 31/12 (quinta, dia útil): R$ 1.000,00 a receber.
    const entradas = f.periodos.flatMap((p) => p.lancamentos).filter((l) => l.sentido === 'entrada')
    expect(entradas.map((l) => [l.data, l.valor])).toEqual([['2026-12-31', 100000]])
    // Parte aberta: prazo da parte 14/12 + 30 dias = 13/01/2027 (quarta): R$ 500,00 a pagar, previsão.
    const saidas = f.periodos.flatMap((p) => p.lancamentos).filter((l) => l.sentido === 'saida')
    expect(saidas.map((l) => [l.data, l.valor, l.confirmado])).toEqual([['2027-01-13', 50000, false]])
  })
})
