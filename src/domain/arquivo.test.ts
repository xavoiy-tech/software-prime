import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import {
  type ContextoDosJobs,
  type EntradaJobDoArquivo,
  type EntradaOrcamentoArquivado,
  filtrarArquivo,
  inicioDoPeriodoDoArquivo,
  jobConcluidoDaLista,
  jobFinanceiroDoArquivo,
  orcamentoArquivadoDaLista,
  ordenarJobsConcluidos,
  ordenarOrcamentosArquivados,
  PERIODO_INICIAL_DO_ARQUIVO,
  PERIODOS_DO_ARQUIVO,
  podeVerArquivo,
  textoAntesDoPrazo,
  textoDaLiberacaoNoPrazo,
} from './arquivo'
import { criarCalendario } from './diasUteis'
import type { Valor } from './dinheiro'

const cal = criarCalendario()

const ctx: ContextoDosJobs = {
  condicoes: new Map([
    ['avista', { modo: 'antecipado', dias: 0, foraOMes: false }],
    ['d30', { modo: 'nota', dias: 30, foraOMes: false }],
    ['dfm30', { modo: 'nota', dias: 30, foraOMes: true }],
  ]),
  catalogo: catalogoDeTeste(),
  calendario: cal,
  hoje: '2026-12-15',
}

/** Job base: PJ com nota fiscal, 30 dias, R$ 100,00, liberado em 07/12 (segunda) com prazo em 09/12. */
const entradaJob = (resto: Partial<EntradaJobDoArquivo> = {}): EntradaJobDoArquivo => ({
  id: 'j1',
  numero: 21466,
  orcamentoNumero: 34396,
  numeroLegado: null,
  clienteNome: 'Acme Ltda',
  itens: [item('simples', 'pt', ['en'])],
  aprovadoEm: '2026-12-01T15:00:00Z',
  liberadoEm: '2026-12-07T15:00:00Z',
  canceladoEm: null,
  aprovacaoDesfeitaEm: null,
  prazo: '2026-12-09',
  prazoCliente: null,
  valor: 10000,
  moeda: 'BRL',
  condicaoCodigo: 'd30',
  condicaoDias: null,
  documentoFiscal: 'nf',
  clientePessoaFisica: false,
  houveStandBy: false,
  recebimentos: [],
  nota: null,
  ...resto,
})

const entradaOrcamento = (resto: Partial<EntradaOrcamentoArquivado> = {}): EntradaOrcamentoArquivado => ({
  id: 'o1',
  numero: 34396,
  numeroLegado: null,
  atualizadoEm: '2026-12-02T12:00:00Z',
  clienteNome: 'Acme Ltda',
  consultorNome: 'Pessoa Consultora',
  itens: [item('simples', 'pt', ['en'])],
  comOpcoes: false,
  valorPorArquivo: false,
  totalManual: null,
  totaisPorOpcao: [15000],
  moeda: 'BRL',
  enviadoEm: '2026-11-01T15:00:00Z',
  arquivadoEm: '2026-12-02T15:00:00Z',
  motivo: 'recusado',
  ...resto,
})

describe('período lido do Arquivo (T-151)', () => {
  it('começa no dia 1 do mês, voltando os meses do período', () => {
    expect(inicioDoPeriodoDoArquivo('3m', '2026-12-10')).toBe('2026-09-01')
    expect(inicioDoPeriodoDoArquivo('12m', '2026-12-10')).toBe('2025-12-01')
    expect(inicioDoPeriodoDoArquivo('12m', '2026-12-31')).toBe('2025-12-01')
  })

  it('atravessa a virada do ano', () => {
    expect(inicioDoPeriodoDoArquivo('3m', '2026-02-15')).toBe('2025-11-01')
    expect(inicioDoPeriodoDoArquivo('3m', '2026-03-01')).toBe('2025-12-01')
    expect(inicioDoPeriodoDoArquivo('3m', '2026-01-31')).toBe('2025-10-01')
    expect(inicioDoPeriodoDoArquivo('12m', '2026-01-01')).toBe('2025-01-01')
  })

  it('todo o histórico não tem limite', () => {
    expect(inicioDoPeriodoDoArquivo('tudo', '2026-12-10')).toBeNull()
  })

  it('abre com o último ano', () => {
    expect(PERIODO_INICIAL_DO_ARQUIVO).toBe('12m')
    expect(PERIODOS_DO_ARQUIVO.map((p) => p.valor)).toEqual(['3m', '12m', 'tudo'])
  })
})

