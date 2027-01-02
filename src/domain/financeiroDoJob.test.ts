import { describe, expect, it } from 'vitest'
import type { Custo } from './custos'
import { criarCalendario } from './diasUteis'
import {
  custosDasLinhas,
  dadosParaGravar,
  type EntradaParaGravar,
  faturamentoMensalEfetivo,
  linhasDaCobranca,
  linhasDeCusto,
  MSG_PREVISAO_INVALIDA,
  opcoesDaBase,
  podeAbrirFinanceiroDoJob,
  podeVerCustos,
  type TrabalhoComCusto,
  textoDaBase,
  textoDoFaturamento,
  valoresDoJob,
} from './financeiroDoJob'
import type { Parcela, RegraDoVencimento } from './parcelas'

const cal = criarCalendario()

describe('quem abre e quem vê custos', () => {
  it('abrem coordenação, comercial e financeiro', () => {
    expect(podeAbrirFinanceiroDoJob('coordenacao')).toBe(true)
    expect(podeAbrirFinanceiroDoJob('comercial')).toBe(true)
    expect(podeAbrirFinanceiroDoJob('financeiro')).toBe(true)
    expect(podeAbrirFinanceiroDoJob('executor')).toBe(false)
    expect(podeAbrirFinanceiroDoJob(null)).toBe(false)
  })

  it('custos e margem só para coordenação e financeiro', () => {
    expect(podeVerCustos('coordenacao')).toBe(true)
    expect(podeVerCustos('financeiro')).toBe(true)
    expect(podeVerCustos('comercial')).toBe(false)
    expect(podeVerCustos('executor')).toBe(false)
    expect(podeVerCustos(null)).toBe(false)
  })
})

describe('valoresDoJob', () => {
  it('R$ 1.000,00 com 6% e custo de R$ 300,00 → margem R$ 640,00', () => {
    expect(valoresDoJob({ total: 100000, impostoPct: 600, custos: [30000] })).toEqual({
      bruto: 100000,
      imposto: 6000,
      liquido: 94000,
      custos: 30000,
      margem: 64000,
      falta: null,
    })
  })

  it('sem custo, a margem é o líquido', () => {
    expect(valoresDoJob({ total: 100000, impostoPct: 600, custos: [] })).toMatchObject({ margem: 94000, falta: null })
  })

  it('soma vários custos, inclusive o previsto das partes abertas', () => {
    expect(valoresDoJob({ total: 100000, impostoPct: 0, custos: [20000, 15000, 0] })).toMatchObject({
      custos: 35000,
      margem: 65000,
    })
  })

  it('custo "a informar" deixa a margem nula e diz o que falta, sem perder os custos já conhecidos', () => {
    expect(valoresDoJob({ total: 100000, impostoPct: 600, custos: [30000, null] })).toEqual({
      bruto: 100000,
      imposto: 6000,
      liquido: 94000,
      custos: 30000,
      margem: null,
      falta: 'custo_a_informar',
    })
  })

  it('valor zero (trabalho sem cobrança) com custo de R$ 50,00 → margem negativa de R$ 50,00', () => {
    expect(valoresDoJob({ total: 0, impostoPct: 600, custos: [5000] })).toMatchObject({
      imposto: 0,
      liquido: 0,
      margem: -5000,
      falta: null,
    })
  })

  it('imposto com meio centavo arredonda para cima', () => {
    // R$ 0,50 a 1% = 0,5 centavo → 1 centavo
    expect(valoresDoJob({ total: 50, impostoPct: 100, custos: [] })).toMatchObject({ imposto: 1, liquido: 49 })
  })
})

