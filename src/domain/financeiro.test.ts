import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  avisoPagoAMais,
  calcularValoresDoJob,
  IMPOSTO_PADRAO_INICIAL,
  impostoDoJob,
  type JobFinanceiro,
  jobEstaEmLiberados,
  jobEstaNoArquivo,
  type NotaEmVigor,
  pagoAMais,
  parcelasComVencimento,
  parcelasDoJob,
  previsaoParaGravar,
  previsaoRecebimento,
  saldoDoJob,
  semEmissaoDeNota,
  situacaoFinanceira,
  somaEmReais,
  vencimentoCliente,
  vencimentoDoJob,
} from './financeiro'

const HOJE = '2026-12-10'
const cal = criarCalendario()
const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })
const usd = (centavos: number) => ({ centavos, moeda: 'USD' as never })

/** Job base: PJ aprovado de R$ 100,00, nota à vista, ainda não liberado, sem nota emitida. */
function job(extra: Partial<JobFinanceiro> = {}): JobFinanceiro {
  return {
    ativo: true,
    total: brl(10000),
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: null,
    nota: null,
    ...extra,
  }
}

const situacao = (j: JobFinanceiro, hoje = HOJE) => situacaoFinanceira(j, hoje, cal)
const noArquivo = (j: JobFinanceiro) => jobEstaNoArquivo(j, HOJE, cal)
const emLiberados = (j: JobFinanceiro) => jobEstaEmLiberados(j, HOJE, cal)

describe('saldoDoJob (R1)', () => {
  it('sem pagamento o saldo é o total', () => expect(saldoDoJob(job())).toBe(10000))
  it('pagamento parcial', () => expect(saldoDoJob(job({ pagamentos: [brl(3000)] }))).toBe(7000))
  it('pagamento exato zera o saldo', () => expect(saldoDoJob(job({ pagamentos: [brl(4000), brl(6000)] }))).toBe(0))
  it('três pagamentos de R$ 33,33 em R$ 100,00 deixam 1 centavo', () => {
    expect(saldoDoJob(job({ pagamentos: [brl(3333), brl(3333), brl(3333)] }))).toBe(1)
  })
  it('pagamento acima do total dá saldo 0', () => expect(saldoDoJob(job({ pagamentos: [brl(12000)] }))).toBe(0))
  it('job não ativo tem saldo 0', () => expect(saldoDoJob(job({ ativo: false }))).toBe(0))
  it('pagamento fora do real lança erro', () => {
    expect(() => saldoDoJob(job({ pagamentos: [usd(1000)] }))).toThrow()
  })
})

describe('pagoAMais (T-177)', () => {
  it('sem pagamento, zero', () => expect(pagoAMais(job())).toBe(0))
  it('pagamento igual ao valor, zero', () => expect(pagoAMais(job({ pagamentos: [brl(10000)] }))).toBe(0))
  it('pagamento menor, zero', () => expect(pagoAMais(job({ pagamentos: [brl(3000)] }))).toBe(0))
  it('pagamento acima do valor mostra a sobra', () => expect(pagoAMais(job({ pagamentos: [brl(12000)] }))).toBe(2000))
  it('vários pagamentos somam antes de comparar', () => {
    expect(pagoAMais(job({ pagamentos: [brl(6000), brl(5050)] }))).toBe(1050)
  })
  it('o estorno sai da lista de pagamentos e a sobra some', () => {
    // A leitura só entrega os pagamentos em vigor: sem o de R$ 50,00 estornado, ficam R$ 60,00.
    expect(pagoAMais(job({ pagamentos: [brl(6000)] }))).toBe(0)
  })
  it('o saldo continua zero, nunca negativo', () => expect(saldoDoJob(job({ pagamentos: [brl(12000)] }))).toBe(0))
  it('o aviso escreve o valor em reais, e só existe com sobra', () => {
    expect(avisoPagoAMais(job({ pagamentos: [brl(12000)] }))).toMatch(/^Pago a mais: R\$\s20,00$/)
    expect(avisoPagoAMais(job({ pagamentos: [brl(10000)] }))).toBeNull()
  })
  it('pagamento fora do real lança erro', () => {
    expect(() => pagoAMais(job({ pagamentos: [usd(1000)] }))).toThrow()
  })
})

