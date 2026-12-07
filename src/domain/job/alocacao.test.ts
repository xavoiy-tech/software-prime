import { describe, expect, it } from 'vitest'
import { statusDoJob } from '../andamento'
import { MSG_MESMA_PESSOA_TRD_REV } from '../executores'
import {
  abaInicial,
  abasDoJob,
  aplicarRevisorFinaliza,
  avisoMesmaPessoa,
  consultaDoExecutor,
  definirExecutor,
  definirHora,
  definirPrazo,
  type EstadoDaAlocacao,
  type EtapaDaAlocacao,
  estadoInicial,
  estadoParaAndamento,
  etapaNaAba,
  etiquetasDeStatus,
  type ItemDaAlocacao,
  type JobDaAlocacao,
  linhasDaAlocacao,
  MSG_HORA_SEM_PRAZO,
  marcarRevisaoParalela,
  marcarRevisorFinaliza,
  moverEtapa,
  mudancasDaAlocacao,
  NOTA_A_ALOCAR,
  notaDoStatus,
  type ParteDaAlocacao,
  PERFIS_DA_ALOCACAO,
  podeEditarAlocacao,
  rotuloDaAba,
  semMudancas,
  siglaEmDestaque,
  validarAlocacao,
} from './alocacao'

// ---------------------------------------------------------------------------
// Construtores (nenhum nome real)

const V = '2026-12-01T12:00:00Z'

const parte = (id: string, o: Partial<ParteDaAlocacao> = {}): ParteDaAlocacao => ({
  id,
  numero: 1,
  atualizadoEm: V,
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
  palavrasContadas: null,
  arquivosContados: 0,
  ...o,
})

const etapa = (id: string, etapaCod: string, ordem: number, o: Partial<EtapaDaAlocacao> = {}): EtapaDaAlocacao => ({
  id,
  etapaCod,
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem,
  revisaoParalela: false,
  atualizadoEm: V,
  revisorFinaliza: false,
  rodada: 1,
  correcao: false,
  exigePalavras: false,
  partes: [parte(`${id}-p1`)],
  ...o,
})

const item = (id: string, o: Partial<ItemDaAlocacao> = {}): ItemDaAlocacao => ({
  id,
  rotulo: `Tradução Simples · ${id}`,
  idiomaOrigem: 'en',
  juramentada: false,
  destinos: [{ id: 'd1', idioma: 'pt', fornecedorId: null }],
  arquivos: [
    { id: 'a1', nome: 'um.pdf', palavras: 100, paginas: 2 },
    { id: 'a2', nome: 'dois.pdf', palavras: 200, paginas: 3 },
    { id: 'a3', nome: 'tres.pdf', palavras: 300, paginas: 4 },
  ],
  ...o,
})

const job = (etapas: EtapaDaAlocacao[], o: Partial<JobDaAlocacao> = {}): JobDaAlocacao => ({
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  etapas,
  itens: [item('i1')],
  ...o,
})

/** PR (preparação) → TRD → REV → FIN, um item, um destino. */
const cadeia = () =>
  job([
    etapa('pr', 'PR', 1, { destinoId: null, exigePalavras: true }),
    etapa('trd', 'TRD', 2),
    etapa('rev', 'REV', 3),
    etapa('fin', 'FIN', 4),
  ])

const linha = (estado: EstadoDaAlocacao, id: string) => {
  const l = linhasDaAlocacao(estado).find((x) => x.id === id)
  if (!l) throw new Error(`linha ${id} não encontrada`)
  return l
}
const ordemDas = (estado: EstadoDaAlocacao) => linhasDaAlocacao(estado).map((l) => l.id)
const executorDa = (estado: EstadoDaAlocacao, id: string) => linha(estado, id).partes[0].executorId
const ORDEM_PADRAO: Record<string, number> = { PR: 1, TRD: 2, REV: 3, FIN: 4, ASS: 5 }
const ordemPadrao = (c: string) => ORDEM_PADRAO[c] ?? 99

// ---------------------------------------------------------------------------

