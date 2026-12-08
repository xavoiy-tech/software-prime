import { describe, expect, it } from 'vitest'
import type { EtapaDaFila, ItemDaFila, JobParaFila, ParteDaFila } from './fila'
import {
  acoesDaParte,
  arquivosParaContar,
  type ContextoDaAcao,
  conferirPalavrasDaConclusao,
  divisaoParaIniciar,
  MSG_ARQUIVOS_DA_PARTE,
  MSG_JA_DIVIDIDA,
  MSG_PALAVRAS_POR_ARQUIVO,
  MSG_SEM_POR_ARQUIVO,
  MSG_SO_TOTAL,
  MSG_TOTAL_DIFERENTE,
  MSG_TOTAL_OBRIGATORIO,
  MSG_TOTAL_POSITIVO,
  PERFIS_DO_TRABALHO,
  palavrasDaPreparacao,
  proximasDepoisDeConcluir,
} from './trabalho'

// ---------------------------------------------------------------------------
// Construtores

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

const arq = (id: string, palavras: number | null = null) => ({ id, nome: `${id}.pdf`, paginas: 1, palavras })
const item = (o: Partial<ItemDaFila> = {}): ItemDaFila => ({
  id: 'i1',
  arquivos: [],
  parciais: [],
  imagens: null,
  ...o,
})
const tres = [arq('a1', 100), arq('a2', 200), arq('a3', 300)]

const job = (etapas: EtapaDaFila[], o: Partial<JobParaFila> = {}): JobParaFila => ({
  id: 'j1',
  prazo: null,
  prazoHora: null,
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  etapas,
  itens: [item({ arquivos: tres })],
  ...o,
})

const congelar = <T>(x: T): T => {
  if (x && typeof x === 'object') {
    for (const v of Object.values(x)) congelar(v)
    Object.freeze(x)
  }
  return x
}

// ---------------------------------------------------------------------------
// Quem pode

describe('PERFIS_DO_TRABALHO', () => {
  it('executor em iniciar, pausar, retomar e concluir; prioridade só a coordenação; leitura para todos', () => {
    expect(PERFIS_DO_TRABALHO.iniciar_parte).toEqual(['coordenacao', 'executor'])
    expect(PERFIS_DO_TRABALHO.retomar_parte).toEqual(['coordenacao', 'executor'])
    expect(PERFIS_DO_TRABALHO.concluir_parte).toEqual(['coordenacao', 'executor'])
    expect(PERFIS_DO_TRABALHO.pausar_parte).toEqual(['coordenacao', 'executor'])
    expect(PERFIS_DO_TRABALHO.priorizar_parte).toEqual(['coordenacao'])
    expect(PERFIS_DO_TRABALHO.tirar_prioridade).toEqual(['coordenacao'])
    expect(PERFIS_DO_TRABALHO.devolver_para_edt).toEqual(['coordenacao', 'executor'])
    expect(PERFIS_DO_TRABALHO.minhas_tarefas).toEqual(['coordenacao', 'comercial', 'financeiro', 'executor'])
    expect(PERFIS_DO_TRABALHO.meu_historico).toEqual(['coordenacao', 'comercial', 'financeiro', 'executor'])
  })
})

