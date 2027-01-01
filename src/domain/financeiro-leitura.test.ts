import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import { type JobFinanceiro, situacaoFinanceira } from './financeiro'
import {
  custoEstaPago,
  type LinhaNota,
  type LinhaParcela,
  type LinhaRecebimento,
  notaDoJob,
  notasDoJob,
  pagamentosDoJob,
  parcelasGravadas,
  somaDosAdiantamentos,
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
    const r = pagamentosDoJob([
      receb({ id: 'r1', valor: 60 }),
      receb({ id: 'r2', valor: '40.00', estornado_em: '2026-12-05T12:00:00Z' }),
    ])
    expect(r).toEqual([{ centavos: 6000, moeda: 'BRL' }])
  })

  it('aceita numeric como texto e número', () => {
    expect(pagamentosDoJob([receb({ valor: '12.34' }), receb({ valor: 0.05 })])).toEqual([
      { centavos: 1234, moeda: 'BRL' },
      { centavos: 5, moeda: 'BRL' },
    ])
  })

  it('recebimento fora do real: erro claro só daquele job, nunca vira R$ em silêncio', () => {
    const jobs = [[receb({ moeda: 'USD' })], [receb({ moeda: 'BRL', valor: 10 })]]
    const resultado = jobs.map((recebimentos) => {
      try {
        return pagamentosDoJob(recebimentos)
      } catch (e) {
        return e
      }
    })
    expect(resultado[0]).toBeInstanceOf(Error)
    expect((resultado[0] as Error).message).toMatch(/moeda fora do real/)
    expect(resultado[1]).toEqual([{ centavos: 1000, moeda: 'BRL' }])
  })

  it('recebimento estornado em outra moeda não atrapalha', () => {
    expect(pagamentosDoJob([receb({ moeda: 'USD', estornado_em: '2026-12-05T12:00:00Z' })])).toEqual([])
  })

  it('moeda desconhecida lança erro', () => {
    expect(() => pagamentosDoJob([receb({ moeda: 'GBP' })])).toThrow(/moeda fora do real/)
  })

  it('sem recebimentos: lista vazia', () => expect(pagamentosDoJob([])).toEqual([]))

  it('só os em vigor, em reais (o do Arquivo)', () => {
    expect(
      pagamentosDoJob([
        receb({ valor: '400.50', moeda: 'BRL' }),
        receb({ id: 'r3', valor: 999, estornado_em: '2026-12-02T00:00:00Z' }),
      ]),
    ).toEqual([{ centavos: 40050, moeda: 'BRL' }])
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
      pagamentos: pagamentosDoJob([receb({ valor: 250 })]),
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

  it('invoice em reais sem vencimento', () => {
    const r = notaDoJob([vinculo('n1')], [nota({ tipo: 'invoice', vencimento: null, valor: 80 })])
    expect(r).toMatchObject({ tipo: 'invoice', vencimento: null, valor: { centavos: 8000, moeda: 'BRL' } })
  })

  it('nota fora do real lança erro claro', () => {
    expect(() => notaDoJob([vinculo('n1')], [nota({ moeda: 'USD' })])).toThrow(/moeda fora do real/)
  })
})

describe('notasDoJob (T-83 B3)', () => {
  const parcelas = [
    { id: 'p1', numero: 1 },
    { id: 'p2', numero: 2 },
  ]
  const vinculo = (nota: string, parcela: string | null) => ({
    documento_fiscal_id: nota,
    job_id: 'j1',
    parcela_id: parcela,
  })

  it('todas as notas em vigor, da emissão mais antiga para a mais nova, com o número da parcela', () => {
    const r = notasDoJob(
      [vinculo('n1', 'p1'), vinculo('n2', 'p2'), vinculo('n0', 'p1')],
      [
        nota({ id: 'n2', emissao: '2027-01-04', vencimento: null }),
        nota({ id: 'n1', emissao: '2026-12-01' }),
        nota({ id: 'n0', emissao: '2026-11-20', estornado_em: '2026-11-30T10:00:00Z' }),
        nota({ id: 'outra', emissao: '2026-12-02' }),
      ],
      parcelas,
    )
    expect(r.map((n) => [n.id, n.parcelaNumero, n.emissao])).toEqual([
      ['n1', 1, '2026-12-01'],
      ['n2', 2, '2027-01-04'],
    ])
    expect(r[0].valor).toEqual({ centavos: 25000, moeda: 'BRL' })
  })
  it('vínculo sem parcela (ou de antes da coluna) é nota única', () => {
    expect(notasDoJob([{ documento_fiscal_id: 'n1', job_id: 'j1' }], [nota()], [])[0].parcelaNumero).toBeNull()
    expect(notasDoJob([vinculo('n1', null)], [nota()], parcelas)[0].parcelaNumero).toBeNull()
  })
  it('parcela da nota em vigor que não foi lida é erro de leitura', () => {
    expect(() => notasDoJob([vinculo('n1', 'px')], [nota()], parcelas)).toThrow()
  })
})

describe('parcelasGravadas (T-83 B3)', () => {
  const linha = (extra: Partial<LinhaParcela>): LinhaParcela => ({
    id: 'p1',
    numero: 1,
    dias: 30,
    valor: '1000.00',
    moeda: 'BRL',
    substituida_em: null,
    ...extra,
  })
  it('só as vigentes, em centavos e na ordem dos números', () => {
    expect(
      parcelasGravadas([
        linha({ id: 'p2', numero: 2, dias: 60, valor: 2000 }),
        linha({ id: 'velha', numero: 1, valor: '1500.00', substituida_em: '2026-12-01T10:00:00Z' }),
        linha({}),
      ]),
    ).toEqual([
      { numero: 1, dias: 30, valor: 100000 },
      { numero: 2, dias: 60, valor: 200000 },
    ])
  })
  it('nenhuma vigente = nulo (valem as da condição)', () => {
    expect(parcelasGravadas([])).toBeNull()
    expect(parcelasGravadas([linha({ substituida_em: '2026-12-01T10:00:00Z' })])).toBeNull()
  })
  it('parcela fora do real é erro, nunca vira R$ em silêncio', () => {
    expect(() => parcelasGravadas([linha({ moeda: 'USD' })])).toThrow()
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

describe('somaDosAdiantamentos (T-198)', () => {
  const linha = (parte_id: string, valor: string | number, estornado_em: string | null = null) => ({
    parte_id,
    valor,
    pagamentos_fornecedores: { estornado_em },
  })

  it('soma por parte só os que estão em vigor', () => {
    const r = somaDosAdiantamentos([
      linha('p1', '500.00'),
      linha('p1', 200.5),
      linha('p2', '80.00'),
      linha('p1', '90.00', '2026-12-31T12:00:00Z'),
      linha('p3', '10.00', '2026-12-31T12:00:00Z'),
    ])
    expect([...r]).toEqual([
      ['p1', 70050],
      ['p2', 8000],
    ])
  })

  it('pagamento não lido ou valor ilegível é erro, nunca zero', () => {
    expect(() => somaDosAdiantamentos([{ ...linha('p1', '1.00'), pagamentos_fornecedores: null }])).toThrow()
    expect(() => somaDosAdiantamentos([linha('p1', 'x')])).toThrow()
  })
})