describe('quem vê o Arquivo', () => {
  it('coordenação, comercial e financeiro veem; executor e sem perfil não', () => {
    expect(podeVerArquivo('coordenacao')).toBe(true)
    expect(podeVerArquivo('comercial')).toBe(true)
    expect(podeVerArquivo('financeiro')).toBe(true)
    expect(podeVerArquivo('executor')).toBe(false)
    expect(podeVerArquivo(null)).toBe(false)
  })
})

describe('liberado antes do prazo no resumo do job (T-84 R13)', () => {
  it('mostra o texto quando o job nunca ficou parado', () => {
    expect(textoDaLiberacaoNoPrazo({ liberadoEm: '2026-12-07', prazo: '2026-12-09', houveStandBy: false, cal })).toBe(
      'liberado 2 dias úteis antes do prazo',
    )
  })
  it('sem a palavra "liberado" quando a frase já diz "Liberado ao cliente em ..."', () => {
    const e = { liberadoEm: '2026-12-07', prazo: '2026-12-09', houveStandBy: false, cal, semLiberado: true }
    expect(textoDaLiberacaoNoPrazo(e)).toBe('2 dias úteis antes do prazo')
    expect(textoDaLiberacaoNoPrazo({ ...e, liberadoEm: '2026-12-05', prazo: '2026-12-06' })).toBe('antes do prazo')
  })
  it('job que ficou em stand by não mostra: o prazo não anda e a parada distorce a conta', () => {
    expect(textoDaLiberacaoNoPrazo({ liberadoEm: '2026-12-07', prazo: '2026-12-09', houveStandBy: true, cal })).toBe('')
  })
  it('liberado no prazo ou depois dele: nada', () => {
    expect(textoDaLiberacaoNoPrazo({ liberadoEm: '2026-12-09', prazo: '2026-12-09', houveStandBy: false, cal })).toBe(
      '',
    )
    expect(textoDaLiberacaoNoPrazo({ liberadoEm: '2026-12-10', prazo: '2026-12-09', houveStandBy: false, cal })).toBe(
      '',
    )
  })
})

describe('liberado antes do prazo (R6)', () => {
  it('dois dias úteis', () => {
    expect(textoAntesDoPrazo('2026-12-07', '2026-12-09', cal)).toBe('liberado 2 dias úteis antes do prazo')
  })
  it('de sexta para segunda é 1 dia útil, no singular', () => {
    expect(textoAntesDoPrazo('2026-12-04', '2026-12-07', cal)).toBe('liberado 1 dia útil antes do prazo')
  })
  it('de sábado para domingo não há dia útil no meio', () => {
    expect(textoAntesDoPrazo('2026-12-05', '2026-12-06', cal)).toBe('liberado antes do prazo')
  })
  it('feriado nacional (25/12) não conta', () => {
    expect(textoAntesDoPrazo('2026-12-24', '2026-12-28', cal)).toBe('liberado 1 dia útil antes do prazo')
  })
  it('feriado extra não conta', () => {
    const comExtra = criarCalendario([{ data: '2026-12-08', nome: 'Feriado de teste' }])
    expect(textoAntesDoPrazo('2026-12-07', '2026-12-09', comExtra)).toBe('liberado 1 dia útil antes do prazo')
  })
  it('no dia do prazo, depois ou sem prazo não mostra nada', () => {
    expect(textoAntesDoPrazo('2026-12-09', '2026-12-09', cal)).toBe('')
    expect(textoAntesDoPrazo('2026-12-10', '2026-12-09', cal)).toBe('')
    expect(textoAntesDoPrazo('2026-12-07', null, cal)).toBe('')
    expect(textoAntesDoPrazo(null, '2026-12-09', cal)).toBe('')
  })
})

