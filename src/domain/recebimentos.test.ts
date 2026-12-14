import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import type { Valor } from './dinheiro'
import { type CondicaoCobranca, type JobFinanceiro, semEmissaoDeNota } from './financeiro'
import {
  avisoNoRecebimento,
  baixaIntegral,
  baixaQuitaPrimeiroOVencido,
  condicaoDoJob,
  dataDoUltimoRecebimento,
  FILTROS_DO_RECEBER,
  type FiltroDoReceber,
  filtrarFinanceiroCliente,
  gruposDoReceber,
  indicadoresDoReceber,
  type JobDoReceber,
  LIMITE_DOS_PAGOS,
  linhasAReceber,
  MSG_DATA_MUITO_ANTIGA,
  MSG_DATA_NO_FUTURO,
  MSG_ESCOLHA_A_FORMA,
  MSG_INFORME_A_DATA,
  MSG_INFORME_O_VALOR,
  MSG_NADA_A_RECEBER,
  MSG_RECEBIMENTO_COM_ERRO,
  MSG_SEM_SALDO,
  MSG_VALOR_MAIOR_QUE_ZERO,
  montarJobDoReceber,
  montarJobFinanceiroSeguro,
  ordenarPagos,
  type PagoParaLer,
  PERFIS_DO_RECEBIMENTO,
  pagosQueFicamDeFora,
  podeRegistrarRecebimento,
  semNotaAPedirNaLeitura,
  separarJobsDoReceber,
  textoDaParcelaDaLinha,
  validarRecebimento,
} from './recebimentos'

const cal = criarCalendario()
const HOJE = '2026-12-15' // terça-feira

const reais = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })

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
  const base = { data: '2026-12-15', forma: 'transferencia_pix', hoje: HOJE }

  it('"1.234,56" vale 123456 centavos em reais, sem cotação nem valor em reais à parte', () => {
    const r = validarRecebimento({ ...base, valor: { texto: '1.234,56' } })
    expect(r).toEqual({ ok: true, valor: reais(123456), data: '2026-12-15', forma: 'transferencia_pix' })
    expect(r).not.toHaveProperty('cotacao')
    expect(r).not.toHaveProperty('valorBrl')
  })

  it('valor vazio, zero e negativo são recusados', () => {
    const r = (texto: string) => validarRecebimento({ ...base, valor: { texto } })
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
      expect(validarRecebimento({ ...base, data, valor: { texto: '10' } })).toEqual({
        ok: false,
        mensagens: [MSG_INFORME_A_DATA],
      })
    expect(validarRecebimento({ ...base, forma: '  ', valor: { texto: '10' } })).toEqual({
      ok: false,
      mensagens: [MSG_ESCOLHA_A_FORMA],
    })
  })

  it('traz todas as mensagens de uma vez, na ordem da janela', () => {
    expect(validarRecebimento({ valor: { texto: '' }, data: '', forma: '', hoje: HOJE })).toEqual({
      ok: false,
      mensagens: [MSG_INFORME_O_VALOR, MSG_INFORME_A_DATA, MSG_ESCOLHA_A_FORMA],
    })
  })

  it('data depois de hoje é recusada, com a frase do banco; hoje e dias passados valem (P-22)', () => {
    const r = (data: string) => validarRecebimento({ ...base, data, valor: { texto: '10' } })
    expect(r('2026-12-16')).toEqual({ ok: false, mensagens: [MSG_DATA_NO_FUTURO] })
    expect(r('2062-12-15')).toEqual({ ok: false, mensagens: [MSG_DATA_NO_FUTURO] })
    expect(MSG_DATA_NO_FUTURO).toBe('A data do pagamento não pode ser no futuro.')
    expect(r('2026-12-15')).toMatchObject({ ok: true })
    expect(r('2026-12-01')).toMatchObject({ ok: true })
  })

  it('ano digitado errado é recusado: antes de 2020 (inclui 0026 e 1926); 2020 em diante vale', () => {
    const r = (data: string) => validarRecebimento({ ...base, data, valor: { texto: '10' } })
    for (const data of ['0026-12-01', '1926-12-01', '2002-05-10', '2019-12-31'])
      expect(r(data)).not.toMatchObject({ ok: true })
    expect(r('2019-12-31')).toEqual({ ok: false, mensagens: [MSG_DATA_MUITO_ANTIGA] })
    expect(r('2020-01-01')).toMatchObject({ ok: true })
  })

  it('R$ 0,01 vale (o menor valor possível)', () => {
    expect(validarRecebimento({ ...base, valor: { texto: '0,01' } })).toMatchObject({ ok: true, valor: reais(1) })
  })

  it('com o saldo do job (baixa integral): usa o saldo; saldo zero é recusado', () => {
    expect(validarRecebimento({ ...base, valor: { saldo: 25000 } })).toMatchObject({
      ok: true,
      valor: reais(25000),
    })
    expect(validarRecebimento({ ...base, valor: { saldo: 0 } })).toEqual({
      ok: false,
      mensagens: [MSG_SEM_SALDO],
    })
  })

  it('valor acima do saldo é aceito (R10: a conta do saldo não deixa crédito)', () => {
    expect(validarRecebimento({ ...base, valor: { texto: '5.000' } })).toMatchObject({
      ok: true,
      valor: reais(500000),
    })
  })
})

