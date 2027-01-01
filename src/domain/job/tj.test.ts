import { describe, expect, it } from 'vitest'
import type { EtapaParaAndamento } from '../andamento'
import { type ItemOrcamento, novoItem, type Servico } from '../orcamento/item'
import {
  type BlocoDeTj,
  blocoAlterado,
  blocosDeTj,
  type CatalogoDoTj,
  celulaDoTj,
  chaveDoLivro,
  conferenciaDoBloco,
  formatarNumeroTj,
  type ItemDoTj,
  idiomaEstrangeiro,
  juramentadoDoBloco,
  limparLivro,
  mudancasDoTj,
  numerosImpedidos,
  numerosRepetidos,
  podeEditarTj,
  preencherAte,
  proximoNumero,
  quantidadeDeTjs,
  type RascunhoDeTj,
  type RegistroDeTj,
  rascunhoDosRegistros,
  type TjUsado,
  textoDeBuscaDoTj,
  textoDoTj,
  tjDevidoAgora,
  ultimoLivro,
  usadosParaOBloco,
  validarBloco,
} from './tj'

// Códigos inventados de propósito em parte dos casos: a regra vem das marcas, não do nome do idioma.
const idiomas: CatalogoDoTj = new Map([
  ['pt', { exigeTj: false, soNaAssinatura: false }],
  ['en', { exigeTj: true, soNaAssinatura: false }],
  ['fr', { exigeTj: true, soNaAssinatura: false }],
  ['es', { exigeTj: true, soNaAssinatura: true }],
  ['it', { exigeTj: false, soNaAssinatura: false }],
])

function itemTj(
  id: string,
  de: string,
  paras: string[],
  x: Partial<ItemOrcamento> = {},
  servico: Servico = 'juramentada',
): ItemDoTj {
  const destinos = paras.map((idioma) => ({ ...novoItem(id, servico).destinos[0]!, idioma }))
  return {
    item: { ...novoItem(id, servico), idiomaOrigem: de, destinos, ...x },
    destinos: paras.map((idioma, i) => ({ id: `${id}-d${i + 1}`, idioma })),
  }
}

const bloco = (x: Partial<BlocoDeTj> = {}): BlocoDeTj => ({
  itemId: 'i1',
  destinoId: 'i1-d1',
  idioma: 'en',
  quantidade: 3,
  arquivos: [],
  ...x,
})

const registro = (ordem: number, numero: number, x: Partial<RegistroDeTj> = {}): RegistroDeTj => ({
  id: `t${numero}`,
  itemId: 'i1',
  destinoId: 'i1-d1',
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

const rascunho = (de: string, ate: string, x: Partial<RascunhoDeTj> = {}): RascunhoDeTj => ({
  de,
  ate,
  livro: 'B-2026',
  folhas: [],
  ...x,
})

function etapa(
  id: string,
  etapaCod: string,
  ordem: number,
  concluida: boolean,
  x: Partial<EtapaParaAndamento> = {},
  executorId: string | null = null,
): EtapaParaAndamento {
  return {
    id,
    etapaCod,
    itemId: 'i1',
    destinoId: 'i1-d1',
    cadeia: 1,
    ordem,
    revisaoParalela: false,
    partes: [{ id: `${id}-p`, executorId, executorExterno: false, iniciada: false, pausada: false, concluida }],
    ...x,
  }
}

describe('quando existe TJ (R1)', () => {
  it('idioma estrangeiro é o destino quando a origem é português; senão, a origem', () => {
    expect(idiomaEstrangeiro('pt', 'en')).toBe('en')
    expect(idiomaEstrangeiro('es', 'pt')).toBe('es')
    expect(idiomaEstrangeiro('es', 'en')).toBe('es')
    expect(idiomaEstrangeiro(null, 'en')).toBeNull()
  })

  it.each([
    ['pt', 'en', 1],
    ['es', 'pt', 1],
    ['pt', 'fr', 1],
    ['pt', 'it', 0],
  ])('juramentada %s para %s', (de, para, total) => {
    expect(blocosDeTj([itemTj('i1', de, [para])], idiomas)).toHaveLength(total)
  })

  it('simples e certificada não têm TJ', () => {
    const itens = [itemTj('i1', 'pt', ['en'], {}, 'simples'), itemTj('i2', 'pt', ['en'], {}, 'certificada')]
    expect(blocosDeTj(itens, idiomas)).toEqual([])
  })

  it('vale a marca do catálogo, não o nome do idioma', () => {
    const outro: CatalogoDoTj = new Map([['xx', { exigeTj: true, soNaAssinatura: false }]])
    expect(blocosDeTj([itemTj('i1', 'pt', ['xx'])], outro)).toHaveLength(1)
    expect(blocosDeTj([itemTj('i1', 'pt', ['en'])], outro)).toEqual([])
  })

  it('versão dupla: cada etapa com o seu idioma', () => {
    const itens = [
      itemTj('i1', 'es', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, quantidadeArquivos: 2 }),
      itemTj('i2', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }),
    ]
    expect(blocosDeTj(itens, idiomas).map((b) => [b.idioma, b.quantidade])).toEqual([
      ['es', 2],
      ['en', 2],
    ])
  })

  it('dois destinos dão dois blocos', () => {
    const blocos = blocosDeTj([itemTj('i1', 'pt', ['en', 'es'])], idiomas)
    expect(blocos.map((b) => [b.destinoId, b.idioma])).toEqual([
      ['i1-d1', 'en'],
      ['i1-d2', 'es'],
    ])
  })
})