describe('jobs concluídos (R2, R3, R5)', () => {
  const entra = (resto: Partial<EntradaJobDoArquivo>) => jobConcluidoDaLista(entradaJob(resto), ctx) !== null

  it('PJ com nota fiscal liberado sem nota ("A faturar") fica fora', () => {
    expect(entra({})).toBe(false)
    expect(entra({ documentoFiscal: 'invoice' })).toBe(false)
  })
  it('pessoa física, "sem emissão", à vista e valor zero liberados entram', () => {
    expect(entra({ clientePessoaFisica: true })).toBe(true)
    expect(entra({ documentoFiscal: 'sem' })).toBe(true)
    expect(entra({ condicaoCodigo: 'avista' })).toBe(true)
    expect(entra({ valor: 0 })).toBe(true)
  })
  it('sem valor gravado, sem número, cancelado, desfeito e não liberado ficam fora', () => {
    const base = { clientePessoaFisica: true }
    expect(entra({ ...base, valor: null })).toBe(false)
    expect(entra({ ...base, numero: null })).toBe(false)
    expect(entra({ ...base, canceladoEm: '2026-12-08T12:00:00Z' })).toBe(false)
    expect(entra({ ...base, aprovacaoDesfeitaEm: '2026-12-08T12:00:00Z' })).toBe(false)
    expect(entra({ ...base, liberadoEm: null })).toBe(false)
  })
  it('sem condição de pagamento vale cobrança por nota, sem dias', () => {
    expect(jobFinanceiroDoArquivo(entradaJob({ condicaoCodigo: null }), ctx.condicoes)?.condicao).toEqual({
      modo: 'nota',
      dias: null,
      foraOMes: false,
      parcelasDias: null,
    })
    expect(entra({ condicaoCodigo: null })).toBe(false)
    expect(entra({ condicaoCodigo: null, clientePessoaFisica: true })).toBe(true)
  })
  it('os dias do orçamento prevalecem sobre os da condição', () => {
    const dias = (resto: Partial<EntradaJobDoArquivo>) =>
      jobFinanceiroDoArquivo(entradaJob(resto), ctx.condicoes)?.condicao
    expect(dias({ condicaoDias: 45 })).toEqual({ modo: 'nota', dias: 45, foraOMes: false, parcelasDias: null })
    expect(dias({ condicaoCodigo: 'dfm30' })).toEqual({ modo: 'nota', dias: 30, foraOMes: true, parcelasDias: null })
  })
  it('monta a linha com "job_orçamento", datas, antes do prazo e valor na moeda', () => {
    const linha = jobConcluidoDaLista(entradaJob({ clientePessoaFisica: true, moeda: 'BRL' }), ctx)
    expect(linha).toMatchObject({
      numero: '21466_34396',
      clienteNome: 'Acme Ltda',
      aprovadoEm: '2026-12-01',
      prazo: '2026-12-09',
      liberadoEm: '2026-12-07',
      antesDoPrazo: 'liberado 2 dias úteis antes do prazo',
      moeda: 'BRL',
      valor: 10000,
    })
    expect(linha?.servico).not.toBe('')
  })
  it('o prazo ao cliente prevalece sobre o do job', () => {
    const linha = jobConcluidoDaLista(entradaJob({ valor: 0, prazoCliente: '2026-12-11' }), ctx)
    expect(linha?.prazo).toBe('2026-12-11')
    expect(linha?.antesDoPrazo).toBe('liberado 4 dias úteis antes do prazo')
  })
  it('a data de liberação é a de São Paulo (02h UTC conta no dia anterior)', () => {
    const linha = jobConcluidoDaLista(entradaJob({ valor: 0, liberadoEm: '2026-12-08T02:00:00Z' }), ctx)
    expect(linha?.liberadoEm).toBe('2026-12-07')
  })
  it('liberação mais recente primeiro, desempate pelo número', () => {
    const linha = (numero: number, liberadoEm: string) => {
      const l = jobConcluidoDaLista(entradaJob({ id: `j${numero}`, numero, liberadoEm, valor: 0 }), ctx)
      if (!l) throw new Error('deveria estar no Arquivo')
      return l
    }
    const ordem = ordenarJobsConcluidos([
      linha(1, '2026-12-01T12:00:00Z'),
      linha(2, '2026-12-09T12:00:00Z'),
      linha(3, '2026-12-01T12:00:00Z'),
    ])
    expect(ordem.map((l) => l.numeroOrdem)).toEqual([2, 3, 1])
  })
})