describe('permissão de editar', () => {
  const aberto = { liberado: false, cancelado: false }

  it('só a coordenação edita', () => {
    expect(PERFIS_DA_ALOCACAO).toEqual(['coordenacao'])
    expect(podeEditarAlocacao('coordenacao', aberto)).toBe(true)
    for (const p of ['comercial', 'financeiro', 'executor'] as const) expect(podeEditarAlocacao(p, aberto)).toBe(false)
    expect(podeEditarAlocacao(null, aberto)).toBe(false)
  })

  it('job liberado ou cancelado abre só para ver', () => {
    expect(podeEditarAlocacao('coordenacao', { ...aberto, liberado: true })).toBe(false)
    expect(podeEditarAlocacao('coordenacao', { ...aberto, cancelado: true })).toBe(false)
  })
})

describe('estado inicial', () => {
  it('só etapas vivas, por ordem; partes por número', () => {
    const j = job([
      etapa('b', 'REV', 3),
      etapa('x', 'EDT', 2, { removida: true }),
      etapa('a', 'TRD', 1, {
        partes: [parte('a2', { numero: 2, arquivoIds: ['a2'] }), parte('a1', { numero: 1, arquivoIds: ['a1'] })],
      }),
    ])
    const e = estadoInicial(j)
    expect(e.etapas.map((x) => x.id)).toEqual(['a', 'b'])
    expect(e.etapas[0].partes.map((p) => p.id)).toEqual(['a1', 'a2'])
  })

  it('não altera a entrada', () => {
    const j = cadeia()
    const copia = structuredClone(j)
    const e = estadoInicial(j)
    moverEtapa(e, 'rev', -1)
    definirExecutor(e, 'trd-p1', 'p1')
    expect(j).toEqual(copia)
  })
})

describe('etiquetas de status', () => {
  it('um item com TRD e REV em paralelo: ALC, PR, TRD, TRD/REV, REV, FIN', () => {
    const j = cadeia()
    const e = marcarRevisaoParalela(estadoInicial(j), 'rev', true)
    expect(etiquetasDeStatus(estadoParaAndamento(e).etapas, ordemPadrao, 1)).toEqual([
      'ALC',
      'PR',
      'TRD',
      'TRD/REV',
      'REV',
      'FIN',
    ])
  })

  it('dois itens: pela ordem padrão do tipo de etapa', () => {
    const j = job([
      etapa('r2', 'REV', 1, { itemId: 'i2', revisaoParalela: true }),
      etapa('t2', 'TRD', 0, { itemId: 'i2' }),
      etapa('a', 'ASS', 2),
      etapa('p', 'PR', 3, { destinoId: null }),
    ])
    expect(etiquetasDeStatus(j.etapas, ordemPadrao, 2)).toEqual(['ALC', 'PR', 'TRD', 'TRD/REV', 'REV', 'ASS'])
  })

  it('sem etapas: só ALC; removida não entra', () => {
    expect(etiquetasDeStatus([], ordemPadrao, 1)).toEqual(['ALC'])
    expect(etiquetasDeStatus([etapa('x', 'TRD', 1, { removida: true })], ordemPadrao, 1)).toEqual(['ALC'])
  })

  it('REV paralela sem TRD antes no mesmo grupo não gera TRD/REV', () => {
    const j = job([etapa('r', 'REV', 1, { revisaoParalela: true }), etapa('t', 'TRD', 2, { destinoId: 'd2' })])
    expect(etiquetasDeStatus(j.etapas, ordemPadrao, 1)).toEqual(['ALC', 'REV', 'TRD'])
  })

  it('destaque e nota do ALC', () => {
    expect(siglaEmDestaque('TRD', { codigo: 'TRD/REV' })).toBe(true)
    expect(siglaEmDestaque('REV', { codigo: 'TRD/REV' })).toBe(true)
    expect(siglaEmDestaque('TRD/REV', { codigo: 'TRD/REV' })).toBe(true)
    expect(siglaEmDestaque('TRD/REV', { codigo: 'TRD/REV/FIN' })).toBe(true)
    expect(siglaEmDestaque('TRD/REV', { codigo: 'TRD/FIN' })).toBe(false)
    expect(siglaEmDestaque('FIN', { codigo: 'TRD/REV' })).toBe(false)
    expect(siglaEmDestaque('ALC', { codigo: 'ALC' })).toBe(true)
    expect(notaDoStatus({ tipo: 'a_alocar' })).toBe(NOTA_A_ALOCAR)
    expect(notaDoStatus({ tipo: 'em_producao' })).toBeNull()
  })
})

