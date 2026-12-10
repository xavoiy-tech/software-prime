import { describe, expect, it } from 'vitest'
import type { EtapaDaFila, ParteDaFila } from './fila'
import { formatarDinheiro } from './formato'
import {
  blocosDaVisaoGeral,
  indicadoresDaAbaOrcamentos,
  indicadoresDaVisaoGeral,
  type JobParaPainel,
  juntarJobsDoPainel,
  notaDasOutrasMoedas,
  type OrcamentoParaPainel,
  proximosPrazos,
  textoDaCarga,
  textoDaSoma,
  textoDosJobsLiberados,
  trabalhoPorExecutor,
} from './painel'

// ---------------------------------------------------------------------------
// Construtores. Quarta-feira, 9/12/2026.

const HOJE = '2026-12-09'
// 12h em São Paulo (UTC-3) de HOJE
const MEIO_DIA = '2026-12-09T15:00:00Z'

let seq = 0
const parte = (o: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id: `p${++seq}`,
  executorId: null,
  executorExterno: false,
  iniciada: false,
  pausada: false,
  concluida: false,
  numero: 1,
  arquivoIds: [],
  parcialNumero: null,
  prazo: null,
  hora: null,
  palavras: null,
  priorizadaEm: null,
  iniciadaEm: null,
  concluidaEm: null,
  palavrasContadas: null,
  ...o,
})

const etapa = (o: Partial<EtapaDaFila> = {}): EtapaDaFila => ({
  id: `e${++seq}`,
  etapaCod: 'TRD',
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem: 1,
  revisaoParalela: false,
  partes: [parte()],
  revisorFinaliza: false,
  rodada: 1,
  correcao: false,
  contaEmTarefas: false,
  mostraImagens: false,
  palavrasPadrao: null,
  ...o,
})

const job = (o: Partial<JobParaPainel> = {}): JobParaPainel => ({
  id: `j${++seq}`,
  etapas: [],
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  prazo: null,
  prazoHora: null,
  itens: [],
  numero: seq,
  orcamentoNumero: seq,
  moeda: 'BRL',
  total: 100_00,
  aprovadoEm: '2026-12-01T15:00:00Z',
  aprovacaoDesfeita: false,
  liberadoEm: null,
  prazoCliente: null,
  ...o,
})

const orc = (o: Partial<OrcamentoParaPainel> = {}): OrcamentoParaPainel => ({
  id: `o${++seq}`,
  numero: seq,
  moeda: 'BRL',
  total: 100_00,
  status: 'Aguardando aprovação',
  criadoEm: MEIO_DIA,
  recebidoEm: null,
  importado: false,
  ...o,
})

const visao = (orcamentos: OrcamentoParaPainel[], jobs: JobParaPainel[] = []) =>
  indicadoresDaVisaoGeral({ orcamentos, jobs, hoje: HOJE })
const aba = (orcamentos: OrcamentoParaPainel[], jobs: JobParaPainel[] = []) =>
  indicadoresDaAbaOrcamentos({ orcamentos, jobs, hoje: HOJE })

// ---------------------------------------------------------------------------

