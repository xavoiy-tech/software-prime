import { describe, expect, it } from 'vitest'
import { criarCalendario } from '../diasUteis'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from '../fila'
import { custosDasLinhas, linhasDeCusto, valoresDoJob } from '../financeiroDoJob'
import { QUANDO_PAGAR_PADRAO } from '../pagamentoFornecedor'
import type { RegraCobranca } from '../regrasCobranca'
import type { ItemParaCusto } from './custosDoJob'
import { type CustoGravadoComPagamento, type EntradaDosTrabalhos, trabalhosDoJob } from './trabalhosComCusto'

const HOJE = '2026-12-09'
const cal = criarCalendario()

function parte(mudancas: Partial<ParteDaFila> = {}): ParteDaFila {
  return {
    id: 'p1',
    numero: 1,
    executorId: 'ext1',
    executorExterno: true,
    iniciada: true,
    pausada: false,
    concluida: true,
    arquivoIds: [],
    parcialNumero: null,
    prazo: '2026-12-14',
    hora: null,
    palavras: null,
    priorizadaEm: null,
    iniciadaEm: '2026-12-02T12:00:00Z',
    concluidaEm: '2026-12-04T15:00:00Z',
    palavrasContadas: 1800,
    ...mudancas,
  }
}

function etapa(mudancas: Partial<EtapaDaFila> = {}, partes: ParteDaFila[] = [parte()]): EtapaDaFila {
  return {
    id: 'e1',
    etapaCod: 'TRD',
    itemId: 'item1',
    destinoId: 'dest1',
    cadeia: 1,
    ordem: 1,
    revisaoParalela: false,
    partes,
    revisorFinaliza: false,
    rodada: 1,
    correcao: false,
    contaEmTarefas: false,
    mostraImagens: false,
    palavrasPadrao: 1500,
    ...mudancas,
  }
}

function fila(etapas: EtapaDaFila[], mudancas: Partial<JobParaFila> = {}): JobParaFila {
  return {
    id: 'job1',
    prazo: null,
    prazoHora: null,
    etapas,
    itens: [{ id: 'item1', arquivos: [], parciais: [], imagens: null }],
    liberado: false,
    cancelado: false,
    emStandBy: false,
    prontoMarcado: false,
    ...mudancas,
  }
}

const ITEM: ItemParaCusto = {
  id: 'item1',
  servico: 'simples',
  idiomaOrigem: 'en',
  fisico: false,
  destinos: [{ id: 'dest1', idioma: 'pt', fornecedorId: null, valor: null, interpretes: [] }],
}

/** R$ 30,00 a lauda de 180 palavras. */
const LAUDA: RegraCobranca = {
  id: 'r1',
  etapa: null,
  direcao: null,
  unidade: 'lauda',
  valor: 300000,
  moeda: 'BRL',
  palavrasPorLauda: 180,
  faixasDigital: null,
  faixasFisico: null,
  vigenteDesde: null,
  vigenteAte: null,
  ativo: true,
}

function entrada(mudancas: Partial<EntradaDosTrabalhos> = {}): EntradaDosTrabalhos {
  return {
    fila: fila([etapa()]),
    itens: [ITEM],
    regras: new Map([['ext1', [LAUDA]]]),
    gravados: [],
    hoje: HOJE,
    externos: new Set(['ext1']),
    nomes: new Map([['ext1', 'Ana']]),
    quandoPagar: new Map([['ext1', { modo: 'dias', dias: 30 }]]),
    prontoEm: null,
    idioma: (c) => (c === 'pt' ? 'Português' : c),
    ...mudancas,
  }
}

function gravada(mudancas: Partial<CustoGravadoComPagamento> = {}): CustoGravadoComPagamento {
  return {
    parteId: 'p1',
    destinoId: null,
    profissionalId: null,
    fornecedorId: 'ext1',
    valorManual: null,
    valorFinal: { centavos: 50000, moeda: 'BRL' },
    pago: true,
    pagoEm: '2026-12-08',
    ...mudancas,
  }
}