describe('quantidade de TJs (R2)', () => {
  it('usa a quantidade informada', () => {
    expect(quantidadeDeTjs([itemTj('i1', 'pt', ['en'], { quantidadeArquivos: 3 })], 0)).toBe(3)
  })

  it('sem quantidade, conta os arquivos listados e leva os nomes', () => {
    const itens = [itemTj('i1', 'pt', ['en'], { nomesArquivos: ['a.pdf', 'b.pdf'] })]
    expect(quantidadeDeTjs(itens, 0)).toBe(2)
    expect(blocosDeTj(itens, idiomas)[0]!.arquivos).toEqual(['a.pdf', 'b.pdf'])
  })

  it('"+ idioma" de origem usa os arquivos do principal', () => {
    const itens = [
      itemTj('i1', 'es', ['pt'], { quantidadeArquivos: 3 }),
      itemTj('i2', 'fr', ['pt'], { origemExtraDe: 'i1' }),
    ]
    expect(quantidadeDeTjs(itens, 1)).toBe(3)
  })

  it('zero ou nada vale 1', () => {
    expect(quantidadeDeTjs([itemTj('i1', 'pt', ['en'], { quantidadeArquivos: 0 })], 0)).toBe(1)
    expect(quantidadeDeTjs([itemTj('i1', 'pt', ['en'])], 0)).toBe(1)
  })
})

describe('número, livro e texto (R5, R7)', () => {
  it('no mínimo 4 dígitos', () => {
    expect(formatarNumeroTj(99)).toBe('0099')
    expect(formatarNumeroTj(12345)).toBe('12345')
  })

  it('texto de faixa, de um só e sem livro', () => {
    expect(textoDoTj([registro(2, 610), registro(1, 609), registro(3, 611)])).toBe('0609-0611 Liv B-2026')
    expect(textoDoTj([registro(1, 609)])).toBe('0609 Liv B-2026')
    expect(textoDoTj([registro(1, 609, { livro: null })])).toBe('0609')
    expect(textoDoTj([])).toBe('')
  })

  it('"Liv" digitado no campo não se repete', () => {
    expect(textoDoTj([registro(1, 609, { livro: 'Liv. B-2026' })])).toBe('0609 Liv B-2026')
    expect(limparLivro('livro  B-2026 ')).toBe('B-2026')
    expect(limparLivro('Livia 2')).toBe('Livia 2')
  })

  it('mesmo livro sem diferença de maiúsculas, acentos, espaços ou "Liv"', () => {
    expect(chaveDoLivro('Liv B-2026')).toBe(chaveDoLivro('b - 2026'))
    expect(chaveDoLivro('Série A')).toBe(chaveDoLivro('serie a'))
    expect(chaveDoLivro('Liv')).toBe('')
  })
})

