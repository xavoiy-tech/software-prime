import { describe, expect, it } from 'vitest'
import { indicadoresAPagar, itensAPagar, previstosEmProducao } from './contasAPagar'
import type { Custo } from './custos'
import { criarCalendario } from './diasUteis'
import type { Valor } from './dinheiro'
import {
  entradasPrevistas,
  HORIZONTES,
  indicadoresDoFluxo,
  type JobParaOFluxo,
  type LancamentoPrevisto,
  lerEntradas,
  lerSaidas,
  montarFluxoPrevisto,
  type OrigemDaEntrada,
  type OrigemParaOFluxo,
  periodosDoFluxo,
  saidasPrevistas,
  textoDoPeriodo,
  textoDosComProblema,
  textoDosSemData,
  textoDosSemValor,
  VISAO_INICIAL,
} from './fluxoPrevisto'
import { indicadoresDoReceber, montarJobDoReceber } from './recebimentos'

const cal = criarCalendario()
const HOJE = '2026-12-10' // quinta-feira

const reais = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })

/** Job base: PJ com nota fiscal, 30 dias, R$ 1.000,00, ainda em produção, sem prazo. */
function job(resto: Partial<JobParaOFluxo> = {}): JobParaOFluxo {
  return {
    id: 'j1',
    clienteId: 'c1',
    notaId: null,
    ultimoRecebimentoEm: null,
    ativo: true,
    total: reais(100000),
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: null,
    nota: null,
    aprovadoEm: '2026-12-01',
    prazo: null,
    previsaoManual: null,
    emStandBy: false,
    ...resto,
  }
}

/** Job liberado em 01/12 com a nota única vencendo na data dada. */
function liberadoComNota(vencimento: string, resto: Partial<JobParaOFluxo> = {}): JobParaOFluxo {
  return job({ liberadoEm: '2026-12-01', notaId: 'n1', nota: { vencimento }, ...resto })
}

const COND_30_60 = { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60] } as const

const datas = (ls: LancamentoPrevisto[]) => ls.map((l) => l.data)
const valores = (ls: LancamentoPrevisto[]) => ls.map((l) => l.valor)
const soma = (ls: LancamentoPrevisto[]) => ls.reduce((t, l) => t + l.valor, 0)

// ---------------------------------------------------------------------------
describe('entradasPrevistas: job cobrado (nota emitida)', () => {
  it('parcela única com nota: vence na data da nota', () => {
    const [e, ...resto] = entradasPrevistas([liberadoComNota('2026-12-18')], HOJE, cal)
    expect(resto).toEqual([])
    expect(e).toMatchObject({ sentido: 'entrada', data: '2026-12-18', valor: 100000, confirmado: true })
    expect(e.origem).toMatchObject({ fase: 'cobrada', jobId: 'j1', clienteId: 'c1', notaId: 'n1', parcelaNumero: null })
  })

  it('vencimento em sábado, domingo ou feriado vai ao próximo dia útil', () => {
    const dataDe = (v: string) => entradasPrevistas([liberadoComNota(v)], HOJE, cal)[0].data
    expect(dataDe('2026-12-19')).toBe('2026-12-21') // sábado
    expect(dataDe('2026-12-20')).toBe('2026-12-21') // domingo
    expect(dataDe('2026-12-25')).toBe('2026-12-28') // Natal (sexta), sábado e domingo
  })

  it('feriado extra do calendário também empurra a data', () => {
    const comExtra = criarCalendario([{ data: '2026-12-18', nome: 'Recesso' }])
    expect(entradasPrevistas([liberadoComNota('2026-12-18')], HOJE, comExtra)[0].data).toBe('2026-12-21')
  })

  it('nota vencida entra com a data passada (vai para "Atrasado")', () => {
    const [e] = entradasPrevistas([liberadoComNota('2026-12-04')], HOJE, cal)
    expect(e.data).toBe('2026-12-04')
    const fluxo = periodosDoFluxo({
      lancamentos: [e],
      hoje: HOJE,
      visao: 'semana',
      horizonte: 4,
      incluirPrevisoes: true,
    })
    expect(fluxo.atrasado.entradas).toBe(100000)
  })

  it('nota sem vencimento gravado: sem data', () => {
    const [e] = entradasPrevistas([liberadoComNota(null as unknown as string)], HOJE, cal)
    expect(e.data).toBeNull()
    expect(e.valor).toBe(100000)
  })

  it('job 30/60 liberado com uma nota por parcela: duas entradas, cada uma no seu vencimento (soma = o saldo)', () => {
    const ls = entradasPrevistas(
      [
        job({
          total: reais(100001),
          condicao: COND_30_60,
          liberadoEm: '2026-12-01',
          notaId: 'n2',
          nota: { vencimento: null },
          notas: [
            { id: 'n1', parcelaNumero: 1, emissao: '2026-12-02', vencimento: null },
            { id: 'n2', parcelaNumero: 2, emissao: '2026-12-02', vencimento: null },
          ],
        }),
      ],
      HOJE,
      cal,
    )
    expect(datas(ls)).toEqual(['2026-12-31', '2027-02-01']) // +30 e +60 da entrega; 30/01/2027 é sábado
    expect(valores(ls)).toEqual([50000, 50001]) // o centavo que sobra vai na última (P-05)
    expect(soma(ls)).toBe(100001)
    expect(ls.map((l) => (l.origem as OrigemDaEntrada).parcelaNumero)).toEqual([1, 2])
    expect(ls.map((l) => (l.origem as OrigemDaEntrada).notaId)).toEqual(['n1', 'n2'])
    expect(ls.every((l) => l.confirmado)).toBe(true)
  })

  it('nota única com 2 parcelas: cada parcela no seu vencimento, na mesma nota', () => {
    const ls = entradasPrevistas(
      [
        job({
          condicao: COND_30_60,
          liberadoEm: '2026-12-01',
          notaId: 'n1',
          nota: { vencimento: '2027-01-30' },
          notas: [{ id: 'n1', parcelaNumero: null, emissao: '2026-12-02', vencimento: '2027-01-30' }],
        }),
      ],
      HOJE,
      cal,
    )
    expect(ls).toHaveLength(2)
    expect(datas(ls)).toEqual(['2026-12-31', '2027-02-01'])
    expect(ls.every((l) => (l.origem as OrigemDaEntrada).notaId === 'n1')).toBe(true)
  })

  it('pagamento parcial: o saldo que falta entra, abatido na ordem das parcelas', () => {
    const base = {
      condicao: COND_30_60,
      liberadoEm: '2026-12-01',
      notaId: 'n1',
      notas: [{ id: 'n1', parcelaNumero: null, emissao: '2026-12-02', vencimento: null }],
      nota: { vencimento: null },
    }
    const parcial = entradasPrevistas([job({ ...base, pagamentos: [reais(20000)] })], HOJE, cal)
    expect(valores(parcial)).toEqual([30000, 50000])
    const primeiraPaga = entradasPrevistas([job({ ...base, pagamentos: [reais(50000)] })], HOJE, cal)
    expect(valores(primeiraPaga)).toEqual([50000])
    expect(datas(primeiraPaga)).toEqual(['2027-02-01'])
    expect(entradasPrevistas([job({ ...base, pagamentos: [reais(100000)] })], HOJE, cal)).toEqual([])
  })

  it('recebimento estornado: a parcela volta a ser prevista', () => {
    const montar = (estornado: boolean) => {
      const r = montarJobDoReceber({
        id: 'j1',
        clienteId: 'c1',
        notaId: 'n1',
        ativo: true,
        total: reais(100000),
        condicao: { modo: 'nota', dias: 30, foraOMes: false },
        documentoFiscal: 'nf',
        clientePessoaFisica: false,
        liberadoEm: '2026-12-01',
        nota: { vencimento: '2026-12-18' },
        recebimentos: [
          {
            id: 'r1',
            valor: '1000.00',
            moeda: 'BRL',
            estornado_em: estornado ? '2026-12-09T10:00:00Z' : null,
            data: '2026-12-08',
          },
        ],
      })
      if ('erro' in r) throw new Error(r.erro)
      return { ...r.ok, aprovadoEm: '2026-12-01', prazo: null, previsaoManual: null, emStandBy: false }
    }
    expect(entradasPrevistas([montar(false)], HOJE, cal)).toEqual([])
    expect(valores(entradasPrevistas([montar(true)], HOJE, cal))).toEqual([100000])
  })

  it('cliente sem emissão de nota (pessoa física) liberado: conta da liberação, já cobrado', () => {
    const [e] = entradasPrevistas(
      [job({ clientePessoaFisica: true, liberadoEm: '2026-12-01', documentoFiscal: 'sem' })],
      HOJE,
      cal,
    )
    expect(e.data).toBe('2026-12-31')
    expect(e.confirmado).toBe(true)
    expect((e.origem as OrigemDaEntrada).fase).toBe('cobrada')
  })
})