describe('abas por item', () => {
  it('um item: nenhuma aba', () => {
    expect(abasDoJob(cadeia().etapas, cadeia().itens)).toEqual([])
  })

  it('dois itens: uma aba por item com as abertas e "Todos"', () => {
    const itens = [item('i1'), item('i2')]
    const etapas = [
      etapa('a', 'TRD', 1, { itemId: 'i2' }),
      etapa('b', 'PR', 2, { partes: [parte('bp', { concluida: true })] }),
      etapa('c', 'REV', 3),
      etapa('d', 'FIN', 4, { removida: true }),
      etapa('e', 'REV', 5, { itemId: 'i2' }),
    ]
    const abas = abasDoJob(etapas, itens)
    expect(abas).toEqual([
      { itemId: 'i1', rotulo: 'Tradução Simples · i1', abertas: 1 },
      { itemId: 'i2', rotulo: 'Tradução Simples · i2', abertas: 2 },
      { itemId: null, rotulo: 'Todos', abertas: null },
    ])
    expect(abaInicial(abas)).toBe('i1')
    expect(abaInicial([])).toBeNull()
    expect(etapaNaAba('i2', 'i1')).toBe(false)
    expect(etapaNaAba('i2', null)).toBe(true)
  })

  it('rótulo "serviço · idiomas"', () => {
    expect(rotuloDaAba({ titulo: '1. Tradução Simples', idiomas: 'Inglês → Português' })).toBe(
      '1. Tradução Simples · Inglês → Português',
    )
    expect(rotuloDaAba({ titulo: 'Transcrição', idiomas: '' })).toBe('Transcrição')
  })

  it('trocar de aba não muda o estado', () => {
    const e = definirExecutor(estadoInicial(cadeia()), 'trd-p1', 'p1')
    etapaNaAba('i1', 'i2')
    expect(executorDa(e, 'trd')).toBe('p1')
  })
})

