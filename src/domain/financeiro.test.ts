import { describe, expect, it } from 'vitest'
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

describe('vencimentoCliente (R4, dias corridos)', () => {
  it('30 dias a partir de 05/12/2026 atravessa feriados sem deslocar', () => {
    expect(vencimentoCliente('2026-12-05', { dias: 30, foraOMes: false })).toBe('2027-01-04')
  })
  it('emissão em feriado ou fim de semana não desloca', () => {
    expect(vencimentoCliente('2026-12-25', { dias: 7, foraOMes: false })).toBe('2027-01-01')
    expect(vencimentoCliente('2026-12-05', { dias: 0, foraOMes: false })).toBe('2026-12-05')
  })
  it('fora o mês em ano bissexto e em ano comum', () => {
    expect(vencimentoCliente('2028-01-31', { dias: 30, foraOMes: true })).toBe('2028-03-01')
    expect(vencimentoCliente('2027-01-31', { dias: 30, foraOMes: true })).toBe('2027-03-02')
  })
  it('fora o mês parte do último dia do mês da emissão', () => {
    expect(vencimentoCliente('2026-12-15', { dias: 10, foraOMes: true })).toBe('2027-01-10')
  })
  it('fora o mês sem dias vale 30', () => {
    expect(vencimentoCliente('2026-12-15', { dias: null, foraOMes: true })).toBe('2027-01-30')
  })
  it('sem dias e sem fora o mês vence na própria data', () => {
    expect(vencimentoCliente('2026-12-15', { dias: null, foraOMes: false })).toBe('2026-12-15')
  })
  it('"30/60 dias" entra como 30 dias', () => {
    expect(vencimentoCliente('2026-12-01', { dias: 30, foraOMes: false })).toBe('2026-12-31')
  })
  it('emissão vazia não tem vencimento', () => {
    expect(vencimentoCliente(null, { dias: 30, foraOMes: false })).toBeNull()
  })
  it('data inexistente lança erro', () => {
    expect(() => vencimentoCliente('2026-02-31', { dias: 30, foraOMes: false })).toThrow()
  })
})

describe('situacaoFinanceira (R2)', () => {
  it('aprovado e não liberado, PJ = Em produção', () => {
    expect(situacaoFinanceira(job(), HOJE)).toBe('Em produção')
  })
  it('antecipado com saldo = Aguardando pagamento, antes e depois da liberação', () => {
    const c = { modo: 'antecipado' as const, dias: null, foraOMes: false }
    expect(situacaoFinanceira(job({ condicao: c }), HOJE)).toBe('Aguardando pagamento')
    expect(situacaoFinanceira(job({ condicao: c, liberadoEm: '2026-12-08' }), HOJE)).toBe('Aguardando pagamento')
  })
  it('antecipado pago integralmente = Pago', () => {
    const c = { modo: 'antecipado' as const, dias: null, foraOMes: false }
    expect(situacaoFinanceira(job({ condicao: c, pagamentos: [brl(10000)] }), HOJE)).toBe('Pago')
  })
  it('PJ liberado sem nota = A faturar', () => {
    expect(situacaoFinanceira(job({ liberadoEm: '2026-12-08' }), HOJE)).toBe('A faturar')
  })
  it('com nota: vence hoje = A receber, ontem = Vencido, sem data = A receber', () => {
    const l = { liberadoEm: '2026-12-01' }
    expect(situacaoFinanceira(job({ ...l, nota: { vencimento: '2026-12-10' } }), HOJE)).toBe('A receber')
    expect(situacaoFinanceira(job({ ...l, nota: { vencimento: '2026-12-09' } }), HOJE)).toBe('Vencido')
    expect(situacaoFinanceira(job({ ...l, nota: { vencimento: '2026-12-20' } }), HOJE)).toBe('A receber')
    expect(situacaoFinanceira(job({ ...l, nota: { vencimento: null } }), HOJE)).toBe('A receber')
  })
  it('pessoa física liberada sem nota, 30 dias: A receber até o vencimento e Vencido no dia seguinte', () => {
    const pf = job({ clientePessoaFisica: true, liberadoEm: '2026-12-01' })
    expect(vencimentoDoJob(pf)).toBe('2026-12-31')
    expect(situacaoFinanceira(pf, '2026-12-31')).toBe('A receber')
    expect(situacaoFinanceira(pf, '2027-01-01')).toBe('Vencido')
  })
  it('pessoa física não liberada = Em produção', () => {
    expect(situacaoFinanceira(job({ clientePessoaFisica: true }), HOJE)).toBe('Em produção')
  })
  it('"sem emissão" funciona como pessoa física', () => {
    const sem = job({ documentoFiscal: 'sem', liberadoEm: '2026-12-01' })
    expect(situacaoFinanceira(sem, '2026-12-31')).toBe('A receber')
    expect(situacaoFinanceira(sem, '2027-01-01')).toBe('Vencido')
    expect(situacaoFinanceira(job({ documentoFiscal: 'sem' }), HOJE)).toBe('Em produção')
  })
  it('PJ já Pago e ainda sem nota = Pago', () => {
    expect(situacaoFinanceira(job({ pagamentos: [brl(10000)] }), HOJE)).toBe('Pago')
  })
  it('valor zero (cortesia) não tem situação', () => {
    expect(situacaoFinanceira(job({ total: brl(0), liberadoEm: '2026-12-08' }), HOJE)).toBeNull()
  })
  it('job cancelado ou com aprovação desfeita não tem situação', () => {
    expect(situacaoFinanceira(job({ ativo: false }), HOJE)).toBeNull()
  })
  it('job em US$ funciona igual', () => {
    const j = job({ total: usd(5000), pagamentos: [usd(1000)], liberadoEm: '2026-12-08' })
    expect(situacaoFinanceira(j, HOJE)).toBe('A faturar')
  })
  it('rejeita "hoje" inválido', () => {
    expect(() => situacaoFinanceira(job(), '2026-13-01')).toThrow()
  })
})

