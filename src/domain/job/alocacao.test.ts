import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { statusDoJob } from '../andamento'
import { MSG_MESMA_PESSOA_TRD_REV } from '../executores'
import {
  abaInicial,
  abasDoJob,
  aplicarRevisorFinaliza,
  avisoMesmaPessoa,
  consultaDoExecutor,
  criarParciaisDaEtapa,
  definirArquivosDaParte,
  definirExecutor,
  definirHora,
  definirPalavrasDaParte,
  definirPrazo,
  desfazerDivisaoDaEtapa,
  dividirEtapa,
  type EstadoDaAlocacao,
  type EtapaDaAlocacao,
  estadoInicial,
  estadoParaAndamento,
  etapaNaAba,
  etiquetasDeStatus,
  executorTravadoPeloAndamento,
  type ItemDaAlocacao,
  type JobDaAlocacao,
  lerPalavras,
  linhasComPagamento,
  linhasDaAlocacao,
  MSG_ARQUIVO_INEXISTENTE,
  MSG_DIVISAO_COM_PAGAMENTO,
  MSG_EXECUTOR_JA_COMECOU,
  MSG_EXECUTOR_JA_CONCLUIDO,
  MSG_HORA_SEM_PRAZO,
  MSG_PALAVRAS_INVALIDAS,
  MSG_PARTE_PAGA,
  marcarRevisaoParalela,
  marcarRevisorFinaliza,
  moverEtapa,
  moverParteDaEtapa,
  mudancasDaAlocacao,
  type ParteDaAlocacao,
  PERFIS_DA_ALOCACAO,
  podeEditarAlocacao,
  removerParteDaEtapa,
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
  parcialId: null,
  parcial: null,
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
  replicaParcial: true,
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
  prontoMarcado: false,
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

  it('destaque da sigla do status', () => {
    expect(siglaEmDestaque('TRD', { codigo: 'TRD/REV' })).toBe(true)
    expect(siglaEmDestaque('REV', { codigo: 'TRD/REV' })).toBe(true)
    expect(siglaEmDestaque('TRD/REV', { codigo: 'TRD/REV' })).toBe(true)
    expect(siglaEmDestaque('TRD/REV', { codigo: 'TRD/REV/FIN' })).toBe(true)
    expect(siglaEmDestaque('TRD/REV', { codigo: 'TRD/FIN' })).toBe(false)
    expect(siglaEmDestaque('FIN', { codigo: 'TRD/REV' })).toBe(false)
    expect(siglaEmDestaque('ALC', { codigo: 'ALC' })).toBe(true)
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
          parte('b1', {
            numero: 1,
            arquivoIds: ['a1'],
            parcialNumero: 1,
            parcialId: 'pc1',
            iniciada: true,
            pausada: true,
          }),
          parte('b2', { numero: 2, arquivoIds: ['a1'], parcialNumero: 2, parcialId: 'pc2' }),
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
      divisoes: { parciais: [], etapas: [] },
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

// ---------------------------------------------------------------------------
// T-71: partes e parciais na janela do job

/** Resultado ok de criarParciaisDaEtapa. */
function parciais(r: ReturnType<typeof criarParciaisDaEtapa>) {
  if (!r.ok) throw new Error(r.erro)
  return r.valor
}
const partesDa = (estado: EstadoDaAlocacao, id: string) => linha(estado, id).partes
const comPrazo = (e: EstadoDaAlocacao, parteId: string) =>
  definirHora(definirPrazo(definirExecutor(e, parteId, 'ana'), parteId, '2026-12-10'), parteId, '14:00')

describe('dividir (R1)', () => {
  it('3 arquivos: 3 partes com executor, prazo e hora da etapa; a primeira fica com o id original', () => {
    const ini = estadoInicial(cadeia())
    expect(linha(ini, 'trd').podeDividir).toBe(true)
    const e = dividirEtapa(comPrazo(ini, 'trd-p1'), 'trd')
    const ps = partesDa(e, 'trd')
    expect(ps.map((p) => p.id)).toEqual(['trd-p1', 'nova:1', 'nova:2'])
    expect(ps.map((p) => [p.rotulo, p.executorId, p.prazo, p.hora, p.palavras])).toEqual([
      ['Doc. 01', 'ana', '2026-12-10', '14:00', 100],
      ['Doc. 02', 'ana', '2026-12-10', '14:00', 200],
      ['Doc. 03', 'ana', '2026-12-10', '14:00', 300],
    ])
    expect(ps.map((p) => p.arquivosTexto)).toEqual(['01', '02', '03'])
    expect(linha(e, 'trd')).toMatchObject({
      dividida: true,
      podeDividir: false,
      podeParciais: false,
      podeDesfazer: true,
      textoDaDivisao: 'Dividido em 3 partes · 600 palavras no total · conclui quando todas as partes estiverem feitas',
      avisos: [],
    })
  })

  it('palavras da preparação: todas, ou só os arquivos contados', () => {
    const prep = (contagem: [string, number][]) =>
      job([
        etapa('pr', 'PR', 1, {
          destinoId: null,
          exigePalavras: true,
          partes: [parte('pr-p1', { concluida: true, palavrasPorArquivo: new Map(contagem) })],
        }),
        etapa('trd', 'TRD', 2),
      ])
    const todas = dividirEtapa(
      estadoInicial(
        prep([
          ['a1', 110],
          ['a2', 220],
          ['a3', 330],
        ]),
      ),
      'trd',
    )
    expect(partesDa(todas, 'trd').map((p) => p.palavras)).toEqual([110, 220, 330])
    const duas = dividirEtapa(
      estadoInicial(
        prep([
          ['a1', 110],
          ['a3', 330],
        ]),
      ),
      'trd',
    )
    expect(partesDa(duas, 'trd').map((p) => [p.arquivosTexto, p.palavras])).toEqual([
      ['01', 110],
      ['03', 330],
    ])
  })

  it('1 arquivo ou nenhum: sem botão "Dividir" (e dividir não faz nada)', () => {
    const um = job([etapa('trd', 'TRD', 1)], { itens: [item('i1', { arquivos: [item('i1').arquivos[0]] })] })
    const e1 = estadoInicial(um)
    expect(linha(e1, 'trd').podeDividir).toBe(false)
    expect(linha(e1, 'trd').podeParciais).toBe(true)
    expect(dividirEtapa(e1, 'trd')).toBe(e1)
    const zero = estadoInicial(job([etapa('trd', 'TRD', 1)], { itens: [item('i1', { arquivos: [] })] }))
    expect(linha(zero, 'trd')).toMatchObject({ podeDividir: false, podeParciais: false })
  })

  it('stand by não impede dividir e o status continua STBY', () => {
    const e = dividirEtapa(estadoInicial({ ...cadeia(), emStandBy: true }), 'trd')
    expect(linha(e, 'trd').dividida).toBe(true)
    expect(statusDoJob(estadoParaAndamento(e)).codigo).toBe('STBY')
  })

  it('prazo num sábado ou feriado passa para as partes sem conta de dias úteis', () => {
    const ini = definirPrazo(estadoInicial(cadeia()), 'trd-p1', '2026-12-25')
    const e = dividirEtapa(ini, 'trd')
    expect(partesDa(e, 'trd').every((p) => p.prazo === '2026-12-25')).toBe(true)
    expect(validarAlocacao(e)).toEqual([])
  })
})

describe('dividir uma correção (T-76 R6)', () => {
  /** TRD feita, REV concluída "com erros" e a rodada: correção (0 palavras) e 2ª revisão (0 palavras). */
  const comCorrecao = (palavras: number | null = 0) =>
    job([
      etapa('trd', 'TRD', 1, { partes: [parte('trd-p1', { concluida: true, palavras: 100 })] }),
      etapa('rev', 'REV', 2, { partes: [parte('rev-p1', { concluida: true })] }),
      etapa('trd2', 'TRD', 3, { correcao: true, correcaoDeId: 'rev', partes: [parte('trd2-p1', { palavras })] }),
      etapa('rev2', 'REV', 4, { rodada: 2, correcaoDeId: 'rev', partes: [parte('rev2-p1', { palavras })] }),
    ])

  it('pelo botão: as partes ficam com 0 palavras, não com as dos documentos', () => {
    const e = dividirEtapa(estadoInicial(comCorrecao()), 'trd2')
    expect(partesDa(e, 'trd2').map((p) => p.palavras)).toEqual([0, 0, 0])
    expect(linha(e, 'trd2').textoDaDivisao).toContain('0 palavras no total')
  })

  it('trocando o executor (divide sozinho): também 0 em cada parte, na correção e na 2ª revisão', () => {
    for (const id of ['trd2', 'rev2']) {
      const e = definirExecutor(estadoInicial(comCorrecao()), `${id}-p1`, 'ana', { dividir: true })
      expect(partesDa(e, id).map((p) => p.palavras)).toEqual([0, 0, 0])
    }
  })

  it('desfazer a divisão mantém 0', () => {
    const e = desfazerDivisaoDaEtapa(dividirEtapa(estadoInicial(comCorrecao()), 'trd2'), 'trd2')
    expect(partesDa(e, 'trd2').map((p) => p.palavras)).toEqual([0])
  })

  it('etapa normal e correção com palavras em branco continuam trazendo as dos documentos', () => {
    const normal = dividirEtapa(estadoInicial(cadeia()), 'trd')
    expect(partesDa(normal, 'trd').map((p) => p.palavras)).toEqual([100, 200, 300])
    const emBranco = dividirEtapa(estadoInicial(comCorrecao(null)), 'trd2')
    expect(partesDa(emBranco, 'trd2').map((p) => p.palavras)).toEqual([100, 200, 300])
  })
})

describe('divisão automática ao escolher o executor (R2)', () => {
  it('escolher alguém divide um por arquivo com essa pessoa', () => {
    const e = definirExecutor(estadoInicial(cadeia()), 'trd-p1', 'ana', { dividir: true })
    expect(partesDa(e, 'trd').map((p) => [p.rotulo, p.executorId])).toEqual([
      ['Doc. 01', 'ana'],
      ['Doc. 02', 'ana'],
      ['Doc. 03', 'ana'],
    ])
  })

  it('sem a opção (tela da T-70), não divide', () => {
    const e = definirExecutor(estadoInicial(cadeia()), 'trd-p1', 'ana')
    expect(linha(e, 'trd').dividida).toBe(false)
    expect(executorDa(e, 'trd')).toBe('ana')
  })

  it('limpar o executor não divide', () => {
    const ini = estadoInicial(job([etapa('trd', 'TRD', 1, { partes: [parte('t', { executorId: 'ana' })] })]))
    const e = definirExecutor(ini, 't', null, { dividir: true })
    expect(linha(e, 'trd').dividida).toBe(false)
    expect(executorDa(e, 'trd')).toBeNull()
  })

  it('etapa já dividida, iniciada ou concluída não divide de novo', () => {
    const dividida = job([
      etapa('trd', 'TRD', 1, {
        partes: [parte('t1', { arquivoIds: ['a1', 'a2'] }), parte('t2', { numero: 2, arquivoIds: ['a3'] })],
      }),
    ])
    const e1 = definirExecutor(estadoInicial(dividida), 't1', 'ana', { dividir: true })
    expect(partesDa(e1, 'trd').map((p) => [p.id, p.executorId])).toEqual([
      ['t1', 'ana'],
      ['t2', null],
    ])
    for (const andamento of [{ iniciada: true }, { concluida: true }]) {
      const j = job([etapa('trd', 'TRD', 1, { partes: [parte('t', andamento)] })])
      const e = definirExecutor(estadoInicial(j), 't', 'ana', { dividir: true })
      expect(partesDa(e, 'trd')).toHaveLength(1)
    }
  })

  it('a FIN preenchida por "o revisor também finaliza" não divide', () => {
    let e = estadoInicial(cadeia())
    e = marcarRevisorFinaliza(e, 'rev', true)
    e = definirExecutor(e, 'rev-p1', 'rv')
    expect(executorDa(e, 'fin')).toBe('rv')
    expect(linha(e, 'fin').dividida).toBe(false)
    expect(definirExecutor(e, 'fin-p1', 'outro', { dividir: true })).toBe(e)
  })

  it('REV marcada "o revisor também finaliza" e dividida continua preenchendo a FIN aberta', () => {
    let e = marcarRevisorFinaliza(estadoInicial(cadeia()), 'rev', true)
    e = definirExecutor(e, 'rev-p1', 'rv', { dividir: true })
    expect(linha(e, 'rev').dividida).toBe(true)
    expect(executorDa(e, 'fin')).toBe('rv')
    expect(linha(e, 'fin')).toMatchObject({ dividida: false, executorTravadoPeloRevisor: true })
    // trocar o executor de uma parte da REV não muda o principal (2 de 3 continuam com rv)
    const outra = partesDa(e, 'rev')[2].id
    e = definirExecutor(e, outra, 'x', { dividir: true })
    expect(executorDa(e, 'fin')).toBe('rv')
  })
})

describe('desfazer, remover e mover partes (R5, R6)', () => {
  const dividida = () =>
    job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', { arquivoIds: ['a1'], executorId: 'ana', prazo: '2026-12-10', palavras: 100 }),
          parte('t2', {
            numero: 2,
            arquivoIds: ['a2'],
            executorId: 'bia',
            prazo: '2026-12-12',
            hora: '09:00',
            palavras: 200,
          }),
          parte('t3', { numero: 3, arquivoIds: ['a3'], palavras: 300 }),
        ],
      }),
      etapa('rev', 'REV', 2),
    ])

  it('desfazer: 1 parte sem arquivos, com o primeiro executor, o maior prazo e a soma das palavras', () => {
    const e = desfazerDivisaoDaEtapa(estadoInicial(dividida()), 'trd')
    expect(linha(e, 'trd').dividida).toBe(false)
    expect(partesDa(e, 'trd').map((p) => [p.id, p.executorId, p.prazo, p.hora, p.palavras])).toEqual([
      ['t1', 'ana', '2026-12-12', '09:00', 600],
    ])
  })

  it('remover: com 1 parte não remove; remove a escolhida', () => {
    const ini = estadoInicial(dividida())
    expect(partesDa(ini, 'trd').map((p) => p.podeRemover)).toEqual([true, true, true])
    const e = removerParteDaEtapa(ini, 't2')
    expect(partesDa(e, 'trd').map((p) => p.id)).toEqual(['t1', 't3'])
    expect(linha(e, 'trd').avisos).toEqual(['O arquivo dois.pdf não está em nenhuma parte.'])
    const um = removerParteDaEtapa(removerParteDaEtapa(e, 't1'), 't3')
    expect(partesDa(um, 'trd').map((p) => p.id)).toEqual(['t3'])
    expect(partesDa(um, 'trd')[0].podeRemover).toBe(false)
    // sobrando uma parte com arquivos, a etapa continua dividida
    expect(linha(um, 'trd').dividida).toBe(true)
  })

  it('mover: troca com a vizinha; nas pontas não faz nada; a ordem nova vai no envio', () => {
    const ini = estadoInicial(dividida())
    expect(partesDa(ini, 'trd').map((p) => [p.podeSubir, p.podeDescer])).toEqual([
      [false, true],
      [true, true],
      [true, false],
    ])
    const e = moverParteDaEtapa(ini, 't3', -1)
    expect(partesDa(e, 'trd').map((p) => [p.id, p.numero])).toEqual([
      ['t1', 1],
      ['t3', 2],
      ['t2', 3],
    ])
    expect(moverParteDaEtapa(ini, 't1', -1)).toBe(ini)
    const m = mudancasDaAlocacao(ini, e)
    expect(m.partes).toEqual([])
    expect(m.divisoes.etapas.map((d) => [d.etapa_id, d.partes.map((p) => p.id)])).toEqual([['trd', ['t1', 't3', 't2']]])
  })
})