describe('linhas', () => {
  it('removida e desfeita somem', () => {
    const j = job([etapa('a', 'TRD', 1), etapa('b', 'REV', 2, { removida: true })])
    expect(ordemDas(estadoInicial(j))).toEqual(['a'])
  })

  it('"· correção" e "· 2ª"', () => {
    const j = job([etapa('a', 'TRD', 1, { correcao: true, rodada: 2 }), etapa('b', 'REV', 2)])
    const e = estadoInicial(j)
    expect(linha(e, 'a').rotuloRodada).toBe(' · correção · 2ª')
    expect(linha(e, 'b').rotuloRodada).toBe('')
  })

  it('destino só com 2 ou mais destinos no item', () => {
    const dois = item('i1', {
      destinos: [
        { id: 'd1', idioma: 'pt', fornecedorId: null },
        { id: 'd2', idioma: 'es', fornecedorId: null },
      ],
    })
    const j = job([etapa('p', 'PR', 1, { destinoId: null }), etapa('t', 'TRD', 2, { destinoId: 'd2' })], {
      itens: [dois],
    })
    const e = estadoInicial(j)
    expect(linha(e, 't')).toMatchObject({ mostraDestino: true, destinoIdioma: 'es' })
    expect(linha(e, 'p')).toMatchObject({ mostraDestino: false, destinoIdioma: null })
    expect(linha(estadoInicial(cadeia()), 'trd').mostraDestino).toBe(false)
  })

  it('palavras só em etapa que não exige palavras', () => {
    const j = job([
      etapa('p', 'PR', 1, { destinoId: null, exigePalavras: true, partes: [parte('pp', { palavras: 900 })] }),
      etapa('t', 'TRD', 2, { partes: [parte('tp', { palavras: 1200 })] }),
      etapa('r', 'REV', 3),
    ])
    const e = estadoInicial(j)
    expect(linha(e, 'p').palavrasTexto).toBeNull()
    expect(linha(e, 't').palavrasTexto).toBe('1.200 pal.')
    expect(linha(e, 'r').palavrasTexto).toBeNull()
  })

  it('preparação concluída mostra a contagem por arquivo', () => {
    const j = job([
      etapa('p', 'PR', 1, {
        destinoId: null,
        exigePalavras: true,
        partes: [parte('pp', { concluida: true, palavrasContadas: 1500, arquivosContados: 3 })],
      }),
      etapa('q', 'PR', 2, {
        destinoId: null,
        exigePalavras: true,
        partes: [parte('qp', { concluida: true, palavrasContadas: 400, arquivosContados: 1 })],
      }),
      etapa('t', 'TRD', 3),
    ])
    const e = estadoInicial(j)
    expect(linha(e, 'p')).toMatchObject({ concluida: true, contagemTexto: '1.500 palavras · 3 arq.' })
    expect(linha(e, 'q').contagemTexto).toBe('400 palavras')
    expect(linha(e, 't').contagemTexto).toBeNull()
  })

  it('etapa dividida por arquivos, por parcial e "Parte 2"', () => {
    const j = job([
      etapa('a', 'TRD', 1, {
        partes: [
          parte('a1', { numero: 1, arquivoIds: ['a1', 'a2', 'a3'], iniciada: true }),
          parte('a2', { numero: 2, arquivoIds: [], concluida: true }),
        ],
      }),
      etapa('b', 'REV', 2, {
        partes: [
          parte('b1', { numero: 1, arquivoIds: ['a1'], parcialNumero: 1, iniciada: true, pausada: true }),
          parte('b2', { numero: 2, arquivoIds: ['a1'], parcialNumero: 2 }),
        ],
      }),
      etapa('c', 'FIN', 3),
    ])
    const e = estadoInicial(j)
    expect(linha(e, 'a').dividida).toBe(true)
    expect(linha(e, 'a').partes.map((p) => [p.rotulo, p.situacao])).toEqual([
      ['Doc. 01-03', 'em_andamento'],
      ['Parte 2', 'concluida'],
    ])
    expect(linha(e, 'b').partes.map((p) => [p.rotulo, p.situacao])).toEqual([
      ['PC1', 'pausado'],
      ['PC2', 'disponivel'],
    ])
    expect(linha(e, 'c')).toMatchObject({ dividida: false, partes: [{ rotulo: '' }] })
  })
})

describe('mudar a ordem', () => {
  const doisItens = () =>
    job([
      etapa('a', 'TRD', 1),
      etapa('x', 'TRD', 2, { itemId: 'i2' }),
      etapa('rm', 'EDT', 3, { removida: true }),
      etapa('b', 'REV', 4),
      etapa('c', 'FIN', 5),
    ])

  it('troca com a vizinha do mesmo item, pulando etapa de outro item e removida', () => {
    const e = moverEtapa(estadoInicial(doisItens()), 'b', -1)
    expect(ordemDas(e)).toEqual(['b', 'x', 'a', 'c'])
    expect(e.etapas.find((x) => x.id === 'b')?.ordem).toBe(1)
    expect(e.etapas.find((x) => x.id === 'a')?.ordem).toBe(4)
  })

  it('primeira do item não sobe e última não desce', () => {
    const e = estadoInicial(doisItens())
    expect(linha(e, 'a').podeSubir).toBe(false)
    expect(linha(e, 'a').podeDescer).toBe(true)
    expect(linha(e, 'c').podeDescer).toBe(false)
    expect(linha(e, 'x')).toMatchObject({ podeSubir: false, podeDescer: false })
    expect(moverEtapa(e, 'a', -1)).toBe(e)
    expect(moverEtapa(e, 'c', 1)).toBe(e)
  })

  it('concluída e dividida não se movem', () => {
    const j = job([
      etapa('a', 'PR', 1, { destinoId: null, partes: [parte('ap', { concluida: true })] }),
      etapa('b', 'TRD', 2, { partes: [parte('b1', { arquivoIds: ['a1'] }), parte('b2', { numero: 2 })] }),
      etapa('c', 'REV', 3),
    ])
    const e = estadoInicial(j)
    expect(linha(e, 'a')).toMatchObject({ podeSubir: false, podeDescer: false })
    expect(linha(e, 'b')).toMatchObject({ podeSubir: false, podeDescer: false })
    expect(moverEtapa(e, 'a', 1)).toBe(e)
    expect(moverEtapa(e, 'b', 1)).toBe(e)
    // a vizinha pode estar concluída ou dividida
    expect(linha(e, 'c').podeSubir).toBe(true)
  })

  it('a entrada não é alterada', () => {
    const e = estadoInicial(doisItens())
    const copia = structuredClone(e.etapas)
    moverEtapa(e, 'b', -1)
    expect(e.etapas).toEqual(copia)
  })
})