describe('Visão Geral: orçamentos feitos e jobs aprovados', () => {
  it('soma por moeda sem misturar R$ e US$', () => {
    const r = visao([orc({ total: 1000_00 }), orc({ total: 50_00, moeda: 'USD' }), orc({ total: 5_00 })])
    expect(r.orcamentosFeitos.quantidade).toBe(3)
    expect(r.orcamentosFeitos.somas).toEqual({ BRL: 1005_00, USD: 50_00, EUR: 0, CAD: 0 })
    expect(textoDaSoma(3, r.orcamentosFeitos.somas)).toBe(
      `${formatarDinheiro(1005_00, 'BRL')} · ${formatarDinheiro(50_00, 'USD')}`,
    )
  })

  it('só US$ escreve só US$', () => {
    const r = visao([orc({ total: 50_00, moeda: 'USD' })])
    expect(textoDaSoma(r.orcamentosFeitos.quantidade, r.orcamentosFeitos.somas)).toBe(formatarDinheiro(50_00, 'USD'))
  })

  it('valor zero conta na quantidade e soma R$ 0,00', () => {
    const r = visao([orc({ total: 0 })])
    expect(r.orcamentosFeitos.quantidade).toBe(1)
    expect(textoDaSoma(1, r.orcamentosFeitos.somas)).toBe(formatarDinheiro(0, 'BRL'))
  })

  it('sem nenhum item, "nenhum ainda"', () => {
    const r = visao([])
    expect(r.orcamentosFeitos.quantidade).toBe(0)
    expect(textoDaSoma(0, r.orcamentosFeitos.somas)).toBe('nenhum ainda')
    expect(textoDaSoma(r.jobsAprovados.quantidade, r.jobsAprovados.somas)).toBe('nenhum ainda')
  })

  it('o dia é o de São Paulo: 23h30 conta no dia; 01h UTC conta no dia anterior', () => {
    // 23h30 de 9/12 em São Paulo = 02h30 UTC de 10/12
    expect(visao([orc({ criadoEm: '2026-12-10T02:30:00Z' })]).orcamentosFeitos.quantidade).toBe(1)
    // 01h UTC de 9/12 = 22h de 8/12 em São Paulo
    expect(visao([orc({ criadoEm: '2026-12-09T01:00:00Z' })]).orcamentosFeitos.quantidade).toBe(0)
    // 00h30 em São Paulo = 03h30 UTC
    expect(visao([orc({ criadoEm: '2026-12-09T03:30:00Z' })]).orcamentosFeitos.quantidade).toBe(1)
    // 00h30 do dia seguinte em São Paulo não conta
    expect(visao([orc({ criadoEm: '2026-12-10T03:30:00Z' })]).orcamentosFeitos.quantidade).toBe(0)
  })

  it('importado não conta; incompleto conta', () => {
    const r = visao([orc({ importado: true }), orc({ status: 'A completar' })])
    expect(r.orcamentosFeitos.quantidade).toBe(1)
  })

  it('jobs aprovados hoje: quantidade e soma por moeda, no fuso de São Paulo', () => {
    const r = visao(
      [],
      [
        job({ aprovadoEm: '2026-12-10T02:30:00Z', total: 10_10 }),
        job({ aprovadoEm: MEIO_DIA, total: 20_00, moeda: 'USD' }),
        job({ aprovadoEm: '2026-12-09T01:00:00Z', total: 999_00 }),
      ],
    )
    expect(r.jobsAprovados.quantidade).toBe(2)
    expect(r.jobsAprovados.somas).toEqual({ BRL: 10_10, USD: 20_00, EUR: 0, CAD: 0 })
  })

  it('não altera a entrada', () => {
    const orcamentos = [orc()]
    const copia = structuredClone(orcamentos)
    visao(orcamentos)
    expect(orcamentos).toEqual(copia)
  })
})

describe('Visão Geral: o que cada perfil vê', () => {
  it.each([
    ['coordenacao', true, true, true],
    ['comercial', true, false, false],
    ['financeiro', false, false, false],
    ['executor', false, false, false],
  ] as const)('%s', (perfil, novoOrcamento, etapasEExecutores, trabalho) => {
    expect(blocosDaVisaoGeral(perfil)).toEqual({ novoOrcamento, etapasEExecutores, trabalhoPorExecutor: trabalho })
  })
})

