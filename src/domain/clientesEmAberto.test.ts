import { describe, expect, it } from 'vitest'
import { emAbertoPorCliente, type JobEmAberto, textoEmAberto } from './clientesEmAberto'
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