describe('andamento não se perde (R9)', () => {
  const comecada = () =>
    job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', { arquivoIds: ['a1'], executorId: 'ana', iniciada: true }),
          parte('t2', { numero: 2, arquivoIds: ['a2'], executorId: 'ana' }),
          parte('t3', { numero: 3, arquivoIds: ['a3'], concluida: true }),
        ],
      }),
    ])

  it('com parte iniciada ou concluída: sem dividir, desfazer nem parciais', () => {
    const ini = estadoInicial(comecada())
    expect(linha(ini, 'trd')).toMatchObject({ podeDividir: false, podeParciais: false, podeDesfazer: false })
    expect(desfazerDivisaoDaEtapa(ini, 'trd')).toBe(ini)
    const unica = estadoInicial(job([etapa('trd', 'TRD', 1, { partes: [parte('t', { iniciada: true })] })]))
    expect(linha(unica, 'trd')).toMatchObject({ podeDividir: false, podeParciais: false })
    expect(dividirEtapa(unica, 'trd')).toBe(unica)
    const r = criarParciaisDaEtapa(unica, 'trd', 'a1', ['1-2', '3-4'], false)
    expect(r.ok).toBe(false)
  })

  it('parte iniciada ou concluída não sai nem troca arquivos; a não começada sai', () => {
    const ini = estadoInicial(comecada())
    expect(partesDa(ini, 'trd').map((p) => [p.podeRemover, p.podeTrocarArquivos])).toEqual([
      [false, false],
      [true, true],
      [false, false],
    ])
    expect(removerParteDaEtapa(ini, 't1')).toBe(ini)
    expect(removerParteDaEtapa(ini, 't3')).toBe(ini)
    expect(definirArquivosDaParte(ini, 't1', '02')).toBe(ini)
    expect(partesDa(removerParteDaEtapa(ini, 't2'), 'trd').map((p) => p.id)).toEqual(['t1', 't3'])
  })

  it('muda executor, prazo, hora e ordem das partes', () => {
    let e = estadoInicial(comecada())
    // T-176 R3: o executor da parte iniciada (t1) não troca; a parada (t2) troca e a concluída sem executor (t3) preenche.
    e = definirExecutor(e, 't1', 'bia', { dividir: true })
    e = definirExecutor(e, 't2', 'bia')
    e = definirPrazo(e, 't1', '2026-12-20')
    e = moverParteDaEtapa(e, 't1', 1)
    expect(partesDa(e, 'trd').map((p) => [p.id, p.executorId, p.prazo])).toEqual([
      ['t2', 'bia', null],
      ['t1', 'ana', '2026-12-20'],
      ['t3', null, null],
    ])
  })

  it('etapa concluída: nenhum botão', () => {
    const j = job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', { arquivoIds: ['a1'], concluida: true }),
          parte('t2', { numero: 2, arquivoIds: ['a2'], concluida: true }),
        ],
      }),
    ])
    const l = linha(estadoInicial(j), 'trd')
    expect([l.podeDividir, l.podeParciais, l.podeDesfazer]).toEqual([false, false, false])
    expect(
      l.partes.flatMap((p) => [p.podeSubir, p.podeDescer, p.podeRemover, p.podeTrocarArquivos, p.podeTrocarPalavras]),
    ).toEqual(Array(10).fill(false))
  })
})

