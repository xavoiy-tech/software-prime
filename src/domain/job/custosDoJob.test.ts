import { describe, expect, it } from 'vitest'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from '../fila'
import type { RegraCobranca } from '../regrasCobranca'
import {
  custosDoJob,
  type EntradaDosCustos,
  type ItemParaCusto,
  type LinhaDeCusto,
  leituraDosCustosFalhou,
  textoDoCusto,
} from './custosDoJob'

const HOJE = '2026-12-09'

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
    prazo: null,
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
    itens: [
      {
        id: 'item1',
        arquivos: [
          { id: 'a1', nome: 'a', palavras: null, paginas: 3, paginasTotais: 3 },
          { id: 'a2', nome: 'b', palavras: null, paginas: 5, paginasTotais: 5 },
        ],
        parciais: [],
        imagens: null,
      },
    ],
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

/** R$ 30,00 a lauda de 180 palavras. */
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

function entrada(mudancas: Partial<EntradaDosCustos> = {}): EntradaDosCustos {
  return {
    fila: fila([etapa()]),
    itens: [ITEM],
    regras: new Map([['ext1', [LAUDA]]]),
    gravados: [],
    hoje: HOJE,
    externos: new Set(['ext1']),
    nomes: new Map([['ext1', 'Ana']]),
    ...mudancas,
  }
}

function gravada(mudancas: Partial<LinhaDeCusto> = {}): LinhaDeCusto {
  return {
    parteId: 'p1',
    destinoId: null,
    profissionalId: null,
    fornecedorId: 'ext1',
    valorManual: { centavos: 12345, moeda: 'BRL' },
    valorFinal: { centavos: 12345, moeda: 'BRL' },
    pago: false,
    ...mudancas,
  }
}