// ---------------------------------------------------------------------------
describe('entradasPrevistas: liberado e ainda sem nota ("A faturar")', () => {
  it('parcela única: entrega + dias, confirmada, sem nota', () => {
    const [e] = entradasPrevistas([job({ liberadoEm: '2026-12-01' })], HOJE, cal)
    expect(e).toMatchObject({ data: '2026-12-31', valor: 100000, confirmado: true })
    expect(e.origem).toMatchObject({ fase: 'a-faturar', notaId: null })
  })

  it('job 30/60 sem nota: entrega + 30 e + 60', () => {
    const ls = entradasPrevistas([job({ condicao: COND_30_60, liberadoEm: '2026-12-01' })], HOJE, cal)
    expect(datas(ls)).toEqual(['2026-12-31', '2027-02-01'])
    expect(valores(ls)).toEqual([50000, 50000])
    expect(ls.every((l) => (l.origem as OrigemDaEntrada).fase === 'a-faturar')).toBe(true)
  })

  it('30/60 com a nota só da 1ª parcela: a 1ª é cobrada, a 2ª ainda é "A faturar"', () => {
    const ls = entradasPrevistas(
      [
        job({
          condicao: COND_30_60,
          liberadoEm: '2026-12-01',
          notaId: 'n1',
          notas: [{ id: 'n1', parcelaNumero: 1, emissao: '2026-12-02', vencimento: null }],
        }),
      ],
      HOJE,
      cal,
    )
    expect(ls.map((l) => (l.origem as OrigemDaEntrada).fase)).toEqual(['cobrada', 'a-faturar'])
    expect(datas(ls)).toEqual(['2026-12-31', '2027-02-01'])
  })

  it('base "nota" e nenhuma nota emitida: sem data (conta em "sem data")', () => {
    const ls = entradasPrevistas(
      [job({ condicao: COND_30_60, liberadoEm: '2026-12-01', baseVencimento: 'nota' })],
      HOJE,
      cal,
    )
    expect(datas(ls)).toEqual([null, null])
    const fluxo = periodosDoFluxo({ lancamentos: ls, hoje: HOJE, visao: 'mes', horizonte: 3, incluirPrevisoes: true })
    expect(fluxo.semData).toEqual({ quantidade: 2, entradas: 100000, saidas: 0 })
    expect(fluxo.total.entradas).toBe(0)
  })

  it('"30 dias fora o mês" marcado "nota": conta da entrega, a entrada tem data (T-171)', () => {
    const [e] = entradasPrevistas(
      [job({ condicao: { modo: 'nota', dias: 30, foraOMes: true }, liberadoEm: '2026-12-01', baseVencimento: 'nota' })],
      HOJE,
      cal,
    )
    expect(e.data).toBe('2027-02-01') // 31/12 + 30 = 30/01/2027 (sábado)
  })

  it('base "nota" com nota da 1ª parcela: a 1ª conta da emissão, a 2ª fica sem data', () => {
    const ls = entradasPrevistas(
      [
        job({
          condicao: COND_30_60,
          liberadoEm: '2026-12-01',
          baseVencimento: 'nota',
          notaId: 'n1',
          notas: [{ id: 'n1', parcelaNumero: 1, emissao: '2026-12-02', vencimento: null }],
        }),
      ],
      HOJE,
      cal,
    )
    expect(datas(ls)).toEqual(['2027-01-04', null]) // 02/12 + 30 = 01/01 (feriado, sexta) -> segunda 04/01
  })
})

