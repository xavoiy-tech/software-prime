import { describe, expect, it } from 'vitest'
import type { Custo } from './custos'
import { criarCalendario } from './diasUteis'
import {
  anosDoFiltro,
  custosPorJobDasOrigens,
  diasUteisDoMes,
  indicadoresDoResumo,
  type JobDoAnoParaResumo,
  type JobParaResumo,
  jobsParaOResumo,
  jobsSemCustoLido,
  lerMeta,
  mesesDoFiltro,
  metaParaGravar,
  notasDaMargem,
  type OrcamentoParaResumo,
  percentual,
  projecaoDoMes,
  realizadoDoMes,
  semCustoLidoPorMes,
  tabelaMensal,
  textoDaMeta,
  textoDeQuantidade,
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
    valor: 100_000,
    margem: 40_000,
    aprovadoEm: '2026-11-10T15:00:00Z',
    aprovacaoDesfeita: false,
    cancelado: false,
    ...dados,
  }
}

describe('diasUteisDoMes', () => {
  it('desconta fim de semana e feriados: novembro de 2026 tem 20 dias úteis (20/11 conta, T-165)', () => {
    expect(diasUteisDoMes('2026-11', '2026-11-30', cal)).toEqual({ total: 20, passados: 20 })
  })

  it('no mês atual conta até hoje, inclusive', () => {
    expect(diasUteisDoMes('2026-11', '2026-11-10', cal)).toEqual({ total: 20, passados: 6 })
  })

  it('não conta o sábado de hoje', () => {
    expect(diasUteisDoMes('2026-11', '2026-11-07', cal).passados).toBe(4)
    expect(diasUteisDoMes('2026-11', '2026-11-06', cal).passados).toBe(4)
  })

  it('mês passado tem todos os dias passados; mês futuro, nenhum', () => {
    expect(diasUteisDoMes('2026-11', '2026-12-08', cal)).toEqual({ total: 20, passados: 20 })
    expect(diasUteisDoMes('2026-11', '2026-10-31', cal)).toEqual({ total: 20, passados: 0 })
  })

  it('desconta o feriado extra do calendário', () => {
    const comExtra = criarCalendario([{ data: '2026-11-03', nome: 'Folga' }])
    expect(diasUteisDoMes('2026-11', '2026-11-10', comExtra)).toEqual({ total: 19, passados: 5 })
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
      [job(), job({ aprovadoEm: '2026-11-04T12:00:00Z', valor: 50_000 })],
    )
    expect(r.orcadoHoje).toEqual({ quantidade: 1, centavos: 100_000 })
    expect(r.orcadoNoMes).toEqual({ quantidade: 2, centavos: 300_000 })
    expect(r.aprovadoHoje).toEqual({ quantidade: 1, centavos: 100_000 })
    expect(r.aprovadoNoMes).toEqual({ quantidade: 2, centavos: 150_000, pctDosOrcamentos: 10_000 })
    expect(r.mediaPorDiaUtil).toEqual({ total: 19, passados: 6, centavos: 25_000 })
  })

  it('"no mês" segue o mês escolhido; "hoje" continua sendo hoje', () => {
    const r = calcular([orcamento({ recebidoEm: '2026-10-30' }), orcamento()], [job()], '2026-10')
    expect(r.orcadoHoje.quantidade).toBe(1)
    expect(r.orcadoNoMes.quantidade).toBe(1)
    expect(r.aprovadoHoje.quantidade).toBe(1)
    expect(r.aprovadoNoMes).toMatchObject({ quantidade: 0, centavos: 0, pctDosOrcamentos: 0 })
  })

  it('orçamento fora do real nunca é somado em silêncio', () => {
    expect(() => calcular([orcamento(), orcamento({ moeda: 'USD' as never, total: 999_999 })], [])).toThrow()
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
    expect(r.aprovadoHoje).toEqual({ quantidade: 0, centavos: 0 })
    expect(r.aprovadoNoMes.pctDosOrcamentos).toBeNull()
  })

  it('todo job entra na soma, em reais (sem "jobs em outra moeda")', () => {
    const r = calcular([], [job({ valor: 208_000 }), job({ margem: null })])
    expect(r.aprovadoNoMes).toMatchObject({ quantidade: 2, centavos: 308_000 })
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
        orcamento({ recebidoEm: '2026-11-12' }),
      ],
      jobs: [
        job(),
        job({ aprovadoEm: '2026-12-01T12:00:00Z', valor: 60_000, margem: -6_000 }),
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
      orcamentos: { quantidade: 2, centavos: 200_000 },
      aprovacoes: { quantidade: 1, centavos: 100_000, pctQuantidade: 5000, pctValor: 5000 },
      margem: { centavos: 40_000, pct: 4000, semMargem: 0 },
    })
    // Dezembro aprovou sem ter orçado: percentuais sem divisor, margem negativa aparece.
    expect(linhas[11]?.aprovacoes).toMatchObject({ pctQuantidade: null, pctValor: null })
    expect(linhas[11]?.margem).toEqual({ centavos: -6_000, pct: -1000, semMargem: 0 })
    expect(geral).toEqual({
      orcamentos: { quantidade: 3, centavos: 500_000 },
      aprovacoes: { quantidade: 2, centavos: 160_000, pctQuantidade: 6667, pctValor: 3200 },
      margem: { centavos: 34_000, pct: 2125, semMargem: 0 },
    })
  })

  it('"% R$" é o valor aprovado dividido pelo valor orçado, tudo em reais', () => {
    const orcamentos = [orcamento(), orcamento({ total: 40_000 })]
    const { linhas, geral } = tabelaMensal({ ano: 2026, orcamentos, jobs: [job(), job({ valor: 208_000 })] })
    for (const totais of [linhas[10], geral]) {
      expect(totais?.aprovacoes).toMatchObject({
        quantidade: 2,
        centavos: 308_000,
        pctQuantidade: 10_000,
        pctValor: 22_000,
      })
    }
  })

  it('valor zero conta como aprovação de R$ 0,00', () => {
    const { geral } = tabelaMensal({ ano: 2026, orcamentos: [], jobs: [job({ valor: 0, margem: 0 })] })
    expect(geral.aprovacoes).toMatchObject({ quantidade: 1, centavos: 0 })
    expect(geral.margem).toEqual({ centavos: 0, pct: null, semMargem: 0 })
  })

  it('margem nula fica fora da soma e do percentual, e é contada', () => {
    const { geral } = tabelaMensal({
      ano: 2026,
      orcamentos: [],
      jobs: [job(), job({ margem: null }), job({ valor: 50_000, margem: null })],
    })
    expect(geral.aprovacoes).toMatchObject({ quantidade: 3, centavos: 250_000 })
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

describe('metaParaGravar', () => {
  it('campo apagado grava zero (a tabela não aceita nulo)', () => {
    expect(metaParaGravar('')).toEqual({ ok: true, valor: 0 })
    expect(metaParaGravar('   ')).toEqual({ ok: true, valor: 0 })
  })

  it('lê a meta como o campo', () => {
    expect(metaParaGravar('125.000,50')).toEqual({ ok: true, valor: 12_500_050 })
    expect(metaParaGravar('0')).toEqual({ ok: true, valor: 0 })
  })

  it('recusa o que não é valor em reais', () => {
    expect(metaParaGravar('abc').ok).toBe(false)
    expect(metaParaGravar('-1').ok).toBe(false)
  })

  it('meta zero vale como sem meta na projeção', () => {
    expect(projecaoDoMes({ meta: 0, realizado: 1000, diasUteis: { total: 21, passados: 10 } })).toBeNull()
  })
})

describe('realizadoDoMes', () => {
  it('é o aprovado do mês escolhido', () => {
    const jobs = [
      job({ valor: 100_000, aprovadoEm: '2026-11-03T15:00:00Z' }),
      job({ valor: 50_000, aprovadoEm: '2026-11-30T15:00:00Z' }),
      job({ valor: 70_000, aprovadoEm: '2026-12-01T15:00:00Z' }),
    ]
    expect(realizadoDoMes({ jobs, mes: '2026-11' })).toBe(150_000)
  })

  it('a aprovação das 22h de 30/11 em São Paulo (01h de 01/12 em UTC) é de novembro', () => {
    const jobs = [job({ valor: 80_000, aprovadoEm: '2026-12-01T01:00:00Z' })]
    expect(realizadoDoMes({ jobs, mes: '2026-11' })).toBe(80_000)
    expect(realizadoDoMes({ jobs, mes: '2026-12' })).toBe(0)
  })

  it('não conta aprovação desfeita nem job cancelado; valor zero conta, sem somar', () => {
    const jobs = [
      job({ valor: 100_000, aprovacaoDesfeita: true }),
      job({ valor: 100_000, cancelado: true }),
      job({ valor: 0 }),
      job({ valor: 25_000 }),
    ]
    expect(realizadoDoMes({ jobs, mes: '2026-11' })).toBe(25_000)
  })

  it('mês sem aprovação é zero, e alimenta a projeção', () => {
    const realizado = realizadoDoMes({ jobs: [], mes: '2026-11' })
    expect(realizado).toBe(0)
    const p = projecaoDoMes({ meta: 12_500_000, realizado, diasUteis: { total: 21, passados: 10 } })
    expect(p?.aRealizar).toBe(12_500_000)
  })
})

describe('jobsParaOResumo', () => {
  function doAno(dados: Partial<JobDoAnoParaResumo> = {}): JobDoAnoParaResumo {
    const { margem: _margem, ...base } = job()
    return { ...base, id: 'j1', documentoFiscal: 'nf', valor: 100_000, ...dados }
  }

  it('margem = líquido menos os custos, com o imposto padrão (T-168)', () => {
    const [j] = jobsParaOResumo([doAno()], {
      impostoPadrao: 1800,
      custosPorJob: new Map([['j1', [10_000, 5_000]]]),
    })
    // 100.000 − 18% (18.000) − 15.000
    expect(j?.margem).toBe(67_000)
    expect(j && 'id' in j).toBe(false)
    expect(j && 'documentoFiscal' in j).toBe(false)
  })

  it('todo job usa o padrão atual: mudar o padrão muda a margem', () => {
    const custosPorJob = new Map([['j1', [10_000]]])
    expect(jobsParaOResumo([doAno()], { impostoPadrao: 1600, custosPorJob })[0]?.margem).toBe(74_000)
    expect(jobsParaOResumo([doAno()], { impostoPadrao: 0, custosPorJob })[0]?.margem).toBe(90_000)
  })

  it('invoice de empresa de fora: a margem não desconta imposto', () => {
    const [j] = jobsParaOResumo([doAno({ documentoFiscal: 'invoice' })], {
      impostoPadrao: 1800,
      custosPorJob: new Map([['j1', [10_000]]]),
    })
    expect(j?.margem).toBe(90_000)
  })

  it('cliente "sem emissão" desconta o imposto (P-168-02)', () => {
    const custosPorJob = new Map([['j1', []]])
    expect(jobsParaOResumo([doAno({ documentoFiscal: 'sem' })], { impostoPadrao: 1800, custosPorJob })[0]?.margem).toBe(
      82_000,
    )
  })

  it('baixa sem nota em vigor: sem imposto (parte 3 preenche)', () => {
    const [j] = jobsParaOResumo([doAno({ baixaSemNota: true })], {
      impostoPadrao: 1800,
      custosPorJob: new Map([['j1', []]]),
    })
    expect(j?.margem).toBe(100_000)
    expect(j && 'baixaSemNota' in j).toBe(false)
  })

  it('custo "a informar" deixa a margem nula', () => {
    const [j] = jobsParaOResumo([doAno()], { impostoPadrao: 0, custosPorJob: new Map([['j1', [10_000, null]]]) })
    expect(j?.margem).toBeNull()
  })

  it('job sem custos lidos fica sem margem', () => {
    const [j] = jobsParaOResumo([doAno()], { impostoPadrao: 0, custosPorJob: new Map() })
    expect(j?.margem).toBeNull()
  })

  it('o resultado entra na tabela mensal: margem nula fica fora da soma e é contada', () => {
    const jobs = jobsParaOResumo([doAno({ id: 'a' }), doAno({ id: 'b' })], {
      impostoPadrao: 0,
      custosPorJob: new Map([['a', [20_000]]]),
    })
    const { geral } = tabelaMensal({ ano: 2026, orcamentos: [], jobs })
    expect(geral.margem).toEqual({ centavos: 80_000, pct: 8_000, semMargem: 1 })
  })
})

function jobDoAno(dados: Partial<JobDoAnoParaResumo> = {}): JobDoAnoParaResumo {
  const { margem: _margem, ...base } = job()
  return { ...base, id: 'j1', documentoFiscal: 'nf', valor: 100_000, ...dados }
}

describe('custosPorJobDasOrigens', () => {
  const valor = (centavos: number): Custo => ({ tipo: 'valor', valor: { centavos, moeda: 'BRL' }, origem: 'regra' })

  it('agrupa os custos por job; custo sem valor vira "a informar" e trabalho sem custo não conta', () => {
    const mapa = custosPorJobDasOrigens(
      [
        { jobId: 'a', custo: valor(10_000) },
        { jobId: 'a', custo: { tipo: 'sem_valor', motivo: 'sem_regra' } },
        { jobId: 'a', custo: { tipo: 'nao_se_aplica' } },
        { jobId: 'b', custo: valor(5_000) },
      ],
      ['a', 'b'],
    )
    expect(mapa.get('a')).toEqual([10_000, null])
    expect(mapa.get('b')).toEqual([5_000])
  })

  it('job lido sem trabalho externo entra com lista vazia (margem = líquido)', () => {
    const mapa = custosPorJobDasOrigens([], ['a'])
    expect(mapa.get('a')).toEqual([])
    const [j] = jobsParaOResumo([jobDoAno({ id: 'a' })], { impostoPadrao: 0, custosPorJob: mapa })
    expect(j?.margem).toBe(100_000)
  })

  it('job que não foi lido não entra, mesmo com custos soltos', () => {
    const mapa = custosPorJobDasOrigens([{ jobId: 'x', custo: valor(1) }], ['a'])
    expect(mapa.has('x')).toBe(false)
  })
})

describe('jobsSemCustoLido', () => {
  it('conta só os jobs aprovados do ano que não têm custos lidos', () => {
    const jobs = [
      jobDoAno({ id: 'lido' }),
      jobDoAno({ id: 'antigo' }),
      jobDoAno({ id: 'desfeito', aprovacaoDesfeita: true }),
      jobDoAno({ id: 'cancelado', cancelado: true }),
      jobDoAno({ id: 'outro-ano', aprovadoEm: '2025-11-10T15:00:00Z' }),
    ]
    expect(jobsSemCustoLido(jobs, new Map([['lido', []]]), 2026)).toBe(1)
  })

  it('conta por mês: o mês com job sem custo lido não pode mostrar margem', () => {
    const jobs = [
      jobDoAno({ id: 'a', aprovadoEm: '2025-03-10T15:00:00Z' }),
      jobDoAno({ id: 'b', aprovadoEm: '2025-03-20T15:00:00Z' }),
      jobDoAno({ id: 'c', aprovadoEm: '2025-04-05T15:00:00Z' }),
      jobDoAno({ id: 'd', aprovadoEm: '2025-05-05T15:00:00Z' }),
      jobDoAno({ id: 'e', aprovadoEm: '2025-05-06T15:00:00Z', cancelado: true }),
    ]
    const custosPorJob = new Map<string, (number | null)[]>([
      ['a', [1_000]],
      ['c', []],
    ])
    const porMes = semCustoLidoPorMes(jobs, custosPorJob, 2025)
    expect(porMes.get('2025-03')).toBe(1) // misto: margem parcial, então fica sem margem
    expect(porMes.get('2025-04')).toBeUndefined() // tudo lido: margem vale
    expect(porMes.get('2025-05')).toBe(1) // só o job sem custo lido (o cancelado não conta)
    expect(jobsSemCustoLido(jobs, custosPorJob, 2025)).toBe(2)
    expect(semCustoLidoPorMes(jobs, custosPorJob, 2024).size).toBe(0)
  })

  it('a contagem da margem separa o que não foi lido do que falta informar', () => {
    const jobs = [jobDoAno({ id: 'lido' }), jobDoAno({ id: 'informar' }), jobDoAno({ id: 'antigo' })]
    const custosPorJob = new Map<string, (number | null)[]>([
      ['lido', [1_000]],
      ['informar', [null]],
    ])
    const { geral } = tabelaMensal({
      ano: 2026,
      orcamentos: [],
      jobs: jobsParaOResumo(jobs, { impostoPadrao: 0, custosPorJob }),
    })
    const semCustoLido = jobsSemCustoLido(jobs, custosPorJob, 2026)
    expect(geral.margem.semMargem).toBe(2)
    expect(semCustoLido).toBe(1)
    expect(notasDaMargem({ semMargem: geral.margem.semMargem, semCustoLido })).toEqual([
      '1 job com custo a informar, fora da margem.',
      '1 job liberado há mais de um ano ou ilegível. A margem dos meses com esses jobs não aparece.',
    ])
  })
})

describe('textos da tela', () => {
  it('quantidade no singular e no plural', () => {
    expect(textoDeQuantidade(1, 'orçamento', 'orçamentos')).toBe('1 orçamento')
    expect(textoDeQuantidade(0, 'orçamento', 'orçamentos')).toBe('0 orçamentos')
    expect(textoDeQuantidade(3, 'orçamento', 'orçamentos')).toBe('3 orçamentos')
  })

  it('a meta abre vazia quando nunca foi informada ou foi apagada (zero), nunca "0,00"', () => {
    expect(textoDaMeta(null)).toBe('')
    expect(textoDaMeta(0)).toBe('')
    expect(textoDaMeta(12_500_000)).toBe('125.000,00')
  })

  it('o filtro de mês traz 36 meses, do mais novo para o mais antigo', () => {
    const meses = mesesDoFiltro('2026-12-10')
    expect(meses).toHaveLength(36)
    expect(meses[0]).toBe('2026-12')
    expect(meses[11]).toBe('2026-01')
    expect(meses[12]).toBe('2025-12')
    expect(meses[35]).toBe('2024-01')
  })

  it('sem job de fora, nenhuma nota da margem', () => {
    expect(notasDaMargem({ semMargem: 0, semCustoLido: 0 })).toEqual([])
  })
})
