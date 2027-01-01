import { describe, expect, it } from 'vitest'
import { type JobParaAPagar, montarContasAPagar, trabalhosDoJob as trabalhosDaConta } from '../contasAPagarDosJobs'
import { criarCalendario } from '../diasUteis'
import type { Valor } from '../dinheiro'
import type { JobParaFila } from '../fila'
import { linhasDeCusto } from '../financeiroDoJob'
import { saidasPrevistas } from '../fluxoPrevisto'
import type { RegraCobranca } from '../regrasCobranca'
import { custosDoJob, type EntradaDosCustos, type ItemParaCusto, type LinhaDeCusto } from './custosDoJob'
import {
  type EntradaLeituraJob,
  type ItemDoJob,
  jobParaFila,
  type LinhaEtapa,
  type LinhaJob,
  type LinhaParcial,
  type LinhaParte,
  type LinhaParteArquivo,
  type LinhaTipoEtapa,
  type TipoPessoa,
} from './leitura'
import { type EntradaLeituraParaCustos, leituraParaCustos, type ParteExternaLida } from './leituraParaCustos'
import { type CustoGravadoComPagamento, type EntradaDosTrabalhos, trabalhosDoJob } from './trabalhosComCusto'

// ---------------------------------------------------------------------------
// Banco de mentira: as linhas que o banco tem hoje (jobs, etapas, partes) e o que a função
// `partes_externas_dos_jobs` devolveria a partir delas (só externos, só as colunas do inventário).

const HOJE = '2026-12-10'
const reais = (centavos: number): Valor => ({ centavos, moeda: 'BRL' })
/** O formatador de dinheiro usa espaço inseparável depois do R$. */
const semNbsp = (s: string | undefined) => s?.replaceAll('\u00a0', ' ')

const JOB: LinhaJob = {
  id: 'job1',
  prazo: null,
  prazo_hora: null,
  pronto_em: null,
  liberado_em: null,
  cancelado_em: null,
  aprovacao_desfeita_em: null,
}

const TIPOS_DE_ETAPA = ['TRD', 'REV', 'FIN', 'ASS', 'PR'].map(
  (codigo): LinhaTipoEtapa => ({ codigo, conta_como_tarefa: false, mostra_imagens: false, replica_parcial: false }),
)

const ARQUIVOS_DO_ITEM = [
  { id: 'a1', ordem: 1, nome: 'a', paginas: 10, palavras: null, palavras_word: null, selecao_paginas: null },
  { id: 'a2', ordem: 2, nome: 'b', paginas: 5, palavras: null, palavras_word: null, selecao_paginas: null },
]

const itemDoJob = (id: string, x: Partial<ItemDoJob> = {}): ItemDoJob => ({
  id,
  palavras: 1500,
  formatacao: null,
  imagens: null,
  arquivos: ARQUIVOS_DO_ITEM,
  ...x,
})

const etapa = (id: string, etapaCod: string, ordem: number, x: Partial<LinhaEtapa> = {}): LinhaEtapa => ({
  id,
  job_id: 'job1',
  item_id: 'item1',
  destino_id: 'dest1',
  etapa_cod: etapaCod,
  cadeia: 1,
  ordem,
  revisao_paralela: false,
  revisor_finaliza: false,
  rodada: 1,
  origem: 'gerada',
  removida_em: null,
  desfeita_em: null,
  ...x,
})

const parte = (id: string, etapaId: string, numero: number, x: Partial<LinhaParte> = {}): LinhaParte => ({
  id,
  etapa_id: etapaId,
  numero,
  parcial_id: null,
  executor_id: 'ext1',
  prazo: '2026-12-14',
  prazo_hora: '10:00:00',
  palavras: null,
  palavras_contadas: 1800,
  priorizada_em: null,
  // Sexta-feira, 4 de dezembro de 2026.
  iniciada_em: '2026-12-02T12:00:00Z',
  pausada: false,
  concluida_em: '2026-12-04T15:00:00Z',
  ...x,
})

const aberta = { iniciada_em: null, concluida_em: null, palavras_contadas: null } satisfies Partial<LinhaParte>