describe('vencimentoCliente (R4: dias corridos, vencendo em dia útil)', () => {
  const vence = (emissao: string | null, dias: number | null, foraOMes = false, calendario = cal) =>
    vencimentoCliente(emissao, { dias, foraOMes }, calendario)

  it('30 dias a partir de 05/12/2026 contam corridos, com os feriados no meio', () => {
    expect(vence('2026-12-05', 30)).toBe('2027-01-04')
  })
  it('30 dias que caem num sábado passam para a segunda', () => {
    expect(vence('2026-12-10', 30)).toBe('2027-01-11')
  })
  it('caindo num feriado nacional (15/11, segunda em 2027) vai para o próximo dia útil', () => {
    expect(vence('2027-10-16', 30)).toBe('2027-11-16')
  })
  it('feriado na sexta (01/01/2027) pula também o fim de semana', () => {
    expect(vence('2026-12-25', 7)).toBe('2027-01-04')
  })
  it('feriado extra do calendário também é pulado', () => {
    const comExtra = criarCalendario([{ data: '2027-01-04', nome: 'Feriado de teste' }])
    expect(vence('2026-12-05', 30, false, comExtra)).toBe('2027-01-05')
  })
  it('dia útil fica igual', () => {
    expect(vence('2026-12-15', 1)).toBe('2026-12-16')
  })
  it('fora o mês em ano bissexto e em ano comum', () => {
    expect(vence('2028-01-31', 30, true)).toBe('2028-03-01')
    expect(vence('2027-01-31', 30, true)).toBe('2027-03-02')
  })
  it('fora o mês parte do último dia do mês da emissão', () => {
    expect(vence('2026-12-15', 12, true)).toBe('2027-01-12')
  })
  it('fora o mês que cai no domingo passa para a segunda', () => {
    expect(vence('2026-12-15', 10, true)).toBe('2027-01-11')
  })
  it('fora o mês sem dias vale 30 (30/01/2027 é sábado)', () => {
    expect(vence('2026-12-15', null, true)).toBe('2027-02-01')
  })
  it('sem dias e sem fora o mês vence na própria data, ou no dia útil seguinte', () => {
    expect(vence('2026-12-15', null)).toBe('2026-12-15')
    expect(vence('2026-12-05', 0)).toBe('2026-12-07')
  })
  it('emissão vazia não tem vencimento', () => {
    expect(vence(null, 30)).toBeNull()
  })
  it('data inexistente lança erro', () => {
    expect(() => vence('2026-02-31', 30)).toThrow()
  })
})

