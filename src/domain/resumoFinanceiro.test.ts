import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  anosDoFiltro,
  diasUteisDoMes,
  indicadoresDoResumo,
  type JobParaResumo,
  lerMeta,
  notaDosJobsSemValor,
  type OrcamentoParaResumo,
  percentual,
  projecaoDoMes,
  tabelaMensal,
  textoDoPercentual,
} from './resumoFinanceiro'

const cal = criarCalendario()

function orcamento(dados: Partial<OrcamentoParaResumo> = {}): OrcamentoParaResumo {
  return {
    moeda: 'BRL',
    total: 100_000,
    status: 'Aguardando aprovação',
    criadoEm: '2026-11-10T15:00:00Z',
    recebidoEm: '2026-11-10',
    cancelado: false,
    ...dados,
  }
}

function job(dados: Partial<JobParaResumo> = {}): JobParaResumo {
  return {
    moeda: 'BRL',
    valorEmReais: 100_000,
    margemEmReais: 40_000,
    aprovadoEm: '2026-11-10T15:00:00Z',
    aprovacaoDesfeita: false,
    cancelado: false,
    ...dados,
  }
}

describe('diasUteisDoMes', () => {
  it('desconta fim de semana e feriados: novembro de 2026 tem 19 dias úteis', () => {
    expect(diasUteisDoMes('2026-11', '2026-11-30', cal)).toEqual({ total: 19, passados: 19 })
  })

  it('no mês atual conta até hoje, inclusive', () => {
    expect(diasUteisDoMes('2026-11', '2026-11-10', cal)).toEqual({ total: 19, passados: 6 })
  })

  it('não conta o sábado de hoje', () => {
    expect(diasUteisDoMes('2026-11', '2026-11-07', cal).passados).toBe(4)
    expect(diasUteisDoMes('2026-11', '2026-11-06', cal).passados).toBe(4)
  })

  it('mês passado tem todos os dias passados; mês futuro, nenhum', () => {
    expect(diasUteisDoMes('2026-11', '2026-12-08', cal)).toEqual({ total: 19, passados: 19 })
    expect(diasUteisDoMes('2026-11', '2026-10-31', cal)).toEqual({ total: 19, passados: 0 })
  })

  it('desconta o feriado extra do calendário', () => {
    const comExtra = criarCalendario([{ data: '2026-11-03', nome: 'Folga' }])
    expect(diasUteisDoMes('2026-11', '2026-11-10', comExtra)).toEqual({ total: 18, passados: 5 })
  })
})

describe('percentual', () => {
  it('devolve na escala 2, ou nulo com divisor zero', () => {
    expect(percentual(1, 3)).toBe(3333)
    expect(percentual(2, 3)).toBe(6667)
    expect(percentual(5, 0)).toBeNull()
  })

  it('escreve com duas casas ou "—"', () => {
    expect(textoDoPercentual(3333)).toBe('33,33%')
    expect(textoDoPercentual(10_000)).toBe('100,00%')
    expect(textoDoPercentual(null)).toBe('—')
  })
})

describe('lerMeta', () => {
  it('lê o formato brasileiro', () => {
    expect(lerMeta('125.000')).toEqual({ ok: true, valor: 12_500_000 })
    expect(lerMeta('125.000,50')).toEqual({ ok: true, valor: 12_500_050 })
    expect(lerMeta('R$ 1.000')).toEqual({ ok: true, valor: 100_000 })
    expect(lerMeta('0')).toEqual({ ok: true, valor: 0 })
  })

  it('vazio é sem meta', () => {
    expect(lerMeta('  ')).toEqual({ ok: true, valor: null })
  })

  it('aceita até R$ 1 bilhão e recusa acima, para a projeção não quebrar', () => {
    expect(lerMeta('1.000.000.000')).toEqual({ ok: true, valor: 100_000_000_000 })
    expect(lerMeta('1.000.000.000,01')).toEqual({ ok: false, mensagem: 'Informe a meta em reais.' })
    const diasUteis = { total: 23, passados: 23 }
    expect(() => projecaoDoMes({ meta: 100_000_000_000, realizado: 0, diasUteis })).not.toThrow()
  })

  it('recusa negativo, texto, casas demais e outra moeda', () => {
    for (const texto of ['-1', 'abc', '1,234', 'US$ 100', '€ 100']) {
      expect(lerMeta(texto)).toEqual({ ok: false, mensagem: 'Informe a meta em reais.' })
    }
  })
})