describe('baixaIntegral (R3, R4)', () => {
  const dados = { data: '2026-12-15', forma: 'transferencia_pix', hoje: HOJE }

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
        { jobId: 'a', valor: reais(30000), data: '2026-12-15', forma: 'transferencia_pix' },
        { jobId: 'b', valor: reais(45050), data: '2026-12-15', forma: 'transferencia_pix' },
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

  it('data ou forma faltando recusa o grupo todo', () => {
    expect(baixaIntegral([{ id: 'a', saldo: reais(100) }], { ...dados, data: '', forma: '' })).toEqual({
      ok: false,
      mensagens: [MSG_INFORME_A_DATA, MSG_ESCOLHA_A_FORMA],
    })
  })

  it('data depois de hoje recusa o grupo todo, com a frase do banco (P-22)', () => {
    expect(baixaIntegral([{ id: 'a', saldo: reais(100) }], { ...dados, data: '2026-12-16' })).toEqual({
      ok: false,
      mensagens: [MSG_DATA_NO_FUTURO],
    })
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
    expect(indicadoresDoReceber([a], HOJE, cal).antecipadoPendente).toBe(60000)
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
  it('agrupa por cliente + nota, soma o saldo e ordena pelo vencimento', () => {
    const j = (id: string, notaId: string | null, vencimento: string | null, resto: Partial<JobDoReceber> = {}) =>
      job({ id, notaId, nota: vencimento ? { vencimento } : null, ...resto })
    const grupos = gruposDoReceber(
      [
        j('a', 'n2', '2026-12-30'),
        j('b', 'n1', '2026-12-18', { pagamentos: [reais(40000)] }),
        j('c', 'n1', '2026-12-18'),
        j('d', 'n3', '2026-12-18', { clienteId: 'c2' }),
      ],
      'a-receber',
      HOJE,
      cal,
    )
    expect(grupos.map((g) => [g.clienteId, g.notaId, ids(g.jobs)])).toEqual([
      ['c1', 'n1', ['b', 'c']],
      ['c2', 'n3', ['d']],
      ['c1', 'n2', ['a']],
    ])
    expect(grupos[0].saldoTotal).toBe(160000)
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
    const [g] = gruposDoReceber([pf], 'vencidos', HOJE, cal)
    expect(g.notaId).toBeNull()
    expect(g.vencimento).toBe('2026-12-11')
    expect(g.jobs[0].saldo).toEqual(reais(100000))
    expect(g.jobs[0].parcelaNumero).toBeNull()
  })

  describe('job em parcelas (T-83 B3)', () => {
    const d3060 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60] }
    /** "30/60" de R$ 3.000,00 liberado em 05/11/2026: vence 07/12/2026 e 04/01/2027. */
    const emParcelas = (resto: Partial<JobDoReceber> = {}) =>
      job({ id: 'p', total: reais(300000), condicao: d3060, liberadoEm: '2026-11-05', ...resto })
    const porParcela = {
      notaId: 'n2',
      nota: { vencimento: '2027-01-08' },
      notas: [
        { id: 'n1', parcelaNumero: 1, emissao: '2026-11-06', vencimento: null },
        { id: 'n2', parcelaNumero: 2, emissao: '2026-11-07', vencimento: '2027-01-08' },
      ],
    }

    const grupos = (j: JobDoReceber, filtro: 'a-receber' | 'vencidos') =>
      gruposDoReceber([j], filtro, HOJE, cal).map((g) => [
        g.notaId,
        g.vencimento,
        g.saldoTotal,
        g.jobs[0].parcelaNumero,
      ])

    it('uma nota por parcela: uma linha por nota com o saldo e o vencimento da parcela, na lista dela (P-14)', () => {
      const j = emParcelas({ ...porParcela, pagamentos: [reais(100000)] })
      expect(grupos(j, 'vencidos')).toEqual([['n1', '2026-12-07', 50000, 1]])
      expect(grupos(j, 'a-receber')).toEqual([['n2', '2027-01-08', 150000, 2]])
    })
    it('parcela já paga não aparece; o pago abate as parcelas na ordem (P-12)', () => {
      const j = emParcelas({ ...porParcela, pagamentos: [reais(200000)] })
      expect(grupos(j, 'vencidos')).toEqual([])
      expect(grupos(j, 'a-receber')).toEqual([['n2', '2027-01-08', 100000, 2]])
    })
    it('"Dar baixa" no grupo da nota de uma parcela paga só o que falta dela', () => {
      const [g1] = gruposDoReceber([emParcelas({ ...porParcela, pagamentos: [reais(100000)] })], 'vencidos', HOJE, cal)
      expect(baixaIntegral(g1.jobs, { data: '2026-12-15', forma: 'transferencia_pix', hoje: HOJE })).toEqual({
        ok: true,
        recebimentos: [{ jobId: 'p', valor: reais(50000), data: '2026-12-15', forma: 'transferencia_pix' }],
      })
    })
    it('nota única: o job inteiro numa linha, com o saldo do job e o vencimento da próxima parcela em aberto', () => {
      const unica = emParcelas({
        notaId: 'nU',
        nota: { vencimento: '2027-01-04' },
        notas: [{ id: 'nU', parcelaNumero: null, emissao: '2026-11-06', vencimento: '2027-01-04' }],
        pagamentos: [reais(150000)],
      })
      expect(grupos(unica, 'a-receber')).toEqual([['nU', '2027-01-04', 150000, null]])
      expect(grupos(unica, 'vencidos')).toEqual([])
    })
    it('nota só da 1ª parcela, a 2ª ainda sem nota: a 1ª é cobrada em Vencidos, a 2ª fica em A faturar (P-11)', () => {
      const so1 = emParcelas({
        notaId: 'n1',
        nota: { vencimento: null },
        notas: [{ id: 'n1', parcelaNumero: 1, emissao: '2026-11-06', vencimento: null }],
      })
      expect(ids(filtrar([so1], 'vencidos'))).toEqual(['p'])
      expect(ids(filtrar([so1], 'a-faturar'))).toEqual(['p'])
      expect(ids(filtrar([so1], 'a-receber'))).toEqual([])
      expect(grupos(so1, 'vencidos')).toEqual([['n1', '2026-12-07', 150000, 1]])
      const ind = indicadoresDoReceber([so1], HOJE, cal)
      expect([ind.vencido, ind.aFaturar, ind.aReceber, ind.haVencido]).toEqual([150000, 150000, 0, true])
      // Com a 1ª a vencer, ela fica em A receber (e a 2ª continua em A faturar).
      expect(grupos(so1, 'a-receber')).toEqual([])
      expect(ids(filtrar([so1], 'a-receber', '2026-12-07'))).toEqual(['p'])
      // Paga a 1ª: nada mais a receber, só a faturar.
      const pago = { ...so1, pagamentos: [reais(150000)] }
      expect(linhasAReceber(pago, HOJE, cal)).toEqual([])
      expect(indicadoresDoReceber([pago], HOJE, cal).aFaturar).toBe(150000)
    })
    it('nota única em "30/60/90" de R$ 4.500,00 com só a 1ª vencida: Vencidos e o total vencido são R$ 1.500,00', () => {
      const d306090 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] }
      const j = emParcelas({
        total: reais(450000),
        condicao: d306090,
        notaId: 'nU',
        nota: { vencimento: '2027-02-03' },
        notas: [{ id: 'nU', parcelaNumero: null, emissao: '2026-11-06', vencimento: '2027-02-03' }],
      })
      // Vencimentos: 07/12/2026 (vencida), 04/01 e 03/02/2027 (a vencer).
      expect(grupos(j, 'vencidos')).toEqual([['nU', '2026-12-07', 150000, null]])
      expect(grupos(j, 'a-receber')).toEqual([['nU', '2027-01-04', 300000, null]])
      const ind = indicadoresDoReceber([j], HOJE, cal)
      expect([ind.vencido, ind.aReceber]).toEqual([150000, 300000])
      // "Dar baixa" em Vencidos oferece só a parcela vencida.
      const [g] = gruposDoReceber([j], 'vencidos', HOJE, cal)
      const baixa = baixaIntegral(g.jobs, { data: HOJE, forma: 'transferencia_pix', hoje: HOJE })
      expect(baixa.ok && baixa.recebimentos.map((r) => r.valor)).toEqual([reais(150000)])
      // Pago em parte: o que sobra da 1ª continua vencido.
      expect(grupos({ ...j, pagamentos: [reais(100000)] }, 'vencidos')).toEqual([['nU', '2026-12-07', 50000, null]])
    })
    it('empresa "sem emissão" em "30/60": a parcela vencida em Vencidos, a outra em A receber', () => {
      const sem = emParcelas({ documentoFiscal: 'sem', notaId: null, nota: null, notas: [] })
      expect(grupos(sem, 'vencidos')).toEqual([[null, '2026-12-07', 150000, null]])
      expect(grupos(sem, 'a-receber')).toEqual([[null, '2027-01-04', 150000, null]])
      expect(linhasAReceber({ ...sem, liberadoEm: null }, HOJE, cal)).toEqual([])
    })
    it('parcela única continua com uma linha só, o saldo do job, na lista da situação', () => {
      const unicaParcela = job({ nota: { vencimento: '2026-12-10' }, pagamentos: [reais(30000)] })
      expect(linhasAReceber(unicaParcela, HOJE, cal)).toEqual([
        { filtro: 'vencidos', notaId: 'n1', parcelaNumero: null, vencimento: '2026-12-10', saldo: 70000 },
      ])
    })
    it('Vencidos: o job com a 1ª parcela vencida e sem pagamento', () => {
      const j = emParcelas(porParcela)
      expect(ids(filtrar([j], 'vencidos'))).toEqual(['p'])
      expect(ids(filtrar([{ ...j, pagamentos: [reais(150000)] }], 'a-receber'))).toEqual(['p'])
    })
  })
})