describe('acoesDaParte', () => {
  const ctx = (o: Partial<ContextoDaAcao> = {}): ContextoDaAcao => ({
    pessoaId: 'eu',
    perfil: 'executor',
    jobLiberado: false,
    jobCancelado: false,
    emStandBy: false,
    etapaRemovida: false,
    ...o,
  })
  const coord = (o: Partial<ContextoDaAcao> = {}) => ctx({ pessoaId: 'coord', perfil: 'coordenacao', ...o })
  const nova = parte({ executorId: 'eu' })
  const iniciada = parte({ executorId: 'eu', iniciada: true })
  const pausada = parte({ executorId: 'eu', iniciada: true, pausada: true })
  const concluida = parte({ executorId: 'eu', iniciada: true, concluida: true })
  const priorizada = parte({ executorId: 'eu', priorizadaEm: '2026-12-06T10:00:00Z' })
  const lista = (a: ReturnType<typeof acoesDaParte>) =>
    Object.entries(a)
      .filter(([, v]) => v)
      .map(([k]) => k)

  const casos: [string, ParteDaFila, ContextoDaAcao, string[]][] = [
    ['executor dono, parte nova', nova, ctx(), ['iniciar']],
    ['executor dono, iniciada', iniciada, ctx(), ['pausar', 'concluir']],
    ['executor dono, pausada', pausada, ctx(), ['retomar']],
    ['executor dono, concluída', concluida, ctx(), []],
    ['executor dono, priorizada', priorizada, ctx(), ['iniciar']],
    ['executor de outra parte', parte({ executorId: 'outro', iniciada: true }), ctx(), []],
    ['executor, parte sem executor', parte(), ctx(), []],
    ['coordenação, parte nova', nova, coord(), ['iniciar', 'priorizar', 'concluir']],
    ['coordenação, iniciada', iniciada, coord(), ['pausar', 'priorizar', 'concluir']],
    ['coordenação, pausada', pausada, coord(), ['retomar', 'priorizar', 'concluir']],
    ['coordenação, priorizada', priorizada, coord(), ['iniciar', 'tirarPrioridade', 'concluir']],
    ['coordenação, parte sem executor', parte(), coord(), []],
    ['coordenação, sem executor e priorizada', parte({ priorizadaEm: 'x' }), coord(), ['tirarPrioridade']],
    ['coordenação, concluída', concluida, coord(), []],
    ['job liberado', iniciada, coord({ jobLiberado: true }), []],
    ['job cancelado', iniciada, ctx({ jobCancelado: true }), []],
    ['etapa removida', iniciada, coord({ etapaRemovida: true }), []],
    ['stand by: executor não faz nada', iniciada, ctx({ emStandBy: true }), []],
    ['stand by: executor não retoma', pausada, ctx({ emStandBy: true }), []],
    ['executor, parte iniciada sem executor', parte({ iniciada: true }), ctx(), []],
    ['executor dono, job liberado', iniciada, ctx({ jobLiberado: true }), []],
    ['executor dono, etapa removida', iniciada, ctx({ etapaRemovida: true }), []],
    ['comercial, parte iniciada', iniciada, ctx({ perfil: 'comercial' }), []],
    ['financeiro, parte iniciada', iniciada, ctx({ perfil: 'financeiro' }), []],
    ['stand by: coordenação pausa e prioriza', iniciada, coord({ emStandBy: true }), ['pausar', 'priorizar']],
    ['stand by: coordenação tira prioridade', priorizada, coord({ emStandBy: true }), ['tirarPrioridade']],
    ['comercial, mesmo sendo o executor', nova, ctx({ perfil: 'comercial' }), []],
    ['financeiro', nova, ctx({ perfil: 'financeiro' }), []],
    ['sem pessoa atual (login desativado)', nova, ctx({ pessoaId: null }), []],
    ['sem perfil', nova, ctx({ perfil: null }), []],
  ]
  it.each(casos)('%s', (_nome, p, c, esperado) => {
    expect(lista(acoesDaParte(p, c))).toEqual(esperado)
  })
})

// ---------------------------------------------------------------------------
// Palavras

describe('arquivosParaContar', () => {
  const it3 = item({ arquivos: tres })
  it('parte com 2 arquivos: os 2 na ordem do item, não na de gravação', () => {
    const p = parte({ arquivoIds: ['a3', 'a1'] })
    const e = etapa({ partes: [p, parte({ arquivoIds: ['a2'], numero: 2 })] })
    expect(arquivosParaContar(e, p, it3)).toEqual(['a1', 'a3'])
  })
  it('parte sem divisão de item com 3 arquivos: os 3', () => {
    const e = etapa()
    expect(arquivosParaContar(e, e.partes[0], it3)).toEqual(['a1', 'a2', 'a3'])
  })
  it('parcial (com arquivoIds vindo da parcial): nenhum', () => {
    const p = parte({ parcialNumero: 1, arquivoIds: ['a1'] })
    expect(arquivosParaContar(etapa({ partes: [p] }), p, it3)).toEqual([])
  })
  it('item sem arquivos: nenhum', () => {
    const e = etapa()
    expect(arquivosParaContar(e, e.partes[0], item())).toEqual([])
  })
  it('parte sem arquivos de etapa dividida: só o total', () => {
    const p = parte({ numero: 2 })
    expect(arquivosParaContar(etapa({ partes: [parte(), p] }), p, it3)).toEqual([])
  })
})