describe('situacaoFinanceira (R2)', () => {
  const antecipado = { modo: 'antecipado' as const, dias: null, foraOMes: false }

  it('aprovado e não liberado, PJ = Em produção', () => {
    expect(situacao(job())).toBe('Em produção')
  })
  it('antecipado sem recebimento = Aguardando pagamento, antes e depois da liberação', () => {
    expect(situacao(job({ condicao: antecipado }))).toBe('Aguardando pagamento')
    expect(situacao(job({ condicao: antecipado, liberadoEm: '2026-12-08' }))).toBe('Aguardando pagamento')
  })
  it('antecipado PJ com recebimento parcial ou total e sem nota = A faturar, mesmo antes da liberação', () => {
    for (const liberadoEm of [null, '2026-12-08']) {
      const base = { condicao: antecipado, liberadoEm }
      expect(situacao(job({ ...base, pagamentos: [brl(4000)] }))).toBe('A faturar')
      expect(situacao(job({ ...base, pagamentos: [brl(10000)] }))).toBe('A faturar')
      expect(situacao(job({ ...base, pagamentos: [brl(10000)], documentoFiscal: 'invoice' }))).toBe('A faturar')
    }
  })
  it('antecipado com nota: pago = Pago; com saldo = Aguardando pagamento', () => {
    const base = { condicao: antecipado, nota: { vencimento: '2026-12-20' } }
    expect(situacao(job({ ...base, pagamentos: [brl(10000)] }))).toBe('Pago')
    expect(situacao(job({ ...base, pagamentos: [brl(4000)] }))).toBe('Aguardando pagamento')
  })
  it('antecipado de pessoa física ou "sem emissão" não pede nota', () => {
    const base = { condicao: antecipado, pagamentos: [brl(10000)] }
    expect(situacao(job({ ...base, clientePessoaFisica: true }))).toBe('Pago')
    expect(situacao(job({ ...base, documentoFiscal: 'sem' }))).toBe('Pago')
    expect(situacao(job({ ...base, clientePessoaFisica: true, pagamentos: [brl(4000)] }))).toBe('Aguardando pagamento')
  })
  it('PJ liberado sem nota = A faturar', () => {
    expect(situacao(job({ liberadoEm: '2026-12-08' }))).toBe('A faturar')
  })
  it('com nota: vence hoje = A receber, ontem = Vencido, sem data = A receber', () => {
    const l = { liberadoEm: '2026-12-01' }
    expect(situacao(job({ ...l, nota: { vencimento: '2026-12-10' } }))).toBe('A receber')
    expect(situacao(job({ ...l, nota: { vencimento: '2026-12-09' } }))).toBe('Vencido')
    expect(situacao(job({ ...l, nota: { vencimento: '2026-12-20' } }))).toBe('A receber')
    expect(situacao(job({ ...l, nota: { vencimento: null } }))).toBe('A receber')
  })
  it('pessoa física liberada sem nota, 30 dias: A receber até o vencimento e Vencido no dia seguinte', () => {
    const pf = job({ clientePessoaFisica: true, liberadoEm: '2026-12-01' })
    expect(vencimentoDoJob(pf, cal)).toBe('2026-12-31')
    expect(situacao(pf, '2026-12-31')).toBe('A receber')
    expect(situacao(pf, '2027-01-01')).toBe('Vencido')
  })
  it('vencimento no fim de semana só vence depois do próximo dia útil', () => {
    // 10/12 + 30 dias = sábado 09/01/2027, que passa para segunda 11/01.
    const pf = job({ clientePessoaFisica: true, liberadoEm: '2026-12-10' })
    expect(vencimentoDoJob(pf, cal)).toBe('2027-01-11')
    expect(situacao(pf, '2027-01-11')).toBe('A receber')
    expect(situacao(pf, '2027-01-12')).toBe('Vencido')
  })
  it('pessoa física não liberada = Em produção', () => {
    expect(situacao(job({ clientePessoaFisica: true }))).toBe('Em produção')
  })
  it('"sem emissão" funciona como pessoa física e nunca é A faturar', () => {
    const sem = job({ documentoFiscal: 'sem', liberadoEm: '2026-12-01' })
    expect(situacao(sem, '2026-12-31')).toBe('A receber')
    expect(situacao(sem, '2027-01-01')).toBe('Vencido')
    expect(situacao(job({ documentoFiscal: 'sem' }))).toBe('Em produção')
  })
  it('PJ que pagou antes da nota: A faturar depois de liberado; antes disso, Pago', () => {
    expect(situacao(job({ pagamentos: [brl(10000)], liberadoEm: '2026-12-08' }))).toBe('A faturar')
    expect(situacao(job({ pagamentos: [brl(10000)] }))).toBe('Pago')
  })
  it('nota paga e depois estornada volta a A faturar', () => {
    const pago = job({ liberadoEm: '2026-12-01', pagamentos: [brl(10000)], nota: { vencimento: '2026-12-20' } })
    expect(situacao(pago)).toBe('Pago')
    expect(situacao({ ...pago, nota: null })).toBe('A faturar')
    expect(noArquivo({ ...pago, nota: null })).toBe(false)
  })
  it('pessoa física e "sem emissão" pagos continuam Pago', () => {
    const base = { liberadoEm: '2026-12-01', pagamentos: [brl(10000)] }
    expect(situacao(job({ ...base, clientePessoaFisica: true }))).toBe('Pago')
    expect(situacao(job({ ...base, documentoFiscal: 'sem' }))).toBe('Pago')
  })
  it('vencimento da nota digitado no sábado só vence depois da segunda', () => {
    const j = job({ liberadoEm: '2026-12-10', nota: { vencimento: '2027-01-09' } })
    expect(vencimentoDoJob(j, cal)).toBe('2027-01-11')
    expect(situacao(j, '2027-01-10')).toBe('A receber')
    expect(situacao(j, '2027-01-11')).toBe('A receber')
    expect(situacao(j, '2027-01-12')).toBe('Vencido')
  })
  it('valor zero (cortesia) não tem situação, nem no antecipado', () => {
    expect(situacao(job({ total: brl(0), liberadoEm: '2026-12-08' }))).toBeNull()
    expect(situacao(job({ total: brl(0), condicao: antecipado, pagamentos: [brl(100)] }))).toBeNull()
  })
  it('job cancelado ou com aprovação desfeita não tem situação', () => {
    expect(situacao(job({ ativo: false }))).toBeNull()
  })
  it('rejeita "hoje" inválido', () => {
    expect(() => situacao(job(), '2026-13-01')).toThrow()
  })
})