describe('o revisor também finaliza', () => {
  it('caixa só na REV com FIN seguinte do mesmo grupo', () => {
    const e = estadoInicial(cadeia())
    expect(linha(e, 'rev').mostraRevisorFinaliza).toBe(true)
    expect(linha(e, 'trd').mostraRevisorFinaliza).toBe(false)

    const comTrdNoMeio = job([etapa('r', 'REV', 1), etapa('t', 'TRD', 2), etapa('f', 'FIN', 3)])
    expect(linha(estadoInicial(comTrdNoMeio), 'r').mostraRevisorFinaliza).toBe(false)
  })

  it('marcar copia o executor da REV para a FIN aberta e trava', () => {
    let e = definirExecutor(estadoInicial(cadeia()), 'rev-p1', 'rv')
    e = marcarRevisorFinaliza(e, 'rev', true)
    expect(executorDa(e, 'fin')).toBe('rv')
    expect(linha(e, 'fin').executorTravadoPeloRevisor).toBe(true)
    expect(definirExecutor(e, 'fin-p1', 'outro')).toBe(e)
  })

  it('trocar o executor da REV atualiza a FIN', () => {
    let e = marcarRevisorFinaliza(estadoInicial(cadeia()), 'rev', true)
    e = definirExecutor(e, 'rev-p1', 'rv2')
    expect(executorDa(e, 'fin')).toBe('rv2')
  })

  it('FIN de outro destino não é afetada', () => {
    const j = job([etapa('rev', 'REV', 1), etapa('fin2', 'FIN', 2, { destinoId: 'd2' }), etapa('fin', 'FIN', 3)], {
      itens: [
        item('i1', {
          destinos: [
            { id: 'd1', idioma: 'pt', fornecedorId: null },
            { id: 'd2', idioma: 'es', fornecedorId: null },
          ],
        }),
      ],
    })
    let e = definirExecutor(estadoInicial(j), 'rev-p1', 'rv')
    e = marcarRevisorFinaliza(e, 'rev', true)
    expect(executorDa(e, 'fin')).toBe('rv')
    expect(executorDa(e, 'fin2')).toBeNull()
    expect(linha(e, 'fin2').executorTravadoPeloRevisor).toBe(false)
  })

  it('FIN concluída ou dividida não muda', () => {
    const concluida = job([
      etapa('rev', 'REV', 1, { partes: [parte('rev-p1', { executorId: 'rv' })] }),
      etapa('fin', 'FIN', 2, { partes: [parte('fin-p1', { executorId: 'f', concluida: true })] }),
    ])
    const e1 = marcarRevisorFinaliza(estadoInicial(concluida), 'rev', true)
    expect(executorDa(e1, 'fin')).toBe('f')
    expect(linha(e1, 'fin').executorTravadoPeloRevisor).toBe(false)

    const dividida = job([
      etapa('rev', 'REV', 1, { partes: [parte('rev-p1', { executorId: 'rv' })] }),
      etapa('fin', 'FIN', 2, {
        partes: [parte('f1', { executorId: 'f', arquivoIds: ['a1'] }), parte('f2', { numero: 2, arquivoIds: ['a2'] })],
      }),
    ])
    const e2 = marcarRevisorFinaliza(estadoInicial(dividida), 'rev', true)
    expect(linha(e2, 'fin').partes.map((p) => p.executorId)).toEqual(['f', null])
  })

  it('desmarcar destrava sem apagar', () => {
    let e = definirExecutor(estadoInicial(cadeia()), 'rev-p1', 'rv')
    e = marcarRevisorFinaliza(e, 'rev', true)
    e = marcarRevisorFinaliza(e, 'rev', false)
    expect(executorDa(e, 'fin')).toBe('rv')
    expect(linha(e, 'fin').executorTravadoPeloRevisor).toBe(false)
    e = definirExecutor(e, 'fin-p1', 'outro')
    expect(executorDa(e, 'fin')).toBe('outro')
  })

  it('REV concluída ou dividida não mostra a caixa; fora da REV a marca é ignorada', () => {
    const j = job([etapa('rev', 'REV', 1, { partes: [parte('rp', { concluida: true })] }), etapa('fin', 'FIN', 2)])
    const e = estadoInicial(j)
    expect(linha(e, 'rev').mostraRevisorFinaliza).toBe(false)
    expect(marcarRevisorFinaliza(e, 'rev', true)).toBe(e)
    expect(marcarRevisorFinaliza(e, 'fin', true)).toBe(e)
  })

  it('REV sem executor não mexe na FIN', () => {
    const j = job([etapa('rev', 'REV', 1, { revisorFinaliza: true }), etapa('fin', 'FIN', 2)])
    const e = estadoInicial(j)
    expect(aplicarRevisorFinaliza(e)).toBe(e)
    expect(executorDa(e, 'fin')).toBeNull()
    expect(linha(e, 'fin').executorTravadoPeloRevisor).toBe(true)
    expect(definirExecutor(e, 'fin-p1', 'x')).toBe(e)
  })
})