describe('Visão Geral: orçamento só com o que o número usa', () => {
  it('conta sem status nem número (arquivado e "A completar" entram) e não mistura as quatro moedas', () => {
    const feito = (moeda: 'BRL' | 'USD' | 'EUR' | 'CAD', total: number) => ({
      moeda,
      total,
      criadoEm: MEIO_DIA,
      importado: false,
    })
    const r = indicadoresDaVisaoGeral({
      orcamentos: [feito('BRL', 1_00), feito('USD', 2_00), feito('EUR', 3_00), feito('CAD', 4_00)],
      jobs: [],
      hoje: HOJE,
    })
    expect(r.orcamentosFeitos).toEqual({ quantidade: 4, somas: { BRL: 1_00, USD: 2_00, EUR: 3_00, CAD: 4_00 } })
  })
})

describe('Visão Geral: junção dos jobs', () => {
  it('une pelo id: valor e número dos indicadores, etapas e estado da leitura com etapas', () => {
    const indicador = job({ id: 'j1', numero: 10, total: 50_00, etapas: [], emStandBy: false })
    const { id, prazo, prazoHora, liberado, cancelado, itens } = indicador
    const fila = {
      id,
      prazo,
      prazoHora,
      liberado,
      cancelado,
      itens,
      prontoMarcado: false,
      emStandBy: true,
      etapas: [etapa()],
    }
    const r = juntarJobsDoPainel([indicador, job({ id: 'sem-par' })], [fila, { ...fila, id: 'outro' }])
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ id: 'j1', numero: 10, total: 50_00, emStandBy: true })
    expect(r[0].etapas).toBe(fila.etapas)
  })
})

describe('Visão Geral: liberados hoje e em andamento', () => {
  const liberado = (numero: number, liberadoEm = MEIO_DIA) => job({ numero, liberado: true, liberadoEm })

  it.each([
    [0, 'nenhum ainda'],
    [1, '21461'],
    [4, '21461, 21462, 21463, 21464'],
    [5, '21461, 21462, 21463, 21464…'],
  ])('com %i liberados escreve "%s"', (n, texto) => {
    // do maior para o menor número: a saída sai em ordem crescente
    const jobs = Array.from({ length: n }, (_, i) => liberado(21461 + n - 1 - i))
    const r = visao([], jobs).jobsLiberados
    expect(r.quantidade).toBe(n)
    expect(textoDosJobsLiberados(r.numeros, r.temMais)).toBe(texto)
  })

  it('ordena pelo número do job e ignora liberado em outro dia', () => {
    const r = visao([], [liberado(30), liberado(10), liberado(20, '2026-12-08T15:00:00Z'), liberado(5)]).jobsLiberados
    expect(r.quantidade).toBe(3)
    expect(r.numeros).toEqual([5, 10, 30])
    expect(r.temMais).toBe(false)
  })

  it('em andamento: liberado e cancelado ficam fora; stand by entra e é contado à parte', () => {
    const r = visao(
      [],
      [job(), job({ emStandBy: true }), job({ liberado: true, liberadoEm: MEIO_DIA }), job({ cancelado: true })],
    ).jobsEmAndamento
    expect(r).toEqual({ quantidade: 2, emStandBy: 1 })
  })
})

