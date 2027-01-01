import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { etapasAtuais, statusDoJob } from '../andamento'
import type { EtapaDaFila, LinhaDaFila, ParteDaFila } from '../fila'
import {
  BOTAO_DEVOLVER_PARA_EDT,
  botoesDeCorrecao,
  CONFIRMAR_DEVOLVER_PARA_EDT,
  type ContextoDaCorrecao,
  DICA_DEVOLVER_PARA_EDT,
  MSG_CONFERENCIA_JA_DEVOLVIDA,
  MSG_CORRECAO_COM_CONCLUSAO,
  MSG_CORRECAO_JA_ABERTA,
  MSG_CORRECAO_PAGA,
  MSG_ETAPA_DIVIDIDA,
  MSG_ETAPA_JA_CONCLUIDA,
  MSG_ETAPA_NAO_ENCONTRADA,
  MSG_HA_CORRECAO_MAIS_NOVA,
  MSG_NAO_E_CORRECAO,
  MSG_SEM_TRADUCAO_ANTES,
  MSG_SO_NA_CONFERENCIA,
  MSG_SO_NA_REVISAO,
  mensagemDeDevolvido,
  type PlanoDaRodada,
  type PlanoDeDesfazer,
  PRAZO_PARA_CONFIRMAR_MS,
  planoDaRodada,
  planoDeDesfazer,
  podeDesfazerCorrecao,
  podeDevolverParaEdt,
  podePedirCorrecaoAoTradutor,
  type TipoDeRodada,
} from './correcao'

// ---------------------------------------------------------------------------
// Construtores (nomes inventados)