describe('campos e conferência (R3, R4, R6)', () => {
  it('o "até" se preenche pelo "de" e se apaga com ele', () => {
    expect(preencherAte(rascunho('609', ''), 3).ate).toBe('0611')
    expect(preencherAte(rascunho('', '0611'), 3).ate).toBe('')
    expect(preencherAte(rascunho('abc', '0611'), 3).ate).toBe('')
  })

  it('campos a partir do gravado, e livro sugerido no bloco vazio', () => {
    const r = rascunhoDosRegistros([registro(2, 610, { folhaInicial: 12, folhaFinal: 13 }), registro(1, 609)], 3)
    expect([r.de, r.ate, r.livro]).toEqual(['0609', '0610', 'B-2026'])
    expect(r.folhas).toEqual([
      { inicial: '', final: '' },
      { inicial: '12', final: '13' },
      { inicial: '', final: '' },
    ])
    expect(rascunhoDosRegistros([], 1, 'C-2026')).toMatchObject({ de: '', ate: '', livro: 'C-2026' })
  })

  it('mensagens da conferência', () => {
    expect(conferenciaDoBloco(rascunho('', ''), 3).texto).toBe('3 arquivos = 3 TJs')
    expect(conferenciaDoBloco(rascunho('0609', '0611'), 3)).toEqual({
      situacao: 'certo',
      texto: '✓ 3 TJs para 3 arquivos',
    })
    expect(conferenciaDoBloco(rascunho('0609', '0610'), 3)).toEqual({
      situacao: 'errado',
      texto: '2 TJs para 3 arquivos: deve ser 1 TJ por arquivo',
    })
    expect(conferenciaDoBloco(rascunho('0609', ''), 1).texto).toBe('✓ 1 TJ para 1 arquivo')
  })

  it('o que passa', () => {
    expect(validarBloco(rascunho('0609', '0611'), 3)).toBeNull()
    expect(validarBloco(rascunho('', ''), 3)).toBeNull()
    expect(validarBloco(rascunho('0609', ''), 1)).toBeNull()
    expect(validarBloco(rascunho('0609', '', { folhas: [{ inicial: '10', final: '' }] }), 1)).toBeNull()
  })

  it('o que impede o Salvar', () => {
    expect(validarBloco(rascunho('0609', '0610'), 3)).toBe(
      'O número de TJs precisa ser igual à quantidade de arquivos (3).',
    )
    expect(validarBloco(rascunho('0611', '0609'), 3)).toMatch('não pode ser menor que o primeiro')
    expect(validarBloco(rascunho('6a', ''), 1)).toMatch('número inteiro')
    expect(validarBloco(rascunho('0', ''), 1)).toMatch('número inteiro')
    expect(validarBloco(rascunho('0609', '', { folhas: [{ inicial: '10', final: '9' }] }), 1)).toBe(
      'No TJ 0609, a folha final não pode ser menor que a inicial.',
    )
    expect(validarBloco(rascunho('0609', '', { folhas: [{ inicial: 'x', final: '' }] }), 1)).toMatch('a folha precisa')
  })
})

