import { describe, expect, it } from 'vitest'
import { formatarDinheiro } from '../formato'
import { lerParcelas, MSG_PARCELAS } from '../parcelas'
import {
  avisosPorOpcao,
  type CondicaoDoOrcamento,
  conferirNaAprovacao,
  lerParcelasCombinadas,
  MSG_PARCELAS_DO_ORCAMENTO,
  msgSomaPassaDoValor,
  type ParcelaCombinada,
  parcelasAoMudarCondicao,
  parcelasDeLinhas,
  parcelasDoJob,
  parcelasParaEnvio,
  podeCombinarParcelas,
  prazosDaCondicao,
  ultimaParcela,
} from './parcelasDoOrcamento'

const d3060: CondicaoDoOrcamento = { modo: 'nota', parcelasDias: [30, 60] }
const d306090: CondicaoDoOrcamento = { modo: 'nota', parcelasDias: [30, 60, 90] }
const d30: CondicaoDoOrcamento = { modo: 'nota', parcelasDias: null }
const aVista: CondicaoDoOrcamento = { modo: 'antecipado', parcelasDias: null }
const mensal: CondicaoDoOrcamento = { modo: 'mensal', parcelasDias: null }
const outroPrazo: CondicaoDoOrcamento = { modo: 'nota', parcelasDias: [] }

/** Parcelas combinadas com os valores em reais das anteriores; a última fica sem valor. */
function comb(...reais: number[]): ParcelaCombinada[] {
  return [
    ...reais.map((v, i) => ({ numero: i + 1, valor: Math.round(v * 100) })),
    { numero: reais.length + 1, valor: null },
  ]
}
const reais = (centavos: number) => formatarDinheiro(centavos, 'BRL')

describe('última parcela (P-49)', () => {
  it('R$ 3.000,00 em 30/60/90 com 1.000,00 + 1.200,00: a última é R$ 800,00', () => {
    expect(ultimaParcela(comb(1000, 1200), 300000)).toEqual({ ok: true, valor: 80000 })
  })

  it('R$ 1.000,01 com 333,33 + 333,33: a última é R$ 333,35, em centavos inteiros', () => {
    expect(ultimaParcela(comb(333.33, 333.33), 100001)).toEqual({ ok: true, valor: 33335 })
  })

  it('R$ 0,02 com uma anterior de R$ 0,01: sobra R$ 0,01', () => {
    expect(ultimaParcela(comb(0.01), 2)).toEqual({ ok: true, valor: 1 })
  })

  it('soma das anteriores igual ao total recusa (última seria zero), com os dois valores na frase', () => {
    const r = ultimaParcela(comb(1000, 1200), 220000)
    expect(r).toEqual({ ok: false, motivo: 'semSobra', mensagem: msgSomaPassaDoValor(220000, 220000) })
    expect(msgSomaPassaDoValor(220000, 220000)).toBe(
      `A soma das parcelas (${reais(220000)}) precisa ficar abaixo do valor aprovado (${reais(220000)}). Corrija as parcelas do orçamento.`,
    )
  })

  it('soma das anteriores maior que o total recusa', () => {
    const r = ultimaParcela(comb(2000, 1000), 250000)
    expect(r).toMatchObject({ ok: false, motivo: 'semSobra' })
    if (!r.ok) {
      expect(r.mensagem).toContain(reais(300000))
      expect(r.mensagem).toContain(reais(250000))
    }
  })

  it('total R$ 0,01 com uma anterior de R$ 0,01 recusa', () => {
    expect(ultimaParcela(comb(0.01), 1)).toMatchObject({ ok: false, motivo: 'semSobra' })
  })

  it('valor zero (trabalho sem cobrança) não tem parcelas', () => {
    expect(ultimaParcela(comb(10), 0)).toEqual({
      ok: false,
      motivo: 'semCobranca',
      mensagem: 'Trabalho sem cobrança não tem parcelas.',
    })
  })

  it('parcela mal montada: anterior sem valor, anterior zero e última com valor', () => {
    expect(
      ultimaParcela(
        [
          { numero: 1, valor: null },
          { numero: 2, valor: null },
        ],
        1000,
      ),
    ).toMatchObject({
      ok: false,
      motivo: 'invalida',
      mensagem: MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores,
    })
    expect(
      ultimaParcela(
        [
          { numero: 1, valor: 0 },
          { numero: 2, valor: null },
        ],
        1000,
      ),
    ).toMatchObject({
      ok: false,
      mensagem: MSG_PARCELAS.maiorQueZero,
    })
    expect(
      ultimaParcela(
        [
          { numero: 1, valor: 100 },
          { numero: 2, valor: 200 },
        ],
        1000,
      ),
    ).toMatchObject({
      ok: false,
      mensagem: MSG_PARCELAS_DO_ORCAMENTO.ultimaSemValor,
    })
  })

  it('a ordem da lista não importa: vale o número da parcela', () => {
    const embaralhada: ParcelaCombinada[] = [
      { numero: 3, valor: null },
      { numero: 2, valor: 120000 },
      { numero: 1, valor: 100000 },
    ]
    expect(ultimaParcela(embaralhada, 300000)).toEqual({ ok: true, valor: 80000 })
  })

  it('sem parcelas combinadas ou valor com centavo quebrado é erro de uso', () => {
    expect(() => ultimaParcela([], 1000)).toThrow(RangeError)
    expect(() => ultimaParcela(comb(1), 10.5)).toThrow(RangeError)
    expect(() =>
      ultimaParcela(
        [
          { numero: 1, valor: 10.5 },
          { numero: 2, valor: null },
        ],
        1000,
      ),
    ).toThrow(RangeError)
  })
})