describe('conferirPalavrasDaConclusao', () => {
  const exige = (porArquivo: { arquivoId: string; palavras: number }[] | null, palavras: number | null = null) =>
    conferirPalavrasDaConclusao({ exigePalavras: true, arquivos: ['a1', 'a2'], palavras, porArquivo })
  const certo = [
    { arquivoId: 'a2', palavras: 20 },
    { arquivoId: 'a1', palavras: 10 },
  ]

  it('etapa que exige: tudo certo → total = soma, na ordem do item', () => {
    expect(exige(certo)).toEqual({
      ok: true,
      valor: {
        palavras: 30,
        porArquivo: [
          { arquivoId: 'a1', palavras: 10 },
          { arquivoId: 'a2', palavras: 20 },
        ],
      },
    })
    expect(exige(certo, 30).ok).toBe(true)
  })
  it.each([
    ['nada', null, null, MSG_PALAVRAS_POR_ARQUIVO],
    ['lista vazia', [], null, MSG_PALAVRAS_POR_ARQUIVO],
    ['faltando um arquivo', [{ arquivoId: 'a1', palavras: 10 }], null, MSG_ARQUIVOS_DA_PARTE],
    ['arquivo a mais', [...certo, { arquivoId: 'a3', palavras: 1 }], null, MSG_ARQUIVOS_DA_PARTE],
    [
      'repetido',
      [
        { arquivoId: 'a1', palavras: 10 },
        { arquivoId: 'a1', palavras: 10 },
      ],
      null,
      MSG_ARQUIVOS_DA_PARTE,
    ],
    ['zero', [{ ...certo[0], palavras: 0 }, certo[1]], null, MSG_PALAVRAS_POR_ARQUIVO],
    ['negativo', [{ ...certo[0], palavras: -5 }, certo[1]], null, MSG_PALAVRAS_POR_ARQUIVO],
    ['decimal', [{ ...certo[0], palavras: 1.5 }, certo[1]], null, MSG_PALAVRAS_POR_ARQUIVO],
    ['total diferente da soma', certo, 31, MSG_TOTAL_DIFERENTE],
  ])('etapa que exige: %s → erro', (_n, porArquivo, palavras, msg) => {
    expect(exige(porArquivo, palavras)).toEqual({ ok: false, erro: msg })
  })
  it('etapa que exige, sem arquivos: total obrigatório e maior que zero', () => {
    const sem = (palavras: number | null, porArquivo: { arquivoId: string; palavras: number }[] | null = null) =>
      conferirPalavrasDaConclusao({ exigePalavras: true, arquivos: [], palavras, porArquivo })
    expect(sem(0)).toEqual({ ok: false, erro: MSG_TOTAL_OBRIGATORIO })
    expect(sem(null)).toEqual({ ok: false, erro: MSG_TOTAL_OBRIGATORIO })
    expect(sem(1)).toEqual({ ok: true, valor: { palavras: 1, porArquivo: null } })
    expect(sem(5, [{ arquivoId: 'a1', palavras: 5 }])).toEqual({ ok: false, erro: MSG_SO_TOTAL })
  })
  it('etapa que não exige: nada → nulo; total 0 → erro; por arquivo → erro', () => {
    const nao = (palavras: number | null, porArquivo: { arquivoId: string; palavras: number }[] | null = null) =>
      conferirPalavrasDaConclusao({ exigePalavras: false, arquivos: ['a1'], palavras, porArquivo })
    expect(nao(null)).toEqual({ ok: true, valor: { palavras: null, porArquivo: null } })
    expect(nao(1200)).toEqual({ ok: true, valor: { palavras: 1200, porArquivo: null } })
    expect(nao(0)).toEqual({ ok: false, erro: MSG_TOTAL_POSITIVO })
    expect(nao(2.5)).toEqual({ ok: false, erro: MSG_TOTAL_POSITIVO })
    expect(nao(null, [{ arquivoId: 'a1', palavras: 3 }])).toEqual({ ok: false, erro: MSG_SEM_POR_ARQUIVO })
  })
})

// ---------------------------------------------------------------------------
// Depois de concluir

