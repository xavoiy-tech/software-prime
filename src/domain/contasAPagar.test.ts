import { describe, expect, it } from 'vitest'
import {
  agruparAPagar,
  type CustoDoJob,
  custoPorJob,
  indicadoresAPagar,
  itensAPagar,
  type JobComCustos,
  MSG_DATA_DO_PAGAMENTO,
  MSG_REAIS_SEM_COTACAO,
  type OrigemAPagar,
  pagos,
  podeVerAPagar,
  previstosEmProducao,
  semValorCalculado,
  textoSemValorCalculado,
  validarBaixaFornecedor,
} from './contasAPagar'
import { type Custo, custoDoRealizado } from './custos'
import { criarCalendario } from './diasUteis'
import type { Moeda, Valor } from './dinheiro'

const cal = criarCalendario()

const reais = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })
const valor = (centavos: number, moeda: Moeda = 'BRL'): Custo => ({
  tipo: 'valor',
  valor: { centavos, moeda },
  origem: 'regra',
})
const SEM_VALOR: Custo = { tipo: 'sem_valor', motivo: 'sem_regra' }
const PAGO: Custo = { tipo: 'valor', valor: reais(9900), origem: 'pago' }

function origem(campos: Partial<OrigemAPagar> = {}): OrigemAPagar {
  return {
    fornecedorId: 'forn-1',
    quandoPagar: { modo: 'dias', dias: 30 },
    concluidaEm: '2027-03-01',
    jobEmProducao: true,
    custo: valor(10000),
    ...campos,
  }
}

describe('quem vê o a pagar', () => {
  it('só coordenação e financeiro', () => {
    expect(podeVerAPagar('coordenacao')).toBe(true)
    expect(podeVerAPagar('financeiro')).toBe(true)
    expect(podeVerAPagar('comercial')).toBe(false)
    expect(podeVerAPagar(null)).toBe(false)
  })
})

describe('itensAPagar e semValorCalculado', () => {
  it('traz o valor e o vencimento (31/03/2027), mantendo o que a tela acrescentou', () => {
    const [item] = itensAPagar([{ ...origem(), etapa: 'TRD' }], cal)
    expect(item).toMatchObject({ etapa: 'TRD', valor: reais(10000), vencimento: '2027-03-31' })
  })

  it('custo zero, pago, em produção, sem fornecedor e sem custo ficam fora das duas listas', () => {
    const origens = [
      origem({ custo: valor(0) }),
      origem({ custo: PAGO }),
      origem({ concluidaEm: null }),
      origem({ fornecedorId: null }),
      origem({ custo: { tipo: 'nao_se_aplica' } }),
    ]
    expect(itensAPagar(origens, cal)).toEqual([])
    expect(semValorCalculado(origens)).toEqual([])
  })

  it('concluído sem valor vai só para "sem valor calculado"', () => {
    const origens = [origem({ custo: SEM_VALOR })]
    expect(itensAPagar(origens, cal)).toEqual([])
    expect(semValorCalculado(origens)).toHaveLength(1)
  })

  it('job já liberado ou cancelado continua devendo o trabalho concluído', () => {
    expect(itensAPagar([origem({ jobEmProducao: false })], cal)).toHaveLength(1)
  })

  it('interpretação só depois do "Realizado"', () => {
    const interpretacao = (realizadoEm: string | null) =>
      origem({
        concluidaEm: realizadoEm,
        custo: custoDoRealizado({
          prontoMarcado: realizadoEm !== null,
          valor: reais(80000),
          fornecedorId: 'forn-1',
          gravado: null,
        }),
      })
    expect(itensAPagar([interpretacao(null)], cal)).toEqual([])
    expect(previstosEmProducao([interpretacao(null)])).toEqual([])
    expect(itensAPagar([interpretacao('2027-03-01')], cal)[0].valor).toEqual(reais(80000))
  })
})