const parte = (id: string, o: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id,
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

type Opcoes = Partial<EtapaDaFila> & { executor?: string | null; feita?: boolean }

const etapa = (id: string, etapaCod: string, ordem: number, o: Opcoes = {}): EtapaDaFila => {
  const { executor = null, feita = false, ...resto } = o
  return {
    id,
    etapaCod,
    itemId: 'i1',
    destinoId: 'd1',
    cadeia: 1,
    ordem,
    revisaoParalela: false,
    partes: [parte(`p-${id}`, { executorId: executor, concluida: feita })],
    revisorFinaliza: false,
    rodada: 1,
    correcao: false,
    correcaoDeId: null,
    contaEmTarefas: false,
    mostraImagens: false,
    palavrasPadrao: 1000,
    ...resto,
  }
}

const dividida = (id: string, executores: (string | null)[], feita = false) =>
  executores.map((executorId, k) =>
    parte(`p-${id}-${k}`, { executorId, numero: k + 1, arquivoIds: [`a${k}`], concluida: feita }),
  )

const TRADUTORA = 'tradutora-de-fora'
const OUTRO_DE_FORA = 'tradutor-de-fora-2'
const REVISORA = 'revisora-da-casa'
const EDITOR = 'editor-da-casa'

const PESSOAS = [
  { id: TRADUTORA, tipo: 'EXT' as const },
  { id: OUTRO_DE_FORA, tipo: 'EXT' as const },
  { id: REVISORA, tipo: 'INT' as const },
  { id: EDITOR, tipo: 'INT' as const },
]

const COORDENACAO: ContextoDaCorrecao = {
  perfil: 'coordenacao',
  jobLiberado: false,
  jobCancelado: false,
  emStandBy: false,
}

/** TRD concluída, REV aberta e FIN, com a caixa "o revisor também finaliza". */
const jobSimples = (rev: Opcoes = {}, trd: Opcoes = {}): EtapaDaFila[] => [
  etapa('trd', 'TRD', 1, { executor: TRADUTORA, feita: true, ...trd }),
  etapa('rev', 'REV', 2, { executor: REVISORA, revisorFinaliza: true, ...rev }),
  etapa('fin', 'FIN', 3, { executor: REVISORA }),
]

function valor<T>(r: { ok: true; valor: T } | { ok: false; erro: string }): T {
  if (!r.ok) throw new Error(r.erro)
  return r.valor
}

/** Aplica o plano como o banco fará, dando às etapas novas os ids informados. */
function aplicar(etapas: readonly EtapaDaFila[], plano: PlanoDaRodada, ids: [string, string]): EtapaDaFila[] {
  const ordens = new Map(plano.renumeradas.map((r) => [r.etapaId, r.ordem]))
  const antigas = etapas.map((e) => {
    const x = { ...e, ordem: ordens.get(e.id) ?? e.ordem }
    if (e.id !== plano.pedinte.etapaId) return x
    const aConcluir = new Set(plano.pedinte.partesAConcluir)
    return {
      ...x,
      revisorFinaliza: false,
      partes: x.partes.map((p) => (aConcluir.has(p.id) ? { ...p, concluida: true } : p)),
    }
  })
  const novas = plano.novas.map((n, k) =>
    etapa(ids[k], n.etapaCod, n.ordem, {
      itemId: n.itemId,
      destinoId: n.destinoId,
      cadeia: n.cadeia,
      rodada: n.rodada,
      correcao: n.origem === 'correcao',
      correcaoDeId: n.correcaoDeId,
      revisorFinaliza: n.revisorFinaliza,
      partes: [parte(`p-${ids[k]}`, { executorId: n.executorId, palavras: n.palavras })],
    }),
  )
  return [...antigas, ...novas].sort((a, b) => a.ordem - b.ordem)
}

function aplicarDesfazer(etapas: readonly EtapaDaFila[], plano: PlanoDeDesfazer): EtapaDaFila[] {
  return etapas.map((e) => {
    if (plano.removidas.includes(e.id)) return { ...e, removida: true }
    if (e.id !== plano.pedinte.etapaId) return e
    return {
      ...e,
      revisorFinaliza: plano.pedinte.revisorFinaliza,
      partes: e.partes.map((p) => (plano.pedinte.partesAReabrir.includes(p.id) ? { ...p, concluida: false } : p)),
    }
  })
}

const pedir = (etapas: EtapaDaFila[], de: string, ids: [string, string], tipo: TipoDeRodada = 'tradutor') =>
  aplicar(etapas, valor(planoDaRodada(etapas, de, tipo)), ids)

const status = (etapas: readonly EtapaDaFila[]) =>
  statusDoJob({ etapas, liberado: false, cancelado: false, emStandBy: false, prontoMarcado: false }).codigo

// ---------------------------------------------------------------------------

describe('botão "Pedir correção ao tradutor" (R1)', () => {
  const pode = (etapas: EtapaDaFila[], contexto: Partial<ContextoDaCorrecao> = {}, id = 'rev') =>
    podePedirCorrecaoAoTradutor(etapas, id, PESSOAS, { ...COORDENACAO, ...contexto })

  it('aparece na revisão aberta com tradutor de fora, mesmo sem executor ou sem início', () => {
    expect(pode(jobSimples())).toBe(true)
    expect(pode(jobSimples({ executor: null }))).toBe(true)
    expect(pode(jobSimples({}, { feita: false }))).toBe(true)
  })

  it('não aparece com tradutor da equipe, sem executor ou sem tradução', () => {
    expect(pode(jobSimples({}, { executor: REVISORA }))).toBe(false)
    expect(pode(jobSimples({}, { executor: null }))).toBe(false)
    expect(pode(jobSimples().filter((e) => e.id !== 'trd'))).toBe(false)
    expect(pode(jobSimples({}, { removida: true }))).toBe(false)
  })

  it('aparece também na revisão dividida por documento: o pedido vale para o serviço inteiro (T-176)', () => {
    expect(pode(jobSimples({ partes: dividida('rev', [REVISORA, REVISORA, null]) }))).toBe(true)
    // Duas partes abertas e uma já concluída: ainda há o que concluir.
    const mista = dividida('rev', [REVISORA, REVISORA, REVISORA])
    mista[2] = { ...mista[2], concluida: true }
    expect(pode(jobSimples({ partes: mista }))).toBe(true)
  })

  it('dividida: o tradutor de fora e o resto da regra continuam valendo', () => {
    const rev = { partes: dividida('rev', [REVISORA, REVISORA]) }
    expect(pode(jobSimples(rev, { executor: REVISORA }))).toBe(false)
    expect(pode(jobSimples(rev), { jobLiberado: true })).toBe(false)
    expect(pode(jobSimples(rev), { jobCancelado: true })).toBe(false)
    expect(pode(jobSimples(rev), { emStandBy: true })).toBe(false)
    for (const perfil of ['comercial', 'financeiro', 'executor', null] as const) {
      expect(pode(jobSimples(rev), { perfil })).toBe(false)
    }
    // Todas as partes concluídas: nada a pedir.
    expect(pode(jobSimples({ partes: dividida('rev', [REVISORA, REVISORA], true) }))).toBe(false)
  })

  it('não aparece em revisão concluída ou removida, nem em outra etapa', () => {
    expect(pode(jobSimples({ feita: true }))).toBe(false)
    expect(pode(jobSimples({ removida: true }))).toBe(false)
    expect(pode(jobSimples(), {}, 'fin')).toBe(false)
    expect(pode(jobSimples(), {}, 'nao-existe')).toBe(false)
  })

  it('não aparece com job liberado, cancelado ou em stand by', () => {
    expect(pode(jobSimples(), { jobLiberado: true })).toBe(false)
    expect(pode(jobSimples(), { jobCancelado: true })).toBe(false)
    expect(pode(jobSimples(), { emStandBy: true })).toBe(false)
  })

  it('só a coordenação', () => {
    for (const perfil of ['comercial', 'financeiro', 'executor', null] as const) {
      expect(pode(jobSimples(), { perfil })).toBe(false)
    }
  })

  it('não aparece com uma correção já aberta para a mesma revisão (revisão desmarcada)', () => {
    const depois = pedir(jobSimples(), 'rev', ['trd2', 'rev2']).map((e) =>
      e.id === 'rev' ? { ...e, partes: e.partes.map((p) => ({ ...p, concluida: false })) } : e,
    )
    expect(pode(depois)).toBe(false)
    expect(planoDaRodada(depois, 'rev', 'tradutor')).toEqual({ ok: false, erro: MSG_CORRECAO_JA_ABERTA })
  })

  it('tradução dividida: vale o executor principal', () => {
    const trd = (executores: string[]) => jobSimples({}, { partes: dividida('trd', executores, true) })
    expect(pode(trd([TRADUTORA, REVISORA, TRADUTORA]))).toBe(true)
    expect(pode(trd([TRADUTORA, REVISORA, REVISORA]))).toBe(false)
  })

  it('olha só o mesmo item e destino', () => {
    const etapas = [
      etapa('trd-a', 'TRD', 1, { executor: TRADUTORA }),
      etapa('rev-a', 'REV', 2, { executor: REVISORA }),
      etapa('trd-b', 'TRD', 3, { executor: REVISORA, destinoId: 'd2' }),
      etapa('rev-b', 'REV', 4, { executor: REVISORA, destinoId: 'd2' }),
      etapa('rev-c', 'REV', 5, { executor: REVISORA, itemId: 'i2' }),
    ]
    expect(pode(etapas, {}, 'rev-a')).toBe(true)
    expect(pode(etapas, {}, 'rev-b')).toBe(false)
    expect(pode(etapas, {}, 'rev-c')).toBe(false)
  })
})

describe('rodada do tradutor (R2, R3)', () => {
  it('cria tradução de correção e nova revisão logo depois da revisão, sem palavras', () => {
    const plano = valor(planoDaRodada(jobSimples(), 'rev', 'tradutor'))
    const comum = { itemId: 'i1', destinoId: 'd1', cadeia: 1, correcaoDeId: 'rev', palavras: 0 }
    expect(plano.novas).toEqual([
      {
        ...comum,
        etapaCod: 'TRD',
        ordem: 3,
        origem: 'correcao',
        rodada: 1,
        executorId: TRADUTORA,
        revisorFinaliza: false,
      },
      { ...comum, etapaCod: 'REV', ordem: 4, origem: 'rodada', rodada: 2, executorId: REVISORA, revisorFinaliza: true },
    ])
    expect(plano.pedinte).toEqual({
      etapaId: 'rev',
      partesAConcluir: ['p-rev'],
      comErros: true,
      revisorFinaliza: false,
    })
    expect(plano.renumeradas).toEqual([{ etapaId: 'fin', ordem: 5 }])
  })

  it('renumera também as etapas removidas e as de outros itens que vêm depois', () => {
    const etapas = [
      ...jobSimples(),
      etapa('velha', 'DGR', 4, { removida: true }),
      etapa('outra', 'TRD', 5, { itemId: 'i2' }),
    ]
    expect(valor(planoDaRodada(etapas, 'rev', 'tradutor')).renumeradas).toEqual([
      { etapaId: 'fin', ordem: 5 },
      { etapaId: 'velha', ordem: 6 },
      { etapaId: 'outra', ordem: 7 },
    ])
  })

  it('a caixa do revisor passa para a nova revisão; sem caixa, continua sem', () => {
    expect(valor(planoDaRodada(jobSimples({ revisorFinaliza: false }), 'rev', 'tradutor')).novas[1]).toMatchObject({
      revisorFinaliza: false,
    })
  })

  it('a segunda rodada é a 3ª revisão, com o tradutor da correção', () => {
    const um = pedir(jobSimples(), 'rev', ['trd2', 'rev2'])
    const dois = valor(planoDaRodada(um, 'rev2', 'tradutor'))
    expect(dois.novas.map((n) => [n.etapaCod, n.rodada, n.executorId])).toEqual([
      ['TRD', 1, TRADUTORA],
      ['REV', 3, REVISORA],
    ])
  })

  it('o status volta para a tradução e a finalização continua pendente', () => {
    const antes = jobSimples()
    expect(status(antes)).toBe('REV')
    const depois = pedir(antes, 'rev', ['trd2', 'rev2'])
    expect(etapasAtuais(depois).map((e) => e.id)).toEqual(['trd2'])
    expect(status(depois)).toBe('TRD')
    expect(depois.map((e) => e.id)).toEqual(['trd', 'rev', 'trd2', 'rev2', 'fin'])
  })

  it('recusa etapa errada, concluída, removida ou sem tradução antes', () => {
    const recusa = (etapas: EtapaDaFila[], id = 'rev') => planoDaRodada(etapas, id, 'tradutor')
    expect(recusa(jobSimples(), 'fin')).toEqual({ ok: false, erro: MSG_SO_NA_REVISAO })
    expect(recusa(jobSimples({ feita: true }))).toEqual({ ok: false, erro: MSG_ETAPA_JA_CONCLUIDA })
    expect(recusa(jobSimples({ partes: dividida('rev', [REVISORA, null], true) }))).toEqual({
      ok: false,
      erro: MSG_ETAPA_JA_CONCLUIDA,
    })
    expect(recusa(jobSimples({ removida: true }))).toEqual({ ok: false, erro: MSG_ETAPA_NAO_ENCONTRADA })
    expect(recusa(jobSimples().filter((e) => e.id !== 'trd'))).toEqual({ ok: false, erro: MSG_SEM_TRADUCAO_ANTES })
  })

  it('não altera a entrada', () => {
    const etapas = jobSimples()
    const copia = structuredClone(etapas)
    planoDaRodada(etapas, 'rev', 'tradutor')
    planoDeDesfazer(pedir(etapas, 'rev', ['trd2', 'rev2']), 'trd2')
    expect(etapas).toEqual(copia)
  })
})

describe('rodada do tradutor com a revisão dividida por documento (T-176, R2)', () => {
  const REVISORA_2 = 'revisora-2'
  /** Revisão em três documentos; o segundo já foi concluído. */
  const revisaoEmTres = (executores: (string | null)[] = [REVISORA, REVISORA_2, REVISORA]): Opcoes => {
    const partes = dividida('rev', executores)
    partes[1] = { ...partes[1], concluida: true }
    return { partes, revisorFinaliza: true }
  }

  it('conclui só as partes abertas; a nova revisão tem uma parte, palavras 0, e o principal da revisão', () => {
    const plano = valor(planoDaRodada(jobSimples(revisaoEmTres()), 'rev', 'tradutor'))
    expect(plano.pedinte).toEqual({
      etapaId: 'rev',
      partesAConcluir: ['p-rev-0', 'p-rev-2'],
      comErros: true,
      revisorFinaliza: false,
    })
    const comum = { itemId: 'i1', destinoId: 'd1', cadeia: 1, correcaoDeId: 'rev', palavras: 0 }
    expect(plano.novas).toEqual([
      {
        ...comum,
        etapaCod: 'TRD',
        ordem: 3,
        origem: 'correcao',
        rodada: 1,
        executorId: TRADUTORA,
        revisorFinaliza: false,
      },
      { ...comum, etapaCod: 'REV', ordem: 4, origem: 'rodada', rodada: 2, executorId: REVISORA, revisorFinaliza: true },
    ])
    expect(plano.renumeradas).toEqual([{ etapaId: 'fin', ordem: 5 }])
  })

  it('o revisor da nova revisão é quem tem mais documentos; no empate, o da menor parte', () => {
    const principal = (executores: (string | null)[]) =>
      valor(planoDaRodada(jobSimples({ partes: dividida('rev', executores) }), 'rev', 'tradutor')).novas[1].executorId
    expect(principal([REVISORA_2, REVISORA, REVISORA])).toBe(REVISORA)
    expect(principal([REVISORA_2, REVISORA])).toBe(REVISORA_2)
    expect(principal([null, REVISORA_2, REVISORA, REVISORA_2])).toBe(REVISORA_2)
    expect(principal([null, null])).toBeNull()
  })

  it('a tradução de correção vai para o principal da tradução anterior (dividida entre tradutores)', () => {
    const trd = dividida('trd', [OUTRO_DE_FORA, TRADUTORA, OUTRO_DE_FORA], true)
    const plano = valor(planoDaRodada(jobSimples(revisaoEmTres(), { partes: trd }), 'rev', 'tradutor'))
    expect(plano.novas[0].executorId).toBe(OUTRO_DE_FORA)
  })

  it('com a revisão dividida e tudo concluído, recusa', () => {
    const toda = jobSimples({ partes: dividida('rev', [REVISORA, REVISORA], true) })
    expect(planoDaRodada(toda, 'rev', 'tradutor')).toEqual({ ok: false, erro: MSG_ETAPA_JA_CONCLUIDA })
  })

  it('depois do pedido, a revisão original fica toda concluída e o status volta para a tradução', () => {
    const antes = jobSimples(revisaoEmTres())
    const depois = pedir(antes, 'rev', ['trd2', 'rev2'])
    expect(depois.find((e) => e.id === 'rev')?.partes.every((p) => p.concluida)).toBe(true)
    expect(depois.map((e) => e.id)).toEqual(['trd', 'rev', 'trd2', 'rev2', 'fin'])
    expect(status(depois)).toBe('TRD')
    // As etapas novas nascem sem divisão.
    expect(depois.find((e) => e.id === 'rev2')?.partes).toHaveLength(1)
    expect(depois.find((e) => e.id === 'trd2')?.partes).toHaveLength(1)
  })

  it('não vale para a editoração dividida (a T-81 não muda)', () => {
    const conf = { partes: dividida('conf', [REVISORA, REVISORA]) }
    expect(planoDaRodada(jobEdt(conf), 'conf', 'edt')).toEqual({ ok: false, erro: MSG_ETAPA_DIVIDIDA })
  })

  it('pedido repetido com a rodada viva é recusado', () => {
    const depois = pedir(jobSimples(revisaoEmTres()), 'rev', ['trd2', 'rev2'])
    expect(planoDaRodada(depois, 'rev', 'tradutor')).toEqual({ ok: false, erro: MSG_CORRECAO_JA_ABERTA })
  })
})

/** EDT concluída, CONF EDT aberta e FIN. */
const jobEdt = (conf: Opcoes = {}): EtapaDaFila[] => [
  etapa('edt', 'EDT', 1, { executor: EDITOR, feita: true }),
  etapa('conf', 'CONF EDT', 2, { executor: REVISORA, ...conf }),
  etapa('fin', 'FIN', 3),
]

describe('rodada de EDT (R4)', () => {
  it('cria EDT e CONF EDT de 2ª rodada, com as palavras em branco', () => {
    const plano = valor(planoDaRodada(jobEdt(), 'conf', 'edt'))
    expect(plano.novas.map((n) => [n.etapaCod, n.origem, n.rodada, n.executorId, n.palavras])).toEqual([
      ['EDT', 'rodada', 2, EDITOR, null],
      ['CONF EDT', 'rodada', 2, REVISORA, null],
    ])
    expect(plano.novas.some((n) => n.revisorFinaliza)).toBe(false)
    expect(plano.pedinte).toMatchObject({ etapaId: 'conf', comErros: true })
  })

  it('sem EDT anterior, a nova editoração fica sem executor', () => {
    const plano = valor(
      planoDaRodada(
        jobEdt().filter((e) => e.id !== 'edt'),
        'conf',
        'edt',
      ),
    )
    expect(plano.novas[0].executorId).toBeNull()
  })

  it('a FIN continua pendente e o status volta para EDT', () => {
    const depois = pedir(jobEdt(), 'conf', ['edt2', 'conf2'], 'edt')
    expect(status(depois)).toBe('EDT')
    expect(depois.find((e) => e.id === 'fin')?.partes[0].concluida).toBe(false)
  })

  it('só na conferência', () => {
    expect(planoDaRodada(jobEdt(), 'edt', 'edt')).toEqual({ ok: false, erro: MSG_SO_NA_CONFERENCIA })
  })

  it('conferência desmarcada com a editoração 2ª aberta: recusa com a mensagem da conferência', () => {
    const depois = pedir(jobEdt(), 'conf', ['edt2', 'conf2'], 'edt').map((e) =>
      e.id === 'conf' ? { ...e, partes: e.partes.map((p) => ({ ...p, concluida: false })) } : e,
    )
    expect(planoDaRodada(depois, 'conf', 'edt')).toEqual({ ok: false, erro: MSG_CONFERENCIA_JA_DEVOLVIDA })
  })
})

describe('botão "devolver para EDT" (T-81 R1, R2)', () => {
  type Contexto = Parameters<typeof podeDevolverParaEdt>[3]

  const DONO: Contexto = {
    pessoaId: REVISORA,
    perfil: 'executor',
    jobLiberado: false,
    jobCancelado: false,
    emStandBy: false,
  }
  const COORDENANDO: Contexto = { ...DONO, pessoaId: 'coordenadora', perfil: 'coordenacao' }

  const conferencia = (p: Partial<ParteDaFila> = {}, e: Partial<EtapaDaFila> = {}) =>
    etapa('conf', 'CONF EDT', 2, {
      partes: [parte('p-conf', { executorId: REVISORA, iniciada: true, ...p })],
      ...e,
    })

  const pode = (
    e: EtapaDaFila,
    contexto: Partial<Contexto> = {},
    linha: Partial<Pick<LinhaDaFila, 'situacao' | 'linhaPorArquivo'>> = {},
  ) =>
    podeDevolverParaEdt(
      e,
      e.partes[0],
      { situacao: 'em_andamento', linhaPorArquivo: false, ...linha },
      { ...DONO, ...contexto },
    )

  it('aparece para o dono e para a coordenação na lista dele', () => {
    expect(pode(conferencia())).toBe(true)
    expect(pode(conferencia(), COORDENANDO)).toBe(true)
  })

  it('só com o serviço em andamento', () => {
    for (const quem of [DONO, COORDENANDO]) {
      expect(pode(conferencia({ iniciada: false }), quem, { situacao: 'disponivel' })).toBe(false)
      expect(pode(conferencia({ pausada: true }), quem, { situacao: 'pausado' })).toBe(false)
      expect(pode(conferencia(), quem, { situacao: 'aguardando' })).toBe(false)
      expect(pode(conferencia({ concluida: true }), quem)).toBe(false)
    }
  })

  it('o executor não devolve parte que não iniciou ou que está pausada', () => {
    expect(pode(conferencia({ iniciada: false }))).toBe(false)
    expect(pode(conferencia({ pausada: true }))).toBe(false)
  })

  it('não aparece em linha por documento nem em etapa dividida', () => {
    expect(pode(conferencia(), {}, { linhaPorArquivo: true })).toBe(false)
    expect(pode(conferencia({}, { partes: dividida('conf', [REVISORA, REVISORA]) }))).toBe(false)
    expect(pode(conferencia({ arquivoIds: ['a1'] }))).toBe(false)
    expect(pode(conferencia({ parcialNumero: 1 }))).toBe(false)
  })

  it('só na conferência da editoração', () => {
    for (const etapaCod of ['REV', 'EDT', 'FIN']) {
      expect(pode(conferencia({}, { etapaCod }))).toBe(false)
    }
  })

  it('não aparece para outro executor, comercial, financeiro ou sem acesso', () => {
    expect(pode(conferencia(), { pessoaId: EDITOR })).toBe(false)
    expect(pode(conferencia(), { perfil: 'comercial' })).toBe(false)
    expect(pode(conferencia(), { perfil: 'financeiro' })).toBe(false)
    expect(pode(conferencia(), { perfil: null })).toBe(false)
    expect(pode(conferencia(), { pessoaId: null })).toBe(false)
    expect(pode(conferencia({ executorId: null }), COORDENANDO)).toBe(false)
  })

  it('não aparece em stand by, job liberado ou cancelado, nem em etapa removida', () => {
    for (const quem of [DONO, COORDENANDO]) {
      expect(pode(conferencia(), { ...quem, emStandBy: true })).toBe(false)
      expect(pode(conferencia(), { ...quem, jobLiberado: true })).toBe(false)
      expect(pode(conferencia(), { ...quem, jobCancelado: true })).toBe(false)
      expect(pode(conferencia({}, { removida: true }), quem)).toBe(false)
    }
  })
})

describe('textos de "devolver para EDT" (T-81 R3, R4)', () => {
  it('botão, dica, confirmação e o prazo de 5 segundos', () => {
    expect(BOTAO_DEVOLVER_PARA_EDT).toBe('Correções a fazer → devolver para EDT')
    expect(DICA_DEVOLVER_PARA_EDT).toBe('A conferência encontrou erros: volta para a editoração')
    expect(CONFIRMAR_DEVOLVER_PARA_EDT).toBe('Confirmar: devolver para EDT')
    expect(PRAZO_PARA_CONFIRMAR_MS).toBe(5000)
  })

  it('a mensagem leva o pedido e a rodada da nova editoração (2ª e depois 3ª)', () => {
    const um = valor(planoDaRodada(jobEdt(), 'conf', 'edt'))
    expect(mensagemDeDevolvido('1234', um.novas[0].rodada)).toBe('1234: devolvido para EDT (2ª rodada)')
    const depois = aplicar(jobEdt(), um, ['edt2', 'conf2'])
    const dois = valor(planoDaRodada(depois, 'conf2', 'edt'))
    expect(mensagemDeDevolvido('1234', dois.novas[0].rodada)).toBe('1234: devolvido para EDT (3ª rodada)')
  })
})

describe('desfazer correção (R5)', () => {
  const comCorrecao = () => pedir(jobSimples(), 'rev', ['trd2', 'rev2'])
  const pode = (etapas: EtapaDaFila[], id: string, contexto: Partial<ContextoDaCorrecao> = {}) =>
    podeDesfazerCorrecao(etapas, id, { ...COORDENACAO, ...contexto })

  it('o botão fica na tradução de correção e na editoração de 2ª rodada', () => {
    expect(pode(comCorrecao(), 'trd2')).toBe(true)
    expect(pode(pedir(jobEdt(), 'conf', ['edt2', 'conf2'], 'edt'), 'edt2')).toBe(true)
    for (const id of ['trd', 'rev', 'rev2', 'fin']) expect(pode(comCorrecao(), id)).toBe(false)
  })

  it('EDT criada à mão (rodada 1) não tem botão', () => {
    expect(pode(jobEdt(), 'edt')).toBe(false)
    expect(planoDeDesfazer(jobEdt(), 'edt')).toEqual({ ok: false, erro: MSG_NAO_E_CORRECAO })
  })

  it('pode em stand by; não em job liberado ou cancelado nem por outro perfil', () => {
    expect(pode(comCorrecao(), 'trd2', { emStandBy: true })).toBe(true)
    expect(pode(comCorrecao(), 'trd2', { jobLiberado: true })).toBe(false)
    expect(pode(comCorrecao(), 'trd2', { jobCancelado: true })).toBe(false)
    for (const perfil of ['comercial', 'financeiro', 'executor', null] as const) {
      expect(pode(comCorrecao(), 'trd2', { perfil })).toBe(false)
    }
  })

  it('não aparece com a etapa concluída, dividida ou já removida', () => {
    const mudar = (o: Partial<EtapaDaFila>) => comCorrecao().map((e) => (e.id === 'trd2' ? { ...e, ...o } : e))
    expect(pode(mudar({ partes: [parte('x', { concluida: true })] }), 'trd2')).toBe(false)
    expect(pode(mudar({ partes: dividida('trd2', [TRADUTORA, TRADUTORA]) }), 'trd2')).toBe(false)
    expect(planoDeDesfazer(mudar({ partes: dividida('trd2', [TRADUTORA, TRADUTORA]) }), 'trd2')).toEqual({
      ok: false,
      erro: MSG_ETAPA_DIVIDIDA,
    })
    expect(pode(mudar({ removida: true }), 'trd2')).toBe(false)
    expect(planoDeDesfazer(mudar({ removida: true }), 'trd2')).toEqual({ ok: false, erro: MSG_ETAPA_NAO_ENCONTRADA })
  })

  it('tira o par, reabre a revisão, devolve a caixa e o status volta para REV', () => {
    const etapas = comCorrecao()
    const plano = valor(planoDeDesfazer(etapas, 'trd2'))
    expect(plano).toEqual({
      removidas: ['trd2', 'rev2'],
      pedinte: { etapaId: 'rev', partesAReabrir: ['p-rev'], comErros: false, revisorFinaliza: true },
    })
    const depois = aplicarDesfazer(etapas, plano)
    expect(status(depois)).toBe('REV')
    // Dá para pedir de novo.
    expect(podePedirCorrecaoAoTradutor(depois, 'rev', PESSOAS, COORDENACAO)).toBe(true)
  })

  it('sem a caixa na nova revisão, a original continua sem', () => {
    const etapas = pedir(jobSimples({ revisorFinaliza: false }), 'rev', ['trd2', 'rev2'])
    expect(valor(planoDeDesfazer(etapas, 'trd2')).pedinte.revisorFinaliza).toBe(false)
  })

  it('rodada de EDT: devolve a conferência', () => {
    const etapas = pedir(jobEdt(), 'conf', ['edt2', 'conf2'], 'edt')
    const depois = aplicarDesfazer(etapas, valor(planoDeDesfazer(etapas, 'edt2')))
    expect(status(depois)).toBe('CONF EDT')
  })

  it('recusa quando o par já tem trabalho concluído', () => {
    const etapas = comCorrecao().map((e) =>
      e.id === 'rev2' ? { ...e, partes: e.partes.map((p) => ({ ...p, concluida: true })) } : e,
    )
    expect(planoDeDesfazer(etapas, 'trd2')).toEqual({ ok: false, erro: MSG_CORRECAO_COM_CONCLUSAO })
  })

  it('recusa quando uma parte da rodada já foi paga ao fornecedor (T-198)', () => {
    const etapas = comCorrecao()
    const parteDaRodada = etapas.find((e) => e.id === 'trd2')!.partes[0].id
    expect(planoDeDesfazer(etapas, 'trd2', new Set([parteDaRodada]))).toEqual({ ok: false, erro: MSG_CORRECAO_PAGA })
    expect(planoDeDesfazer(etapas, 'trd2', new Set(['outra'])).ok).toBe(true)
    const sql = readFileSync(
      resolve(__dirname, '../../../supabase/migrations/20261230210000_pagamento_adiantado_a_tradutor.sql'),
      'utf8',
    )
    expect(sql).toContain(MSG_CORRECAO_PAGA)
  })

  it('com duas rodadas, desfaz só a segunda; a primeira só depois', () => {
    const duas = pedir(comCorrecao(), 'rev2', ['trd3', 'rev3'])
    expect(planoDeDesfazer(duas, 'trd2')).toEqual({ ok: false, erro: MSG_HA_CORRECAO_MAIS_NOVA })
    const plano = valor(planoDeDesfazer(duas, 'trd3'))
    expect(plano.removidas).toEqual(['trd3', 'rev3'])
    expect(plano.pedinte.etapaId).toBe('rev2')
    const uma = aplicarDesfazer(duas, plano)
    expect(valor(planoDeDesfazer(uma, 'trd2')).removidas).toEqual(['trd2', 'rev2'])
  })

  it('não solta a rodada mais nova, nem com a 2ª revisão desmarcada', () => {
    // A segunda correção é pedida na 2ª revisão antes de a primeira ser entregue, e a 2ª revisão é desmarcada.
    const duas = pedir(comCorrecao(), 'rev2', ['trd3', 'rev3']).map((e) =>
      e.id === 'rev2' ? { ...e, partes: e.partes.map((p) => ({ ...p, concluida: false })) } : e,
    )
    expect(planoDeDesfazer(duas, 'trd2')).toEqual({ ok: false, erro: MSG_HA_CORRECAO_MAIS_NOVA })
    expect(valor(planoDeDesfazer(duas, 'trd3')).removidas).toEqual(['trd3', 'rev3'])
  })

  it('com uma rodada mais nova viva, o botão fica só nela', () => {
    const duas = pedir(comCorrecao(), 'rev2', ['trd3', 'rev3'])
    expect(pode(duas, 'trd2')).toBe(false)
    expect(pode(duas, 'trd3')).toBe(true)
    // Mesma condição da recusa do plano: o botão só some quando o clique seria recusado por isso.
    expect(planoDeDesfazer(duas, 'trd2').ok).toBe(false)
  })
})

describe('desfazer correção da revisão dividida (T-176, R2)', () => {
  const T0 = '2026-12-16T10:00:00Z'
  const ANTES = '2026-12-15T09:00:00Z'
  const REVISORA_2 = 'revisora-2'

  /** Revisão em três documentos: o 2º concluído ANTES do pedido; o pedido é de T0 e conclui os outros dois. */
  function comPedido(): (EtapaDaFila & { criadaEm?: string })[] {
    const partes = dividida('rev', [REVISORA, REVISORA_2, REVISORA]).map((p, k) =>
      k === 1 ? { ...p, concluida: true, concluidaEm: ANTES } : p,
    )
    const etapas = pedir(jobSimples({ partes, revisorFinaliza: true }), 'rev', ['trd2', 'rev2'])
    return etapas.map((e) => {
      if (e.id === 'trd2' || e.id === 'rev2') return { ...e, criadaEm: T0 }
      if (e.id !== 'rev') return e
      return { ...e, partes: e.partes.map((p) => (p.concluidaEm ? p : { ...p, concluidaEm: T0 })) }
    })
  }

  it('reabre só as partes que o pedido concluiu, não as que já estavam concluídas', () => {
    const etapas = comPedido()
    const plano = valor(planoDeDesfazer(etapas, 'trd2'))
    expect(plano.removidas).toEqual(['trd2', 'rev2'])
    expect(plano.pedinte).toEqual({
      etapaId: 'rev',
      partesAReabrir: ['p-rev-0', 'p-rev-2'],
      comErros: false,
      revisorFinaliza: true,
    })
    const depois = aplicarDesfazer(etapas, plano)
    expect(depois.find((e) => e.id === 'rev')?.partes.map((p) => p.concluida)).toEqual([false, true, false])
    // A caixa do revisor voltou: o status é "REV/FIN" (revisão com a finalização junto).
    expect(status(depois)).toBe('REV/FIN')
  })

  it('o botão aparece na tradução de correção e dá para pedir de novo depois', () => {
    const etapas = comPedido()
    expect(podeDesfazerCorrecao(etapas, 'trd2', COORDENACAO)).toBe(true)
    const depois = aplicarDesfazer(etapas, valor(planoDeDesfazer(etapas, 'trd2')))
    expect(podePedirCorrecaoAoTradutor(depois, 'rev', PESSOAS, COORDENACAO)).toBe(true)
  })

  it('sem as datas, nunca reabre às cegas', () => {
    const semData = comPedido().map((e) => ({ ...e, criadaEm: undefined }))
    expect(valor(planoDeDesfazer(semData, 'trd2')).pedinte.partesAReabrir).toEqual([])
  })

  it('com uma rodada mais nova ou trabalho concluído na correção, continua recusando', () => {
    const duas = pedir(comPedido(), 'rev2', ['trd3', 'rev3'])
    expect(planoDeDesfazer(duas, 'trd2')).toEqual({ ok: false, erro: MSG_HA_CORRECAO_MAIS_NOVA })
    const concluida = comPedido().map((e) =>
      e.id === 'rev2' ? { ...e, partes: e.partes.map((p) => ({ ...p, concluida: true })) } : e,
    )
    expect(planoDeDesfazer(concluida, 'trd2')).toEqual({ ok: false, erro: MSG_CORRECAO_COM_CONCLUSAO })
  })

  it('a correção que ficou dividida não se desfaz (como antes)', () => {
    const dividida2 = comPedido().map((e) =>
      e.id === 'trd2' ? { ...e, partes: dividida('trd2', [TRADUTORA, TRADUTORA]) } : e,
    )
    expect(planoDeDesfazer(dividida2, 'trd2')).toEqual({ ok: false, erro: MSG_ETAPA_DIVIDIDA })
  })
})

describe('botões da janela do job', () => {
  const botoes = (etapas: EtapaDaFila[], contexto: Partial<ContextoDaCorrecao> = {}) =>
    botoesDeCorrecao(etapas, PESSOAS, { ...COORDENACAO, ...contexto })

  it('só a revisão tem "Pedir"; só as etapas de correção têm "Desfazer"', () => {
    expect([...botoes(jobSimples())]).toEqual([['rev', { pedir: true, desfazer: false }]])
    const comCorrecao = pedir(jobSimples(), 'rev', ['trd2', 'rev2'])
    // A 2ª revisão também pode pedir de novo; a original (concluída com erros) não.
    expect([...botoes(comCorrecao)]).toEqual([
      ['trd2', { pedir: false, desfazer: true }],
      ['rev2', { pedir: true, desfazer: false }],
    ])
  })

  it('sem botão para tradutor da equipe, outro perfil ou job fechado', () => {
    expect(botoes(jobSimples({}, { executor: REVISORA })).size).toBe(0)
    expect(botoes(jobSimples(), { perfil: 'comercial' }).size).toBe(0)
    expect(botoes(jobSimples(), { jobLiberado: true }).size).toBe(0)
    expect(botoes(jobSimples(), { emStandBy: true }).size).toBe(0)
  })

  it('revisão dividida: "Pedir" aparece na revisão', () => {
    const etapas = jobSimples({ partes: dividida('rev', [REVISORA, REVISORA]) })
    expect([...botoes(etapas)]).toEqual([['rev', { pedir: true, desfazer: false }]])
  })

  it('stand by: não pede, mas desfaz', () => {
    const comCorrecao = pedir(jobSimples(), 'rev', ['trd2', 'rev2'])
    expect([...botoes(comCorrecao, { emStandBy: true }).keys()]).toEqual(['trd2'])
  })
})