describe('avisos da tela do job em parcelas (revisão da T-83 B3)', () => {
  const d3060 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60] }
  /** "30/60" de R$ 3.000,00, nota única, liberado em 05/11/2026: a 1ª venceu em 07/12, a 2ª vence em 04/01/2027. */
  const unica = (resto: Partial<JobDoReceber> = {}) =>
    job({
      id: 'p',
      total: reais(300000),
      condicao: d3060,
      liberadoEm: '2026-11-05',
      notaId: 'nU',
      nota: { vencimento: '2027-01-04' },
      notas: [{ id: 'nU', parcelaNumero: null, emissao: '2026-11-06', vencimento: '2027-01-04' }],
      ...resto,
    })

  it('"Dar baixa" em A receber avisa que quita primeiro a parcela vencida do mesmo job', () => {
    expect(baixaQuitaPrimeiroOVencido([unica()], 'a-receber', HOJE, cal)).toBe(true)
  })
  it('sem parcela vencida, ou em Vencidos, não há o que avisar', () => {
    expect(baixaQuitaPrimeiroOVencido([unica()], 'vencidos', HOJE, cal)).toBe(false)
    expect(baixaQuitaPrimeiroOVencido([unica()], 'a-receber', '2026-12-07', cal)).toBe(false)
    expect(baixaQuitaPrimeiroOVencido([job()], 'a-receber', HOJE, cal)).toBe(false)
    // paga a 1ª, a que sobra é só a vencer
    expect(baixaQuitaPrimeiroOVencido([unica({ pagamentos: [reais(150000)] })], 'a-receber', HOJE, cal)).toBe(false)
  })

  it('a linha mostra a parcela em aberto e o vencimento dela: "1ª de 2 · vence 07/12" e "2ª de 2 · vence 04/01"', () => {
    const j = unica()
    expect(textoDaParcelaDaLinha(j, { filtro: 'vencidos', parcelaNumero: null }, HOJE, cal)).toBe(
      '1ª de 2 · vence 07/12',
    )
    expect(textoDaParcelaDaLinha(j, { filtro: 'a-receber', parcelaNumero: null }, HOJE, cal)).toBe(
      '2ª de 2 · vence 04/01',
    )
  })
  it('depois do pagamento da 1ª a linha passa a "2ª de 2"; nota por parcela mostra a parcela da própria nota', () => {
    const pago = unica({ pagamentos: [reais(150000)] })
    expect(textoDaParcelaDaLinha(pago, { filtro: 'a-receber', parcelaNumero: null }, HOJE, cal)).toBe(
      '2ª de 2 · vence 04/01',
    )
    const porParcela = unica({
      notas: [
        { id: 'n1', parcelaNumero: 1, emissao: '2026-11-06', vencimento: null },
        { id: 'n2', parcelaNumero: 2, emissao: '2026-11-07', vencimento: '2027-01-08' },
      ],
    })
    expect(textoDaParcelaDaLinha(porParcela, { filtro: 'a-receber', parcelaNumero: 2 }, HOJE, cal)).toBe(
      '2ª de 2 · vence 08/01',
    )
  })
  it('parcela única e job sem linha na lista não têm texto', () => {
    expect(textoDaParcelaDaLinha(job(), { filtro: 'a-receber', parcelaNumero: null }, HOJE, cal)).toBeNull()
    const pago = unica({ pagamentos: [reais(300000)] })
    expect(textoDaParcelaDaLinha(pago, { filtro: 'vencidos', parcelaNumero: null }, HOJE, cal)).toBeNull()
  })
})

