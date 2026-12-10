import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobParaFila } from '@/domain/fila'
import type { ServicoDisponivel } from '@/domain/job/disponiveis'

const rpc = vi.hoisted(() => vi.fn())
const lista = vi.hoisted(() => ({ atual: [] as ServicoDisponivel[] }))

vi.mock('./supabase', () => ({ supabase: { rpc } }))
vi.mock('@/domain/job/disponiveis', async (original) => ({
  ...(await original<typeof import('@/domain/job/disponiveis')>()),
  servicosDisponiveis: () => lista.atual,
}))

import { lerDisponiveis, registrarDisponiveis } from './disponiveis'

const servico = (parteId: string, documento: string | null, executorId = 'bruna'): ServicoDisponivel => ({
  chave: `${executorId}|e|${documento ?? parteId}`,
  executorId,
  etapaId: 'e',
  etapaCod: 'REV',
  parteId,
  documento,
})

const job = {} as JobParaFila
const ler = async () => job

beforeEach(() => {
  rpc.mockReset()
  rpc.mockResolvedValue({ data: 1, error: null })
  lista.atual = [servico('r1', '01')]
})

describe('registrarDisponiveis', () => {
  it('pede o aviso só do que é novo e não de quem agiu', async () => {
    lista.atual = [servico('r1', '01'), servico('t2', '02', 'ana')]
    await registrarDisponiveis({ jobId: 'j1', antes: [], ler, quemAgiu: 'ana' })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('registrar_disponiveis', {
      p_job_id: 'j1',
      p_itens: [{ parte_id: 'r1', documento: '01' }],
    })
  })

  it('o que já estava disponível não gera chamada', async () => {
    await registrarDisponiveis({ jobId: 'j1', antes: [servico('r1', '01')], ler, quemAgiu: 'ana' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sem a leitura de antes, não avisa', async () => {
    await registrarDisponiveis({ jobId: 'j1', antes: null, ler, quemAgiu: 'ana' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('mais de 200 documentos vão em mais de uma chamada', async () => {
    lista.atual = Array.from({ length: 250 }, (_, i) => servico('r1', String(i + 100)))
    await registrarDisponiveis({ jobId: 'j1', antes: [], ler, quemAgiu: 'ana' })
    expect(rpc.mock.calls.map((c) => c[1].p_itens.length)).toEqual([200, 50])
  })

  it('erro do banco ou da leitura não vira erro para quem chamou', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'x' } })
    await expect(registrarDisponiveis({ jobId: 'j1', antes: [], ler, quemAgiu: 'ana' })).resolves.toBeUndefined()
    rpc.mockRejectedValue(new Error('rede'))
    await expect(registrarDisponiveis({ jobId: 'j1', antes: [], ler, quemAgiu: 'ana' })).resolves.toBeUndefined()
    const quebrado = async () => {
      throw new Error('leitura')
    }
    await expect(
      registrarDisponiveis({ jobId: 'j1', antes: [], ler: quebrado, quemAgiu: 'ana' }),
    ).resolves.toBeUndefined()
  })
})

describe('lerDisponiveis', () => {
  it('leitura que falha ou job que sumiu devolve nulo, sem erro', async () => {
    expect(
      await lerDisponiveis(async () => {
        throw new Error('x')
      }),
    ).toBeNull()
    expect(await lerDisponiveis(async () => null)).toBeNull()
    expect(await lerDisponiveis(ler)).toEqual(lista.atual)
  })
})