// ---------------------------------------------------------------------------
describe('entradasPrevistas: job ainda em produção (previsão)', () => {
  it('prazo do job + dias da condição, marcada como previsão', () => {
    const [e] = entradasPrevistas([job({ prazo: '2026-12-15' })], HOJE, cal)
    expect(e).toMatchObject({ data: '2027-01-14', valor: 100000, confirmado: false })
    expect((e.origem as OrigemDaEntrada).fase).toBe('em-producao')
  })

  it('sem prazo conta de hoje; o fim de semana vai à segunda', () => {
    const [e] = entradasPrevistas([job()], HOJE, cal)
    expect(e.data).toBe('2027-01-11') // 10/12 + 30 = sábado 09/01
  })

  it('com previsão manual, vale a manual (e em dia útil)', () => {
    expect(entradasPrevistas([job({ previsaoManual: '2026-12-22' })], HOJE, cal)[0].data).toBe('2026-12-22')
    expect(entradasPrevistas([job({ previsaoManual: '2026-12-19' })], HOJE, cal)[0].data).toBe('2026-12-21')
  })

  it('30/60 com previsão manual: a manual vale para a próxima parcela em aberto, a seguinte segue o cálculo', () => {
    const ls = entradasPrevistas(
      [job({ condicao: COND_30_60, prazo: '2026-12-15', previsaoManual: '2026-12-19' })],
      HOJE,
      cal,
    )
    expect(datas(ls)).toEqual(['2026-12-21', '2027-02-15'])
  })

  it('30/60 com a 1ª parcela paga: a manual vale para a 2ª', () => {
    const ls = entradasPrevistas(
      [job({ condicao: COND_30_60, prazo: '2026-12-15', previsaoManual: '2026-12-22', pagamentos: [reais(50000)] })],
      HOJE,
      cal,
    )
    expect(datas(ls)).toEqual(['2026-12-22'])
    expect(valores(ls)).toEqual([50000])
  })

  it('30/60: prazo + 30 e + 60, cada parcela no seu dia', () => {
    const ls = entradasPrevistas([job({ condicao: COND_30_60, prazo: '2026-12-15' })], HOJE, cal)
    expect(datas(ls)).toEqual(['2027-01-14', '2027-02-15'])
    expect(ls.every((l) => !l.confirmado)).toBe(true)
  })

  it('previsão que cairia antes de hoje vai para hoje (job em produção não deve nada vencido)', () => {
    const [e] = entradasPrevistas(
      [job({ prazo: '2026-11-01', condicao: { modo: 'nota', dias: 0, foraOMes: false } })],
      HOJE,
      cal,
    )
    expect(e.data).toBe(HOJE)
    expect(e.confirmado).toBe(false)
  })

  it('previsão cai em dia útil mesmo quando hoje é fim de semana', () => {
    const [e] = entradasPrevistas(
      [job({ prazo: '2026-11-01', condicao: { modo: 'nota', dias: 0, foraOMes: false } })],
      '2026-12-12',
      cal,
    )
    expect(e.data).toBe('2026-12-14')
  })

  it('cliente mensal: fim do mês do prazo + dias', () => {
    const [e] = entradasPrevistas(
      [job({ condicao: { modo: 'mensal', dias: 15, foraOMes: true }, prazo: '2026-12-15' })],
      HOJE,
      cal,
    )
    expect(e.data).toBe('2027-01-15') // 31/12 + 15
  })
})

// ---------------------------------------------------------------------------
describe('entradasPrevistas: antecipado, zero, stand by, inativo', () => {
  const antecipado = { modo: 'antecipado', dias: null, foraOMes: false } as const

  it('antecipado com saldo: data da aprovação, confirmada', () => {
    const [e] = entradasPrevistas([job({ condicao: antecipado, aprovadoEm: '2026-12-14' })], HOJE, cal)
    expect(e).toMatchObject({ data: '2026-12-14', valor: 100000, confirmado: true })
    expect((e.origem as OrigemDaEntrada).fase).toBe('antecipado')
  })

  it('antecipado já vencido (aprovação passada) cai em "Atrasado"', () => {
    const [e] = entradasPrevistas([job({ condicao: antecipado, aprovadoEm: '2026-12-02' })], HOJE, cal)
    expect(e.data).toBe('2026-12-02')
    const fluxo = periodosDoFluxo({
      lancamentos: [e],
      hoje: HOJE,
      visao: 'semana',
      horizonte: 4,
      incluirPrevisoes: false,
    })
    expect(fluxo.atrasado.entradas).toBe(100000)
  })

  it('antecipado pago em parte: só o saldo; pago por inteiro: nada', () => {
    const base = { condicao: antecipado, aprovadoEm: '2026-12-14' }
    expect(valores(entradasPrevistas([job({ ...base, pagamentos: [reais(40000)] })], HOJE, cal))).toEqual([60000])
    expect(entradasPrevistas([job({ ...base, pagamentos: [reais(100000)] })], HOJE, cal)).toEqual([])
  })

  it('antecipado com aprovação em sábado vai ao próximo dia útil; a previsão manual vale', () => {
    expect(entradasPrevistas([job({ condicao: antecipado, aprovadoEm: '2026-12-12' })], HOJE, cal)[0].data).toBe(
      '2026-12-14',
    )
    expect(
      entradasPrevistas(
        [job({ condicao: antecipado, aprovadoEm: '2026-12-14', previsaoManual: '2026-12-16' })],
        HOJE,
        cal,
      )[0].data,
    ).toBe('2026-12-16')
  })

  it('valor zero (sem cobrança): nenhuma entrada', () => {
    expect(entradasPrevistas([job({ total: reais(0) })], HOJE, cal)).toEqual([])
    expect(entradasPrevistas([job({ total: reais(0), liberadoEm: '2026-12-01' })], HOJE, cal)).toEqual([])
  })

  it('job inativo: fora da conta', () => {
    expect(entradasPrevistas([job({ ativo: false })], HOJE, cal)).toEqual([])
  })

  it('stand by tira só a previsão de job em produção; o que já é devido continua', () => {
    expect(entradasPrevistas([job({ emStandBy: true })], HOJE, cal)).toEqual([])
    expect(entradasPrevistas([job({ emStandBy: true, condicao: COND_30_60 })], HOJE, cal)).toEqual([])
    // nota emitida, trabalho entregue sem nota e antecipado ainda não pago continuam no fluxo
    const cobrada = entradasPrevistas([liberadoComNota('2026-12-18', { emStandBy: true })], HOJE, cal)
    expect(valores(cobrada)).toEqual([100000])
    const aFaturar = entradasPrevistas([job({ liberadoEm: '2026-12-01', emStandBy: true })], HOJE, cal)
    expect(valores(aFaturar)).toEqual([100000])
    const antecipado = entradasPrevistas(
      [
        job({
          condicao: { modo: 'antecipado', dias: null, foraOMes: false },
          aprovadoEm: '2026-12-14',
          emStandBy: true,
        }),
      ],
      HOJE,
      cal,
    )
    expect(antecipado).toHaveLength(1)
    expect(antecipado[0]).toMatchObject({ data: '2026-12-14', valor: 100000, confirmado: true })
  })

  it('"A faturar" já vencida não entra em "Atrasado": vai para o primeiro dia útil de hoje em diante, confirmada', () => {
    // liberado em 01/10: +30 = 31/10 (sábado) -> 03/11 (Finados é feriado, segunda 02/11) -> antes de hoje
    const [e] = entradasPrevistas([job({ liberadoEm: '2026-10-01' })], HOJE, cal)
    expect(e).toMatchObject({ data: HOJE, valor: 100000, confirmado: true })
    expect((e.origem as OrigemDaEntrada).fase).toBe('a-faturar')
    const fluxo = periodosDoFluxo({
      lancamentos: [e],
      hoje: HOJE,
      visao: 'semana',
      horizonte: 4,
      incluirPrevisoes: false,
    })
    expect(fluxo.atrasado.entradas).toBe(0)
    expect(fluxo.periodos[0].entradas).toBe(100000)
  })

  it('"A faturar" vencida com hoje em fim de semana vai à segunda; a que ainda vai vencer não muda', () => {
    expect(entradasPrevistas([job({ liberadoEm: '2026-10-01' })], '2026-12-12', cal)[0].data).toBe('2026-12-14')
    expect(entradasPrevistas([job({ liberadoEm: '2026-12-01' })], HOJE, cal)[0].data).toBe('2026-12-31')
  })

  it('30/60: a 1ª parcela cobrada e vencida fica em "Atrasado"; a 2ª, a faturar e vencida, vai para hoje', () => {
    const ls = entradasPrevistas(
      [
        job({
          condicao: COND_30_60,
          liberadoEm: '2026-09-01',
          notaId: 'n1',
          notas: [{ id: 'n1', parcelaNumero: 1, emissao: '2026-09-02', vencimento: null }],
        }),
      ],
      HOJE,
      cal,
    )
    expect(datas(ls)).toEqual(['2026-10-01', HOJE])
    expect(ls.map((l) => (l.origem as OrigemDaEntrada).fase)).toEqual(['cobrada', 'a-faturar'])
  })

  it('previsão manual numa parcela já cobrada: vale a manual (como em previsaoRecebimento)', () => {
    const [e] = entradasPrevistas([liberadoComNota('2026-12-04', { previsaoManual: '2026-12-22' })], HOJE, cal)
    expect(e.data).toBe('2026-12-22')
    expect((e.origem as OrigemDaEntrada).fase).toBe('cobrada')
  })

  it('totalmente pago: nada a prever', () => {
    expect(entradasPrevistas([liberadoComNota('2026-12-18', { pagamentos: [reais(100000)] })], HOJE, cal)).toEqual([])
  })

  it('job com dado ruim (outra moeda, data inexistente) é ignorado e contado; os outros seguem', () => {
    const usd = job({ id: 'ruim1', total: { centavos: 100, moeda: 'USD' } as unknown as Valor })
    const dataRuim = job({ id: 'ruim2', prazo: '2026-02-30' })
    const valorRuim = job({ id: 'ruim3', total: { centavos: 10.5, moeda: 'BRL' } })
    const bom = liberadoComNota('2026-12-18', { id: 'bom' })
    const lido = lerEntradas([usd, bom, dataRuim, valorRuim], HOJE, cal)
    expect(lido.comProblema).toEqual([
      { jobId: 'ruim1', chave: null },
      { jobId: 'ruim2', chave: null },
      { jobId: 'ruim3', chave: null },
    ])
    expect(valores(lido.lancamentos)).toEqual([100000])
    expect(() => entradasPrevistas([usd, bom], HOJE, cal)).not.toThrow()
    expect(valores(entradasPrevistas([usd, bom], HOJE, cal))).toEqual([100000])
  })

  it('hoje inválido é erro', () => {
    expect(() => entradasPrevistas([job()], '2026-02-30', cal)).toThrow(RangeError)
  })

  it('o que está "cobrado" bate com os indicadores de "A receber" e "Vencidos" (mesma regra das listas)', () => {
    const jobs: JobParaOFluxo[] = [
      liberadoComNota('2026-12-04', { id: 'a' }), // vencido
      liberadoComNota('2026-12-18', { id: 'b' }), // a receber
      job({
        id: 'c',
        condicao: COND_30_60,
        liberadoEm: '2026-11-01',
        notaId: 'n9',
        notas: [{ id: 'n9', parcelaNumero: null, emissao: '2026-11-02', vencimento: null }],
        nota: { vencimento: null },
      }),
      job({ id: 'd', condicao: COND_30_60, liberadoEm: '2026-12-01' }), // a faturar: fora dos dois
      job({ id: 'e', clientePessoaFisica: true, liberadoEm: '2026-11-01', documentoFiscal: 'sem' }),
      liberadoComNota('2026-12-18', { id: 'f', pagamentos: [reais(30000)] }),
    ]
    const cobradas = entradasPrevistas(jobs, HOJE, cal).filter((l) => (l.origem as OrigemDaEntrada).fase === 'cobrada')
    const ind = indicadoresDoReceber(jobs, HOJE, cal)
    expect(soma(cobradas.filter((l) => l.data !== null && l.data < HOJE))).toBe(ind.vencido)
    expect(soma(cobradas.filter((l) => l.data !== null && l.data >= HOJE))).toBe(ind.aReceber)
    expect(ind.vencido).toBeGreaterThan(0)
    expect(ind.aReceber).toBeGreaterThan(0)
  })
})

