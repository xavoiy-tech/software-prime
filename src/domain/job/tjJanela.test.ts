import { describe, expect, it } from 'vitest'
import type { EtapaParaAndamento } from '../andamento'
import {
  type BlocoDeTj,
  type CatalogoDoTj,
  type ContextoDoBloco,
  type LinhaDoUsadoNoBanco,
  mudancasDoTj,
  mudarAte,
  mudarDe,
  mudarLivro,
  numeroDoJobDoTj,
  numerosDoRascunho,
  type RascunhoDeTj,
  type RegistroDeTj,
  rascunhoDosRegistros,
  rascunhosDepoisDaLeitura,
  rascunhosIniciais,
  situacaoDoBlocoNaJanela,
  sugestaoDeNumero,
  type TjUsado,
  textoDoTjNoResumo,
  tjUsadoDeLinha,
  ultimoLivro,
  usadosParaOBloco,
} from './tj'

// Parte C (T-75): o que a janela do job usa. Dados inventados; os códigos dos idiomas só têm as marcas.
const idiomas: CatalogoDoTj = new Map([
  ['en', { exigeTj: true, soNaAssinatura: false }],
  ['es', { exigeTj: true, soNaAssinatura: true }],
])

const bloco = (x: Partial<BlocoDeTj> = {}): BlocoDeTj => ({
  itemId: 'i1',
  destinoId: 'd1',
  idioma: 'en',
  quantidade: 2,
  arquivos: [],
  ...x,
})

const registro = (ordem: number, numero: number, x: Partial<RegistroDeTj> = {}): RegistroDeTj => ({
  id: `t${x.destinoId ?? 'd1'}-${numero}`,
  itemId: 'i1',
  destinoId: 'd1',
  ordem,
  numero,
  livro: 'B-2026',
  juramentadoId: null,
  folhaInicial: null,
  folhaFinal: null,
  gravadoEm: '2026-12-01T10:00:00Z',
  atualizadoEm: '2026-12-01T10:00:00Z',
  ...x,
})

const usado = (numero: number, x: Partial<TjUsado> = {}): TjUsado => ({
  destinoId: 'outro',
  numero,
  livro: 'B-2026',
  juramentadoId: null,
  gravadoEm: '2026-12-01T10:00:00Z',
  jobNumero: 12345,
  idioma: 'en',
  jobCancelado: false,
  ...x,
})

const ass = (
  destinoId: string,
  executorId: string | null,
  x: Partial<EtapaParaAndamento> = {},
): EtapaParaAndamento => ({
  id: `ass-${destinoId}`,
  etapaCod: 'ASS',
  itemId: 'i1',
  destinoId,
  cadeia: 1,
  ordem: 1,
  revisaoParalela: false,
  partes: [{ id: 'p', executorId, executorExterno: false, iniciada: false, pausada: false, concluida: false }],
  ...x,
})

const contexto = { jobNumero: 200, agora: '2026-12-11T12:00:00Z' }

const vazio = (livro = ''): RascunhoDeTj => rascunhoDosRegistros([], 2, livro)

