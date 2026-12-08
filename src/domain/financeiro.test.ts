import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  calcularValoresDoJob,
  formatarSomas,
  impostoEfetivoPct,
  type JobFinanceiro,
  jobEstaEmLiberados,
  jobEstaNoArquivo,
  previsaoParaGravar,
  previsaoRecebimento,
  saldoDoJob,
  situacaoFinanceira,
  somarPorMoeda,
  vencimentoCliente,
  vencimentoDoJob,
} from './financeiro'
import { formatarDinheiro } from './formato'

const HOJE = '2026-12-10'
const cal = criarCalendario()
const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })
const usd = (centavos: number) => ({ centavos, moeda: 'USD' as const })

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
  it('pagamento em moeda diferente lança erro', () => {
    expect(() => saldoDoJob(job({ pagamentos: [usd(1000)] }))).toThrow()
  })
  it('job em US$ com pagamento em US$', () => {
    expect(saldoDoJob(job({ total: usd(5000), pagamentos: [usd(2000)] }))).toBe(3000)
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
  it('"30/60 dias" entra como 30 dias', () => {
    expect(vence('2026-12-01', 30)).toBe('2026-12-31')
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
  it('job em US$ funciona igual', () => {
    const j = job({ total: usd(5000), pagamentos: [usd(1000)], liberadoEm: '2026-12-08' })
    expect(situacao(j)).toBe('A faturar')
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
  it('individual usa prazo mais dias corridos', () => {
    expect(previsao()).toBe('2027-01-04')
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
  it('imposto: o do job, senão o padrão, senão 0; 0% digitado vale', () => {
    expect(impostoEfetivoPct(650, 1000)).toBe(650)
    expect(impostoEfetivoPct(0, 1000)).toBe(0)
    expect(impostoEfetivoPct(null, 1000)).toBe(1000)
    expect(impostoEfetivoPct(undefined, null)).toBe(0)
  })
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
  it('margem com custos na mesma moeda', () => {
    const v = calcularValoresDoJob({ total: brl(10000), impostoPct: 1000, custos: [brl(2000), brl(1500)] })
    expect(v.custosPorMoeda).toEqual([brl(3500)])
    expect(v.margem).toEqual(brl(5500))
  })
  it('job em US$ com custo em R$: margem nula e custos à parte', () => {
    const v = calcularValoresDoJob({ total: usd(10000), impostoPct: 0, custos: [brl(2000), usd(500)] })
    expect(v.margem).toBeNull()
    expect(v.custosPorMoeda).toEqual([brl(2000), usd(500)])
  })
  it('custo zero e job de valor zero', () => {
    expect(calcularValoresDoJob({ total: brl(10000), impostoPct: 0, custos: [brl(0)] }).margem).toEqual(brl(10000))
    const zero = calcularValoresDoJob({ total: brl(0), impostoPct: 650, custos: [] })
    expect(zero.imposto).toEqual(brl(0))
    expect(zero.margem).toEqual(brl(0))
  })
})

describe('somas por moeda (R7)', () => {
  it('R$ e US$ ficam separados', () => {
    const s = somarPorMoeda([brl(100000), usd(5000), brl(50)])
    expect(s).toEqual({ BRL: 100050, USD: 5000, EUR: 0, CAD: 0 })
    expect(formatarSomas(s)).toBe(`${formatarDinheiro(100050, 'BRL')} · ${formatarDinheiro(5000, 'USD')}`)
    expect(formatarSomas(s)).toContain('1.000,50')
  })
  it('moeda com valor zero some', () => {
    expect(formatarSomas(somarPorMoeda([usd(5000), brl(0)]))).toBe(formatarDinheiro(5000, 'USD'))
  })
  it('tudo zero mostra R$ 0,00', () => {
    expect(formatarSomas(somarPorMoeda([]))).toBe(formatarDinheiro(0, 'BRL'))
  })
  it('as quatro moedas ficam separadas e saem sempre na mesma ordem', () => {
    const s = somarPorMoeda([
      { centavos: 400, moeda: 'CAD' },
      { centavos: 300, moeda: 'EUR' },
      usd(200),
      brl(100),
      { centavos: 1, moeda: 'EUR' },
    ])
    expect(s).toEqual({ BRL: 100, USD: 200, EUR: 301, CAD: 400 })
    expect(formatarSomas(s)).toBe(
      [
        formatarDinheiro(100, 'BRL'),
        formatarDinheiro(200, 'USD'),
        formatarDinheiro(301, 'EUR'),
        formatarDinheiro(400, 'CAD'),
      ].join(' · '),
    )
  })
  it('job em R$ com custo em €: margem nula e o custo continua em euro', () => {
    const euro = { centavos: 15000, moeda: 'EUR' } as const
    const v = calcularValoresDoJob({ total: brl(100000), impostoPct: 0, custos: [euro] })
    expect(v.margem).toBeNull()
    expect(v.custosPorMoeda).toEqual([euro])
  })
})
