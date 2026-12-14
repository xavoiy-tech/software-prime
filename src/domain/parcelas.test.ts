import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  BASE_VENCIMENTO_PADRAO,
  baseDoVencimento,
  type CondicaoDasParcelas,
  contaSempreDaEntrega,
  dataBaseDoVencimento,
  distribuirPagamentos,
  dividirEmParcelas,
  faltaNotaDeParcela,
  lerParcelas,
  MAX_DIAS_DA_PARCELA,
  MAX_PARCELAS,
  MOEDA_DAS_PARCELAS,
  MSG_PARCELAS,
  modosDeEmissao,
  msgSomaDasParcelas,
  naoAntesDaEmissao,
  type Parcela,
  parcelasEfetivas,
  parcelasPadrao,
  parcelasSemNota,
  podeAjustarCobranca,
  podeTerParcelas,
  type RegraDoVencimento,
  regraDaCobranca,
  resumoDasParcelas,
  situacaoDaCobranca,
  textoDasParcelas,
  vencimentoDaParcela,
  vencimentoGravadoDaNotaUnica,
  vencimentoSugeridoDaParcela,
  vencimentosDaNotaUnica,
  versaoDaCobranca,
} from './parcelas'

/** Calendário só com os feriados nacionais de 2026-2027 (25/12 cai em sexta; 20/11 é dia útil, T-165). */
const cal = criarCalendario()

const condicao = (extra: Partial<CondicaoDasParcelas> = {}): CondicaoDasParcelas => ({
  modo: 'nota',
  dias: 30,
  parcelasDias: null,
  clientePessoaFisica: false,
  ...extra,
})
const d3060 = condicao({ parcelasDias: [30, 60] })
const d306090 = condicao({ parcelasDias: [30, 60, 90] })

const entrega: RegraDoVencimento = { modo: 'nota', foraOMes: false, base: 'entrega' }

const p = (numero: number, dias: number, valor: number): Parcela => ({ numero, dias, valor })
const tres = [p(1, 30, 100000), p(2, 60, 100000), p(3, 90, 100000)]

/** O dinheiro sai com espaço inseparável depois do símbolo (como o Intl); nos testes, espaço comum. */
const semNbsp = (s: string) => s.replace(/ /g, ' ')

describe('moeda', () => {
  it('parcela é sempre em reais (T-140)', () => {
    expect(MOEDA_DAS_PARCELAS).toBe('BRL')
  })
})

describe('baseDoVencimento (P-01, P-02)', () => {
  it('sem nada marcado, conta da entrega', () => {
    expect(BASE_VENCIMENTO_PADRAO).toBe('entrega')
    expect(baseDoVencimento(null, null)).toBe('entrega')
  })
  it('o ajuste do job vale sobre o cliente', () => {
    expect(baseDoVencimento('nota', 'entrega')).toBe('nota')
    expect(baseDoVencimento('entrega', 'nota')).toBe('entrega')
  })
  it('job sem ajuste segue o cliente', () => {
    expect(baseDoVencimento(null, 'nota')).toBe('nota')
  })
})

describe('regraDaCobranca (T-171)', () => {
  const foraOMes = { modo: 'nota', foraOMes: true } as const
  const trintaDias = { modo: 'nota', foraOMes: false } as const
  it('"30 dias fora o mês" conta da entrega, mesmo marcado "nota"', () => {
    expect(contaSempreDaEntrega(foraOMes)).toBe(true)
    expect(regraDaCobranca(foraOMes, 'nota')).toEqual({ modo: 'nota', foraOMes: true, base: 'entrega' })
    expect(regraDaCobranca(foraOMes, 'entrega')).toEqual({ modo: 'nota', foraOMes: true, base: 'entrega' })
  })
  it('sem "fora o mês", vale a base marcada', () => {
    expect(contaSempreDaEntrega(trintaDias)).toBe(false)
    expect(regraDaCobranca(trintaDias, 'nota').base).toBe('nota')
    expect(regraDaCobranca(trintaDias, 'entrega').base).toBe('entrega')
  })
  it('faturamento mensal segue a base marcada (pergunta 1 da T-171); em "fora o mês", a entrega', () => {
    expect(regraDaCobranca({ modo: 'mensal', foraOMes: false }, 'nota').base).toBe('nota')
    expect(regraDaCobranca({ modo: 'mensal', foraOMes: true }, 'nota').base).toBe('entrega')
  })
  it('não leva para a regra o que veio a mais na condição', () => {
    expect(regraDaCobranca(condicao({ parcelasDias: [30, 60] }) as never, 'nota')).not.toHaveProperty('dias')
  })
})

