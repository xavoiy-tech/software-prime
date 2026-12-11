import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Perfil } from '../equipe'
import { formatarDinheiro } from '../formato'
import {
  aDevolverDoJob,
  externosComTrabalho,
  listaADevolver,
  MSG_JOB_DESFEITO_NO_CANCELAMENTO,
  MSG_JOB_JA_CANCELADO,
  MSG_JOB_JA_LIBERADO,
  motivoDoCancelamento,
  type ParteParaCancelar,
  PERFIS_DO_CANCELAMENTO,
  podeCancelar,
  recusaDoEstadoNoCancelamento,
  resumoDoCancelamento,
  situacaoDoCancelado,
  TEXTO_DO_AVISO_A_DEVOLVER,
  TEXTO_DO_AVISO_A_DEVOLVER_E_NOTA,
  TEXTO_DO_AVISO_COM_NOTA,
  TEXTO_DO_AVISO_JOB_CANCELADO,
  textoDoAvisoDoCancelamento,
  totalADevolver,
} from './cancelamento'

const ativo = { desfeito: false, cancelado: false, liberado: false }
const real = (centavos: number, estornadoEm: string | null = null) => ({
  valor: { centavos, moeda: 'BRL' as const },
  estornadoEm,
})

describe('quem cancela (R1)', () => {
  it('comercial e coordenação cancelam; financeiro, executor e sem login não', () => {
    const quem = (perfil: Perfil | null) => podeCancelar({ perfil, ...ativo })
    expect(quem('comercial')).toBe(true)
    expect(quem('coordenacao')).toBe(true)
    expect(quem('financeiro')).toBe(false)
    expect(quem('executor')).toBe(false)
    expect(quem(null)).toBe(false)
  })

  it('o ponto único lista os dois perfis do provisório', () => {
    expect([...PERFIS_DO_CANCELAMENTO].sort()).toEqual(['comercial', 'coordenacao'])
  })
})

describe('em que estado (R2)', () => {
  it('job ativo pode; desfeito, cancelado e liberado são recusados com a frase de cada um', () => {
    expect(recusaDoEstadoNoCancelamento(ativo)).toBeNull()
    expect(recusaDoEstadoNoCancelamento({ ...ativo, desfeito: true })).toBe(MSG_JOB_DESFEITO_NO_CANCELAMENTO)
    expect(recusaDoEstadoNoCancelamento({ ...ativo, cancelado: true })).toBe(MSG_JOB_JA_CANCELADO)
    expect(recusaDoEstadoNoCancelamento({ ...ativo, liberado: true })).toBe(MSG_JOB_JA_LIBERADO)
    expect(MSG_JOB_JA_CANCELADO).toBe('Este job foi cancelado.')
  })

  it('a ordem das recusas é a do banco: desfeito, depois cancelado, depois liberado', () => {
    expect(recusaDoEstadoNoCancelamento({ desfeito: true, cancelado: true, liberado: true })).toBe(
      MSG_JOB_DESFEITO_NO_CANCELAMENTO,
    )
    expect(recusaDoEstadoNoCancelamento({ desfeito: false, cancelado: true, liberado: true })).toBe(
      MSG_JOB_JA_CANCELADO,
    )
  })

  it('o perfil certo não basta num job que não está ativo', () => {
    for (const estado of [{ desfeito: true }, { cancelado: true }, { liberado: true }]) {
      expect(podeCancelar({ perfil: 'comercial', ...ativo, ...estado })).toBe(false)
    }
  })
})

describe('motivo opcional (R3)', () => {
  it('em branco ou ausente vira nulo; com texto, tira as sobras', () => {
    expect(motivoDoCancelamento(undefined)).toBeNull()
    expect(motivoDoCancelamento(null)).toBeNull()
    expect(motivoDoCancelamento('   \n')).toBeNull()
    expect(motivoDoCancelamento('  cliente desistiu ')).toBe('cliente desistiu')
  })
})

