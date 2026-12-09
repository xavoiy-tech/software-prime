import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import type { Moeda, Valor } from './dinheiro'
import type { JobFinanceiro } from './financeiro'
import {
  avisoNoRecebimento,
  baixaIntegral,
  condicaoDoJob,
  dataDoUltimoRecebimento,
  FILTROS_DO_RECEBER,
  type FiltroDoReceber,
  filtrarFinanceiroCliente,
  gruposDoReceber,
  indicadoresDoReceber,
  type JobDoReceber,
  LIMITE_DOS_PAGOS,
  MSG_ESCOLHA_A_FORMA,
  MSG_INFORME_A_DATA,
  MSG_INFORME_O_VALOR,
  MSG_NADA_A_RECEBER,
  MSG_REAIS_SEM_COTACAO,
  MSG_RECEBIMENTO_COM_ERRO,
  MSG_SEM_SALDO,
  MSG_VALOR_EM_REAIS_ZERADO,
  MSG_VALOR_MAIOR_QUE_ZERO,
  montarJobDoReceber,
  montarJobFinanceiroSeguro,
  ordenarPagos,
  PERFIS_DO_RECEBIMENTO,
  podeRegistrarRecebimento,
  separarJobsDoReceber,
  validarRecebimento,
} from './recebimentos'

const cal = criarCalendario()
const HOJE = '2026-12-15' // terça-feira

const reais = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })
const dolares = (centavos: number): Valor => ({ centavos, moeda: 'USD' })

/** Job base: PJ com nota fiscal, 30 dias, R$ 1.000,00, liberado, nota emitida vencendo em 31/12. */
function job(resto: Partial<JobDoReceber> = {}): JobDoReceber {
  return {
    id: 'j1',
    clienteId: 'c1',
    notaId: 'n1',
    ultimoRecebimentoEm: null,
    ativo: true,
    total: reais(100000),
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: '2026-12-01',
    nota: { vencimento: '2026-12-31' },
    ...resto,
  }
}

const antecipado = (resto: Partial<JobDoReceber> = {}) =>
  job({
    condicao: { modo: 'antecipado', dias: 0, foraOMes: false },
    liberadoEm: null,
    nota: null,
    notaId: null,
    ...resto,
  })

const ids = (jobs: readonly { id: string }[]) => jobs.map((j) => j.id)
const filtrar = (jobs: JobDoReceber[], filtro: FiltroDoReceber, hoje = HOJE) =>
  filtrarFinanceiroCliente(jobs, filtro, hoje, cal)

describe('quem registra (R5)', () => {
  it('coordenação e financeiro; comercial, executor e sem perfil não', () => {
    expect(PERFIS_DO_RECEBIMENTO).toEqual(['coordenacao', 'financeiro'])
    expect(podeRegistrarRecebimento('coordenacao')).toBe(true)
    expect(podeRegistrarRecebimento('financeiro')).toBe(true)
    expect(podeRegistrarRecebimento('comercial')).toBe(false)
    expect(podeRegistrarRecebimento('executor')).toBe(false)
    expect(podeRegistrarRecebimento(null)).toBe(false)
  })
})

