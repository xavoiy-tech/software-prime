import { describe, expect, it } from 'vitest'
import { statusDoJob } from '../andamento'
import {
  type EntradaLeituraJob,
  etapasParaReplicar,
  type ItemDoJob,
  jobParaFila,
  type LinhaEtapa,
  type LinhaJob,
  type LinhaParcial,
  type LinhaParte,
  type LinhaTipoEtapa,
} from './leitura'

// ---------------------------------------------------------------------------
// Construtores de linhas

const JOB = 'job-1'

const job = (x: Partial<LinhaJob> = {}): LinhaJob => ({
  id: JOB,
  prazo: '2026-12-20',
  prazo_hora: '14:30:00',
  pronto_em: null,
  liberado_em: null,
  cancelado_em: null,
  aprovacao_desfeita_em: null,
  ...x,
})

const etapa = (id: string, x: Partial<LinhaEtapa> = {}): LinhaEtapa => ({
  id,
  job_id: JOB,
  item_id: 'item-1',
  destino_id: 'dest-1',
  etapa_cod: 'TRD',
  cadeia: 1,
  ordem: 1,
  revisao_paralela: false,
  revisor_finaliza: false,
  rodada: 1,
  origem: 'gerada',
  removida_em: null,
  desfeita_em: null,
  ...x,
})

const parte = (id: string, etapaId: string, x: Partial<LinhaParte> = {}): LinhaParte => ({
  id,
  etapa_id: etapaId,
  numero: 1,
  parcial_id: null,
  executor_id: null,
  prazo: null,
  prazo_hora: null,
  palavras: null,
  palavras_contadas: null,
  priorizada_em: null,
  iniciada_em: null,
  pausada: false,
  concluida_em: null,
  ...x,
})

const tipo = (codigo: string, x: Partial<LinhaTipoEtapa> = {}): LinhaTipoEtapa => ({
  codigo,
  conta_como_tarefa: false,
  mostra_imagens: false,
  replica_parcial: true,
  ...x,
})

const arquivo = (id: string, ordem: number, x: Partial<ItemDoJob['arquivos'][number]> = {}) => ({
  id,
  ordem,
  nome: `${id}.pdf`,
  paginas: 10,
  palavras: 100,
  palavras_word: null,
  selecao_paginas: null,
  ...x,
})

const item = (x: Partial<ItemDoJob> = {}): ItemDoJob => ({
  id: 'item-1',
  palavras: 900,
  formatacao: null,
  imagens: null,
  arquivos: [arquivo('a1', 0), arquivo('a2', 1), arquivo('a3', 2)],
  ...x,
})

const parcial = (id: string, numero: number, x: Partial<LinhaParcial> = {}): LinhaParcial => ({
  id,
  job_id: JOB,
  item_id: 'item-1',
  arquivo_id: 'a1',
  numero,
  pagina_de: 1,
  pagina_ate: 5,
  ...x,
})

const entrada = (x: Partial<EntradaLeituraJob> = {}): EntradaLeituraJob => ({
  job: job(),
  etapas: [etapa('e1')],
  partes: [parte('p1', 'e1')],
  parteArquivos: [],
  parciais: [],
  tiposEtapa: [tipo('TRD'), tipo('REV'), tipo('PR JUR', { conta_como_tarefa: true, mostra_imagens: true })],
  itens: [item()],
  tipoDoExecutor: new Map(),
  ...x,
})

// ---------------------------------------------------------------------------