describe('semNotaAPedirNaLeitura (P-47: só dispensa a leitura completa quando é certo)', () => {
  it('sem emissão de nota (pessoa física, "sem emissão"): nada a pedir, com ou sem nota', () => {
    expect(semNotaAPedirNaLeitura({ semEmissao: true, notasEmVigor: [] })).toBe(true)
  })
  it('nota única em vigor cobre o job inteiro, inclusive o 30/60/90', () => {
    expect(semNotaAPedirNaLeitura({ semEmissao: false, notasEmVigor: [{ parcelaId: null }] })).toBe(true)
  })
  it('sem nota em vigor (nunca teve ou só tinha nota estornada): o job ainda pede nota', () => {
    expect(semNotaAPedirNaLeitura({ semEmissao: false, notasEmVigor: [] })).toBe(false)
  })
  it('só notas por parcela: não dá para saber se cobrem todas, então o job é lido por inteiro', () => {
    expect(semNotaAPedirNaLeitura({ semEmissao: false, notasEmVigor: [{ parcelaId: 'p1' }] })).toBe(false)
    expect(
      semNotaAPedirNaLeitura({ semEmissao: false, notasEmVigor: [{ parcelaId: 'p1' }, { parcelaId: 'p2' }] }),
    ).toBe(false)
  })
  it('um job quitado e antigo que ainda pede nota nunca fica de fora, mesmo com mais de 100 pagos', () => {
    const quitado = (id: string, ultima: string, notasEmVigor: { parcelaId: string | null }[]): PagoParaLer => ({
      id,
      totalCentavos: 1000,
      recebidoCentavos: 1000,
      ultimoRecebimentoEm: ultima as PagoParaLer['ultimoRecebimentoEm'],
      semNotaAPedir: semNotaAPedirNaLeitura({ semEmissao: false, notasEmVigor }),
    })
    const recentes = Array.from({ length: LIMITE_DOS_PAGOS }, (_, i) =>
      quitado(`r${i}`, '2026-12-01', [{ parcelaId: null }]),
    )
    const antigos = [
      quitado('estornada', '2020-01-01', []),
      quitado('so-1a-parcela', '2020-01-02', [{ parcelaId: 'p1' }]),
      quitado('resolvido', '2020-01-03', [{ parcelaId: null }]),
    ]
    expect([...pagosQueFicamDeFora([...recentes, ...antigos])]).toEqual(['resolvido'])
  })
})