describe('Arquivo e Liberados (R3)', () => {
  const lib = '2026-12-01'
  it('liberado e Pago, A receber ou Vencido vão para o Arquivo', () => {
    const nota = { vencimento: '2026-12-20' }
    expect(noArquivo(job({ liberadoEm: lib, pagamentos: [brl(10000)], nota }))).toBe(true)
    expect(noArquivo(job({ liberadoEm: lib, nota: { vencimento: '2026-12-20' } }))).toBe(true)
    expect(noArquivo(job({ liberadoEm: lib, nota: { vencimento: '2026-12-01' } }))).toBe(true)
  })
  it('liberado A faturar fica fora do Arquivo e em Liberados', () => {
    const j = job({ liberadoEm: lib })
    expect(noArquivo(j)).toBe(false)
    expect(emLiberados(j)).toBe(true)
  })
  it('antecipado pago e sem nota fica em Liberados; com a nota vai para o Arquivo', () => {
    const condicao = { modo: 'antecipado' as const, dias: null, foraOMes: false }
    const j = job({ condicao, liberadoEm: lib, pagamentos: [brl(10000)] })
    expect(noArquivo(j)).toBe(false)
    expect(emLiberados(j)).toBe(true)
    expect(noArquivo({ ...j, nota: { vencimento: '2026-12-20' } })).toBe(true)
  })
  it('não liberado fica fora dos dois', () => {
    const j = job({ pagamentos: [brl(10000)] })
    expect(noArquivo(j)).toBe(false)
    expect(emLiberados(j)).toBe(false)
  })
  it('valor zero liberado vai para o Arquivo e sai de Liberados', () => {
    const j = job({ total: brl(0), liberadoEm: lib })
    expect(noArquivo(j)).toBe(true)
    expect(emLiberados(j)).toBe(false)
  })
  it('valor zero não liberado ou cancelado continua fora', () => {
    expect(noArquivo(job({ total: brl(0) }))).toBe(false)
    const cancelado = job({ total: brl(0), liberadoEm: lib, ativo: false })
    expect(noArquivo(cancelado)).toBe(false)
    expect(emLiberados(cancelado)).toBe(false)
  })
  it('pessoa física liberada "sem emissão" vai para o Arquivo', () => {
    const j = job({ clientePessoaFisica: true, documentoFiscal: 'sem', liberadoEm: lib })
    expect(noArquivo(j)).toBe(true)
    expect(emLiberados(j)).toBe(false)
  })
  it('job cancelado não aparece em nenhum dos dois', () => {
    const j = job({ ativo: false, liberadoEm: lib })
    expect(noArquivo(j)).toBe(false)
    expect(emLiberados(j)).toBe(false)
  })
})

describe('previsaoRecebimento (R5)', () => {
  const base = {
    manual: null,
    vencimentoNota: null,
    condicao: { modo: 'nota' as const, dias: 30, foraOMes: false },
    aprovadoEm: '2026-11-20',
    liberadoEm: null,
    prazo: '2026-12-05',
  }
  const previsao = (resto: Partial<Parameters<typeof previsaoRecebimento>[0]> = {}) =>
    previsaoRecebimento({ ...base, ...resto }, HOJE, cal)

  it('a previsão manual vence tudo', () => {
    expect(previsao({ manual: '2027-02-01', vencimentoNota: '2027-01-01' })).toBe('2027-02-01')
  })
  it('sem manual usa o vencimento da nota, passando o feriado para o próximo dia útil', () => {
    expect(previsao({ vencimentoNota: '2027-01-15' })).toBe('2027-01-15')
    expect(previsao({ vencimentoNota: '2027-01-01' })).toBe('2027-01-04')
  })
  it('antecipado usa a data da aprovação', () => {
    expect(previsao({ condicao: { modo: 'antecipado', dias: null, foraOMes: false } })).toBe('2026-11-20')
  })
  it('individual não liberado usa prazo mais dias corridos', () => {
    expect(previsao()).toBe('2027-01-04')
  })
  it('liberado conta da liberação, não do prazo (P-34)', () => {
    expect(previsao({ liberadoEm: '2026-12-01' })).toBe('2026-12-31')
    expect(previsao({ liberadoEm: '2026-12-10', prazo: null })).toBe('2027-01-11')
    const mensal = { modo: 'mensal' as const, dias: 15, foraOMes: false }
    expect(previsao({ liberadoEm: '2026-11-20', condicao: mensal })).toBe('2026-12-15')
  })
  it('mensal usa o fim do mês do prazo mais dias, e 30 sem dias', () => {
    const mensal = { modo: 'mensal' as const, dias: 15, foraOMes: false }
    expect(previsao({ condicao: mensal })).toBe('2027-01-15')
    expect(previsao({ condicao: { ...mensal, dias: null } })).toBe('2027-02-01')
  })
  it('sem prazo usa hoje como base, e o sábado passa para a segunda', () => {
    expect(previsao({ prazo: null })).toBe('2027-01-11')
  })
  it('previsaoParaGravar: igual à automática = null, diferente = a data', () => {
    expect(previsaoParaGravar('2027-01-04', '2027-01-04')).toBeNull()
    expect(previsaoParaGravar('2027-01-10', '2027-01-04')).toBe('2027-01-10')
    expect(previsaoParaGravar(null, '2027-01-04')).toBeNull()
  })
})