// ---------------------------------------------------------------------------
function origem(resto: Partial<OrigemParaOFluxo> = {}): OrigemParaOFluxo {
  return {
    fornecedorId: 'f1',
    quandoPagar: { modo: 'dias', dias: 30 },
    concluidaEm: null,
    jobEmProducao: true,
    custo: { tipo: 'valor', valor: reais(50000), origem: 'regra' },
    chave: 'parte:p1',
    jobId: 'j1',
    jobNumero: 7,
    jobRotulo: '21465_34395',
    processo: 'TRD',
    prazoDaParte: null,
    prazoDoJob: null,
    emStandBy: false,
    ...resto,
  }
}

const SEM_VALOR: Custo = { tipo: 'sem_valor', motivo: 'sem_regra' }

describe('saidasPrevistas', () => {
  it('concluído com valor: vence no "quando pagar" do fornecedor, confirmado', () => {
    const [s, ...resto] = saidasPrevistas([origem({ concluidaEm: '2026-11-30' })], HOJE, cal)
    expect(resto).toEqual([])
    expect(s).toMatchObject({ sentido: 'saida', data: '2026-12-30', valor: 50000, confirmado: true })
    expect(s.origem).toMatchObject({
      tipo: 'fornecedor',
      fornecedorId: 'f1',
      jobNumero: 7,
      processo: 'TRD',
      chave: 'parte:p1',
    })
  })

  it('vencimento em fim de semana ou feriado vai ao próximo dia útil', () => {
    const dataDe = (concluidaEm: string) => saidasPrevistas([origem({ concluidaEm })], HOJE, cal)[0].data
    expect(dataDe('2026-11-20')).toBe('2026-12-21') // 20/12 domingo
    expect(dataDe('2026-11-25')).toBe('2026-12-28') // Natal
    expect(dataDe('2026-11-19')).toBe('2026-12-21') // 19/12 sábado
  })

  it('"quando pagar" dia 20 do mês seguinte', () => {
    const [s] = saidasPrevistas(
      [origem({ concluidaEm: '2026-12-03', quandoPagar: { modo: 'mes20', dias: null } })],
      HOJE,
      cal,
    )
    expect(s.data).toBe('2027-01-20')
  })

  it('concluído sem valor calculado fica fora e é contado', () => {
    const origens = [
      origem({ concluidaEm: '2026-11-30', custo: SEM_VALOR }),
      origem({ concluidaEm: '2026-11-30', chave: 'parte:p2' }),
    ]
    expect(saidasPrevistas(origens, HOJE, cal)).toHaveLength(1)
    const fluxo = montarFluxoPrevisto({
      jobs: [],
      origens,
      hoje: HOJE,
      calendario: cal,
      visao: 'semana',
      horizonte: 4,
      incluirPrevisoes: true,
    })
    expect(fluxo.semValorCalculado).toBe(1)
    expect(textoDosSemValor(fluxo.semValorCalculado)).toBe('1 trabalho concluído sem valor calculado, fora do fluxo')
    expect(textoDosSemValor(3)).toBe('3 trabalhos concluídos sem valor calculado, fora do fluxo')
    expect(textoDosSemValor(0)).toBeNull()
  })

  it('"mediante aprovação" sem a marcação do consultor entra com o valor e sem data; marcado, com a data (T-169 C)', () => {
    const aprovacao = { modo: 'aprovacao' as const, dias: null }
    const [sem, ...resto] = saidasPrevistas([origem({ concluidaEm: '2026-11-30', quandoPagar: aprovacao })], HOJE, cal)
    expect(resto).toEqual([])
    expect(sem).toMatchObject({ sentido: 'saida', data: null, valor: 50000, confirmado: true })
    const [com] = saidasPrevistas(
      [origem({ concluidaEm: '2026-11-30', quandoPagar: aprovacao, aprovadoEm: '2026-12-09' })],
      HOJE,
      cal,
    )
    expect(com).toMatchObject({ data: '2026-12-09', valor: 50000, confirmado: true })
  })

  it('"mediante aprovação" sem a marcação aparece como "sem data" no fluxo e não atrasa nada', () => {
    const fluxo = montarFluxoPrevisto({
      jobs: [],
      origens: [origem({ concluidaEm: '2026-11-30', quandoPagar: { modo: 'aprovacao', dias: null } })],
      hoje: HOJE,
      calendario: cal,
      visao: 'semana',
      horizonte: 4,
      incluirPrevisoes: true,
    })
    expect(fluxo.semData.saidas).toBe(50000)
    expect(fluxo.semData.quantidade).toBe(1)
  })

  it('custo zero, equipe interna e o que já foi pago ficam fora', () => {
    const origens = [
      origem({ concluidaEm: '2026-11-30', custo: { tipo: 'valor', valor: reais(0), origem: 'regra' } }),
      origem({ concluidaEm: '2026-11-30', custo: { tipo: 'nao_se_aplica' } }),
      origem({ concluidaEm: '2026-11-30', fornecedorId: null }),
      origem({ concluidaEm: '2026-11-30', custo: { tipo: 'valor', valor: reais(50000), origem: 'pago' } }),
      origem({ custo: { tipo: 'valor', valor: reais(50000), origem: 'pago' }, prazoDaParte: '2026-12-15' }),
    ]
    expect(saidasPrevistas(origens, HOJE, cal)).toEqual([])
  })

  it('pagamento estornado volta a ser previsto (o custo deixa de ser "pago")', () => {
    const pago = origem({ concluidaEm: '2026-11-30', custo: { tipo: 'valor', valor: reais(50000), origem: 'pago' } })
    expect(saidasPrevistas([pago], HOJE, cal)).toEqual([])
    const estornado = { ...pago, custo: { tipo: 'valor', valor: reais(50000), origem: 'regra' } } as OrigemParaOFluxo
    expect(valores(saidasPrevistas([estornado], HOJE, cal))).toEqual([50000])
  })

  it('parte aberta: prazo da parte + "quando pagar", marcada como previsão', () => {
    const [s] = saidasPrevistas([origem({ prazoDaParte: '2026-12-15', prazoDoJob: '2026-12-20' })], HOJE, cal)
    expect(s).toMatchObject({ data: '2027-01-14', valor: 50000, confirmado: false })
  })

  it('parte aberta sem prazo da parte usa o do job; sem nenhum dos dois, sem data', () => {
    expect(saidasPrevistas([origem({ prazoDoJob: '2026-12-15' })], HOJE, cal)[0].data).toBe('2027-01-14')
    const [sem] = saidasPrevistas([origem()], HOJE, cal)
    expect(sem.data).toBeNull()
    expect(sem.valor).toBe(50000)
  })

  it('parte aberta com vencimento antes de hoje vai para hoje', () => {
    const [s] = saidasPrevistas([origem({ prazoDaParte: '2026-10-01' })], HOJE, cal)
    expect(s.data).toBe(HOJE)
  })

  it('parte aberta de job em stand by fica fora; concluída do mesmo job continua devida', () => {
    expect(saidasPrevistas([origem({ prazoDaParte: '2026-12-15', emStandBy: true })], HOJE, cal)).toEqual([])
    expect(saidasPrevistas([origem({ concluidaEm: '2026-11-30', emStandBy: true })], HOJE, cal)).toHaveLength(1)
  })

  it('parte aberta de job que não está em produção não entra (como o "Previsto")', () => {
    expect(saidasPrevistas([origem({ jobEmProducao: false, prazoDaParte: '2026-12-15' })], HOJE, cal)).toEqual([])
  })

  it('o previsto bate com o indicador "Previsto (em produção)"', () => {
    const origens = [
      origem({ chave: 'a', prazoDaParte: '2026-12-15' }),
      origem({ chave: 'b' }), // sem data
      origem({ chave: 'c', custo: SEM_VALOR }),
      origem({ chave: 'd', concluidaEm: '2026-11-30' }),
      origem({ chave: 'e', custo: { tipo: 'valor', valor: reais(12345), origem: 'manual' }, prazoDoJob: '2026-12-16' }),
    ]
    const previstas = saidasPrevistas(origens, HOJE, cal).filter((l) => !l.confirmado)
    expect(soma(previstas)).toBe(previstosEmProducao(origens).reduce((t, v) => t + v.centavos, 0))
  })

  it('trabalho com dado ruim (outra moeda, data inexistente) é ignorado e contado; os outros seguem', () => {
    const usd = origem({
      chave: 'ruim1',
      jobId: 'jr1',
      concluidaEm: '2026-11-30',
      custo: { tipo: 'valor', valor: { centavos: 100, moeda: 'USD' } as unknown as Valor, origem: 'regra' },
    })
    const dataRuim = origem({ chave: 'ruim2', jobId: 'jr2', prazoDaParte: '2026-02-30' })
    const bom = origem({ chave: 'bom', concluidaEm: '2026-11-30' })
    const lido = lerSaidas([usd, bom, dataRuim], HOJE, cal)
    expect(lido.comProblema).toEqual([
      { jobId: 'jr1', chave: 'ruim1' },
      { jobId: 'jr2', chave: 'ruim2' },
    ])
    expect(valores(lido.lancamentos)).toEqual([50000])
    expect(valores(saidasPrevistas([usd, bom], HOJE, cal))).toEqual([50000])
  })

  it('"Atrasado" das saídas é igual ao "Vencido" das contas a pagar, e o confirmado ao "A pagar"', () => {
    const origens = [
      origem({ chave: 'a', concluidaEm: '2026-10-20' }), // vence 19/11: vencido
      origem({ chave: 'b', concluidaEm: '2026-10-25', custo: { tipo: 'valor', valor: reais(7000), origem: 'manual' } }), // 24/11
      origem({ chave: 'c', concluidaEm: '2026-11-30' }), // 30/12: a vencer
      origem({ chave: 'd', concluidaEm: '2026-11-10', quandoPagar: { modo: 'dias', dias: 30 } }), // 10/12: hoje, ainda não venceu
      origem({ chave: 'e', prazoDaParte: '2026-09-01' }), // previsão antiga: vai para hoje, não é vencido
      origem({ chave: 'f', concluidaEm: '2026-10-20', custo: SEM_VALOR }),
    ]
    const itens = itensAPagar(origens, cal)
    const indicadores = indicadoresAPagar(itens, previstosEmProducao(origens), HOJE)
    const saidas = saidasPrevistas(origens, HOJE, cal)
    const fluxo = periodosDoFluxo({
      lancamentos: saidas,
      hoje: HOJE,
      visao: 'mes',
      horizonte: 3,
      incluirPrevisoes: true,
    })
    expect(indicadores.vencido).toBe(57000)
    expect(fluxo.atrasado.saidas).toBe(indicadores.vencido)
    expect(soma(saidas.filter((l) => l.confirmado))).toBe(indicadores.aPagar)
    expect(soma(saidas.filter((l) => !l.confirmado))).toBe(indicadores.previsto)
  })
})

