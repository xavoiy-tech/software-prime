import { describe, expect, it } from 'vitest'
import type { Funcao, PessoaEquipe } from '../equipe'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from '../fila'
import {
  abertosPorPessoa,
  type DadosDoJob,
  linhasSemExecutor,
  pessoaEscolhida,
  pessoasDaExecucao,
  resumoDaEquipe,
  textoDaCelula,
} from './equipeNaExecucao'
import { chavesDeValor } from './minhasTarefas'

// Tudo inventado.

const SEXTA = '2026-12-04'

const pessoa = (id: string, num: string, x: Partial<PessoaEquipe> = {}): PessoaEquipe => ({
  id,
  num,
  nome: `Pessoa ${id}`,
  tipo: 'INT',
  funcao: 'Tradutor',
  perfil: 'executor',
  ativo: true,
  userId: null,
  ...x,
})

const FUNCOES: Funcao[] = [
  { nome: 'Tradutor', administrativa: false, consultor: false, ativo: true },
  { nome: 'Escritório', administrativa: true, consultor: false, ativo: true },
]

const PESSOAS: PessoaEquipe[] = [
  pessoa('bia', '2'),
  pessoa('ana', '1', { funcao: null }),
  pessoa('adm', '3', { funcao: 'Escritório' }),
  pessoa('fora', '4', { ativo: false }),
  pessoa('ext', '5', { tipo: 'EXT' }),
]

const parte = (id: string, x: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id,
  numero: 1,
  executorId: 'ana',
  executorExterno: false,
  iniciada: false,
  pausada: false,
  concluida: false,
  arquivoIds: [],
  parcialNumero: null,
  prazo: null,
  hora: null,
  palavras: null,
  priorizadaEm: null,
  iniciadaEm: null,
  concluidaEm: null,
  palavrasContadas: null,
  ...x,
})

const etapa = (id: string, partes: ParteDaFila[], x: Partial<EtapaDaFila> = {}): EtapaDaFila => ({
  id,
  etapaCod: 'TRD',
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem: 1,
  revisaoParalela: false,
  removida: false,
  partes,
  revisorFinaliza: false,
  rodada: 1,
  correcao: false,
  contaEmTarefas: false,
  mostraImagens: false,
  palavrasPadrao: 1200,
  ...x,
})

const arquivo = (id: string) => ({ id, nome: `${id}.docx`, palavras: 100, paginas: 1, paginasTotais: 1 })

const job = (id: string, etapas: EtapaDaFila[], x: Partial<JobParaFila> = {}): JobParaFila => ({
  id,
  prazo: SEXTA,
  prazoHora: '18:00',
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  etapas,
  itens: [{ id: 'i1', arquivos: [arquivo('a1'), arquivo('a2')], parciais: [], imagens: null }],
  ...x,
})

const doAna = (jobs: JobParaFila[], hoje = SEXTA) =>
  resumoDaEquipe(jobs, PESSOAS, FUNCOES, hoje).find((l) => l.id === 'ana')

describe('quem entra no seletor e no resumo (T-82 R3)', () => {
  it('só internos ativos da execução, na ordem do cadastro', () => {
    expect(pessoasDaExecucao(PESSOAS, FUNCOES).map((p) => p.id)).toEqual(['ana', 'bia'])
    expect(resumoDaEquipe([], PESSOAS, FUNCOES, SEXTA).map((l) => l.id)).toEqual(['ana', 'bia'])
  })

  it('a escolha lembrada só vale enquanto a pessoa está na lista', () => {
    const execucao = pessoasDaExecucao(PESSOAS, FUNCOES)
    expect(pessoaEscolhida('bia', execucao)).toBe('bia')
    expect(pessoaEscolhida('fora', execucao)).toBe('')
    expect(pessoaEscolhida('ext', execucao)).toBe('')
    expect(pessoaEscolhida(null, execucao)).toBe('')
  })
})

