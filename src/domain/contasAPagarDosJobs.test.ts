import { describe, expect, it } from 'vitest'
import { validarBaixaFornecedor } from './contasAPagar'
import {
  inicioDosLiberadosNoPagar,
  type JobParaAPagar,
  linhasDoCustoPorJob,
  montarContasAPagar,
  pagamentosDosCustos,
  processoDoPago,
  servicoComValorAberto,
  servicosDoGrupo,
  soOsServicos,
  textoDeProcessos,
  textoDoPctDoCusto,
  trabalhosDoJob,
  valorAConfirmarNoPagar,
  valoresDoGrupo,
} from './contasAPagarDosJobs'
import { criarCalendario } from './diasUteis'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from './fila'
import type { ItemParaCusto, LinhaDeCusto } from './job/custosDoJob'
import { QUANDO_PAGAR_PADRAO } from './pagamentoFornecedor'
import type { RegraCobranca } from './regrasCobranca'

const cal = criarCalendario()
const HOJE = '2026-12-10'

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
    // Sexta-feira, 4 de dezembro de 2026.
    concluidaEm: '2026-12-04T15:00:00Z',
    palavrasContadas: 1800,
    ...mudancas,
  }
}

function etapa(partes: ParteDaFila[], mudancas: Partial<EtapaDaFila> = {}): EtapaDaFila {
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

/** R$ 30,00 a lauda de 180 palavras: 1.800 palavras = R$ 300,00. */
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

function job(mudancas: Partial<JobParaAPagar> = {}, entrada: Partial<JobParaAPagar['entrada']> = {}): JobParaAPagar {
  return {
    id: 'job1',
    numero: 10,
    rotulo: '100_10',
    ativo: true,
    liberado: false,
    total: { centavos: 100000, moeda: 'BRL' },
    prontoEm: null,
    entrada: {
      fila: fila([etapa([parte()])]),
      itens: [ITEM],
      regras: new Map([['ext1', [LAUDA]]]),
      gravados: [],
      hoje: HOJE,
      externos: new Set(['ext1']),
      nomes: new Map([['ext1', 'Ana']]),
      ...entrada,
    },
    ...mudancas,
  }
}

const aos30dias = () => ({ modo: 'dias' as const, dias: 30 })
const semCadastro = () => undefined

describe('trabalhosDoJob', () => {
  it('a parte concluída do externo vira um trabalho com o custo, o vencimento e o dia da conclusão', () => {
    const { origens, custos } = trabalhosDoJob(job(), aos30dias)
    expect(origens).toHaveLength(1)
    expect(origens[0]).toMatchObject({
      chave: 'parte:p1',
      fornecedorId: 'ext1',
      concluidaEm: '2026-12-04',
      processo: 'TRD',
      etapaCod: 'TRD',
      jobRotulo: '100_10',
      jobEmProducao: true,
      gravacao: { parteId: 'p1' },
    })
    expect(origens[0].custo).toMatchObject({ tipo: 'valor', valor: { centavos: 30000 } })
    expect(custos).toHaveLength(1)
  })

  it('fornecedor sem "quando pagar" cadastrado: 30 dias (provisório, um ponto só)', () => {
    const { origens } = trabalhosDoJob(job(), semCadastro)
    expect(origens[0].quandoPagar).toEqual(QUANDO_PAGAR_PADRAO)
    expect(QUANDO_PAGAR_PADRAO).toEqual({ modo: 'dias', dias: 30 })
  })

  it('a parte ainda aberta entra, sem data de conclusão (é o "previsto")', () => {
    const aberta = parte({ concluida: false, concluidaEm: null })
    const { origens } = trabalhosDoJob(job({}, { fila: fila([etapa([aberta])]) }), aos30dias)
    expect(origens[0].concluidaEm).toBeNull()
    expect(origens[0].custo.tipo).toBe('valor')
  })

  it('executor interno e etapa removida não geram trabalho', () => {
    const interna = parte({ executorExterno: false })
    expect(trabalhosDoJob(job({}, { fila: fila([etapa([interna])]) }), aos30dias).origens).toEqual([])
    const removida = etapa([parte()], { removida: true })
    expect(trabalhosDoJob(job({}, { fila: fila([removida]) }), aos30dias).origens).toEqual([])
  })

  it('intérprete só depois do "Realizado", com o dia do "Realizado" e o valor do orçamento', () => {
    const interpretacao: ItemParaCusto = {
      ...ITEM,
      servico: 'interpretacao',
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
    const antes = job({}, { fila: fila([], { prontoMarcado: false }), itens: [interpretacao] })
    expect(trabalhosDoJob(antes, aos30dias).origens).toEqual([])
    const depois = job(
      { prontoEm: '2026-12-08T20:00:00Z' },
      { fila: fila([], { prontoMarcado: true }), itens: [interpretacao] },
    )
    const [i] = trabalhosDoJob(depois, aos30dias).origens
    expect(i).toMatchObject({
      chave: 'profissional:int1',
      fornecedorId: 'ext1',
      concluidaEm: '2026-12-08',
      processo: 'Intérprete',
      etapaCod: null,
      gravacao: { profissionalId: 'int1' },
    })
    expect(i.custo).toMatchObject({ tipo: 'valor', valor: { centavos: 80000 } })
  })
})

describe('montarContasAPagar', () => {
  const montar = (jobs: JobParaAPagar[], quandoPagarDe: Parameters<typeof trabalhosDoJob>[1] = aos30dias) =>
    montarContasAPagar({ jobs, quandoPagarDe, hoje: HOJE, calendario: cal })

  it('30 dias depois de sexta 04/12 cai no domingo 03/01: o vencimento é a segunda 04/01', () => {
    const { grupos } = montar([job()])
    expect(grupos).toHaveLength(1)
    expect(grupos[0]).toMatchObject({ fornecedorId: 'ext1', vencimento: '2027-01-04', total: { centavos: 30000 } })
    expect(grupos[0].itens[0].jobRotulo).toBe('100_10')
  })

  it('"mediante aprovação" sem a marcação do consultor não vence: fica em "aguardando", fora de "A pagar" (T-169 C)', () => {
    const r = montar([job()], () => ({ modo: 'aprovacao', dias: null }))
    expect(r.grupos).toEqual([])
    expect(r.indicadores).toMatchObject({ aPagar: 0, vencido: 0, temVencido: false })
    expect(r.aguardando.map((o) => o.chave)).toEqual(['parte:p1'])
    expect(r.totalAguardando).toBe(30000)
  })

  it('"mediante aprovação" vence no dia da marcação, não no da conclusão (T-169 C)', () => {
    // Concluída na sexta 04/12; o consultor marcou na terça 08/12.
    const { grupos, aguardando, totalAguardando } = montar(
      [job({ aprovacoes: new Map([['p1', '2026-12-08T13:00:00Z']]) })],
      () => ({ modo: 'aprovacao', dias: null }),
    )
    expect(grupos[0]).toMatchObject({ vencimento: '2026-12-08', total: { centavos: 30000 } })
    expect(aguardando).toEqual([])
    expect(totalAguardando).toBe(0)
  })

  it('marcação anterior à conclusão (conclusão desfeita e refeita) não vale', () => {
    const { grupos, aguardando } = montar([job({ aprovacoes: new Map([['p1', '2026-12-03T13:00:00Z']]) })], () => ({
      modo: 'aprovacao',
      dias: null,
    }))
    expect(grupos).toEqual([])
    expect(aguardando).toHaveLength(1)
  })

  it('tradutor que deixou de ser "mediante aprovação" ignora a marcação e conta da conclusão', () => {
    const marcada = new Map([['p1', '2026-12-08T13:00:00Z']])
    const { grupos } = montar([job({ aprovacoes: marcada })], () => ({ modo: 'dias', dias: 3 }))
    expect(grupos[0].vencimento).toBe('2026-12-07')
  })

  it('job cancelado: a parte iniciada conta da data que a leitura entrega, sem esperar aprovação (T-177)', () => {
    const cancelado = job({ ativo: false }, { fila: fila([etapa([parte()])], { cancelado: true }) })
    const { grupos, aguardando } = montar([cancelado], () => ({ modo: 'aprovacao', dias: null }))
    expect(aguardando).toEqual([])
    expect(grupos[0].vencimento).toBe('2026-12-04')
  })

  it('duas partes do mesmo tradutor com marcações em dias diferentes viram dois grupos', () => {
    const duas = job(
      {
        aprovacoes: new Map([
          ['p1', '2026-12-08T13:00:00Z'],
          ['p2', '2026-12-09T13:00:00Z'],
        ]),
      },
      { fila: fila([etapa([parte(), parte({ id: 'p2', numero: 2 })])]) },
    )
    const { grupos } = montar([duas], () => ({ modo: 'aprovacao', dias: null }))
    expect(grupos.map((g) => g.vencimento)).toEqual(['2026-12-08', '2026-12-09'])
  })

  it('o mesmo custo dá o mesmo vencimento em "A pagar" e em trabalhosDoJob, com e sem marcação', () => {
    const marcada = job({ aprovacoes: new Map([['p1', '2026-12-08T13:00:00Z']]) })
    const aprovacao = () => ({ modo: 'aprovacao' as const, dias: null })
    const origens = trabalhosDoJob(marcada, aprovacao).origens
    expect(origens[0].aprovadoEm).toBe('2026-12-08')
    expect(trabalhosDoJob(job(), aprovacao).origens[0].aprovadoEm).toBeNull()
  })

  it('sem regra nem valor: vai para "sem valor calculado", fora do total', () => {
    const { grupos, semValor, indicadores } = montar([job({}, { regras: new Map() })])
    expect(grupos).toEqual([])
    expect(semValor.map((o) => o.chave)).toEqual(['parte:p1'])
    expect(indicadores.aPagar).toBe(0)
  })

  it('serviços do mesmo fornecedor e do mesmo vencimento ficam num grupo só, de jobs diferentes', () => {
    const outro = job(
      { id: 'job2', numero: 11, rotulo: '101_11' },
      { fila: fila([etapa([parte({ id: 'p2' })])], { id: 'job2' }) },
    )
    const { grupos } = montar([job(), outro])
    expect(grupos).toHaveLength(1)
    expect(grupos[0].itens.map((i) => i.jobRotulo)).toEqual(['100_10', '101_11'])
    expect(grupos[0].total.centavos).toBe(60000)
  })

  it('indicadores: vencido conta quem venceu antes de hoje; previsto só soma o job em produção', () => {
    const aberta = parte({ id: 'p3', concluida: false, concluidaEm: null })
    const emProducao = job(
      { id: 'job3', numero: 12, rotulo: '102_12' },
      { fila: fila([etapa([aberta])], { id: 'job3' }) },
    )
    const velha = job(
      { id: 'job4', numero: 13, rotulo: '103_13', liberado: true },
      {
        fila: fila([etapa([parte({ id: 'p4', concluidaEm: '2026-10-01T15:00:00Z' })])], { id: 'job4', liberado: true }),
      },
    )
    const { indicadores } = montar([job(), emProducao, velha])
    expect(indicadores.aPagar).toBe(60000)
    expect(indicadores.vencido).toBe(30000)
    expect(indicadores.temVencido).toBe(true)
    expect(indicadores.previsto).toBe(30000)
  })

  it('job cancelado não entra no custo por job nem no previsto', () => {
    const aberta = parte({ concluida: false, concluidaEm: null })
    const cancelado = job({ ativo: false }, { fila: fila([etapa([aberta])], { cancelado: true }) })
    const r = montar([cancelado])
    expect(r.custoPorJob).toEqual([])
    expect(r.indicadores.previsto).toBe(0)
  })

  it('custo já pago sai de "a pagar" e continua no custo por job com o valor gravado', () => {
    const gravado: LinhaDeCusto = {
      parteId: 'p1',
      destinoId: null,
      profissionalId: null,
      fornecedorId: 'ext1',
      valorManual: null,
      valorFinal: { centavos: 25000, moeda: 'BRL' },
      pago: true,
    }
    const r = montar([job({}, { gravados: [gravado] })])
    expect(r.grupos).toEqual([])
    expect(r.custoPorJob[0]).toMatchObject({ custoExterno: 25000, pct: 2500, aInformar: 0 })
  })
})

describe('montarContasAPagar: casos de borda', () => {
  const montar = (jobs: JobParaAPagar[]) =>
    montarContasAPagar({ jobs, quandoPagarDe: () => ({ modo: 'aprovacao', dias: null }), hoje: HOJE, calendario: cal })

  it('marcado num feriado nacional e "mediante aprovação": vence no dia útil seguinte', () => {
    // 02/11/2026 (segunda) é Finados, feriado nacional.
    const noFeriado = job(
      { aprovacoes: new Map([['p1', '2026-11-02T15:00:00Z']]) },
      { fila: fila([etapa([parte({ concluidaEm: '2026-10-30T15:00:00Z' })])]) },
    )
    expect(montar([noFeriado]).grupos[0].vencimento).toBe('2026-11-03')
  })

  it('custo informado em R$ 0,00 não entra em "a pagar" nem em "sem valor", mas aparece no custo por job', () => {
    const zero = { centavos: 0, moeda: 'BRL' as const }
    const gravado: LinhaDeCusto = {
      parteId: 'p1',
      destinoId: null,
      profissionalId: null,
      fornecedorId: 'ext1',
      valorManual: zero,
      valorFinal: zero,
      pago: false,
    }
    const r = montar([job({}, { gravados: [gravado] })])
    expect(r.grupos).toEqual([])
    expect(r.semValor).toEqual([])
    expect(r.custoPorJob).toHaveLength(1)
    expect(r.custoPorJob[0]).toMatchObject({ custoExterno: 0, pct: 0 })
  })

  it('um job com dado ruim vai para "comProblema" e os outros continuam', () => {
    const quebrado = job(
      { id: 'ruim', rotulo: '9_9' },
      { fila: undefined as unknown as JobParaAPagar['entrada']['fila'] },
    )
    const r = montar([quebrado, job({ aprovacoes: new Map([['p1', '2026-12-08T13:00:00Z']]) })])
    expect(r.comProblema).toEqual([{ id: 'ruim', rotulo: '9_9' }])
    expect(r.grupos).toHaveLength(1)
  })
})

describe('montarContasAPagar: adiantado, antes de o serviço terminar (T-198)', () => {
  const adiantado = () => ({ modo: 'antecipado' as const, dias: null })
  const aberta = (mudancas: Partial<ParteDaFila> = {}) => parte({ concluida: false, concluidaEm: null, ...mudancas })
  const comParte = (p: ParteDaFila, mudancas: Partial<JobParaAPagar> = {}, daFila: Partial<JobParaFila> = {}) =>
    job(mudancas, { fila: fila([etapa([p])], daFila) })
  const montar = (jobs: JobParaAPagar[], quandoPagarDe: Parameters<typeof trabalhosDoJob>[1] = adiantado) =>
    montarContasAPagar({ jobs, quandoPagarDe, hoje: HOJE, calendario: cal })
  const pago: LinhaDeCusto = {
    parteId: 'p1',
    destinoId: null,
    profissionalId: null,
    fornecedorId: 'ext1',
    valorManual: null,
    valorFinal: { centavos: 30000, moeda: 'BRL' },
    pago: true,
  }

  it('a parte aberta aparece no bloco, com o valor calculado, sem vencimento e sem entrar nos indicadores', () => {
    const r = montar([comParte(aberta({ palavras: 1800 }))])
    expect(r.adiantados).toHaveLength(1)
    expect(r.adiantados[0]).toMatchObject({ fornecedorId: 'ext1', vencimento: null, total: { centavos: 30000 } })
    expect(r.totalAdiantado).toBe(30000)
    expect(r.grupos).toEqual([])
    expect(r.indicadores).toMatchObject({ aPagar: 0, vencido: 0, previsto: 30000 })
  })

  it('com uma parte adiantada: o bloco mostra o que falta e a baixa leva o valor inteiro, o adiantado e a versão lida', () => {
    const comAdiantado = (p: ParteDaFila) =>
      job({ versoes: new Map([['p1', 'v1']]) }, { fila: fila([etapa([p])]), adiantados: new Map([['p1', 10000]]) })
    const r = montar([comAdiantado(aberta({ palavras: 1800 }))])
    expect(r.totalAdiantado).toBe(20000)
    expect(r.indicadores.previsto).toBe(20000)
    expect(r.custoPorJob[0].custoExterno).toBe(30000) // o serviço inteiro, uma vez só
    const baixa = { origem: { parteId: 'p1' }, centavos: 30000, adiantado: 10000, versao: 'v1', regraId: 'r1' }
    expect(servicosDoGrupo(r.adiantados[0])).toEqual([{ ...baixa, vencimento: null }])
    expect(servicoComValorAberto(r.adiantados[0])?.valor.centavos).toBe(20000)
    // A janela aberta percebe que os valores mudaram na releitura.
    expect(valoresDoGrupo(r.adiantados[0])).toBe('parte:p1=20000/10000')
    // Entregue: só o resto em "A pagar", sem campo para mudar o valor.
    const entregue = montar([comAdiantado(parte())])
    expect(entregue.indicadores.aPagar).toBe(20000)
    expect(servicosDoGrupo(entregue.grupos[0])).toMatchObject([baixa])
    expect(servicoComValorAberto(entregue.grupos[0])).toBeNull()
  })

  it('com mais de um serviço não há valor em parte; a lista "Pagos" diz o que foi adiantado', () => {
    const dois = montar([job({}, { fila: fila([etapa([aberta(), aberta({ id: 'p2', numero: 2 })])]) })]).adiantados[0]
    expect(dois.itens.length === 2 ? servicoComValorAberto(dois) : 'sem dois serviços').toBeNull()
    expect(processoDoPago('TRD', true)).toBe('TRD · adiantado')
    expect(processoDoPago('TRD', false)).toBe('TRD')
  })

  it('o "dar baixa" leva o valor e a regra, sem vencimento', () => {
    const r = montar([comParte(aberta({ palavras: 1800 }))])
    expect(servicosDoGrupo(r.adiantados[0])).toEqual([
      { origem: { parteId: 'p1' }, centavos: 30000, adiantado: 0, versao: null, regraId: 'r1', vencimento: null },
    ])
  })

  it('sem valor: o serviço aparece no bloco para informar e não soma', () => {
    const r = montar([job({}, { fila: fila([etapa([aberta()])]), regras: new Map() })])
    expect(r.adiantados[0].itens).toEqual([])
    expect(r.adiantados[0].servicos.map((o) => o.chave)).toEqual(['parte:p1'])
    expect(r.totalAdiantado).toBe(0)
    expect(r.semValor).toEqual([])
  })

  it('job liberado, cancelado, parte de etapa removida e tradutor de outra forma ficam de fora', () => {
    const p = () => aberta({ palavras: 1800 })
    expect(montar([comParte(p(), { liberado: true }, { liberado: true })]).adiantados).toEqual([])
    expect(montar([comParte(p(), { ativo: false }, { cancelado: true })]).adiantados).toEqual([])
    const removida = job({}, { fila: fila([etapa([p()], { removida: true })]) })
    expect(montar([removida]).adiantados).toEqual([])
    expect(montar([comParte(p())], aos30dias).adiantados).toEqual([])
  })

  it('job em stand by continua no bloco', () => {
    const r = montar([comParte(aberta({ palavras: 1800 }), {}, { emStandBy: true })])
    expect(r.adiantados).toHaveLength(1)
  })

  it('pago: sai do bloco e não volta quando o serviço é concluído; o custo por job conta uma vez', () => {
    for (const p of [aberta({ palavras: 1800 }), parte()]) {
      const r = montar([job({}, { fila: fila([etapa([p])]), gravados: [pago] })])
      expect(r.adiantados).toEqual([])
      expect(r.grupos).toEqual([])
      expect(r.indicadores.previsto).toBe(0)
      expect(r.custoPorJob[0].custoExterno).toBe(30000)
    }
  })

  it('estornado: volta ao bloco (aberta) ou a "A pagar" (concluída)', () => {
    const estornado = { ...pago, pago: false }
    const r = montar([job({}, { fila: fila([etapa([aberta({ palavras: 1800 })])]), gravados: [estornado] })])
    expect(r.adiantados[0].total.centavos).toBe(30000)
    const concluida = montar([job({}, { gravados: [estornado] })])
    expect(concluida.adiantados).toEqual([])
    expect(concluida.grupos[0].total.centavos).toBe(30000)
  })

  it('serviços de dois jobs do mesmo tradutor: paga-se só o que for marcado', () => {
    const outro = job(
      { id: 'job2', numero: 11, rotulo: '101_11' },
      { fila: fila([etapa([aberta({ id: 'p2', palavras: 1800 })])], { id: 'job2' }) },
    )
    const [grupo] = montar([outro, comParte(aberta({ palavras: 1800 }))]).adiantados
    // Do job mais antigo para o mais novo.
    expect(grupo.itens.map((i) => i.chave)).toEqual(['parte:p1', 'parte:p2'])
    const so = soOsServicos(grupo, new Set(['parte:p1']))
    expect(so.total.centavos).toBe(30000)
    expect(servicosDoGrupo(so).map((s) => s.origem)).toEqual([{ parteId: 'p1' }])
    expect(soOsServicos(grupo, new Set()).total.centavos).toBe(0)
  })
})

describe('janela dos liberados lidos', () => {
  it('começa um ano antes de hoje', () => {
    expect(inicioDosLiberadosNoPagar('2026-12-10')).toBe('2025-12-10')
  })
})

describe('custo por job', () => {
  const comCustos = (j: JobParaAPagar, custos: Parameters<typeof linhasDoCustoPorJob>[0][number]['custos']) => ({
    ...j,
    custos,
  })
  const valor = (centavos: number) => ({
    tipo: 'valor' as const,
    valor: { centavos, moeda: 'BRL' as const },
    origem: 'regra' as const,
  })

  it('job de R$ 1.000,00 com custo de R$ 250,00 = 25%', () => {
    const [l] = linhasDoCustoPorJob([comCustos(job(), [valor(25000)])])
    expect(l).toMatchObject({
      valorDoJob: 100000,
      custoExterno: 25000,
      pct: 2500,
      aInformar: 0,
      situacao: 'Em produção',
    })
    expect(textoDoPctDoCusto(l)).toBe('25,00%')
  })

  it('custo a informar: "—" e o aviso, nunca 0% (P-37)', () => {
    const semValor = { tipo: 'sem_valor' as const, motivo: 'sem_regra' as const }
    const [l] = linhasDoCustoPorJob([comCustos(job(), [semValor])])
    expect(l.aInformar).toBe(1)
    expect(l.custoExterno).toBe(0)
    expect(textoDoPctDoCusto(l)).toBe('—')
  })

  it('job sem valor gravado: valor e percentual nulos, custo aparece', () => {
    const [l] = linhasDoCustoPorJob([comCustos(job({ total: null }), [valor(25000)])])
    expect(l).toMatchObject({ valorDoJob: null, custoExterno: 25000, pct: null })
    expect(textoDoPctDoCusto(l)).toBe('—')
  })

  it('custo zero informado entra (D3); liberado aparece como "Liberado"; do número maior para o menor', () => {
    const a = comCustos(job({ id: 'a', numero: 5, rotulo: '5' }), [valor(0)])
    const b = comCustos(job({ id: 'b', numero: 9, rotulo: '9', liberado: true }), [valor(1000)])
    const linhas = linhasDoCustoPorJob([a, b])
    expect(linhas.map((l) => [l.rotulo, l.situacao])).toEqual([
      ['9', 'Liberado'],
      ['5', 'Em produção'],
    ])
    expect(linhas[1].custoExterno).toBe(0)
  })
})

describe('dar baixa', () => {
  it('cada serviço leva o valor calculado, a regra que o calculou e o vencimento', () => {
    const { grupos } = montarContasAPagar({ jobs: [job()], quandoPagarDe: aos30dias, hoje: HOJE, calendario: cal })
    expect(servicosDoGrupo(grupos[0])).toEqual([
      {
        origem: { parteId: 'p1' },
        centavos: 30000,
        adiantado: 0,
        versao: null,
        regraId: 'r1',
        vencimento: '2027-01-04',
      },
    ])
  })

  it('valor informado à mão não leva regra', () => {
    const manual: LinhaDeCusto = {
      parteId: 'p1',
      destinoId: null,
      profissionalId: null,
      fornecedorId: 'ext1',
      valorManual: { centavos: 12345, moeda: 'BRL' },
      valorFinal: { centavos: 12345, moeda: 'BRL' },
      pago: false,
    }
    const { grupos } = montarContasAPagar({
      jobs: [job({}, { gravados: [manual] })],
      quandoPagarDe: aos30dias,
      hoje: HOJE,
      calendario: cal,
    })
    expect(servicosDoGrupo(grupos[0])[0]).toMatchObject({ centavos: 12345, regraId: null })
  })

  it('a janela só pede a data; no futuro recusa com a frase do banco', () => {
    expect(validarBaixaFornecedor({ data: '2026-12-10', hoje: HOJE })).toEqual({ ok: true, data: '2026-12-10' })
    expect(validarBaixaFornecedor({ data: '2026-12-11', hoje: HOJE })).toEqual({
      ok: false,
      mensagens: ['A data do pagamento não pode ser no futuro.'],
    })
  })

  it('"1 processo" e "3 processos"', () => {
    expect(textoDeProcessos(1)).toBe('1 processo')
    expect(textoDeProcessos(3)).toBe('3 processos')
  })
})

describe('pagamentosDosCustos', () => {
  const custo = (pagamentoId: string, centavos: number, data: string, estornadoEm: string | null = null) => ({
    pagamentoId,
    fornecedorId: 'ext1',
    data,
    estornadoEm,
    valor: { centavos, moeda: 'BRL' as const },
  })

  it('reúne os serviços de cada pagamento com o total gravado, do mais recente para o mais antigo', () => {
    const r = pagamentosDosCustos([
      custo('a', 1000, '2026-12-01'),
      custo('b', 500, '2026-12-05'),
      custo('a', 2000, '2026-12-01'),
    ])
    expect(r.map((p) => [p.pagamentoId, p.total.centavos, p.custos.length])).toEqual([
      ['b', 500, 1],
      ['a', 3000, 2],
    ])
  })

  it('pagamento estornado não aparece', () => {
    expect(pagamentosDosCustos([custo('a', 1000, '2026-12-01', '2026-12-02T10:00:00Z')])).toEqual([])
  })
})

describe('valorAConfirmarNoPagar (T-196)', () => {
  const pendentes = new Set(['d1'])
  const valor = { centavos: 50_000, moeda: 'BRL' as const }
  it('só no idioma com valor a confirmar e quando o custo vem da cotação, foi informado ou falta', () => {
    const aviso = (destinoId: string | null, origem: 'cotacao' | 'manual' | 'regra' | 'assinatura') =>
      valorAConfirmarNoPagar({ destinoId, custo: { tipo: 'valor', valor, origem } }, pendentes)
    expect(aviso('d1', 'cotacao')).toBe(true)
    expect(aviso('d1', 'manual')).toBe(true)
    expect(aviso('d1', 'regra')).toBe(false)
    expect(aviso('d1', 'assinatura')).toBe(false)
    expect(aviso('d2', 'cotacao')).toBe(false)
    expect(aviso(null, 'cotacao')).toBe(false)
  })
})