describe('custo da parte na janela do job', () => {
  it('parte externa concluída: valor pela regra', () => {
    const c = custosDoJob(entrada()).partes.get('p1')
    expect(c?.custo).toMatchObject({ tipo: 'valor', origem: 'regra', valor: { centavos: 30000, moeda: 'BRL' } })
    expect(c?.texto).toBe('R$ 300,00 · pela regra')
    expect(c?.aInformar).toBe(false)
    expect(c?.valorDoCampo).toBe('300,00')
  })

  it('parte ainda em produção não mostra custo', () => {
    const e = entrada({ fila: fila([etapa({}, [parte({ concluida: false, concluidaEm: null })])]) })
    expect(custosDoJob(e).partes.size).toBe(0)
  })

  it('com `incluirEmProducao`, a parte aberta de externo mostra o custo previsto (contas a pagar, T-89 C)', () => {
    const aberta = parte({ concluida: false, concluidaEm: null })
    const e = entrada({ fila: fila([etapa({}, [aberta])]), incluirEmProducao: true })
    expect(custosDoJob(e).partes.get('p1')?.custo).toMatchObject({ tipo: 'valor', valor: { centavos: 30000 } })
  })

  it('`incluirEmProducao` não traz o executor interno', () => {
    const interna = parte({ concluida: false, concluidaEm: null, executorExterno: false })
    const e = entrada({ fila: fila([etapa({}, [interna])]), incluirEmProducao: true })
    expect(custosDoJob(e).partes.size).toBe(0)
  })

  it('executor interno e parte sem executor não mostram custo', () => {
    const interno = parte({ executorExterno: false })
    const semExecutor = parte({ id: 'p2', executorId: null, executorExterno: false })
    expect(custosDoJob(entrada({ fila: fila([etapa({}, [interno, semExecutor])]) })).partes.size).toBe(0)
  })

  it('sem regra e sem cotação: a informar, sem texto', () => {
    const c = custosDoJob(entrada({ regras: new Map() })).partes.get('p1')
    expect(c).toMatchObject({ aInformar: true, texto: '', valorDoCampo: '', voltar: null })
    expect(c?.custo).toEqual({ tipo: 'sem_valor', motivo: 'sem_regra' })
  })

  it('valor informado vence a regra e oferece voltar ao calculado', () => {
    const c = custosDoJob(entrada({ gravados: [gravada()] })).partes.get('p1')
    expect(c?.texto).toBe('R$ 123,45 · informado')
    expect(c?.valorDoCampo).toBe('123,45')
    expect(c?.voltar).toEqual({ centavos: 30000, regraId: 'r1' })
  })

  it('valor informado zero vale', () => {
    const zero = { centavos: 0, moeda: 'BRL' as const }
    const c = custosDoJob(entrada({ gravados: [gravada({ valorManual: zero, valorFinal: zero })] })).partes.get('p1')
    expect(c?.texto).toBe('R$ 0,00 · informado')
  })

  it('valor informado sem valor calculado não oferece voltar', () => {
    const e = entrada({ regras: new Map(), gravados: [gravada()] })
    expect(custosDoJob(e).partes.get('p1')?.voltar).toBeNull()
  })

  it('valor informado para o tradutor anterior não vale para o atual', () => {
    const c = custosDoJob(entrada({ gravados: [gravada({ fornecedorId: 'outro' })] })).partes.get('p1')
    expect(c?.custo).toMatchObject({ origem: 'regra' })
  })

  it('custo pago congela: mudar a regra não muda o valor', () => {
    const pago = gravada({ pago: true, valorManual: null, valorFinal: { centavos: 50000, moeda: 'BRL' } })
    const c = custosDoJob(entrada({ gravados: [pago] })).partes.get('p1')
    expect(c).toMatchObject({ pago: true, texto: 'R$ 500,00 · pago', voltar: null })
  })

  it('correção ao tradutor custa zero', () => {
    const e = entrada({ fila: fila([etapa({ id: 'e2', correcao: true }, [parte()])]) })
    expect(custosDoJob(e).partes.get('p1')?.texto).toBe('R$ 0,00 · sem custo (correção)')
  })

  it('assinatura do mesmo tradutor da tradução do mesmo item é gratuita; de outro item, não', () => {
    const trd = etapa({ id: 'e1' }, [parte({ id: 'p1' })])
    const assMesmo = etapa({ id: 'e2', etapaCod: 'ASS', ordem: 2 }, [parte({ id: 'p2' })])
    const doMesmoItem = custosDoJob(entrada({ fila: fila([trd, assMesmo]) })).partes.get('p2')
    expect(doMesmoItem?.texto).toContain('sem custo (assinatura')

    const trdOutroItem = etapa({ id: 'e1', itemId: 'item2' }, [parte({ id: 'p1' })])
    const doOutroItem = custosDoJob(entrada({ fila: fila([trdOutroItem, assMesmo]) })).partes.get('p2')
    expect(doOutroItem?.custo).toMatchObject({ origem: 'regra' })
  })

  it('etapa removida não isenta a assinatura', () => {
    const trd = etapa({ id: 'e1', removida: true }, [parte({ id: 'p1' })])
    const ass = etapa({ id: 'e2', etapaCod: 'ASS', ordem: 2 }, [parte({ id: 'p2' })])
    const c = custosDoJob(entrada({ fila: fila([trd, ass]) }))
    expect(c.partes.has('p1')).toBe(false)
    expect(c.partes.get('p2')?.custo).toMatchObject({ origem: 'regra' })
  })

  it('o dia da conclusão é o de São Paulo: conclusão às 22h usa a regra do próprio dia', () => {
    const regraDoDia = { ...LAUDA, vigenteAte: '2026-12-04' }
    const tarde = parte({ concluidaEm: '2026-12-05T01:00:00Z' })
    const c = custosDoJob(entrada({ fila: fila([etapa({}, [tarde])]), regras: new Map([['ext1', [regraDoDia]]]) }))
    expect(c.partes.get('p1')?.custo).toMatchObject({ origem: 'regra' })
  })

  it('cotação: o fornecedor cotado recebe o valor da cotação; etapa dividida pede o valor à mão', () => {
    const cotado: ItemParaCusto = {
      ...ITEM,
      destinos: [
        {
          id: 'dest1',
          idioma: 'pt',
          fornecedorId: 'ext1',
          valor: { centavos: 15000, moeda: 'BRL' },
          interpretes: [],
        },
      ],
    }
    const unica = custosDoJob(entrada({ itens: [cotado] })).partes.get('p1')
    expect(unica?.texto).toBe('R$ 150,00 · pela cotação')
    expect(unica?.voltar).toBeNull()

    const dividida = etapa({}, [parte({ id: 'p1', numero: 1 }), parte({ id: 'p2', numero: 2 })])
    const c = custosDoJob(entrada({ itens: [cotado], fila: fila([dividida]) })).partes.get('p1')
    expect(c?.custo).toEqual({ tipo: 'sem_valor', motivo: 'cotacao_dividida' })
  })

  it('duas etapas da mesma tradução no destino cotado dividem a cotação; a correção não tira a cotação da original', () => {
    const cotado: ItemParaCusto = {
      ...ITEM,
      destinos: [
        { id: 'dest1', idioma: 'pt', fornecedorId: 'ext1', valor: { centavos: 15000, moeda: 'BRL' }, interpretes: [] },
      ],
    }
    const segunda = etapa({ id: 'e2', ordem: 2 }, [parte({ id: 'p2' })])
    const duas = custosDoJob(entrada({ itens: [cotado], fila: fila([etapa(), segunda]) }))
    expect(duas.partes.get('p1')?.custo).toEqual({ tipo: 'sem_valor', motivo: 'cotacao_dividida' })

    const correcao = etapa({ id: 'e2', ordem: 2, correcao: true }, [parte({ id: 'p2' })])
    const comCorrecao = custosDoJob(entrada({ itens: [cotado], fila: fila([etapa(), correcao]) }))
    expect(comCorrecao.partes.get('p1')?.texto).toBe('R$ 150,00 · pela cotação')
  })

  it('arquivo a mais como serviço novo (T-162 M20): a cotação nasce sem valor e não repete a do serviço de origem', () => {
    const cotacao = (id: string, centavos: number | null) => ({
      id,
      idioma: 'pt',
      fornecedorId: 'ext1',
      valor: centavos === null ? null : { centavos, moeda: 'BRL' as const },
      interpretes: [],
    })
    const origem: ItemParaCusto = { ...ITEM, destinos: [cotacao('dest1', 15000)] }
    const trdNova = etapa({ id: 'e2', itemId: 'item2', destinoId: 'dest2', ordem: 2, cadeia: 2 }, [parte({ id: 'p2' })])
    // Como `servicoNovoDoArquivo` monta: mesmo fornecedor, valor vazio até a cotação do arquivo novo ser informada.
    const semValor: ItemParaCusto = { ...ITEM, id: 'item2', destinos: [cotacao('dest2', null)] }
    const c = custosDoJob(entrada({ itens: [origem, semValor], fila: fila([etapa(), trdNova]) }))
    expect(c.partes.get('p1')?.custo).toMatchObject({ tipo: 'valor', valor: { centavos: 15000 } })
    expect(c.partes.get('p2')?.custo).not.toMatchObject({ origem: 'cotacao' })
    expect(c.partes.get('p2')?.custo).not.toMatchObject({ valor: { centavos: 15000 } })
    // Informada a cotação do arquivo novo, cada serviço fica com a sua, sem dividir.
    const informada: ItemParaCusto = { ...ITEM, id: 'item2', destinos: [cotacao('dest2', 4000)] }
    const d = custosDoJob(entrada({ itens: [origem, informada], fila: fila([etapa(), trdNova]) }))
    expect(d.partes.get('p1')?.custo).toMatchObject({ tipo: 'valor', valor: { centavos: 15000 } })
    expect(d.partes.get('p2')?.custo).toMatchObject({ tipo: 'valor', valor: { centavos: 4000 } })
  })

  it('regra por página: soma as páginas dos arquivos da parte, ou de todos quando a etapa não é dividida', () => {
    const porPagina: RegraCobranca = { ...LAUDA, unidade: 'pagina', valor: 100000 }
    const regras = new Map([['ext1', [porPagina]]])
    const toda = custosDoJob(entrada({ regras })).partes.get('p1')
    expect(toda?.texto).toBe('R$ 80,00 · pela regra')
    const soUma = etapa({}, [parte({ arquivoIds: ['a2'] })])
    const parcial = custosDoJob(entrada({ regras, fila: fila([soUma]) })).partes.get('p1')
    expect(parcial?.texto).toBe('R$ 50,00 · pela regra')
  })

  it('palavras previstas são as da parte quando não houve contagem', () => {
    const p = parte({ palavrasContadas: null, palavras: 900 })
    const dividida = etapa({}, [p, parte({ id: 'p2', numero: 2, palavras: 600, palavrasContadas: null })])
    const c = custosDoJob(entrada({ fila: fila([dividida]) }))
    // 900 palavras ÷ 180 × R$ 30,00
    expect(c.partes.get('p1')?.texto).toBe('R$ 150,00 · pela regra')
    expect(c.partes.get('p2')?.texto).toBe('R$ 100,00 · pela regra')
  })
})

