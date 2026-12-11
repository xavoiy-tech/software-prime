import { describe, expect, it } from 'vitest'
import { dataDeInstante } from '../diasUteis'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from '../fila'
import type { CatalogoIdiomas } from '../orcamento/item'
import { novoItem } from '../orcamento/item'
import { acoesDaLiberacao } from './liberacao'
import { type EntradaJobDaLista, jobDaLista, listarJobs } from './lista'
import type { CatalogoDoTj, RegistroDeTj } from './tj'

const catalogo: CatalogoIdiomas = new Map([
  ['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }],
  ['en', { nome: 'Inglês', orcaInterno: true, contaPalavras: true }],
])

const parte = (id: string, x: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id,
  numero: 1,
  executorId: null,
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

const etapa = (id: string, ordem: number, cod: string, partes: ParteDaFila[], x: Partial<EtapaDaFila> = {}) =>
  ({
    id,
    etapaCod: cod,
    itemId: 'i1',
    destinoId: 'd1',
    cadeia: 1,
    ordem,
    revisaoParalela: false,
    removida: false,
    partes,
    revisorFinaliza: false,
    rodada: 1,
    correcao: false,
    contaEmTarefas: false,
    mostraImagens: false,
    palavrasPadrao: null,
    ...x,
  }) as EtapaDaFila

const job = (etapas: EtapaDaFila[], x: Partial<JobParaFila> = {}): JobParaFila => ({
  id: 'j1',
  prazo: '2026-12-20',
  prazoHora: '14:00',
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  etapas,
  itens: [],
  ...x,
})

const item = (id: string, palavras: number) => {
  const i = novoItem(id, 'simples')
  i.idiomaOrigem = 'pt'
  i.destinos = [{ ...i.destinos[0], idioma: 'en' }] as typeof i.destinos
  i.palavras = palavras
  return i
}

const entrada = (j: JobParaFila, x: Partial<EntradaJobDaLista> = {}): EntradaJobDaLista => ({
  job: j,
  numero: 100,
  clienteNome: 'Acme',
  itens: [item('i1', 500)],
  prazoTipo: 'fatal',
  liberadoEm: null,
  paraLiberar: {
    consultorDoOrcamentoId: 'leo',
    atendenteDoClienteId: null,
    comercialDoJobAusente: false,
    previa: false,
    documentoFinalNoJobEm: null,
    documentoFinalNoOrcamentoEm: null,
  },
  ...x,
})

const dia = (s: string) => s.slice(0, 10)

describe('jobDaLista', () => {
  it('job sem executor: a alocar, "alocar" na linha e etapas sem concluir', () => {
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1')]), etapa('e2', 2, 'REV', [parte('p2')])])),
      catalogo,
      dia,
    )
    expect(j.status.tipo).toBe('a_alocar')
    expect(j.linhas).toHaveLength(1)
    expect(j.linhas[0].faltaAlocar).toBe(true)
    expect(j.linhas[0].situacao).toBe('em_etapa')
    expect(j.linhas[0].etapas.map((e) => e.estado)).toEqual(['atual', 'aguardando'])
    expect(j.linhas[0].palavras).toBe(500)
  })

  it('etapa em andamento mostra o executor e o menor prazo da etapa', () => {
    const j = jobDaLista(
      entrada(
        job([
          etapa('e1', 1, 'TRD', [
            parte('p1', { executorId: 'x1', iniciada: true, prazo: '2026-12-15', hora: '10:00' }),
            parte('p2', { numero: 2, executorId: 'x2', prazo: '2026-12-14' }),
          ]),
        ]),
      ),
      catalogo,
      dia,
    )
    expect(j.linhas[0].executores).toEqual([
      { executorId: 'x1', situacao: 'em andamento' },
      { executorId: 'x2', situacao: 'na fila' },
    ])
    expect(j.linhas[0].prazoDaEtapa).toEqual({ data: '2026-12-14', hora: null })
    expect(j.statusSimples.rotulo).toBe('Em andamento')
  })

  it('tudo concluído sem o clique da coordenação: o comercial ainda vê "Em andamento" (R4)', () => {
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', concluida: true })])])),
      catalogo,
      dia,
    )
    expect(j.status.tipo).toBe('pronto')
    expect(j.disponivelParaLiberar).toBe(false)
    expect(j.linhas[0].situacao).toBe('concluido')
    expect(j.statusSimples.rotulo).toBe('Em andamento')
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j.liberacao }).marcar).toBe(
      'Disponível para liberar',
    )
  })

  it('depois do clique: disponível para liberar, e o botão some', () => {
    const j = jobDaLista(
      entrada(
        job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', concluida: true })])], { prontoMarcado: true }),
      ),
      catalogo,
      dia,
    )
    expect(j.disponivelParaLiberar).toBe(true)
    expect(j.statusSimples.rotulo).toBe('Disponível para liberar')
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j.liberacao }).marcar).toBeNull()
  })

  it('job sem etapas (interpretação): o botão se chama "Realizado"', () => {
    const j = jobDaLista(entrada(job([])), catalogo, dia)
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j.liberacao }).marcar).toBe('Realizado')
    const marcado = jobDaLista(entrada(job([], { prontoMarcado: true })), catalogo, dia)
    expect(marcado.status.tipo).toBe('pronto')
    expect(marcado.disponivelParaLiberar).toBe(true)
  })

  it('orçamento prévio sem documento final: marcado, mas ainda não disponível para liberar (R6)', () => {
    const concluido = job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', concluida: true })])], {
      prontoMarcado: true,
    })
    const sem = jobDaLista(
      entrada(concluido, {
        paraLiberar: {
          consultorDoOrcamentoId: 'leo',
          atendenteDoClienteId: null,
          comercialDoJobAusente: false,
          previa: true,
          documentoFinalNoJobEm: null,
          documentoFinalNoOrcamentoEm: null,
        },
      }),
      catalogo,
      dia,
    )
    expect(sem.liberacao.aguardandoDocumentoFinal).toBe(true)
    expect(sem.disponivelParaLiberar).toBe(false)
    // O documento final chegou depois: o estado de agora vale, não a foto do aviso.
    const com = jobDaLista(
      entrada(concluido, {
        paraLiberar: {
          consultorDoOrcamentoId: 'leo',
          atendenteDoClienteId: null,
          comercialDoJobAusente: false,
          previa: true,
          documentoFinalNoJobEm: '2026-12-09T12:00:00Z',
          documentoFinalNoOrcamentoEm: null,
        },
      }),
      catalogo,
      dia,
    )
    expect(com.disponivelParaLiberar).toBe(true)
  })

  it('job parado pode ser marcado (D4), e continua "Stand by" para o comercial', () => {
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', concluida: true })])], { emStandBy: true })),
      catalogo,
      dia,
    )
    expect(j.statusSimples.rotulo).toBe('Stand by')
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j.liberacao }).marcar).toBe(
      'Disponível para liberar',
    )
  })

  it('vários itens: uma linha por item, só a primeira é "primeira"', () => {
    const e2 = etapa('e2', 2, 'TRD', [parte('p2', { executorId: 'x1' })], { itemId: 'i2' })
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1' })]), e2]), {
        itens: [item('i1', 100), item('i2', 200)],
      }),
      catalogo,
      dia,
    )
    expect(j.linhas.map((l) => l.primeira)).toEqual([true, false])
    expect(j.linhas.map((l) => l.palavras)).toEqual([100, 200])
  })

  it('vários itens, tudo concluído: o botão fica numa linha só (a primeira) e as outras dizem "concluído"', () => {
    const e2 = etapa('e2', 2, 'TRD', [parte('p2', { executorId: 'x1', concluida: true })], { itemId: 'i2' })
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', concluida: true })]), e2]), {
        itens: [item('i1', 100), item('i2', 200)],
      }),
      catalogo,
      dia,
    )
    expect(j.linhas.map((l) => [l.primeira, l.situacao])).toEqual([
      [true, 'concluido'],
      [false, 'concluido'],
    ])
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j.liberacao }).marcar).toBe(
      'Disponível para liberar',
    )
  })

  it('liberado guarda o dia da liberação', () => {
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { concluida: true })])], { liberado: true }), {
        liberadoEm: '2026-12-10T15:00:00Z',
      }),
      catalogo,
      dia,
    )
    expect(j.status.tipo).toBe('liberado')
    expect(j.liberadoEm).toBe('2026-12-10')
    expect(j.disponivelParaLiberar).toBe(false)
  })
})