describe('validarRecebimento (R3, R4, R10)', () => {
  const base = { data: '2026-12-15', forma: 'Transferência/Pix', cotacaoTexto: '' }

  it('"1.234,56" em reais vale 123456 centavos, sem cotação nem valor em reais', () => {
    expect(validarRecebimento({ ...base, valor: { texto: '1.234,56' }, moedaDoJob: 'BRL' })).toEqual({
      ok: true,
      valor: reais(123456),
      data: '2026-12-15',
      forma: 'Transferência/Pix',
      cotacao: null,
      valorBrl: null,
    })
  })

  it('US$ 400,00 a 5,2000 = R$ 2.080,00', () => {
    expect(
      validarRecebimento({ ...base, valor: { texto: '400,00' }, moedaDoJob: 'USD', cotacaoTexto: '5,2000' }),
    ).toMatchObject({ ok: true, valor: dolares(40000), cotacao: 52000, valorBrl: 208000 })
  })

  it('arredonda o meio centavo para cima, como o banco (US$ 1,00 a 5,0050 = R$ 5,01)', () => {
    expect(
      validarRecebimento({ ...base, valor: { texto: '1' }, moedaDoJob: 'USD', cotacaoTexto: '5,005' }),
    ).toMatchObject({ ok: true, valorBrl: 501 })
  })

  it('em dólar sem cotação: "Informe a cotação."', () => {
    expect(validarRecebimento({ ...base, valor: { texto: '400' }, moedaDoJob: 'USD' })).toEqual({
      ok: false,
      mensagens: ['Informe a cotação.'],
    })
    for (const cotacaoTexto of ['0', '-5', '   '])
      expect(validarRecebimento({ ...base, valor: { texto: '400' }, moedaDoJob: 'EUR', cotacaoTexto })).toEqual({
        ok: false,
        mensagens: ['Informe a cotação.'],
      })
  })

  it('cotação com mais de 4 casas ou ilegível é recusada', () => {
    const r = (cotacaoTexto: string) =>
      validarRecebimento({ ...base, valor: { texto: '400' }, moedaDoJob: 'USD', cotacaoTexto })
    expect(r('5,20345')).toEqual({ ok: false, mensagens: ['Use no máximo 4 casas decimais'] })
    expect(r('abc')).toEqual({ ok: false, mensagens: ['Cotação inválida'] })
  })

  it('em reais, cotação informada é recusada', () => {
    expect(validarRecebimento({ ...base, valor: { texto: '10' }, moedaDoJob: 'BRL', cotacaoTexto: '5' })).toEqual({
      ok: false,
      mensagens: [MSG_REAIS_SEM_COTACAO],
    })
  })

  it('valor vazio, zero e negativo são recusados', () => {
    const r = (texto: string) => validarRecebimento({ ...base, valor: { texto }, moedaDoJob: 'BRL' })
    expect(r('')).toEqual({ ok: false, mensagens: [MSG_INFORME_O_VALOR] })
    expect(r('   ')).toEqual({ ok: false, mensagens: [MSG_INFORME_O_VALOR] })
    expect(r('0')).toEqual({ ok: false, mensagens: [MSG_VALOR_MAIOR_QUE_ZERO] })
    expect(r('0,00')).toEqual({ ok: false, mensagens: [MSG_VALOR_MAIOR_QUE_ZERO] })
    expect(r('-10')).toEqual({ ok: false, mensagens: ['Valor negativo não é permitido'] })
    expect(r('10,999')).toEqual({ ok: false, mensagens: ['Use no máximo 2 casas decimais'] })
    expect(r('abc')).toEqual({ ok: false, mensagens: ['Valor inválido'] })
  })

  it('data vazia ou inexistente é recusada; forma vazia também', () => {
    for (const data of ['', '2026-02-30', 'ontem'])
      expect(validarRecebimento({ ...base, data, valor: { texto: '10' }, moedaDoJob: 'BRL' })).toEqual({
        ok: false,
        mensagens: [MSG_INFORME_A_DATA],
      })
    expect(validarRecebimento({ ...base, forma: '  ', valor: { texto: '10' }, moedaDoJob: 'BRL' })).toEqual({
      ok: false,
      mensagens: [MSG_ESCOLHA_A_FORMA],
    })
  })

  it('traz todas as mensagens de uma vez, na ordem da janela', () => {
    expect(
      validarRecebimento({ valor: { texto: '' }, data: '', forma: '', moedaDoJob: 'USD', cotacaoTexto: '' }),
    ).toEqual({
      ok: false,
      mensagens: [MSG_INFORME_O_VALOR, MSG_INFORME_A_DATA, MSG_ESCOLHA_A_FORMA, 'Informe a cotação.'],
    })
  })

  it('valor em reais zerado (US$ 0,01 a 0,0001) é recusado', () => {
    expect(
      validarRecebimento({ ...base, valor: { texto: '0,01' }, moedaDoJob: 'USD', cotacaoTexto: '0,0001' }),
    ).toEqual({ ok: false, mensagens: [MSG_VALOR_EM_REAIS_ZERADO] })
  })

  it('valor e cotação enormes não derrubam: viram mensagem', () => {
    const r = validarRecebimento({
      ...base,
      valor: { texto: '999.999.999.999,99' },
      moedaDoJob: 'USD',
      cotacaoTexto: '999.999,9999',
    })
    expect(r.ok).toBe(false)
  })

  it('com o saldo do job (baixa integral): usa o saldo; saldo zero é recusado', () => {
    expect(validarRecebimento({ ...base, valor: { saldo: 25000 }, moedaDoJob: 'BRL' })).toMatchObject({
      ok: true,
      valor: reais(25000),
    })
    expect(validarRecebimento({ ...base, valor: { saldo: 0 }, moedaDoJob: 'BRL' })).toEqual({
      ok: false,
      mensagens: [MSG_SEM_SALDO],
    })
  })

  it('valor acima do saldo é aceito (R10: a conta do saldo não deixa crédito)', () => {
    expect(validarRecebimento({ ...base, valor: { texto: '5.000' }, moedaDoJob: 'BRL' })).toMatchObject({
      ok: true,
      valor: reais(500000),
    })
  })
})

