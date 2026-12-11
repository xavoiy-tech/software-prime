import { describe, expect, it } from 'vitest'
import {
  emAbertoPorCliente,
  type JobEmAberto,
  jobsEmAbertoDasLeituras,
  type LinhaJobEmAberto,
  type LinhaRecebimentoEmAberto,
  textoEmAberto,
} from './clientesEmAberto'
import type { Moeda, Valor } from './dinheiro'
import { formatarDinheiro } from './formato'

const brl = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })
const fora = (centavos: number): Valor => ({ centavos, moeda: 'USD' as never })

function job(parcial: Partial<JobEmAberto> = {}): JobEmAberto {
  return { clienteId: 'a', ativo: true, total: brl(100000), recebimentos: [], ...parcial }
}

const textoDe = (jobs: JobEmAberto[], id = 'a') => textoEmAberto(emAbertoPorCliente(jobs).get(id)?.emAberto)
const ZERO = formatarDinheiro(0, 'BRL')
const reais = (centavos: number) => formatarDinheiro(centavos, 'BRL')

describe('em aberto por cliente', () => {
  it('job sem pagamento deve o total; com pagamento parcial, o que falta', () => {
    expect(textoDe([job()])).toBe(reais(100000))
    expect(textoDe([job({ recebimentos: [brl(40000)] })])).toBe(reais(60000))
  })

  it('soma os jobs do mesmo cliente e separa os clientes', () => {
    const jobs = [job(), job({ total: brl(5000) }), job({ clienteId: 'b', total: brl(700) })]
    expect(textoDe(jobs, 'a')).toBe(reais(105000))
    expect(textoDe(jobs, 'b')).toBe(reais(700))
  })

  it('o texto é só em reais, sem outra moeda ao lado', () => {
    const jobs = [job({ recebimentos: [brl(40000)] }), job({ total: brl(5000) })]
    expect(textoDe(jobs)).toBe(reais(65000))
  })

  it('pago a mais não vira crédito nem abate outro job', () => {
    const pagoAMais = job({ recebimentos: [brl(150000)] })
    expect(textoDe([pagoAMais])).toBe(ZERO)
    expect(textoDe([pagoAMais, job({ total: brl(5000) })])).toBe(reais(5000))
  })

  it('cancelado ou com aprovação desfeita não conta', () => {
    expect(textoDe([job({ ativo: false })])).toBe(ZERO)
    expect(emAbertoPorCliente([job({ ativo: false })]).get('a')?.comErro).toBe(0)
  })

  it('job de valor zero tem saldo zero', () => {
    expect(textoDe([job({ total: brl(0) })])).toBe(ZERO)
  })

  it('pagamento ou total fora do real deixa só aquele job fora e conta o erro', () => {
    const r = emAbertoPorCliente([job({ recebimentos: [fora(100)] }), job({ total: brl(5000) })]).get('a')
    expect(r?.comErro).toBe(1)
    expect(textoEmAberto(r?.emAberto)).toBe(reais(5000))
  })

  it('total ou moeda inválidos não derrubam a lista', () => {
    const jobs = [
      job({ total: brl(10.5) }),
      job({ total: { centavos: 100, moeda: 'XXX' as Moeda } }),
      job({ clienteId: 'b', total: brl(700) }),
    ]
    expect(emAbertoPorCliente(jobs).get('a')?.comErro).toBe(2)
    expect(textoDe(jobs, 'b')).toBe(reais(700))
  })

  it('cliente sem jobs mostra R$ 0,00', () => {
    expect(emAbertoPorCliente([]).size).toBe(0)
    expect(textoDe([])).toBe(ZERO)
  })
})

describe('jobs a partir das leituras leves (T-151)', () => {
  const linha = (parcial: Partial<LinhaJobEmAberto> = {}): LinhaJobEmAberto => ({
    id: 'j1',
    clienteId: 'a',
    valor: '1000.00',
    moeda: 'BRL',
    canceladoEm: null,
    aprovacaoDesfeitaEm: null,
    ...parcial,
  })
  const pago = (
    jobId: string,
    valor: string | number,
    moeda = 'BRL',
    estornadoEm: string | null = null,
  ): LinhaRecebimentoEmAberto => ({ jobId, valor, moeda, estornadoEm })
  const emAberto = (jobs: LinhaJobEmAberto[], recebimentos: LinhaRecebimentoEmAberto[], id = 'a') =>
    emAbertoPorCliente(jobsEmAbertoDasLeituras(jobs, recebimentos)).get(id)

  it('dá o mesmo em aberto da conta direta: total menos o que foi recebido do job', () => {
    expect(textoEmAberto(emAberto([linha()], [pago('j1', '400.00')])?.emAberto)).toBe(reais(60000))
    expect(textoEmAberto(emAberto([linha()], [])?.emAberto)).toBe(reais(100000))
  })

  it('soma só os recebimentos do próprio job e soma os jobs do cliente', () => {
    const jobs = [linha(), linha({ id: 'j2', valor: '50.00' }), linha({ id: 'j3', clienteId: 'b', valor: '7.00' })]
    const recebimentos = [pago('j1', 100), pago('j1', '200.5'), pago('j3', '7.00')]
    expect(emAberto(jobs, recebimentos, 'a')?.emAberto).toBe(100000 - 30050 + 5000)
    expect(emAberto(jobs, recebimentos, 'b')?.emAberto).toBe(0)
  })

  it('job sem valor gravado ou sem cliente fica de fora', () => {
    const jobs = [linha({ valor: null }), linha({ id: 'j2', moeda: null }), linha({ id: 'j3', clienteId: null })]
    expect(jobsEmAbertoDasLeituras(jobs, [])).toEqual([])
  })

  it('recebimento estornado não abate o em aberto', () => {
    const r = [pago('j1', '400.00'), pago('j1', '300.00', 'BRL', '2026-12-01T10:00:00Z')]
    expect(emAberto([linha()], r)?.emAberto).toBe(60000)
  })

  it('recebimento estornado em outra moeda não é erro nem entra na soma', () => {
    const r = emAberto([linha()], [pago('j1', '1.00', 'USD', '2026-12-01T10:00:00Z')])
    expect(r?.comErro).toBe(0)
    expect(r?.emAberto).toBe(100000)
  })

  it('job cancelado ou com a aprovação desfeita fica fora, mesmo com saldo', () => {
    const jobs = [
      linha({ canceladoEm: '2026-12-02T10:00:00Z' }),
      linha({ id: 'j2', aprovacaoDesfeitaEm: '2026-12-02T10:00:00Z' }),
      linha({ id: 'j3', valor: '30.00' }),
    ]
    expect(jobsEmAbertoDasLeituras(jobs.slice(0, 2), [])).toEqual([])
    const r = emAberto(jobs, [])
    expect(r?.emAberto).toBe(3000)
    expect(r?.comErro).toBe(0)
  })

  it('pago a mais não vira crédito', () => {
    expect(emAberto([linha()], [pago('j1', '1500.00')])?.emAberto).toBe(0)
  })

  it('valor, moeda ou recebimento ilegível deixa só aquele job fora e conta o erro', () => {
    const jobs = [
      linha({ valor: 'abc' }),
      linha({ id: 'j2', moeda: 'USD' }),
      linha({ id: 'j3' }),
      linha({ id: 'j4', valor: '30.00' }),
    ]
    const r = emAberto(jobs, [pago('j3', '1.00', 'USD')])
    expect(r?.comErro).toBe(3)
    expect(r?.emAberto).toBe(3000)
  })
})