describe('agruparAPagar', () => {
  it('soma o mesmo fornecedor, vencimento e moeda', () => {
    const [grupo, ...resto] = agruparAPagar(itensAPagar([origem(), origem({ custo: valor(2550) })], cal))
    expect(resto).toEqual([])
    expect(grupo.total).toEqual(reais(12550))
    expect(grupo.itens).toHaveLength(2)
  })

  it('reais e euros do mesmo fornecedor são dois grupos', () => {
    const grupos = agruparAPagar(itensAPagar([origem(), origem({ custo: valor(15000, 'EUR') })], cal))
    expect(grupos.map((g) => g.total)).toEqual([reais(10000), { centavos: 15000, moeda: 'EUR' }])
  })

  it('vencimentos diferentes são grupos diferentes, do mais antigo para o mais novo', () => {
    const grupos = agruparAPagar(itensAPagar([origem(), origem({ concluidaEm: '2027-02-01' })], cal))
    expect(grupos.map((g) => g.vencimento)).toEqual(['2027-03-03', '2027-03-31'])
  })

  it('fornecedores diferentes não se juntam', () => {
    expect(agruparAPagar(itensAPagar([origem(), origem({ fornecedorId: 'forn-2' })], cal))).toHaveLength(2)
  })
})

describe('indicadoresAPagar', () => {
  const itens = [
    { valor: reais(10000), vencimento: '2027-03-09' },
    { valor: reais(2000), vencimento: '2027-03-10' },
    { valor: { centavos: 500, moeda: 'EUR' as const }, vencimento: '2027-03-11' },
  ]

  it('vencido ontem conta; o que vence hoje não', () => {
    const i = indicadoresAPagar(itens, [], '2027-03-10')
    expect(i.vencido).toMatchObject({ BRL: 10000, EUR: 0 })
    expect(i.temVencido).toBe(true)
    expect(i.aPagar).toMatchObject({ BRL: 12000, EUR: 500 })
  })

  it('nada vencido', () => {
    expect(indicadoresAPagar(itens, [], '2027-03-09').temVencido).toBe(false)
  })

  it('previsto: só o que está em produção em job ativo e já tem valor', () => {
    const previstos = previstosEmProducao([
      origem({ concluidaEm: null }),
      origem({ concluidaEm: null, custo: valor(300, 'USD') }),
      origem({ concluidaEm: null, jobEmProducao: false }),
      origem({ concluidaEm: null, custo: SEM_VALOR }),
      origem(),
    ])
    expect(indicadoresAPagar([], previstos, '2027-03-10').previsto).toMatchObject({ BRL: 10000, USD: 300 })
  })

  it('texto do que falta calcular', () => {
    expect(textoSemValorCalculado(0)).toBe('tudo calculado')
    expect(textoSemValorCalculado(3)).toBe('3 sem valor calculado')
  })
})

describe('validarBaixaFornecedor', () => {
  const euros: Valor = { centavos: 15000, moeda: 'EUR' }

  it('€ 150,00 a 6,1234 = R$ 918,51', () => {
    expect(validarBaixaFornecedor({ data: '2027-03-10', total: euros, cotacaoTexto: '6,1234' })).toEqual({
      ok: true,
      data: '2027-03-10',
      cotacao: 61234,
      valorBrl: 91851,
    })
  })

  it('euro sem cotação recusa', () => {
    expect(validarBaixaFornecedor({ data: '2027-03-10', total: euros, cotacaoTexto: '' })).toEqual({
      ok: false,
      mensagens: ['Informe a cotação.'],
    })
  })

  it('em reais não há cotação nem valor em reais à parte', () => {
    expect(validarBaixaFornecedor({ data: '2027-03-10', total: reais(100), cotacaoTexto: '' })).toEqual({
      ok: true,
      data: '2027-03-10',
      cotacao: null,
      valorBrl: null,
    })
    expect(validarBaixaFornecedor({ data: '2027-03-10', total: reais(100), cotacaoTexto: '5' })).toEqual({
      ok: false,
      mensagens: [MSG_REAIS_SEM_COTACAO],
    })
  })

  it('data vazia ou inexistente recusa', () => {
    for (const data of ['', '2027-02-30'])
      expect(validarBaixaFornecedor({ data, total: reais(100), cotacaoTexto: '' })).toEqual({
        ok: false,
        mensagens: [MSG_DATA_DO_PAGAMENTO],
      })
  })
})