describe('Próximos prazos', () => {
  it('13 jobs devolvem 12', () => {
    const jobs = Array.from({ length: 13 }, (_, i) => job({ numero: i + 1, prazo: '2026-12-15' }))
    expect(proximosPrazos(jobs, HOJE)).toHaveLength(12)
  })

  it('deixa de fora stand by, liberado e cancelado', () => {
    const a = job({ numero: 1, prazo: '2026-12-10' })
    const r = proximosPrazos(
      [
        a,
        job({ numero: 2, prazo: '2026-12-10', emStandBy: true }),
        job({ numero: 3, prazo: '2026-12-10', liberado: true }),
        job({ numero: 4, prazo: '2026-12-10', cancelado: true }),
      ],
      HOJE,
    )
    expect(r.map((l) => l.job.numero)).toEqual([1])
  })

  it('ordena por prazo e hora, sem prazo por último, sem hora antes da hora, empate pelo número', () => {
    const r = proximosPrazos(
      [
        job({ numero: 1 }),
        job({ numero: 2, prazo: '2026-12-12', prazoHora: '09:00' }),
        job({ numero: 3, prazo: '2026-12-11', prazoHora: '15:00' }),
        job({ numero: 4, prazo: '2026-12-11', prazoHora: '09:00' }),
        job({ numero: 5, prazo: '2026-12-11' }),
        job({ numero: 7, prazo: '2026-12-11', prazoHora: '09:00' }),
        job({ numero: 6, prazo: '2026-12-11', prazoHora: '09:00' }),
      ],
      HOJE,
    )
    expect(r.map((l) => l.job.numero)).toEqual([5, 4, 6, 7, 3, 2, 1])
  })

  it('lista vazia', () => {
    expect(proximosPrazos([], HOJE)).toEqual([])
  })

  it('traz status, executores da etapa atual sem repetir e o rótulo do prazo', () => {
    const e = etapa({
      partes: [
        parte({ executorId: 'ana', iniciada: true }),
        parte({ executorId: 'ana' }),
        parte({ executorId: 'bruna' }),
        parte(),
      ],
    })
    const [linha] = proximosPrazos([job({ etapas: [e], prazo: '2026-12-07', prazoHora: '18:00' })], HOJE)
    expect(linha.status.tipo).toBe('em_producao')
    expect(linha.status.codigo).toBe('TRD')
    expect(linha.statusParaConsultor.rotulo).toBe('Em andamento')
    expect(linha.executorIds).toEqual(['ana', 'bruna'])
    expect(linha.prazo.complemento).toBe('2d atraso')
  })

  it('job pronto só aparece "Disponível para liberar" depois do clique da coordenação (T-84 R4)', () => {
    const etapas = [etapa({ partes: [parte({ executorId: 'ana', concluida: true })] })]
    const [semClique] = proximosPrazos([job({ etapas })], HOJE)
    expect(semClique.statusParaConsultor.rotulo).toBe('Em andamento')
    const [comClique] = proximosPrazos([job({ etapas, prontoMarcado: true })], HOJE)
    expect(comClique.statusParaConsultor.rotulo).toBe('Disponível para liberar')
  })

  it('rótulos "hoje" e "amanhã"', () => {
    const r = proximosPrazos([job({ numero: 1, prazo: HOJE }), job({ numero: 2, prazo: '2026-12-10' })], HOJE)
    expect(r.map((l) => l.prazo.complemento)).toEqual(['hoje', 'amanhã'])
  })
})