describe('proximasDepoisDeConcluir', () => {
  it('parte 1 de 3 → faltam 2, sem próximas', () => {
    const p1 = parte({ executorId: 'x', iniciada: true })
    const trd = etapa({ partes: [p1, parte({ numero: 2 }), parte({ numero: 3 })] })
    const rev = etapa({ etapaCod: 'REV', ordem: 2 })
    expect(proximasDepoisDeConcluir(job([trd, rev]), p1.id)).toEqual({
      faltamPartes: 2,
      finConcluida: false,
      pronto: false,
      proximas: [],
    })
  })
  it('última parte da TRD → REV é a próxima', () => {
    const trd = etapa({ partes: [parte({ concluida: true }), parte({ numero: 2 })] })
    const rev = etapa({ etapaCod: 'REV', ordem: 2 })
    const r = proximasDepoisDeConcluir(job([trd, rev]), trd.partes[1].id)
    expect(r).toEqual({ faltamPartes: 0, finConcluida: false, pronto: false, proximas: [rev.id] })
  })
  it('REV com revisor que finaliza e FIN do mesmo grupo → FIN concluída e próximas depois dela', () => {
    const rev = etapa({ etapaCod: 'REV', revisorFinaliza: true })
    const fin = etapa({ etapaCod: 'FIN', ordem: 2 })
    const edt = etapa({ etapaCod: 'EDT', ordem: 3 })
    expect(proximasDepoisDeConcluir(job([rev, fin, edt]), rev.partes[0].id)).toEqual({
      faltamPartes: 0,
      finConcluida: true,
      pronto: false,
      proximas: [edt.id],
    })
  })
  it('TRD entre a REV e a FIN: a FIN não conclui', () => {
    const rev = etapa({ etapaCod: 'REV', revisorFinaliza: true })
    const trd = etapa({ etapaCod: 'TRD', ordem: 2 })
    const fin = etapa({ etapaCod: 'FIN', ordem: 3 })
    const r = proximasDepoisDeConcluir(job([rev, trd, fin]), rev.partes[0].id)
    expect(r.finConcluida).toBe(false)
    expect(r.proximas).toEqual([trd.id])
  })
  it('FIN de outro destino não é afetada', () => {
    const rev = etapa({ etapaCod: 'REV', revisorFinaliza: true, cadeia: 1 })
    const fin = etapa({ etapaCod: 'FIN', ordem: 2, destinoId: 'd2', cadeia: 2 })
    const r = proximasDepoisDeConcluir(job([rev, fin]), rev.partes[0].id)
    expect(r.finConcluida).toBe(false)
    expect(r.proximas).toEqual([fin.id])
  })
  it('última etapa → pronto, sem próximas; etapa removida ignorada', () => {
    const trd = etapa({ partes: [parte({ concluida: true })] })
    const rev = etapa({ etapaCod: 'REV', ordem: 2 })
    const removida = etapa({ etapaCod: 'FIN', ordem: 3, removida: true })
    expect(proximasDepoisDeConcluir(job([trd, rev, removida]), rev.partes[0].id)).toEqual({
      faltamPartes: 0,
      finConcluida: false,
      pronto: true,
      proximas: [],
    })
  })
  it('revisão em paralelo: TRD e REV atuais juntas', () => {
    const prep = etapa({ etapaCod: 'PR JUR', destinoId: null })
    const trd = etapa({ ordem: 2 })
    const rev = etapa({ etapaCod: 'REV', ordem: 3, revisaoParalela: true })
    const r = proximasDepoisDeConcluir(job([prep, trd, rev]), prep.partes[0].id)
    expect(r.proximas).toEqual([trd.id, rev.id])
  })
  it('job em US$ ou de valor zero não muda nada (não há valor na entrada) e a entrada não é alterada', () => {
    const trd = etapa()
    const rev = etapa({ etapaCod: 'REV', ordem: 2, revisorFinaliza: true })
    const fin = etapa({ etapaCod: 'FIN', ordem: 3 })
    const j = congelar(job([trd, rev, fin]))
    expect(proximasDepoisDeConcluir(j, trd.partes[0].id).proximas).toEqual([rev.id])
    expect(trd.partes[0].concluida).toBe(false)
  })
  it('parte inexistente: erro', () => {
    expect(() => proximasDepoisDeConcluir(job([etapa()]), 'nada')).toThrow('Parte não encontrada.')
  })
})

// ---------------------------------------------------------------------------
// Divisão ao iniciar

