import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())

vi.mock('./supabase', () => ({ supabase: { rpc } }))

import { lerPartesParaCustos } from './custosDosJobs'
import { CHAVES_DAS_LISTAS_ABERTAS, chaveDaLista } from './jobs'

type Resposta = { data: unknown[]; error: null } | { data: null; error: { message: string } }

const parte = (jobId: string, n: number, x: Record<string, unknown> = {}) => ({
  parte_id: `${jobId}-p${n}`,
  job_id: jobId,
  etapa_id: `${jobId}-e1`,
  etapa_cod: 'TRD',
  item_id: 'i1',
  destino_id: 'd1',
  etapa_ordem: 1,
  etapa_removida: false,
  etapa_origem: 'gerada',
  etapa_rodada: 1,
  numero: n,
  partes_na_etapa: 1,
  partes_no_grupo_da_cotacao: 1,
  executor_id: 'ext1',
  executor_externo: true,
  concluida_em: null,
  prazo: '2026-12-20',
  palavras: 100,
  palavras_contadas: null,
  parcial_id: null,
  arquivo_ids: null,
  ...x,
})

const ids = (n: number) => Array.from({ length: n }, (_, i) => `j${String(i).padStart(4, '0')}`)
const chamadas = (nome: string) => rpc.mock.calls.filter((c) => c[0] === nome).map((c) => c[1].p_job_ids as string[])

/** Responde cada função com o que o teste mandar; o padrão é lista vazia. */
function responder(
  partes: (ids: string[]) => Resposta = () => ({ data: [], error: null }),
  destinos: (ids: string[]) => Resposta = () => ({ data: [], error: null }),
) {
  rpc.mockImplementation(async (nome: string, args: { p_job_ids: string[] }) =>
    nome === 'partes_externas_dos_jobs' ? partes(args.p_job_ids) : destinos(args.p_job_ids),
  )
}

beforeEach(() => {
  rpc.mockReset()
  responder()
})

describe('lerPartesParaCustos', () => {
  it('sem jobs não chama o banco', async () => {
    const r = await lerPartesParaCustos([])
    expect(rpc).not.toHaveBeenCalled()
    expect(r.partesPorJob.size).toBe(0)
    expect(r.destinosPorJob.size).toBe(0)
  })

  it('250 jobs viram 3 chamadas de cada função, de até 100 jobs, em ordem', async () => {
    const todos = ids(250)
    await lerPartesParaCustos(todos)
    for (const nome of ['partes_externas_dos_jobs', 'destinos_com_etapas_dos_jobs']) {
      const c = chamadas(nome)
      expect(c.map((x) => x.length)).toEqual([100, 100, 50])
      expect(c.flat()).toEqual(todos)
    }
  })

  it('junta partes e destinos por job e converte as colunas', async () => {
    responder(
      () => ({
        data: [
          parte('j0000', 1),
          parte('j0000', 2, { arquivo_ids: ['a1'], concluida_em: '2026-12-10T12:00:00Z' }),
          parte('j0001', 1),
        ],
        error: null,
      }),
      () => ({
        data: [
          { job_id: 'j0000', destino_id: 'd1' },
          { job_id: 'j0000', destino_id: 'd2' },
          { job_id: 'j0001', destino_id: 'd1' },
        ],
        error: null,
      }),
    )
    const r = await lerPartesParaCustos(['j0000', 'j0001'])
    expect(r.partesPorJob.get('j0000')?.map((p) => p.parteId)).toEqual(['j0000-p1', 'j0000-p2'])
    expect(r.partesPorJob.get('j0001')).toHaveLength(1)
    expect(r.partesPorJob.get('j0000')?.[0]).toMatchObject({
      jobId: 'j0000',
      etapaCod: 'TRD',
      partesNaEtapa: 1,
      partesNoGrupoDaCotacao: 1,
      executorExterno: true,
      arquivoIds: [],
    })
    expect(r.partesPorJob.get('j0000')?.[1]).toMatchObject({ arquivoIds: ['a1'], concluidaEm: '2026-12-10T12:00:00Z' })
    expect(r.destinosPorJob.get('j0000')).toEqual(['d1', 'd2'])
    expect(r.destinosPorJob.get('j0001')).toEqual(['d1'])
  })

  it('resposta de partes com 1000 linhas é refeita em duas metades, sem perder nem repetir parte', async () => {
    const todos = ids(4)
    // Os 4 jobs juntos enchem a resposta; cada metade devolve só as suas partes.
    responder((pedidos) => {
      const n = pedidos.length === 4 ? 1000 : 3
      return { data: Array.from({ length: n }, (_, i) => parte(pedidos[i % pedidos.length], i + 1)), error: null }
    })
    const r = await lerPartesParaCustos(todos)
    expect(chamadas('partes_externas_dos_jobs')).toEqual([todos, todos.slice(0, 2), todos.slice(2)])
    const total = [...r.partesPorJob.values()].reduce((s, l) => s + l.length, 0)
    expect(total).toBe(6)
  })

  it('resposta de destinos com 1000 linhas também é dividida', async () => {
    const todos = ids(4)
    responder(undefined, (pedidos) => {
      const n = pedidos.length === 4 ? 1000 : 2
      return {
        data: Array.from({ length: n }, (_, i) => ({ job_id: pedidos[i % pedidos.length], destino_id: `d${i}` })),
        error: null,
      }
    })
    const r = await lerPartesParaCustos(todos)
    expect(chamadas('destinos_com_etapas_dos_jobs')).toEqual([todos, todos.slice(0, 2), todos.slice(2)])
    expect([...r.destinosPorJob.values()].flat()).toHaveLength(4)
  })

  it('um job só com 1000 linhas falha em vez de devolver resposta possivelmente cortada', async () => {
    responder(() => ({ data: Array.from({ length: 1000 }, (_, i) => parte('j0000', i + 1)), error: null }))
    await expect(lerPartesParaCustos(['j0000'])).rejects.toThrow(/limite/)
    responder(undefined, () => ({
      data: Array.from({ length: 1000 }, (_, i) => ({ job_id: 'j0000', destino_id: `d${i}` })),
      error: null,
    }))
    await expect(lerPartesParaCustos(['j0000'])).rejects.toThrow(/limite/)
  })

  it('erro numa chamada derruba a leitura inteira, sem resultado parcial', async () => {
    let n = 0
    responder((pedidos) => {
      n += 1
      return n === 2
        ? { data: null, error: { message: 'permissão negada' } }
        : { data: pedidos.map((j) => parte(j, 1)), error: null }
    })
    await expect(lerPartesParaCustos(ids(250))).rejects.toMatchObject({ message: 'permissão negada' })
  })

  it('erro na função de destinos também derruba a leitura', async () => {
    responder(undefined, () => ({ data: null, error: { message: 'falhou' } }))
    await expect(lerPartesParaCustos(ids(3))).rejects.toMatchObject({ message: 'falhou' })
  })
})

describe('chaves das listas de jobs em aberto', () => {
  it('a releitura da Visão Geral alcança a lista completa e a resumida', () => {
    expect(CHAVES_DAS_LISTAS_ABERTAS).toEqual([
      ['jobs', 'lista', 'abertos'],
      ['jobs', 'lista-resumida', 'abertos'],
    ])
    // As chaves reais das consultas começam por elas.
    expect(chaveDaLista('lista-resumida', false).slice(0, 3)).toEqual(CHAVES_DAS_LISTAS_ABERTAS[1])
    expect(chaveDaLista('lista', false, '2026-12-01').slice(0, 3)).toEqual(CHAVES_DAS_LISTAS_ABERTAS[0])
  })
})