describe('financeiro do job no Arquivo (T-87 R9)', () => {
  const reais = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })
  const linha = (resto: Partial<EntradaJobDoArquivo>) => jobConcluidoDaLista(entradaJob(resto), ctx)
  /** Nota emitida, vencendo em 31/12 (ctx.hoje é 15/12). */
  const comNota = { nota: { vencimento: '2026-12-31' } }

  it('job liberado e pago por inteiro (com nota) entra com "Pago"', () => {
    expect(linha({ ...comNota, recebimentos: [reais(10000)] })).toMatchObject({ situacao: 'Pago' })
  })
  it('job que ficou em stand by não mostra "N dias úteis antes do prazo" na lista Liberados (R13)', () => {
    expect(linha({ ...comNota })?.antesDoPrazo).toBe('liberado 2 dias úteis antes do prazo')
    expect(linha({ ...comNota, houveStandBy: true })?.antesDoPrazo).toBe('')
  })
  it('pago em duas vezes também é "Pago"', () => {
    expect(linha({ ...comNota, recebimentos: [reais(4000), reais(6000)] })?.situacao).toBe('Pago')
  })
  it('PJ liberado sem nota fica fora (A faturar), mesmo com recebimento', () => {
    expect(linha({})).toBeNull()
    expect(linha({ recebimentos: [reais(10000)] })).toBeNull()
  })
  it('PJ liberado com nota entra "A receber"; com a nota vencida, "Vencido"', () => {
    expect(linha(comNota)?.situacao).toBe('A receber')
    expect(linha({ nota: { vencimento: '2026-12-14' } })?.situacao).toBe('Vencido')
  })
  it('pago em parte continua "A receber"', () => {
    expect(linha({ ...comNota, recebimentos: [reais(4000)] })?.situacao).toBe('A receber')
  })
  it('PJ à vista pago, mas sem nota, volta a pedir a nota (A faturar) e fica fora', () => {
    expect(linha({ condicaoCodigo: 'avista', recebimentos: [reais(10000)] })).toBeNull()
    expect(linha({ condicaoCodigo: 'avista', recebimentos: [reais(10000)], ...comNota })?.situacao).toBe('Pago')
  })
  it('pessoa física: sem nota, "A receber" ou, pago, "Pago"', () => {
    expect(linha({ clientePessoaFisica: true })?.situacao).toBe('A receber')
    expect(linha({ clientePessoaFisica: true, recebimentos: [reais(10000)] })?.situacao).toBe('Pago')
  })
  it('valor zero entra sem etiqueta', () => {
    expect(linha({ valor: 0 })).toMatchObject({ situacao: null })
  })
  it('o vencimento da nota passa ao próximo dia útil (sábado 12/12 vence na segunda, 14/12)', () => {
    expect(linha({ nota: { vencimento: '2026-12-12' } })?.situacao).toBe('Vencido')
    expect(
      jobConcluidoDaLista(entradaJob({ nota: { vencimento: '2026-12-12' } }), { ...ctx, hoje: '2026-12-14' })?.situacao,
    ).toBe('A receber')
  })
  it('sem valor gravado ainda fica fora, com ou sem recebimento', () => {
    expect(linha({ valor: null, clientePessoaFisica: true, recebimentos: [reais(100)] })).toBeNull()
  })
  it('a montagem leva os recebimentos e a nota para as regras', () => {
    const f = jobFinanceiroDoArquivo(entradaJob({ ...comNota, recebimentos: [reais(4000)] }), ctx.condicoes)
    expect(f?.pagamentos).toEqual([reais(4000)])
    expect(f?.nota).toEqual({ vencimento: '2026-12-31' })
  })
  it('baixa sem nota (T-168): o PJ pago sem nota sai de "A faturar" e entra como "Pago"', () => {
    const pago = { recebimentos: [reais(10000)] }
    expect(jobConcluidoDaLista(entradaJob(pago), ctx)).toBeNull()
    expect(jobConcluidoDaLista(entradaJob({ ...pago, baixaSemNota: true }), ctx)).toMatchObject({
      situacao: 'Pago',
      baixaSemNota: true,
    })
    expect(jobFinanceiroDoArquivo(entradaJob({ baixaSemNota: true }), ctx.condicoes)?.baixaSemNota).toBe(true)
    expect(jobFinanceiroDoArquivo(entradaJob(), ctx.condicoes)?.baixaSemNota).toBeUndefined()
  })
  it('"30/60" com a nota só da 1ª parcela fica fora (A faturar); com as duas notas, entra (T-83 B3)', () => {
    const condicoes = new Map([
      ...ctx.condicoes,
      ['d3060', { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60] }],
    ])
    const emParcelas = { ...ctx, condicoes } as ContextoDosJobs
    const nota = (id: string, parcelaNumero: number) => ({ id, parcelaNumero, emissao: '2026-12-07', vencimento: null })
    const job = (notas: ReturnType<typeof nota>[]) =>
      jobConcluidoDaLista(
        entradaJob({ condicaoCodigo: 'd3060', nota: { vencimento: null }, notas, baseVencimento: 'entrega' }),
        emParcelas,
      )
    expect(job([nota('n1', 1)])).toBeNull()
    expect(job([nota('n1', 1), nota('n2', 2)])?.situacao).toBe('A receber')
    expect(jobFinanceiroDoArquivo(entradaJob({ condicaoCodigo: 'd3060' }), condicoes)?.condicao.parcelasDias).toEqual([
      30, 60,
    ])
  })
})