describe('pagos', () => {
  const lancamento = (data: string, centavos: number, estornadoEm: string | null = null) => ({
    data,
    valor: reais(centavos),
    estornadoEm,
  })

  it('mais recentes primeiro, sem os estornados, com o valor gravado', () => {
    const lista = pagos([
      lancamento('2027-03-01', 100),
      lancamento('2027-03-05', 200, '2027-03-06T12:00:00Z'),
      lancamento('2027-03-03', 300),
    ])
    expect(lista.map((l) => [l.data, l.valor.centavos])).toEqual([
      ['2027-03-03', 300],
      ['2027-03-01', 100],
    ])
  })

  it('mostra no máximo 150', () => {
    const muitos = Array.from({ length: 151 }, () => lancamento('2027-03-01', 1))
    expect(pagos(muitos)).toHaveLength(150)
  })
})

describe('custoPorJob', () => {
  const custo = (c: Custo, cotacaoDoPagamento: number | null = null): CustoDoJob => ({ custo: c, cotacaoDoPagamento })
  const job = (campos: Partial<JobComCustos> = {}): JobComCustos => ({
    numero: 1,
    ativo: true,
    total: reais(100000),
    recebimentos: [],
    custos: [custo(valor(25000))],
    ...campos,
  })
  const dolares: Valor = { centavos: 40000, moeda: 'USD' }
  const recebido = (centavos: number) => ({
    valor: centavos,
    moeda: 'USD' as const,
    cotacao: 52000,
    valorBrl: (centavos * 52) / 10,
  })

  it('job de R$ 1.000,00 com custo de R$ 250,00: 25%', () => {
    expect(custoPorJob([job()])[0]).toMatchObject({ valorDoJob: 100000, custoExterno: 25000, pct: 2500 })
  })

  it('job em dólar sem recebimento, ou recebido pela metade, não converte', () => {
    for (const recebimentos of [[], [recebido(20000)]])
      expect(custoPorJob([job({ total: dolares, recebimentos })])[0]).toMatchObject({ valorDoJob: null, pct: null })
  })

  it('job em dólar recebido inteiro entra pelo que entrou em reais', () => {
    const [linha] = custoPorJob([job({ total: dolares, recebimentos: [recebido(40000)] })])
    expect(linha).toMatchObject({ valorDoJob: 208000, custoExterno: 25000, pct: 1202 })
  })

  it('custo em euro converte pela cotação do pagamento; sem pagamento não há total', () => {
    const euros = valor(5000, 'EUR')
    expect(custoPorJob([job({ custos: [custo(euros, 61000)] })])[0].custoExterno).toBe(30500)
    expect(custoPorJob([job({ custos: [custo(euros)] })])[0]).toMatchObject({ custoExterno: null, pct: null })
  })

  it('custo zero aparece; o que falta informar é contado e não soma', () => {
    const [linha] = custoPorJob([job({ custos: [custo(valor(0, 'EUR')), custo(SEM_VALOR)] })])
    expect(linha).toMatchObject({ custoExterno: 0, pct: 0, aInformar: 1 })
  })

  it('job de valor zero não tem percentual', () => {
    expect(custoPorJob([job({ total: reais(0) })])[0].pct).toBeNull()
  })

  it('só os ativos, do número maior para o menor', () => {
    const linhas = custoPorJob([job({ numero: 2 }), job({ numero: 9, ativo: false }), job({ numero: 5 })])
    expect(linhas.map((l) => l.numero)).toEqual([5, 2])
  })
})