describe('parcelas do job (espelho do gatilho do banco)', () => {
  it('30/60/90 com 1.000,00 e 1.200,00 em R$ 3.000,00: 1.000,00, 1.200,00 e 800,00 nos dias 30, 60 e 90', () => {
    expect(parcelasDoJob(comb(1000, 1200), 300000, [30, 60, 90])).toEqual({
      ok: true,
      parcelas: [
        { numero: 1, dias: 30, valor: 100000 },
        { numero: 2, dias: 60, valor: 120000 },
        { numero: 3, dias: 90, valor: 80000 },
      ],
    })
  })

  it('o resultado passa em lerParcelas: soma igual ao total e dias crescentes', () => {
    const r = parcelasDoJob(comb(333.33, 333.33), 100001, [30, 60, 90])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const lido = lerParcelas(
      r.parcelas.map((p) => ({ diasTexto: String(p.dias), valorTexto: (p.valor / 100).toFixed(2).replace('.', ',') })),
      100001,
      { modo: 'nota', dias: 30, parcelasDias: [30, 60, 90], clientePessoaFisica: false },
    )
    expect(lido).toMatchObject({ ok: true, padrao: false })
    if (lido.ok) expect(lido.parcelas).toEqual(r.parcelas)
    expect(r.parcelas.reduce((s, p) => s + p.valor, 0)).toBe(100001)
  })

  it('sem parcelas combinadas, nada é gravado: o job nasce sem job_parcelas (P-48)', () => {
    expect(parcelasDoJob([], 300000, [30, 60, 90])).toEqual({ ok: true, parcelas: [] })
    expect(parcelasDoJob([], 0, [30, 60])).toEqual({ ok: true, parcelas: [] })
  })

  it('valor zero com parcelas combinadas recusa', () => {
    expect(parcelasDoJob(comb(100), 0, [30, 60])).toEqual({ ok: false, mensagem: MSG_PARCELAS.semCobranca })
  })

  it('número de parcelas diferente do número de prazos recusa (condição trocada)', () => {
    expect(parcelasDoJob(comb(1000, 1200), 300000, [30, 60])).toEqual({
      ok: false,
      mensagem: MSG_PARCELAS_DO_ORCAMENTO.outraCondicao,
    })
    expect(parcelasDoJob(comb(1000), 300000, [30, 60, 90])).toMatchObject({ ok: false })
  })

  it('condição sem prazos de parcela recusa', () => {
    expect(parcelasDoJob(comb(1000), 300000, [])).toEqual({ ok: false, mensagem: MSG_PARCELAS.soNotaPorJob })
    expect(parcelasDoJob(comb(1000), 300000, [30])).toEqual({ ok: false, mensagem: MSG_PARCELAS.soNotaPorJob })
  })

  it('sem sobra recusa com a frase do P-49', () => {
    expect(parcelasDoJob(comb(1000, 1200), 220000, [30, 60, 90])).toEqual({
      ok: false,
      mensagem: msgSomaPassaDoValor(220000, 220000),
    })
  })
})