describe('custo dos serviços sem etapa (depois do "Realizado")', () => {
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
        interpretes: [
          { id: 'int1', pessoaId: 'ext1', valor: { centavos: 80000, moeda: 'BRL' } },
          { id: 'int2', pessoaId: 'interna', valor: { centavos: 50000, moeda: 'BRL' } },
          { id: 'int3', pessoaId: null, valor: null },
        ],
      },
    ],
  }
  const semEtapas = (prontoMarcado: boolean) => fila([], { prontoMarcado })

  it('antes do "Realizado" nada aparece', () => {
    const e = entrada({ itens: [interpretacao], fila: semEtapas(false) })
    expect(custosDoJob(e).servicos).toEqual([])
  })

  it('depois do "Realizado": o intérprete externo aparece com o valor do orçamento', () => {
    const e = entrada({ itens: [interpretacao], fila: semEtapas(true) })
    const { servicos } = custosDoJob(e)
    expect(servicos).toHaveLength(1)
    expect(servicos[0]).toMatchObject({
      rotulo: 'Intérprete · Ana',
      texto: 'R$ 800,00 · pela cotação',
      origem: { profissionalId: 'int1' },
    })
  })

  it('valor informado do intérprete vence o do orçamento', () => {
    const g = gravada({ parteId: null, profissionalId: 'int1' })
    const e = entrada({ itens: [interpretacao], fila: semEtapas(true), gravados: [g] })
    expect(custosDoJob(e).servicos[0]).toMatchObject({ texto: 'R$ 123,45 · informado', voltar: { centavos: 80000 } })
  })

  it('apostilamento cotado sem etapas: custo do destino', () => {
    const apostilamento: ItemParaCusto = {
      ...interpretacao,
      servico: 'apostilamento',
      destinos: [
        { id: 'dest1', idioma: null, fornecedorId: 'ext1', valor: { centavos: 4000, moeda: 'BRL' }, interpretes: [] },
      ],
    }
    const e = entrada({ itens: [apostilamento], fila: semEtapas(true) })
    expect(custosDoJob(e).servicos[0]).toMatchObject({
      rotulo: 'Apostilamento · Ana',
      origem: { destinoId: 'dest1' },
      texto: 'R$ 40,00 · pela cotação',
    })
  })

  it('serviço com etapas não aparece aqui: o custo é de cada parte', () => {
    const e = entrada({ fila: fila([etapa()], { prontoMarcado: true }) })
    expect(custosDoJob(e).servicos).toEqual([])
  })
})

