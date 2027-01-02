import { describe, expect, it, vi } from 'vitest'
import { pagos } from '@/domain/contasAPagar'
import { custoDoRealizado } from '@/domain/custos'

vi.mock('./supabase', () => ({ supabase: {} }))

const { chaveDaOrigem, custoGravadoDe, custoLidoDe, custosPagosDe } = await import('./contasAPagar')

const linhaDoCusto = {
  id: 'c1',
  job_id: 'j1',
  parte_id: null,
  destino_id: 'd1',
  profissional_id: null,
  fornecedor_id: 'f1',
  regra_id: null,
  valor_manual: '70.00',
  valor_final: '70.00',
  moeda: 'BRL',
  vencimento: null,
  pagamento_id: 'p1',
  pagamentos_fornecedores: { estornado_em: null as string | null },
}

describe('custoGravadoDe', () => {
  it('pagamento em vigor: o custo está pago, com o valor gravado', () => {
    const g = custoGravadoDe(custoLidoDe(linhaDoCusto))
    expect(g).toEqual({
      fornecedorId: 'f1',
      valorManual: { centavos: 7000, moeda: 'BRL' },
      pago: true,
      valorFinal: { centavos: 7000, moeda: 'BRL' },
    })
  })

  it('pagamento estornado: volta a "a pagar" e o valor informado continua valendo', () => {
    const lido = custoLidoDe({ ...linhaDoCusto, pagamentos_fornecedores: { estornado_em: '2026-12-09T12:00:00Z' } })
    expect(lido.pagamentoEstornado).toBe(true)
    const gravado = custoGravadoDe(lido)
    expect(gravado.pago).toBe(false)
    const custo = custoDoRealizado({ prontoMarcado: true, valor: null, fornecedorId: 'f1', gravado })
    expect(custo).toEqual({ tipo: 'valor', valor: { centavos: 7000, moeda: 'BRL' }, origem: 'manual' })
  })

  it('sem pagamento: não está pago', () => {
    const lido = custoLidoDe({ ...linhaDoCusto, pagamento_id: null, pagamentos_fornecedores: null })
    expect(custoGravadoDe(lido).pago).toBe(false)
  })

  it('custo sem valor informado à mão', () => {
    expect(custoLidoDe({ ...linhaDoCusto, valor_manual: null }).valorManual).toBeNull()
  })
})

describe('chaveDaOrigem', () => {
  it('parte, destino e intérprete têm chaves diferentes', () => {
    const o = { parteId: null, destinoId: null, profissionalId: null }
    expect(chaveDaOrigem({ ...o, parteId: 'x' })).toBe('parte:x')
    expect(chaveDaOrigem({ ...o, destinoId: 'x' })).toBe('destino:x')
    expect(chaveDaOrigem({ ...o, profissionalId: 'x' })).toBe('profissional:x')
  })
})

describe('custosPagosDe', () => {
  const pagamento = {
    id: 'p1',
    fornecedor_id: 'f1',
    data: '2026-12-09',
    forma_pagamento: 'pix',
    estornado_em: null,
    custos: [
      {
        id: 'c1',
        job_id: 'j1',
        parte_id: 'pt1',
        destino_id: null,
        profissional_id: null,
        valor_final: '150.00',
        adiantado: '0.00',
        moeda: 'BRL',
      },
      {
        id: 'c2',
        job_id: 'j2',
        parte_id: null,
        destino_id: 'd1',
        profissional_id: null,
        valor_final: 80,
        adiantado: 0,
        moeda: 'BRL',
      },
    ],
    custo_adiantamentos: [],
  }

  it('cada custo do pagamento vira uma linha com o valor gravado e a data do pagamento', () => {
    const linhas = custosPagosDe(pagamento)
    expect(linhas.map((l) => [l.custoId, l.valor.centavos, l.data, l.formaPagamento])).toEqual([
      ['c1', 15000, '2026-12-09', 'pix'],
      ['c2', 8000, '2026-12-09', 'pix'],
    ])
  })

  it('entra na lista dos pagos do domínio', () => {
    expect(pagos(custosPagosDe(pagamento))).toHaveLength(2)
  })

  // T-198: uma parte antes e o resto depois.
  it('o pagamento do resto vale o custo menos o que já estava adiantado', () => {
    const resto = { ...pagamento, custos: [{ ...pagamento.custos[0], valor_final: '1000.00', adiantado: '700.00' }] }
    expect(custosPagosDe(resto)).toMatchObject([{ custoId: 'c1', adiantamento: false, valor: { centavos: 30000 } }])
  })

  it('o adiantamento é uma linha própria, com o valor pago naquele dia', () => {
    const a = { id: 'a1', job_id: 'j1', parte_id: 'pt1', valor: '500.00', moeda: 'BRL' }
    const esperado = [
      { custoId: 'a1', pagamentoId: 'p1', parteId: 'pt1', adiantamento: true, valor: { centavos: 50000 } },
    ]
    expect(custosPagosDe({ ...pagamento, custos: [], custo_adiantamentos: [a] })).toMatchObject(esperado)
    // O banco pode devolver a linha única fora da lista.
    expect(custosPagosDe({ ...pagamento, custos: [], custo_adiantamentos: a })).toMatchObject(esperado)
    expect(custosPagosDe({ ...pagamento, custos: [], custo_adiantamentos: null })).toEqual([])
  })
})