describe('juramentado do TJ digitado antes de escolher quem assina (revisão do PR #102)', () => {
  const blocos = [bloco()]
  const gravados = [registro(1, 609), registro(2, 610)]
  const inicial = new Map([['d1', rascunhoDosRegistros(gravados, 2)]])

  it('bloco gravado sem juramentado e com executor na ASS vai ao banco mesmo sem mudar os campos', () => {
    const r = mudancasDoTj(blocos, gravados, inicial, inicial, [ass('d1', 'jur1')])
    expect(r).toHaveLength(1)
    expect(r[0]!.esperado).toHaveLength(2)
    expect(r[0]!.tjs.map((t) => t.numero)).toEqual([609, 610])
  })

  it('não vai de novo quando o TJ já está com o juramentado de agora', () => {
    const comJuramentado = gravados.map((g) => ({ ...g, juramentadoId: 'jur1' }))
    expect(mudancasDoTj(blocos, comJuramentado, inicial, inicial, [ass('d1', 'jur1')])).toEqual([])
  })

  it('sem executor na ASS, com dois ou em outro destino, nada vai', () => {
    expect(mudancasDoTj(blocos, gravados, inicial, inicial, [ass('d1', null)])).toEqual([])
    expect(mudancasDoTj(blocos, gravados, inicial, inicial, [ass('d2', 'jur1')])).toEqual([])
    const doisExecutores = ass('d1', 'jur1', {
      partes: [
        { id: 'p1', executorId: 'jur1', executorExterno: false, iniciada: false, pausada: false, concluida: false },
        { id: 'p2', executorId: 'jur2', executorExterno: false, iniciada: false, pausada: false, concluida: false },
      ],
    })
    expect(mudancasDoTj(blocos, gravados, inicial, inicial, [doisExecutores])).toEqual([])
  })

  it('bloco sem TJ gravado não vai só por causa do executor', () => {
    const semGravados = new Map([['d1', vazio('B-2026')]])
    expect(mudancasDoTj(blocos, [], semGravados, semGravados, [ass('d1', 'jur1')])).toEqual([])
  })

  it('o aviso de repetido e a próxima sugestão passam a considerar o livro de quem assina', () => {
    // TJ 0612 gravado antes da alocação (sem juramentado) e agora no livro do juramentado A, em outro idioma.
    const outros = [usado(139, { juramentadoId: 'B' })]
    const gravadoSemJuramentado = [registro(1, 612, { destinoId: 'd2', itemId: 'i2' })]
    const blocos2 = [bloco(), bloco({ itemId: 'i2', destinoId: 'd2', idioma: 'es' })]
    const gravadosRascunhos = rascunhosIniciais(
      blocos2,
      gravadoSemJuramentado,
      outros,
      [ass('d2', 'A', { itemId: 'i2' })],
      contexto,
    )
    const doBloco1 = usadosParaOBloco(
      blocos2[0]!,
      blocos2,
      gravadosRascunhos,
      outros,
      [ass('d2', 'A', { itemId: 'i2' })],
      contexto,
    )
    // Para o juramentado B, o 0612 do A em outro idioma não conta: próximo = 0140.
    expect(doBloco1.find((u) => u.numero === 612)?.juramentadoId).toBe('A')
    const sugerido = sugestaoDeNumero(vazio('B-2026'), {
      quantidade: 2,
      usados: doBloco1,
      juramentadoId: 'B',
      idioma: 'en',
    })
    expect(sugerido?.numero).toBe(140)
  })
})

describe('usados para sugerir ao bloco', () => {
  const dois = [bloco(), bloco({ itemId: 'i2', destinoId: 'd2' })]

  it('o próprio bloco gravado não conta; os outros blocos da janela contam, pelo que está digitado', () => {
    const doBanco = [usado(609, { destinoId: 'd1' }), usado(700, { destinoId: 'd2' }), usado(50)]
    const rascunhos = new Map([
      ['d1', rascunhoDosRegistros([registro(1, 609), registro(2, 610)], 2)],
      [
        'd2',
        {
          de: '0800',
          ate: '0801',
          livro: 'B-2026',
          folhas: [],
        },
      ],
    ])
    const usados = usadosParaOBloco(dois[0]!, dois, rascunhos, doBanco, [], contexto)
    expect(usados.map((u) => u.numero).sort((a, b) => a - b)).toEqual([50, 800, 801])
    expect(usados.find((u) => u.numero === 800)).toMatchObject({ jobNumero: 200, destinoId: 'd2' })
  })

  it('dois blocos novos no mesmo livro não recebem a mesma sugestão', () => {
    const rascunhos = new Map([
      ['d1', { de: '0612', ate: '0613', livro: 'B-2026', folhas: [] }],
      ['d2', vazio('B-2026')],
    ])
    const doSegundo = usadosParaOBloco(dois[1]!, dois, rascunhos, [usado(611)], [], contexto)
    const ctx = { quantidade: 2, usados: doSegundo, juramentadoId: null, idioma: 'en' }
    expect(sugestaoDeNumero(vazio('B-2026'), ctx)?.numero).toBe(614)
  })

  it('o número digitado em outro bloco da janela é avisado como repetido', () => {
    const rascunhos = new Map([
      ['d1', { de: '0612', ate: '0613', livro: 'B-2026', folhas: [] }],
      ['d2', { de: '0613', ate: '0614', livro: 'b-2026', folhas: [] }],
    ])
    const doSegundo = usadosParaOBloco(dois[1]!, dois, rascunhos, [], [], contexto)
    expect(doSegundo.map((u) => u.numero)).toEqual([612, 613])
  })

  it('digitação fora do normal não entra nas sugestões', () => {
    const rascunhos = new Map([
      ['d1', vazio('B-2026')],
      ['d2', { de: '1', ate: '999999', livro: 'B-2026', folhas: [] }],
    ])
    expect(usadosParaOBloco(dois[0]!, dois, rascunhos, [], [], contexto)).toEqual([])
  })
})

