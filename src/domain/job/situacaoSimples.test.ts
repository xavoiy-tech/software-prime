import { describe, expect, it } from 'vitest'
import {
  type EtapaParaAndamento,
  type JobParaAndamento,
  type ParteParaAndamento,
  statusDoJob,
  statusParaConsultor,
} from '../andamento'
import { situacaoSimplesDoJob } from './situacaoSimples'

const parte = (id: string, x: Partial<ParteParaAndamento> = {}): ParteParaAndamento => ({
  id,
  executorId: 'ext1',
  executorExterno: true,
  iniciada: false,
  pausada: false,
  concluida: false,
  ...x,
})

const etapa = (id: string, ordem: number, partes: ParteParaAndamento[]): EtapaParaAndamento => ({
  id,
  etapaCod: ordem === 1 ? 'TRD' : 'REV',
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem,
  revisaoParalela: false,
  partes,
})

/** O que o job tem de serviço, coerente com o `pronto_em`: o banco só o mantém quando nada está aberto. */
const SERVICOS: { nome: string; etapas: EtapaParaAndamento[]; podeEstarMarcado: boolean }[] = [
  { nome: 'job sem etapas', etapas: [], podeEstarMarcado: true },
  {
    nome: 'tudo concluído',
    etapas: [
      etapa('e1', 1, [parte('p1', { iniciada: true, concluida: true })]),
      etapa('e2', 2, [parte('p2', { iniciada: true, concluida: true })]),
    ],
    podeEstarMarcado: true,
  },
  {
    nome: 'tudo concluído, com etapa removida aberta',
    etapas: [
      etapa('e1', 1, [parte('p1', { iniciada: true, concluida: true })]),
      { ...etapa('e2', 2, [parte('p2')]), removida: true },
    ],
    podeEstarMarcado: true,
  },
  { nome: 'ninguém alocado', etapas: [etapa('e1', 1, [parte('p1', { executorId: null })])], podeEstarMarcado: false },
  {
    nome: 'em produção',
    etapas: [etapa('e1', 1, [parte('p1', { iniciada: true })]), etapa('e2', 2, [parte('p2', { executorId: null })])],
    podeEstarMarcado: false,
  },
  {
    nome: 'revisão aberta depois da tradução concluída',
    etapas: [etapa('e1', 1, [parte('p1', { iniciada: true, concluida: true })]), etapa('e2', 2, [parte('p2')])],
    podeEstarMarcado: false,
  },
]

const STAND_BY: { nome: string; emStandBy: boolean; motivoStandBy: string | null }[] = [
  { nome: 'sem stand by', emStandBy: false, motivoStandBy: null },
  { nome: 'stand by sem motivo', emStandBy: true, motivoStandBy: null },
  { nome: 'stand by com motivo', emStandBy: true, motivoStandBy: 'Cliente pediu para aguardar' },
]

describe('situacaoSimplesDoJob contra o status completo (statusParaConsultor + statusDoJob)', () => {
  // Todas as combinações coerentes: liberado, cancelado, stand by (com e sem motivo) e pronto marcado, por tipo de serviço.
  for (const s of SERVICOS) {
    for (const sb of STAND_BY) {
      for (const liberado of [false, true]) {
        for (const cancelado of [false, true]) {
          for (const prontoMarcado of s.podeEstarMarcado ? [false, true] : [false]) {
            const nome = [
              s.nome,
              sb.nome,
              liberado ? 'liberado' : null,
              cancelado ? 'cancelado' : null,
              prontoMarcado ? 'pronto marcado' : null,
            ]
              .filter(Boolean)
              .join(', ')
            it(nome, () => {
              const job: JobParaAndamento = {
                etapas: s.etapas,
                liberado,
                cancelado,
                emStandBy: sb.emStandBy,
                motivoStandBy: sb.motivoStandBy,
                prontoMarcado,
              }
              const completo = statusParaConsultor(statusDoJob(job), job.motivoStandBy, job.prontoMarcado)
              const simples = situacaoSimplesDoJob({
                liberado,
                cancelado,
                emStandBy: sb.emStandBy,
                motivoStandBy: sb.motivoStandBy,
                prontoMarcado,
              })
              expect(simples).toEqual(completo)
            })
          }
        }
      }
    }
  }
})

describe('situacaoSimplesDoJob: precedência', () => {
  const base = { liberado: false, cancelado: false, emStandBy: false, motivoStandBy: null, prontoMarcado: false }

  it('sem nada marcado, o job está em andamento', () => {
    expect(situacaoSimplesDoJob(base)).toEqual({ rotulo: 'Em andamento', dica: '' })
  })

  it('job sem etapas "Realizado" marcado fica disponível para liberar; não marcado, em andamento', () => {
    expect(situacaoSimplesDoJob({ ...base, prontoMarcado: true }).rotulo).toBe('Disponível para liberar')
    expect(situacaoSimplesDoJob(base).rotulo).toBe('Em andamento')
  })

  it('stand by vence o pronto marcado e leva o motivo na dica', () => {
    expect(
      situacaoSimplesDoJob({ ...base, emStandBy: true, motivoStandBy: 'Aguardando aprovação', prontoMarcado: true }),
    ).toEqual({
      rotulo: 'Stand by',
      dica: 'Aguardando aprovação',
    })
  })

  it('stand by sem motivo tem dica vazia, nunca "null"', () => {
    expect(situacaoSimplesDoJob({ ...base, emStandBy: true }).dica).toBe('')
  })

  it('liberado vence o stand by; cancelado vence o stand by e o pronto', () => {
    expect(situacaoSimplesDoJob({ ...base, liberado: true, emStandBy: true, prontoMarcado: true }).rotulo).toBe(
      'Liberado',
    )
    expect(situacaoSimplesDoJob({ ...base, cancelado: true, emStandBy: true, prontoMarcado: true }).rotulo).toBe(
      'Cancelado',
    )
  })

  it('o motivo do stand by é ignorado fora do stand by', () => {
    expect(situacaoSimplesDoJob({ ...base, motivoStandBy: 'sobra' })).toEqual({ rotulo: 'Em andamento', dica: '' })
  })

  it('única diferença para o domínio completo: pronto marcado com etapa aberta (o banco não deixa existir)', () => {
    const job: JobParaAndamento = {
      etapas: [etapa('e1', 1, [parte('p1')])],
      liberado: false,
      cancelado: false,
      emStandBy: false,
      prontoMarcado: true,
    }
    expect(statusParaConsultor(statusDoJob(job), null, true).rotulo).toBe('Em andamento')
    expect(situacaoSimplesDoJob({ ...base, prontoMarcado: true }).rotulo).toBe('Disponível para liberar')
  })
})