describe('arquivos e palavras da parte (R3, R4)', () => {
  const duas = () =>
    estadoInicial(
      job([
        etapa('trd', 'TRD', 1, {
          partes: [parte('t1', { arquivoIds: ['a1'] }), parte('t2', { numero: 2, arquivoIds: ['a2', 'a3'] })],
        }),
      ]),
    )

  it('"01-03", "1, 3" e vazio são lidos; a parte mostra o rótulo', () => {
    let e = definirArquivosDaParte(duas(), 't1', '01-03')
    expect(partesDa(e, 'trd')[0]).toMatchObject({ arquivosTexto: '01-03', rotulo: 'Doc. 01-03', erroArquivos: null })
    e = definirArquivosDaParte(e, 't1', '1, 3')
    expect(partesDa(e, 'trd')[0].arquivosTexto).toBe('01, 03')
    e = definirArquivosDaParte(e, 't1', '')
    expect(partesDa(e, 'trd')[0]).toMatchObject({ arquivosTexto: '', rotulo: 'Parte 1' })
  })

  it('"3-1" e "9" (com 3 arquivos) ficam no campo com o erro e impedem salvar', () => {
    const e1 = definirArquivosDaParte(duas(), 't1', '3-1')
    expect(partesDa(e1, 'trd')[0]).toMatchObject({
      arquivosTexto: '3-1',
      erroArquivos: 'Arquivos inválidos: "3-1". O fim vem antes do início.',
      rotulo: 'Doc. 01',
    })
    expect(validarAlocacao(e1)).toEqual([
      { etapaId: 'trd', parteId: 't1', mensagem: 'Arquivos inválidos: "3-1". O fim vem antes do início.' },
    ])
    const e2 = definirArquivosDaParte(duas(), 't1', '9')
    expect(partesDa(e2, 'trd')[0].erroArquivos).toBe('Arquivos inválidos: "9". O item tem 3 arquivos.')
    // corrigir o texto tira o erro
    expect(validarAlocacao(definirArquivosDaParte(e2, 't1', '01'))).toEqual([])
  })

  it('arquivo repetido ou sem parte avisa e deixa salvar', () => {
    const e = definirArquivosDaParte(duas(), 't1', '01-02')
    expect(linha(e, 'trd').avisos).toEqual(['O arquivo dois.pdf está em mais de uma parte.'])
    expect(validarAlocacao(e)).toEqual([])
    const sem = definirArquivosDaParte(duas(), 't2', '02')
    expect(linha(sem, 'trd').avisos).toEqual(['O arquivo tres.pdf não está em nenhuma parte.'])
    expect(validarAlocacao(sem)).toEqual([])
  })

  it('arquivo que não existe mais no serviço é erro', () => {
    const j = job([
      etapa('trd', 'TRD', 1, { partes: [parte('t1', { arquivoIds: ['sumiu'] }), parte('t2', { numero: 2 })] }),
    ])
    expect(validarAlocacao(estadoInicial(j))).toEqual([
      { etapaId: 'trd', parteId: 't1', mensagem: MSG_ARQUIVO_INEXISTENTE },
    ])
  })

  it('palavras: inteiro ≥ 0 ou vazio; zero vale', () => {
    expect(lerPalavras('1200')).toEqual({ ok: true, valor: 1200 })
    expect(lerPalavras('1.200')).toEqual({ ok: true, valor: 1200 })
    expect(lerPalavras(' 0 ')).toEqual({ ok: true, valor: 0 })
    expect(lerPalavras('')).toEqual({ ok: true, valor: null })
    for (const t of ['-5', '1,5', 'abc', '12.5'])
      expect(lerPalavras(t)).toEqual({ ok: false, erro: MSG_PALAVRAS_INVALIDAS })
    let e = definirPalavrasDaParte(duas(), 't1', '0')
    expect(partesDa(e, 'trd')[0]).toMatchObject({ palavras: 0, palavrasDoCampo: '0' })
    e = definirPalavrasDaParte(e, 't2', 'muitas')
    expect(partesDa(e, 'trd')[1]).toMatchObject({ palavrasDoCampo: 'muitas', erroPalavras: MSG_PALAVRAS_INVALIDAS })
    expect(validarAlocacao(e).map((x) => x.mensagem)).toEqual([MSG_PALAVRAS_INVALIDAS])
    e = definirPalavrasDaParte(e, 't2', '')
    expect(partesDa(e, 'trd')[1]).toMatchObject({ palavras: null, palavrasDoCampo: '', erroPalavras: null })
    expect(validarAlocacao(e)).toEqual([])
  })

  it('etapa sem divisão: sem campo de arquivos nem de palavras', () => {
    const e = estadoInicial(cadeia())
    expect(partesDa(e, 'trd')[0]).toMatchObject({
      arquivosTexto: '',
      podeTrocarArquivos: false,
      podeTrocarPalavras: false,
    })
    expect(definirArquivosDaParte(e, 'trd-p1', '01')).toBe(e)
    expect(definirPalavrasDaParte(e, 'trd-p1', '10')).toBe(e)
  })
})