const TIPO_DA_PESSOA = new Map<string, TipoPessoa>([
  ['ext1', 'EXT'],
  ['ext2', 'EXT'],
  ['ext3', 'EXT'],
  ['int1', 'INT'],
  ['int2', 'INT'],
])

/** O que a função de banco faz: só partes de externo (ou já pagas), só as colunas do inventário, em ordem fixa. */
function simularFuncao(
  e: Pick<EntradaLeituraJob, 'job' | 'etapas' | 'partes' | 'parteArquivos'>,
  pagas: ReadonlySet<string>,
): Pick<EntradaLeituraParaCustos, 'partes' | 'destinosComEtapas'> {
  const removida = (x: LinhaEtapa) => x.removida_em !== null || x.desfeita_em !== null
  const membro = (x: LinhaEtapa) => !removida(x) && x.origem !== 'correcao' && x.rodada <= 1
  const etapas = e.etapas.filter((x) => x.job_id === e.job.id).sort((a, b) => a.ordem - b.ordem)
  const partes: ParteExternaLida[] = []
  for (const et of etapas) {
    const dela = e.partes.filter((p) => p.etapa_id === et.id).sort((a, b) => a.numero - b.numero)
    const doGrupo = etapas
      .filter(
        (o) => membro(o) && o.etapa_cod === et.etapa_cod && o.item_id === et.item_id && o.destino_id === et.destino_id,
      )
      .reduce((s, o) => s + e.partes.filter((p) => p.etapa_id === o.id).length, 0)
    for (const p of dela) {
      const externo = p.executor_id !== null && TIPO_DA_PESSOA.get(p.executor_id) === 'EXT'
      if (!externo && !pagas.has(p.id)) continue
      partes.push({
        parteId: p.id,
        jobId: et.job_id,
        etapaId: et.id,
        etapaCod: et.etapa_cod,
        itemId: et.item_id,
        destinoId: et.destino_id,
        etapaOrdem: et.ordem,
        etapaRemovida: removida(et),
        etapaOrigem: et.origem,
        etapaRodada: et.rodada,
        numero: p.numero,
        partesNaEtapa: dela.length,
        partesNoGrupoDaCotacao: membro(et) ? doGrupo : dela.length,
        executorId: p.executor_id,
        executorExterno: externo,
        concluidaEm: p.concluida_em,
        prazo: p.prazo,
        palavras: p.palavras,
        palavrasContadas: p.palavras_contadas,
        parcialId: p.parcial_id,
        arquivoIds: e.parteArquivos
          .filter((a) => a.parte_id === p.id && a.arquivo_id)
          .map((a) => a.arquivo_id as string),
        versao: `versao-${p.id}`,
      })
    }
  }
  const destinosComEtapas = [
    ...new Set(etapas.filter((x) => !removida(x) && x.destino_id).map((x) => x.destino_id as string)),
  ]
  return { partes, destinosComEtapas }
}

// ---------------------------------------------------------------------------
// Cenários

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

const POR_PAGINA: RegraCobranca = { ...LAUDA, id: 'r2', unidade: 'pagina', valor: 100000 }

const ITEM: ItemParaCusto = {
  id: 'item1',
  servico: 'simples',
  idiomaOrigem: 'en',
  fisico: false,
  destinos: [{ id: 'dest1', idioma: 'pt', fornecedorId: null, valor: null, interpretes: [] }],
}

const COTADO: ItemParaCusto = {
  ...ITEM,
  destinos: [{ id: 'dest1', idioma: 'pt', fornecedorId: 'ext1', valor: reais(15000), interpretes: [] }],
}

interface Cenario {
  nome: string
  job?: Partial<LinhaJob>
  etapas?: LinhaEtapa[]
  partes?: LinhaParte[]
  parteArquivos?: LinhaParteArquivo[]
  parciais?: LinhaParcial[]
  itens?: ItemDoJob[]
  itensParaCusto?: ItemParaCusto[]
  regras?: Map<string, readonly RegraCobranca[]>
  gravados?: CustoGravadoComPagamento[]
  emStandBy?: boolean
  quandoPagar?: Map<string, { modo: 'dias' | 'aprovacao' | 'combinado'; dias: number | null }>
  /** Resultado conhecido, para o teste não passar só porque os dois lados estão errados do mesmo jeito. */
  espera?: (r: ReturnType<typeof resultados>) => void
}