describe('dataBaseDoVencimento (P-04)', () => {
  const base = { liberadoEm: '2026-12-05', emissaoNota: '2026-12-10', semEmissao: false }
  it('"entrega" conta da liberação; "nota", da emissão', () => {
    expect(dataBaseDoVencimento({ ...base, base: 'entrega' })).toBe('2026-12-05')
    expect(dataBaseDoVencimento({ ...base, base: 'nota' })).toBe('2026-12-10')
  })
  it('pessoa física ou "sem emissão" conta sempre da liberação', () => {
    expect(dataBaseDoVencimento({ ...base, base: 'nota', semEmissao: true })).toBe('2026-12-05')
  })
  it('base "nota" sem nota emitida fica sem data', () => {
    expect(dataBaseDoVencimento({ ...base, base: 'nota', emissaoNota: null })).toBeNull()
  })
  it('job ainda não liberado (inclusive em stand by) fica sem data', () => {
    expect(dataBaseDoVencimento({ ...base, base: 'entrega', liberadoEm: null })).toBeNull()
  })
  it('data inexistente lança erro', () => {
    expect(() => dataBaseDoVencimento({ ...base, base: 'entrega', liberadoEm: '2026-02-31' })).toThrow()
  })
})

describe('vencimentoDaParcela (dias corridos, próximo dia útil; P-03)', () => {
  it('cai em feriado: passa ao próximo dia útil', () => {
    // 03/10 + 30 = segunda 02/11 (Finados) → terça 03/11
    expect(vencimentoDaParcela('2026-10-03', 30, entrega, cal)).toBe('2026-11-03')
  })
  it('cai na Consciência Negra (20/11): é dia útil, fica (T-165)', () => {
    expect(vencimentoDaParcela('2026-10-21', 30, entrega, cal)).toBe('2026-11-20')
  })
  it('cai em dia útil: fica', () => {
    expect(vencimentoDaParcela('2026-12-05', 60, entrega, cal)).toBe('2027-02-03')
    expect(vencimentoDaParcela('2026-12-05', 90, entrega, cal)).toBe('2027-03-05')
  })
  it('cai no Natal (sexta): vai para segunda 28/12', () => {
    expect(vencimentoDaParcela('2026-11-25', 30, entrega, cal)).toBe('2026-12-28')
  })
  it('cai no Carnaval ou no Corpus Christi: passa ao próximo dia útil (T-154)', () => {
    // 09/01 + 30 = segunda 08/02/2027 (Carnaval) → quarta 10/02
    expect(vencimentoDaParcela('2027-01-09', 30, entrega, cal)).toBe('2027-02-10')
    // 27/04 + 30 = quinta 27/05/2027 (Corpus Christi) → sexta 28/05
    expect(vencimentoDaParcela('2027-04-27', 30, entrega, cal)).toBe('2027-05-28')
  })
  it('"fora o mês": fim do mês da data-base + dias', () => {
    const foraOMes: RegraDoVencimento = { ...entrega, foraOMes: true }
    expect(vencimentoDaParcela('2026-11-10', 30, foraOMes, cal)).toBe('2026-12-30')
    // 0 dias em "fora o mês" vale 30 (P-03, como `vencimentoCliente`)
    expect(vencimentoDaParcela('2026-11-10', 0, foraOMes, cal)).toBe('2026-12-30')
  })
  it('cliente mensal com base "entrega": fim do mês da entrega + dias', () => {
    // 31/12 + 30 = 30/01/2027 (sábado) → 01/02/2027
    const mensal: RegraDoVencimento = { modo: 'mensal', foraOMes: false, base: 'entrega' }
    expect(vencimentoDaParcela('2026-12-10', 30, mensal, cal)).toBe('2027-02-01')
  })
  it('cliente mensal com base "nota": emissão + dias', () => {
    // 10/12 + 30 = 09/01/2027 (sábado) → 11/01/2027
    const mensal: RegraDoVencimento = { modo: 'mensal', foraOMes: true, base: 'nota' }
    expect(vencimentoDaParcela('2026-12-10', 30, mensal, cal)).toBe('2027-01-11')
    // 0 dias no mensal vale 30 (P-03, como `previsaoRecebimento`)
    expect(vencimentoDaParcela('2026-12-10', 0, mensal, cal)).toBe('2027-01-11')
  })
  it('sem "fora o mês" e fora do mensal, 0 dias vence na própria data-base (em dia útil)', () => {
    expect(vencimentoDaParcela('2026-12-07', 0, entrega, cal)).toBe('2026-12-07')
    expect(vencimentoDaParcela('2026-12-05', 0, entrega, cal)).toBe('2026-12-07')
  })
  it('feriado extra cadastrado pela coordenação também conta', () => {
    // 05/12 + 30 = 04/01/2027 (segunda), feriado extra → terça 05/01/2027
    const comExtra = criarCalendario([{ data: '2027-01-04', nome: 'Feriado municipal' }])
    expect(vencimentoDaParcela('2026-12-05', 30, entrega, cal)).toBe('2027-01-04')
    expect(vencimentoDaParcela('2026-12-05', 30, entrega, comExtra)).toBe('2027-01-05')
  })
  it('base "nota" com nota por parcela: cada parcela conta da sua própria nota (P-45)', () => {
    // "30/60": nota da 2ª emitida em 04/01/2027 → 04/01 + 60 = 05/03/2027
    const dataBase = dataBaseDoVencimento({
      base: 'nota',
      liberadoEm: '2026-12-05',
      emissaoNota: '2027-01-04',
      semEmissao: false,
    })
    expect(vencimentoDaParcela(dataBase, 60, { ...entrega, base: 'nota' }, cal)).toBe('2027-03-05')
  })
  it('sem data-base, sem vencimento', () => {
    expect(vencimentoDaParcela(null, 30, entrega, cal)).toBeNull()
  })
  it('dias negativos ou quebrados lançam erro', () => {
    expect(() => vencimentoDaParcela('2026-12-05', -1, entrega, cal)).toThrow()
    expect(() => vencimentoDaParcela('2026-12-05', 1.5, entrega, cal)).toThrow()
  })
})