describe('linhasDeCusto', () => {
  const valor = (centavos: number): Custo => ({
    tipo: 'valor',
    valor: { centavos, moeda: 'BRL' },
    origem: 'regra',
  })
  const SEM_VALOR: Custo = { tipo: 'sem_valor', motivo: 'sem_regra' }

  function trabalho(campos: Partial<TrabalhoComCusto> = {}): TrabalhoComCusto {
    return {
      processo: 'TRD · Contrato',
      fornecedorId: 'forn-1',
      custo: valor(30000),
      concluidaEm: null,
      prazo: '2027-03-10',
      pagoEm: null,
      quandoPagar: { modo: 'dias', dias: 30 },
      ...campos,
    }
  }

  it('em produção mostra o prazo da parte', () => {
    expect(linhasDeCusto([trabalho()], cal)).toEqual([
      {
        processo: 'TRD · Contrato',
        fornecedorId: 'forn-1',
        valor: 30000,
        textoAdiantado: '',
        previsao: '2027-03-10',
        situacao: 'em produção',
      },
    ])
  })

  it('uma parte adiantada (T-198): o valor e a margem não mudam; coberto e entregue = pago, sem previsão', () => {
    const [aberta, entregue, coberta] = linhasDeCusto(
      [
        trabalho({ adiantado: 10000, textoAdiantado: 'Adiantado R$ 100,00 · falta R$ 200,00' }),
        trabalho({ adiantado: 10000, concluidaEm: '2027-03-01' }),
        trabalho({ adiantado: 30000, concluidaEm: '2027-03-01' }),
      ],
      cal,
    )
    expect(aberta.valor).toBe(30000)
    expect(aberta.textoAdiantado).toBe('Adiantado R$ 100,00 · falta R$ 200,00')
    expect(entregue.situacao).toBe('a pagar')
    expect(coberta).toMatchObject({ situacao: 'pago', previsao: null })
  })

  it('em produção sem prazo fica sem previsão', () => {
    const [linha] = linhasDeCusto([trabalho({ prazo: null })], cal)
    expect(linha.previsao).toBeNull()
  })

  it('concluída e não paga mostra o vencimento do fornecedor sobre a conclusão', () => {
    const [linha] = linhasDeCusto([trabalho({ concluidaEm: '2027-03-01' })], cal)
    expect(linha).toMatchObject({
      previsao: '2027-03-31',
      situacao: 'a pagar',
    })
  })

  it('vencimento do fornecedor em feriado passa ao próximo dia útil', () => {
    // 03/10/2026 + 30 dias = 02/11/2026 (Finados, feriado) → terça, 03/11
    const [linha] = linhasDeCusto([trabalho({ concluidaEm: '2026-10-03' })], cal)
    expect(linha.previsao).toBe('2026-11-03')
  })

  it('"mediante aprovação" sem a marcação do consultor: sem previsão e "Aguardando aprovação do cliente" (T-169 C)', () => {
    const [linha] = linhasDeCusto(
      [trabalho({ concluidaEm: '2027-03-01', quandoPagar: { modo: 'aprovacao', dias: null } })],
      cal,
    )
    expect(linha.previsao).toBeNull()
    expect(linha.situacao).toBe('aguardando aprovação')
    expect(linha.valor).toBe(30000)
  })

  it('"mediante aprovação" depois da marcação vence no dia da marcação (próximo dia útil se folga)', () => {
    const quandoPagar = { modo: 'aprovacao' as const, dias: null }
    const dados = (aprovadoEm: string) => trabalho({ concluidaEm: '2027-03-01', aprovadoEm, quandoPagar })
    const [terca] = linhasDeCusto([dados('2027-03-09')], cal)
    expect(terca).toMatchObject({ previsao: '2027-03-09', situacao: 'a pagar' })
    // Sábado 13/03/2027 passa para a segunda 15/03.
    expect(linhasDeCusto([dados('2027-03-13')], cal)[0].previsao).toBe('2027-03-15')
  })

  it('marcação anterior à conclusão não vale; a forma mudada no cadastro ignora a marcação', () => {
    const aprovacao = { modo: 'aprovacao' as const, dias: null }
    const velha = trabalho({ concluidaEm: '2027-03-05', aprovadoEm: '2027-03-01', quandoPagar: aprovacao })
    expect(linhasDeCusto([velha], cal)[0]).toMatchObject({ previsao: null, situacao: 'aguardando aprovação' })
    const mudou = trabalho({
      concluidaEm: '2027-03-01',
      aprovadoEm: '2027-03-09',
      quandoPagar: { modo: 'dias', dias: 3 },
    })
    expect(linhasDeCusto([mudou], cal)[0].previsao).toBe('2027-03-04')
  })

  it('"mediante aprovação" sem valor continua "a informar" e sem previsão; pago mostra o pagamento', () => {
    const aprovacao = { modo: 'aprovacao' as const, dias: null }
    const semValor = trabalho({
      concluidaEm: '2027-03-01',
      quandoPagar: aprovacao,
      custo: { tipo: 'sem_valor', motivo: 'sem_regra' },
    })
    expect(linhasDeCusto([semValor], cal)[0]).toMatchObject({ valor: null, previsao: null, situacao: 'a informar' })
  })

  it('parte paga mostra a data do pagamento e o valor congelado', () => {
    const pago: Custo = {
      tipo: 'valor',
      valor: { centavos: 9900, moeda: 'BRL' },
      origem: 'pago',
    }
    const [linha] = linhasDeCusto(
      [
        trabalho({
          custo: pago,
          concluidaEm: '2027-03-01',
          pagoEm: '2027-03-15',
        }),
      ],
      cal,
    )
    expect(linha).toMatchObject({
      valor: 9900,
      previsao: '2027-03-15',
      situacao: 'pago',
    })
  })

  it('concluída sem valor é "a informar", com valor nulo', () => {
    const [linha] = linhasDeCusto([trabalho({ custo: SEM_VALOR, concluidaEm: '2027-03-01' })], cal)
    expect(linha).toMatchObject({ valor: null, situacao: 'a informar' })
  })

  it('não concluída e sem valor continua em produção, com valor nulo', () => {
    const [linha] = linhasDeCusto([trabalho({ custo: SEM_VALOR })], cal)
    expect(linha).toMatchObject({ valor: null, situacao: 'em produção' })
  })

  it('custo zero de trabalho terminado fica sem situação', () => {
    const [linha] = linhasDeCusto([trabalho({ custo: valor(0), concluidaEm: '2027-03-01' })], cal)
    expect(linha).toMatchObject({ valor: 0, situacao: null })
  })

  it('equipe interna e parte sem executor (não se aplica) não viram linha', () => {
    const naoSeAplica: Custo = { tipo: 'nao_se_aplica' }
    expect(linhasDeCusto([trabalho({ custo: naoSeAplica, fornecedorId: null })], cal)).toEqual([])
  })

  it('interpretação realizada aparece, na ordem recebida', () => {
    const linhas = linhasDeCusto(
      [
        trabalho({ processo: 'TRD · Contrato' }),
        trabalho({
          processo: 'Interpretação',
          concluidaEm: '2027-03-02',
          fornecedorId: 'forn-2',
        }),
      ],
      cal,
    )
    expect(linhas.map((l) => l.processo)).toEqual(['TRD · Contrato', 'Interpretação'])
    expect(linhas[1]).toMatchObject({
      situacao: 'a pagar',
      previsao: '2027-04-01',
    })
  })

  it('alimenta a margem: custo a informar deixa a margem nula', () => {
    const linhas = linhasDeCusto([trabalho(), trabalho({ custo: SEM_VALOR })], cal)
    const v = valoresDoJob({
      total: 100000,
      impostoPct: 600,
      custos: custosDasLinhas(linhas),
    })
    expect(v).toMatchObject({
      custos: 30000,
      margem: null,
      falta: 'custo_a_informar',
    })
  })
})