// ---------------------------------------------------------------------------
function ent(data: string | null, valor: number, confirmado = true): LancamentoPrevisto {
  return {
    sentido: 'entrada',
    data,
    valor,
    confirmado,
    origem: {
      tipo: 'cliente',
      fase: 'cobrada',
      jobId: 'j',
      clienteId: 'c',
      notaId: null,
      parcelaNumero: null,
      totalDeParcelas: 1,
    },
  }
}

function sai(data: string | null, valor: number, confirmado = true): LancamentoPrevisto {
  return {
    sentido: 'saida',
    data,
    valor,
    confirmado,
    origem: {
      tipo: 'fornecedor',
      fornecedorId: 'f',
      jobId: 'j',
      jobNumero: 1,
      jobRotulo: '1_1',
      processo: 'TRD',
      chave: 'k',
    },
  }
}

const fluxoDe = (lancamentos: LancamentoPrevisto[], extra: Partial<Parameters<typeof periodosDoFluxo>[0]> = {}) =>
  periodosDoFluxo({ lancamentos, hoje: HOJE, visao: 'semana', horizonte: 4, incluirPrevisoes: true, ...extra })

describe('saidasPrevistas: tradutor "adiantado" (T-198)', () => {
  const adiantado = { modo: 'antecipado' as const, dias: null }
  const aberta = (resto: Partial<OrigemParaOFluxo> = {}) => origem({ quandoPagar: adiantado, ...resto })

  it('parte aberta cai hoje, não no prazo, e continua sendo previsão', () => {
    const [s, ...resto] = saidasPrevistas([aberta({ prazoDaParte: '2027-02-15' })], HOJE, cal)
    expect(resto).toEqual([])
    expect(s).toMatchObject({ data: HOJE, confirmado: false, sentido: 'saida' })
    expect(saidasPrevistas([aberta()], HOJE, cal)[0].data).toBe(HOJE) // sem prazo nenhum
    expect(saidasPrevistas([aberta({ prazoDoJob: '2026-10-01' })], HOJE, cal)[0].data).toBe(HOJE)
  })

  it('com uma parte já adiantada, o resto cai no prazo da parte (ou do job), só com o que falta', () => {
    const inteiro = saidasPrevistas([aberta()], HOJE, cal)[0].valor
    const resto = (campos: Partial<OrigemParaOFluxo>) =>
      saidasPrevistas([aberta({ adiantado: 10000, ...campos })], HOJE, cal)
    expect(resto({ prazoDaParte: '2027-02-15' })).toMatchObject([{ data: '2027-02-15', valor: inteiro - 10000 }])
    expect(resto({ prazoDoJob: '2027-02-16' })).toMatchObject([{ data: '2027-02-16' }])
    expect(resto({ adiantado: inteiro, prazoDaParte: '2027-02-15' })).toEqual([])
  })

  it('hoje sem expediente: o primeiro dia útil', () => {
    expect(saidasPrevistas([aberta({ prazoDaParte: '2027-02-15' })], '2026-12-12', cal)[0].data).toBe('2026-12-14')
  })

  it('stand by, paga e job fora de produção continuam fora', () => {
    const paga = aberta({ custo: { tipo: 'valor', valor: reais(50000), origem: 'pago' } })
    expect(saidasPrevistas([aberta({ emStandBy: true }), paga, aberta({ jobEmProducao: false })], HOJE, cal)).toEqual(
      [],
    )
  })

  it('concluída e não paga: volta à data do "quando pagar" (o dia da conclusão)', () => {
    expect(saidasPrevistas([aberta({ concluidaEm: '2026-11-30' })], HOJE, cal)[0]).toMatchObject({
      data: '2026-11-30',
      confirmado: true,
    })
  })
})