describe('trabalhos do job com custo (janela do financeiro)', () => {
  it('parte concluída: custo pela regra e vencimento do fornecedor (30 dias, passando ao dia útil)', () => {
    const t = trabalhosDoJob(entrada())
    expect(t).toHaveLength(1)
    expect(t[0]).toMatchObject({
      processo: 'TRD · Português',
      fornecedorId: 'ext1',
      custo: { tipo: 'valor', origem: 'regra', valor: { centavos: 30000 } },
      concluidaEm: '2026-12-04',
      prazo: '2026-12-14',
      pagoEm: null,
    })
    const [linha] = linhasDeCusto(t, cal)
    // 04/12 + 30 dias = 03/01/2027 (domingo): passa para segunda, 04/01/2027
    expect(linha).toMatchObject({ valor: 30000, previsao: '2027-01-04', situacao: 'a pagar' })
  })

  it('parte ainda em produção entra com o custo previsto e o prazo da parte (P-33)', () => {
    const emProducao = parte({ concluida: false, concluidaEm: null, palavrasContadas: null })
    const t = trabalhosDoJob(entrada({ fila: fila([etapa({}, [emProducao])]) }))
    const [linha] = linhasDeCusto(t, cal)
    // 1.500 palavras previstas ÷ 180 × R$ 30,00
    expect(linha).toMatchObject({ valor: 25000, previsao: '2026-12-14', situacao: 'em produção' })
  })

  it('parte em produção sem regra de preço: a informar, e a margem fica incompleta', () => {
    const emProducao = parte({ concluida: false, concluidaEm: null })
    const t = trabalhosDoJob(entrada({ fila: fila([etapa({}, [emProducao])]), regras: new Map() }))
    const linhas = linhasDeCusto(t, cal)
    expect(linhas[0]).toMatchObject({ valor: null, situacao: 'em produção' })
    const v = valoresDoJob({ total: 100000, impostoPct: 600, custos: custosDasLinhas(linhas) })
    expect(v).toMatchObject({ margem: null, falta: 'custo_a_informar' })
  })

  it('parte paga: vale o valor congelado e a data do pagamento', () => {
    const t = trabalhosDoJob(entrada({ gravados: [gravada()] }))
    const [linha] = linhasDeCusto(t, cal)
    expect(linha).toMatchObject({ valor: 50000, previsao: '2026-12-08', situacao: 'pago' })
  })

  it('pagamento estornado volta a "a pagar" com o valor calculado', () => {
    const estornado = gravada({ pago: false, pagoEm: null })
    const [linha] = linhasDeCusto(trabalhosDoJob(entrada({ gravados: [estornado] })), cal)
    expect(linha).toMatchObject({ valor: 30000, situacao: 'a pagar' })
  })

  it('executor interno e parte sem executor não viram linha', () => {
    const interno = parte({ executorExterno: false })
    const semExecutor = parte({ id: 'p2', executorId: null, executorExterno: false })
    expect(trabalhosDoJob(entrada({ fila: fila([etapa({}, [interno, semExecutor])]) }))).toEqual([])
  })

  it('etapa removida não conta', () => {
    expect(trabalhosDoJob(entrada({ fila: fila([etapa({ removida: true })]) }))).toEqual([])
  })

  it('etapa dividida diz de qual parte é a linha', () => {
    const dividida = etapa({}, [parte({ id: 'p1', palavras: 900 }), parte({ id: 'p2', numero: 2, palavras: 600 })])
    const t = trabalhosDoJob(entrada({ fila: fila([dividida]) }))
    expect(t.map((x) => x.processo)).toEqual(['TRD · Português · parte 1', 'TRD · Português · parte 2'])
  })

  it('fornecedor sem cadastro de pagamento vence em 30 dias, o mesmo padrão do "A pagar" (T-169)', () => {
    const t = trabalhosDoJob(entrada({ quandoPagar: new Map() }))
    expect(t[0].quandoPagar).toEqual(QUANDO_PAGAR_PADRAO)
    // 04/12 + 30 dias = 03/01/2027 (domingo): passa para segunda, 04/01/2027
    expect(linhasDeCusto(t, cal)[0].previsao).toBe('2027-01-04')
  })

  it('intérprete sem etapa só entra depois do "Realizado", com o dia da marca', () => {
    const interpretacao: ItemParaCusto = {
      id: 'item1',
      servico: 'interpretacao',
      idiomaOrigem: 'en',
      fisico: false,
      destinos: [
        {
          id: 'dest1',
          idioma: 'pt',
          fornecedorId: null,
          valor: null,
          interpretes: [{ id: 'int1', pessoaId: 'ext1', valor: { centavos: 80000, moeda: 'BRL' } }],
        },
      ],
    }
    const antes = entrada({ itens: [interpretacao], fila: fila([], { prontoMarcado: false }) })
    expect(trabalhosDoJob(antes)).toEqual([])
    const depois = entrada({
      itens: [interpretacao],
      fila: fila([], { prontoMarcado: true }),
      prontoEm: '2026-12-07',
    })
    const t = trabalhosDoJob(depois)
    expect(t).toHaveLength(1)
    expect(t[0]).toMatchObject({ processo: 'Intérprete', fornecedorId: 'ext1', concluidaEm: '2026-12-07' })
    expect(linhasDeCusto(t, cal)[0]).toMatchObject({ valor: 80000, situacao: 'a pagar', previsao: '2027-01-06' })
  })
})