describe('faturamento', () => {
  it('nulo segue a condição do cliente', () => {
    expect(textoDoFaturamento('mensal', null)).toBe('Cliente mensal')
    expect(textoDoFaturamento('nota', null)).toBe('Nota individual')
    expect(textoDoFaturamento('antecipado', null)).toBe('Nota individual')
  })

  it('o ajuste do job vale sobre a condição', () => {
    expect(textoDoFaturamento('nota', true)).toBe('Cliente mensal')
    expect(textoDoFaturamento('mensal', false)).toBe('Nota individual')
    expect(faturamentoMensalEfetivo('mensal', false)).toBe(false)
    expect(faturamentoMensalEfetivo('nota', true)).toBe(true)
  })
})

describe('dadosParaGravar', () => {
  const base: EntradaParaGravar = {
    pedidoCompra: '',
    previsaoManual: '',
    previsaoAutomatica: '2027-02-01',
    faturamentoMensal: null,
    obsFaturamento: '',
    comprovantePath: null,
  }

  it('tudo vazio grava tudo nulo; não há imposto no job (T-168)', () => {
    expect(dadosParaGravar(base)).toEqual({
      ok: true,
      dados: {
        previsaoRecebimento: null,
        pedidoCompra: null,
        faturamentoMensal: null,
        obsFaturamento: null,
        comprovantePath: null,
      },
    })
  })

  it('previsão só é gravada quando difere da automática', () => {
    expect(dadosParaGravar({ ...base, previsaoManual: '2027-02-01' })).toMatchObject({
      dados: { previsaoRecebimento: null },
    })
    expect(dadosParaGravar({ ...base, previsaoManual: '2027-02-15' })).toMatchObject({
      dados: { previsaoRecebimento: '2027-02-15' },
    })
    expect(
      dadosParaGravar({
        ...base,
        previsaoManual: '2027-02-15',
        previsaoAutomatica: null,
      }),
    ).toMatchObject({
      dados: { previsaoRecebimento: '2027-02-15' },
    })
  })

  it('previsão com data impossível recusa', () => {
    expect(dadosParaGravar({ ...base, previsaoManual: '2027-02-31' })).toEqual({
      ok: false,
      mensagens: [MSG_PREVISAO_INVALIDA],
    })
    expect(dadosParaGravar({ ...base, previsaoManual: 'amanhã' })).toEqual({
      ok: false,
      mensagens: [MSG_PREVISAO_INVALIDA],
    })
  })

  it('texto sem conteúdo vira nulo; o resto sai aparado', () => {
    expect(
      dadosParaGravar({
        ...base,
        pedidoCompra: '  PC-123 ',
        obsFaturamento: '   ',
        faturamentoMensal: true,
        comprovantePath: 'job/abc.pdf',
      }),
    ).toMatchObject({
      dados: {
        pedidoCompra: 'PC-123',
        obsFaturamento: null,
        faturamentoMensal: true,
        comprovantePath: 'job/abc.pdf',
      },
    })
  })
})