describe('campos iniciais e depois de reler', () => {
  it('bloco sem TJ vem com o último livro do juramentado; com TJ, com o que está gravado', () => {
    const usados = [
      usado(10, { livro: 'A-2026', juramentadoId: 'A', gravadoEm: '2026-12-02T10:00:00Z' }),
      usado(20, { livro: 'B-2026', juramentadoId: 'B', gravadoEm: '2026-12-03T10:00:00Z' }),
    ]
    const blocos = [bloco(), bloco({ itemId: 'i2', destinoId: 'd2' })]
    const inicial = rascunhosIniciais(
      blocos,
      [registro(1, 609, { destinoId: 'd2', itemId: 'i2' }), registro(2, 610, { destinoId: 'd2', itemId: 'i2' })],
      usados,
      [ass('d1', 'A'), ass('d2', 'B', { itemId: 'i2' })],
      contexto,
    )
    expect(inicial.get('d1')).toMatchObject({ de: '', livro: 'A-2026' })
    expect(inicial.get('d2')).toMatchObject({ de: '0609', ate: '0610', livro: 'B-2026' })
  })

  it('o bloco que ninguém mexeu mostra o gravado de agora; o que foi digitado continua', () => {
    const blocos = [bloco(), bloco({ itemId: 'i2', destinoId: 'd2' })]
    const antes = new Map([
      ['d1', vazio('B-2026')],
      ['d2', vazio('B-2026')],
    ])
    const atual = new Map([
      ['d1', { ...vazio('B-2026'), de: '0700', ate: '0701' }],
      ['d2', vazio('B-2026')],
    ])
    const depois = new Map([
      ['d1', rascunhoDosRegistros([registro(1, 650), registro(2, 651)], 2)],
      ['d2', rascunhoDosRegistros([registro(1, 800, { destinoId: 'd2' }), registro(2, 801, { destinoId: 'd2' })], 2)],
    ])
    const r = rascunhosDepoisDaLeitura(blocos, antes, atual, depois)
    expect(r.get('d1')).toMatchObject({ de: '0700', ate: '0701' })
    expect(r.get('d2')).toMatchObject({ de: '0800', ate: '0801' })
  })

  it('o livro digitado num bloco ainda sem número não se perde', () => {
    const antes = new Map([['d1', vazio('')]])
    const atual = new Map([['d1', vazio('C-2026')]])
    const depois = new Map([['d1', vazio('')]])
    expect(rascunhosDepoisDaLeitura([bloco()], antes, atual, depois).get('d1')!.livro).toBe('C-2026')
  })
})

describe('digitar nos campos (R3, R6, R7)', () => {
  const ctx = (x: Partial<ContextoDoBloco> = {}): ContextoDoBloco => ({
    quantidade: 2,
    usados: [],
    juramentadoId: null,
    idioma: 'en',
    ...x,
  })
  const historico = [usado(611)]

  it('o "de" preenche o "até" e não preenche folha nenhuma', () => {
    const r = mudarDe(vazio('B-2026'), '0612', ctx({ usados: historico }))
    expect(r).toMatchObject({ de: '0612', ate: '0613' })
    expect(r.folhas).toEqual(vazio().folhas)
  })

  it('sem número válido no "de", o "até" se apaga', () => {
    const r = mudarDe(mudarDe(vazio('B-2026'), '0612', ctx()), '', ctx())
    expect(r.ate).toBe('')
  })

  it('trocar o livro ou o número não mexe nas folhas gravadas', () => {
    const gravado = rascunhoDosRegistros([registro(1, 609, { folhaInicial: 7, folhaFinal: 8 }), registro(2, 610)], 2)
    expect(mudarLivro(gravado, 'C-2026').folhas).toEqual(gravado.folhas)
    expect(mudarDe(gravado, '0700', ctx({ usados: historico })).folhas).toEqual(gravado.folhas)
  })

  it('o "até" é livre', () => {
    expect(mudarAte(vazio('B-2026'), '0620').ate).toBe('0620')
  })

  it('a sugestão do próximo número só aparece com o "de" vazio e com histórico no livro', () => {
    expect(sugestaoDeNumero(vazio('B-2026'), ctx({ usados: historico }))).toEqual({
      numero: 612,
      texto: 'Próximo número livre no livro B-2026: 0612',
    })
    expect(sugestaoDeNumero({ ...vazio('B-2026'), de: '0612' }, ctx({ usados: historico }))).toBeNull()
    expect(sugestaoDeNumero(vazio('B-2026'), ctx())).toBeNull()
    expect(sugestaoDeNumero(vazio(''), ctx({ usados: historico }))).toBeNull()
  })
})