describe('opções, mínimo e ajustes (a função só recebe o total já calculado)', () => {
  it('opção 1 de R$ 3.000,00 passa e opção 2 de R$ 1.500,00 é recusada com anteriores 1.000,00 + 1.000,00', () => {
    const combinadas = comb(1000, 1000)
    expect(ultimaParcela(combinadas, 300000)).toEqual({ ok: true, valor: 100000 })
    expect(ultimaParcela(combinadas, 150000)).toMatchObject({ ok: false, motivo: 'semSobra' })
    expect(
      avisosPorOpcao(combinadas, [
        { rotulo: 'Opção 1', total: 300000 },
        { rotulo: 'Opção 2', total: 150000 },
      ]),
    ).toEqual(['Na Opção 2 a soma das parcelas passa do valor.'])
  })

  it('total de R$ 800,00 que sobe para o mínimo do cliente de R$ 1.000,00: a última sobe, as digitadas não', () => {
    const combinadas = comb(300)
    expect(ultimaParcela(combinadas, 80000)).toEqual({ ok: true, valor: 50000 })
    expect(ultimaParcela(combinadas, 100000)).toEqual({ ok: true, valor: 70000 })
    expect(combinadas[0].valor).toBe(30000)
  })

  it('desconto e total manual mudam só a última', () => {
    const combinadas = comb(500, 500)
    expect(ultimaParcela(combinadas, 200000)).toEqual({ ok: true, valor: 100000 })
    expect(ultimaParcela(combinadas, 180000)).toEqual({ ok: true, valor: 80000 })
    expect(ultimaParcela(combinadas, 150000)).toEqual({ ok: true, valor: 50000 })
  })

  it('avisosPorOpcao: sem parcelas combinadas e opção de valor zero não avisam', () => {
    expect(avisosPorOpcao([], [{ rotulo: 'Opção 1', total: 100 }])).toEqual([])
    expect(avisosPorOpcao(comb(100), [{ rotulo: 'Opção 1', total: 0 }])).toEqual([])
    expect(avisosPorOpcao(comb(100), [])).toEqual([])
  })
})

describe('quem pode combinar parcelas (P-47)', () => {
  const pode = (condicao: CondicaoDoOrcamento, pf = false, interno = false) =>
    podeCombinarParcelas({ condicao, clientePessoaFisica: pf, orcamentoInterno: interno })

  it('verdadeiro para 30/60 e 30/60/90 de empresa', () => {
    expect(pode(d3060)).toBe(true)
    expect(pode(d306090)).toBe(true)
  })

  it('falso para "30 dias", "À vista", "Faturamento mensal" e "Outro prazo"', () => {
    expect(pode(d30)).toBe(false)
    expect(pode(aVista)).toBe(false)
    expect(pode(mensal)).toBe(false)
    expect(pode(outroPrazo)).toBe(false)
    expect(pode({ modo: 'nota', parcelasDias: [30] })).toBe(false)
  })

  it('falso para pessoa física e para orçamento interno', () => {
    expect(pode(d3060, true)).toBe(false)
    expect(pode(d3060, false, true)).toBe(false)
  })

  it('modo mensal ou antecipado com prazos gravados não tem parcelas', () => {
    expect(pode({ modo: 'mensal', parcelasDias: [30, 60] })).toBe(false)
    expect(pode({ modo: 'antecipado', parcelasDias: [30, 60] })).toBe(false)
  })

  it('prazosDaCondicao devolve cópia dos prazos só para nota com 2 ou mais', () => {
    expect(prazosDaCondicao(d306090)).toEqual([30, 60, 90])
    expect(prazosDaCondicao(d30)).toBeNull()
    expect(prazosDaCondicao(outroPrazo)).toBeNull()
    expect(prazosDaCondicao({ modo: 'mensal', parcelasDias: [30, 60] })).toBeNull()
    expect(prazosDaCondicao({ modo: 'nota', parcelasDias: Array.from({ length: 13 }, (_, i) => i + 1) })).toBeNull()
  })
})