describe('pagosQueFicamDeFora (P-47: ler só o necessário de "Pagos")', () => {
  const pago = (id: string, ultima: string | null, resto: Partial<PagoParaLer> = {}): PagoParaLer => ({
    id,
    totalCentavos: 1000,
    recebidoCentavos: 1000,
    ultimoRecebimentoEm: ultima,
    semNotaAPedir: true,
    ...resto,
  })

  it('fora ficam os quitados depois dos mais recentes (o limite), e só eles', () => {
    const jobs = [pago('a', '2026-01-01'), pago('b', '2026-03-01'), pago('c', '2026-02-01'), pago('d', '2026-04-01')]
    expect([...pagosQueFicamDeFora(jobs, 2)].sort()).toEqual(['a', 'c'])
    expect(pagosQueFicamDeFora(jobs).size).toBe(0)
    expect(LIMITE_DOS_PAGOS).toBe(100)
  })
  it('job com saldo, sem pagamento, ou que ainda pede nota é sempre lido', () => {
    const jobs = [
      pago('antigo', '2020-01-01'),
      pago('saldo', '2020-01-01', { recebidoCentavos: 400 }),
      pago('pede-nota', '2020-01-01', { semNotaAPedir: false }),
      pago('sem-data', null),
      pago('zero', '2020-01-01', { totalCentavos: 0, recebidoCentavos: 0 }),
      pago('recente', '2026-12-01'),
    ]
    expect([...pagosQueFicamDeFora(jobs, 1)]).toEqual(['antigo'])
  })
  it('pagou a mais também é quitado', () => {
    expect([
      ...pagosQueFicamDeFora([pago('a', '2026-01-01', { recebidoCentavos: 5000 }), pago('b', '2026-02-01')], 1),
    ]).toEqual(['a'])
  })
})