describe('baixaIntegral (R3, R4)', () => {
  const dados = { data: '2026-12-15', forma: 'Transferência/Pix', cotacaoTexto: '' }

  it('dois jobs: um recebimento por job, cada um pelo seu saldo', () => {
    const r = baixaIntegral(
      [
        { id: 'a', saldo: reais(30000) },
        { id: 'b', saldo: reais(45050) },
      ],
      dados,
    )
    expect(r).toEqual({
      ok: true,
      recebimentos: [
        {
          jobId: 'a',
          valor: reais(30000),
          data: '2026-12-15',
          forma: 'Transferência/Pix',
          cotacao: null,
          valorBrl: null,
        },
        {
          jobId: 'b',
          valor: reais(45050),
          data: '2026-12-15',
          forma: 'Transferência/Pix',
          cotacao: null,
          valorBrl: null,
        },
      ],
    })
  })

  it('pula o job de saldo zero', () => {
    const r = baixaIntegral(
      [
        { id: 'a', saldo: reais(0) },
        { id: 'b', saldo: reais(1000) },
      ],
      dados,
    )
    expect(r.ok && r.recebimentos.map((x) => x.jobId)).toEqual(['b'])
  })

  it('grupo sem saldo nenhum é recusado', () => {
    expect(baixaIntegral([{ id: 'a', saldo: reais(0) }], dados)).toEqual({
      ok: false,
      mensagens: [MSG_NADA_A_RECEBER],
    })
    expect(baixaIntegral([], dados)).toEqual({ ok: false, mensagens: [MSG_NADA_A_RECEBER] })
  })

  it('em dólar, uma cotação para todos e o valor em reais de cada um', () => {
    const r = baixaIntegral(
      [
        { id: 'a', saldo: dolares(40000) },
        { id: 'b', saldo: dolares(10001) },
      ],
      { ...dados, forma: 'Wire/Swift', cotacaoTexto: '5,2' },
    )
    expect(r.ok && r.recebimentos.map((x) => [x.valorBrl, x.cotacao])).toEqual([
      [208000, 52000],
      [52005, 52000],
    ])
  })

  it('em dólar sem cotação: uma mensagem só, não uma por job', () => {
    const r = baixaIntegral(
      [
        { id: 'a', saldo: dolares(40000) },
        { id: 'b', saldo: dolares(10000) },
      ],
      { ...dados, cotacaoTexto: '' },
    )
    expect(r).toEqual({ ok: false, mensagens: ['Informe a cotação.'] })
  })

  it('data ou forma faltando recusa o grupo todo', () => {
    expect(baixaIntegral([{ id: 'a', saldo: reais(100) }], { ...dados, data: '', forma: '' })).toEqual({
      ok: false,
      mensagens: [MSG_INFORME_A_DATA, MSG_ESCOLHA_A_FORMA],
    })
  })

  it('moedas diferentes no mesmo grupo são recusadas', () => {
    const r = baixaIntegral(
      [
        { id: 'a', saldo: reais(100) },
        { id: 'b', saldo: dolares(100) },
      ],
      dados,
    )
    expect(r.ok).toBe(false)
  })
})

