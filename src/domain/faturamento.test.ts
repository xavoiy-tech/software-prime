import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import { podeEstornar } from './estorno'
import {
  chaveDoPdfDaNota,
  documentoDoJob,
  documentoQueDistingueOGrupo,
  type EntradaEmissao,
  fraseDaBaseDoVencimento,
  indicadorAFaturar,
  type JobParaFaturar,
  LIMITE_DO_PDF_DA_NOTA,
  listasAFaturar,
  MSG_EMISSAO,
  MSG_PDF_DA_NOTA,
  podeEmitir,
  podeRegistrarPendencia,
  podeRegistrarPendenciaNoJob,
  resumoDeParcelasNaLista,
  rotuloDoBotaoEmitir,
  tituloDaEmissao,
  validarEmissao,
  validarPdfDaNota,
  valorAFaturar,
  valorDaNotaDoJob,
  valoresDaNota,
  vencimentoSugerido,
} from './faturamento'
import type { NotaEmVigor } from './financeiro'
import type { Parcela } from './parcelas'

const HOJE = '2026-12-10'
const cal = criarCalendario()
const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })
const usd = (centavos: number) => ({ centavos, moeda: 'USD' as never })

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
const d3060 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60] }
const d306090 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] }
const notaDaParcela = (id: string, parcelaNumero: number | null): NotaEmVigor => ({
  id,
  parcelaNumero,
  emissao: '2026-12-08',
  vencimento: null,
})
/** Job "30/60" de R$ 3.000,00 (duas parcelas de R$ 1.500,00) com as notas dadas. */
const emParcelas = (id: string, notas: NotaEmVigor[] = []) =>
  job(id, {
    total: brl(300000),
    condicao: d3060,
    notas,
    nota: notas.length > 0 ? { vencimento: null } : null,
  })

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
    expect(mensais[0].saldoTotal).toBe(20000)
    expect(porJob.map((j) => j.id)).toEqual(['avulso'])
  })
  it('mesmo cliente e mês, mas nota e invoice: uma linha para cada documento (uma nota tem um tipo só)', () => {
    const { mensais } = listas([
      job('r1', { condicao: mensal }),
      job('u1', { condicao: mensal, total: brl(5000), documentoFiscal: 'invoice' }),
      job('r2', { condicao: mensal }),
    ])
    expect(mensais.map((g) => [g.documento, g.jobs.map((j) => j.id), g.saldoTotal])).toEqual([
      ['nota', ['r1', 'r2'], 20000],
      ['invoice', ['u1'], 5000],
    ])
  })
  it('stand by não muda nada', () => {
    const parado = { ...job('parado'), emStandBy: true }
    expect(listas([parado]).porJob.map((j) => j.id)).toEqual(['parado'])
  })
  it('"30/60" liberado sem nota: duas parcelas, valor cheio, nota única ou por parcela (P-09, P-16)', () => {
    const [j] = listas([emParcelas('p')]).porJob
    expect(j.saldo).toEqual(brl(300000))
    expect(j.parcelas.map((p) => [p.numero, p.dias, p.valor])).toEqual([
      [1, 30, 150000],
      [2, 60, 150000],
    ])
    expect(j.parcelasSemNota.map((p) => p.numero)).toEqual([1, 2])
    expect(j.modos).toEqual(['unica', 'parcela'])
  })
  it('com a nota só da 1ª parcela continua na lista, com o valor da 2ª e só "por parcela" (P-11)', () => {
    const [j] = listas([emParcelas('p', [notaDaParcela('n1', 1)])]).porJob
    expect(j.saldo).toEqual(brl(150000))
    expect(j.parcelasSemNota.map((p) => p.numero)).toEqual([2])
    expect(j.modos).toEqual(['parcela'])
  })
  it('com a nota das duas parcelas, ou com a nota única, sai da lista', () => {
    const notas = [notaDaParcela('n1', 1), notaDaParcela('n2', 2)]
    expect(listas([emParcelas('p', notas), emParcelas('u', [notaDaParcela('n', null)])]).porJob).toEqual([])
  })
  it('parcelas gravadas no job valem no lugar das da condição', () => {
    const parcelas: Parcela[] = [
      { numero: 1, dias: 30, valor: 100000 },
      { numero: 2, dias: 45, valor: 200000 },
    ]
    const [j] = listas([{ ...emParcelas('p', [notaDaParcela('n1', 1)]), parcelas }]).porJob
    expect(j.saldo).toEqual(brl(200000))
    expect(j.parcelasSemNota).toEqual([{ numero: 2, dias: 45, valor: 200000 }])
  })
  it('o indicador soma o que falta faturar de cada job', () => {
    expect(indicadorAFaturar([emParcelas('a'), emParcelas('b', [notaDaParcela('n1', 1)])])).toBe(450000)
    expect(valorAFaturar(emParcelas('c', [notaDaParcela('n', null)]))).toEqual(brl(0))
  })
  it('valor da nota: nota única = valor do job; nota de parcela = valor da parcela', () => {
    expect(valorDaNotaDoJob(emParcelas('p'), null)).toEqual(brl(300000))
    expect(valorDaNotaDoJob(job('t', { total: brl(100000), condicao: d306090 }), 3)).toEqual(brl(33334))
    expect(() => valorDaNotaDoJob(emParcelas('p'), 3)).toThrow()
  })
  it('o indicador soma em reais', () => {
    expect(indicadorAFaturar([job('a'), job('b'), job('u', { total: brl(700) })])).toBe(20700)
    expect(indicadorAFaturar([])).toBe(0)
  })
  it('valor fora do real nunca é somado em silêncio', () => {
    expect(() => indicadorAFaturar([job('u', { total: usd(700) })])).toThrow()
  })
})