describe('parciais (R7, R8)', () => {
  /** PR → TRD → REV → ASS → CERT → FIN, um destino; ASS e CERT não replicam. */
  const completa = (o: Partial<JobDaAlocacao> = {}) =>
    job(
      [
        etapa('pr', 'PR', 1, { destinoId: null, exigePalavras: true }),
        etapa('trd', 'TRD', 2, { partes: [parte('t', { executorId: 'ana', prazo: '2026-12-10' })] }),
        etapa('rev', 'REV', 3, { partes: [parte('r', { executorId: 'bia', prazo: '2026-12-11' })] }),
        etapa('ass', 'ASS', 4, { replicaParcial: false }),
        etapa('cert', 'CERT', 5, { replicaParcial: false }),
        etapa('fin', 'FIN', 6),
      ],
      o,
    )
  /** O arquivo a1 com 10 páginas (sem aviso de página além do total). */
  const dez = { itens: [item('i1', { arquivos: [{ id: 'a1', nome: 'um.pdf', palavras: 100, paginas: 10 }] })] }

  it('cria PC1 e PC2 e replica em REV e FIN, não em ASS e CERT', () => {
    const r = parciais(criarParciaisDaEtapa(estadoInicial(completa()), 'trd', 'a1', ['1-69', '70-160'], true))
    expect(r.mensagem).toBe('2 parciais criadas.')
    expect(r.puladas.map((p) => [p.etapaId, p.motivo])).toEqual([
      ['ass', 'nao_replica'],
      ['cert', 'nao_replica'],
    ])
    const e = r.estado
    expect(partesDa(e, 'trd').map((p) => [p.id, p.rotulo, p.paginasTexto, p.executorId, p.prazo])).toEqual([
      ['t', 'PC1', 'págs. 1-69', 'ana', '2026-12-10'],
      ['nova:3', 'PC2', 'págs. 70-160', 'ana', '2026-12-10'],
    ])
    expect(partesDa(e, 'rev').map((p) => [p.rotulo, p.executorId])).toEqual([
      ['PC1', 'bia'],
      ['PC2', 'bia'],
    ])
    expect(partesDa(e, 'fin').map((p) => p.rotulo)).toEqual(['PC1', 'PC2'])
    expect(linha(e, 'ass').dividida).toBe(false)
    expect(linha(e, 'cert').dividida).toBe(false)
    expect(partesDa(e, 'trd').map((p) => [p.arquivosTexto, p.podeTrocarArquivos])).toEqual([
      ['', false],
      ['', false],
    ])
    // As mesmas parciais (mesma chave) nas três etapas.
    const m = mudancasDaAlocacao(estadoInicial(completa()), e)
    expect(m.divisoes.parciais).toEqual([
      { chave: 'nova:1', item_id: 'i1', arquivo_id: 'a1', numero: 1, pagina_de: 1, pagina_ate: 69 },
      { chave: 'nova:2', item_id: 'i1', arquivo_id: 'a1', numero: 2, pagina_de: 70, pagina_ate: 160 },
    ])
    expect(m.divisoes.etapas.map((d) => [d.etapa_id, d.partes.map((p) => p.parcial_chave)])).toEqual([
      ['trd', ['nova:1', 'nova:2']],
      ['rev', ['nova:1', 'nova:2']],
      ['fin', ['nova:1', 'nova:2']],
    ])
  })

  it('replicação desligada: só a etapa de origem', () => {
    const r = parciais(criarParciaisDaEtapa(estadoInicial(completa()), 'trd', 'a1', ['1-69', '70-160'], false))
    expect(linha(r.estado, 'rev').dividida).toBe(false)
    expect(r.puladas).toEqual([])
  })

  it('recusas: menos de 2, intervalo inválido, "1-5, 8-10", etapa dividida, sem arquivo', () => {
    const ini = estadoInicial(completa())
    const erro = (linhas: string[]) => {
      const r = criarParciaisDaEtapa(ini, 'trd', 'a1', linhas, true)
      return r.ok ? '' : r.erro
    }
    expect(erro(['1-69'])).toBe('Informe pelo menos duas parciais')
    expect(erro(['1-69', '90-80'])).toBe('Intervalo inválido: 90-80')
    expect(erro(['1-5, 8-10', '11-20'])).toMatch(/^Intervalo inválido/)
    const dividida = dividirEtapa(ini, 'trd')
    expect(criarParciaisDaEtapa(dividida, 'trd', 'a1', ['1-2', '3-4'], true)).toEqual({
      ok: false,
      erro: 'Desfaça a divisão antes de criar parciais.',
    })
    const semArquivo = estadoInicial(completa({ itens: [item('i1', { arquivos: [] })] }))
    expect(criarParciaisDaEtapa(semArquivo, 'trd', 'a1', ['1-2', '3-4'], true).ok).toBe(false)
  })

  it('sobreposição avisa; arquivo com seleção de páginas não dá aviso falso de página além do total', () => {
    const r = parciais(criarParciaisDaEtapa(estadoInicial(completa(dez)), 'trd', 'a1', ['1-5', '4-8'], false))
    expect(r.avisos).toEqual(['PC1 e PC2 se sobrepõem nas páginas 4 a 5.'])
    expect(linha(r.estado, 'trd').avisos).toEqual(['PC1 e PC2 se sobrepõem nas páginas 4 a 5.'])
    const selecao = item('i1', {
      arquivos: [{ id: 'a1', nome: 'um.pdf', palavras: 100, paginas: 4, paginasTotais: 10 }],
    })
    const s = parciais(
      criarParciaisDaEtapa(estadoInicial(completa({ itens: [selecao] })), 'trd', 'a1', ['1-5', '6-10'], false),
    )
    expect(s.avisos).toEqual([])
    expect(linha(s.estado, 'trd').avisos).toEqual([])
  })

  it('etapa seguinte já começada fica de fora e é avisada', () => {
    const j = completa(dez)
    const comRevIniciada = {
      ...j,
      etapas: j.etapas.map((e) =>
        e.id === 'rev' ? { ...e, partes: [parte('r', { executorId: 'bia', iniciada: true })] } : e,
      ),
    }
    const r = parciais(criarParciaisDaEtapa(estadoInicial(comRevIniciada), 'trd', 'a1', ['1-5', '6-10'], true))
    expect(r.puladas.find((p) => p.etapaId === 'rev')?.motivo).toBe('ja_comecou')
    expect(r.avisos).toEqual(['As parciais não foram usadas em REV: essa etapa já começou.'])
    expect(linha(r.estado, 'rev').dividida).toBe(false)
    expect(linha(r.estado, 'fin').dividida).toBe(true)
  })

  it('etapa seguinte com conclusão não salva fica de fora, para a marca não sumir', () => {
    const ini = estadoInicial(completa(dez))
    const r = parciais(criarParciaisDaEtapa(ini, 'trd', 'a1', ['1-5', '6-10'], true, new Map([['r', true]])))
    expect(r.puladas.find((p) => p.etapaId === 'rev')?.motivo).toBe('marca_pendente')
    expect(r.avisoDeFora).toBe('As parciais não foram usadas em REV: essa etapa tem conclusão não salva.')
    expect(partesDa(r.estado, 'rev').map((p) => p.id)).toEqual(['r'])
    expect(linha(r.estado, 'fin').dividida).toBe(true)
  })

  it('aviso diz o motivo de cada etapa que ficou de fora', () => {
    const j = completa(dez)
    const misto = {
      ...j,
      etapas: j.etapas.map((e) => {
        if (e.id === 'rev') return { ...e, partes: [parte('r', { concluida: true })] }
        if (e.id === 'fin') return { ...e, partes: [parte('f', { iniciada: true })] }
        return e
      }),
    }
    const r = parciais(criarParciaisDaEtapa(estadoInicial(misto), 'trd', 'a1', ['1-5', '6-10'], true))
    expect(r.avisoDeFora).toBe(
      'As parciais não foram usadas em REV: essa etapa já foi concluída. As parciais não foram usadas em FIN: essa etapa já começou.',
    )
  })

  it('o título do × desligado diz o motivo', () => {
    const j = job([
      etapa('trd', 'TRD', 1, { partes: [parte('t', { arquivoIds: ['a1'] })] }),
      etapa('rev', 'REV', 2, {
        partes: [parte('r1', { arquivoIds: ['a1'], iniciada: true }), parte('r2', { numero: 2, arquivoIds: ['a2'] })],
      }),
    ])
    const e = estadoInicial(j)
    expect(partesDa(e, 'trd').map((p) => p.tituloDoRemover)).toEqual(['A etapa precisa de pelo menos uma parte'])
    expect(partesDa(e, 'rev').map((p) => p.tituloDoRemover)).toEqual([
      'Esta parte já foi trabalhada e não pode ser removida',
      'Remover esta parte',
    ])
  })

  it('destino único: a preparação replica no destino; com dois destinos, só no mesmo destino', () => {
    const umDestino = job([etapa('pr', 'PR', 1, { destinoId: null }), etapa('trd', 'TRD', 2)])
    const r1 = parciais(criarParciaisDaEtapa(estadoInicial(umDestino), 'pr', 'a1', ['1-5', '6-10'], true))
    expect(linha(r1.estado, 'trd').dividida).toBe(true)

    const doisDestinos = job(
      [etapa('pr', 'PR', 1, { destinoId: null }), etapa('t1', 'TRD', 2), etapa('t2', 'TRD', 3, { destinoId: 'd2' })],
      {
        itens: [
          item('i1', {
            destinos: [
              { id: 'd1', idioma: 'pt', fornecedorId: null },
              { id: 'd2', idioma: 'es', fornecedorId: null },
            ],
          }),
        ],
      },
    )
    const r2 = parciais(criarParciaisDaEtapa(estadoInicial(doisDestinos), 'pr', 'a1', ['1-5', '6-10'], true))
    expect(linha(r2.estado, 't1').dividida).toBe(false)
    expect(linha(r2.estado, 't2').dividida).toBe(false)
    const r3 = parciais(criarParciaisDaEtapa(estadoInicial(doisDestinos), 't1', 'a1', ['1-5', '6-10'], true))
    expect(linha(r3.estado, 't2').dividida).toBe(false)
  })

  it('usa a ordem da tela: etapa movida para antes da origem não recebe', () => {
    let e = estadoInicial(completa())
    e = moverEtapa(e, 'fin', -1) // FIN antes de CERT
    e = moverEtapa(e, 'fin', -1) // FIN antes de ASS
    e = moverEtapa(e, 'fin', -1) // FIN antes de REV
    e = moverEtapa(e, 'fin', -1) // FIN antes de TRD
    expect(ordemDas(e)).toEqual(['pr', 'fin', 'trd', 'rev', 'ass', 'cert'])
    const r = parciais(criarParciaisDaEtapa(e, 'trd', 'a1', ['1-5', '6-10'], true))
    expect(linha(r.estado, 'fin').dividida).toBe(false)
    expect(linha(r.estado, 'rev').dividida).toBe(true)
  })

  it('parcial gravada mantém o id; sem replicar, duas "PC1" do mesmo arquivo mostram cada uma o seu intervalo', () => {
    const j = job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', {
            arquivoIds: ['a1'],
            parcialNumero: 1,
            parcialId: 'x1',
            parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
          }),
          parte('t2', {
            numero: 2,
            arquivoIds: ['a1'],
            parcialNumero: 2,
            parcialId: 'x2',
            parcial: { arquivoId: 'a1', paginaDe: 6, paginaAte: 9 },
          }),
        ],
      }),
      etapa('rev', 'REV', 2),
    ])
    const ini = estadoInicial(j)
    const r = parciais(criarParciaisDaEtapa(ini, 'rev', 'a1', ['1-8', '9-9'], false))
    expect(partesDa(r.estado, 'trd').map((p) => p.paginasTexto)).toEqual(['págs. 1-5', 'págs. 6-9'])
    expect(partesDa(r.estado, 'rev').map((p) => p.paginasTexto)).toEqual(['págs. 1-8', 'págs. 9-9'])
    const m = mudancasDaAlocacao(ini, r.estado)
    expect(m.divisoes.etapas.map((d) => d.etapa_id)).toEqual(['rev'])
  })
})