const gravado = (x: Partial<CustoGravadoComPagamento> = {}): CustoGravadoComPagamento => ({
  parteId: 'p1',
  destinoId: null,
  profissionalId: null,
  fornecedorId: 'ext1',
  valorManual: reais(12345),
  valorFinal: reais(12345),
  pago: false,
  pagoEm: null,
  ...x,
})

const INTERPRETACAO: ItemParaCusto = {
  id: 'item2',
  servico: 'interpretacao',
  idiomaOrigem: 'en',
  fisico: false,
  destinos: [
    {
      id: 'dest2',
      idioma: 'pt',
      fornecedorId: null,
      valor: null,
      interpretes: [
        { id: 'int-a', pessoaId: 'ext2', valor: reais(80000) },
        { id: 'int-b', pessoaId: 'int1', valor: reais(50000) },
      ],
    },
  ],
}

const APOSTILAMENTO: ItemParaCusto = {
  id: 'item3',
  servico: 'apostilamento',
  idiomaOrigem: null,
  fisico: false,
  destinos: [{ id: 'dest3', idioma: null, fornecedorId: 'ext3', valor: reais(25000), interpretes: [] }],
}

const CENARIOS: Cenario[] = [
  {
    nome: 'parte única concluída de externo',
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [parte('p1', 'e1', 1)],
    espera: (r) => expect(semNbsp(r.custos.partes[0][1].texto)).toBe('R$ 300,00 · pela regra'),
  },
  {
    nome: 'etapa dividida em duas partes do mesmo externo, com arquivos e palavras por parte',
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [
      parte('p1', 'e1', 1, { palavras: 900, palavras_contadas: 950 }),
      parte('p2', 'e1', 2, { palavras: 600, ...aberta }),
    ],
    parteArquivos: [
      { parte_id: 'p1', arquivo_id: 'a1' },
      { parte_id: 'p2', arquivo_id: 'a2' },
    ],
    espera: (r) => expect(r.custos.partes.map(([id]) => id)).toEqual(['p1']),
  },
  {
    nome: 'parcial por página: o intervalo da parte vem da parcial',
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [parte('p1', 'e1', 1, { parcial_id: 'pc1' })],
    parciais: [
      { id: 'pc1', job_id: 'job1', item_id: 'item1', arquivo_id: 'a1', numero: 1, pagina_de: 2, pagina_ate: 4 },
    ],
    regras: new Map([['ext1', [POR_PAGINA]]]),
    espera: (
      r, // 3 páginas da parcial a R$ 10,00 (e não as 15 do job: R$ 150,00).
    ) => expect(semNbsp(r.custos.partes[0][1].texto)).toBe('R$ 30,00 · pela regra'),
  },
  {
    nome: 'executor interno e externo na mesma etapa, cotação do destino: a parte do interno divide a cotação',
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [parte('p1', 'e1', 1), parte('p2', 'e1', 2, { executor_id: 'int1' })],
    itensParaCusto: [COTADO],
    espera: (r) => expect(r.custos.partes[0][1].custo).toEqual({ tipo: 'sem_valor', motivo: 'cotacao_dividida' }),
  },
  {
    nome: 'só a etapa de interno divide a cotação: duas etapas da mesma tradução, uma sem nenhum externo',
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'TRD', 2)],
    partes: [parte('p1', 'e1', 1), parte('p2', 'e2', 1, { executor_id: 'int1' })],
    itensParaCusto: [COTADO],
    espera: (r) => expect(r.custos.partes[0][1].custo).toEqual({ tipo: 'sem_valor', motivo: 'cotacao_dividida' }),
  },
  {
    nome: 'correção e rodada 2 não tiram a cotação da original, mesmo com parte de interno',
    etapas: [
      etapa('e1', 'TRD', 1),
      etapa('e2', 'TRD', 2, { origem: 'correcao' }),
      etapa('e3', 'TRD', 3, { rodada: 2, origem: 'rodada' }),
    ],
    partes: [
      parte('p1', 'e1', 1),
      parte('p2', 'e2', 1, { executor_id: 'int1' }),
      parte('p3', 'e3', 1, { executor_id: 'int2' }),
      parte('p4', 'e2', 2),
    ],
    itensParaCusto: [COTADO],
    espera: (r) =>
      expect(semNbsp(r.custos.partes.find(([id]) => id === 'p1')?.[1].texto)).toBe('R$ 150,00 · pela cotação'),
  },
  {
    nome: 'etapa removida não conta: nem como parte, nem para isentar a assinatura',
    etapas: [etapa('e1', 'TRD', 1, { removida_em: '2026-12-05T12:00:00Z' }), etapa('e2', 'ASS', 2)],
    partes: [parte('p1', 'e1', 1), parte('p2', 'e2', 1)],
    espera: (r) => expect(r.custos.partes.map(([id]) => id)).toEqual(['p2']),
  },
  {
    nome: 'assinatura do mesmo tradutor externo é gratuita; a de outro externo, não',
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'ASS', 2), etapa('e3', 'ASS', 3)],
    partes: [parte('p1', 'e1', 1), parte('p2', 'e2', 1), parte('p3', 'e3', 1, { executor_id: 'ext2' })],
    regras: new Map([
      ['ext1', [LAUDA]],
      ['ext2', [LAUDA]],
    ]),
    espera: (r) => {
      expect(r.custos.partes.find(([id]) => id === 'p2')?.[1].texto).toContain('assinatura')
      expect(r.custos.partes.find(([id]) => id === 'p3')?.[1].texto).toContain('pela regra')
    },
  },
  {
    nome: 'assinatura de externo depois de tradução de interno não é gratuita',
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'ASS', 2)],
    partes: [parte('p1', 'e1', 1, { executor_id: 'int1' }), parte('p2', 'e2', 1)],
    espera: (r) => expect(r.custos.partes.find(([id]) => id === 'p2')?.[1].texto).toContain('pela regra'),
  },
  {
    nome: 'parte em produção e parte sem executor',
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'REV', 2)],
    partes: [parte('p1', 'e1', 1, aberta), parte('p2', 'e2', 1, { executor_id: null, ...aberta })],
    espera: (r) => {
      expect(r.custos.partes).toEqual([])
      expect(r.custosEmProducao.partes.map(([id]) => id)).toEqual(['p1'])
    },
  },
  {
    nome: 'parte já paga cujo executor passou a ser interno: o valor pago continua',
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [parte('p1', 'e1', 1, { executor_id: 'int1', ...aberta })],
    gravados: [gravado({ pago: true, valorManual: null, valorFinal: reais(50000), pagoEm: '2026-12-08' })],
    espera: (r) => expect(semNbsp(r.custos.partes[0][1].texto)).toBe('R$ 500,00 · pago'),
  },
  {
    nome: 'executor trocado de um externo para outro: o valor informado ao anterior não vale',
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [parte('p1', 'e1', 1, { executor_id: 'ext2' })],
    gravados: [gravado()],
    regras: new Map([['ext2', [LAUDA]]]),
    espera: (r) => expect(r.custos.partes[0][1].custo).toMatchObject({ origem: 'regra' }),
  },
  {
    nome: 'valor informado zero e custo já pago de outra parte',
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'REV', 2)],
    partes: [parte('p1', 'e1', 1), parte('p2', 'e2', 1)],
    gravados: [
      gravado({ valorManual: reais(0), valorFinal: reais(0) }),
      gravado({ parteId: 'p2', pago: true, valorManual: null, valorFinal: reais(7000), pagoEm: '2026-12-07' }),
    ],
  },
  {
    nome: 'job só de interpretação e apostilamento, sem etapas, antes do "Realizado": nada aparece',
    itens: [itemDoJob('item2'), itemDoJob('item3')],
    itensParaCusto: [INTERPRETACAO, APOSTILAMENTO],
    espera: (r) => expect(r.custos.servicos).toEqual([]),
  },
  {
    nome: 'job só de interpretação e apostilamento, sem etapas, depois do "Realizado"',
    job: { pronto_em: '2026-12-09T14:00:00Z' },
    itens: [itemDoJob('item2'), itemDoJob('item3')],
    itensParaCusto: [INTERPRETACAO, APOSTILAMENTO],
    gravados: [
      gravado({
        parteId: null,
        profissionalId: 'int-a',
        fornecedorId: 'ext2',
        valorManual: reais(90000),
        valorFinal: reais(90000),
      }),
    ],
    espera: (r) => expect(r.custos.servicos.map((s) => s.fornecedorId).sort()).toEqual(['ext2', 'ext3']),
  },
  {
    nome: 'destino cotado com etapas só de interno: não vira "serviço sem etapa"',
    job: { pronto_em: '2026-12-09T14:00:00Z' },
    etapas: [etapa('e1', 'TRD', 1)],
    partes: [parte('p1', 'e1', 1, { executor_id: 'int1' })],
    itensParaCusto: [COTADO],
    espera: (r) => {
      expect(r.custos.servicos).toEqual([])
      expect(r.custos.partes).toEqual([])
    },
  },
  {
    nome: 'etapa de preparação (sem destino) e etapa de destino com partes de externos e de interno',
    etapas: [etapa('e0', 'PR', 1, { destino_id: null }), etapa('e1', 'TRD', 2), etapa('e2', 'REV', 3)],
    partes: [
      parte('p0', 'e0', 1),
      parte('p1', 'e1', 1, { executor_id: 'int1' }),
      parte('p2', 'e2', 1),
      parte('p3', 'e2', 2, { executor_id: 'ext2' }),
    ],
    regras: new Map([
      ['ext1', [LAUDA]],
      ['ext2', [LAUDA]],
    ]),
  },
  {
    nome: 'dois itens, cada um com a sua tradução',
    itens: [itemDoJob('item1'), itemDoJob('item4')],
    itensParaCusto: [ITEM, { ...ITEM, id: 'item4', destinos: [{ ...ITEM.destinos[0], id: 'dest4' }] }],
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'TRD', 2, { item_id: 'item4', destino_id: 'dest4' })],
    partes: [parte('p1', 'e1', 1), parte('p2', 'e2', 1, { executor_id: 'ext2' })],
    regras: new Map([
      ['ext1', [LAUDA]],
      ['ext2', [LAUDA]],
    ]),
  },
  {
    nome: 'vencimento: conclusão na véspera de feriado extra, fornecedor a 3 dias, e feriado nacional, com o job em stand by',
    emStandBy: true,
    etapas: [etapa('e1', 'TRD', 1), etapa('e2', 'REV', 2)],
    partes: [
      parte('p1', 'e1', 1, { concluida_em: '2026-12-11T15:00:00Z' }),
      parte('p2', 'e2', 1, { executor_id: 'ext2', concluida_em: '2026-11-02T15:00:00Z' }),
    ],
    regras: new Map([
      ['ext1', [LAUDA]],
      ['ext2', [LAUDA]],
    ]),
    quandoPagar: new Map([
      ['ext1', { modo: 'dias', dias: 3 }],
      ['ext2', { modo: 'combinado', dias: null }],
    ]),
    espera: (r) => expect(r.contas.grupos.map((g) => g.vencimento)).toEqual(['2026-11-03', '2026-12-15']),
  },
]