describe('filtros da aba Financeiro (R2)', () => {
  it('os cinco filtros, na ordem dos botões', () => {
    expect(FILTROS_DO_RECEBER.map((f) => f.rotulo)).toEqual([
      'Antecipados',
      'A faturar',
      'A receber',
      'Vencidos',
      'Pagos',
    ])
  })

  it('antecipado sem pagamento → Antecipados', () => {
    const a = antecipado({ id: 'a' })
    expect(ids(filtrar([a], 'antecipados'))).toEqual(['a'])
    for (const f of ['a-faturar', 'a-receber', 'vencidos', 'pagos'] as const) expect(filtrar([a], f)).toEqual([])
  })

  it('PJ antecipado pago por inteiro e sem nota → A faturar (T-86), e não em Antecipados nem em Pagos', () => {
    const a = antecipado({ id: 'a', pagamentos: [reais(100000)] })
    expect(ids(filtrar([a], 'a-faturar'))).toEqual(['a'])
    expect(filtrar([a], 'antecipados')).toEqual([])
    expect(filtrar([a], 'pagos')).toEqual([])
  })

  it('PJ antecipado pago em parte e sem nota fica em A faturar e continua em Antecipados (T-86, revisão 3)', () => {
    const a = antecipado({ id: 'a', pagamentos: [reais(40000)] })
    expect(ids(filtrar([a], 'a-faturar'))).toEqual(['a'])
    expect(ids(filtrar([a], 'antecipados'))).toEqual(['a'])
    expect(indicadoresDoReceber([a], HOJE, cal).antecipadoPendente).toMatchObject({ BRL: 60000 })
  })

  it('antecipado com nota e pago em parte → Antecipados; pago por inteiro → Pagos', () => {
    const emParte = antecipado({ id: 'a', pagamentos: [reais(40000)], nota: { vencimento: null }, notaId: 'n' })
    const inteiro = antecipado({ id: 'b', pagamentos: [reais(100000)], nota: { vencimento: null }, notaId: 'n' })
    expect(ids(filtrar([emParte, inteiro], 'antecipados'))).toEqual(['a'])
    expect(ids(filtrar([emParte, inteiro], 'pagos'))).toEqual(['b'])
  })

  it('pessoa física antecipada nunca vai para A faturar: Antecipados e, pago, Pagos', () => {
    const pendente = antecipado({ id: 'a', clientePessoaFisica: true })
    const pago = antecipado({ id: 'b', clientePessoaFisica: true, pagamentos: [reais(100000)] })
    expect(ids(filtrar([pendente, pago], 'antecipados'))).toEqual(['a'])
    expect(ids(filtrar([pendente, pago], 'pagos'))).toEqual(['b'])
    expect(filtrar([pendente, pago], 'a-faturar')).toEqual([])
  })

  it('nota vencendo ontem → Vencidos; vencendo hoje → A receber', () => {
    const ontem = job({ id: 'ontem', nota: { vencimento: '2026-12-14' } })
    const hoje = job({ id: 'hoje', nota: { vencimento: '2026-12-15' } })
    expect(ids(filtrar([ontem, hoje], 'vencidos'))).toEqual(['ontem'])
    expect(ids(filtrar([ontem, hoje], 'a-receber'))).toEqual(['hoje'])
  })

  it('vencimento em feriado só fica Vencida depois do próximo dia útil (T-86 R5)', () => {
    // 25/12/2026 é sexta e feriado; o próximo dia útil é segunda, 28/12.
    const j = job({ nota: { vencimento: '2026-12-25' } })
    expect(ids(filtrar([j], 'a-receber', '2026-12-28'))).toEqual(['j1'])
    expect(ids(filtrar([j], 'vencidos', '2026-12-29'))).toEqual(['j1'])
    expect(filtrar([j], 'vencidos', '2026-12-28')).toEqual([])
  })

  it('pago por inteiro com nota → Pagos', () => {
    const j = job({ pagamentos: [reais(100000)] })
    expect(ids(filtrar([j], 'pagos'))).toEqual(['j1'])
    expect(filtrar([j], 'a-receber')).toEqual([])
  })

  it('estornar o único recebimento devolve o job à lista anterior', () => {
    // O estorno tira o recebimento de `pagamentos` (financeiro-leitura): o job volta a ter saldo.
    const pago = job({ pagamentos: [reais(100000)] })
    const estornado = job({ pagamentos: [] })
    expect(ids(filtrar([pago], 'pagos'))).toEqual(['j1'])
    expect(ids(filtrar([estornado], 'a-receber'))).toEqual(['j1'])
    expect(filtrar([estornado], 'pagos')).toEqual([])

    const adiantadoPago = antecipado({ nota: { vencimento: null }, notaId: 'n', pagamentos: [reais(100000)] })
    const adiantadoEstornado = { ...adiantadoPago, pagamentos: [] }
    expect(ids(filtrar([adiantadoPago], 'pagos'))).toEqual(['j1'])
    expect(ids(filtrar([adiantadoEstornado], 'antecipados'))).toEqual(['j1'])
  })

  it('PJ liberado sem nota → A faturar, mesmo pago', () => {
    const semNota = job({ id: 'a', nota: null, notaId: null, pagamentos: [reais(100000)] })
    expect(ids(filtrar([semNota], 'a-faturar'))).toEqual(['a'])
    expect(filtrar([semNota], 'pagos')).toEqual([])
  })

  it('job não ativo e job sem cobrança (valor zero) não entram em lista nenhuma', () => {
    const lixo = [job({ id: 'a', ativo: false }), job({ id: 'b', total: reais(0) })]
    for (const f of FILTROS_DO_RECEBER) expect(filtrar(lixo, f.codigo)).toEqual([])
  })

  it('o Pagos vem pela data do último recebimento e só os 100 mais recentes', () => {
    const muitos = Array.from({ length: LIMITE_DOS_PAGOS + 5 }, (_, i) =>
      job({
        id: `p${i}`,
        pagamentos: [reais(100000)],
        ultimoRecebimentoEm: `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`,
      }),
    )
    const lista = filtrar(muitos, 'pagos')
    expect(lista).toHaveLength(LIMITE_DOS_PAGOS)
    const datas = lista.map((j) => j.ultimoRecebimentoEm ?? '')
    expect(datas).toEqual([...datas].sort().reverse())
  })
})