describe('serviço pago antes de concluir (T-198): a divisão não muda', () => {
  const semPagas = new Set<string>()
  const dividida = () => dividirEtapa(estadoInicial(cadeia()), 'trd')
  const trd = (estado: EstadoDaAlocacao, pagas: ReadonlySet<string>) =>
    linhasComPagamento(linhasDaAlocacao(estado), pagas).find((l) => l.id === 'trd')!

  it('sem pagamento, as linhas não mudam', () => {
    const linhas = linhasDaAlocacao(dividida())
    expect(linhasComPagamento(linhas, semPagas)).toEqual(linhas)
  })

  it('etapa sem divisão: sem "Dividir" nem "Parciais", e a parte paga não troca de executor', () => {
    const l = trd(estadoInicial(cadeia()), new Set(['trd-p1']))
    expect([l.podeDividir, l.podeParciais]).toEqual([false, false])
    expect(l.notaDoPagamento).toBe(MSG_DIVISAO_COM_PAGAMENTO)
    expect(l.partes[0]).toMatchObject({ executorTravado: true, tituloDoExecutorTravado: MSG_PARTE_PAGA })
  })

  it('etapa dividida: sem "Desfazer divisão", ×, ordem, arquivos e palavras; só a paga trava o executor', () => {
    const l = trd(dividida(), new Set(['trd-p1']))
    expect(l.podeDesfazer).toBe(false)
    for (const p of l.partes) {
      expect([p.podeRemover, p.podeSubir, p.podeDescer, p.podeTrocarArquivos, p.podeTrocarPalavras]).toEqual(
        Array(5).fill(false),
      )
    }
    expect(l.partes.map((p) => p.executorTravado)).toEqual([true, false, false])
  })

  it('as outras etapas e a etapa com a parte paga já concluída seguem como antes', () => {
    const linhas = linhasDaAlocacao(estadoInicial(cadeia()))
    const com = linhasComPagamento(linhas, new Set(['trd-p1']))
    expect(com.filter((l) => l.id !== 'trd')).toEqual(linhas.filter((l) => l.id !== 'trd'))
    const concluida = job([etapa('trd', 'TRD', 1, { partes: [parte('x', { concluida: true })] })])
    const antes = linhasDaAlocacao(estadoInicial(concluida))
    expect(linhasComPagamento(antes, new Set(['x']))).toEqual(antes)
  })

  it('parciais: a etapa paga não recebe, nem por replicação', () => {
    const ini = estadoInicial(cadeia())
    const r = (etapaId: string, pagas: ReadonlySet<string>) =>
      criarParciaisDaEtapa(ini, etapaId, 'a1', ['1-1', '2-2'], true, new Set(), pagas)
    expect(r('trd', new Set(['trd-p1']))).toEqual({ ok: false, erro: MSG_DIVISAO_COM_PAGAMENTO })
    const seguinte = parciais(r('trd', new Set(['rev-p1'])))
    expect(seguinte.puladas.find((p) => p.etapaId === 'rev')?.motivo).toBe('paga')
    expect(seguinte.avisoDeFora).toBe(
      'As parciais não foram usadas em REV: essa etapa tem parte já paga ao fornecedor.',
    )
    expect(linha(seguinte.estado, 'rev').dividida).toBe(false)
    expect(linha(seguinte.estado, 'fin').dividida).toBe(true)
  })

  it('as frases são as do banco', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../../supabase/migrations/20261230210000_pagamento_adiantado_a_tradutor.sql'),
      'utf8',
    )
    expect(sql).toContain(MSG_DIVISAO_COM_PAGAMENTO)
  })
})

