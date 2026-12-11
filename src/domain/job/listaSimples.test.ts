import { describe, expect, it } from 'vitest'
import { statusDoJob, statusParaConsultor } from '../andamento'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from '../fila'
import type { CatalogoIdiomas } from '../orcamento/item'
import { novoItem } from '../orcamento/item'
import { acoesDaLiberacao, acoesDaLiberacaoNoResumo, podeLiberarNoResumo } from './liberacao'
import { type EntradaJobDaLista, jobDaLista, listarJobs } from './lista'
import {
  type EntradaJobDaListaSimples,
  FILTROS_DE_JOBS_SIMPLES,
  jobDaListaSimples,
  jobSemEtapasParaFila,
  listarJobsSimples,
  ORDENS_DE_JOBS_SIMPLES,
} from './listaSimples'

const catalogo: CatalogoIdiomas = new Map([
  ['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }],
  ['en', { nome: 'Inglês', orcaInterno: true, contaPalavras: true }],
])

const parte = (id: string, x: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id,
  numero: 1,
  executorId: 'x1',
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

const etapa = (id: string, ordem: number, partes: ParteDaFila[], x: Partial<EtapaDaFila> = {}) =>
  ({
    id,
    etapaCod: 'TRD',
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

const job = (id: string, etapas: EtapaDaFila[], x: Partial<JobParaFila> = {}): JobParaFila => ({
  id,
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

const item = (id: string, palavras: number, servico: 'simples' | 'juramentada' = 'simples') => {
  const i = novoItem(id, servico)
  i.idiomaOrigem = 'pt'
  i.destinos = [{ ...i.destinos[0], idioma: 'en' }] as typeof i.destinos
  i.palavras = palavras
  return i
}

const dia = (s: string) => s.slice(0, 10)

const ABERTA = (id: string) => etapa(`e-${id}`, 1, [parte(`p-${id}`, { iniciada: true })])
const SEM_ALOCAR = (id: string) => etapa(`e-${id}`, 1, [parte(`p-${id}`, { executorId: null })])
const CONCLUIDA = (id: string, x: Partial<EtapaDaFila> = {}) =>
  etapa(`e-${id}`, 1, [parte(`p-${id}`, { iniciada: true, concluida: true })], x)

interface Caso {
  nome: string
  numero: number
  cliente: string
  etapas: EtapaDaFila[]
  job: Partial<JobParaFila>
  itens?: ReturnType<typeof item>[]
  liberadoEm?: string
  previa?: boolean
}

const CASOS: Caso[] = [
  { nome: 'a alocar', numero: 101, cliente: 'Zeta', etapas: [SEM_ALOCAR('a')], job: { prazo: '2026-12-22' } },
  { nome: 'em produção', numero: 102, cliente: 'Alfa', etapas: [ABERTA('b')], job: { prazo: '2026-12-18' } },
  { nome: 'pronto sem clique', numero: 103, cliente: 'Beta', etapas: [CONCLUIDA('c')], job: { prazo: '2026-12-19' } },
  {
    nome: 'disponível para liberar',
    numero: 104,
    cliente: 'Alfa',
    etapas: [CONCLUIDA('d')],
    job: { prontoMarcado: true, prazo: '2026-12-18', prazoHora: '09:00' },
  },
  {
    nome: 'stand by',
    numero: 105,
    cliente: 'Gama',
    etapas: [ABERTA('e')],
    job: { emStandBy: true, motivoStandBy: 'Cliente pediu' },
  },
  {
    nome: 'liberado',
    numero: 106,
    cliente: 'Beta',
    etapas: [CONCLUIDA('f')],
    job: { liberado: true, prontoMarcado: true },
    liberadoEm: '2026-12-09T15:00:00Z',
  },
  {
    nome: 'liberado depois',
    numero: 107,
    cliente: 'Delta',
    etapas: [CONCLUIDA('g')],
    job: { liberado: true, prontoMarcado: true },
    liberadoEm: '2026-12-10T15:00:00Z',
  },
  { nome: 'cancelado', numero: 108, cliente: 'Zeta', etapas: [ABERTA('h')], job: { cancelado: true } },
  {
    nome: 'sem etapas, não marcado',
    numero: 109,
    cliente: 'Eta',
    etapas: [],
    job: {},
    itens: [item('i1', 0, 'juramentada')],
  },
  { nome: 'sem etapas, "Realizado"', numero: 110, cliente: 'Eta', etapas: [], job: { prontoMarcado: true } },
  {
    nome: 'parado e pronto marcado',
    numero: 111,
    cliente: 'Teta',
    etapas: [CONCLUIDA('k')],
    job: { emStandBy: true, motivoStandBy: null, prontoMarcado: true },
  },
  {
    nome: 'prévia aguardando documento final',
    numero: 112,
    cliente: 'Iota',
    etapas: [CONCLUIDA('l')],
    job: { prontoMarcado: true },
    previa: true,
  },
  {
    nome: 'vários itens',
    numero: 113,
    cliente: 'Kappa',
    etapas: [CONCLUIDA('m'), etapa('e-m2', 2, [parte('p-m2', { concluida: true })], { itemId: 'i2' })],
    job: { prontoMarcado: true },
    itens: [item('i1', 100), item('i2', 250)],
  },
]

const idDe = (c: Caso) => `j${c.numero}`

function entradaCompleta(c: Caso): EntradaJobDaLista {
  return {
    job: job(idDe(c), c.etapas, c.job),
    numero: c.numero,
    clienteNome: c.cliente,
    itens: c.itens ?? [item('i1', 500)],
    prazoTipo: 'fatal',
    liberadoEm: c.liberadoEm ?? null,
    paraLiberar: {
      consultorDoOrcamentoId: 'leo',
      atendenteDoClienteId: null,
      comercialDoJobAusente: false,
      previa: c.previa ?? false,
      documentoFinalNoJobEm: null,
      documentoFinalNoOrcamentoEm: null,
    },
  }
}

function entradaSimples(c: Caso): EntradaJobDaListaSimples {
  const j = job(idDe(c), c.etapas, c.job)
  return {
    job: {
      id: j.id,
      prazo: j.prazo,
      prazoHora: j.prazoHora,
      liberado: j.liberado,
      cancelado: j.cancelado,
      emStandBy: j.emStandBy,
      motivoStandBy: j.motivoStandBy,
      prontoMarcado: j.prontoMarcado,
    },
    numero: c.numero,
    clienteNome: c.cliente,
    itens: c.itens ?? [item('i1', 500)],
    prazoTipo: 'fatal',
    liberadoEm: c.liberadoEm ?? null,
    paraLiberar: entradaCompleta(c).paraLiberar,
  }
}

const completas = CASOS.map((c) => jobDaLista(entradaCompleta(c), catalogo, dia))
const simples = CASOS.map((c) => jobDaListaSimples(entradaSimples(c), catalogo, dia))

describe('jobDaListaSimples contra jobDaLista', () => {
  it('traz o mesmo cliente, número, prazos, situação, liberação e linhas de cada job', () => {
    simples.forEach((s, n) => {
      const c = completas[n]
      expect(s).toMatchObject({
        id: c.id,
        numero: c.numero,
        clienteNome: c.clienteNome,
        prazo: c.prazo,
        prazoHora: c.prazoHora,
        prazoTipo: c.prazoTipo,
        emStandBy: c.emStandBy,
        motivoStandBy: c.motivoStandBy,
        liberadoEm: c.liberadoEm,
        disponivelParaLiberar: c.disponivelParaLiberar,
        busca: c.busca,
      })
      expect(s.situacao, CASOS[n].nome).toEqual(c.statusSimples)
      expect(
        s.linhas.map(({ chave, itemId, servico, idiomas, palavras, primeira }) => ({
          chave,
          itemId,
          servico,
          idiomas,
          palavras,
          primeira,
        })),
      ).toEqual(
        c.linhas.map(({ chave, itemId, servico, idiomas, palavras, primeira }) => ({
          chave,
          itemId,
          servico,
          idiomas,
          palavras,
          primeira,
        })),
      )
    })
  })

  it('o item de um job com vários itens vira uma linha cada; só a primeira leva o botão', () => {
    const vi = simples[CASOS.findIndex((c) => c.nome === 'vários itens')]
    expect(vi.linhas.map((l) => [l.itemId, l.palavras, l.primeira])).toEqual([
      ['i1', 100, true],
      ['i2', 250, false],
    ])
  })

  it('job sem etapas aparece com a linha do item, e "Realizado" marcado o deixa disponível para liberar', () => {
    const nao = simples[CASOS.findIndex((c) => c.nome === 'sem etapas, não marcado')]
    expect(nao.linhas).toHaveLength(1)
    expect(nao.situacao.rotulo).toBe('Em andamento')
    const sim = simples[CASOS.findIndex((c) => c.nome === 'sem etapas, "Realizado"')]
    expect(sim.situacao.rotulo).toBe('Disponível para liberar')
    expect(sim.disponivelParaLiberar).toBe(true)
  })

  it('a única diferença de linhas: item sem etapa num job que tem etapas em outro item aparece', () => {
    const duas = item('i2', 80, 'juramentada')
    const c: Caso = {
      nome: 'misto',
      numero: 200,
      cliente: 'Mu',
      etapas: [ABERTA('x')],
      job: {},
      itens: [item('i1', 10), duas],
    }
    expect(jobDaLista(entradaCompleta(c), catalogo, dia).linhas.map((l) => l.itemId)).toEqual(['i1'])
    expect(jobDaListaSimples(entradaSimples(c), catalogo, dia).linhas.map((l) => l.itemId)).toEqual(['i1', 'i2'])
  })

  it('DIFERENÇA ESPERADA: job sem etapas com 2 itens mostra uma linha por item (hoje a lista completa mostra só 1)', () => {
    // Interpretação junto de apostilamento, por exemplo. `jobDaLista` esconde o item sem etapa e, sem nenhuma etapa,
    // fica com o primeiro; sem etapas não há como saber qual item tinha, e docs/05 manda uma linha por item.
    const c: Caso = {
      nome: 'sem etapas, 2 itens',
      numero: 210,
      cliente: 'Ni',
      etapas: [],
      job: {},
      itens: [item('i1', 0, 'juramentada'), item('i2', 40, 'juramentada')],
    }
    const hoje = jobDaLista(entradaCompleta(c), catalogo, dia)
    const novo = jobDaListaSimples(entradaSimples(c), catalogo, dia)
    expect(hoje.linhas.map((l) => l.itemId)).toEqual(['i1'])
    expect(novo.linhas.map((l) => [l.itemId, l.primeira])).toEqual([
      ['i1', true],
      ['i2', false],
    ])
    expect(novo.situacao).toEqual(hoje.statusSimples)
  })

  it('orçamento prévio sem documento final não fica disponível; com o documento, fica', () => {
    const c = CASOS.find((x) => x.nome === 'prévia aguardando documento final') as Caso
    const sem = jobDaListaSimples(entradaSimples(c), catalogo, dia)
    expect(sem.liberacao.aguardandoDocumentoFinal).toBe(true)
    expect(sem.disponivelParaLiberar).toBe(false)
    const e = entradaSimples(c)
    const com = jobDaListaSimples(
      { ...e, paraLiberar: { ...e.paraLiberar, documentoFinalNoJobEm: '2026-12-09T12:00:00Z' } },
      catalogo,
      dia,
    )
    expect(com.disponivelParaLiberar).toBe(true)
  })

  it('quem pode marcar como liberado é o mesmo de hoje, por perfil', () => {
    CASOS.forEach((c, n) => {
      for (const [perfil, pessoaId] of [
        ['comercial', 'leo'],
        ['comercial', 'outro'],
        ['coordenacao', 'leo'],
        ['coordenacao', 'c1'],
        ['financeiro', 'viera'],
        ['executor', 'x1'],
      ] as const) {
        const hoje = acoesDaLiberacao({ perfil, pessoaId, job: completas[n].liberacao }).liberar
        const novo = podeLiberarNoResumo({ perfil, pessoaId, job: simples[n].liberacao })
        expect(novo, `${c.nome} / ${perfil} / ${pessoaId}`).toBe(hoje)
      }
    })
  })

  it('as ações do resumo (liberar e reabrir) são as de hoje, por perfil; marcar é só da janela da coordenação', () => {
    CASOS.forEach((c, n) => {
      for (const [perfil, pessoaId] of [
        ['comercial', 'leo'],
        ['comercial', 'outro'],
        ['coordenacao', 'leo'],
        ['coordenacao', 'c1'],
        ['financeiro', 'viera'],
        ['executor', 'x1'],
      ] as const) {
        const hoje = acoesDaLiberacao({ perfil, pessoaId, job: completas[n].liberacao })
        const novo = acoesDaLiberacaoNoResumo({ perfil, pessoaId, job: simples[n].liberacao })
        expect(novo, `${c.nome} / ${perfil} / ${pessoaId}`).toEqual({ ...hoje, marcar: null })
      }
    })
  })

  it('o comercial do job liberado continua podendo reabri-lo; o financeiro não', () => {
    const liberado = simples[CASOS.findIndex((c) => c.nome === 'liberado')]
    const comercial = acoesDaLiberacaoNoResumo({ perfil: 'comercial', pessoaId: 'leo', job: liberado.liberacao })
    expect(comercial.reabrir).toBe(true)
    expect(acoesDaLiberacaoNoResumo({ perfil: 'financeiro', pessoaId: 'viera', job: liberado.liberacao }).reabrir).toBe(
      false,
    )
  })

  it('o job sem etapas do painel dá a mesma situação da lista simples', () => {
    CASOS.forEach((c, n) => {
      const e = entradaSimples(c)
      const fila = jobSemEtapasParaFila(e.job)
      expect(fila.etapas).toEqual([])
      expect(statusParaConsultor(statusDoJob(fila), fila.motivoStandBy, fila.prontoMarcado), c.nome).toEqual(
        simples[n].situacao,
      )
    })
  })

  it('nenhum campo fala de etapa, executor ou parte, nem de dinheiro', () => {
    const chaves = new Set<string>()
    const percorrer = (v: unknown) => {
      if (Array.isArray(v)) return v.forEach(percorrer)
      if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          chaves.add(k)
          percorrer(x)
        }
      }
    }
    simples.forEach(percorrer)
    const proibidas = [...chaves].filter((k) => /etapa|executor|parte|pessoa|valor|preco|centavos|custo/i.test(k))
    expect(proibidas).toEqual([])
  })

  it('a liberação lembra o consultor do orçamento, não o executor', () => {
    expect(Object.keys(simples[0].liberacao).sort()).toEqual([
      'aguardandoDocumentoFinal',
      'atendenteDoClienteId',
      'cancelado',
      'comercialDoJobAusente',
      'consultorDoOrcamentoId',
      'liberado',
      'prontoMarcado',
    ])
  })
})

describe('listarJobsSimples contra listarJobs', () => {
  const idsCompletos = (
    filtro: Parameters<typeof listarJobs>[1],
    busca: string,
    ordem: Parameters<typeof listarJobs>[3],
  ) => listarJobs(completas, filtro, busca, ordem).map((j) => j.id)
  const idsSimples = (
    filtro: Parameters<typeof listarJobsSimples>[1],
    busca: string,
    ordem: Parameters<typeof listarJobsSimples>[3],
  ) => listarJobsSimples(simples, filtro, busca, ordem).map((j) => j.id)

  it('os filtros são os de hoje, sem "A alocar"', () => {
    expect(FILTROS_DE_JOBS_SIMPLES.map((f) => f.rotulo)).toEqual(['Em andamento', 'Stand by', 'Liberados', 'Todos'])
    expect(ORDENS_DE_JOBS_SIMPLES.map((o) => o.rotulo)).toEqual(['Prazo de entrega', 'Nº do job', 'Cliente (A–Z)'])
  })

  it('"Stand by", "Liberados" e "Todos" trazem os mesmos jobs, na mesma ordem, em cada ordenação', () => {
    for (const filtro of ['stand_by', 'liberados', 'todos'] as const) {
      for (const ordem of [null, 'prazo', 'numero', 'cliente'] as const) {
        expect(idsSimples(filtro, '', ordem), `${filtro} / ${ordem}`).toEqual(idsCompletos(filtro, '', ordem))
      }
    }
  })

  it('"Em andamento" é o de hoje mais os que ainda faltava alocar (que já estavam dentro dele)', () => {
    for (const ordem of [null, 'prazo', 'numero', 'cliente'] as const) {
      expect(idsSimples('andamento', '', ordem)).toEqual(idsCompletos('andamento', '', ordem))
    }
    expect(idsSimples('andamento', '', 'numero')).not.toContain('j106')
    expect(idsSimples('andamento', '', 'numero')).not.toContain('j105')
    expect(idsSimples('andamento', '', 'numero')).not.toContain('j108')
    expect(idsSimples('andamento', '', 'numero')).toContain('j101')
  })

  it('a contagem de cada filtro é a de hoje', () => {
    for (const f of FILTROS_DE_JOBS_SIMPLES) {
      expect(idsSimples(f.filtro, '', null)).toHaveLength(idsCompletos(f.filtro, '', null).length)
    }
  })

  it('a busca acha por número, cliente e serviço, sem acento nem caixa', () => {
    for (const busca of ['107', 'alfa', 'ALFA', 'Zéta', 'tradu', 'inexistente', '  beta ']) {
      expect(idsSimples('todos', busca, 'numero'), busca).toEqual(idsCompletos('todos', busca, 'numero'))
    }
  })

  it('"Liberados" sem ordem escolhida: o liberado mais recente primeiro', () => {
    expect(idsSimples('liberados', '', null)).toEqual(['j107', 'j106'])
  })

  it('a lista não é alterada', () => {
    const antes = simples.map((j) => j.id)
    listarJobsSimples(simples, 'todos', '', 'numero')
    expect(simples.map((j) => j.id)).toEqual(antes)
  })
})