describe('vencimento sugerido (R5; T-83 B3)', () => {
  const sugerido = (j: JobParaFaturar, emissao: string | null, parcela: number | null = null) =>
    vencimentoSugerido(j, emissao, cal, parcela)

  it('sem nada marcado conta da entrega (liberação 07/12 + 30 = 06/01/2027), não da emissão (P-01)', () => {
    expect(sugerido(job('j'), '2026-12-10')).toBe('2027-01-06')
    expect(sugerido(job('j', { baseVencimento: 'entrega' }), '2026-12-10')).toBe('2027-01-06')
  })
  it('base "nota" conta da emissão e passa o fim de semana para a segunda', () => {
    expect(sugerido(job('j', { baseVencimento: 'nota' }), '2026-12-10')).toBe('2027-01-11')
  })
  it('emissão numa sexta antes de feriado: o dia seguinte pula o fim de semana e o feriado', () => {
    const nota = (dias: number, liberadoEm: string) =>
      job('j', { baseVencimento: 'nota', liberadoEm, condicao: { modo: 'nota', dias, foraOMes: false } })
    // Sexta 30/10/2026 + 3 dias = segunda 02/11 (Finados).
    expect(sugerido(nota(3, '2026-10-29'), '2026-10-30')).toBe('2026-11-03')
    // Sexta 24/12/2027 + 1 dia = sábado 25/12 (Natal).
    expect(sugerido(nota(1, '2027-12-20'), '2027-12-24')).toBe('2027-12-27')
  })
  it('liberado 03/10/2026 + 30 = 02/11 (Finados, feriado) → 03/11', () => {
    expect(sugerido(job('j', { liberadoEm: '2026-10-03' }), '2026-10-22')).toBe('2026-11-03')
  })
  it('liberado 21/10/2026 + 30 = 20/11 (Consciência Negra é dia útil, T-165) → fica 20/11', () => {
    expect(sugerido(job('j', { liberadoEm: '2026-10-21' }), '2026-10-22')).toBe('2026-11-20')
  })
  it('nota emitida com atraso: nunca antes da emissão (P-44)', () => {
    expect(sugerido(job('j', { liberadoEm: '2026-10-01' }), '2026-12-10')).toBe('2026-12-10')
  })
  it('"30/60/90" liberado 05/12/2026: nota única = vencimento da última; nota de parcela = o da parcela', () => {
    const j = job('j', { total: brl(300000), condicao: d306090, liberadoEm: '2026-12-05' })
    expect(sugerido(j, '2026-12-07')).toBe('2027-03-05')
    expect(sugerido(j, '2026-12-07', 1)).toBe('2027-01-04')
    expect(sugerido(j, '2026-12-07', 2)).toBe('2027-02-03')
    expect(sugerido(j, '2026-12-07', 4)).toBeNull()
  })
  it('cliente mensal com base "entrega": fim do mês da entrega + dias (P-03)', () => {
    const j = job('j', { condicao: { modo: 'mensal', dias: 30, foraOMes: false }, liberadoEm: '2026-12-10' })
    // 31/12 + 30 = 30/01/2027 (sábado) → 01/02/2027
    expect(sugerido(j, '2026-12-15')).toBe('2027-02-01')
  })
  describe('"30 dias fora o mês" com cliente "conta da nota" (T-171): conta do fim do mês da entrega', () => {
    const dfm30 = (liberadoEm: string | null, dias: number | null = 30) =>
      job('j', { baseVencimento: 'nota', liberadoEm, condicao: { modo: 'nota', dias, foraOMes: true } })
    it('entregue em 07/12/2026: 31/12 + 30 = 30/01/2027 (sábado) → 01/02, qualquer que seja a emissão antes disso', () => {
      expect(sugerido(dfm30('2026-12-07'), '2026-12-07')).toBe('2027-02-01')
      expect(sugerido(dfm30('2026-12-07'), '2027-01-05')).toBe('2027-02-01')
    })
    it('entregue em 10/11 e nota em 10/12: vence 30/12', () => {
      expect(sugerido(dfm30('2026-11-10'), '2026-12-10')).toBe('2026-12-30')
    })
    it('cai em feriado (30/05/2024, Corpus Christi): 31/05', () => {
      expect(sugerido(dfm30('2024-04-10'), '2024-05-02')).toBe('2024-05-31')
    })
    it('0 ou nenhum dia vale 30', () => {
      expect(sugerido(dfm30('2026-11-10', 0), '2026-12-10')).toBe('2026-12-30')
      expect(sugerido(dfm30('2026-11-10', null), '2026-12-10')).toBe('2026-12-30')
    })
    it('nota emitida depois do calculado: sugere a própria emissão (P-44)', () => {
      expect(sugerido(dfm30('2026-12-07'), '2027-03-10')).toBe('2027-03-10')
    })
    it('job não entregue fica sem sugestão', () => {
      expect(sugerido(dfm30(null), '2026-12-10')).toBeNull()
    })
    it('a frase diz "Conta da entrega"', () => {
      expect(fraseDaBaseDoVencimento(dfm30('2026-12-07'))).toBe('Conta da entrega')
    })
  })
  it('antecipado continua contando da emissão', () => {
    expect(sugerido(job('j', { condicao: antecipado, liberadoEm: null }), '2026-12-10')).toBe('2026-12-10')
  })
  it('sem data de emissão não sugere', () => {
    expect(sugerido(job('j'), null)).toBeNull()
  })
})