describe('listarJobs', () => {
  const montar = (numero: number, cliente: string, prazo: string, x: Partial<JobParaFila> = {}) =>
    jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', prazo })])], { prazo, ...x }), {
        numero,
        clienteNome: cliente,
      }),
      catalogo,
      dia,
    )
  const a = montar(1, 'Zeta', '2026-12-20')
  const b = montar(2, 'Alfa', '2026-12-10')
  const c = montar(3, 'Média', '2026-12-15', { liberado: true })
  const d = montar(4, 'Beta', '2026-12-12', { emStandBy: true })
  const todos = [a, b, c, d]

  it('filtros', () => {
    expect(listarJobs(todos, 'andamento', '', null).map((j) => j.numero)).toEqual([2, 1])
    expect(listarJobs(todos, 'stand_by', '', null).map((j) => j.numero)).toEqual([4])
    expect(listarJobs(todos, 'liberados', '', null).map((j) => j.numero)).toEqual([3])
    expect(listarJobs(todos, 'todos', '', null)).toHaveLength(4)
    expect(listarJobs(todos, 'alocar', '', null)).toHaveLength(0)
  })

  it('ordenação e busca sem acento', () => {
    expect(listarJobs(todos, 'todos', '', 'numero').map((j) => j.numero)).toEqual([4, 3, 2, 1])
    expect(listarJobs(todos, 'todos', '', 'cliente').map((j) => j.clienteNome)).toEqual([
      'Alfa',
      'Beta',
      'Média',
      'Zeta',
    ])
    expect(listarJobs(todos, 'todos', 'media', null).map((j) => j.numero)).toEqual([3])
    expect(listarJobs(todos, 'todos', '100', null)).toHaveLength(0)
  })
})