describe('vencimento sugerido nunca antes da emissão (P-44)', () => {
  // R$ 3.000,00 em "30/60/90", liberado em 05/12/2026: pelas contas, 04/01, 03/02 e 05/03/2027
  const parcelas = parcelasPadrao(300000, d306090)

  it('nota única emitida em 10/03/2027: todas sugerem a própria emissão', () => {
    expect(vencimentosDaNotaUnica(parcelas, '2026-12-05', entrega, '2027-03-10', cal)).toEqual([
      '2027-03-10',
      '2027-03-10',
      '2027-03-10',
    ])
    expect(vencimentoGravadoDaNotaUnica(parcelas, '2026-12-05', entrega, '2027-03-10', cal)).toBe('2027-03-10')
  })
  it('só as parcelas que ficariam antes da emissão mudam', () => {
    expect(vencimentosDaNotaUnica(parcelas, '2026-12-05', entrega, '2027-02-10', cal)).toEqual([
      '2027-02-10',
      '2027-02-10',
      '2027-03-05',
    ])
  })
  it('emissão em sábado: sugere o próximo dia útil', () => {
    // 13/03/2027 é sábado → segunda 15/03/2027
    expect(vencimentoGravadoDaNotaUnica(parcelas, '2026-12-05', entrega, '2027-03-13', cal)).toBe('2027-03-15')
  })
  it('nota da 1ª parcela emitida depois do vencimento calculado', () => {
    expect(vencimentoSugeridoDaParcela('2026-12-05', 30, entrega, '2027-01-20', cal)).toBe('2027-01-20')
    expect(vencimentoSugeridoDaParcela('2026-12-05', 30, entrega, '2026-12-07', cal)).toBe('2027-01-04')
  })
  it('sem vencimento ou sem emissão, fica o calculado', () => {
    expect(naoAntesDaEmissao(null, '2027-03-10', cal)).toBeNull()
    expect(naoAntesDaEmissao('2027-01-04', null, cal)).toBe('2027-01-04')
    expect(naoAntesDaEmissao('2027-01-04', '2027-01-04', cal)).toBe('2027-01-04')
  })
})