describe('ordenarPagos', () => {
  it('mais recente primeiro; sem data no fim; empate mantém a ordem', () => {
    const l = [
      { id: 'a', ultimoRecebimentoEm: '2026-12-01' },
      { id: 'b', ultimoRecebimentoEm: null },
      { id: 'c', ultimoRecebimentoEm: '2026-12-10' },
      { id: 'd', ultimoRecebimentoEm: '2026-12-01' },
    ]
    expect(ids(ordenarPagos(l))).toEqual(['c', 'a', 'd', 'b'])
    expect(ids(ordenarPagos(l, 2))).toEqual(['c', 'a'])
  })
})

describe('grupos de A receber e Vencidos (R2)', () => {
  it('agrupa por cliente + nota, soma o saldo por moeda e ordena pelo vencimento', () => {
    const j = (id: string, notaId: string | null, vencimento: string | null, resto: Partial<JobDoReceber> = {}) =>
      job({ id, notaId, nota: vencimento ? { vencimento } : null, ...resto })
    const grupos = gruposDoReceber(
      [
        j('a', 'n2', '2026-12-30'),
        j('b', 'n1', '2026-12-18', { pagamentos: [reais(40000)] }),
        j('c', 'n1', '2026-12-18'),
        j('d', 'n3', '2026-12-18', { clienteId: 'c2' }),
      ],
      cal,
    )
    expect(grupos.map((g) => [g.clienteId, g.notaId, ids(g.jobs)])).toEqual([
      ['c1', 'n1', ['b', 'c']],
      ['c2', 'n3', ['d']],
      ['c1', 'n2', ['a']],
    ])
    expect(grupos[0].saldos).toMatchObject({ BRL: 160000 })
    expect(grupos[0].vencimento).toBe('2026-12-18')
  })

  it('job sem nota (pessoa física) fica sozinho e leva o saldo e o vencimento da liberação', () => {
    const pf = job({
      id: 'pf',
      notaId: null,
      nota: null,
      clientePessoaFisica: true,
      liberadoEm: '2026-12-01',
      condicao: { modo: 'nota', dias: 10, foraOMes: false },
    })
    const [g] = gruposDoReceber([pf], cal)
    expect(g.notaId).toBeNull()
    expect(g.vencimento).toBe('2026-12-11')
    expect(g.jobs[0].saldo).toEqual(reais(100000))
  })
})