const CALENDARIO = criarCalendario([{ data: '2026-12-14', nome: 'Recesso da Prime' }])
const NOMES = new Map([
  ['ext1', 'Ana'],
  ['ext2', 'Bruno'],
  ['ext3', 'Carla'],
  ['int1', 'Dora'],
  ['int2', 'Edu'],
])
const EXTERNOS = new Set(['ext1', 'ext2', 'ext3'])

const REGRAS_PADRAO = new Map<string, readonly RegraCobranca[]>([['ext1', [LAUDA]]])

function banco(c: Cenario) {
  const job: LinhaJob = { ...JOB, ...c.job }
  const entrada: EntradaLeituraJob = {
    job,
    etapas: c.etapas ?? [],
    partes: c.partes ?? [],
    parteArquivos: c.parteArquivos ?? [],
    parciais: c.parciais ?? [],
    tiposEtapa: TIPOS_DE_ETAPA,
    itens: c.itens ?? [itemDoJob('item1')],
    tipoDoExecutor: TIPO_DA_PESSOA,
    emStandBy: c.emStandBy ?? false,
  }
  return entrada
}

function comoHoje(c: Cenario): JobParaFila {
  return jobParaFila(banco(c))
}

function comoDepois(c: Cenario): JobParaFila {
  const b = banco(c)
  const pagas = new Set((c.gravados ?? []).filter((g) => g.pago && g.parteId).map((g) => g.parteId as string))
  const funcao = simularFuncao(b, pagas)
  return leituraParaCustos({
    job: b.job,
    itens: b.itens,
    parciais: b.parciais,
    partes: funcao.partes,
    destinosComEtapas: funcao.destinosComEtapas,
    emStandBy: b.emStandBy,
  })
}