describe('resumo da equipe (T-82 R4)', () => {
  it('célula: palavras, só tarefas, os dois e nada', () => {
    expect(textoDaCelula({ palavras: 1200, tarefas: 0 })).toEqual({ valor: '1.200', nota: null })
    expect(textoDaCelula({ palavras: 0, tarefas: 2 })).toEqual({ valor: '2 tarefa(s)', nota: null })
    expect(textoDaCelula({ palavras: 1200, tarefas: 1 })).toEqual({
      valor: '1.200',
      nota: '+ 1 tarefa(s) sem palavras',
    })
    expect(textoDaCelula({ palavras: 0, tarefas: 0 })).toEqual({ valor: '0', nota: null })
  })

  it('pessoa sem serviço fica com zeros', () => {
    const bia = resumoDaEquipe([job('j1', [etapa('e1', [parte('p1')])])], PESSOAS, FUNCOES, SEXTA)[1]
    expect(bia).toMatchObject({ id: 'bia', funcao: 'Tradutor', abertos: 0 })
    expect(bia.hoje).toEqual({ valor: '0', nota: null })
    expect(bia.semana).toEqual({ valor: '0', nota: null })
  })

  it('na sexta: hoje, amanhã (sábado) e semana em dias corridos, também com feriado', () => {
    const jobs = [
      job('j1', [etapa('e1', [parte('p1')])]),
      job('j2', [etapa('e2', [parte('p2', { prazo: '2026-12-05' })], { contaEmTarefas: true })]),
      // Segunda-feira: já é a semana seguinte (a semana vai de domingo a sábado).
      job('j3', [etapa('e3', [parte('p3', { prazo: '2026-12-07' })])]),
    ]
    expect(doAna(jobs)).toMatchObject({
      hoje: { valor: '1.200', nota: null },
      amanha: { valor: '1 tarefa(s)', nota: null },
      semana: { valor: '1.200', nota: '+ 1 tarefa(s) sem palavras' },
      abertos: 3,
    })
    // 01/01 é feriado nacional e conta como qualquer dia.
    expect(doAna([job('j4', [etapa('e4', [parte('p4', { prazo: '2027-01-01' })])])], '2027-01-01')?.hoje.valor).toBe(
      '1.200',
    )
  })

  it('stand by conta; liberado e cancelado não; "Abertos" inclui parte sem prazo', () => {
    const uma = (x: Partial<JobParaFila>) => [job('j1', [etapa('e1', [parte('p1')])], x)]
    expect(doAna(uma({ emStandBy: true }))?.abertos).toBe(1)
    expect(doAna(uma({ liberado: true }))?.abertos).toBe(0)
    expect(doAna(uma({ cancelado: true }))?.abertos).toBe(0)
    const semPrazo = doAna(uma({ prazo: null }))
    expect(semPrazo).toMatchObject({ abertos: 1, semana: { valor: '0', nota: null } })
  })

  it('"Processos abertos" do cadastro é o mesmo número de "Abertos"', () => {
    const resumo = resumoDaEquipe([job('j1', [etapa('e1', [parte('p1')])])], PESSOAS, FUNCOES, SEXTA)
    expect([...abertosPorPessoa(resumo)]).toEqual([
      ['ana', 1],
      ['bia', 0],
    ])
  })
})

const dados = (numero: number, x: Partial<DadosDoJob> = {}): DadosDoJob => ({
  numero,
  clienteNome: 'Cliente Exemplo',
  prazoTipo: 'fatal',
  linhas: [
    {
      chave: 'c',
      itemId: 'i1',
      servico: 'Tradução simples',
      idiomas: 'Português → Inglês',
      palavras: 1200,
      etapas: [],
      situacao: 'em_etapa',
      executores: [],
      faltaAlocar: true,
      tj: { exige: false, numeros: '', falta: null, texto: '—' },
      prazoDaEtapa: null,
      primeira: true,
    },
  ],
  ...x,
})

const sem = (id: string, x: Partial<ParteDaFila> = {}) => parte(id, { executorId: null, ...x })

