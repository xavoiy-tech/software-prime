import { describe, expect, it } from 'vitest'
import {
  adiantados,
  agruparAdiantados,
  agruparAPagar,
  aguardandoAprovacao,
  custoPorJob,
  indicadoresAPagar,
  itensAPagar,
  type JobComCustos,
  lerValorPagoAgora,
  MSG_DATA_DO_PAGAMENTO,
  type OrigemAPagar,
  pagos,
  podeVerAPagar,
  previstosEmProducao,
  semValorCalculado,
  textoSemValorCalculado,
  totalQueFalta,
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

describe('"mediante aprovação": aguardandoAprovacao e itensAPagar (T-169 C)', () => {
  const aprovacao = { modo: 'aprovacao' as const, dias: null }
  const concluida = (campos: Partial<OrigemAPagar> = {}) => origem({ quandoPagar: aprovacao, ...campos })

  it('concluída sem marcação fica fora de "A pagar" e dentro de "aguardando"', () => {
    const o = concluida()
    expect(itensAPagar([o], cal)).toEqual([])
    expect(aguardandoAprovacao([o])).toEqual([o])
  })

  it('depois da marcação sai do bloco e entra em "A pagar" com o vencimento do dia da marcação', () => {
    // Concluída em 01/03/2027, marcada três dias depois (quinta 04/03).
    const o = concluida({ aprovadoEm: '2027-03-04' })
    expect(aguardandoAprovacao([o])).toEqual([])
    expect(itensAPagar([o], cal)[0]).toMatchObject({ vencimento: '2027-03-04', valor: reais(10000) })
  })

  it('marcação em sábado passa à segunda; em feriado do calendário recebido, ao próximo dia útil', () => {
    expect(itensAPagar([concluida({ aprovadoEm: '2027-03-06' })], cal)[0].vencimento).toBe('2027-03-08')
    const comFeriado = criarCalendario([{ data: '2027-03-04', nome: 'Feriado local' }])
    expect(itensAPagar([concluida({ aprovadoEm: '2027-03-04' })], comFeriado)[0].vencimento).toBe('2027-03-05')
  })

  it('marcação anterior à conclusão não vale: continua aguardando', () => {
    const o = concluida({ aprovadoEm: '2027-02-27' })
    expect(itensAPagar([o], cal)).toEqual([])
    expect(aguardandoAprovacao([o])).toHaveLength(1)
  })

  it('valor zero, já pago e em produção ficam fora dos dois; sem valor segue em "sem valor calculado"', () => {
    const origens = [
      concluida({ custo: valor(0) }),
      concluida({ custo: PAGO }),
      concluida({ concluidaEm: null }),
      concluida({ fornecedorId: null }),
      concluida({ custo: SEM_VALOR }),
    ]
    expect(aguardandoAprovacao(origens)).toEqual([])
    expect(itensAPagar(origens, cal)).toEqual([])
    expect(semValorCalculado(origens)).toHaveLength(1)
  })

  it('os outros modos não leem a marcação e contam da conclusão', () => {
    const marcada = origem({ quandoPagar: { modo: 'dias', dias: 3 }, aprovadoEm: '2027-03-20' })
    expect(itensAPagar([marcada], cal)[0].vencimento).toBe('2027-03-04')
    expect(aguardandoAprovacao([marcada])).toEqual([])
  })

  it('duas partes do mesmo tradutor com marcações em dias diferentes viram dois grupos', () => {
    const itens = itensAPagar([concluida({ aprovadoEm: '2027-03-04' }), concluida({ aprovadoEm: '2027-03-05' })], cal)
    expect(agruparAPagar(itens).map((g) => g.vencimento)).toEqual(['2027-03-04', '2027-03-05'])
  })

  it('o vencido e os indicadores só contam o que já tem data', () => {
    const itens = itensAPagar([concluida(), concluida({ aprovadoEm: '2027-03-04' })], cal)
    expect(indicadoresAPagar(itens, [], '2027-03-10')).toMatchObject({ aPagar: 10000, vencido: 10000 })
  })
})

describe('agruparAPagar', () => {
  it('soma o mesmo fornecedor e vencimento', () => {
    const [grupo, ...resto] = agruparAPagar(itensAPagar([origem(), origem({ custo: valor(2550) })], cal))
    expect(resto).toEqual([])
    expect(grupo.total).toEqual(reais(12550))
    expect(grupo.itens).toHaveLength(2)
  })

  it('valor fora do real nunca é somado em silêncio', () => {
    expect(() => agruparAPagar(itensAPagar([origem(), origem({ custo: valor(15000, 'EUR' as never) })], cal))).toThrow()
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
    { valor: reais(500), vencimento: '2027-03-11' },
  ]

  it('vencido ontem conta; o que vence hoje não', () => {
    const i = indicadoresAPagar(itens, [], '2027-03-10')
    expect(i.vencido).toBe(10000)
    expect(i.temVencido).toBe(true)
    expect(i.aPagar).toBe(12500)
  })

  it('nada vencido', () => {
    expect(indicadoresAPagar(itens, [], '2027-03-09').temVencido).toBe(false)
  })

  it('previsto: só o que está em produção em job ativo e já tem valor', () => {
    const previstos = previstosEmProducao([
      origem({ concluidaEm: null }),
      origem({ concluidaEm: null, custo: valor(300) }),
      origem({ concluidaEm: null, jobEmProducao: false }),
      origem({ concluidaEm: null, custo: SEM_VALOR }),
      origem(),
    ])
    expect(indicadoresAPagar([], previstos, '2027-03-10').previsto).toBe(10300)
  })

  it('texto do que falta calcular', () => {
    expect(textoSemValorCalculado(0)).toBe('tudo calculado')
    expect(textoSemValorCalculado(3)).toBe('3 sem valor calculado')
  })
})

describe('validarBaixaFornecedor', () => {
  it('a baixa só pede a data: sem cotação do dia nem valor em reais à parte', () => {
    expect(validarBaixaFornecedor({ data: '2027-03-10' })).toEqual({ ok: true, data: '2027-03-10' })
  })

  it('data vazia ou inexistente recusa', () => {
    for (const data of ['', '2027-02-30'])
      expect(validarBaixaFornecedor({ data })).toEqual({ ok: false, mensagens: [MSG_DATA_DO_PAGAMENTO] })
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
  const job = (campos: Partial<JobComCustos> = {}): JobComCustos => ({
    numero: 1,
    ativo: true,
    total: reais(100000),
    custos: [valor(25000)],
    ...campos,
  })

  it('job de R$ 1.000,00 com custo de R$ 250,00: 25%', () => {
    expect(custoPorJob([job()])[0]).toMatchObject({ valorDoJob: 100000, custoExterno: 25000, pct: 2500 })
  })

  it('o valor do job e o custo são sempre em reais, sem conversão nem "—"', () => {
    const [linha] = custoPorJob([job({ total: reais(208000) })])
    expect(linha).toMatchObject({ valorDoJob: 208000, custoExterno: 25000, pct: 1202 })
  })

  it('custo fora do real não é somado em silêncio', () => {
    expect(() => custoPorJob([job({ custos: [valor(5000, 'EUR' as never)] })])).toThrow()
  })

  it('custo zero aparece; o que falta informar é contado e não soma', () => {
    const [linha] = custoPorJob([job({ custos: [valor(0), SEM_VALOR] })])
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

describe('adiantados: pagamento antes de o serviço terminar (T-198)', () => {
  const adiantado = { modo: 'antecipado' as const, dias: null }
  const aberta = (campos: Partial<OrigemAPagar> = {}) =>
    origem({ quandoPagar: adiantado, concluidaEm: null, ...campos })

  it('parte aberta de job em produção, de tradutor "adiantado", com valor ou a informar', () => {
    const origens = [aberta(), aberta({ custo: SEM_VALOR })]
    expect(adiantados(origens)).toEqual(origens)
  })

  it('fica de fora: outra forma de pagar, concluída, job fora de produção, paga, zero, sem custo e sem fornecedor', () => {
    const origens = [
      aberta({ quandoPagar: { modo: 'dias', dias: 30 } }),
      aberta({ quandoPagar: { modo: 'aprovacao', dias: null } }),
      aberta({ concluidaEm: '2027-03-01' }),
      aberta({ jobEmProducao: false }),
      aberta({ custo: PAGO }),
      aberta({ custo: valor(0) }),
      aberta({ custo: { tipo: 'nao_se_aplica' } }),
      aberta({ fornecedorId: null }),
    ]
    expect(adiantados(origens)).toEqual([])
    expect(agruparAdiantados(origens)).toEqual([])
  })

  it('não muda "A pagar", "Vencido", "sem valor calculado" nem o "Previsto"', () => {
    const origens = [aberta(), aberta({ custo: SEM_VALOR })]
    expect(itensAPagar(origens, cal)).toEqual([])
    expect(semValorCalculado(origens)).toEqual([])
    expect(previstosEmProducao(origens)).toEqual([reais(10000)])
  })

  it('agrupa por fornecedor, sem vencimento, com o total só do que tem valor', () => {
    const origens = [
      aberta(),
      aberta({ custo: SEM_VALOR }),
      aberta({ custo: valor(2550) }),
      aberta({ fornecedorId: 'forn-2', custo: SEM_VALOR }),
    ]
    const [um, dois, ...resto] = agruparAdiantados(origens)
    expect(resto).toEqual([])
    expect(um).toMatchObject({ fornecedorId: 'forn-1', vencimento: null, total: reais(12550) })
    expect(um.itens.map((i) => i.valor)).toEqual([reais(10000), reais(2550)])
    expect(um.servicos.map((s) => s.custo.tipo)).toEqual(['valor', 'sem_valor', 'valor'])
    expect(dois).toMatchObject({ fornecedorId: 'forn-2', total: reais(0), itens: [] })
    expect(dois.servicos).toHaveLength(1)
  })

  it('depois de concluído, o que não foi pago entra em "A pagar" pela regra do cadastro (sábado vai à segunda)', () => {
    // 06/03/2027 é um sábado.
    const [item] = itensAPagar([aberta({ concluidaEm: '2027-03-06' })], cal)
    expect(item.vencimento).toBe('2027-03-08')
    expect(adiantados([aberta({ concluidaEm: '2027-03-06' })])).toEqual([])
  })

  it('pago não volta a aparecer quando o serviço é concluído', () => {
    const paga = aberta({ concluidaEm: '2027-03-01', custo: PAGO })
    expect(itensAPagar([paga], cal)).toEqual([])
    expect(semValorCalculado([paga])).toEqual([])
    expect(adiantados([paga])).toEqual([])
  })
})

describe('uma parte antes e o resto depois (T-198)', () => {
  const comUmaParte = (campos: Partial<OrigemAPagar> = {}) =>
    origem({ quandoPagar: { modo: 'antecipado', dias: null }, concluidaEm: null, adiantado: 4000, ...campos })

  it('aberta: continua em "Adiantado" com o que falta, e o previsto é só o resto', () => {
    const [grupo] = agruparAdiantados([comUmaParte(), comUmaParte({ adiantado: 0 })])
    expect(grupo.itens.map((i) => i.valor)).toEqual([reais(6000), reais(10000)])
    expect(grupo.total).toEqual(reais(16000))
    expect(grupo.itens[0].custo).toEqual(valor(10000)) // o custo do serviço não muda
    expect(previstosEmProducao([comUmaParte()])).toEqual([reais(6000)])
  })

  it('coberta: sai do bloco; adiantada a mais: fica só para avisar, sem nada a pagar', () => {
    expect(adiantados([comUmaParte({ adiantado: 10000 })])).toEqual([])
    const [grupo] = agruparAdiantados([comUmaParte({ adiantado: 11000 })])
    expect(grupo).toMatchObject({ itens: [], total: reais(0) })
    expect(grupo.servicos).toHaveLength(1)
    expect(previstosEmProducao([comUmaParte({ adiantado: 11000 })])).toEqual([])
  })

  it('entregue: "A pagar" e "Vencido" mostram só o resto; coberta ou a mais não aparece', () => {
    const itens = itensAPagar([comUmaParte({ concluidaEm: '2027-03-01' })], cal)
    expect(itens).toMatchObject([{ valor: reais(6000), vencimento: '2027-03-01' }])
    expect(indicadoresAPagar(itens, [], '2027-03-10')).toMatchObject({ aPagar: 6000, vencido: 6000 })
    expect(itensAPagar([comUmaParte({ concluidaEm: '2027-03-01', adiantado: 10000 })], cal)).toEqual([])
    expect(itensAPagar([comUmaParte({ concluidaEm: '2027-03-01', adiantado: 12000 })], cal)).toEqual([])
  })

  it('o cadastro mudou para "mediante aprovação": aguarda com o que falta', () => {
    const aguarda = aguardandoAprovacao([
      comUmaParte({ concluidaEm: '2027-03-01', quandoPagar: { modo: 'aprovacao', dias: null } }),
    ])
    expect(totalQueFalta(aguarda)).toBe(6000)
  })

  it('"Valor pago agora": menor = uma parte; igual = o resto; maior, zero, negativo e vazio recusados', () => {
    expect(lerValorPagoAgora('40,00', 10000)).toEqual({ ok: true, tipo: 'adiantamento', centavos: 4000 })
    expect(lerValorPagoAgora('100,00', 10000)).toEqual({ ok: true, tipo: 'resto', centavos: 10000 })
    expect(lerValorPagoAgora('100,01', 10000)).toMatchObject({
      ok: false,
      mensagem: expect.stringContaining('passa do que falta'),
    })
    expect(lerValorPagoAgora('0', 10000)).toMatchObject({
      ok: false,
      mensagem: expect.stringContaining('maior que zero'),
    })
    expect(lerValorPagoAgora('-5', 10000)).toMatchObject({
      ok: false,
      mensagem: expect.stringContaining('maior que zero'),
    })
    expect(lerValorPagoAgora('', 10000)).toMatchObject({
      ok: false,
      mensagem: expect.stringContaining('Informe o valor'),
    })
    expect(lerValorPagoAgora('abc', 10000).ok).toBe(false)
  })
})