describe('indicadoresDoReceber (R2)', () => {
  it('somas por moeda e destaque só quando há vencido', () => {
    const jobs = [
      antecipado({ id: 'a1', total: reais(30000) }),
      antecipado({
        id: 'a2',
        total: dolares(5000),
        pagamentos: [dolares(2000)],
        nota: { vencimento: null },
        notaId: 'x',
      }),
      job({ id: 'f', nota: null, notaId: null, total: reais(70000) }),
      job({ id: 'r', nota: { vencimento: '2026-12-20' }, pagamentos: [reais(10000)] }),
      job({ id: 'v1', nota: { vencimento: '2026-12-10' }, total: dolares(80000) }),
      job({ id: 'v2', nota: { vencimento: '2026-12-10' }, total: reais(5000) }),
      job({ id: 'p', pagamentos: [reais(100000)] }),
      job({ id: 'fora', ativo: false }),
    ]
    const ind = indicadoresDoReceber(jobs, HOJE, cal)
    expect(ind.antecipadoPendente).toMatchObject({ BRL: 30000, USD: 3000 })
    expect(ind.aFaturar).toMatchObject({ BRL: 70000, USD: 0 })
    expect(ind.aReceber).toMatchObject({ BRL: 90000, USD: 0 })
    expect(ind.vencido).toMatchObject({ BRL: 5000, USD: 80000 })
    expect(ind.haVencido).toBe(true)
  })

  it('sem vencido não há destaque', () => {
    const ind = indicadoresDoReceber([job({ nota: { vencimento: '2026-12-20' } })], HOJE, cal)
    expect(ind.haVencido).toBe(false)
    expect(ind.vencido).toMatchObject({ BRL: 0, USD: 0 })
  })

  it('A faturar soma o valor do job, não o saldo (T-86 R4)', () => {
    const a = antecipado({ pagamentos: [reais(40000)] })
    expect(indicadoresDoReceber([a], HOJE, cal).aFaturar).toMatchObject({ BRL: 100000 })
  })
})