describe('dividirEmParcelas (P-05)', () => {
  it('divide igual', () => {
    expect(dividirEmParcelas(300000, 3)).toEqual([100000, 100000, 100000])
  })
  it('o centavo que sobra vai na última', () => {
    expect(dividirEmParcelas(100000, 3)).toEqual([33333, 33333, 33334])
    expect(dividirEmParcelas(100001, 2)).toEqual([50000, 50001])
  })
  it('divide para baixo em centavos (os mesmos casos de scripts/testes-banco/cobranca.sql, espelho do banco)', () => {
    expect(dividirEmParcelas(20000, 3)).toEqual([6666, 6666, 6668])
    expect(dividirEmParcelas(5, 3)).toEqual([1, 1, 3])
  })
  it('total menor que o número de parcelas: uma só', () => {
    expect(dividirEmParcelas(2, 3)).toEqual([2])
  })
  it('valor zero: nenhuma parcela (trabalho sem cobrança)', () => {
    expect(dividirEmParcelas(0, 3)).toEqual([])
    expect(podeTerParcelas({ modo: 'nota', totalCentavos: 0, clientePessoaFisica: false })).toBe(false)
  })
  it('número de parcelas fora de 1 a 12, ou valor negativo ou quebrado, lança erro', () => {
    expect(() => dividirEmParcelas(1000, 0)).toThrow()
    expect(() => dividirEmParcelas(1000, MAX_PARCELAS + 1)).toThrow()
    expect(() => dividirEmParcelas(-1000, 2)).toThrow()
    expect(() => dividirEmParcelas(10.5, 2)).toThrow()
  })
})

describe('podeTerParcelas (P-06)', () => {
  it('só nota por job, com valor, cliente que não é pessoa física', () => {
    expect(podeTerParcelas({ modo: 'nota', totalCentavos: 100, clientePessoaFisica: false })).toBe(true)
    expect(podeTerParcelas({ modo: 'mensal', totalCentavos: 100, clientePessoaFisica: false })).toBe(false)
    expect(podeTerParcelas({ modo: 'antecipado', totalCentavos: 100, clientePessoaFisica: false })).toBe(false)
    expect(podeTerParcelas({ modo: 'nota', totalCentavos: 100, clientePessoaFisica: true })).toBe(false)
  })
})

describe('parcelasPadrao', () => {
  it('"30/60" de R$ 3.000,00: 1.500,00 em 30 e 1.500,00 em 60', () => {
    expect(parcelasPadrao(300000, d3060)).toEqual([p(1, 30, 150000), p(2, 60, 150000)])
  })
  it('"30/60/90": três parcelas', () => {
    expect(parcelasPadrao(300000, d306090)).toEqual(tres)
  })
  it('"30 dias": uma parcela com o valor do job', () => {
    expect(parcelasPadrao(300000, condicao())).toEqual([p(1, 30, 300000)])
  })
  it('antecipado, mensal e pessoa física com "30/60": uma parcela', () => {
    expect(parcelasPadrao(300000, condicao({ modo: 'antecipado', dias: null, parcelasDias: [30, 60] }))).toEqual([
      p(1, 0, 300000),
    ])
    expect(parcelasPadrao(300000, condicao({ modo: 'mensal', parcelasDias: [30, 60] }))).toEqual([p(1, 30, 300000)])
    expect(parcelasPadrao(300000, { ...d3060, clientePessoaFisica: true })).toEqual([p(1, 30, 300000)])
  })
  it('R$ 0,02 em "30/60/90": uma parcela', () => {
    expect(parcelasPadrao(2, d306090)).toEqual([p(1, 30, 2)])
  })
  it('trabalho sem cobrança: nenhuma parcela (P-43)', () => {
    expect(parcelasPadrao(0, d3060)).toEqual([])
  })
})

describe('parcelasEfetivas', () => {
  it('as gravadas valem, na ordem dos números', () => {
    const gravadas = [p(2, 60, 200000), p(1, 30, 100000)]
    expect(parcelasEfetivas(gravadas, 300000, d306090)).toEqual([p(1, 30, 100000), p(2, 60, 200000)])
  })
  it('sem gravadas, as da condição', () => {
    expect(parcelasEfetivas(null, 300000, d3060)).toEqual(parcelasPadrao(300000, d3060))
    expect(parcelasEfetivas([], 300000, d3060)).toEqual(parcelasPadrao(300000, d3060))
  })
})