describe('periodosDoFluxo: semanas', () => {
  it('semanas de segunda a domingo; a primeira começa em hoje; sem buracos', () => {
    const f = fluxoDe([])
    expect(f.periodos.map((p) => [p.inicio, p.fim])).toEqual([
      ['2026-12-10', '2026-12-13'],
      ['2026-12-14', '2026-12-20'],
      ['2026-12-21', '2026-12-27'],
      ['2026-12-28', '2027-01-03'],
    ])
    expect(f.periodos.every((p) => p.entradas === 0 && p.saidas === 0 && p.saldo === 0 && p.acumulado === 0)).toBe(true)
  })

  it('hoje no domingo: a primeira semana tem só hoje', () => {
    const f = fluxoDe([], { hoje: '2026-12-13' })
    expect(f.periodos[0]).toMatchObject({ inicio: '2026-12-13', fim: '2026-12-13' })
    expect(f.periodos[1]).toMatchObject({ inicio: '2026-12-14', fim: '2026-12-20' })
  })

  it('semana na virada do ano: de segunda a domingo, com o ano dos dois lados no rótulo', () => {
    const f = fluxoDe([ent('2026-12-31', 1000), ent('2027-01-01', 2000), ent('2027-01-04', 500)])
    expect(f.periodos[3].entradas).toBe(3000)
    expect(f.periodos[3].rotulo).toBe('Semana de 28/12/2026 a 03/01/2027')
    expect(f.alemDoHorizonte).toEqual({ quantidade: 1, entradas: 500, saidas: 0 })
  })

  it('um lançamento por dia cai na semana certa (bordas: hoje, domingo, segunda, último dia)', () => {
    const f = fluxoDe([
      ent('2026-12-10', 1),
      ent('2026-12-13', 2),
      ent('2026-12-14', 4),
      ent('2026-12-20', 8),
      ent('2026-12-21', 16),
      ent('2027-01-03', 32),
    ])
    expect(f.periodos.map((p) => p.entradas)).toEqual([3, 12, 16, 32])
  })

  it('rótulo: "Semana de 14/12 a 20/12"', () => {
    expect(fluxoDe([]).periodos[1].rotulo).toBe('Semana de 14/12 a 20/12')
    expect(textoDoPeriodo({ visao: 'semana', inicio: '2026-12-14', fim: '2026-12-20' })).toBe('Semana de 14/12 a 20/12')
  })
})