describe('lerParcelasCombinadas (P-48)', () => {
  it('"1.000,50" vira 100050 centavos e a última fica sem valor', () => {
    expect(lerParcelasCombinadas(['1.000,50', '200'], 3)).toEqual({
      ok: true,
      parcelas: [
        { numero: 1, valor: 100050 },
        { numero: 2, valor: 20000 },
        { numero: 3, valor: null },
      ],
    })
  })

  it('vazio recusa', () => {
    expect(lerParcelasCombinadas([''], 2)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores],
    })
    expect(lerParcelasCombinadas(['   '], 2)).toMatchObject({ ok: false })
  })

  it('zero e negativo recusam com "maior que zero"', () => {
    expect(lerParcelasCombinadas(['0'], 2)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.maiorQueZero] })
    expect(lerParcelasCombinadas(['0,00'], 2)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.maiorQueZero] })
    expect(lerParcelasCombinadas(['-10'], 2)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.maiorQueZero] })
  })

  it('3 casas decimais recusam, sem arredondar', () => {
    expect(lerParcelasCombinadas(['1.000,001'], 2)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.casas] })
  })

  it('texto livre e valor grande demais recusam', () => {
    expect(lerParcelasCombinadas(['abc'], 2)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.valorInvalido] })
    expect(lerParcelasCombinadas(['999999999999999'], 2)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.valorGrande] })
  })

  it('mensagem repetida aparece uma vez; mensagens diferentes aparecem todas', () => {
    expect(lerParcelasCombinadas(['', ''], 3)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores],
    })
    expect(lerParcelasCombinadas(['', '0'], 3)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores, MSG_PARCELAS.maiorQueZero],
    })
  })

  it('quantidade de textos diferente de "parcelas menos uma" é erro de uso', () => {
    expect(() => lerParcelasCombinadas(['1', '2'], 2)).toThrow(RangeError)
    expect(() => lerParcelasCombinadas([], 1)).toThrow(RangeError)
    expect(() => lerParcelasCombinadas([], 13)).toThrow(RangeError)
  })
})

describe('conferirNaAprovacao (P-47, P-49, P-52)', () => {
  const base = { condicao: d306090, clientePessoaFisica: false }

  it('sem parcelas combinadas aprova sempre (padrão da condição)', () => {
    expect(conferirNaAprovacao({ ...base, combinadas: [], valorAprovado: 100000 })).toEqual({ ok: true })
    expect(conferirNaAprovacao({ ...base, combinadas: [], valorAprovado: 0 })).toEqual({ ok: true })
    expect(
      conferirNaAprovacao({ combinadas: [], valorAprovado: 5, condicao: aVista, clientePessoaFisica: true }),
    ).toEqual({ ok: true })
  })

  it('com sobra aprova', () => {
    expect(conferirNaAprovacao({ ...base, combinadas: comb(1000, 1200), valorAprovado: 300000 })).toEqual({ ok: true })
  })

  it('última sem sobra recusa com a frase', () => {
    expect(conferirNaAprovacao({ ...base, combinadas: comb(1000, 1200), valorAprovado: 220000 })).toEqual({
      ok: false,
      mensagem: msgSomaPassaDoValor(220000, 220000),
    })
  })

  it('valor zero recusa', () => {
    expect(conferirNaAprovacao({ ...base, combinadas: comb(1000, 1200), valorAprovado: 0 })).toEqual({
      ok: false,
      mensagem: 'Trabalho sem cobrança não tem parcelas.',
    })
  })

  it('condição trocada no cadastro depois de gravar (outro número de prazos) recusa', () => {
    expect(
      conferirNaAprovacao({ ...base, condicao: d3060, combinadas: comb(1000, 1200), valorAprovado: 300000 }),
    ).toEqual({
      ok: false,
      mensagem: MSG_PARCELAS_DO_ORCAMENTO.outraCondicao,
    })
  })

  it('condição sem prazos de parcela e pessoa física recusam', () => {
    expect(conferirNaAprovacao({ ...base, condicao: d30, combinadas: comb(1000), valorAprovado: 300000 })).toEqual({
      ok: false,
      mensagem: MSG_PARCELAS.soNotaPorJob,
    })
    expect(
      conferirNaAprovacao({ ...base, clientePessoaFisica: true, combinadas: comb(1000, 1200), valorAprovado: 300000 }),
    ).toEqual({
      ok: false,
      // T-190: diz o que fazer, porque a caixa de parcelas não aparece para pessoa física.
      mensagem: MSG_PARCELAS_DO_ORCAMENTO.pessoaFisica,
    })
  })
})