describe('sugestões e repetidos (R6 a R8)', () => {
  it('próximo número por livro, com o nome escrito de qualquer jeito', () => {
    const usados = [usado(611), usado(600, { livro: 'Liv b-2026' }), usado(900, { livro: 'C-2026' })]
    expect(proximoNumero(usados, 'b-2026', null)).toBe(612)
    expect(proximoNumero(usados, 'C-2026', null)).toBe(901)
    expect(proximoNumero(usados, '', null)).toBeNull()
    expect(proximoNumero(usados, 'D-2026', null)).toBeNull()
  })

  it('não mistura juramentados; sem juramentado, vale o nome', () => {
    const usados = [usado(100, { juramentadoId: 'ana' }), usado(500, { juramentadoId: 'bia' })]
    expect(proximoNumero(usados, 'B-2026', 'ana')).toBe(101)
    expect(proximoNumero(usados, 'B-2026', null)).toBe(501)
  })

  it('último livro usado, do juramentado quando conhecido', () => {
    const usados = [
      usado(2, { livro: 'Liv C-2026', juramentadoId: 'bia', gravadoEm: '2026-12-05T10:00:00Z' }),
      usado(1, { juramentadoId: 'ana' }),
    ]
    expect(ultimoLivro(usados, null)).toBe('C-2026')
    expect(ultimoLivro(usados, 'ana')).toBe('B-2026')
    expect(ultimoLivro([], null)).toBe('')
  })

  it('juramentado é o executor da ASS do destino', () => {
    const etapas = [etapa('a', 'ASS', 1, false, {}, 'ana'), etapa('b', 'ASS', 2, false, { destinoId: 'i1-d2' }, 'bia')]
    expect(juramentadoDoBloco(bloco(), etapas)).toBe('ana')
    expect(juramentadoDoBloco(bloco({ itemId: 'i9' }), etapas)).toBeNull()
  })

  it('repetido avisa; o próprio bloco, outro livro e outro juramentado não contam', () => {
    const r = rascunho('0609', '0611')
    expect(numerosRepetidos(bloco(), r, [usado(610)], null).map((x) => x.texto)).toEqual([
      'O número 0610 já está no job 12345',
    ])
    const fora = [
      usado(609, { destinoId: 'i1-d1' }),
      usado(610, { livro: 'C-2026' }),
      usado(611, { juramentadoId: 'bia' }),
    ]
    expect(numerosRepetidos(bloco(), r, fora, 'ana')).toEqual([])
    expect(validarBloco(r, 3)).toBeNull()
  })
})