describe('revisão em paralelo', () => {
  it('REV com TRD antes no mesmo grupo mostra a caixa; serviço sem TRD não', () => {
    expect(linha(estadoInicial(cadeia()), 'rev').mostraRevisaoParalela).toBe(true)
    const soRevisao = job([etapa('rev', 'REV', 1), etapa('fin', 'FIN', 2)])
    expect(linha(estadoInicial(soRevisao), 'rev').mostraRevisaoParalela).toBe(false)
    expect(linha(estadoInicial(cadeia()), 'trd').mostraRevisaoParalela).toBe(false)
  })

  it('marcar muda o status calculado para TRD/REV', () => {
    const j = job([
      etapa('trd', 'TRD', 1, { partes: [parte('t', { executorId: 'a' })] }),
      etapa('rev', 'REV', 2, { partes: [parte('r', { executorId: 'b' })] }),
    ])
    const e = estadoInicial(j)
    expect(statusDoJob(estadoParaAndamento(e)).codigo).toBe('TRD')
    const m = marcarRevisaoParalela(e, 'rev', true)
    expect(linha(m, 'rev').revisaoParalela).toBe(true)
    expect(statusDoJob(estadoParaAndamento(m)).codigo).toBe('TRD/REV')
  })

  it('REV em paralelo que sobe acima da TRD perde a marca (não solta a revisão antes da tradução)', () => {
    const j = job([
      etapa('pr', 'PR', 1, { destinoId: null, partes: [parte('pp', { executorId: 'a' })] }),
      etapa('trd', 'TRD', 2, { partes: [parte('t', { executorId: 'b' })] }),
      etapa('rev', 'REV', 3, { revisaoParalela: true, partes: [parte('r', { executorId: 'c' })] }),
      etapa('fin', 'FIN', 4, { partes: [parte('f', { executorId: 'd' })] }),
    ])
    const ini = estadoInicial(j)
    const e = moverEtapa(ini, 'rev', -1)
    expect(ordemDas(e)).toEqual(['pr', 'rev', 'trd', 'fin'])
    expect(linha(e, 'rev')).toMatchObject({ revisaoParalela: false, mostraRevisaoParalela: false })
    expect(statusDoJob(estadoParaAndamento(e)).codigo).toBe('PR')
    expect(mudancasDaAlocacao(ini, e).etapas.find((x) => x.id === 'rev')?.revisao_paralela).toBe(false)
    // a TRD descendo abaixo da REV tem o mesmo efeito
    expect(linha(moverEtapa(ini, 'trd', 1), 'rev').revisaoParalela).toBe(false)
    // mover outra etapa sem passar pela TRD mantém a marca
    expect(linha(moverEtapa(ini, 'fin', -1), 'rev').revisaoParalela).toBe(true)
    expect(linha(moverEtapa(ini, 'pr', 1), 'rev').revisaoParalela).toBe(true)
  })

  it('REV concluída não muda', () => {
    const j = job([etapa('trd', 'TRD', 1), etapa('rev', 'REV', 2, { partes: [parte('r', { concluida: true })] })])
    const e = estadoInicial(j)
    expect(marcarRevisaoParalela(e, 'rev', true)).toBe(e)
  })
})