describe('valores do job (R6)', () => {
  it('6,5% sobre R$ 1.234,57 dá R$ 80,25 (meio centavo para cima)', () => {
    const v = calcularValoresDoJob({ total: brl(123457), impostoPct: 650, custos: [] })
    expect(v.imposto).toEqual(brl(8025))
    expect(v.liquido).toEqual(brl(115432))
    expect(v.bruto).toEqual(brl(123457))
  })
  it('imposto de 0% e de 100%', () => {
    expect(calcularValoresDoJob({ total: brl(10000), impostoPct: 0, custos: [] }).liquido).toEqual(brl(10000))
    const cem = calcularValoresDoJob({ total: brl(10000), impostoPct: 10000, custos: [] })
    expect(cem.imposto).toEqual(brl(10000))
    expect(cem.liquido).toEqual(brl(0))
  })
  it('margem = líquido menos custos, tudo em reais', () => {
    const v = calcularValoresDoJob({ total: brl(10000), impostoPct: 1000, custos: [brl(2000), brl(1500)] })
    expect(v.custos).toEqual(brl(3500))
    expect(v.margem).toEqual(brl(5500))
  })
  it('custo fora do real não entra na conta em silêncio', () => {
    expect(() => calcularValoresDoJob({ total: brl(10000), impostoPct: 0, custos: [brl(2000), usd(500)] })).toThrow()
  })
  it('custo zero e job de valor zero', () => {
    expect(calcularValoresDoJob({ total: brl(10000), impostoPct: 0, custos: [brl(0)] }).margem).toEqual(brl(10000))
    const zero = calcularValoresDoJob({ total: brl(0), impostoPct: 650, custos: [] })
    expect(zero.imposto).toEqual(brl(0))
    expect(zero.margem).toEqual(brl(0))
  })
})

describe('soma em reais (R7)', () => {
  it('soma os valores em reais', () => {
    expect(somaEmReais([brl(100000), brl(5000), brl(50)])).toBe(105050)
  })
  it('lista vazia e valor zero somam zero', () => {
    expect(somaEmReais([])).toBe(0)
    expect(somaEmReais([brl(0)])).toBe(0)
  })
  it('valor fora do real lança erro, nunca vira R$ em silêncio', () => {
    expect(() => somaEmReais([brl(100), usd(5000)])).toThrow()
  })
})