describe('Trabalho por executor', () => {
  const comPrazo = (executor: string, dia: string, palavras: number, tarefa = false) =>
    job({
      etapas: [etapa({ contaEmTarefas: tarefa, partes: [parte({ executorId: executor, prazo: dia, palavras })] })],
    })

  it('ordena pela semana em palavras, depois em tarefas; empate mantém a ordem recebida', () => {
    const jobs = [
      comPrazo('ana', '2026-12-10', 500),
      comPrazo('bruna', '2026-12-10', 900),
      comPrazo('caio', '2026-12-10', 500),
      comPrazo('caio', '2026-12-11', 0, true),
      comPrazo('dora', '2026-12-10', 500),
    ]
    const r = trabalhoPorExecutor(jobs, ['ana', 'bruna', 'caio', 'dora', 'eva'], HOJE)
    expect(r.map((c) => c.executorId)).toEqual(['bruna', 'caio', 'ana', 'dora', 'eva'])
  })

  it('executor sem nada fica no fim com zeros', () => {
    const r = trabalhoPorExecutor([comPrazo('ana', '2026-12-10', 100)], ['eva', 'ana'], HOJE)
    expect(r.map((c) => c.executorId)).toEqual(['ana', 'eva'])
    expect(r[1].semana).toEqual({ palavras: 0, tarefas: 0 })
    expect(r[1].abertos).toBe(0)
  })

  it('semana de domingo a sábado; "Amanhã" numa sexta cai no sábado', () => {
    // sexta 11/12: amanhã é sábado 12/12 (mesma semana); domingo 13/12 é da semana seguinte
    const jobs = [comPrazo('ana', '2026-12-12', 100), comPrazo('ana', '2026-12-13', 700)]
    const [c] = trabalhoPorExecutor(jobs, ['ana'], '2026-12-11')
    expect(c.amanha.palavras).toBe(100)
    expect(c.semana.palavras).toBe(100)
  })

  it('prazo da parte prevalece sobre o do job', () => {
    const j = job({
      prazo: '2026-12-09',
      etapas: [etapa({ partes: [parte({ executorId: 'ana', prazo: '2026-12-10', palavras: 80 })] })],
    })
    const [c] = trabalhoPorExecutor([j], ['ana'], HOJE)
    expect(c.hoje.palavras).toBe(0)
    expect(c.amanha.palavras).toBe(80)
  })

  it('sem executores na lista, devolve lista vazia', () => {
    expect(trabalhoPorExecutor([comPrazo('ana', HOJE, 10)], [], HOJE)).toEqual([])
  })

  it('texto da célula', () => {
    expect(textoDaCarga({ palavras: 0, tarefas: 0 })).toEqual({ principal: '0', complemento: null })
    expect(textoDaCarga({ palavras: 1234, tarefas: 0 })).toEqual({ principal: '1.234', complemento: null })
    expect(textoDaCarga({ palavras: 0, tarefas: 3 })).toEqual({ principal: '3 tarefa(s)', complemento: null })
    expect(textoDaCarga({ palavras: 1234, tarefas: 2 })).toEqual({
      principal: '1.234',
      complemento: '+ 2 tarefa(s) sem palavras',
    })
  })

  it('etapa de contar por tarefa vira tarefa na célula', () => {
    const [c] = trabalhoPorExecutor([comPrazo('ana', '2026-12-10', 999, true)], ['ana'], HOJE)
    expect(textoDaCarga(c.semana)).toEqual({ principal: '1 tarefa(s)', complemento: null })
  })
})

describe('Aba Orçamentos: feitos e aprovados', () => {
  it('"A completar" não conta como feito', () => {
    expect(aba([orc({ status: 'A completar' }), orc()]).feitos).toBe(1)
  })

  it('recebido hoje mas criado ontem conta; recebido ontem e criado hoje não', () => {
    const r = aba([
      orc({ recebidoEm: HOJE, criadoEm: '2026-12-08T15:00:00Z' }),
      orc({ recebidoEm: '2026-12-08', criadoEm: MEIO_DIA }),
    ])
    expect(r.feitos).toBe(1)
  })

  it('sem data de recebimento usa a de criação, no fuso de São Paulo', () => {
    expect(aba([orc({ criadoEm: '2026-12-10T02:30:00Z' })]).feitos).toBe(1)
    expect(aba([orc({ criadoEm: '2026-12-09T01:00:00Z' })]).feitos).toBe(0)
  })

  it('arquivado e importado contam (a regra é só o status e o dia)', () => {
    expect(aba([orc({ status: 'Arquivado' }), orc({ importado: true })]).feitos).toBe(2)
  })

  it('aprovados: inclui liberado; exclui aprovação desfeita e cancelado', () => {
    const r = aba(
      [],
      [
        job({ aprovadoEm: MEIO_DIA }),
        job({ aprovadoEm: MEIO_DIA, liberado: true, liberadoEm: MEIO_DIA }),
        job({ aprovadoEm: MEIO_DIA, aprovacaoDesfeita: true }),
        job({ aprovadoEm: MEIO_DIA, cancelado: true }),
        job({ aprovadoEm: '2026-12-08T15:00:00Z' }),
      ],
    )
    expect(r.aprovados).toBe(2)
  })

  it('aprovado às 23h30 de São Paulo conta no dia', () => {
    expect(aba([], [job({ aprovadoEm: '2026-12-10T02:30:00Z' })]).aprovados).toBe(1)
  })
})