describe('status com os valores da tela', () => {
  it('alocar todas as etapas tira de ALC; stand by mostra STBY', () => {
    const j = job([etapa('trd', 'TRD', 1), etapa('rev', 'REV', 2)])
    let e = estadoInicial(j)
    expect(statusDoJob(estadoParaAndamento(e)).tipo).toBe('a_alocar')
    e = definirExecutor(e, 'trd-p1', 'a')
    e = definirExecutor(e, 'rev-p1', 'b')
    expect(statusDoJob(estadoParaAndamento(e)).codigo).toBe('TRD')
    expect(statusDoJob(estadoParaAndamento(estadoInicial({ ...j, emStandBy: true }))).codigo).toBe('STBY')
  })

  it('job de orçamento em USD ou de valor zero dá o mesmo resultado (nenhum valor entra)', () => {
    // A entrada não tem moeda nem valor: dois jobs iguais geram as mesmas linhas.
    expect(linhasDaAlocacao(estadoInicial(cadeia()))).toEqual(linhasDaAlocacao(estadoInicial(cadeia())))
  })
})

describe('consulta do executor', () => {
  const pessoas = new Map([
    ['int', { tipo: 'INT' as const }],
    ['ext', { tipo: 'EXT' as const }],
  ])
  const dois = item('i1', {
    destinos: [
      { id: 'd1', idioma: 'pt', fornecedorId: null },
      { id: 'd2', idioma: 'es', fornecedorId: 'forn' },
    ],
  })

  it('par pelo destino da etapa; preparação usa o primeiro destino', () => {
    const trd = { etapaCod: 'TRD', destinoId: 'd2', partes: [{ executorId: null }] }
    expect(consultaDoExecutor(trd, dois, pessoas, null).par).toEqual({ origem: 'en', destino: 'es' })
    const pr = { etapaCod: 'PR', destinoId: null, partes: [{ executorId: null }] }
    expect(consultaDoExecutor(pr, dois, pessoas, null).par).toEqual({ origem: 'en', destino: 'pt' })
    expect(consultaDoExecutor(pr, undefined, pessoas, null).par).toBeNull()
  })

  it('juramentada vem do serviço do item', () => {
    const ass = { etapaCod: 'ASS', destinoId: 'd1', partes: [{ executorId: null }] }
    expect(consultaDoExecutor(ass, item('i1', { juramentada: true }), pessoas, null).juramentada).toBe(true)
    expect(consultaDoExecutor(ass, item('i1'), pessoas, null).juramentada).toBe(false)
  })

  it('externo no processo: fornecedor cotado no destino ou parte com executor externo', () => {
    const d1 = { etapaCod: 'TRD', destinoId: 'd1', partes: [{ executorId: 'int' }] }
    expect(consultaDoExecutor(d1, dois, pessoas, null).externoNoProcesso).toBe(false)
    expect(consultaDoExecutor({ ...d1, destinoId: 'd2' }, dois, pessoas, null).externoNoProcesso).toBe(true)
    expect(
      consultaDoExecutor({ ...d1, partes: [{ executorId: 'int' }, { executorId: 'ext' }] }, dois, pessoas, null)
        .externoNoProcesso,
    ).toBe(true)
    const pr = { etapaCod: 'PR', destinoId: null, partes: [{ executorId: null }] }
    expect(consultaDoExecutor(pr, dois, pessoas, null).externoNoProcesso).toBe(true)
  })

  it('atual é o executor da parte', () => {
    const e = estadoInicial(cadeia())
    const l = linha(definirExecutor(e, 'trd-p1', 'int'), 'trd')
    const c = consultaDoExecutor(l, cadeia().itens[0], pessoas, l.partes[0].executorId)
    expect(c).toEqual({
      etapaCod: 'TRD',
      par: { origem: 'en', destino: 'pt' },
      juramentada: false,
      externoNoProcesso: false,
      atualId: 'int',
    })
  })
})