describe('casos de borda da lista', () => {
  const um = (numero: number, x: Partial<JobParaFila> = {}, partes: Partial<ParteDaFila> = {}) =>
    jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { executorId: 'x1', ...partes })])], x), { numero }),
      catalogo,
      dataDeInstante,
    )

  it('liberação perto da meia-noite vale o dia de São Paulo', () => {
    const j = jobDaLista(
      entrada(job([etapa('e1', 1, 'TRD', [parte('p1', { concluida: true })])], { liberado: true }), {
        liberadoEm: '2026-12-11T02:00:00Z',
      }),
      catalogo,
      dataDeInstante,
    )
    expect(j.liberadoEm).toBe('2026-12-10')
  })

  it('job cancelado fica fora de "Em andamento" e aparece em "Todos"', () => {
    const c = um(7, { cancelado: true })
    expect(c.status.tipo).toBe('cancelado')
    expect(listarJobs([c], 'andamento', '', null)).toHaveLength(0)
    expect(listarJobs([c], 'todos', '', null)).toHaveLength(1)
  })

  it('stand by com prazo vencido continua em "Stand by" e fora de "Em andamento"', () => {
    const s = um(8, { emStandBy: true, motivoStandBy: 'aguardando cliente', prazo: '2020-01-01' })
    expect(s.status.tipo).toBe('stand_by')
    expect(s.statusSimples.rotulo).toBe('Stand by')
    expect(listarJobs([s], 'stand_by', '', null)).toHaveLength(1)
    expect(listarJobs([s], 'andamento', '', null)).toHaveLength(0)
  })

  it('ordena por "Prazo da etapa atual" e desempata pelo prazo de entrega', () => {
    const a = um(1, { prazo: '2026-12-30' }, { prazo: '2026-12-18' })
    const b = um(2, { prazo: '2026-12-25' }, { prazo: '2026-12-18' })
    const c = um(3, { prazo: '2026-12-29' }, { prazo: '2026-12-12', hora: '09:00' })
    const sem = um(4, { prazo: '2026-12-01' }, { prazo: null })
    expect(listarJobs([a, b, c, sem], 'todos', '', 'etapa').map((j) => j.numero)).toEqual([3, 2, 1, 4])
  })

  it('job pronto (tudo concluído, não liberado) aparece em "Em andamento"', () => {
    const p = um(9, {}, { concluida: true })
    expect(p.status.tipo).toBe('pronto')
    expect(listarJobs([p], 'andamento', '', null)).toHaveLength(1)
    expect(listarJobs([p], 'liberados', '', null)).toHaveLength(0)
  })
})