function resultados(fila: JobParaFila, c: Cenario) {
  const gravados: CustoGravadoComPagamento[] = c.gravados ?? []
  const base: EntradaDosCustos = {
    fila,
    itens: c.itensParaCusto ?? [ITEM],
    regras: c.regras ?? REGRAS_PADRAO,
    gravados: gravados as LinhaDeCusto[],
    hoje: HOJE,
    externos: EXTERNOS,
    nomes: NOMES,
  }
  const quandoPagar = c.quandoPagar ?? new Map([['ext1', { modo: 'dias' as const, dias: 30 }]])
  const prontoEm = c.job?.pronto_em ? c.job.pronto_em.slice(0, 10) : null
  const entradaTrabalhos: EntradaDosTrabalhos = {
    ...base,
    gravados,
    quandoPagar,
    prontoEm,
    idioma: (codigo) => ({ pt: 'Português', en: 'Inglês' })[codigo] ?? codigo,
  }
  const sobre = (m: ReadonlyMap<string, unknown>) => [...m.entries()]
  const custos = custosDoJob(base)
  const custosEmProducao = custosDoJob({ ...base, incluirEmProducao: true })
  const trabalhos = trabalhosDoJob(entradaTrabalhos)
  const doPagar: JobParaAPagar = {
    id: 'job1',
    numero: 10,
    rotulo: '100_10',
    ativo: true,
    liberado: false,
    total: reais(1000000),
    prontoEm: c.job?.pronto_em ?? null,
    entrada: base,
  }
  const contas = montarContasAPagar({
    jobs: [doPagar],
    quandoPagarDe: (id) => quandoPagar.get(id),
    hoje: HOJE,
    calendario: CALENDARIO,
  })
  return {
    custos: {
      partes: sobre(custos.partes) as [
        string,
        ReturnType<typeof custosDoJob>['partes'] extends ReadonlyMap<string, infer V> ? V : never,
      ][],
      servicos: custos.servicos,
    },
    custosEmProducao: {
      partes: sobre(custosEmProducao.partes) as [
        string,
        ReturnType<typeof custosDoJob>['partes'] extends ReadonlyMap<string, infer V> ? V : never,
      ][],
      servicos: custosEmProducao.servicos,
    },
    trabalhos,
    linhas: linhasDeCusto(trabalhos, CALENDARIO),
    trabalhosDaConta: trabalhosDaConta(doPagar, (id) => quandoPagar.get(id)),
    contas,
  }
}