describe('"a devolver" (R6)', () => {
  it('soma os recebimentos em vigor do job cancelado', () => {
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [real(10000)] })).toBe(10000)
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [real(10000), real(2550), real(1)] })).toBe(12551)
  })

  it('o recebimento estornado não conta', () => {
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [real(10000), real(5000, '2026-12-10T10:00:00Z')] })).toBe(
      10000,
    )
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [real(5000, '2026-12-10T10:00:00Z')] })).toBe(0)
  })

  it('cancelado sem recebimento e job que não foi cancelado devolvem zero', () => {
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [] })).toBe(0)
    expect(aDevolverDoJob({ cancelado: false, recebimentos: [real(10000)] })).toBe(0)
  })

  it('centavos exatos, sem erro de ponto flutuante (R$ 0,10 + R$ 0,20)', () => {
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [real(10), real(20)] })).toBe(30)
  })

  it('recebimento de valor zero não faz o job "a devolver"', () => {
    expect(aDevolverDoJob({ cancelado: true, recebimentos: [real(0)] })).toBe(0)
    expect(situacaoDoCancelado({ cancelado: true, recebimentos: [real(0)] })).toBeNull()
  })

  it('a situação "A devolver" só existe para cancelado com dinheiro em vigor', () => {
    expect(situacaoDoCancelado({ cancelado: true, recebimentos: [real(100)] })).toBe('A devolver')
    expect(situacaoDoCancelado({ cancelado: true, recebimentos: [] })).toBeNull()
    expect(situacaoDoCancelado({ cancelado: false, recebimentos: [real(100)] })).toBeNull()
  })

  it('o total "A devolver" soma só os cancelados e ignora os demais', () => {
    expect(
      totalADevolver([
        { cancelado: true, recebimentos: [real(10000)] },
        { cancelado: true, recebimentos: [real(2500), real(100, '2026-12-01T00:00:00Z')] },
        { cancelado: true, recebimentos: [] },
        { cancelado: false, recebimentos: [real(99999)] },
      ]),
    ).toBe(12500)
    expect(totalADevolver([])).toBe(0)
  })
})

describe('tradutor de fora que já fez parte (R5)', () => {
  const parte = (mudancas: Partial<ParteParaCancelar> = {}): ParteParaCancelar => ({
    executorId: 'ext1',
    executorNome: 'Beatriz',
    executorExterno: true,
    iniciadaEm: null,
    concluidaEm: null,
    etapaRemovida: false,
    ...mudancas,
  })

  it('parte não iniciada não entra', () => {
    expect(externosComTrabalho([parte()])).toEqual([])
  })

  it('parte iniciada ou concluída entra', () => {
    expect(externosComTrabalho([parte({ iniciadaEm: '2026-12-10T10:00:00Z' })])).toEqual([
      { id: 'ext1', nome: 'Beatriz' },
    ])
    expect(externosComTrabalho([parte({ concluidaEm: '2026-12-10T10:00:00Z' })])).toEqual([
      { id: 'ext1', nome: 'Beatriz' },
    ])
  })

  it('interno, parte sem executor e etapa tirada não entram', () => {
    const feita = { iniciadaEm: '2026-12-10T10:00:00Z' }
    expect(externosComTrabalho([parte({ ...feita, executorExterno: false })])).toEqual([])
    expect(externosComTrabalho([parte({ ...feita, executorId: null })])).toEqual([])
    expect(externosComTrabalho([parte({ ...feita, etapaRemovida: true })])).toEqual([])
  })

  it('o mesmo tradutor com várias partes aparece uma vez; a lista vem em ordem de nome', () => {
    const feita = { iniciadaEm: '2026-12-10T10:00:00Z' }
    const r = externosComTrabalho([
      parte({ ...feita, executorId: 'ext2', executorNome: 'Zélia' }),
      parte(feita),
      parte({ ...feita, concluidaEm: '2026-12-11T10:00:00Z' }),
    ])
    expect(r).toEqual([
      { id: 'ext1', nome: 'Beatriz' },
      { id: 'ext2', nome: 'Zélia' },
    ])
  })
})