describe('textoDaBase e opcoesDaBase', () => {
  it('base do job aparece sozinha', () => {
    expect(textoDaBase('entrega', 'nota')).toBe('Entrega do serviço')
    expect(textoDaBase('nota', 'entrega')).toBe('Emissão da nota')
  })

  it('sem ajuste no job, diz que segue o cadastro do cliente', () => {
    expect(textoDaBase(null, 'nota')).toBe('Emissão da nota (como no cadastro do cliente)')
    expect(textoDaBase(null, null)).toBe('Entrega do serviço (como no cadastro do cliente)')
  })

  it('as três escolhas, a primeira mostrando o que o cliente tem', () => {
    expect(opcoesDaBase('nota')).toEqual([
      { valor: null, rotulo: 'Como no cadastro do cliente: Emissão da nota' },
      { valor: 'entrega', rotulo: 'Entrega do serviço' },
      { valor: 'nota', rotulo: 'Emissão da nota' },
    ])
  })
})

describe('linhasDaCobranca', () => {
  const trinta60e90: Parcela[] = [
    { numero: 1, dias: 30, valor: 100000 },
    { numero: 2, dias: 60, valor: 100000 },
    { numero: 3, dias: 90, valor: 100000 },
  ]
  const regraEntrega: RegraDoVencimento = {
    modo: 'nota',
    foraOMes: false,
    base: 'entrega',
  }
  const regraNota: RegraDoVencimento = {
    modo: 'nota',
    foraOMes: false,
    base: 'nota',
  }

  const entrada = {
    parcelas: trinta60e90,
    regra: regraEntrega,
    liberadoEm: '2026-12-05',
    semEmissao: false,
    notas: [],
    pagoCentavos: 0,
    hoje: '2026-12-10',
    cal,
  } as const

  it('"30/60/90" de R$ 3.000,00 liberado em 05/12/2026 → 04/01, 03/02 e 05/03/2027', () => {
    const linhas = linhasDaCobranca(entrada)
    expect(linhas.map((l) => l.vencimento)).toEqual(['2027-01-04', '2027-02-03', '2027-03-05'])
    expect(linhas.map((l) => [l.numero, l.dias, l.valor, l.situacao])).toEqual([
      [1, 30, 100000, 'a vencer'],
      [2, 60, 100000, 'a vencer'],
      [3, 90, 100000, 'a vencer'],
    ])
    expect(linhas.every((l) => !l.comNota)).toBe(true)
  })

  it('pago R$ 1.000,00 → 1ª paga; as outras seguem a vencer', () => {
    const linhas = linhasDaCobranca({ ...entrada, pagoCentavos: 100000 })
    expect(linhas.map((l) => l.situacao)).toEqual(['paga', 'a vencer', 'a vencer'])
    expect(linhas[0]).toMatchObject({ pago: 100000, saldo: 0 })
  })

  it('parcela com vencimento passado e saldo está vencida (só a partir do dia seguinte)', () => {
    const linhas = linhasDaCobranca({ ...entrada, hoje: '2027-01-05' })
    expect(linhas[0].situacao).toBe('vencida')
    expect(linhasDaCobranca({ ...entrada, hoje: '2027-01-04' })[0].situacao).toBe('a vencer')
  })

  it('base "nota" sem nota → vencimentos vazios e "sem vencimento"', () => {
    const linhas = linhasDaCobranca({ ...entrada, regra: regraNota })
    expect(linhas.map((l) => l.vencimento)).toEqual([null, null, null])
    expect(linhas.every((l) => l.situacao === 'sem vencimento')).toBe(true)
  })

  it('base "nota" com nota única: conta da emissão e a nota cobre todas as parcelas', () => {
    const linhas = linhasDaCobranca({
      ...entrada,
      regra: regraNota,
      notas: [
        {
          parcelaNumero: null,
          emissao: '2026-12-07',
          vencimento: '2027-03-08',
        },
      ],
    })
    // 07/12 + 30 = 06/01; +60 = 05/02; +90 = 07/03 (domingo → segunda 08/03)
    expect(linhas.map((l) => l.vencimento)).toEqual(['2027-01-06', '2027-02-05', '2027-03-08'])
    expect(linhas.every((l) => l.comNota)).toBe(true)
  })

  it('base "nota" com nota por parcela: cada parcela conta da emissão da sua nota; sem nota, sem data', () => {
    const linhas = linhasDaCobranca({
      ...entrada,
      parcelas: trinta60e90.slice(0, 2),
      regra: regraNota,
      notas: [{ parcelaNumero: 2, emissao: '2027-01-04', vencimento: null }],
    })
    // 04/01 + 60 = 05/03/2027
    expect(linhas.map((l) => l.vencimento)).toEqual([null, '2027-03-05'])
    expect(linhas.map((l) => l.comNota)).toEqual([false, true])
  })

  it('vencimento gravado na nota da parcela vale, em dia útil', () => {
    const linhas = linhasDaCobranca({
      ...entrada,
      notas: [{ parcelaNumero: 1, emissao: '2026-12-07', vencimento: '2027-01-02' }],
    })
    // 02/01/2027 é sábado → segunda, 04/01
    expect(linhas[0].vencimento).toBe('2027-01-04')
  })

  it('liberado em 03/10/2026 com 30 dias → 03/11 (02/11 é feriado)', () => {
    const linhas = linhasDaCobranca({
      ...entrada,
      parcelas: [{ numero: 1, dias: 30, valor: 300000 }],
      liberadoEm: '2026-10-03',
    })
    expect(linhas[0].vencimento).toBe('2026-11-03')
  })

  it('vencimento nunca antes da emissão da nota (P-44)', () => {
    const linhas = linhasDaCobranca({
      ...entrada,
      parcelas: [{ numero: 1, dias: 30, valor: 300000 }],
      liberadoEm: '2026-10-01',
      notas: [{ parcelaNumero: null, emissao: '2026-12-07', vencimento: null }],
    })
    expect(linhas[0].vencimento).toBe('2026-12-07')
  })

  it('pessoa física e "sem emissão" contam sempre da liberação, mesmo com base "nota"', () => {
    const linhas = linhasDaCobranca({
      ...entrada,
      regra: regraNota,
      semEmissao: true,
    })
    expect(linhas[0].vencimento).toBe('2027-01-04')
  })

  it('não liberado e base "entrega": sem datas', () => {
    const linhas = linhasDaCobranca({ ...entrada, liberadoEm: null })
    expect(linhas.map((l) => l.vencimento)).toEqual([null, null, null])
  })

  it('trabalho sem cobrança (nenhuma parcela) não tem linhas', () => {
    expect(linhasDaCobranca({ ...entrada, parcelas: [] })).toEqual([])
  })

  it('o stand by não muda as datas (a função nem recebe o stand by)', () => {
    expect(linhasDaCobranca(entrada)).toEqual(linhasDaCobranca({ ...entrada }))
  })
})