describe('parcelas no núcleo (T-83 B3)', () => {
  const d3060 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60] }
  const LIB = '2026-11-05' // + 30 = 05/12 (sábado) → 07/12; + 60 = 04/01/2027 (segunda)
  const nota = (id: string, parcelaNumero: number | null, resto: Partial<NotaEmVigor> = {}): NotaEmVigor => ({
    id,
    parcelaNumero,
    emissao: '2026-11-06',
    vencimento: null,
    ...resto,
  })
  /** "30/60" de R$ 3.000,00, liberado em 05/11/2026, com as notas dadas. */
  const emParcelas = (notas: NotaEmVigor[] = [], extra: Partial<JobFinanceiro> = {}) =>
    job({
      total: brl(300000),
      condicao: d3060,
      liberadoEm: LIB,
      notas,
      nota: notas.length > 0 ? { vencimento: notas[notas.length - 1].vencimento } : null,
      ...extra,
    })
  const unica = [nota('n', null, { vencimento: '2027-01-04' })]

  it('"30/60" = duas parcelas de R$ 1.500,00, em 30 e 60 dias (antes: um vencimento só, em 30)', () => {
    expect(parcelasDoJob(emParcelas())).toEqual([
      { numero: 1, dias: 30, valor: 150000 },
      { numero: 2, dias: 60, valor: 150000 },
    ])
  })
  it('liberado sem nota = A faturar; com a nota só da 1ª parcela, continua A faturar (P-11)', () => {
    expect(situacao(emParcelas())).toBe('A faturar')
    expect(situacao(emParcelas([nota('n1', 1)]))).toBe('A faturar')
    expect(situacao(emParcelas([nota('n1', 1)], { pagamentos: [brl(300000)] }))).toBe('A faturar')
  })
  it('com nota única: A receber antes do 1º vencimento; Vencido com a 1ª vencida e não paga (P-12)', () => {
    expect(situacao(emParcelas(unica), '2026-12-07')).toBe('A receber')
    // O vencimento gravado na nota é o da última parcela (04/01), mas a 1ª venceu em 07/12.
    expect(situacao(emParcelas(unica), '2026-12-08')).toBe('Vencido')
  })
  it('1ª paga e 2ª a vencer = A receber; 2ª vencida com saldo = Vencido; tudo pago = Pago', () => {
    expect(situacao(emParcelas(unica, { pagamentos: [brl(150000)] }))).toBe('A receber')
    expect(situacao(emParcelas(unica, { pagamentos: [brl(150000)] }), '2027-01-05')).toBe('Vencido')
    expect(situacao(emParcelas(unica, { pagamentos: [brl(100000), brl(200000)] }))).toBe('Pago')
  })
  it('pagamento parcial abate a 1ª parcela primeiro: com saldo nela, continua Vencido', () => {
    expect(situacao(emParcelas(unica, { pagamentos: [brl(149999)] }))).toBe('Vencido')
  })
  it('com uma nota por parcela, vale o vencimento gravado na nota de cada parcela', () => {
    const notas = [nota('n1', 1, { vencimento: '2026-12-20' }), nota('n2', 2)]
    expect(situacao(emParcelas(notas))).toBe('A receber')
    expect(situacao(emParcelas(notas), '2026-12-22')).toBe('Vencido')
  })
  it('base "nota" com nota única conta da emissão (20/11 + 30 = 20/12, domingo → 21/12)', () => {
    const j = emParcelas([nota('n', null, { emissao: '2026-11-20' })], { baseVencimento: 'nota' })
    expect(parcelasComVencimento(j, cal).map((p) => p.vencimento)).toEqual(['2026-12-21', '2027-01-19'])
    expect(situacao(j)).toBe('A receber')
    expect(situacao(j, '2026-12-22')).toBe('Vencido')
  })
  it('"30 dias fora o mês" marcado "nota", sem nota: as parcelas contam da entrega (T-171)', () => {
    const condicao = { modo: 'nota' as const, dias: 30, foraOMes: true, parcelasDias: [30, 60] }
    const j = emParcelas([], { condicao, liberadoEm: '2026-11-10', baseVencimento: 'nota' })
    expect(parcelasComVencimento(j, cal).map((p) => p.vencimento)).toEqual(['2026-12-30', '2027-01-29'])
    expect(vencimentoDoJob(j, cal)).toBe('2026-12-30')
    // Nota já emitida: vale o vencimento gravado nela.
    const comNotas = emParcelas(
      [nota('n1', 1, { vencimento: '2027-01-11' }), nota('n2', 2, { vencimento: '2027-02-10' })],
      { condicao, liberadoEm: '2026-11-10', baseVencimento: 'nota' },
    )
    expect(parcelasComVencimento(comNotas, cal).map((p) => p.vencimento)).toEqual(['2027-01-11', '2027-02-10'])
  })
  it('vencimento do job = o da próxima parcela em aberto; tudo pago, o da última', () => {
    expect(vencimentoDoJob(emParcelas(unica), cal)).toBe('2026-12-07')
    expect(vencimentoDoJob(emParcelas(unica, { pagamentos: [brl(150000)] }), cal)).toBe('2027-01-04')
    expect(vencimentoDoJob(emParcelas(unica, { pagamentos: [brl(300000)] }), cal)).toBe('2027-01-04')
  })
  it('parcelas com pago, saldo e vencimento', () => {
    expect(parcelasComVencimento(emParcelas(unica, { pagamentos: [brl(200000)] }), cal)).toEqual([
      { numero: 1, dias: 30, valor: 150000, pago: 150000, saldo: 0, vencimento: '2026-12-07' },
      { numero: 2, dias: 60, valor: 150000, pago: 50000, saldo: 100000, vencimento: '2027-01-04' },
    ])
  })
  it('parcelas gravadas no job valem no lugar das da condição', () => {
    const parcelas = [
      { numero: 1, dias: 45, valor: 100000 },
      { numero: 2, dias: 90, valor: 200000 },
    ]
    const j = emParcelas(unica, { parcelas })
    // 05/11 + 45 = 20/12 (domingo) → 21/12; + 90 = 03/02/2027
    expect(parcelasComVencimento(j, cal).map((p) => [p.valor, p.vencimento])).toEqual([
      [100000, '2026-12-21'],
      [200000, '2027-02-03'],
    ])
    expect(situacao(j)).toBe('A receber')
  })
  it('empresa "sem emissão" em "30/60": situação pela próxima parcela em aberto, contando da liberação', () => {
    const sem = emParcelas([], { documentoFiscal: 'sem' })
    expect(situacao(sem)).toBe('Vencido')
    expect(situacao({ ...sem, pagamentos: [brl(150000)] })).toBe('A receber')
    expect(situacao({ ...sem, liberadoEm: null })).toBe('Em produção')
  })
  it('pessoa física, mensal e antecipado com "30/60" têm parcela única (como antes)', () => {
    const pf = emParcelas([], { clientePessoaFisica: true })
    expect(parcelasDoJob(pf)).toHaveLength(1)
    expect(vencimentoDoJob(pf, cal)).toBe('2026-12-07')
    expect(situacao(pf)).toBe('Vencido')
    expect(parcelasDoJob(emParcelas([], { condicao: { ...d3060, modo: 'mensal' } }))).toHaveLength(1)
    expect(parcelasDoJob(emParcelas([], { condicao: { ...d3060, modo: 'antecipado' } }))).toHaveLength(1)
  })
  it('parcela única com nota: vale o vencimento digitado na nota, como antes', () => {
    const j = job({
      liberadoEm: LIB,
      notas: [nota('n', null, { vencimento: '2027-01-09' })],
      nota: { vencimento: '2027-01-09' },
    })
    expect(vencimentoDoJob(j, cal)).toBe('2027-01-11')
    expect(situacao(j)).toBe('A receber')
  })
  it('trabalho sem cobrança não tem parcela nem situação (P-43)', () => {
    const zero = emParcelas([], { total: brl(0) })
    expect(parcelasDoJob(zero)).toEqual([])
    expect(situacao(zero)).toBeNull()
  })
  it('estornar a nota da parcela (some da lista de notas) devolve o job a A faturar', () => {
    const notas = [nota('n1', 1), nota('n2', 2)]
    expect(situacao(emParcelas(notas), '2026-12-01')).toBe('A receber')
    expect(situacao(emParcelas(notas.slice(1)), '2026-12-01')).toBe('A faturar')
  })
  it('stand by não muda a situação das parcelas', () => {
    const parado = { ...emParcelas(unica), emStandBy: true }
    expect(situacao(parado)).toBe(situacao(emParcelas(unica)))
  })
})