describe('indicadoresDoReceber (R2)', () => {
  it('somas em reais e destaque só quando há vencido', () => {
    const jobs = [
      antecipado({ id: 'a1', total: reais(30000) }),
      antecipado({
        id: 'a2',
        total: reais(5000),
        pagamentos: [reais(2000)],
        nota: { vencimento: null },
        notaId: 'x',
      }),
      job({ id: 'f', nota: null, notaId: null, total: reais(70000) }),
      job({ id: 'r', nota: { vencimento: '2026-12-20' }, pagamentos: [reais(10000)] }),
      job({ id: 'v1', nota: { vencimento: '2026-12-10' }, total: reais(80000) }),
      job({ id: 'v2', nota: { vencimento: '2026-12-10' }, total: reais(5000) }),
      job({ id: 'p', pagamentos: [reais(100000)] }),
      job({ id: 'fora', ativo: false }),
    ]
    const ind = indicadoresDoReceber(jobs, HOJE, cal)
    expect(ind.antecipadoPendente).toBe(33000)
    expect(ind.aFaturar).toBe(70000)
    expect(ind.aReceber).toBe(90000)
    expect(ind.vencido).toBe(85000)
    expect(ind.haVencido).toBe(true)
  })

  it('sem vencido não há destaque', () => {
    const ind = indicadoresDoReceber([job({ nota: { vencimento: '2026-12-20' } })], HOJE, cal)
    expect(ind.haVencido).toBe(false)
    expect(ind.vencido).toBe(0)
  })

  it('A faturar soma o valor do job, não o saldo (T-86 R4)', () => {
    const a = antecipado({ pagamentos: [reais(40000)] })
    expect(indicadoresDoReceber([a], HOJE, cal).aFaturar).toBe(100000)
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
  const montar = (recebimentos: ReturnType<typeof linha>[]) =>
    montarJobFinanceiroSeguro({ ...semPagamentos, recebimentos })

  it('monta o job com os recebimentos em vigor, em reais', () => {
    const r = montar([linha('400.00', 'BRL'), linha('999.00', 'BRL', '2026-12-10T12:00:00Z')])
    expect('ok' in r && r.ok.pagamentos).toEqual([reais(40000)])
  })

  it('recebimento fora do real: erro só desse job, sem lançar', () => {
    expect(montar([linha('400.00', 'USD')])).toEqual({ erro: MSG_RECEBIMENTO_COM_ERRO })
    expect('ok' in montar([linha('400.00', 'BRL')])).toBe(true)
  })

  it('o mesmo recebimento estornado em outra moeda não é erro', () => {
    expect('ok' in montar([linha('400.00', 'USD', '2026-12-10T12:00:00Z')])).toBe(true)
  })

  it('moeda desconhecida ou valor vazio viram erro do job, sem lançar', () => {
    expect(montar([linha('1.00', 'XYZ')])).toEqual({ erro: MSG_RECEBIMENTO_COM_ERRO })
    expect(montar([{ id: 'x', valor: '', moeda: 'BRL', estornado_em: null }])).toEqual({
      erro: MSG_RECEBIMENTO_COM_ERRO,
    })
  })

  it('o job montado entra nas listas como qualquer outro', () => {
    const r = montar([linha('1000.00', 'BRL')])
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
  const entrada = (id: string, recebimentos: ReturnType<typeof linha>[]) => ({ ...base, id, recebimentos })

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

  it('separa em lote: o job com recebimento fora do real sai das listas e fica à parte, com o erro', () => {
    const { jobs, comErro } = separarJobsDoReceber([
      entrada('bom', [linha('1000.00', 'BRL', '2026-12-03')]),
      entrada('ruim', [linha('400.00', 'USD', '2026-12-03')]),
      entrada('vazio', []),
    ])
    expect(jobs.map((j) => j.id)).toEqual(['bom', 'vazio'])
    expect(comErro).toEqual([{ id: 'ruim', erro: MSG_RECEBIMENTO_COM_ERRO }])
    expect(filtrarFinanceiroCliente(jobs, 'pagos', HOJE, cal).map((j) => j.id)).toEqual(['bom'])
  })
})

describe('condicaoDoJob', () => {
  const cadastro = new Map([
    ['d30', { modo: 'nota', dias: 30, foraOMes: false }],
    ['mes', { modo: 'mensal', dias: null, foraOMes: true }],
    ['d3060', { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60] }],
  ] as const)
  it('modo e "fora o mês" do cadastro; os dias do job vencem os do cadastro', () => {
    expect(condicaoDoJob('d30', null, cadastro)).toEqual({
      modo: 'nota',
      dias: 30,
      foraOMes: false,
      parcelasDias: null,
    })
    expect(condicaoDoJob('mes', 15, cadastro)).toEqual({ modo: 'mensal', dias: 15, foraOMes: true, parcelasDias: null })
  })
  it('sem cadastro da condição: "nota", sem dias, parcela única', () => {
    expect(condicaoDoJob(null, null, cadastro)).toEqual({
      modo: 'nota',
      dias: null,
      foraOMes: false,
      parcelasDias: null,
    })
    expect(condicaoDoJob('x', 10, cadastro)).toEqual({ modo: 'nota', dias: 10, foraOMes: false, parcelasDias: null })
  })
  it('"30/60" leva os prazos das parcelas do cadastro (T-83 B3)', () => {
    expect(condicaoDoJob('d3060', null, cadastro)).toEqual({
      modo: 'nota',
      dias: 30,
      foraOMes: false,
      parcelasDias: [30, 60],
    })
  })
  it('a marca do job (T-88 B, P-30) muda entre nota individual e cliente mensal; o antecipado não muda', () => {
    const comAvista = new Map<string, CondicaoCobranca>([
      ['d30', { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: null }],
      ['mes', { modo: 'mensal', dias: null, foraOMes: true, parcelasDias: null }],
      ['d3060', { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60] }],
      ['avista', { modo: 'antecipado', dias: 0, foraOMes: false, parcelasDias: null }],
    ])
    expect(condicaoDoJob('d30', null, comAvista, true).modo).toBe('mensal')
    expect(condicaoDoJob('d30', null, comAvista, false).modo).toBe('nota')
    expect(condicaoDoJob('d30', null, comAvista, null).modo).toBe('nota')
    expect(condicaoDoJob('mes', null, comAvista, false).modo).toBe('nota')
    expect(condicaoDoJob('mes', null, comAvista, true).modo).toBe('mensal')
    expect(condicaoDoJob('mes', null, comAvista, null).modo).toBe('mensal')
    expect(condicaoDoJob(null, null, comAvista, true).modo).toBe('mensal')
    for (const marca of [true, false, null])
      expect(condicaoDoJob('avista', null, comAvista, marca).modo).toBe('antecipado')
    // O resto da condição fica como está.
    expect(condicaoDoJob('d3060', null, comAvista, true)).toEqual({
      modo: 'mensal',
      dias: 30,
      foraOMes: false,
      parcelasDias: [30, 60],
    })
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

describe('baixa sem nota nas listas (T-168)', () => {
  const pagoSemNota = (resto: Partial<JobDoReceber> = {}) =>
    job({
      nota: null,
      notaId: null,
      pagamentos: [reais(100000)],
      ultimoRecebimentoEm: '2026-12-10',
      baixaSemNota: true,
      ...resto,
    })

  it('PJ liberado pago sem nota: sai de "A faturar" e vai para "Pagos"', () => {
    const semBaixa = pagoSemNota({ baixaSemNota: false })
    expect(ids(filtrar([semBaixa], 'a-faturar'))).toEqual(['j1'])
    expect(ids(filtrar([semBaixa], 'pagos'))).toEqual([])
    const comBaixa = pagoSemNota()
    expect(ids(filtrar([comBaixa], 'a-faturar'))).toEqual([])
    expect(ids(filtrar([comBaixa], 'pagos'))).toEqual(['j1'])
    expect(linhasAReceber(comBaixa, HOJE, cal)).toEqual([])
  })

  it('adiantado pago em parte esperando nota: a baixa quita o resto e ele sai de "Antecipados" e "A faturar"', () => {
    const emParte = antecipado({ pagamentos: [reais(40000)] })
    expect(ids(filtrar([emParte], 'antecipados'))).toEqual(['j1'])
    expect(ids(filtrar([emParte], 'a-faturar'))).toEqual(['j1'])
    // P-168-04: a baixa grava um recebimento com o saldo (R$ 600,00) e a marca.
    const quitado = antecipado({ pagamentos: [reais(40000), reais(60000)], baixaSemNota: true })
    for (const filtro of ['antecipados', 'a-faturar', 'a-receber', 'vencidos'] as const) {
      expect(ids(filtrar([quitado], filtro))).toEqual([])
    }
    expect(ids(filtrar([quitado], 'pagos'))).toEqual(['j1'])
  })

  it('na leitura leve, o job com a baixa não tem nota a pedir', () => {
    const semEmissao = semEmissaoDeNota(pagoSemNota())
    expect(semEmissao).toBe(true)
    expect(semNotaAPedirNaLeitura({ semEmissao, notasEmVigor: [] })).toBe(true)
    expect(
      semNotaAPedirNaLeitura({ semEmissao: semEmissaoDeNota(pagoSemNota({ baixaSemNota: false })), notasEmVigor: [] }),
    ).toBe(false)
  })
})