describe('projecaoDoMes', () => {
  const base = { meta: 12_500_000, realizado: 5_000_000, diasUteis: { total: 21, passados: 10 } }

  it('calcula meta diária, meta do período e diferença', () => {
    expect(projecaoDoMes(base)).toEqual({
      meta: 12_500_000,
      realizado: 5_000_000,
      aRealizar: 7_500_000,
      pctRealizado: 4000,
      pctARealizar: 6000,
      diasUteis: { total: 21, passados: 10, restantes: 11 },
      mediaPorDia: 500_000,
      pctMediaPorDia: 400,
      metaDiaria: 595_238,
      pctMetaDiaria: 476,
      metaDoPeriodo: 5_952_381,
      diferenca: -952_381,
      pctDecorrido: 4762,
    })
  })

  it('realizado acima da meta não deixa nada a realizar', () => {
    const projecao = projecaoDoMes({ ...base, realizado: 13_000_000 })
    expect(projecao?.aRealizar).toBe(0)
    expect(projecao?.pctARealizar).toBe(0)
    expect(projecao?.diferenca).toBe(7_047_619)
  })

  it('mês futuro: média e meta do período zeradas', () => {
    const projecao = projecaoDoMes({ ...base, realizado: 0, diasUteis: { total: 21, passados: 0 } })
    expect(projecao).toMatchObject({ mediaPorDia: 0, metaDoPeriodo: 0, diferenca: 0, pctDecorrido: 0 })
  })

  it('sem meta não há projeção', () => {
    expect(projecaoDoMes({ ...base, meta: null })).toBeNull()
    expect(projecaoDoMes({ ...base, meta: 0 })).toBeNull()
  })
})

describe('indicadoresDoResumo', () => {
  const calcular = (orcamentos: OrcamentoParaResumo[], jobs: JobParaResumo[], mes = '2026-11') =>
    indicadoresDoResumo({ orcamentos, jobs, hoje: '2026-11-10', mes, diasUteis: { total: 19, passados: 6 } })

  it('separa hoje e mês, com a média por dia útil e o percentual aprovado', () => {
    const r = calcular(
      [orcamento(), orcamento({ recebidoEm: '2026-11-03', total: 200_000 }), orcamento({ recebidoEm: '2026-10-30' })],
      [job(), job({ aprovadoEm: '2026-11-04T12:00:00Z', valorEmReais: 50_000 })],
    )
    expect(r.orcadoHoje).toEqual({ quantidade: 1, valor: { centavos: 100_000, outrasMoedas: [] } })
    expect(r.orcadoNoMes).toEqual({ quantidade: 2, valor: { centavos: 300_000, outrasMoedas: [] } })
    expect(r.aprovadoHoje).toEqual({ quantidade: 1, centavos: 100_000, semValorEmReais: 0 })
    expect(r.aprovadoNoMes).toEqual({ quantidade: 2, centavos: 150_000, semValorEmReais: 0, pctDosOrcamentos: 10_000 })
    expect(r.mediaPorDiaUtil).toEqual({ total: 19, passados: 6, centavos: 25_000 })
  })

  it('"no mês" segue o mês escolhido; "hoje" continua sendo hoje', () => {
    const r = calcular([orcamento({ recebidoEm: '2026-10-30' }), orcamento()], [job()], '2026-10')
    expect(r.orcadoHoje.quantidade).toBe(1)
    expect(r.orcadoNoMes.quantidade).toBe(1)
    expect(r.aprovadoHoje.quantidade).toBe(1)
    expect(r.aprovadoNoMes).toMatchObject({ quantidade: 0, centavos: 0, pctDosOrcamentos: 0 })
  })

  it('orçamento em dólar conta, fica fora da soma e é avisado', () => {
    const r = calcular([orcamento(), orcamento({ moeda: 'USD', total: 999_999 })], [])
    expect(r.orcadoHoje).toEqual({ quantidade: 2, valor: { centavos: 100_000, outrasMoedas: ['USD'] } })
  })

  it('"A completar" e cancelado não contam; arquivado conta', () => {
    const r = calcular(
      [orcamento({ status: 'A completar' }), orcamento({ cancelado: true }), orcamento({ status: 'Arquivado' })],
      [],
    )
    expect(r.orcadoHoje.quantidade).toBe(1)
    expect(r.aprovadoNoMes.pctDosOrcamentos).toBe(0)
  })

  it('usa o dia do recebimento e, na falta, o da criação em São Paulo', () => {
    const r = calcular(
      [
        orcamento({ criadoEm: '2026-11-09T15:00:00Z' }),
        orcamento({ recebidoEm: null, criadoEm: '2026-11-11T02:00:00Z' }),
      ],
      [],
    )
    expect(r.orcadoHoje.quantidade).toBe(2)
  })

  it('job desfeito e cancelado não contam', () => {
    const r = calcular([], [job({ aprovacaoDesfeita: true }), job({ cancelado: true })])
    expect(r.aprovadoHoje).toEqual({ quantidade: 0, centavos: 0, semValorEmReais: 0 })
    expect(r.aprovadoNoMes.pctDosOrcamentos).toBeNull()
  })

  it('job sem valor em reais fica fora da soma e é contado', () => {
    const r = calcular([], [job({ valorEmReais: 208_000 }), job({ valorEmReais: null, margemEmReais: null })])
    expect(r.aprovadoNoMes).toMatchObject({ quantidade: 2, centavos: 208_000, semValorEmReais: 1 })
  })

  it('escreve o aviso dos jobs sem valor em reais', () => {
    expect(notaDosJobsSemValor(0)).toBeNull()
    expect(notaDosJobsSemValor(1)).toBe('1 job em outra moeda ainda sem valor em reais')
    expect(notaDosJobsSemValor(3)).toBe('3 jobs em outra moeda ainda sem valor em reais')
  })
})