describe('números de TJ do bloco, um por arquivo (T-194)', () => {
  const digitado = (de: string, ate: string): RascunhoDeTj => ({ ...vazio('B-2026'), de, ate })

  it('com a quantidade certa, um número por arquivo', () => {
    expect(numerosDoRascunho(digitado('0612', '0613'), 2)).toEqual([612, 613])
    expect(numerosDoRascunho(digitado('0612', '0612'), 1)).toEqual([612])
    expect(numerosDoRascunho(digitado('0612', ''), 1)).toEqual([612])
  })

  it('sem a conferência certa, nenhum número', () => {
    expect(numerosDoRascunho(digitado('0612', '0614'), 2)).toEqual([])
    expect(numerosDoRascunho(digitado('0612', ''), 2)).toEqual([])
    expect(numerosDoRascunho(vazio('B-2026'), 2)).toEqual([])
    expect(numerosDoRascunho(digitado('abc', 'abd'), 2)).toEqual([])
    expect(numerosDoRascunho(digitado('0612', 'x'), 2)).toEqual([])
  })
})

describe('folhas gravadas, sem campo na tela (T-192)', () => {
  const blocos = [bloco()]
  const gravados = [registro(1, 609, { folhaInicial: 7, folhaFinal: 8 }), registro(2, 610, { folhaInicial: 9 })]
  const inicial = new Map([['d1', rascunhoDosRegistros(gravados, 2)]])
  const ctx: ContextoDoBloco = { quantidade: 2, usados: [], juramentadoId: null, idioma: 'en' }
  const salvar = (r: RascunhoDeTj) => mudancasDoTj(blocos, gravados, inicial, new Map([['d1', r]]))
  const folhasDe = (r: RascunhoDeTj) => salvar(r)[0]!.tjs.map((t) => [t.folha_inicial, t.folha_final])
  const mantidas = [
    [7, 8],
    [9, null],
  ]

  it('mudar o número manda as mesmas folhas', () => {
    expect(folhasDe(mudarDe(inicial.get('d1')!, '0700', ctx))).toEqual(mantidas)
  })

  it('mudar o livro manda as mesmas folhas', () => {
    expect(folhasDe(mudarLivro(inicial.get('d1')!, 'C-2026'))).toEqual(mantidas)
  })

  it('apagar e digitar de novo o número, antes de salvar, não perde as folhas', () => {
    const apagado = mudarDe(inicial.get('d1')!, '', ctx)
    expect(folhasDe(mudarDe(apagado, '0700', ctx))).toEqual(mantidas)
  })

  it('salvar sem mudança não grava nada', () => {
    expect(salvar(inicial.get('d1')!)).toEqual([])
  })

  it('TJ novo vai com as folhas vazias', () => {
    const semGravados = new Map([['d1', vazio('B-2026')]])
    const novo = new Map([['d1', mudarDe(vazio('B-2026'), '0612', ctx)]])
    expect(mudancasDoTj(blocos, [], semGravados, novo)[0]!.tjs).toEqual([
      { numero: 612, livro: 'B-2026', folha_inicial: null, folha_final: null },
      { numero: 613, livro: 'B-2026', folha_inicial: null, folha_final: null },
    ])
  })
})

describe('R9 na janela', () => {
  const es = bloco({ idioma: 'es' })

  it('espanhol antes da assinatura: sem campos; com a ASS atual, com campos', () => {
    const emTrd = { ...ass('d1', null), etapaCod: 'TRD' }
    expect(situacaoDoBlocoNaJanela(es, [], idiomas, [emTrd])).toBe('na_assinatura')
    expect(situacaoDoBlocoNaJanela(es, [], idiomas, [ass('d1', null)])).toBe('campos')
  })

  it('bloco já gravado continua com os campos, e inglês sempre tem', () => {
    const emTrd = { ...ass('d1', null), etapaCod: 'TRD' }
    expect(situacaoDoBlocoNaJanela(es, [registro(1, 1)], idiomas, [emTrd])).toBe('campos')
    expect(situacaoDoBlocoNaJanela(bloco(), [], idiomas, [emTrd])).toBe('campos')
  })
})