describe('avisoNoRecebimento (R7)', () => {
  const base = {
    modo: 'antecipado',
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    notaEmitida: false,
    jaTemAviso: false,
    valorZero: false,
  } as const

  it('PJ antecipado com nota fiscal sem nota emitida → "Pagamento recebido: emitir nota fiscal"', () => {
    expect(avisoNoRecebimento(base)).toBe('Pagamento recebido: emitir nota fiscal')
  })
  it('com invoice → "emitir invoice"', () => {
    expect(avisoNoRecebimento({ ...base, documentoFiscal: 'invoice' })).toBe('Pagamento recebido: emitir invoice')
  })
  it('pessoa física, "sem emissão" e nota já emitida → sem aviso', () => {
    expect(avisoNoRecebimento({ ...base, clientePessoaFisica: true })).toBeNull()
    expect(avisoNoRecebimento({ ...base, documentoFiscal: 'sem' })).toBeNull()
    expect(avisoNoRecebimento({ ...base, notaEmitida: true })).toBeNull()
  })
  it('job que já tem aviso "faturar" → sem aviso (segunda parcela, ou estorno e novo pagamento)', () => {
    expect(avisoNoRecebimento({ ...base, jaTemAviso: true })).toBeNull()
    expect(avisoNoRecebimento({ ...base, documentoFiscal: 'invoice', jaTemAviso: true })).toBeNull()
  })
  it('job de valor zero → sem aviso (não há nota a emitir)', () => {
    expect(avisoNoRecebimento({ ...base, valorZero: true })).toBeNull()
  })
  it('cliente fora do adiantado → sem aviso (o dele sai na liberação)', () => {
    expect(avisoNoRecebimento({ ...base, modo: 'nota' })).toBeNull()
    expect(avisoNoRecebimento({ ...base, modo: 'mensal' })).toBeNull()
  })
})

describe('montarJobFinanceiroSeguro (R8)', () => {
  const { pagamentos: _p, ...semPagamentos } = job()
  const linha = (valor: string, moeda: string, estornado_em: string | null = null) => ({
    id: `r-${valor}-${moeda}`,
    valor,
    moeda,
    estornado_em,
  })
  const montar = (moeda: Moeda, recebimentos: ReturnType<typeof linha>[]) =>
    montarJobFinanceiroSeguro({ ...semPagamentos, total: { centavos: 100000, moeda }, recebimentos })

  it('monta o job com os recebimentos em vigor, na moeda dele', () => {
    const r = montar('BRL', [linha('400.00', 'BRL'), linha('999.00', 'BRL', '2026-12-10T12:00:00Z')])
    expect('ok' in r && r.ok.pagamentos).toEqual([reais(40000)])
  })

  it('recebimento em reais num job em dólar: erro só desse job', () => {
    const ruim = montar('USD', [linha('400.00', 'BRL')])
    const bom = montar('USD', [linha('400.00', 'USD')])
    expect(ruim).toEqual({ erro: 'Há recebimento em moeda diferente da do job.' })
    expect('ok' in bom).toBe(true)
  })

  it('o mesmo recebimento estornado em outra moeda não é erro', () => {
    expect('ok' in montar('USD', [linha('400.00', 'BRL', '2026-12-10T12:00:00Z')])).toBe(true)
  })

  it('moeda desconhecida ou valor vazio viram erro do job, sem lançar', () => {
    expect(montar('BRL', [linha('1.00', 'XYZ')])).toEqual({ erro: MSG_RECEBIMENTO_COM_ERRO })
    expect(montar('BRL', [{ id: 'x', valor: '', moeda: 'BRL', estornado_em: null }])).toEqual({
      erro: MSG_RECEBIMENTO_COM_ERRO,
    })
  })

  it('o job montado entra nas listas como qualquer outro', () => {
    const r = montar('BRL', [linha('1000.00', 'BRL')])
    if (!('ok' in r)) throw new Error('deveria montar')
    const pronto: JobFinanceiro = r.ok
    expect(
      ids(filtrar([{ ...pronto, id: 'j', clienteId: 'c', notaId: 'n', ultimoRecebimentoEm: null }], 'pagos')),
    ).toEqual(['j'])
  })
})