describe('Aba Orçamentos: valor orçado e aprovado', () => {
  it('soma só R$ em centavos inteiros', () => {
    const r = aba([orc({ total: 10 }), orc({ total: 20 })])
    expect(r.valorOrcado).toEqual({ centavos: 30, outrasMoedas: [] })
  })

  it('com US$ no grupo, a soma continua só em R$ e o US$ é citado', () => {
    const r = aba([orc({ total: 100_00 }), orc({ total: 999_00, moeda: 'USD' })])
    expect(r.valorOrcado).toEqual({ centavos: 100_00, outrasMoedas: ['USD'] })
  })

  it('grupo só em US$ dá R$ 0,00 com aviso', () => {
    expect(aba([orc({ total: 50_00, moeda: 'USD' })]).valorOrcado).toEqual({ centavos: 0, outrasMoedas: ['USD'] })
  })

  it('€ e CA$ ficam fora da soma em reais, citados na ordem das moedas', () => {
    const r = aba([orc({ total: 10, moeda: 'CAD' }), orc({ total: 20, moeda: 'EUR' }), orc({ total: 30 })])
    expect(r.valorOrcado).toEqual({ centavos: 30, outrasMoedas: ['EUR', 'CAD'] })
  })

  it('grupo só em moeda de fora tem total zero em reais', () => {
    const r = aba([orc({ total: 50_00, moeda: 'EUR' })])
    expect(r.valorOrcado).toEqual({ centavos: 0, outrasMoedas: ['EUR'] })
  })

  it('a nota diz quais moedas ficaram de fora', () => {
    expect(notaDasOutrasMoedas([])).toBeNull()
    expect(notaDasOutrasMoedas(['USD'])).toBe('sem os orçamentos em US$')
    expect(notaDasOutrasMoedas(['USD', 'EUR'])).toBe('sem os orçamentos em US$ e €')
    expect(notaDasOutrasMoedas(['USD', 'EUR', 'CAD'])).toBe('sem os orçamentos em US$, € e CA$')
  })

  it('grupo vazio não tem aviso', () => {
    expect(aba([]).valorOrcado).toEqual({ centavos: 0, outrasMoedas: [] })
  })

  it('valor aprovado soma os jobs aprovados hoje em R$', () => {
    const r = aba(
      [],
      [
        job({ aprovadoEm: MEIO_DIA, total: 10 }),
        job({ aprovadoEm: MEIO_DIA, total: 20 }),
        job({ aprovadoEm: MEIO_DIA, total: 500_00, moeda: 'USD' }),
        job({ aprovadoEm: MEIO_DIA, total: 900_00, cancelado: true }),
      ],
    )
    expect(r.valorAprovado).toEqual({ centavos: 30, outrasMoedas: ['USD'] })
  })
})

describe('Aba Orçamentos: a liberar hoje, atrasados e liberados', () => {
  it('prazo ao cliente igual a hoje entra; na falta dele vale o do job', () => {
    const r = aba(
      [],
      [
        job({ prazoCliente: HOJE, prazo: '2026-12-20' }),
        job({ prazoCliente: null, prazo: HOJE }),
        job({ prazoCliente: '2026-12-15', prazo: HOJE }),
      ],
    )
    expect(r.aLiberarHoje).toBe(2)
  })

  it('prazo anterior a hoje é atrasado', () => {
    const r = aba([], [job({ prazoCliente: '2026-12-08' }), job({ prazo: '2026-12-01' }), job({ prazo: HOJE })])
    expect(r.atrasados).toBe(2)
  })

  it('atrasado em stand by não conta como atrasado; stand by com prazo hoje entra em "a liberar"', () => {
    const r = aba(
      [],
      [job({ emStandBy: true, prazoCliente: '2026-12-01' }), job({ emStandBy: true, prazoCliente: HOJE })],
    )
    expect(r.atrasados).toBe(0)
    expect(r.aLiberarHoje).toBe(1)
  })

  it('liberado, cancelado e sem prazo ficam fora', () => {
    const r = aba(
      [],
      [
        job({ liberado: true, prazoCliente: HOJE }),
        job({ cancelado: true, prazoCliente: HOJE }),
        job({ liberado: true, prazoCliente: '2026-12-01' }),
        job({ cancelado: true, prazoCliente: '2026-12-01' }),
        job(),
      ],
    )
    expect(r.aLiberarHoje).toBe(0)
    expect(r.atrasados).toBe(0)
  })

  it('jobs liberados hoje: quantidade, no fuso de São Paulo', () => {
    const r = aba(
      [],
      [
        job({ liberado: true, liberadoEm: MEIO_DIA }),
        job({ liberado: true, liberadoEm: '2026-12-10T02:30:00Z' }),
        job({ liberado: true, liberadoEm: '2026-12-09T01:00:00Z' }),
        job(),
      ],
    )
    expect(r.liberados).toBe(2)
  })
})