describe('trabalhosDoJob: "mediante aprovação" (T-169 C)', () => {
  const aprovacao = new Map([['ext1', { modo: 'aprovacao' as const, dias: null }]])

  it('sem a marcação do consultor: sem previsão e "Aguardando aprovação do cliente"', () => {
    const t = trabalhosDoJob(entrada({ quandoPagar: aprovacao }))
    expect(t[0].aprovadoEm).toBeNull()
    expect(linhasDeCusto(t, cal)[0]).toMatchObject({ previsao: null, situacao: 'aguardando aprovação' })
  })

  it('com a marcação (terça 08/12): vence no dia da marcação, a mesma data de "A pagar"', () => {
    const t = trabalhosDoJob(entrada({ quandoPagar: aprovacao, aprovacoes: new Map([['p1', '2026-12-08T13:00:00Z']]) }))
    expect(t[0].aprovadoEm).toBe('2026-12-08')
    expect(linhasDeCusto(t, cal)[0]).toMatchObject({ previsao: '2026-12-08', situacao: 'a pagar' })
  })

  it('marcação anterior à conclusão não vale; a forma trocada no cadastro ignora a marcação', () => {
    const antiga = trabalhosDoJob(
      entrada({ quandoPagar: aprovacao, aprovacoes: new Map([['p1', '2026-12-03T13:00:00Z']]) }),
    )
    expect(linhasDeCusto(antiga, cal)[0].situacao).toBe('aguardando aprovação')
    const trocada = trabalhosDoJob(entrada({ aprovacoes: new Map([['p1', '2026-12-08T13:00:00Z']]) }))
    expect(linhasDeCusto(trocada, cal)[0]).toMatchObject({ previsao: '2027-01-04', situacao: 'a pagar' })
  })

  it('job cancelado não espera aprovação (T-177) e intérprete vence do dia do "Realizado"', () => {
    const cancelado = trabalhosDoJob(entrada({ quandoPagar: aprovacao, fila: fila([etapa()], { cancelado: true }) }))
    expect(linhasDeCusto(cancelado, cal)[0].previsao).toBe('2026-12-04')
    const interpretacao: ItemParaCusto = {
      id: 'item1',
      servico: 'interpretacao',
      idiomaOrigem: 'en',
      fisico: false,
      destinos: [
        {
          id: 'dest1',
          idioma: 'pt',
          fornecedorId: null,
          valor: null,
          interpretes: [{ id: 'int1', pessoaId: 'ext1', valor: { centavos: 80000, moeda: 'BRL' } }],
        },
      ],
    }
    const t = trabalhosDoJob(
      entrada({
        itens: [interpretacao],
        fila: fila([], { prontoMarcado: true }),
        prontoEm: '2026-12-07',
        quandoPagar: aprovacao,
      }),
    )
    expect(linhasDeCusto(t, cal)[0]).toMatchObject({ previsao: '2026-12-07', situacao: 'a pagar' })
  })
})