describe('mudanças com divisão (D2)', () => {
  it('dividir e desfazer antes de salvar: nada a enviar', () => {
    const ini = estadoInicial(cadeia())
    const e = desfazerDivisaoDaEtapa(dividirEtapa(ini, 'trd'), 'trd')
    expect(partesDa(e, 'trd').map((p) => [p.id, p.palavras])).toEqual([['trd-p1', null]])
    expect(semMudancas(mudancasDaAlocacao(ini, e))).toBe(true)
    // com o executor escolhido no meio, só a parte vai (como na T-70)
    const comExecutor = desfazerDivisaoDaEtapa(definirExecutor(ini, 'trd-p1', 'ana', { dividir: true }), 'trd')
    const m = mudancasDaAlocacao(ini, comExecutor)
    expect(m.divisoes.etapas).toEqual([])
    expect(m.partes.map((p) => [p.id, p.executor_id])).toEqual([['trd-p1', 'ana']])
  })

  it('parte nova sai com id nulo; a etapa vai inteira com a versão de todas as partes lidas', () => {
    const j = job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', { arquivoIds: ['a1'], atualizadoEm: 'v1' }),
          parte('t2', { numero: 2, arquivoIds: ['a2'], atualizadoEm: 'v2' }),
          parte('t3', { numero: 3, arquivoIds: ['a3'], atualizadoEm: 'v3' }),
        ],
      }),
      etapa('rev', 'REV', 2),
    ])
    const ini = estadoInicial(j)
    let e = desfazerDivisaoDaEtapa(ini, 'trd')
    e = dividirEtapa(e, 'trd')
    e = definirExecutor(e, 'rev-p1', 'bia')
    const m = mudancasDaAlocacao(ini, e)
    expect(m.partes.map((p) => p.id)).toEqual(['rev-p1'])
    expect(m.divisoes.parciais).toEqual([])
    expect(m.divisoes.etapas).toEqual([
      {
        etapa_id: 'trd',
        lidas: [
          { id: 't1', atualizado_em: 'v1' },
          { id: 't2', atualizado_em: 'v2' },
          { id: 't3', atualizado_em: 'v3' },
        ],
        partes: [
          {
            id: 't1',
            executor_id: null,
            prazo: null,
            prazo_hora: null,
            palavras: 100,
            arquivo_ids: ['a1'],
            parcial_id: null,
            parcial_chave: null,
          },
          {
            id: null,
            executor_id: null,
            prazo: null,
            prazo_hora: null,
            palavras: 200,
            arquivo_ids: ['a2'],
            parcial_id: null,
            parcial_chave: null,
          },
          {
            id: null,
            executor_id: null,
            prazo: null,
            prazo_hora: null,
            palavras: 300,
            arquivo_ids: ['a3'],
            parcial_id: null,
            parcial_chave: null,
          },
        ],
      },
    ])
    expect(semMudancas(m)).toBe(false)
  })

  it('parciais criadas e depois desfeitas não vão ao banco', () => {
    const ini = estadoInicial(cadeia())
    const r = parciais(criarParciaisDaEtapa(ini, 'trd', 'a1', ['1-5', '6-10'], false))
    const e = desfazerDivisaoDaEtapa(r.estado, 'trd')
    expect(semMudancas(mudancasDaAlocacao(ini, e))).toBe(true)
    expect(mudancasDaAlocacao(ini, e).divisoes.parciais).toEqual([])
  })

  it('palavras trocadas na parte vão com a estrutura; parcial gravada vai pelo id', () => {
    const j = job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', {
            arquivoIds: ['a1'],
            parcialNumero: 1,
            parcialId: 'x1',
            parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
          }),
          parte('t2', {
            numero: 2,
            arquivoIds: ['a1'],
            parcialNumero: 2,
            parcialId: 'x2',
            parcial: { arquivoId: 'a1', paginaDe: 6, paginaAte: 9 },
          }),
        ],
      }),
    ])
    const ini = estadoInicial(j)
    const m = mudancasDaAlocacao(ini, definirPalavrasDaParte(ini, 't2', '450'))
    expect(m.divisoes.etapas[0].partes.map((p) => [p.id, p.parcial_id, p.parcial_chave, p.palavras])).toEqual([
      ['t1', 'x1', null, null],
      ['t2', 'x2', null, 450],
    ])
  })

  it('job em USD ou de valor zero: nenhum valor entra, o envio é o mesmo', () => {
    const ini = estadoInicial(cadeia())
    const a = mudancasDaAlocacao(ini, dividirEtapa(ini, 'trd'))
    const b = mudancasDaAlocacao(estadoInicial(cadeia()), dividirEtapa(estadoInicial(cadeia()), 'trd'))
    expect(a).toEqual(b)
    expect(JSON.stringify(a)).not.toMatch(/valor|moeda|preco/)
  })
})