describe('processos sem executor (T-82 R10)', () => {
  const um = (jobs: JobParaFila[]) =>
    linhasSemExecutor(jobs, new Map(jobs.map((j, i) => [j.id, dados(100 + i)] as const)))

  it('uma linha por parte aberta sem executor, com job, cliente, serviço e idiomas', () => {
    const [l] = um([job('j1', [etapa('e1', [sem('p1')])])])
    expect(l).toMatchObject({
      chave: 'p1',
      jobId: 'j1',
      numero: 100,
      cliente: 'Cliente Exemplo',
      servico: 'Tradução simples',
      idiomas: 'Português → Inglês',
      sigla: 'TRD',
      rodada: '',
      rotulo: '',
      palavras: '1.200',
      prazo: { data: SEXTA, hora: '18:00', tipo: 'fatal', standBy: false },
    })
  })

  it('etapa dividida: só a parte sem executor, com o documento e as palavras dela', () => {
    const linhas = um([
      job('j1', [
        etapa('e1', [parte('p1', { arquivoIds: ['a1'] }), sem('p2', { numero: 2, arquivoIds: ['a2'] })], {
          rodada: 2,
          correcao: true,
        }),
      ]),
    ])
    expect(linhas.map((l) => [l.chave, l.rotulo, l.palavras, l.rodada])).toEqual([
      ['p2', 'Doc. 02', '—', ' · correção · 2ª'],
    ])
  })

  it('parcial leva o rótulo PC', () => {
    const [l] = um([job('j1', [etapa('e1', [sem('p1', { arquivoIds: ['a1'], parcialNumero: 1, palavras: 300 })])])])
    expect(l).toMatchObject({ rotulo: 'PC1', palavras: '300' })
  })

  it('prazo da parte vence o do job; sem nenhum, fica vazio', () => {
    const [comPrazo] = um([job('j1', [etapa('e1', [sem('p1', { prazo: '2026-12-02', hora: null })])])])
    expect(comPrazo.prazo).toMatchObject({ data: '2026-12-02', hora: null })
    const [semPrazo] = um([job('j1', [etapa('e1', [sem('p1')])], { prazo: null, prazoHora: null })])
    expect(semPrazo.prazo.data).toBeNull()
  })

  it('stand by entra marcado; removida, concluída, liberado e cancelado ficam fora', () => {
    const [parado] = um([job('j1', [etapa('e1', [sem('p1')])], { emStandBy: true, motivoStandBy: 'Cliente' })])
    expect(parado.prazo).toMatchObject({ standBy: true, motivoStandBy: 'Cliente' })
    expect(
      um([
        job('j1', [etapa('e1', [sem('p1')], { removida: true }), etapa('e2', [sem('p2', { concluida: true })])]),
        job('j2', [etapa('e3', [sem('p3')])], { liberado: true }),
        job('j3', [etapa('e4', [sem('p4')])], { cancelado: true }),
      ]),
    ).toEqual([])
  })

  it('ordem: prazo do job (vazio por último), número e etapa', () => {
    const jobs = [
      job('sem', [etapa('e1', [sem('s1')])], { prazo: null }),
      job('depois', [etapa('e2', [sem('d1')])], { prazo: '2026-12-10' }),
      job('maior', [etapa('e3', [sem('m1')])]),
      job('menor', [etapa('e5', [sem('n2')], { ordem: 2 }), etapa('e4', [sem('n1')], { ordem: 1 })]),
    ]
    const numeros = new Map([
      ['sem', dados(1)],
      ['depois', dados(2)],
      ['maior', dados(9)],
      ['menor', dados(3)],
    ])
    expect(linhasSemExecutor(jobs, numeros).map((l) => l.chave)).toEqual(['n1', 'n2', 'm1', 'd1', 's1'])
  })

  it('lista vazia', () => {
    expect(um([])).toEqual([])
    expect(um([job('j1', [etapa('e1', [parte('p1')])])])).toEqual([])
  })

  it('nenhum valor em dinheiro sai, qualquer que seja a moeda ou o valor do job', () => {
    const jobs = [job('j1', [etapa('e1', [sem('p1')])])]
    const base = linhasSemExecutor(jobs, new Map([['j1', dados(1)]]))
    // O orçamento em outra moeda ou com valor zero não muda o que a coordenação vê aqui.
    const comValor = { ...dados(1), moeda: 'USD', total: 0 } as DadosDoJob
    expect(linhasSemExecutor(jobs, new Map([['j1', comValor]]))).toEqual(base)
    expect(chavesDeValor(base)).toEqual([])
  })
})