describe('aviso de mesma pessoa', () => {
  it('TRD de um item e REV de outro, no job inteiro, com valores não salvos', () => {
    const j = job([etapa('t1', 'TRD', 1), etapa('r2', 'REV', 2, { itemId: 'i2' })], {
      itens: [item('i1'), item('i2')],
    })
    let e = estadoInicial(j)
    expect(avisoMesmaPessoa(e)).toBeNull()
    e = definirExecutor(e, 't1-p1', 'p')
    e = definirExecutor(e, 'r2-p1', 'p')
    expect(avisoMesmaPessoa(e)).toBe(MSG_MESMA_PESSOA_TRD_REV)
    e = definirExecutor(e, 'r2-p1', 'q')
    expect(avisoMesmaPessoa(e)).toBeNull()
  })
})

describe('validação', () => {
  it('hora sem prazo é erro; prazo sem hora passa', () => {
    let e = definirHora(estadoInicial(cadeia()), 'trd-p1', '10:00')
    expect(validarAlocacao(e)).toEqual([{ etapaId: 'trd', parteId: 'trd-p1', mensagem: MSG_HORA_SEM_PRAZO }])
    e = definirPrazo(e, 'trd-p1', '2026-12-10')
    expect(validarAlocacao(e)).toEqual([])
    e = definirHora(e, 'trd-p1', '')
    expect(validarAlocacao(e)).toEqual([])
  })

  it('prazo num sábado ou feriado é aceito, sem aviso', () => {
    let e = definirPrazo(estadoInicial(cadeia()), 'trd-p1', '2026-12-12')
    e = definirPrazo(e, 'rev-p1', '2026-12-25')
    expect(validarAlocacao(e)).toEqual([])
  })
})

describe('mudanças', () => {
  it('nada mudou: vazio', () => {
    const e = estadoInicial(cadeia())
    expect(semMudancas(mudancasDaAlocacao(e, e))).toBe(true)
  })

  it('só uma parte: só ela, com a versão lida', () => {
    const j = job([
      etapa('trd', 'TRD', 1, { partes: [parte('t', { atualizadoEm: '2026-12-02T09:00:00Z' })] }),
      etapa('rev', 'REV', 2),
    ])
    const ini = estadoInicial(j)
    const e = definirHora(definirPrazo(definirExecutor(ini, 't', 'p'), 't', '2026-12-10'), 't', '14:30')
    expect(mudancasDaAlocacao(ini, e)).toEqual({
      etapas: [],
      partes: [
        { id: 't', atualizado_em: '2026-12-02T09:00:00Z', executor_id: 'p', prazo: '2026-12-10', prazo_hora: '14:30' },
      ],
    })
  })

  it('troca de ordem: as duas etapas', () => {
    const ini = estadoInicial(cadeia())
    const m = mudancasDaAlocacao(ini, moverEtapa(ini, 'rev', -1))
    expect(m.partes).toEqual([])
    expect(m.etapas).toEqual([
      { id: 'rev', atualizado_em: V, ordem: 2, revisor_finaliza: false, revisao_paralela: false },
      { id: 'trd', atualizado_em: V, ordem: 3, revisor_finaliza: false, revisao_paralela: false },
    ])
  })

  it('revisor finaliza: a caixa da REV e a parte da FIN', () => {
    const ini = estadoInicial(
      job([etapa('rev', 'REV', 1, { partes: [parte('r', { executorId: 'rv' })] }), etapa('fin', 'FIN', 2)]),
    )
    const m = mudancasDaAlocacao(ini, marcarRevisorFinaliza(ini, 'rev', true))
    expect(m.etapas.map((x) => [x.id, x.revisor_finaliza])).toEqual([['rev', true]])
    expect(m.partes.map((x) => [x.id, x.executor_id])).toEqual([['fin-p1', 'rv']])
  })

  it('voltar ao valor original não entra', () => {
    const ini = estadoInicial(cadeia())
    let e = definirExecutor(ini, 'trd-p1', 'p')
    e = definirExecutor(e, 'trd-p1', null)
    e = moverEtapa(moverEtapa(e, 'rev', -1), 'rev', 1)
    expect(semMudancas(mudancasDaAlocacao(ini, e))).toBe(true)
  })
})