describe('Arquivo e Liberados (R3)', () => {
  const lib = '2026-12-01'
  it('liberado e Pago, A receber ou Vencido vão para o Arquivo', () => {
    expect(jobEstaNoArquivo(job({ liberadoEm: lib, pagamentos: [brl(10000)] }), HOJE)).toBe(true)
    expect(jobEstaNoArquivo(job({ liberadoEm: lib, nota: { vencimento: '2026-12-20' } }), HOJE)).toBe(true)
    expect(jobEstaNoArquivo(job({ liberadoEm: lib, nota: { vencimento: '2026-12-01' } }), HOJE)).toBe(true)
  })
  it('liberado A faturar fica fora do Arquivo e em Liberados', () => {
    const j = job({ liberadoEm: lib })
    expect(jobEstaNoArquivo(j, HOJE)).toBe(false)
    expect(jobEstaEmLiberados(j, HOJE)).toBe(true)
  })
  it('não liberado fica fora dos dois', () => {
    const j = job({ pagamentos: [brl(10000)] })
    expect(jobEstaNoArquivo(j, HOJE)).toBe(false)
    expect(jobEstaEmLiberados(j, HOJE)).toBe(false)
  })
  it('valor zero liberado vai para o Arquivo e sai de Liberados', () => {
    const j = job({ total: brl(0), liberadoEm: lib })
    expect(jobEstaNoArquivo(j, HOJE)).toBe(true)
    expect(jobEstaEmLiberados(j, HOJE)).toBe(false)
  })
  it('valor zero não liberado ou cancelado continua fora', () => {
    expect(jobEstaNoArquivo(job({ total: brl(0) }), HOJE)).toBe(false)
    const cancelado = job({ total: brl(0), liberadoEm: lib, ativo: false })
    expect(jobEstaNoArquivo(cancelado, HOJE)).toBe(false)
    expect(jobEstaEmLiberados(cancelado, HOJE)).toBe(false)
  })
  it('pessoa física liberada "sem emissão" vai para o Arquivo', () => {
    const j = job({ clientePessoaFisica: true, documentoFiscal: 'sem', liberadoEm: lib })
    expect(jobEstaNoArquivo(j, HOJE)).toBe(true)
    expect(jobEstaEmLiberados(j, HOJE)).toBe(false)
  })
  it('job cancelado não aparece em nenhum dos dois', () => {
    const j = job({ ativo: false, liberadoEm: lib })
    expect(jobEstaNoArquivo(j, HOJE)).toBe(false)
    expect(jobEstaEmLiberados(j, HOJE)).toBe(false)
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
  it('a previsão manual vence tudo', () => {
    expect(previsaoRecebimento({ ...base, manual: '2027-02-01', vencimentoNota: '2027-01-01' }, HOJE)).toBe(
      '2027-02-01',
    )
  })
  it('sem manual usa o vencimento da nota', () => {
    expect(previsaoRecebimento({ ...base, vencimentoNota: '2027-01-01' }, HOJE)).toBe('2027-01-01')
  })
  it('antecipado usa a data da aprovação', () => {
    const condicao = { modo: 'antecipado' as const, dias: null, foraOMes: false }
    expect(previsaoRecebimento({ ...base, condicao }, HOJE)).toBe('2026-11-20')
  })
  it('individual usa prazo mais dias corridos', () => {
    expect(previsaoRecebimento(base, HOJE)).toBe('2027-01-04')
  })
  it('mensal usa o fim do mês do prazo mais dias, e 30 sem dias', () => {
    const mensal = { modo: 'mensal' as const, dias: 15, foraOMes: false }
    expect(previsaoRecebimento({ ...base, condicao: mensal }, HOJE)).toBe('2027-01-15')
    expect(previsaoRecebimento({ ...base, condicao: { ...mensal, dias: null } }, HOJE)).toBe('2027-01-30')
  })
  it('sem prazo usa hoje como base', () => {
    expect(previsaoRecebimento({ ...base, prazo: null }, HOJE)).toBe('2027-01-09')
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
