import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import { podeEstornar } from './estorno'
import {
  type EntradaEmissao,
  indicadorAFaturar,
  type JobParaFaturar,
  listasAFaturar,
  MSG_EMISSAO,
  podeEmitir,
  podeRegistrarPendencia,
  rotuloDoBotaoEmitir,
  tituloDaEmissao,
  validarEmissao,
  valoresDaNota,
  vencimentoSugerido,
} from './faturamento'

const HOJE = '2026-12-10'
const cal = criarCalendario()
const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })
const usd = (centavos: number) => ({ centavos, moeda: 'USD' as const })

/** Job base: PJ liberado em 07/12, R$ 100,00, nota por job, ainda sem nota. */
function job(id: string, extra: Partial<JobParaFaturar> = {}): JobParaFaturar {
  return {
    id,
    clienteId: 'c1',
    ativo: true,
    total: brl(10000),
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: '2026-12-07',
    nota: null,
    ...extra,
  }
}

const mensal = { modo: 'mensal' as const, dias: 15, foraOMes: false }
const antecipado = { modo: 'antecipado' as const, dias: null, foraOMes: false }

describe('quem emite, registra pendência e estorna (R7)', () => {
  it('coordenação, comercial e financeiro emitem e cuidam da pendência', () => {
    for (const perfil of ['coordenacao', 'comercial', 'financeiro'] as const) {
      expect(podeEmitir(perfil)).toBe(true)
      expect(podeRegistrarPendencia(perfil)).toBe(true)
    }
    for (const perfil of ['executor', null] as const) {
      expect(podeEmitir(perfil)).toBe(false)
      expect(podeRegistrarPendencia(perfil)).toBe(false)
    }
  })
  it('só coordenação e financeiro estornam a nota', () => {
    expect(podeEstornar('coordenacao')).toBe(true)
    expect(podeEstornar('financeiro')).toBe(true)
    expect(podeEstornar('comercial')).toBe(false)
  })
})

describe('listas a faturar (R1, R2)', () => {
  const listas = (jobs: JobParaFaturar[]) => listasAFaturar(jobs, HOJE, cal)

  it('ficam fora: não liberado, já com nota, pessoa física, "sem emissão", valor zero e cancelado', () => {
    const { mensais, porJob } = listas([
      job('entra'),
      job('naoLiberado', { liberadoEm: null }),
      job('comNota', { nota: { vencimento: '2027-01-06' } }),
      job('pf', { clientePessoaFisica: true }),
      job('sem', { documentoFiscal: 'sem' }),
      job('zero', { total: brl(0) }),
      job('cancelado', { ativo: false }),
    ])
    expect(porJob.map((j) => j.id)).toEqual(['entra'])
    expect(mensais).toEqual([])
  })
  it('antecipado só entra depois do recebimento, por job e com o valor cheio, mesmo pago', () => {
    const { porJob } = listas([
      job('semRecebimento', { condicao: antecipado }),
      job('pago', { condicao: antecipado, liberadoEm: null, pagamentos: [brl(10000)] }),
    ])
    expect(porJob.map((j) => j.id)).toEqual(['pago'])
    expect(porJob[0].saldo).toEqual(brl(10000))
  })
  it('empresa que pagou antes da nota (ou teve a nota paga estornada) continua na lista', () => {
    const { porJob } = listas([job('pago', { pagamentos: [brl(10000)] })])
    expect(porJob.map((j) => [j.id, j.saldo])).toEqual([['pago', brl(10000)]])
  })
  it('mensal agrupa por cliente e mês da liberação', () => {
    const { mensais, porJob } = listas([
      job('a', { condicao: mensal, liberadoEm: '2026-11-10' }),
      job('b', { condicao: mensal, liberadoEm: '2026-11-30' }),
      job('c', { condicao: mensal, liberadoEm: '2026-12-01' }),
      job('d', { condicao: mensal, liberadoEm: '2026-11-15', clienteId: 'c2' }),
      job('avulso'),
    ])
    expect(mensais.map((g) => [g.clienteId, g.mes, g.jobs.map((j) => j.id)])).toEqual([
      ['c1', '2026-11', ['a', 'b']],
      ['c1', '2026-12', ['c']],
      ['c2', '2026-11', ['d']],
    ])
    expect(mensais[0].saldos.BRL).toBe(20000)
    expect(porJob.map((j) => j.id)).toEqual(['avulso'])
  })
  it('mesmo cliente e mês em duas moedas vira uma linha por moeda', () => {
    const { mensais } = listas([
      job('r1', { condicao: mensal }),
      job('u1', { condicao: mensal, total: usd(5000), documentoFiscal: 'invoice' }),
      job('r2', { condicao: mensal }),
    ])
    expect(mensais.map((g) => g.jobs.map((j) => j.id))).toEqual([['r1', 'r2'], ['u1']])
    expect(mensais[0].saldos).toEqual({ BRL: 20000, USD: 0, EUR: 0, CAD: 0 })
    expect(mensais[1].saldos).toEqual({ BRL: 0, USD: 5000, EUR: 0, CAD: 0 })
  })
  it('stand by não muda nada', () => {
    const parado = { ...job('parado'), emStandBy: true }
    expect(listas([parado]).porJob.map((j) => j.id)).toEqual(['parado'])
  })
  it('o indicador soma por moeda, sem misturar', () => {
    expect(indicadorAFaturar([job('a'), job('b'), job('u', { total: usd(700) })])).toEqual({
      BRL: 20000,
      USD: 700,
      EUR: 0,
      CAD: 0,
    })
  })
})