describe('número repetido no mesmo idioma e livro (T-198)', () => {
  const novo = bloco({ quantidade: 1 })
  const impedidos = (r: RascunhoDeTj, usados: TjUsado[], gravados: RegistroDeTj[] = [], b: BlocoDeTj = novo) =>
    numerosImpedidos(b, r, gravados, usados).map((x) => x.numero)

  it('mesmo número, idioma e livro é recusado, com o job na mensagem, sem olhar quem assina', () => {
    const r = numerosImpedidos(novo, rascunho('609', ''), [], [usado(609, { juramentadoId: 'bia' })])
    expect(r.map((x) => x.texto)).toEqual([
      'O TJ 0609 do livro B-2026 já está no job 12345. No mesmo idioma e livro o número não pode repetir.',
    ])
    const semJob = numerosImpedidos(novo, rascunho('609', ''), [], [usado(609, { jobNumero: null })])
    expect(semJob[0]!.texto).toContain('já está em outro serviço.')
  })

  it('o livro escrito de formas diferentes é o mesmo', () => {
    for (const livro of ['livro b-2026', 'Liv B-2026', 'b - 2026']) {
      expect(impedidos(rascunho('609', '', { livro }), [usado(609)])).toEqual([609])
    }
  })

  it('outro idioma, outro livro, sem livro, o próprio bloco e serviço desconhecido passam', () => {
    const r = rascunho('609', '')
    expect(impedidos(r, [usado(609, { idioma: 'es' })])).toEqual([])
    expect(impedidos(r, [usado(609, { livro: 'C-2026' })])).toEqual([])
    expect(impedidos(rascunho('609', '', { livro: '' }), [usado(609, { livro: '' })])).toEqual([])
    expect(impedidos(r, [usado(609, { destinoId: 'i1-d1' })])).toEqual([])
    expect(impedidos(r, [usado(609, { destinoId: null, idioma: null })])).toEqual([])
  })

  it('o número de trabalho cancelado fica livre: não recusa, não avisa e volta a ser sugerido', () => {
    const usados = [usado(608), usado(609, { jobCancelado: true, gravadoEm: '2026-12-09T10:00:00Z' })]
    expect(impedidos(rascunho('609', ''), usados)).toEqual([])
    expect(numerosRepetidos(novo, rascunho('609', ''), usados, null)).toEqual([])
    expect(proximoNumero(usados, 'B-2026', null, 'en')).toBe(609)
    expect(ultimoLivro([usado(1, { livro: 'Z-1', jobCancelado: true })], null)).toBe('')
  })

  it('aprovação desfeita não é cancelamento: continua contando', () => {
    expect(impedidos(rascunho('609', ''), [usado(609, { jobNumero: null })])).toEqual([609])
  })

  it('repetido antigo continua aceito enquanto não muda o número nem o livro', () => {
    const gravados = [registro(1, 609)]
    const b = bloco({ quantidade: 1 })
    const usados = [usado(609)]
    const salvo = rascunhoDosRegistros(gravados, 1)
    expect(impedidos(salvo, usados, gravados, b)).toEqual([])
    expect(impedidos({ ...salvo, livro: 'Liv b-2026' }, usados, gravados, b)).toEqual([])
    // Corrigir para um número livre passa; trocar para outro livro onde já existe, não.
    expect(impedidos({ ...salvo, de: '0700', ate: '0700' }, usados, gravados, b)).toEqual([])
    expect(impedidos({ ...salvo, livro: 'C' }, [usado(609, { livro: 'C' })], gravados, b)).toEqual([609])
  })

  it('número retirado, digitado de novo, é recusado se ainda está em outro serviço', () => {
    expect(impedidos(rascunho('609', ''), [usado(609)], [])).toEqual([609])
  })

  it('faixa que desloca: só o número que entra agora é conferido', () => {
    const gravados = [registro(1, 609), registro(2, 610)]
    const b = bloco({ quantidade: 2 })
    const usados = [usado(609), usado(610), usado(611)]
    expect(impedidos(rascunho('0610', '0611'), usados, gravados, b)).toEqual([611])
  })

  it('vale entre dois blocos da mesma janela', () => {
    const dois = [bloco({ quantidade: 2 }), bloco({ itemId: 'i2', destinoId: 'i2-d1', quantidade: 2 })]
    const rascunhos = new Map([
      ['i1-d1', rascunho('0612', '0613')],
      ['i2-d1', rascunho('0613', '0614', { livro: 'liv b-2026' })],
    ])
    const contexto = { jobNumero: 200, agora: '2026-12-11T12:00:00Z' }
    const doBloco = (i: number) => {
      const b = dois[i]!
      const usados = usadosParaOBloco(b, dois, rascunhos, [], [], contexto)
      return numerosImpedidos(b, rascunhos.get(b.destinoId)!, [], usados).map((x) => x.numero)
    }
    expect(doBloco(0)).toEqual([613])
    expect(doBloco(1)).toEqual([613])
  })

  it('a sugestão olha o mesmo idioma, mesmo de outro juramentado, e nunca propõe número recusado', () => {
    const usados = [
      usado(100, { juramentadoId: 'ana' }),
      usado(500, { juramentadoId: 'bia' }),
      usado(900, { juramentadoId: 'bia', idioma: 'es' }),
    ]
    const numero = proximoNumero(usados, 'B-2026', 'ana', 'en')!
    expect(numero).toBe(501)
    expect(impedidos(rascunho(String(numero), ''), usados)).toEqual([])
  })
})

describe('na hora ou depois (R9)', () => {
  const es = bloco({ idioma: 'es' })

  it('espanhol espera a assinatura; inglês é desde o início', () => {
    const antes = [etapa('t', 'TRD', 1, false), etapa('a', 'ASS', 2, false)]
    expect(tjDevidoAgora(es, idiomas, antes)).toBe(false)
    expect(tjDevidoAgora(bloco(), idiomas, antes)).toBe(true)
  })

  it('com a ASS atual ou tudo feito', () => {
    expect(tjDevidoAgora(es, idiomas, [etapa('t', 'TRD', 1, true), etapa('a', 'ASS', 2, false)])).toBe(true)
    expect(tjDevidoAgora(es, idiomas, [etapa('t', 'TRD', 1, true), etapa('a', 'ASS', 2, true)])).toBe(true)
  })

  it('ASS atual em outro item vale para o job inteiro', () => {
    const etapas = [etapa('t', 'TRD', 1, false), etapa('a', 'ASS', 2, false, { itemId: 'i2', cadeia: 2 })]
    expect(tjDevidoAgora(es, idiomas, etapas)).toBe(true)
  })
})