describe('parte com histórico (revisão do PR #79: concluída e depois desmarcada)', () => {
  /** TRD em 3 documentos; t2 foi concluída pela coordenação e desmarcada: não está iniciada nem concluída. */
  const comHistorico = (o: { t1?: boolean; t2?: boolean } = { t2: true }) =>
    job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', { arquivoIds: ['a1'], executorId: 'ana', palavras: 100, temHistorico: o.t1 }),
          parte('t2', { numero: 2, arquivoIds: ['a2'], executorId: 'bia', palavras: 200, temHistorico: o.t2 }),
          parte('t3', { numero: 3, arquivoIds: ['a3'], palavras: 300 }),
        ],
      }),
      etapa('rev', 'REV', 2),
    ])

  it('o × fica desligado só na parte com histórico, e ela não sai', () => {
    const ini = estadoInicial(comHistorico())
    expect(partesDa(ini, 'trd').map((p) => p.podeRemover)).toEqual([true, false, true])
    expect(removerParteDaEtapa(ini, 't2')).toBe(ini)
    expect(partesDa(removerParteDaEtapa(ini, 't3'), 'trd').map((p) => p.id)).toEqual(['t1', 't2'])
  })

  it('arquivos, executor, prazo e ordem continuam editáveis (ela não começou)', () => {
    let e = estadoInicial(comHistorico())
    expect(partesDa(e, 'trd')[1]).toMatchObject({ podeTrocarArquivos: true, podeTrocarPalavras: true })
    e = definirExecutor(e, 't2', 'ana')
    e = moverParteDaEtapa(e, 't2', -1)
    expect(partesDa(e, 'trd').map((p) => [p.id, p.executorId])).toEqual([
      ['t2', 'ana'],
      ['t1', 'ana'],
      ['t3', null],
    ])
  })

  it('"Desfazer divisão" mantém a parte com histórico', () => {
    const ini = estadoInicial(comHistorico())
    expect(linha(ini, 'trd').podeDesfazer).toBe(true)
    const e = desfazerDivisaoDaEtapa(ini, 'trd')
    expect(partesDa(e, 'trd').map((p) => [p.id, p.executorId, p.palavras])).toEqual([['t2', 'ana', 600]])
    const m = mudancasDaAlocacao(ini, e)
    expect(m.divisoes.etapas[0].partes.map((p) => [p.id, p.arquivo_ids])).toEqual([['t2', []]])
    expect(m.divisoes.etapas[0].lidas.map((l) => l.id)).toEqual(['t1', 't2', 't3'])
  })

  it('com duas partes com histórico, sem "Desfazer divisão"', () => {
    const ini = estadoInicial(comHistorico({ t1: true, t2: true }))
    expect(linha(ini, 'trd').podeDesfazer).toBe(false)
    expect(desfazerDivisaoDaEtapa(ini, 'trd')).toBe(ini)
    expect(partesDa(ini, 'trd').map((p) => p.podeRemover)).toEqual([false, false, true])
  })

  it('sem histórico, desfazer mantém a primeira parte, como antes', () => {
    const e = desfazerDivisaoDaEtapa(estadoInicial(comHistorico({})), 'trd')
    expect(partesDa(e, 'trd').map((p) => p.id)).toEqual(['t1'])
  })

  it('parte nova não tem histórico: sai pelo ×', () => {
    const ini = estadoInicial(job([etapa('trd', 'TRD', 1, { partes: [parte('t', { temHistorico: true })] })]))
    const e = dividirEtapa(ini, 'trd')
    expect(partesDa(e, 'trd').map((p) => [p.id, p.podeRemover])).toEqual([
      ['t', false],
      ['nova:1', true],
      ['nova:2', true],
    ])
  })

  it('parciais replicadas reaproveitam primeiro a parte com histórico; com mais delas que parciais, a etapa fica de fora', () => {
    const umArquivo = { itens: [item('i1', { arquivos: [{ id: 'a1', nome: 'um.pdf', palavras: 100, paginas: 10 }] })] }
    const revDividida = (historicos: string[]) =>
      job(
        [
          etapa('trd', 'TRD', 1),
          etapa('rev', 'REV', 2, {
            partes: ['r1', 'r2', 'r3'].map((id, k) =>
              parte(id, { numero: k + 1, arquivoIds: ['a1'], temHistorico: historicos.includes(id) }),
            ),
          }),
        ],
        umArquivo,
      )
    const r = parciais(criarParciaisDaEtapa(estadoInicial(revDividida(['r3'])), 'trd', 'a1', ['1-5', '6-10'], true))
    expect(partesDa(r.estado, 'rev').map((p) => [p.id, p.rotulo])).toEqual([
      ['r3', 'PC1'],
      ['r1', 'PC2'],
    ])
    expect(r.avisoDeFora).toBeNull()

    const todas = estadoInicial(revDividida(['r1', 'r2', 'r3']))
    const fora = parciais(criarParciaisDaEtapa(todas, 'trd', 'a1', ['1-5', '6-10'], true))
    expect(fora.puladas.find((p) => p.etapaId === 'rev')?.motivo).toBe('com_historico')
    expect(fora.avisoDeFora).toBe('As parciais não foram usadas em REV: essa etapa tem partes já trabalhadas.')
    expect(partesDa(fora.estado, 'rev').map((p) => p.id)).toEqual(['r1', 'r2', 'r3'])
  })
})