describe('vencimento sugerido (R5)', () => {
  const trinta = { modo: 'nota' as const, dias: 30, foraOMes: false }

  it('conta da emissão e passa o fim de semana para a segunda', () => {
    expect(vencimentoSugerido('2026-12-10', trinta, cal)).toBe('2027-01-11')
  })
  it('emissão numa sexta antes de feriado: o dia seguinte pula o fim de semana e o feriado', () => {
    // Sexta 30/10/2026 + 3 dias = segunda 02/11 (Finados).
    expect(vencimentoSugerido('2026-10-30', { ...trinta, dias: 3 }, cal)).toBe('2026-11-03')
    // Sexta 24/12/2027 + 1 dia = sábado 25/12 (Natal).
    expect(vencimentoSugerido('2027-12-24', { ...trinta, dias: 1 }, cal)).toBe('2027-12-27')
  })
  it('sem data de emissão não sugere', () => {
    expect(vencimentoSugerido(null, trinta, cal)).toBeNull()
  })
})

describe('validar a emissão (R4, R6)', () => {
  const um = { clienteId: 'c1', moeda: 'BRL' as const, pendenciaAberta: false, notaEmVigor: false }
  const validar = (resto: Partial<EntradaEmissao> = {}) =>
    validarEmissao({ numero: '123', emissao: HOJE, jobs: [um], ...resto })

  it('tudo certo não tem mensagem', () => {
    expect(validar()).toEqual([])
    expect(validar({ jobs: [um, um] })).toEqual([])
  })
  it('sem número ou só com espaços', () => {
    expect(validar({ numero: '' })).toEqual([MSG_EMISSAO.numero])
    expect(validar({ numero: '   ' })).toEqual(['Informe o número da nota/fatura'])
  })
  it('sem data de emissão ou com data que não existe', () => {
    expect(validar({ emissao: null })).toEqual([MSG_EMISSAO.emissao])
    expect(validar({ emissao: '' })).toEqual([MSG_EMISSAO.emissao])
    expect(validar({ emissao: '2026-02-31' })).toEqual([MSG_EMISSAO.emissao])
  })
  it('clientes diferentes e real com dólar não entram juntos', () => {
    expect(validar({ jobs: [um, { ...um, clienteId: 'c2' }] })).toEqual([MSG_EMISSAO.clientes])
    expect(validar({ jobs: [um, { ...um, moeda: 'USD' }] })).toEqual([MSG_EMISSAO.moedas])
  })
  it('pendência aberta e job já com nota', () => {
    expect(validar({ jobs: [um, { ...um, pendenciaAberta: true }] })).toEqual([MSG_EMISSAO.pendencia])
    expect(validar({ jobs: [{ ...um, notaEmVigor: true }] })).toEqual([MSG_EMISSAO.jaTemNota])
  })
  it('mostra tudo o que falta', () => {
    expect(validar({ numero: '', emissao: null })).toEqual([MSG_EMISSAO.numero, MSG_EMISSAO.emissao])
  })
})

describe('valores da nota (R4)', () => {
  it('três jobs somam e cada um entra com o seu valor', () => {
    const nota = valoresDaNota([
      { id: 'a', total: brl(10000) },
      { id: 'b', total: brl(2550) },
      { id: 'c', total: brl(1) },
    ])
    expect(nota.total).toEqual(brl(12551))
    expect(nota.vinculos).toEqual([
      { jobId: 'a', valor: brl(10000) },
      { jobId: 'b', valor: brl(2550) },
      { jobId: 'c', valor: brl(1) },
    ])
  })
  it('job em dólar sozinho dá invoice em US$', () => {
    expect(valoresDaNota([{ id: 'u', total: usd(5000) }]).total).toEqual(usd(5000))
  })
  it('sem job ou com moedas diferentes é erro', () => {
    expect(() => valoresDaNota([])).toThrow()
    expect(() =>
      valoresDaNota([
        { id: 'a', total: brl(1) },
        { id: 'u', total: usd(1) },
      ]),
    ).toThrow()
  })
})

describe('nomes de nota e invoice (R3, R10)', () => {
  it('título da janela', () => {
    expect(tituloDaEmissao('nota')).toBe('Emitir nota fiscal')
    expect(tituloDaEmissao('invoice')).toBe('Emitir invoice/fatura')
  })
  it('botão da lista', () => {
    expect(rotuloDoBotaoEmitir('nota', false)).toBe('Emitir nota')
    expect(rotuloDoBotaoEmitir('invoice', false)).toBe('Emitir invoice')
    expect(rotuloDoBotaoEmitir('nota', true)).toBe('Emitir nota do mês')
    expect(rotuloDoBotaoEmitir('invoice', true)).toBe('Emitir nota do mês')
  })
})