describe('orçamentos arquivados (R8)', () => {
  const catalogo = catalogoDeTeste()
  const linha = (resto: Partial<EntradaOrcamentoArquivado> = {}) => {
    const l = orcamentoArquivadoDaLista(entradaOrcamento(resto), catalogo)
    if (!l) throw new Error('deveria estar no Arquivo')
    return l
  }

  it('monta número, cliente, consultor, datas, motivo e valor', () => {
    expect(linha()).toMatchObject({
      numero: '34396',
      clienteNome: 'Acme Ltda',
      consultorNome: 'Pessoa Consultora',
      enviadoEm: '2026-11-01',
      arquivadoEm: '2026-12-02',
      motivo: 'O cliente recusou',
      moeda: 'BRL',
      valores: [{ opcao: null, valor: 15000 }],
    })
  })
  it('não arquivado não entra', () => {
    expect(orcamentoArquivadoDaLista(entradaOrcamento({ arquivadoEm: null }), catalogo)).toBeNull()
  })
  it('os três motivos', () => {
    expect(linha({ motivo: 'sem_resposta' }).motivo).toBe('O cliente não respondeu')
    expect(linha({ motivo: 'descartado' }).motivo).toBe('Descartado')
  })
  it('nunca enviado (descartado) fica sem a data de envio', () => {
    expect(linha({ enviadoEm: null, motivo: 'descartado' }).enviadoEm).toBeNull()
  })
  it('com opções mostra um valor por opção; sem valor fica vazio', () => {
    const itens = [item('simples', 'pt', ['en']), item('juramentada', 'pt', ['en'])]
    expect(linha({ itens, comOpcoes: true, totaisPorOpcao: [10000, null], moeda: 'BRL' })).toMatchObject({
      moeda: 'BRL',
      valores: [
        { opcao: 1, valor: 10000 },
        { opcao: 2, valor: null },
      ],
    })
    expect(linha({ totaisPorOpcao: [] }).valores).toEqual([{ opcao: null, valor: null }])
  })
  it('só com número antigo "U"', () => {
    expect(linha({ numero: null, numeroLegado: 'U123' }).numero).toBe('U123')
  })
  it('arquivado mais recente primeiro, desempate pelo número', () => {
    const ordem = ordenarOrcamentosArquivados([
      linha({ numero: 1, arquivadoEm: '2026-12-01T12:00:00Z' }),
      linha({ numero: 2, arquivadoEm: '2026-12-09T12:00:00Z' }),
      linha({ numero: null, numeroLegado: 'U9', arquivadoEm: '2026-12-01T12:00:00Z' }),
      linha({ numero: 3, arquivadoEm: '2026-12-01T12:00:00Z' }),
    ])
    expect(ordem.map((l) => l.numero)).toEqual(['2', '3', '1', 'U9'])
  })
})

describe('busca (R11)', () => {
  const linhas = [
    { numero: '21466_34396', clienteNome: 'Fundação Exemplo', servico: 'Tradução Juramentada' },
    { numero: '34400', clienteNome: 'Acme Ltda', servico: 'Revisão' },
  ]
  const achados = (busca: string) => filtrarArquivo(linhas, busca).map((l) => l.numero)

  it('busca vazia devolve tudo', () => {
    expect(achados('')).toHaveLength(2)
    expect(achados('   ')).toHaveLength(2)
  })
  it('número do job, do orçamento e "job_orçamento"', () => {
    expect(achados('21466')).toEqual(['21466_34396'])
    expect(achados('34396')).toEqual(['21466_34396'])
    expect(achados('21466_34396')).toEqual(['21466_34396'])
    expect(achados('34400')).toEqual(['34400'])
  })
  it('cliente e serviço, sem diferenciar acento nem maiúscula', () => {
    expect(achados('FUNDACAO')).toEqual(['21466_34396'])
    expect(achados('tradução jur')).toEqual(['21466_34396'])
    expect(achados('revisao')).toEqual(['34400'])
    expect(achados('inexistente')).toEqual([])
  })
})