describe('montarJobDoReceber e separarJobsDoReceber (R8)', () => {
  const { pagamentos: _p, ultimoRecebimentoEm: _u, ...base } = job()
  const linha = (valor: string, moeda: string, data: string, estornado_em: string | null = null) => ({
    id: `r-${valor}-${data}`,
    valor,
    moeda,
    data,
    estornado_em,
  })
  const entrada = (id: string, recebimentos: ReturnType<typeof linha>[], moeda: Moeda = 'BRL') => ({
    ...base,
    id,
    total: { centavos: 100000, moeda },
    recebimentos,
  })

  it('o recebido é do job: o pagamento ligado a uma nota estornada continua valendo para o job com nota nova', () => {
    // A nota nova (n2) não tem pagamento ligado a ela; os R$ 400 foram pagos quando a nota era a n1 (estornada).
    const r = montarJobDoReceber({
      ...entrada('j1', [
        linha('400.00', 'BRL', '2026-12-03'),
        linha('50.00', 'BRL', '2026-12-04', '2026-12-05T00:00:00Z'),
      ]),
      notaId: 'n2',
    })
    if (!('ok' in r)) throw new Error('deveria montar')
    expect(r.ok.pagamentos).toEqual([reais(40000)])
    expect(r.ok.notaId).toBe('n2')
    expect(r.ok.ultimoRecebimentoEm).toBe('2026-12-03')
  })

  it('separa em lote: o job com recebimento em outra moeda sai das listas e fica à parte, com o erro', () => {
    const { jobs, comErro } = separarJobsDoReceber([
      entrada('bom', [linha('1000.00', 'BRL', '2026-12-03')]),
      entrada('ruim', [linha('400.00', 'BRL', '2026-12-03')], 'USD'),
      entrada('vazio', []),
    ])
    expect(jobs.map((j) => j.id)).toEqual(['bom', 'vazio'])
    expect(comErro).toEqual([{ id: 'ruim', erro: 'Há recebimento em moeda diferente da do job.' }])
    expect(filtrarFinanceiroCliente(jobs, 'pagos', HOJE, cal).map((j) => j.id)).toEqual(['bom'])
  })
})

describe('condicaoDoJob', () => {
  const cadastro = new Map([
    ['d30', { modo: 'nota', dias: 30, foraOMes: false }],
    ['mes', { modo: 'mensal', dias: null, foraOMes: true }],
  ] as const)
  it('modo e "fora o mês" do cadastro; os dias do job vencem os do cadastro', () => {
    expect(condicaoDoJob('d30', null, cadastro)).toEqual({ modo: 'nota', dias: 30, foraOMes: false })
    expect(condicaoDoJob('mes', 15, cadastro)).toEqual({ modo: 'mensal', dias: 15, foraOMes: true })
  })
  it('sem cadastro da condição: "nota", sem dias', () => {
    expect(condicaoDoJob(null, null, cadastro)).toEqual({ modo: 'nota', dias: null, foraOMes: false })
    expect(condicaoDoJob('x', 10, cadastro)).toEqual({ modo: 'nota', dias: 10, foraOMes: false })
  })
})

describe('dataDoUltimoRecebimento', () => {
  it('a data mais recente entre os recebimentos em vigor', () => {
    expect(
      dataDoUltimoRecebimento([
        { data: '2026-12-01', estornado_em: null },
        { data: '2026-12-09', estornado_em: '2026-12-10T10:00:00Z' },
        { data: '2026-12-05', estornado_em: null },
      ]),
    ).toBe('2026-12-05')
  })
  it('sem recebimento em vigor, nulo', () => {
    expect(dataDoUltimoRecebimento([])).toBeNull()
    expect(dataDoUltimoRecebimento([{ data: '2026-12-01', estornado_em: '2026-12-02T00:00:00Z' }])).toBeNull()
  })
})