describe('casos de borda', () => {
  const semEtapas = (prontoMarcado: boolean) => fila([], { prontoMarcado })
  const interprete: ItemParaCusto = {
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

  it('custo pago do intérprete só se lê e não muda com o valor do orçamento', () => {
    const pago = gravada({
      parteId: null,
      profissionalId: 'int1',
      valorManual: null,
      pago: true,
      valorFinal: { centavos: 70000, moeda: 'BRL' },
    })
    const e = entrada({ itens: [interprete], fila: semEtapas(true), gravados: [pago] })
    expect(custosDoJob(e).servicos[0]).toMatchObject({ pago: true, voltar: null })
    expect(custosDoJob(e).servicos[0].texto).toContain('pago')
  })

  it('parte paga continua mostrando o valor pago, mesmo com o executor trocado e a parte reaberta', () => {
    const pago = gravada({ pago: true, valorManual: null, valorFinal: { centavos: 50000, moeda: 'BRL' } })
    const mudou = parte({ executorId: 'outro', executorExterno: true, concluida: false, concluidaEm: null })
    const c = custosDoJob(entrada({ fila: fila([etapa({}, [mudou])]), gravados: [pago] })).partes.get('p1')
    expect(c).toMatchObject({ pago: true })
    expect(c?.texto).toBe('R$ 500,00 · pago')
  })

  it('custo informado de parte ainda não concluída fica escondido', () => {
    const e = entrada({
      fila: fila([etapa({}, [parte({ concluida: false, concluidaEm: null })])]),
      gravados: [gravada()],
    })
    expect(custosDoJob(e).partes.size).toBe(0)
  })

  it('cotação dividida também quando a outra parte é de outro executor', () => {
    const cotado: ItemParaCusto = {
      ...ITEM,
      destinos: [
        { id: 'dest1', idioma: 'pt', fornecedorId: 'ext1', valor: { centavos: 15000, moeda: 'BRL' }, interpretes: [] },
      ],
    }
    const dividida = etapa({}, [parte({ id: 'p1' }), parte({ id: 'p2', numero: 2, executorId: 'ext2' })])
    const c = custosDoJob(entrada({ itens: [cotado], fila: fila([dividida]) })).partes.get('p1')
    expect(c?.custo).toEqual({ tipo: 'sem_valor', motivo: 'cotacao_dividida' })
  })
})

describe('leituraDosCustosFalhou', () => {
  it('avisa quando a leitura falha para quem lê custos', () => {
    expect(leituraDosCustosFalhou({ habilitado: true, erro: true })).toBe(true)
  })
  it('não avisa sem erro, nem para quem não lê custos', () => {
    expect(leituraDosCustosFalhou({ habilitado: true, erro: false })).toBe(false)
    expect(leituraDosCustosFalhou({ habilitado: false, erro: true })).toBe(false)
  })
})

describe('textoDoCusto', () => {
  it('sem valor: vazio', () => {
    expect(textoDoCusto({ tipo: 'sem_valor', motivo: 'sem_regra' })).toBe('')
    expect(textoDoCusto({ tipo: 'nao_se_aplica' })).toBe('')
  })
})

describe('parte com adiantamento (T-198)', () => {
  const aberta = parte({ concluida: false, concluidaEm: null })
  const comAdiantado = (centavos: number) =>
    custosDoJob(entrada({ fila: fila([etapa({}, [aberta])]), adiantados: new Map([['p1', centavos]]) })).partes.get(
      'p1',
    )

  it('a parte aberta mostra o custo depois do primeiro adiantamento, com o que falta', () => {
    expect(custosDoJob(entrada({ fila: fila([etapa({}, [aberta])]) })).partes.size).toBe(0)
    const c = comAdiantado(10000)
    expect(c).toMatchObject({ adiantado: 10000, pago: false })
    expect(c?.textoAdiantado.replaceAll('\u00a0', ' ')).toBe('Adiantado R$ 100,00 · falta R$ 200,00')
  })

  it('job cancelado antes de a parte começar: só o adiantado; com a parte já começada, o que falta', () => {
    const cancelado = (iniciada: boolean) =>
      custosDoJob(
        entrada({
          fila: fila([etapa({}, [{ ...aberta, iniciada }])], { cancelado: true }),
          adiantados: new Map([['p1', 10000]]),
        }),
      )
        .partes.get('p1')
        ?.textoAdiantado.replaceAll('\u00a0', ' ')
    expect(cancelado(false)).toBe('Adiantado R$ 100,00')
    expect(cancelado(true)).toBe('Adiantado R$ 100,00 · falta R$ 200,00')
  })

  it('o valor diminuiu: avisa o que foi adiantado a mais', () => {
    expect(comAdiantado(35000)?.textoAdiantado.replaceAll('\u00a0', ' ')).toBe('Adiantado a mais: R$ 50,00')
  })
})