describe('palavrasDaPreparacao', () => {
  const exige = (cod: string) => cod === 'PR JUR'
  it('PR JUR sem divisão com 3 arquivos contados → mapa com os 3', () => {
    const prep = etapa({ etapaCod: 'PR JUR', destinoId: null })
    const trd = etapa({ ordem: 2 })
    const contagem = new Map([
      [
        prep.partes[0].id,
        new Map([
          ['a1', 11],
          ['a2', 22],
          ['a3', 33],
        ]),
      ],
    ])
    expect([...palavrasDaPreparacao(job([prep, trd]), contagem, trd.id, exige)]).toEqual([
      ['a1', 11],
      ['a2', 22],
      ['a3', 33],
    ])
  })
  it('dividida com todas as partes contadas → junta; com uma sem contagem → vazio', () => {
    const q1 = parte({ arquivoIds: ['a1'] })
    const q2 = parte({ arquivoIds: ['a2'], numero: 2 })
    const prep = etapa({ etapaCod: 'PR JUR', destinoId: null, partes: [q1, q2] })
    const trd = etapa({ ordem: 2 })
    const todas = new Map([
      [q1.id, new Map([['a1', 5]])],
      [q2.id, new Map([['a2', 7]])],
    ])
    expect(Object.fromEntries(palavrasDaPreparacao(job([prep, trd]), todas, trd.id, exige))).toEqual({ a1: 5, a2: 7 })
    const umaSo = new Map([[q1.id, new Map([['a1', 5]])]])
    expect(palavrasDaPreparacao(job([prep, trd]), umaSo, trd.id, exige).size).toBe(0)
  })
  it('preparação de outro item → vazio', () => {
    const prep = etapa({ etapaCod: 'PR JUR', destinoId: null, itemId: 'i2' })
    const trd = etapa({ ordem: 2 })
    const contagem = new Map([[prep.partes[0].id, new Map([['a1', 5]])]])
    expect(palavrasDaPreparacao(job([prep, trd]), contagem, trd.id, exige).size).toBe(0)
  })
})

describe('divisaoParaIniciar', () => {
  const comExecutor = () =>
    etapa({ partes: [parte({ executorId: 'eu', prazo: '2026-12-10', hora: '18:00', priorizadaEm: 'x' })] })
  it('3 arquivos → 3 entradas na ordem do item, com as palavras da preparação e, sem ela, as do arquivo', () => {
    const trd = comExecutor()
    const j = job([trd])
    expect(divisaoParaIniciar(j, j.itens[0], trd.partes[0].id, 'a2', new Map())).toEqual({
      ok: true,
      valor: [
        { arquivoId: 'a1', palavras: 100 },
        { arquivoId: 'a2', palavras: 200 },
        { arquivoId: 'a3', palavras: 300 },
      ],
    })
    const prep = new Map([
      ['a1', 15],
      ['a2', 25],
      ['a3', 35],
    ])
    const r = divisaoParaIniciar(j, j.itens[0], trd.partes[0].id, 'a2', prep)
    expect(r.ok && r.valor.map((x) => x.palavras)).toEqual([15, 25, 35])
  })
  it('preparação só com 2 arquivos → só esses 2', () => {
    const trd = comExecutor()
    const j = job([trd])
    const prep = new Map([
      ['a1', 15],
      ['a3', 35],
    ])
    const r = divisaoParaIniciar(j, j.itens[0], trd.partes[0].id, 'a3', prep)
    expect(r).toEqual({
      ok: true,
      valor: [
        { arquivoId: 'a1', palavras: 15 },
        { arquivoId: 'a3', palavras: 35 },
      ],
    })
    expect(divisaoParaIniciar(j, j.itens[0], trd.partes[0].id, 'a2', prep)).toEqual({
      ok: false,
      erro: 'O arquivo escolhido não está na divisão.',
    })
  })
  it('etapa já dividida, iniciada ou de parcial → erro', () => {
    const dividida = etapa({ partes: [parte({ arquivoIds: ['a1'] }), parte({ arquivoIds: ['a2'], numero: 2 })] })
    const iniciada = etapa({ partes: [parte({ executorId: 'eu', iniciada: true })] })
    const parcial = etapa({ partes: [parte({ parcialNumero: 1, arquivoIds: ['a1'] })] })
    for (const e of [dividida, iniciada, parcial]) {
      const j = job([e])
      expect(divisaoParaIniciar(j, j.itens[0], e.partes[0].id, 'a1', new Map())).toEqual({
        ok: false,
        erro: MSG_JA_DIVIDIDA,
      })
    }
  })
  it('correção sem palavras continua com 0 ao dividir (T-76 R6)', () => {
    const trd = etapa({ correcao: true, partes: [parte({ executorId: 'eu', palavras: 0 })] })
    const j = job([trd])
    const r = divisaoParaIniciar(j, j.itens[0], trd.partes[0].id, 'a1', new Map([['a1', 15]]))
    expect(r.ok && r.valor.map((x) => x.palavras)).toEqual([0])
  })
  it('arquivo fora → erro; item com menos de 2 arquivos → erro', () => {
    const trd = comExecutor()
    const j = job([trd])
    expect(divisaoParaIniciar(j, j.itens[0], trd.partes[0].id, 'zz', new Map()).ok).toBe(false)
    expect(divisaoParaIniciar(j, item({ arquivos: [arq('a1')] }), trd.partes[0].id, 'a1', new Map())).toEqual({
      ok: false,
      erro: 'Este serviço não tem arquivos para dividir.',
    })
  })
})