describe('jobParaFila: ordem', () => {
  it('etapas saem por ordem e partes por número', () => {
    const r = jobParaFila(
      entrada({
        etapas: [etapa('e2', { ordem: 2, etapa_cod: 'REV' }), etapa('e1', { ordem: 1 })],
        partes: [parte('p2', 'e1', { numero: 2 }), parte('p1', 'e1', { numero: 1 }), parte('p3', 'e2')],
      }),
    )
    expect(r.etapas.map((e) => e.id)).toEqual(['e1', 'e2'])
    expect(r.etapas[0].partes.map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(r.etapas[1].partes.map((p) => p.id)).toEqual(['p3'])
  })

  it('arquivos da parte na ordem do item, não na de gravação', () => {
    const r = jobParaFila(
      entrada({
        parteArquivos: [
          { parte_id: 'p1', arquivo_id: 'a3' },
          { parte_id: 'p1', arquivo_id: 'a1' },
        ],
      }),
    )
    expect(r.etapas[0].partes[0].arquivoIds).toEqual(['a1', 'a3'])
  })

  it('ignora etapas e parciais de outro job', () => {
    const r = jobParaFila(
      entrada({
        etapas: [etapa('e1'), etapa('x', { job_id: 'outro' })],
        parciais: [parcial('pc', 1, { job_id: 'outro' })],
      }),
    )
    expect(r.etapas.map((e) => e.id)).toEqual(['e1'])
    expect(r.itens[0].parciais).toEqual([])
  })
})

describe('jobParaFila: divisão e parciais', () => {
  it('etapa sem divisão: arquivoIds vazio e sem parcial', () => {
    const p = jobParaFila(entrada()).etapas[0].partes[0]
    expect(p.arquivoIds).toEqual([])
    expect(p.parcialNumero).toBeNull()
  })

  it('parte de parcial: número e o arquivo da parcial; parciais do item montadas', () => {
    const r = jobParaFila(
      entrada({
        partes: [parte('p1', 'e1', { parcial_id: 'pc1' }), parte('p2', 'e1', { numero: 2, parcial_id: 'pc2' })],
        parciais: [parcial('pc2', 2, { pagina_de: 6, pagina_ate: 10 }), parcial('pc1', 1)],
      }),
    )
    const [p1, p2] = r.etapas[0].partes
    expect(p1).toMatchObject({ parcialNumero: 1, arquivoIds: ['a1'] })
    expect(p2).toMatchObject({ parcialNumero: 2, arquivoIds: ['a1'] })
    expect(r.itens[0].parciais).toEqual([
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
      { numero: 2, arquivoId: 'a1', paginaDe: 6, paginaAte: 10 },
    ])
  })

  it('parciais antigas (divisão refeita) e as só de etapa removida ficam fora da fila', () => {
    const r = jobParaFila(
      entrada({
        etapas: [etapa('e1'), etapa('e2', { ordem: 2, etapa_cod: 'REV', removida_em: '2026-12-07T10:00:00Z' })],
        partes: [
          parte('p1', 'e1', { parcial_id: 'novo1' }),
          parte('p2', 'e1', { numero: 2, parcial_id: 'novo2' }),
          parte('p3', 'e2', { parcial_id: 'removida' }),
        ],
        parciais: [
          // primeira divisão: PC1 p. 1-6 e PC2 p. 7-10 (ninguém usa mais)
          parcial('velho1', 1, { pagina_de: 1, pagina_ate: 6 }),
          parcial('velho2', 2, { pagina_de: 7, pagina_ate: 10 }),
          // divisão refeita: PC1 p. 1-3 e PC2 p. 4-10
          parcial('novo1', 1, { pagina_de: 1, pagina_ate: 3 }),
          parcial('novo2', 2, { pagina_de: 4, pagina_ate: 10 }),
          parcial('removida', 3, { pagina_de: 11, pagina_ate: 12 }),
        ],
      }),
    )
    expect(r.itens[0].parciais).toEqual([
      { numero: 1, arquivoId: 'a1', paginaDe: 1, paginaAte: 3 },
      { numero: 2, arquivoId: 'a1', paginaDe: 4, paginaAte: 10 },
    ])
  })

  it('duas parciais "PC1" do mesmo arquivo em etapas diferentes: cada parte leva o próprio intervalo (T-71 R11)', () => {
    const r = jobParaFila(
      entrada({
        etapas: [etapa('e1'), etapa('e2', { ordem: 2, etapa_cod: 'REV' })],
        partes: [
          parte('p1', 'e1', { parcial_id: 't1' }),
          parte('p2', 'e1', { numero: 2, parcial_id: 't2' }),
          parte('p3', 'e2', { parcial_id: 'r1' }),
          parte('p4', 'e2', { numero: 2, parcial_id: 'r2' }),
        ],
        parciais: [
          parcial('antiga', 1, { pagina_de: 1, pagina_ate: 2 }),
          parcial('t1', 1, { pagina_de: 1, pagina_ate: 5 }),
          parcial('t2', 2, { pagina_de: 6, pagina_ate: 10 }),
          parcial('r1', 1, { pagina_de: 1, pagina_ate: 8 }),
          parcial('r2', 2, { pagina_de: 9, pagina_ate: 10 }),
        ],
      }),
    )
    expect(r.etapas.map((e) => e.partes.map((p) => [p.parcialNumero, p.parcialId, p.parcial?.paginaAte]))).toEqual([
      [
        [1, 't1', 5],
        [2, 't2', 10],
      ],
      [
        [1, 'r1', 8],
        [2, 'r2', 10],
      ],
    ])
    // A parcial antiga, sem uso, não aparece.
    expect(r.itens[0].parciais.map((p) => p.paginaAte)).toEqual([5, 8, 10, 10])
    expect(r.etapas.map((e) => e.replicaParcial)).toEqual([true, true])
  })

  it('arquivos do item: ordem, palavras (digitadas, depois Word) e páginas com a seleção', () => {
    const r = jobParaFila(
      entrada({
        itens: [
          item({
            arquivos: [
              arquivo('b', 1, { palavras: null, palavras_word: 50, selecao_paginas: '1-3' }),
              arquivo('a', 0, { paginas: null, nome: null }),
            ],
          }),
        ],
      }),
    )
    expect(r.itens[0].arquivos).toEqual([
      { id: 'a', nome: '', palavras: 100, paginas: 0, paginasTotais: 0 },
      { id: 'b', nome: 'b.pdf', palavras: 50, paginas: 3, paginasTotais: 10 },
    ])
  })
})

describe('jobParaFila: andamento da parte', () => {
  it('instantes nulos', () => {
    const p = jobParaFila(entrada()).etapas[0].partes[0]
    expect(p).toMatchObject({
      iniciada: false,
      concluida: false,
      pausada: false,
      iniciadaEm: null,
      concluidaEm: null,
      priorizadaEm: null,
      palavrasContadas: null,
      prazo: null,
      hora: null,
    })
  })

  it('instantes preenchidos, pausa, prazo com hora e palavras contadas 0 continuam 0', () => {
    const p = jobParaFila(
      entrada({
        partes: [
          parte('p1', 'e1', {
            iniciada_em: '2026-12-07T12:00:00Z',
            concluida_em: '2026-12-08T15:00:00Z',
            priorizada_em: '2026-12-07T11:00:00Z',
            pausada: true,
            palavras: 300,
            palavras_contadas: 0,
            prazo: '2026-12-10',
            prazo_hora: '09:15:00',
          }),
        ],
      }),
    ).etapas[0].partes[0]
    expect(p).toMatchObject({
      iniciada: true,
      concluida: true,
      pausada: true,
      iniciadaEm: '2026-12-07T12:00:00Z',
      concluidaEm: '2026-12-08T15:00:00Z',
      priorizadaEm: '2026-12-07T11:00:00Z',
      palavras: 300,
      palavrasContadas: 0,
      prazo: '2026-12-10',
      hora: '09:15',
    })
  })

  it('executor externo, interno e parte sem executor', () => {
    const r = jobParaFila(
      entrada({
        partes: [
          parte('p1', 'e1', { executor_id: 'ext' }),
          parte('p2', 'e1', { numero: 2, executor_id: 'int' }),
          parte('p3', 'e1', { numero: 3 }),
        ],
        tipoDoExecutor: new Map([
          ['ext', 'EXT'],
          ['int', 'INT'],
        ]),
      }),
    )
    expect(r.etapas[0].partes.map((p) => [p.executorId, p.executorExterno])).toEqual([
      ['ext', true],
      ['int', false],
      [null, false],
    ])
  })
})

describe('jobParaFila: etapa', () => {
  it('removida, correção e rodada', () => {
    const r = jobParaFila(
      entrada({
        etapas: [
          etapa('e1', { removida_em: '2026-12-07T10:00:00Z' }),
          etapa('e2', { ordem: 2, origem: 'correcao' }),
          etapa('e3', { ordem: 3, origem: 'rodada', rodada: 2, etapa_cod: 'REV' }),
          etapa('e4', { ordem: 4, origem: 'manual' }),
          etapa('e5', { ordem: 5 }),
        ],
        partes: ['e1', 'e2', 'e3', 'e4', 'e5'].map((e) => parte(`p-${e}`, e)),
      }),
    )
    expect(r.etapas.map((e) => [e.removida, e.correcao, e.rodada])).toEqual([
      [true, false, 1],
      [false, true, 1],
      [false, false, 2],
      [false, false, 1],
      [false, false, 1],
    ])
  })

  it('leva quem pediu a correção e a marca "com erros" (T-76)', () => {
    const r = jobParaFila(
      entrada({
        etapas: [
          etapa('e1', { etapa_cod: 'REV', com_erros: true }),
          etapa('e2', { ordem: 2, origem: 'correcao', correcao_de_id: 'e1' }),
        ],
        partes: ['e1', 'e2'].map((e) => parte(`p-${e}`, e)),
      }),
    )
    expect(r.etapas.map((e) => [e.comErros, e.correcaoDeId])).toEqual([
      [true, null],
      [false, 'e1'],
    ])
  })

  it('marcas vêm do tipo de etapa; palavras padrão do item; preparação sem destino', () => {
    const r = jobParaFila(
      entrada({
        etapas: [etapa('e1', { etapa_cod: 'PR JUR', destino_id: null, revisor_finaliza: true, cadeia: 2 })],
      }),
    )
    expect(r.etapas[0]).toMatchObject({
      contaEmTarefas: true,
      mostraImagens: true,
      palavrasPadrao: 900,
      destinoId: null,
      revisorFinaliza: true,
      cadeia: 2,
      itemId: 'item-1',
    })
  })

  it('o código da etapa não decide nada: outra sigla com as mesmas marcas dá o mesmo resultado', () => {
    const r = jobParaFila(
      entrada({
        etapas: [etapa('e1', { etapa_cod: 'NOVA' })],
        tiposEtapa: [tipo('NOVA', { conta_como_tarefa: true, mostra_imagens: true })],
      }),
    )
    expect(r.etapas[0]).toMatchObject({ contaEmTarefas: true, mostraImagens: true })
  })

  it('tipo de etapa ausente é erro', () => {
    expect(() => jobParaFila(entrada({ tiposEtapa: [] }))).toThrow('Tipo de etapa TRD')
  })

  it('imagens do item só com formatação de imagens e quantidade positiva', () => {
    const ler = (formatacao: string | null, imagens: number | null) =>
      jobParaFila(entrada({ itens: [item({ formatacao, imagens })] })).itens[0].imagens
    expect(ler('imagens_diagramadas', 12)).toBe(12)
    expect(ler('imagens_texto_corrido', 4)).toBe(4)
    expect(ler('diagramacao', 12)).toBeNull()
    expect(ler(null, 12)).toBeNull()
    expect(ler('imagens_diagramadas', 0)).toBeNull()
    expect(ler('imagens_diagramadas', null)).toBeNull()
  })
})

describe('jobParaFila: job', () => {
  it('em produção, com prazo e hora curta', () => {
    const r = jobParaFila(entrada())
    expect(r).toMatchObject({
      id: JOB,
      prazo: '2026-12-20',
      prazoHora: '14:30',
      liberado: false,
      cancelado: false,
      emStandBy: false,
      motivoStandBy: null,
    })
  })

  it('o clique da coordenação (pronto_em) chega como `prontoMarcado`', () => {
    expect(jobParaFila(entrada()).prontoMarcado).toBe(false)
    expect(jobParaFila(entrada({ job: job({ pronto_em: '2026-12-09T10:00:00Z' }) })).prontoMarcado).toBe(true)
  })

  it('liberado, cancelado e stand by (parâmetro) chegam ao status', () => {
    expect(statusDoJob(jobParaFila(entrada({ job: job({ liberado_em: '2026-12-09T10:00:00Z' }) }))).tipo).toBe(
      'liberado',
    )
    expect(statusDoJob(jobParaFila(entrada({ job: job({ cancelado_em: '2026-12-09T10:00:00Z' }) }))).tipo).toBe(
      'cancelado',
    )
    const st = jobParaFila(entrada({ emStandBy: true, motivoStandBy: 'aguardando cliente' }))
    expect(st).toMatchObject({ emStandBy: true, motivoStandBy: 'aguardando cliente' })
    expect(statusDoJob(st).tipo).toBe('stand_by')
  })

  it('aprovação desfeita não é job: erro', () => {
    const e = entrada({ job: job({ aprovacao_desfeita_em: '2026-12-07T10:00:00Z' }) })
    expect(() => jobParaFila(e)).toThrow('desfeita')
    expect(() => etapasParaReplicar(e)).toThrow('desfeita')
  })

  it('etapa desfeita conta como removida', () => {
    const r = jobParaFila(entrada({ etapas: [etapa('e1', { desfeita_em: '2026-12-07T10:00:00Z' })] }))
    expect(r.etapas[0].removida).toBe(true)
  })

  it('não altera a entrada e não devolve valor em dinheiro', () => {
    const e = entrada({
      etapas: [etapa('e2', { ordem: 2 }), etapa('e1')],
      partes: [parte('p2', 'e2'), parte('p1', 'e1')],
      parteArquivos: [
        { parte_id: 'p1', arquivo_id: 'a2' },
        { parte_id: 'p1', arquivo_id: 'a1' },
      ],
    })
    const copia = structuredClone({ ...e, tipoDoExecutor: undefined })
    const r = jobParaFila(e)
    etapasParaReplicar(e)
    expect({ ...e, tipoDoExecutor: undefined }).toEqual(copia)
    expect(JSON.stringify(r)).not.toMatch(/valor|moeda|preco|centavos/i)
  })
})

describe('etapasParaReplicar', () => {
  it('monta as etapas com a marca replica_parcial e as partes', () => {
    const r = etapasParaReplicar(
      entrada({
        etapas: [etapa('e2', { ordem: 2, etapa_cod: 'REV', removida_em: '2026-12-07T10:00:00Z' }), etapa('e1')],
        partes: [
          parte('p1', 'e1', { parcial_id: 'pc1', executor_id: 'x', iniciada_em: '2026-12-07T12:00:00Z' }),
          parte('p2', 'e2', { prazo: '2026-12-10', prazo_hora: '18:00:00', palavras: 40 }),
        ],
        parciais: [parcial('pc1', 1)],
        tiposEtapa: [tipo('TRD'), tipo('REV', { replica_parcial: false })],
      }),
    )
    expect(r).toEqual([
      {
        id: 'e1',
        itemId: 'item-1',
        destinoId: 'dest-1',
        ordem: 1,
        replicaParcial: true,
        removida: false,
        partes: [
          {
            id: 'p1',
            arquivoIds: ['a1'],
            parcialNumero: 1,
            parcial: { arquivoId: 'a1', paginaDe: 1, paginaAte: 5 },
            executorId: 'x',
            prazo: null,
            hora: null,
            palavras: null,
            iniciada: true,
            pausada: false,
            concluida: false,
          },
        ],
      },
      {
        id: 'e2',
        itemId: 'item-1',
        destinoId: 'dest-1',
        ordem: 2,
        replicaParcial: false,
        removida: true,
        partes: [
          {
            id: 'p2',
            arquivoIds: [],
            parcialNumero: null,
            parcial: null,
            executorId: null,
            prazo: '2026-12-10',
            hora: '18:00',
            palavras: 40,
            iniciada: false,
            pausada: false,
            concluida: false,
          },
        ],
      },
    ])
  })

  it('etapa sem item num job ativo é erro', () => {
    expect(() => etapasParaReplicar(entrada({ etapas: [etapa('e1', { item_id: null })] }))).toThrow('sem item')
  })
})