describe('parcelasAoMudarCondicao (P-52)', () => {
  it('30/60 para 30/60 mantém', () => {
    const combinadas = comb(1000)
    expect(parcelasAoMudarCondicao(combinadas, d3060, false)).toEqual(combinadas)
  })

  it('30/60 para 30/60/90 limpa (quantidade diferente)', () => {
    expect(parcelasAoMudarCondicao(comb(1000), d306090, false)).toEqual([])
  })

  it('para "30 dias", "À vista", mensal ou cliente pessoa física limpa', () => {
    expect(parcelasAoMudarCondicao(comb(1000), d30, false)).toEqual([])
    expect(parcelasAoMudarCondicao(comb(1000), aVista, false)).toEqual([])
    expect(parcelasAoMudarCondicao(comb(1000), mensal, false)).toEqual([])
    expect(parcelasAoMudarCondicao(comb(1000), d3060, true)).toEqual([])
  })

  it('sem parcelas combinadas continua sem', () => {
    expect(parcelasAoMudarCondicao([], d3060, false)).toEqual([])
  })

  it('devolve cópia, não a mesma lista', () => {
    const combinadas = comb(1000)
    expect(parcelasAoMudarCondicao(combinadas, d3060, false)).not.toBe(combinadas)
  })
})

describe('ida e volta com o banco', () => {
  it('centavos viram texto decimal exato e a última vai nula', () => {
    expect(parcelasParaEnvio(comb(1000, 1200.5))).toEqual([
      { numero: 1, valor: '1000.00' },
      { numero: 2, valor: '1200.50' },
      { numero: 3, valor: null },
    ])
    expect(parcelasParaEnvio(comb(0.05))[0].valor).toBe('0.05')
    expect(parcelasParaEnvio([])).toEqual([])
  })

  it('do banco volta em centavos, em ordem de número, aceitando texto ou número', () => {
    expect(
      parcelasDeLinhas([
        { numero: 3, valor: null },
        { numero: 2, valor: 1200.5 },
        { numero: 1, valor: '1000.00' },
      ]),
    ).toEqual([
      { numero: 1, valor: 100000 },
      { numero: 2, valor: 120050 },
      { numero: 3, valor: null },
    ])
    expect(parcelasDeLinhas(null)).toEqual([])
    expect(parcelasDeLinhas(undefined)).toEqual([])
  })

  it('ida e volta devolve as mesmas parcelas', () => {
    const combinadas = comb(333.33, 1.01)
    expect(parcelasDeLinhas(parcelasParaEnvio(combinadas))).toEqual(combinadas)
  })

  it('valor com mais de 2 casas vindo do banco é recusado', () => {
    expect(() => parcelasDeLinhas([{ numero: 1, valor: '1.001' }])).toThrow()
  })
})