describe('Dias corridos', () => {
  it('sábado, domingo e feriado não mudam "hoje" nem "a liberar hoje"', () => {
    // 12/12/2026 é sábado; 13/12 é domingo; 25/12 é feriado (Natal)
    for (const dia of ['2026-12-12', '2026-12-13', '2026-12-25']) {
      const r = indicadoresDaAbaOrcamentos({
        orcamentos: [orc({ criadoEm: `${dia}T15:00:00Z` })],
        jobs: [job({ prazoCliente: dia }), job({ prazoCliente: '2026-12-11' })],
        hoje: dia,
      })
      expect(r.feitos).toBe(1)
      expect(r.aLiberarHoje).toBe(1)
      expect(r.atrasados).toBe(1)
    }
  })
})

describe('Job com aprovação desfeita', () => {
  const desfeito = (o: Partial<JobParaPainel> = {}) =>
    job({ aprovacaoDesfeita: true, numero: null, aprovadoEm: MEIO_DIA, prazo: HOJE, prazoCliente: '2026-12-01', ...o })

  it('fica fora da Visão Geral (aprovados e em andamento)', () => {
    const r = visao([], [desfeito(), job({ aprovadoEm: MEIO_DIA })])
    expect(r.jobsAprovados.quantidade).toBe(1)
    expect(r.jobsAprovados.somas).toEqual({ BRL: 100_00, USD: 0, EUR: 0, CAD: 0 })
    expect(r.jobsEmAndamento).toEqual({ quantidade: 1, emStandBy: 0 })
  })

  it('fica fora de próximos prazos, a liberar, atrasados e aprovados da aba', () => {
    const j = desfeito({ prazoCliente: HOJE })
    expect(proximosPrazos([j], HOJE)).toEqual([])
    const r = aba([], [j, desfeito()])
    expect(r).toMatchObject({ aprovados: 0, aLiberarHoje: 0, atrasados: 0 })
  })

  it('fica fora do trabalho por executor', () => {
    const j = desfeito({
      etapas: [etapa({ partes: [parte({ executorId: 'ana', prazo: HOJE, palavras: 50 })] })],
    })
    const [c] = trabalhoPorExecutor([j], ['ana'], HOJE)
    expect(c.hoje.palavras).toBe(0)
    expect(c.abertos).toBe(0)
  })
})

describe('Jobs liberados hoje sem número', () => {
  it('a quantidade conta todos, mas o texto e o "…" seguem só os que têm número', () => {
    const lib = (numero: number | null) => job({ numero, liberado: true, liberadoEm: MEIO_DIA })
    const r = visao([], [lib(1), lib(2), lib(null), lib(3), lib(4)]).jobsLiberados
    expect(r.quantidade).toBe(5)
    expect(r.numeros).toEqual([1, 2, 3, 4])
    expect(r.temMais).toBe(false)
  })
})