describe('imposto fixo do padrão (T-168)', () => {
  const doJob = (extra: Partial<Parameters<typeof impostoDoJob>[0]> = {}) =>
    impostoDoJob({ padraoPct: IMPOSTO_PADRAO_INICIAL, documentoFiscal: 'nf', ...extra })

  it('o padrão inicial é 18%', () => expect(IMPOSTO_PADRAO_INICIAL).toBe(1800))
  it('nota fiscal usa o padrão', () => expect(doJob()).toEqual({ pct: 1800, semImposto: null }))
  it('invoice de empresa de fora não tem imposto', () => {
    expect(doJob({ documentoFiscal: 'invoice' })).toEqual({ pct: 0, semImposto: 'invoice' })
  })
  it('baixa sem nota em vigor não tem imposto (vence o invoice)', () => {
    expect(doJob({ baixaSemNota: true })).toEqual({ pct: 0, semImposto: 'sem-nota' })
    expect(doJob({ documentoFiscal: 'invoice', baixaSemNota: true })).toEqual({ pct: 0, semImposto: 'sem-nota' })
    expect(doJob({ baixaSemNota: false })).toEqual({ pct: 1800, semImposto: null })
  })
  it('cliente "sem emissão" paga o imposto (P-168-02)', () => {
    expect(doJob({ documentoFiscal: 'sem' })).toEqual({ pct: 1800, semImposto: null })
  })
  it('pessoa física paga o imposto (P-168-01): só o documento e a baixa contam', () => {
    const pf = job({ clientePessoaFisica: true })
    expect(
      impostoDoJob({ padraoPct: 1800, documentoFiscal: pf.documentoFiscal, baixaSemNota: pf.baixaSemNota }),
    ).toEqual({ pct: 1800, semImposto: null })
  })
  it('padrão zero dá zero; padrão alterado vale para todo job', () => {
    expect(doJob({ padraoPct: 0 })).toEqual({ pct: 0, semImposto: null })
    expect(doJob({ padraoPct: 1600 })).toEqual({ pct: 1600, semImposto: null })
  })
  it('o percentual antigo gravado no job é ignorado (P-168-03): vale o padrão atual', () => {
    const jobAntigo = { padraoPct: 1800, documentoFiscal: 'nf' as const, impostoPct: 600 }
    expect(impostoDoJob(jobAntigo)).toEqual({ pct: 1800, semImposto: null })
  })
  it('padrão fora de 0 a 100% ou com casas demais é erro de quem chama', () => {
    expect(() => doJob({ padraoPct: -1 })).toThrow(RangeError)
    expect(() => doJob({ padraoPct: 10001 })).toThrow(RangeError)
    expect(() => doJob({ padraoPct: 18.5 })).toThrow(RangeError)
  })
  it('R$ 3.000,00 a 18%: imposto R$ 540,00, líquido R$ 2.460,00; margem desconta os custos', () => {
    const v = calcularValoresDoJob({ total: brl(300000), impostoPct: doJob().pct, custos: [brl(100000)] })
    expect(v).toEqual({
      bruto: brl(300000),
      imposto: brl(54000),
      liquido: brl(246000),
      custos: brl(100000),
      margem: brl(146000),
    })
  })
  it('invoice: líquido igual ao bruto, a margem não desconta imposto', () => {
    const v = calcularValoresDoJob({
      total: brl(300000),
      impostoPct: doJob({ documentoFiscal: 'invoice' }).pct,
      custos: [brl(100000)],
    })
    expect(v.imposto).toEqual(brl(0))
    expect(v.liquido).toEqual(brl(300000))
    expect(v.margem).toEqual(brl(200000))
  })
})