describe('validar a emissão (R4, R6)', () => {
  const um = { clienteId: 'c1', pendenciaAberta: false, notaEmVigor: false }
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
  it('clientes diferentes não entram na mesma nota', () => {
    expect(validar({ jobs: [um, { ...um, clienteId: 'c2' }] })).toEqual([MSG_EMISSAO.clientes])
  })
  it('pendência aberta e job já com nota', () => {
    expect(validar({ jobs: [um, { ...um, pendenciaAberta: true }] })).toEqual([MSG_EMISSAO.pendencia])
    expect(validar({ jobs: [{ ...um, notaEmVigor: true }] })).toEqual([MSG_EMISSAO.jaTemNota])
  })
  it('mostra tudo o que falta', () => {
    expect(validar({ numero: '', emissao: null })).toEqual([MSG_EMISSAO.numero, MSG_EMISSAO.emissao])
  })
  it('vencimento antes da emissão é recusado; no mesmo dia ou depois, não (P-22)', () => {
    expect(validar({ vencimento: '2026-12-09' })).toEqual([MSG_EMISSAO.vencimentoAntes])
    expect(validar({ vencimento: HOJE })).toEqual([])
    expect(validar({ vencimento: null })).toEqual([])
    expect(MSG_EMISSAO.vencimentoAntes).toBe('O vencimento não pode ser anterior à data de emissão.')
  })

  describe('nota de uma parcela (P-09)', () => {
    const duas: Parcela[] = [
      { numero: 1, dias: 30, valor: 150000 },
      { numero: 2, dias: 60, valor: 150000 },
    ]
    const comParcelas = { ...um, parcelas: duas, notas: [] }
    it('a 2ª parcela pode ter nota mesmo com a 1ª já faturada', () => {
      const j = { ...comParcelas, notaEmVigor: true, notas: [{ parcelaNumero: 1 }] }
      expect(validar({ parcelaNumero: 2, jobs: [j] })).toEqual([])
      expect(validar({ parcelaNumero: 1, jobs: [comParcelas] })).toEqual([])
    })
    it('recusa: dois jobs, job sem parcelas, parcela que não existe', () => {
      expect(validar({ parcelaNumero: 1, jobs: [comParcelas, comParcelas] })).toEqual([MSG_EMISSAO.parcelaUmJob])
      expect(validar({ parcelaNumero: 1, jobs: [um] })).toEqual([MSG_EMISSAO.semParcelas])
      expect(validar({ parcelaNumero: 1, jobs: [{ ...um, parcelas: duas.slice(0, 1) }] })).toEqual([
        MSG_EMISSAO.semParcelas,
      ])
      expect(validar({ parcelaNumero: 3, jobs: [comParcelas] })).toEqual([MSG_EMISSAO.parcelaNaoEncontrada])
    })
    it('recusa com nota única em vigor ou com a mesma parcela já faturada', () => {
      const unica = { ...comParcelas, notaEmVigor: true, notas: [{ parcelaNumero: null }] }
      expect(validar({ parcelaNumero: 1, jobs: [unica] })).toEqual([MSG_EMISSAO.jaTemNota])
      const mesma = { ...comParcelas, notaEmVigor: true, notas: [{ parcelaNumero: 1 }] }
      expect(validar({ parcelaNumero: 1, jobs: [mesma] })).toEqual([MSG_EMISSAO.parcelaComNota])
    })
    it('nota única recusa job que já tem nota de alguma parcela', () => {
      const j = { ...comParcelas, notaEmVigor: true, notas: [{ parcelaNumero: 1 }] }
      expect(validar({ jobs: [j] })).toEqual([MSG_EMISSAO.jaTemNota])
    })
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
  it('job de cliente do exterior sozinho dá invoice em R$', () => {
    expect(valoresDaNota([{ id: 'u', total: brl(5000) }]).total).toEqual(brl(5000))
  })
  it('sem job, ou com valor fora do real, é erro', () => {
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

describe('o que a lista e a janela mostram (T-86 C)', () => {
  const lista = (jobs: JobParaFaturar[]) => listasAFaturar(jobs, HOJE, cal).porJob

  it('job em parcelas mostra quantas são e quantas já têm nota', () => {
    const [semNota] = lista([emParcelas('a')])
    expect(resumoDeParcelasNaLista(semNota)).toBe('2 parcelas')
    const [umaComNota] = lista([
      job('b', { total: brl(300000), condicao: d306090, notas: [notaDaParcela('n1', 1)], nota: { vencimento: null } }),
    ])
    expect(resumoDeParcelasNaLista(umaComNota)).toBe('3 parcelas · 1 com nota')
    expect(umaComNota.saldo).toEqual(brl(200000))
  })
  it('job de parcela única não mostra parcelas', () => {
    expect(resumoDeParcelasNaLista(lista([job('c')])[0])).toBeNull()
  })

  it("a frase diz de onde o vencimento conta: entrega por padrão, nota quando marcado (R5')", () => {
    expect(fraseDaBaseDoVencimento(job('a'))).toBe('Conta da entrega')
    expect(fraseDaBaseDoVencimento(job('b', { baseVencimento: 'nota' }))).toBe('Conta da nota')
    expect(fraseDaBaseDoVencimento(job('c', { baseVencimento: 'entrega' }))).toBe('Conta da entrega')
    // Provisório P-46: o antecipado conta da nota.
    expect(fraseDaBaseDoVencimento(job('d', { condicao: antecipado }))).toBe('Conta da nota')
  })

  it('pendência só se registra em job sem nenhuma nota em vigor', () => {
    expect(podeRegistrarPendenciaNoJob(job('a'))).toBe(true)
    expect(podeRegistrarPendenciaNoJob(emParcelas('b', [notaDaParcela('n1', 1)]))).toBe(false)
  })

  it('o documento do job é nota ou invoice', () => {
    expect(documentoDoJob(job('a'))).toBe('nota')
    expect(documentoDoJob(job('b', { documentoFiscal: 'invoice' }))).toBe('invoice')
  })
})

describe('PDF da nota (R12; P-20)', () => {
  it('aceita PDF até 10 MB', () => {
    expect(validarPdfDaNota({ name: 'nota.pdf', type: 'application/pdf', size: 1000 })).toBeNull()
    expect(validarPdfDaNota({ name: 'NOTA.PDF', type: '', size: LIMITE_DO_PDF_DA_NOTA })).toBeNull()
  })
  it('recusa foto e outros arquivos', () => {
    expect(validarPdfDaNota({ name: 'nota.png', type: 'image/png', size: 1000 })).toBe(MSG_PDF_DA_NOTA.tipo)
    expect(validarPdfDaNota({ name: 'nota.docx', type: '', size: 1000 })).toBe(MSG_PDF_DA_NOTA.tipo)
  })
  it('recusa PDF acima de 10 MB', () => {
    expect(validarPdfDaNota({ name: 'nota.pdf', type: 'application/pdf', size: LIMITE_DO_PDF_DA_NOTA + 1 })).toBe(
      MSG_PDF_DA_NOTA.tamanho,
    )
  })
  it('a chave é ano/código.pdf, no formato que o banco aceita', () => {
    const chave = chaveDoPdfDaNota('2026-12-10', '3f2c9a52-1b7e-4c1d-9a55-0d0c7a8f1e11')
    expect(chave).toBe('2026/3f2c9a52-1b7e-4c1d-9a55-0d0c7a8f1e11.pdf')
    expect(chave).toMatch(/^([A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.pdf$/i)
  })
})

describe('data de emissão e grupos iguais (revisão do PR #149)', () => {
  const base = { numero: '1', emissao: '2026-12-10' as const, vencimento: null, jobs: [] }
  it('recusa emissão depois de hoje, só quando a tela passa o dia de hoje', () => {
    expect(validarEmissao({ ...base, emissao: '2027-01-05', hoje: HOJE })).toEqual([MSG_EMISSAO.emissaoFutura])
    expect(validarEmissao({ ...base, emissao: HOJE, hoje: HOJE })).toEqual([])
    expect(validarEmissao({ ...base, emissao: '2026-12-01', hoje: HOJE })).toEqual([])
    expect(validarEmissao({ ...base, emissao: '2027-01-05' })).toEqual([])
  })
  it('nota e invoice do mesmo cliente e mês se distinguem; sozinhos não levam etiqueta', () => {
    const { mensais } = listasAFaturar(
      [
        job('r', { condicao: mensal }),
        job('i', { condicao: mensal, documentoFiscal: 'invoice' }),
        job('o', { condicao: mensal, clienteId: 'c2' }),
      ],
      HOJE,
      cal,
    )
    expect(mensais.map((g) => documentoQueDistingueOGrupo(g, mensais))).toEqual(['Nota', 'Invoice', null])
  })
})