describe('lerParcelas', () => {
  const linha = (diasTexto: string, valorTexto: string) => ({ diasTexto, valorTexto })

  it('valores livres que somam o valor do job', () => {
    expect(lerParcelas([linha('30', '1.000,00'), linha(' 60 ', '2.000,00')], 300000, d3060)).toEqual({
      ok: true,
      parcelas: [p(1, 30, 100000), p(2, 60, 200000)],
      padrao: false,
    })
  })
  it('uma parcela só, com o valor do job, também vale', () => {
    expect(lerParcelas([linha('45', '3.000,00')], 300000, d3060)).toEqual({
      ok: true,
      parcelas: [p(1, 45, 300000)],
      padrao: false,
    })
  })
  it('soma diferente: mensagem com os dois valores', () => {
    const r = lerParcelas([linha('30', '1.000,00'), linha('60', '1.999,99')], 300000, d3060)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.mensagens).toEqual([msgSomaDasParcelas(299999, 300000)])
    expect(semNbsp(r.mensagens[0])).toBe(
      'A soma das parcelas (R$ 2.999,99) precisa ser igual ao valor do job (R$ 3.000,00).',
    )
  })
  it('dias que não crescem são recusados', () => {
    expect(lerParcelas([linha('60', '1.500,00'), linha('30', '1.500,00')], 300000, d3060)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS.crescentes],
    })
    expect(lerParcelas([linha('30', '1.500,00'), linha('30', '1.500,00')], 300000, d3060)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS.crescentes],
    })
  })
  it('dias vazios ou que não são número inteiro', () => {
    for (const dias of ['', '30,5', '-30', 'trinta']) {
      expect(lerParcelas([linha(dias, '3.000,00')], 300000, d3060)).toEqual({
        ok: false,
        mensagens: [MSG_PARCELAS.dias],
      })
    }
  })
  it('valor zero ou negativo é recusado', () => {
    for (const valor of ['0', '0,00', '-5']) {
      const r = lerParcelas([linha('30', '3.000,00'), linha('60', valor)], 300000, d3060)
      expect(r).toEqual({ ok: false, mensagens: [MSG_PARCELAS.maiorQueZero] })
    }
  })
  it('valor vazio, inválido ou com mais de 2 casas é recusado (sem conferir a soma)', () => {
    expect(lerParcelas([linha('30', '')], 300000, d3060)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.valor] })
    expect(lerParcelas([linha('30', 'abc')], 300000, d3060)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS.valorInvalido],
    })
    expect(lerParcelas([linha('30', '3.000,005')], 300000, d3060)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS.casas],
    })
  })
  it('junta erros diferentes, sem repetir', () => {
    const r = lerParcelas([linha('', '0'), linha('', '0'), linha('10', '')], 300000, d3060)
    expect(r).toEqual({ ok: false, mensagens: [MSG_PARCELAS.dias, MSG_PARCELAS.maiorQueZero, MSG_PARCELAS.valor] })
  })
  it('13 parcelas são recusadas', () => {
    const linhas = Array.from({ length: 13 }, (_, i) => linha(String((i + 1) * 30), '1,00'))
    expect(lerParcelas(linhas, 1300, d3060)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.maximo] })
    expect(MSG_PARCELAS.maximo).toBe('No máximo 12 parcelas.')
  })
  it('lista vazia volta ao padrão da condição', () => {
    expect(lerParcelas([], 300000, d3060)).toEqual({ ok: true, parcelas: parcelasPadrao(300000, d3060), padrao: true })
  })
  it('só nota por job tem parcelas; trabalho sem cobrança, nenhuma', () => {
    const linhas = [linha('30', '1.500,00'), linha('60', '1.500,00')]
    const soNota = { ok: false, mensagens: [MSG_PARCELAS.soNotaPorJob] }
    expect(lerParcelas(linhas, 300000, { ...d3060, modo: 'mensal' })).toEqual(soNota)
    expect(lerParcelas(linhas, 300000, { ...d3060, modo: 'antecipado' })).toEqual(soNota)
    expect(lerParcelas(linhas, 300000, { ...d3060, clientePessoaFisica: true })).toEqual(soNota)
    expect(lerParcelas(linhas, 0, d3060)).toEqual({ ok: false, mensagens: [MSG_PARCELAS.semCobranca] })
  })
})