describe('leituraParaCustos: o custo sai idêntico ao de hoje', () => {
  for (const c of CENARIOS) {
    it(c.nome, () => {
      const hoje = resultados(comoHoje(c), c)
      const depois = resultados(comoDepois(c), c)
      expect(depois.custos).toEqual(hoje.custos)
      expect(depois.custosEmProducao).toEqual(hoje.custosEmProducao)
      expect(depois.trabalhos).toEqual(hoje.trabalhos)
      expect(depois.linhas).toEqual(hoje.linhas)
      expect(depois.trabalhosDaConta).toEqual(hoje.trabalhosDaConta)
      expect(depois.contas).toEqual(hoje.contas)
      c.espera?.(hoje)
    })
  }
})

describe('leituraParaCustos: o que o banco não entrega não volta', () => {
  const cenario = CENARIOS.find((c) => c.nome.startsWith('executor interno e externo')) as Cenario

  it('a parte de interno não tem executor, andamento nem arquivos no job montado', () => {
    const fila = comoDepois(cenario)
    const todas = fila.etapas.flatMap((x) => x.partes)
    expect(todas.map((p) => [p.id, p.executorId])).toEqual([
      ['p1', 'ext1'],
      ['e1:oculta:2', null],
    ])
    for (const p of todas) {
      expect(p).toMatchObject({ iniciada: false, pausada: false, priorizadaEm: null, iniciadaEm: null })
    }
  })

  it('nenhum executor interno aparece em nenhum lugar do job montado', () => {
    // A parte já paga é a exceção explicada no teste seguinte.
    for (const c of CENARIOS.filter((x) => !x.nome.startsWith('parte já paga'))) {
      const texto = JSON.stringify(comoDepois(c))
      expect(texto, c.nome).not.toMatch(/int1|int2/)
    }
  })

  it('a única exceção é a parte já paga, que continua com o executor de hoje', () => {
    const c = CENARIOS.find((x) => x.nome.startsWith('parte já paga')) as Cenario
    expect(comoDepois(c).etapas[0].partes[0]).toMatchObject({ executorId: 'int1', executorExterno: false })
  })

  it('job com a aprovação desfeita não é job (o mesmo erro de hoje)', () => {
    const c: Cenario = { ...CENARIOS[0], job: { aprovacao_desfeita_em: '2026-12-09T10:00:00Z' } }
    expect(() => comoHoje(c)).toThrow('aprovação')
    expect(() => comoDepois(c)).toThrow('aprovação')
  })

  it('linhas de outro job são ignoradas', () => {
    const c = CENARIOS[0]
    const b = banco(c)
    const f = simularFuncao(b, new Set())
    const intruso: ParteExternaLida = { ...f.partes[0], parteId: 'px', jobId: 'outro', etapaId: 'ex' }
    const fila = leituraParaCustos({
      job: b.job,
      itens: b.itens,
      parciais: [],
      partes: [...f.partes, intruso],
      destinosComEtapas: f.destinosComEtapas,
    })
    expect(fila.etapas.map((x) => x.id)).toEqual(['e1'])
  })

  it('o job montado não carrega dinheiro', () => {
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
    percorrer(comoDepois(cenario))
    expect([...chaves].filter((k) => /valor|preco|centavos|custo|moeda/i.test(k))).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// A1: inventário. Espia o que o custo lê do job; se uma regra passar a ler outro campo, este teste falha e a lista de
// colunas da função de banco (parte B) tem de ser revista.

function espiar<T extends object>(alvo: T, tipo: string, lidos: Map<string, Set<string>>): T {
  return new Proxy(alvo, {
    get(o, chave, r) {
      if (typeof chave === 'string') lidos.get(tipo)?.add(chave)
      return Reflect.get(o, chave, r)
    },
  })
}

function espiarFila(fila: JobParaFila, lidos: Map<string, Set<string>>): JobParaFila {
  const etapas = fila.etapas.map((et) =>
    espiar({ ...et, partes: et.partes.map((p) => espiar(p, 'parte', lidos)) }, 'etapa', lidos),
  )
  const itens = fila.itens.map((i) =>
    espiar({ ...i, arquivos: i.arquivos.map((a) => espiar(a, 'arquivo', lidos)) }, 'item', lidos),
  )
  return espiar({ ...fila, etapas, itens }, 'job', lidos)
}

describe('inventário (A1): o que o custo lê do job', () => {
  const lidos = new Map<string, Set<string>>(
    ['job', 'etapa', 'parte', 'item', 'arquivo'].map((t) => [t, new Set<string>()]),
  )
  for (const c of CENARIOS) {
    const fila = espiarFila(comoHoje(c), lidos)
    resultados(fila, c)
  }
  const doTipo = (t: string) => [...(lidos.get(t) ?? [])].sort()

  it('do job: as etapas, os itens e as marcas de situação', () => {
    expect(doTipo('job')).toEqual(['cancelado', 'etapas', 'itens', 'liberado', 'prontoMarcado'].sort())
  })

  it('da etapa: sigla, item, destino, partes, remoção, correção, rodada e palavras do item (não o id)', () => {
    expect(doTipo('etapa')).toEqual(
      ['correcao', 'destinoId', 'etapaCod', 'itemId', 'palavrasPadrao', 'partes', 'removida', 'rodada'].sort(),
    )
  })

  it('da parte: identificação, executor, conclusão, palavras, prazo, parcial e arquivos; nada de andamento', () => {
    expect(doTipo('parte')).toEqual(
      [
        'arquivoIds',
        'concluida',
        'concluidaEm',
        'executorExterno',
        'executorId',
        'id',
        'numero',
        'palavras',
        'palavrasContadas',
        'parcial',
        'parcialNumero',
        'prazo',
      ].sort(),
    )
    for (const proibido of ['iniciada', 'iniciadaEm', 'pausada', 'priorizadaEm', 'hora', 'parcialId']) {
      expect(doTipo('parte')).not.toContain(proibido)
    }
  })

  it('o resto do job é do orçamento: id, arquivos (páginas) e parciais do item', () => {
    expect(doTipo('item')).toEqual(['arquivos', 'id', 'parciais'].sort())
    expect(doTipo('arquivo')).toEqual(['id', 'paginas'].sort())
  })

  it('toda coluna lida chega pela função de banco, pela etapa oculta ou pelo orçamento', () => {
    // Campos da parte e da etapa que a leitura reconstrói a partir das linhas de `ParteExternaLida`.
    const daLinha = new Set([
      'id',
      'numero',
      'executorId',
      'executorExterno',
      'concluida',
      'concluidaEm',
      'prazo',
      'palavras',
      'palavrasContadas',
      'parcialNumero',
      'parcial',
      'arquivoIds',
    ])
    expect(doTipo('parte').filter((k) => !daLinha.has(k))).toEqual([])
    const daEtapa = new Set([
      'id',
      'etapaCod',
      'itemId',
      'destinoId',
      'partes',
      'removida',
      'correcao',
      'rodada',
      'palavrasPadrao',
    ])
    expect(doTipo('etapa').filter((k) => !daEtapa.has(k))).toEqual([])
  })
})

describe('vencimento de quem não tem "quando pagar" no cadastro (T-169)', () => {
  it('"A pagar", financeiro do job e previsão de caixa dão a mesma data: 30 dias da conclusão', () => {
    const c: Cenario = {
      nome: 'sem regra no cadastro',
      etapas: [etapa('e1', 'TRD', 1)],
      partes: [parte('p1', 'e1', 1, { concluida_em: '2026-12-04T15:00:00Z' })],
      quandoPagar: new Map(),
    }
    const r = resultados(comoHoje(c), c)
    const previstos = saidasPrevistas(
      r.contas.origens.map((o) => ({ ...o, prazoDaParte: null, prazoDoJob: null, emStandBy: false })),
      HOJE,
      CALENDARIO,
    )
    // 04/12 + 30 dias = 03/01/2027 (domingo): 04/01/2027
    expect(r.contas.grupos.map((g) => g.vencimento)).toEqual(['2027-01-04'])
    expect(r.linhas.map((l) => l.previsao)).toEqual(['2027-01-04'])
    expect(previstos.map((p) => p.data)).toEqual(['2027-01-04'])
  })
})