describe('periodosDoFluxo: meses', () => {
  const porMes = (hoje: string, horizonte: number) => fluxoDe([], { hoje, visao: 'mes', horizonte }).periodos

  it('mês civil; o primeiro começa em hoje', () => {
    const p = porMes(HOJE, 3)
    expect(p.map((x) => [x.inicio, x.fim])).toEqual([
      ['2026-12-10', '2026-12-31'],
      ['2027-01-01', '2027-01-31'],
      ['2027-02-01', '2027-02-28'],
    ])
    expect(p.map((x) => x.rotulo)).toEqual(['Dezembro de 2026', 'Janeiro de 2027', 'Fevereiro de 2027'])
  })

  it('mês de 28, 29 (bissexto), 30 e 31 dias', () => {
    expect(porMes('2027-01-31', 4).map((p) => p.fim)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
    expect(porMes('2028-01-31', 2).map((p) => p.fim)).toEqual(['2028-01-31', '2028-02-29'])
  })

  it('lançamento no último e no primeiro dia do mês cai no mês certo', () => {
    const f = fluxoDe([ent('2026-12-31', 100), ent('2027-01-01', 200), ent('2027-02-28', 400)], {
      visao: 'mes',
      horizonte: 3,
    })
    expect(f.periodos.map((p) => p.entradas)).toEqual([100, 200, 400])
  })

  it('horizonte de 12 meses vira o ano', () => {
    const p = porMes(HOJE, 12)
    expect(p).toHaveLength(12)
    expect(p[11]).toMatchObject({ inicio: '2027-11-01', fim: '2027-11-30', rotulo: 'Novembro de 2027' })
  })
})

describe('periodosDoFluxo: atrasado, acumulado e totais', () => {
  it('"Atrasado" reúne o que venceu antes de hoje e abre o saldo acumulado', () => {
    const f = fluxoDe([ent('2026-12-09', 1000), sai('2026-12-01', 400), ent('2026-12-10', 50)])
    expect(f.atrasado).toMatchObject({ entradas: 1000, saidas: 400, saldo: 600, acumulado: 600 })
    expect(f.periodos[0]).toMatchObject({ entradas: 50, saldo: 50, acumulado: 650 })
    expect(datas(f.atrasado.lancamentos)).toEqual(['2026-12-01', '2026-12-09'])
  })

  it('lançamento de hoje fica na primeira semana, não em "Atrasado"', () => {
    const f = fluxoDe([ent(HOJE, 70)])
    expect(f.atrasado.entradas).toBe(0)
    expect(f.periodos[0].entradas).toBe(70)
  })

  it('saldo acumulado com saldo negativo no meio', () => {
    const f = fluxoDe([
      ent('2026-12-09', 1000),
      sai('2026-12-11', 5000),
      ent('2026-12-15', 10000),
      sai('2026-12-22', 2000),
    ])
    expect(f.periodos.map((p) => p.saldo)).toEqual([-5000, 10000, -2000, 0])
    expect(f.periodos.map((p) => p.acumulado)).toEqual([-4000, 6000, 4000, 4000])
    expect(f.total).toEqual({ entradas: 11000, saidas: 7000, saldo: 4000 })
    expect(f.total.saldo).toBe(f.periodos[3].acumulado)
  })

  it('sem data fica fora dos totais e é contado, com o valor das entradas', () => {
    const f = fluxoDe([ent(null, 300), ent(null, 200), sai(null, 100), ent('2026-12-11', 50)])
    expect(f.semData).toEqual({ quantidade: 3, entradas: 500, saidas: 100 })
    expect(f.total).toEqual({ entradas: 50, saidas: 0, saldo: 50 })
    expect(textoDosSemData(f.semData.quantidade)).toBe('3 lançamentos sem data, fora do fluxo')
    expect(textoDosSemData(1)).toBe('1 lançamento sem data, fora do fluxo')
    expect(textoDosSemData(0)).toBeNull()
  })

  it('lançamento de valor zero não entra (nunca R$ 0,00)', () => {
    const f = fluxoDe([ent('2026-12-11', 0), ent(null, 0)])
    expect(f.semData.quantidade).toBe(0)
    expect(f.periodos[0].lancamentos).toEqual([])
  })

  it('"Incluir jobs em produção" desligado: some só o que não é confirmado', () => {
    const lancamentos = [
      ent('2026-12-11', 100),
      ent('2026-12-11', 900, false),
      sai('2026-12-16', 50, false),
      sai('2026-12-16', 40),
      ent(null, 7, false),
    ]
    const com = fluxoDe(lancamentos, { incluirPrevisoes: true })
    const sem = fluxoDe(lancamentos, { incluirPrevisoes: false })
    expect(com.total).toEqual({ entradas: 1000, saidas: 90, saldo: 910 })
    expect(sem.total).toEqual({ entradas: 100, saidas: 40, saldo: 60 })
    expect(com.semData.quantidade).toBe(1)
    expect(sem.semData.quantidade).toBe(0)
  })

  it('lista do período: por data, entrada antes de saída no mesmo dia', () => {
    const f = fluxoDe([sai('2026-12-15', 1), ent('2026-12-16', 2), ent('2026-12-15', 3)])
    expect(f.periodos[1].lancamentos.map((l) => [l.data, l.sentido])).toEqual([
      ['2026-12-15', 'entrada'],
      ['2026-12-15', 'saida'],
      ['2026-12-16', 'entrada'],
    ])
  })

  it('rejeita horizonte inválido, data inválida e valor que não é centavo inteiro', () => {
    expect(() => fluxoDe([], { horizonte: 0 })).toThrow(RangeError)
    expect(() => fluxoDe([], { horizonte: 1.5 })).toThrow(RangeError)
    expect(() => fluxoDe([ent('2026-12-32', 1)])).toThrow(RangeError)
    expect(() => fluxoDe([ent('2026-12-11', 10.5)])).toThrow(RangeError)
    expect(() => fluxoDe([ent('2026-12-11', -1)])).toThrow(RangeError)
    expect(() => fluxoDe([], { hoje: 'ontem' })).toThrow(RangeError)
  })

  it('propriedade: atrasado + períodos + sem data + além do horizonte = soma de todos os lançamentos', () => {
    let semente = 12345
    const sorteio = (n: number) => {
      semente = (semente * 1103515245 + 12345) % 2147483648
      return semente % n
    }
    for (const visao of ['semana', 'mes'] as const) {
      const lancamentos: LancamentoPrevisto[] = []
      for (let i = 0; i < 300; i++) {
        const dia = sorteio(500) - 60 // de 60 dias atrás a 440 dias à frente
        const data = sorteio(15) === 0 ? null : somarDiasDe(HOJE, dia)
        const valor = sorteio(1_000_000) + 1
        lancamentos.push(sorteio(2) === 0 ? ent(data, valor) : sai(data, valor))
      }
      const f = fluxoDe(lancamentos, { visao, horizonte: visao === 'semana' ? 13 : 6 })
      const dentro = f.total
      const entradas = lancamentos.filter((l) => l.sentido === 'entrada').reduce((t, l) => t + l.valor, 0)
      const saidas = lancamentos.filter((l) => l.sentido === 'saida').reduce((t, l) => t + l.valor, 0)
      expect(dentro.entradas + f.semData.entradas + f.alemDoHorizonte.entradas).toBe(entradas)
      expect(dentro.saidas + f.semData.saidas + f.alemDoHorizonte.saidas).toBe(saidas)
      expect(
        f.periodos.reduce((t, p) => t + p.lancamentos.length, f.atrasado.lancamentos.length) +
          f.semData.quantidade +
          f.alemDoHorizonte.quantidade,
      ).toBe(300)
      expect(f.total.saldo).toBe(f.periodos[f.periodos.length - 1].acumulado)
      for (const p of f.periodos) expect(Number.isSafeInteger(p.acumulado)).toBe(true)
    }
  })
})

function somarDiasDe(data: string, n: number): string {
  const [a, m, d] = data.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10)
}