describe('podeAjustarCobranca (P-07)', () => {
  it('coordenação, comercial e financeiro, só sem nota em vigor', () => {
    for (const perfil of ['coordenacao', 'comercial', 'financeiro'] as const) {
      expect(podeAjustarCobranca(perfil, false)).toBe(true)
      expect(podeAjustarCobranca(perfil, true)).toBe(false)
    }
    expect(podeAjustarCobranca('executor', false)).toBe(false)
    expect(podeAjustarCobranca(null, false)).toBe(false)
  })
})

describe('distribuirPagamentos (P-12, P-25)', () => {
  it('abate na ordem', () => {
    expect(distribuirPagamentos(tres, 150000).map(({ pago, saldo }) => ({ pago, saldo }))).toEqual([
      { pago: 100000, saldo: 0 },
      { pago: 50000, saldo: 50000 },
      { pago: 0, saldo: 100000 },
    ])
  })
  it('na ordem dos números, mesmo vindo fora de ordem', () => {
    const r = distribuirPagamentos([tres[2], tres[0], tres[1]], 100000)
    expect(r.map((x) => [x.numero, x.saldo])).toEqual([
      [1, 0],
      [2, 100000],
      [3, 100000],
    ])
  })
  it('o que passa do total não vira crédito', () => {
    expect(distribuirPagamentos(tres, 320000).every((x) => x.saldo === 0 && x.pago === x.valor)).toBe(true)
  })
  it('nada pago', () => {
    expect(distribuirPagamentos(tres, 0).map((x) => x.saldo)).toEqual([100000, 100000, 100000])
  })
})

describe('parcelasSemNota e modosDeEmissao (P-09, P-11)', () => {
  it('sem nota: todas pedem nota; os dois modos', () => {
    expect(parcelasSemNota(tres, [])).toEqual(tres)
    expect(faltaNotaDeParcela(tres, [])).toBe(true)
    expect(modosDeEmissao(tres, [])).toEqual(['unica', 'parcela'])
  })
  it('nota única em vigor cobre todas', () => {
    expect(parcelasSemNota(tres, [{ parcelaNumero: null }])).toEqual([])
    expect(faltaNotaDeParcela(tres, [{ parcelaNumero: null }])).toBe(false)
    expect(modosDeEmissao(tres, [{ parcelaNumero: null }])).toEqual([])
  })
  it('1ª com nota própria: faltam a 2ª e a 3ª, só por parcela', () => {
    expect(parcelasSemNota(tres, [{ parcelaNumero: 1 }]).map((x) => x.numero)).toEqual([2, 3])
    expect(modosDeEmissao(tres, [{ parcelaNumero: 1 }])).toEqual(['parcela'])
  })
  it('todas com nota própria: nada a faturar', () => {
    const notas = [{ parcelaNumero: 1 }, { parcelaNumero: 2 }, { parcelaNumero: 3 }]
    expect(parcelasSemNota(tres, notas)).toEqual([])
    expect(modosDeEmissao(tres, notas)).toEqual([])
  })
  it('parcela única: só nota única', () => {
    const unica = [p(1, 30, 300000)]
    expect(modosDeEmissao(unica, [])).toEqual(['unica'])
    expect(modosDeEmissao(unica, [{ parcelaNumero: null }])).toEqual([])
  })
  it('trabalho sem cobrança: nada a faturar', () => {
    expect(faltaNotaDeParcela([], [])).toBe(false)
    expect(modosDeEmissao([], [])).toEqual([])
  })
})