describe('coluna TJ (T-75 R10)', () => {
  const idiomasDoTj: CatalogoDoTj = new Map([
    ['en', { exigeTj: true, soNaAssinatura: false }],
    ['es', { exigeTj: true, soNaAssinatura: true }],
  ])
  const juramentada = (para: string) => {
    const i = novoItem('i1', 'juramentada')
    i.idiomaOrigem = 'pt'
    i.destinos = [{ ...i.destinos[0], idioma: para }] as typeof i.destinos
    return i
  }
  const registro = (numero: number): RegistroDeTj => ({
    id: `t${numero}`,
    itemId: 'i1',
    destinoId: 'd1',
    ordem: 1,
    numero,
    livro: 'B-2026',
    juramentadoId: null,
    folhaInicial: null,
    folhaFinal: null,
    gravadoEm: '2026-12-01T10:00:00Z',
    atualizadoEm: '2026-12-01T10:00:00Z',
  })
  const comTj = (para: string, registros: RegistroDeTj[], etapas: EtapaDaFila[]) => {
    const item = juramentada(para)
    return jobDaLista(
      entrada(job(etapas), {
        itens: [item],
        tj: { itens: [{ item, destinos: [{ id: 'd1', idioma: para }] }], registros, idiomas: idiomasDoTj },
      }),
      catalogo,
      dia,
    )
  }
  const trd = etapa('e1', 1, 'TRD', [parte('p1')])

  it('falta e já é hora: "pendente"; preenchido: o texto, achado pela busca', () => {
    const faltando = comTj('en', [], [trd])
    expect(faltando.linhas[0]!.tj).toMatchObject({ exige: true, falta: 'pendente', texto: 'pendente' })
    const preenchido = comTj('en', [registro(609)], [trd])
    expect(preenchido.linhas[0]!.tj).toMatchObject({ exige: true, falta: null, texto: '0609 Liv B-2026' })
    expect(listarJobs([preenchido, faltando], 'todos', '0609', null)).toEqual([preenchido])
  })

  it('espanhol que ainda não chegou à assinatura: "na assinatura"; com a ASS atual, "pendente"', () => {
    expect(comTj('es', [], [trd]).linhas[0]!.tj.texto).toBe('na assinatura')
    const comAss = [etapa('e1', 1, 'TRD', [parte('p1', { concluida: true })]), etapa('e2', 2, 'ASS', [parte('p2')])]
    expect(comTj('es', [], comAss).linhas[0]!.tj.texto).toBe('pendente')
  })

  it('serviço que não pede TJ, ou lista sem TJ: "—"', () => {
    const j = jobDaLista(entrada(job([trd])), catalogo, dia)
    expect(j.linhas[0]!.tj).toEqual({ exige: false, numeros: '', falta: null, texto: '—' })
    expect(j.busca).toBe('100 acme versão simples')
  })
})