describe('tabelaMensal', () => {
  it('traz os 12 meses e a linha "Geral" somando o ano', () => {
    const { linhas, geral } = tabelaMensal({
      ano: 2026,
      orcamentos: [
        orcamento(),
        orcamento({ recebidoEm: '2026-01-05', total: 300_000 }),
        orcamento({ recebidoEm: '2025-11-10' }),
        orcamento({ recebidoEm: '2026-11-12', moeda: 'USD' }),
      ],
      jobs: [
        job(),
        job({ aprovadoEm: '2026-12-01T12:00:00Z', valorEmReais: 60_000, margemEmReais: -6_000 }),
        job({ aprovadoEm: '2027-01-05T12:00:00Z' }),
      ],
    })
    expect(linhas.map((l) => l.mes)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ])
    expect(linhas[10]).toEqual({
      mes: '2026-11',
      orcamentos: { quantidade: 2, valor: { centavos: 100_000, outrasMoedas: ['USD'] } },
      aprovacoes: { quantidade: 1, centavos: 100_000, semValorEmReais: 0, pctQuantidade: 5000, pctValor: 10_000 },
      margem: { centavos: 40_000, pct: 4000, semMargem: 0 },
    })
    // Dezembro aprovou sem ter orçado: percentuais sem divisor, margem negativa aparece.
    expect(linhas[11]?.aprovacoes).toMatchObject({ pctQuantidade: null, pctValor: null })
    expect(linhas[11]?.margem).toEqual({ centavos: -6_000, pct: -1000, semMargem: 0 })
    expect(geral).toEqual({
      orcamentos: { quantidade: 3, valor: { centavos: 400_000, outrasMoedas: ['USD'] } },
      aprovacoes: { quantidade: 2, centavos: 160_000, semValorEmReais: 0, pctQuantidade: 6667, pctValor: 4000 },
      margem: { centavos: 34_000, pct: 2125, semMargem: 0 },
    })
  })

  it('"% R$" compara só reais com reais: job em dólar recebido não entra no percentual', () => {
    const orcamentos = [orcamento(), orcamento({ moeda: 'USD', total: 40_000 })]
    // US$ 400,00 recebidos a 5,2000.
    const emDolar = job({ moeda: 'USD', valorEmReais: 208_000 })
    const { linhas, geral } = tabelaMensal({ ano: 2026, orcamentos, jobs: [job(), emDolar] })
    for (const totais of [linhas[10], geral]) {
      expect(totais?.aprovacoes).toMatchObject({
        quantidade: 2,
        centavos: 308_000,
        pctQuantidade: 10_000,
        pctValor: 10_000,
      })
    }
    const antes = tabelaMensal({
      ano: 2026,
      orcamentos,
      jobs: [job(), job({ moeda: 'USD', valorEmReais: null, margemEmReais: null })],
    })
    expect(antes.geral.aprovacoes.pctValor).toBe(10_000)
  })

  it('valor zero conta como aprovação de R$ 0,00', () => {
    const { geral } = tabelaMensal({ ano: 2026, orcamentos: [], jobs: [job({ valorEmReais: 0, margemEmReais: 0 })] })
    expect(geral.aprovacoes).toMatchObject({ quantidade: 1, centavos: 0, semValorEmReais: 0 })
    expect(geral.margem).toEqual({ centavos: 0, pct: null, semMargem: 0 })
  })

  it('margem nula fica fora da soma e do percentual, e é contada', () => {
    const { geral } = tabelaMensal({
      ano: 2026,
      orcamentos: [],
      jobs: [job(), job({ margemEmReais: null }), job({ valorEmReais: null, margemEmReais: null })],
    })
    expect(geral.aprovacoes).toMatchObject({ quantidade: 3, centavos: 200_000, semValorEmReais: 1 })
    expect(geral.margem).toEqual({ centavos: 40_000, pct: 4000, semMargem: 2 })
  })

  it('o mês do job é o da aprovação em São Paulo', () => {
    const { linhas } = tabelaMensal({ ano: 2026, orcamentos: [], jobs: [job({ aprovadoEm: '2026-12-01T01:00:00Z' })] })
    expect(linhas[10]?.aprovacoes.quantidade).toBe(1)
    expect(linhas[11]?.aprovacoes.quantidade).toBe(0)
  })
})

describe('anosDoFiltro', () => {
  it('traz o ano atual e os dois anteriores', () => {
    expect(anosDoFiltro('2026-12-08')).toEqual([2026, 2025, 2024])
  })
})