describe('nota única com parcelas (P-10, P-15)', () => {
  // R$ 1.000,00 em "30/60/90", liberado em 05/12/2026, nota emitida em 07/12/2026
  const parcelas = parcelasPadrao(100000, d306090)
  const EMISSAO = '2026-12-07'

  it('cada parcela vence na data-base + os seus dias', () => {
    expect(vencimentosDaNotaUnica(parcelas, '2026-12-05', entrega, EMISSAO, cal)).toEqual([
      '2027-01-04',
      '2027-02-03',
      '2027-03-05',
    ])
  })
  it('a nota guarda o vencimento da última parcela', () => {
    expect(vencimentoGravadoDaNotaUnica(parcelas, '2026-12-05', entrega, EMISSAO, cal)).toBe('2027-03-05')
    expect(vencimentoGravadoDaNotaUnica([parcelas[2], parcelas[0]], '2026-12-05', entrega, EMISSAO, cal)).toBe(
      '2027-03-05',
    )
    expect(vencimentoGravadoDaNotaUnica([], '2026-12-05', entrega, EMISSAO, cal)).toBeNull()
  })
  it('sem data-base, sem vencimento', () => {
    expect(vencimentosDaNotaUnica(parcelas, null, entrega, null, cal)).toEqual([null, null, null])
  })
  it('texto da descrição com valores e datas no formato brasileiro', () => {
    const vencimentos = vencimentosDaNotaUnica(parcelas, '2026-12-05', entrega, EMISSAO, cal)
    expect(semNbsp(textoDasParcelas(parcelas, vencimentos))).toBe(
      'Parcelas: 1ª R$ 333,33, vence 04/01/2027; 2ª R$ 333,33, vence 03/02/2027; 3ª R$ 333,34, vence 05/03/2027',
    )
  })
  it('texto sem data e com as parcelas fora de ordem', () => {
    const texto = textoDasParcelas([p(2, 60, 50000), p(1, 30, 150000)], [null, '2027-01-04'])
    expect(semNbsp(texto)).toBe('Parcelas: 1ª R$ 1.500,00, vence 04/01/2027; 2ª R$ 500,00, sem vencimento')
  })
  it('número de vencimentos diferente do de parcelas lança erro', () => {
    expect(() => textoDasParcelas(parcelas, ['2027-01-04'])).toThrow()
  })
})

describe('resumoDasParcelas (P-12)', () => {
  const vencimentos = ['2027-02-02', '2027-02-03', '2027-03-05']

  it('1ª vencida ontem e paga, 2ª vence hoje: nada vencido, próxima é a 2ª', () => {
    const r = resumoDasParcelas({ parcelas: tres, vencimentos, pagoCentavos: 100000, hoje: '2027-02-03' })
    expect(r.parcelas.map((x) => x.situacao)).toEqual(['paga', 'a vencer', 'a vencer'])
    expect(r.temVencida).toBe(false)
    expect(r.proxima?.numero).toBe(2)
    expect(r.proximoVencimento).toBe('2027-02-03')
  })
  it('2ª venceu ontem com saldo: vencida', () => {
    const r = resumoDasParcelas({ parcelas: tres, vencimentos, pagoCentavos: 150000, hoje: '2027-02-04' })
    expect(r.parcelas.map((x) => x.situacao)).toEqual(['paga', 'vencida', 'a vencer'])
    expect(r.parcelas[1].saldo).toBe(50000)
    expect(r.temVencida).toBe(true)
  })
  it('tudo pago: sem próxima', () => {
    const r = resumoDasParcelas({ parcelas: tres, vencimentos, pagoCentavos: 300000, hoje: '2027-04-01' })
    expect(r.parcelas.every((x) => x.situacao === 'paga')).toBe(true)
    expect(r.proxima).toBeNull()
    expect(r.proximoVencimento).toBeNull()
    expect(r.temVencida).toBe(false)
  })
  it('sem data-base: sem vencimento', () => {
    const r = resumoDasParcelas({
      parcelas: tres,
      vencimentos: [null, null, null],
      pagoCentavos: 0,
      hoje: '2027-02-04',
    })
    expect(r.parcelas.map((x) => x.situacao)).toEqual(['sem vencimento', 'sem vencimento', 'sem vencimento'])
    expect(r.proxima?.numero).toBe(1)
    expect(r.proximoVencimento).toBeNull()
  })
  it('cada vencimento fica com a sua parcela, mesmo fora de ordem', () => {
    const r = resumoDasParcelas({
      parcelas: [tres[1], tres[0]],
      vencimentos: ['2027-02-03', '2027-02-02'],
      pagoCentavos: 0,
      hoje: '2027-02-03',
    })
    expect(r.parcelas.map((x) => [x.numero, x.vencimento, x.situacao])).toEqual([
      [1, '2027-02-02', 'vencida'],
      [2, '2027-02-03', 'a vencer'],
    ])
  })
})