describe('baixa sem nota na situação (T-168)', () => {
  const antecipado = { modo: 'antecipado' as const, dias: null, foraOMes: false }
  const liberado = { liberadoEm: '2026-12-07' }

  it('semEmissaoDeNota: a baixa em vigor também dispensa a nota', () => {
    expect(semEmissaoDeNota(job())).toBe(false)
    expect(semEmissaoDeNota(job({ baixaSemNota: false }))).toBe(false)
    expect(semEmissaoDeNota(job({ baixaSemNota: true }))).toBe(true)
    expect(semEmissaoDeNota(job({ clientePessoaFisica: true }))).toBe(true)
    expect(semEmissaoDeNota(job({ documentoFiscal: 'sem' }))).toBe(true)
  })
  it('PJ liberado sem nota e pago fica em "A faturar"; com a baixa, "Pago"', () => {
    const pago = job({ ...liberado, pagamentos: [brl(10000)] })
    expect(situacao(pago)).toBe('A faturar')
    expect(situacao({ ...pago, baixaSemNota: true })).toBe('Pago')
  })
  it('invoice liberado e pago: o mesmo', () => {
    const pago = job({ ...liberado, documentoFiscal: 'invoice', pagamentos: [brl(10000)] })
    expect(situacao(pago)).toBe('A faturar')
    expect(situacao({ ...pago, baixaSemNota: true })).toBe('Pago')
  })
  it('antecipado pago esperando nota: com a baixa, "Pago" (antes e depois da liberação)', () => {
    for (const liberadoEm of [null, '2026-12-08']) {
      const pago = job({ condicao: antecipado, liberadoEm, pagamentos: [brl(10000)] })
      expect(situacao(pago)).toBe('A faturar')
      expect(situacao({ ...pago, baixaSemNota: true })).toBe('Pago')
    }
  })
  it('job 30/60/90 sem nota, quitado pela baixa: "Pago"', () => {
    const emParcelas = job({
      ...liberado,
      total: brl(300000),
      condicao: { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] },
      pagamentos: [brl(300000)],
    })
    expect(situacao(emParcelas)).toBe('A faturar')
    expect(situacao({ ...emParcelas, baixaSemNota: true })).toBe('Pago')
  })
  it('vai para o Arquivo depois de liberado; antes, não', () => {
    const pagoSemNota = job({ ...liberado, pagamentos: [brl(10000)], baixaSemNota: true })
    expect(noArquivo(pagoSemNota)).toBe(true)
    expect(emLiberados(pagoSemNota)).toBe(false)
    const adiantadoNaoLiberado = job({ condicao: antecipado, pagamentos: [brl(10000)], baixaSemNota: true })
    expect(situacao(adiantadoNaoLiberado)).toBe('Pago')
    expect(noArquivo(adiantadoNaoLiberado)).toBe(false)
  })
  it('estornada a baixa (com o recebimento dela, P-168-06), o job volta a "A faturar"', () => {
    expect(situacao(job({ ...liberado, pagamentos: [], baixaSemNota: false }))).toBe('A faturar')
    // Adiantado que já tinha pago e só recebeu a marca: o pagamento fica e ele volta a pedir nota.
    expect(situacao(job({ condicao: antecipado, pagamentos: [brl(10000)], baixaSemNota: false }))).toBe('A faturar')
  })
})