describe('indicadoresDoFluxo', () => {
  it('a receber e a pagar dos próximos 30 dias (hoje e o 30º dia inclusive) e o atrasado', () => {
    const i = indicadoresDoFluxo({
      lancamentos: [
        ent('2026-12-09', 100), // atrasado
        sai('2026-12-01', 30), // atrasado
        ent(HOJE, 1000),
        ent('2027-01-09', 2000), // 30º dia
        ent('2027-01-10', 4000), // fora
        sai('2026-12-20', 300),
        ent(null, 8000), // sem data
        ent('2026-12-15', 16000, false), // previsão
      ],
      hoje: HOJE,
      incluirPrevisoes: true,
    })
    expect(i).toEqual({
      aReceber: 19000,
      aPagar: 300,
      saldo: 18700,
      atrasado: { entradas: 100, saidas: 30, saldo: 70 },
    })
  })

  it('sem as previsões', () => {
    const i = indicadoresDoFluxo({
      lancamentos: [ent(HOJE, 10), ent(HOJE, 90, false)],
      hoje: HOJE,
      incluirPrevisoes: false,
    })
    expect(i.aReceber).toBe(10)
  })
})

describe('montarFluxoPrevisto', () => {
  it('junta entradas e saídas, com o aviso do que ficou de fora', () => {
    const f = montarFluxoPrevisto({
      jobs: [liberadoComNota('2026-12-18'), job({ id: 'j2', prazo: '2026-12-15' })],
      origens: [
        origem({ concluidaEm: '2026-11-30' }),
        origem({ concluidaEm: '2026-11-30', custo: SEM_VALOR, chave: 'x' }),
      ],
      hoje: HOJE,
      calendario: cal,
      visao: 'mes',
      horizonte: HORIZONTES.mes.padrao,
      incluirPrevisoes: true,
    })
    expect(f.periodos).toHaveLength(6)
    expect(f.total).toEqual({ entradas: 200000, saidas: 50000, saldo: 150000 })
    expect(f.semValorCalculado).toBe(1)
    expect(f.indicadores.aReceber).toBe(100000) // só a nota de 18/12; a previsão de 14/01 está fora dos 30 dias
    expect(f.indicadores.aPagar).toBe(50000)
  })

  it('um job com dado ruim não derruba a seção: é ignorado e contado', () => {
    const f = montarFluxoPrevisto({
      jobs: [
        liberadoComNota('2026-12-18'),
        job({ id: 'ruim', total: { centavos: 100, moeda: 'USD' } as unknown as Valor }),
      ],
      origens: [
        origem({ concluidaEm: '2026-11-30' }),
        origem({ chave: 'x', jobId: 'ruim', prazoDaParte: '2026-02-30' }),
        origem({ chave: 'y', jobId: 'outro-ruim', concluidaEm: 'ontem' }),
      ],
      hoje: HOJE,
      calendario: cal,
      visao: 'semana',
      horizonte: 4,
      incluirPrevisoes: true,
    })
    expect(f.comProblema).toEqual(['outro-ruim', 'ruim'])
    expect(f.total).toEqual({ entradas: 100000, saidas: 50000, saldo: 50000 })
    expect(textoDosComProblema(f.comProblema.length)).toBe('2 jobs com dado inválido, fora do fluxo')
    expect(textoDosComProblema(1)).toBe('1 job com dado inválido, fora do fluxo')
    expect(textoDosComProblema(0)).toBeNull()
  })

  it('os horizontes oferecidos e o padrão', () => {
    expect(HORIZONTES.semana).toEqual({ opcoes: [4, 8, 13], padrao: 13 })
    expect(HORIZONTES.mes).toEqual({ opcoes: [3, 6, 12], padrao: 6 })
    expect(VISAO_INICIAL).toBe('mes')
  })
})

describe('baixa sem nota e a visão por mês (T-168, conferência)', () => {
  const pagoSemNota = job({
    id: 'j2',
    liberadoEm: '2026-12-01',
    pagamentos: [reais(100000)],
    ultimoRecebimentoEm: '2026-12-08',
    baixaSemNota: true,
  })

  it('job pago sem nota não gera entrada; sem a baixa, pago e sem nota, também não (não há saldo)', () => {
    expect(entradasPrevistas([pagoSemNota], HOJE, cal)).toEqual([])
    expect(entradasPrevistas([{ ...pagoSemNota, baixaSemNota: false }], HOJE, cal)).toEqual([])
  })

  it('as saídas do mesmo job (fornecedor a pagar) continuam', () => {
    const f = montarFluxoPrevisto({
      jobs: [pagoSemNota],
      origens: [origem({ jobId: 'j2', concluidaEm: '2026-11-30' })],
      hoje: HOJE,
      calendario: cal,
      visao: 'mes',
      horizonte: HORIZONTES.mes.padrao,
      incluirPrevisoes: true,
    })
    expect(f.total).toEqual({ entradas: 0, saidas: 50000, saldo: -50000 })
  })

  it('a visão que abre é a por mês, e o mesmo mês mostra entradas e saídas', () => {
    expect(VISAO_INICIAL).toBe('mes')
    const f = montarFluxoPrevisto({
      jobs: [liberadoComNota('2026-12-18'), pagoSemNota],
      origens: [origem({ jobId: 'j2', concluidaEm: '2026-11-30' })],
      hoje: HOJE,
      calendario: cal,
      visao: VISAO_INICIAL,
      horizonte: HORIZONTES.mes.padrao,
      incluirPrevisoes: true,
    })
    const [dezembro] = f.periodos
    expect(dezembro.rotulo).toBe('Dezembro de 2026')
    expect(dezembro).toMatchObject({ entradas: 100000, saidas: 50000, saldo: 50000 })
    expect(dezembro.lancamentos.map((l) => l.sentido)).toEqual(['entrada', 'saida'])
  })
})
