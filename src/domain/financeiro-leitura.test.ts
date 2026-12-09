import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import { type JobFinanceiro, situacaoFinanceira } from './financeiro'
import {
  custoEstaPago,
  type LinhaNota,
  type LinhaRecebimento,
  MoedaDiferenteDoJob,
  notaDoJob,
  pagamentosDoJob,
  valoresDosRecebimentos,
} from './financeiro-leitura'

const cal = criarCalendario()
const HOJE = '2026-12-10'

const receb = (extra: Partial<LinhaRecebimento> = {}): LinhaRecebimento => ({
  id: 'r1',
  valor: 100,
  moeda: 'BRL',
  estornado_em: null,
  ...extra,
})

const nota = (extra: Partial<LinhaNota> = {}): LinhaNota => ({
  id: 'n1',
  tipo: 'nf',
  numero: '101',
  emissao: '2026-12-01',
  vencimento: '2026-12-31',
  valor: '250.00',
  moeda: 'BRL',
  criado_em: '2026-12-01T10:00:00Z',
  estornado_em: null,
  ...extra,
})

describe('pagamentosDoJob', () => {
  it('dois recebimentos, um estornado: um pagamento', () => {
    const r = pagamentosDoJob(
      [receb({ id: 'r1', valor: 60 }), receb({ id: 'r2', valor: '40.00', estornado_em: '2026-12-05T12:00:00Z' })],
      'BRL',
    )
    expect(r).toEqual([{ centavos: 6000, moeda: 'BRL' }])
  })

  it('aceita numeric como texto e número', () => {
    expect(pagamentosDoJob([receb({ valor: '12.34' }), receb({ valor: 0.05 })], 'BRL')).toEqual([
      { centavos: 1234, moeda: 'BRL' },
      { centavos: 5, moeda: 'BRL' },
    ])
  })

  it('job em dólar com recebimento em dólar', () => {
    expect(pagamentosDoJob([receb({ moeda: 'USD', valor: '400.00' })], 'USD')).toEqual([
      { centavos: 40000, moeda: 'USD' },
    ])
  })

  it('recebimento em reais num job em dólar: erro só daquele job', () => {
    const jobs = [
      { moeda: 'USD' as const, recebimentos: [receb({ moeda: 'BRL' })] },
      { moeda: 'BRL' as const, recebimentos: [receb({ moeda: 'BRL', valor: 10 })] },
    ]
    const resultado = jobs.map((j) => {
      try {
        return pagamentosDoJob(j.recebimentos, j.moeda)
      } catch (e) {
        return e
      }
    })
    expect(resultado[0]).toBeInstanceOf(MoedaDiferenteDoJob)
    expect(resultado[1]).toEqual([{ centavos: 1000, moeda: 'BRL' }])
  })

  it('recebimento estornado em outra moeda não atrapalha', () => {
    expect(pagamentosDoJob([receb({ moeda: 'BRL', estornado_em: '2026-12-05T12:00:00Z' })], 'USD')).toEqual([])
  })

  it('moeda desconhecida lança erro', () => {
    expect(() => pagamentosDoJob([receb({ moeda: 'GBP' })], 'BRL')).toThrow()
  })

  it('sem recebimentos: lista vazia', () => expect(pagamentosDoJob([], 'BRL')).toEqual([]))
})

describe('valoresDosRecebimentos', () => {
  it('só os em vigor, cada um na moeda da própria linha (a conferência com o job é de quem monta)', () => {
    expect(
      valoresDosRecebimentos([
        receb({ valor: '400.50', moeda: 'BRL' }),
        receb({ id: 'r2', valor: 10, moeda: 'USD' }),
        receb({ id: 'r3', valor: 999, estornado_em: '2026-12-02T00:00:00Z' }),
      ]),
    ).toEqual([
      { centavos: 40050, moeda: 'BRL' },
      { centavos: 1000, moeda: 'USD' },
    ])
  })
})

describe('notaDoJob', () => {
  const vinculo = (documento_fiscal_id: string) => ({ documento_fiscal_id, job_id: 'j1' })

  it('sem vínculo: null', () => expect(notaDoJob([], [nota()])).toBeNull())

  it('nota em vigor ligada ao job', () => {
    expect(notaDoJob([vinculo('n1')], [nota()])).toEqual({
      id: 'n1',
      tipo: 'nf',
      numero: '101',
      emissao: '2026-12-01',
      vencimento: '2026-12-31',
      valor: { centavos: 25000, moeda: 'BRL' },
    })
  })

  it('nota estornada: null, e o job pago volta a "A faturar"', () => {
    const n = notaDoJob([vinculo('n1')], [nota({ estornado_em: '2026-12-05T12:00:00Z' })])
    expect(n).toBeNull()
    const job: JobFinanceiro = {
      ativo: true,
      total: { centavos: 25000, moeda: 'BRL' },
      pagamentos: pagamentosDoJob([receb({ valor: 250 })], 'BRL'),
      condicao: { modo: 'nota', dias: 30, foraOMes: false },
      documentoFiscal: 'nf',
      clientePessoaFisica: false,
      liberadoEm: '2026-11-20',
      nota: n,
    }
    expect(situacaoFinanceira(job, HOJE, cal)).toBe('A faturar')
  })

  it('nota estornada e reemitida: a nova', () => {
    const r = notaDoJob(
      [vinculo('n1'), vinculo('n2')],
      [
        nota({ id: 'n1', numero: '101', estornado_em: '2026-12-05T12:00:00Z' }),
        nota({ id: 'n2', numero: '102', emissao: '2026-12-05', criado_em: '2026-12-05T13:00:00Z' }),
      ],
    )
    expect(r?.id).toBe('n2')
    expect(r?.numero).toBe('102')
  })

  it('duas em vigor na mesma emissão: a registrada por último', () => {
    const r = notaDoJob(
      [vinculo('n1'), vinculo('n2')],
      [nota({ id: 'n2', criado_em: '2026-12-01T09:00:00Z' }), nota({ id: 'n1', criado_em: '2026-12-01T11:00:00Z' })],
    )
    expect(r?.id).toBe('n1')
  })

  it('nota de outro job não conta', () => {
    expect(notaDoJob([vinculo('n1')], [nota({ id: 'n9' })])).toBeNull()
  })

  it('invoice em dólar sem vencimento', () => {
    const r = notaDoJob([vinculo('n1')], [nota({ tipo: 'invoice', moeda: 'USD', vencimento: null, valor: 80 })])
    expect(r).toMatchObject({ tipo: 'invoice', vencimento: null, valor: { centavos: 8000, moeda: 'USD' } })
  })
})

describe('custoEstaPago', () => {
  const pagamentos = [
    { id: 'p1', estornado_em: null },
    { id: 'p2', estornado_em: '2026-12-05T12:00:00Z' },
  ]
  it('sem pagamento: não pago', () => expect(custoEstaPago({ pagamento_id: null }, pagamentos)).toBe(false))
  it('pagamento em vigor: pago', () => expect(custoEstaPago({ pagamento_id: 'p1' }, pagamentos)).toBe(true))
  it('pagamento estornado: não pago', () => expect(custoEstaPago({ pagamento_id: 'p2' }, pagamentos)).toBe(false))
  it('pagamento que não veio na lista: erro', () => {
    expect(() => custoEstaPago({ pagamento_id: 'p9' }, pagamentos)).toThrow()
  })
})