describe('lista de Jobs (R10)', () => {
  const dois = [bloco(), bloco({ destinoId: 'i1-d2', idioma: 'es' })]
  const gravados = [registro(1, 609), registro(2, 610), registro(3, 611)]
  const sempre = () => true
  const nunca = () => false

  it('preenchido, pendente, na assinatura e sem exigência', () => {
    expect(celulaDoTj([bloco()], gravados, sempre)).toEqual({
      exige: true,
      numeros: '0609-0611 Liv B-2026',
      falta: null,
      texto: '0609-0611 Liv B-2026',
    })
    expect(celulaDoTj([bloco()], [], sempre).texto).toBe('pendente')
    expect(celulaDoTj([bloco()], [], nunca).texto).toBe('na assinatura')
    expect(celulaDoTj([], [], sempre).texto).toBe('—')
  })

  it('dois destinos: o que tem e o que falta', () => {
    expect(celulaDoTj(dois, gravados, nunca).texto).toBe('0609-0611 Liv B-2026 | na assinatura')
    const ambos = [...gravados, registro(1, 20, { destinoId: 'i1-d2', livro: null })]
    expect(celulaDoTj(dois, ambos, sempre).texto).toBe('0609-0611 Liv B-2026 | 0020')
  })

  it('a busca acha inclusive o número do meio', () => {
    expect(textoDeBuscaDoTj([bloco()], gravados)).toContain('0610')
  })
})

describe('quem grava (R12)', () => {
  it('só a coordenação, e não em job cancelado ou desfeito', () => {
    expect(podeEditarTj('coordenacao', { cancelado: false })).toBe(true)
    expect(podeEditarTj('coordenacao', { cancelado: true })).toBe(false)
    expect(podeEditarTj('coordenacao', { cancelado: false, aprovacaoDesfeita: true })).toBe(false)
    for (const perfil of ['comercial', 'financeiro', 'executor', null] as const)
      expect(podeEditarTj(perfil, { cancelado: false })).toBe(false)
  })
})

describe('mudanças para gravar', () => {
  const blocos = [bloco({ quantidade: 2 })]
  const gravados = [registro(1, 609), registro(2, 610)]
  const inicial = new Map([['i1-d1', rascunhoDosRegistros(gravados, 2)]])
  const com = (r: Partial<RascunhoDeTj>) => new Map([['i1-d1', { ...inicial.get('i1-d1')!, ...r }]])

  it('nada mudou, nem escrito de outro jeito', () => {
    expect(mudancasDoTj(blocos, gravados, inicial, inicial)).toEqual([])
    expect(mudancasDoTj(blocos, gravados, inicial, com({ de: '609', livro: 'Liv B-2026' }))).toEqual([])
  })

  it('leva o que foi lido e os números novos com as folhas', () => {
    const folhas = [
      { inicial: '1', final: '2' },
      { inicial: '3', final: '' },
    ]
    expect(mudancasDoTj(blocos, gravados, inicial, com({ folhas }))).toEqual([
      {
        item_id: 'i1',
        destino_id: 'i1-d1',
        esperado: [
          { id: 't609', atualizado_em: '2026-12-01T10:00:00Z' },
          { id: 't610', atualizado_em: '2026-12-01T10:00:00Z' },
        ],
        tjs: [
          { numero: 609, livro: 'B-2026', folha_inicial: 1, folha_final: 2 },
          { numero: 610, livro: 'B-2026', folha_inicial: 3, folha_final: null },
        ],
      },
    ])
  })

  it('apagar o "de" retira o TJ', () => {
    expect(mudancasDoTj(blocos, gravados, inicial, com({ de: '' }))[0]!.tjs).toEqual([])
  })

  it('mexer só no livro de um bloco sem número não grava nada', () => {
    expect(blocoAlterado(rascunhoDosRegistros([], 2), rascunhoDosRegistros([], 2, 'C-2026'))).toBe(false)
  })

  it('recusa bloco alterado e inválido', () => {
    expect(() => mudancasDoTj(blocos, gravados, inicial, com({ ate: '0612' }))).toThrow('quantidade de arquivos')
  })
})