describe('situacaoDaCobranca (P-11, P-12, P-17)', () => {
  const vencimentos = ['2027-01-04', '2027-02-03', '2027-03-05']
  const base = { parcelas: tres, vencimentos, pagoCentavos: 0, hoje: '2027-01-04' }

  it('sem nota: A faturar, mesmo já pago', () => {
    expect(situacaoDaCobranca({ ...base, notas: [] })).toBe('A faturar')
    expect(situacaoDaCobranca({ ...base, notas: [], pagoCentavos: 300000 })).toBe('A faturar')
  })
  it('só a 1ª parcela com nota: continua A faturar', () => {
    expect(situacaoDaCobranca({ ...base, notas: [{ parcelaNumero: 1 }] })).toBe('A faturar')
  })
  it('nota única: A receber', () => {
    expect(situacaoDaCobranca({ ...base, notas: [{ parcelaNumero: null }] })).toBe('A receber')
  })
  it('1ª parcela vencida e não paga: Vencido', () => {
    expect(situacaoDaCobranca({ ...base, notas: [{ parcelaNumero: null }], hoje: '2027-01-05' })).toBe('Vencido')
  })
  it('1ª paga e 2ª a vencer: A receber', () => {
    const notas = [{ parcelaNumero: 1 }, { parcelaNumero: 2 }, { parcelaNumero: 3 }]
    expect(situacaoDaCobranca({ ...base, notas, pagoCentavos: 100000, hoje: '2027-01-20' })).toBe('A receber')
  })
  it('tudo pago: Pago', () => {
    const notas = [{ parcelaNumero: null }]
    expect(situacaoDaCobranca({ ...base, notas, pagoCentavos: 300000, hoje: '2027-04-01' })).toBe('Pago')
  })
  it('trabalho sem cobrança (sem parcela): sem situação (P-43)', () => {
    expect(situacaoDaCobranca({ ...base, parcelas: [], vencimentos: [], notas: [] })).toBeNull()
  })
})

describe('frases de erro', () => {
  const linha = (diasTexto: string, valorTexto: string) => ({ diasTexto, valorTexto })

  it(`prazo acima de ${MAX_DIAS_DA_PARCELA} dias tem frase própria`, () => {
    expect(lerParcelas([linha('10000', '3.000,00')], 300000, d3060)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS.diasDemais],
    })
    expect(MSG_PARCELAS.diasDemais).toBe('Os dias de cada parcela vão até 9999.')
    expect(lerParcelas([linha('9999', '3.000,00')], 300000, d3060).ok).toBe(true)
  })
  it('valor grande demais tem frase própria', () => {
    expect(lerParcelas([linha('30', '1.000.000.000.000,00')], 300000, d3060)).toEqual({
      ok: false,
      mensagens: [MSG_PARCELAS.valorGrande],
    })
  })
  it('todas terminam com ponto final', () => {
    for (const frase of [...Object.values(MSG_PARCELAS), msgSomaDasParcelas(1, 2)]) expect(frase).toMatch(/\.$/)
  })
})

describe('versão da cobrança (T-88 B)', () => {
  it('sem base e sem parcelas gravadas é só a barra (igual a job_cobranca_versao no banco)', () => {
    expect(versaoDaCobranca(null, [])).toBe('|')
  })
  it('base do job e ids das parcelas na ordem do número, não na ordem da leitura', () => {
    const gravadas = [
      { id: 'b', numero: 2 },
      { id: 'a', numero: 1 },
    ]
    expect(versaoDaCobranca('nota', gravadas)).toBe('nota|a,b')
  })
  it('mudar a base ou trocar as parcelas muda a versão', () => {
    const uma = [{ id: 'a', numero: 1 }]
    expect(versaoDaCobranca(null, uma)).not.toBe(versaoDaCobranca('entrega', uma))
    expect(versaoDaCobranca(null, uma)).not.toBe(versaoDaCobranca(null, [{ id: 'c', numero: 1 }]))
    expect(versaoDaCobranca(null, uma)).toBe(versaoDaCobranca(null, [...uma]))
  })
})