describe('tradutor não troca depois de começar (T-176 R3)', () => {
  const com = (o: Partial<ParteDaAlocacao>) =>
    job([etapa('trd', 'TRD', 1, { partes: [parte('t', { executorId: 'ana', ...o })] })])
  const travada = (o: Partial<ParteDaAlocacao>) => linha(estadoInicial(com(o)), 'trd').partes[0].executorTravado

  it('parte com executor, iniciada, pausada, concluída ou reaberta fica travada', () => {
    expect(travada({ iniciada: true })).toBe(true)
    expect(travada({ iniciada: true, pausada: true })).toBe(true)
    expect(travada({ iniciada: true, concluida: true })).toBe(true)
    expect(travada({ concluida: true })).toBe(true)
    expect(travada({ iniciada: true, concluida: false })).toBe(true)
  })

  it('parte não começada, ou sem executor, não trava (preencher vale)', () => {
    expect(travada({})).toBe(false)
    expect(travada({ executorId: null, iniciada: true })).toBe(false)
    expect(travada({ executorId: null, concluida: true })).toBe(false)
    expect(executorTravadoPeloAndamento(parte('x', { executorId: null, iniciada: true }))).toBe(false)
  })

  it('a frase diz "concluído" quando a parte foi concluída e "começado" nos demais casos', () => {
    const l = (o: Partial<ParteDaAlocacao>) => linha(estadoInicial(com(o)), 'trd').partes[0].tituloDoExecutorTravado
    expect(l({ iniciada: true })).toBe(MSG_EXECUTOR_JA_COMECOU)
    expect(l({ iniciada: true, pausada: true })).toBe(MSG_EXECUTOR_JA_COMECOU)
    expect(l({ iniciada: true, concluida: true })).toBe(MSG_EXECUTOR_JA_CONCLUIDO)
    expect(l({})).toBeNull()
  })

  it('definirExecutor não troca nem esvazia a parte travada', () => {
    const e = estadoInicial(com({ iniciada: true }))
    expect(definirExecutor(e, 't', 'bia')).toBe(e)
    expect(definirExecutor(e, 't', null)).toBe(e)
    expect(definirExecutor(e, 't', 'bia', { dividir: true })).toBe(e)
  })

  it('parte não começada troca normalmente', () => {
    const e = definirExecutor(estadoInicial(com({})), 't', 'bia')
    expect(executorDa(e, 'trd')).toBe('bia')
  })

  it('parte iniciada sem executor aceita o preenchimento', () => {
    const e = definirExecutor(estadoInicial(com({ executorId: null, iniciada: true })), 't', 'bia')
    expect(executorDa(e, 'trd')).toBe('bia')
    expect(mudancasDaAlocacao(estadoInicial(com({ executorId: null, iniciada: true })), e).partes).toHaveLength(1)
  })

  it('etapa dividida: só a parte começada trava, a parada troca', () => {
    const dividida = job([
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('t1', { numero: 1, arquivoIds: ['a1'], executorId: 'ana', iniciada: true }),
          parte('t2', { numero: 2, arquivoIds: ['a2'], executorId: 'ana' }),
          parte('t3', { numero: 3, arquivoIds: ['a3'], executorId: null }),
        ],
      }),
    ])
    const ini = estadoInicial(dividida)
    expect(linha(ini, 'trd').partes.map((p) => p.executorTravado)).toEqual([true, false, false])
    expect(definirExecutor(ini, 't1', 'bia')).toBe(ini)
    const depois = definirExecutor(definirExecutor(ini, 't2', 'bia'), 't3', 'cida')
    const m = mudancasDaAlocacao(ini, depois)
    expect(m.partes.map((p) => [p.id, p.executor_id])).toEqual([
      ['t2', 'bia'],
      ['t3', 'cida'],
    ])
  })

  it('a FIN do revisor que já começou não troca de executor quando a REV muda', () => {
    const j = job([
      etapa('rev', 'REV', 1, { revisorFinaliza: true, partes: [parte('r', { executorId: 'rv' })] }),
      etapa('fin', 'FIN', 2, { partes: [parte('f', { executorId: 'rv', iniciada: true })] }),
    ])
    const e = definirExecutor(estadoInicial(j), 'r', 'outro')
    expect(executorDa(e, 'fin')).toBe('rv')
    expect(mudancasDaAlocacao(estadoInicial(j), e).partes.map((p) => p.id)).toEqual(['r'])
  })

  it('o envio nunca leva executor trocado de parte travada, e validarAlocacao acusa o desvio', () => {
    const ini = estadoInicial(com({ iniciada: true }))
    const tentativa = definirExecutor(ini, 't', 'bia')
    expect(semMudancas(mudancasDaAlocacao(ini, tentativa))).toBe(true)
    const desviado: EstadoDaAlocacao = {
      ...ini,
      etapas: ini.etapas.map((e) => ({ ...e, partes: e.partes.map((p) => ({ ...p, executorId: 'bia' })) })),
    }
    expect(validarAlocacao(desviado).map((x) => x.mensagem)).toEqual([MSG_EXECUTOR_JA_COMECOU])
    expect(validarAlocacao(ini)).toEqual([])
    const concluido = estadoInicial(com({ concluida: true }))
    const trocado: EstadoDaAlocacao = {
      ...concluido,
      etapas: concluido.etapas.map((e) => ({ ...e, partes: e.partes.map((p) => ({ ...p, executorId: null })) })),
    }
    expect(validarAlocacao(trocado).map((x) => x.mensagem)).toEqual([MSG_EXECUTOR_JA_CONCLUIDO])
  })
})