describe('resumo para quem só lê (R11)', () => {
  it('texto de cada bloco, "ainda não informado" no que falta, e nada quando não pede TJ', () => {
    const blocos = [bloco(), bloco({ destinoId: 'd2', idioma: 'es' })]
    expect(textoDoTjNoResumo([], [])).toBeNull()
    expect(textoDoTjNoResumo(blocos, [])).toBe('ainda não informado | ainda não informado')
    expect(textoDoTjNoResumo(blocos, [registro(1, 609), registro(2, 610)])).toBe(
      '0609-0610 Liv B-2026 | ainda não informado',
    )
  })
})

describe('número do job de um TJ usado', () => {
  it('o job em vigor; sem ele, o mais recente que existiu; sem job, nulo', () => {
    expect(
      numeroDoJobDoTj([
        { numero: 10, aprovacaoDesfeita: true },
        { numero: 12, aprovacaoDesfeita: false },
      ]),
    ).toBe(12)
    expect(
      numeroDoJobDoTj([
        { numero: 10, aprovacaoDesfeita: true },
        { numero: 9, aprovacaoDesfeita: true },
      ]),
    ).toBe(10)
    expect(numeroDoJobDoTj([])).toBeNull()
  })
})

describe('usados lidos do banco (revisão do PR #190)', () => {
  const linha = (livro: string, criado: string) => ({
    destino_id: 'x',
    numero: 1,
    livro,
    juramentado_id: 'J',
    criado_em: criado,
    orcamentos: { jobs: [{ numero: 7, aprovacao_desfeita_em: null, cancelado_em: null }] },
    orcamento_itens: { idioma_origem: 'pt' },
    orcamento_item_destinos: { idioma_destino: 'en' },
  })

  it('"gravado em" é a criação: mexer num TJ antigo não o torna o último livro', () => {
    const usados = [linha('A-2026', '2026-11-01T10:00:00Z'), linha('B-2026', '2026-12-01T10:00:00Z')].map(
      tjUsadoDeLinha,
    )
    expect(usados[0]).toMatchObject({ gravadoEm: '2026-11-01T10:00:00Z', jobNumero: 7, juramentadoId: 'J' })
    expect(ultimoLivro(usados, 'J')).toBe('B-2026')
  })
})

describe('idioma e cancelamento dos usados lidos do banco (T-198)', () => {
  const linha = (x: Partial<LinhaDoUsadoNoBanco> = {}): LinhaDoUsadoNoBanco => ({
    destino_id: 'x',
    numero: 1,
    livro: 'B-2026',
    juramentado_id: null,
    criado_em: '2026-12-01T10:00:00Z',
    orcamentos: { jobs: [{ numero: 7, aprovacao_desfeita_em: null, cancelado_em: null }] },
    orcamento_itens: { idioma_origem: 'pt' },
    orcamento_item_destinos: { idioma_destino: 'en' },
    ...x,
  })

  it('o idioma é o estrangeiro, nos dois sentidos', () => {
    expect(tjUsadoDeLinha(linha()).idioma).toBe('en')
    const paraOPortugues = linha({
      orcamento_itens: { idioma_origem: 'en' },
      orcamento_item_destinos: { idioma_destino: 'pt' },
    })
    expect(tjUsadoDeLinha(paraOPortugues).idioma).toBe('en')
  })

  it('serviço que saiu do orçamento não tem idioma', () => {
    const solta = linha({ destino_id: null, orcamento_item_destinos: null })
    expect(tjUsadoDeLinha(solta).idioma).toBeNull()
  })

  it('só o job em vigor cancelado libera o número; aprovação desfeita continua contando', () => {
    const job = (cancelado_em: string | null, aprovacao_desfeita_em: string | null) => ({
      numero: 7,
      cancelado_em,
      aprovacao_desfeita_em,
    })
    const com = (...jobs: ReturnType<typeof job>[]) => tjUsadoDeLinha(linha({ orcamentos: { jobs } })).jobCancelado
    expect(com(job('2026-12-02', null))).toBe(true)
    expect(com(job(null, null))).toBe(false)
    expect(com(job(null, '2026-12-02'))).toBe(false)
    expect(com(job('2026-12-02', '2026-12-03'))).toBe(false)
    expect(com()).toBe(false)
  })
})