describe('o que a janela mostra antes de confirmar', () => {
  const nada = {
    emStandBy: false,
    pedidoDePrazoPendente: false,
    recebidoEmVigor: 0,
    notaEmVigor: false,
    externosComTrabalho: [],
  }

  it('job sem nada para avisar devolve lista vazia', () => {
    expect(resumoDoCancelamento(nada)).toEqual([])
  })

  it('mostra cada coisa que existe, com o valor recebido em reais', () => {
    const linhas = resumoDoCancelamento({
      emStandBy: true,
      pedidoDePrazoPendente: true,
      recebidoEmVigor: 123456,
      notaEmVigor: true,
      externosComTrabalho: [{ id: 'e1', nome: 'Beatriz' }],
    })
    expect(linhas).toHaveLength(5)
    expect(linhas[2]).toContain(formatarDinheiro(123456, 'BRL'))
    expect(linhas[2]).toContain('a devolver')
    expect(linhas[4]).toContain('Beatriz')
    expect(linhas[4]).toContain('A coordenação decide')
  })

  it('só o recebimento: uma linha', () => {
    expect(resumoDoCancelamento({ ...nada, recebidoEmVigor: 1 })).toHaveLength(1)
  })
})

describe('texto do aviso (R9)', () => {
  const nada = { notaEmVigor: false, recebimentoEmVigor: false }

  it('nunca leva dinheiro; diz que há valor a devolver e manda conferir a nota', () => {
    expect(textoDoAvisoDoCancelamento(nada)).toBe('Job cancelado.')
    expect(textoDoAvisoDoCancelamento({ ...nada, notaEmVigor: true })).toContain('conferir a nota')
    expect(textoDoAvisoDoCancelamento({ ...nada, recebimentoEmVigor: true })).toContain('valor recebido a devolver')
    const os4 = [
      nada,
      { ...nada, notaEmVigor: true },
      { ...nada, recebimentoEmVigor: true },
      { notaEmVigor: true, recebimentoEmVigor: true },
    ].map(textoDoAvisoDoCancelamento)
    for (const t of os4) expect(t).not.toMatch(/R\$|\d/)
    const ambos = textoDoAvisoDoCancelamento({ notaEmVigor: true, recebimentoEmVigor: true })
    expect(ambos).toContain('a devolver')
    expect(ambos).toContain('nota')
  })

  it('os textos de cancelar_job (migração) são os mesmos do domínio', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../../supabase/migrations/20261211210000_cancelar_job_aviso_a_devolver.sql'),
      'utf-8',
    )
    for (const t of [
      TEXTO_DO_AVISO_JOB_CANCELADO,
      TEXTO_DO_AVISO_COM_NOTA,
      TEXTO_DO_AVISO_A_DEVOLVER,
      TEXTO_DO_AVISO_A_DEVOLVER_E_NOTA,
    ]) {
      expect(sql).toContain(`'${t}'`)
    }
  })
})

describe('lista "A devolver" do financeiro (C2)', () => {
  const job = (id: string, canceladoEm: string, aDevolver: number) => ({
    id,
    rotulo: `R-${id}`,
    canceladoEm,
    aDevolver,
  })

  it('só o cancelado com dinheiro em vigor, o mais recente primeiro, com o total próprio', () => {
    const r = listaADevolver([
      job('a', '2026-12-01T10:00:00Z', 10),
      job('b', '2026-12-05T10:00:00Z', 20),
      job('sem', '2026-12-06T10:00:00Z', 0),
    ])
    expect(r.jobs.map((j) => j.id)).toEqual(['b', 'a'])
    expect(r.total).toBe(30)
  })

  it('lista vazia: total zero', () => {
    expect(listaADevolver([])).toEqual({ jobs: [], total: 0 })
  })

  it('do recebimento ao total em centavos exatos (R$ 0,10 + R$ 0,20), sem contar o estornado', () => {
    const doJob = aDevolverDoJob({
      cancelado: true,
      recebimentos: [real(10), real(20), real(500, '2026-12-02T00:00:00Z')],
    })
    expect(doJob).toBe(30)
    expect(listaADevolver([job('a', '2026-12-01T10:00:00Z', doJob)]).total).toBe(30)
  })

  it('moeda diferente de reais é recusada, não somada em silêncio', () => {
    const emDolar = { valor: { centavos: 100, moeda: 'USD' as never }, estornadoEm: null }
    expect(() => aDevolverDoJob({ cancelado: true, recebimentos: [emDolar] })).toThrow()
  })
})
