import { describe, expect, it } from 'vitest'
import { item } from '@/testes/orcamento'
import {
  agruparPares,
  alteracoesDosPrecos,
  type ContextoDoPadrao,
  chaveDoPar,
  minimoDoPadraoSugerido,
  minimoDoPadraoVigente,
  type PrecoPadrao,
  precoPadraoSugerido,
  precoSugeridoComPadrao,
  tipoParaPadrao,
  validarNovoPar,
} from './precoPadrao'
import type { PrecoDoCliente } from './precoSugerido'

// Os valores de teste repetem a carga inicial do banco (migração `precos_padrao`); o código não os conhece.
const linha = (p: Partial<PrecoPadrao>): PrecoPadrao => ({
  servico: 'simples',
  direcao: 'traducao',
  idiomaOrigem: 'en',
  idiomaDestino: 'pt',
  tipoCliente: 'pj',
  unidade: 'lauda',
  valor: 200000,
  moeda: 'BRL',
  ativo: true,
  valorMinimo: null,
  ...p,
})

type Par = ['simples' | 'juramentada', string, string, number, number]
const PARES: Par[] = [
  ['simples', 'pt', 'en', 200000, 250000],
  ['simples', 'pt', 'es', 200000, 250000],
  ['simples', 'en', 'pt', 200000, 250000],
  ['simples', 'es', 'pt', 200000, 250000],
  ['simples', 'fr', 'pt', 270000, 300000],
  ['simples', 'pt', 'fr', 270000, 300000],
  ['juramentada', 'en', 'pt', 320000, 400000],
  ['juramentada', 'es', 'pt', 320000, 400000],
  ['juramentada', 'pt', 'en', 340000, 400000],
  ['juramentada', 'pt', 'es', 340000, 400000],
  ['juramentada', 'fr', 'pt', 400000, 500000],
  ['juramentada', 'pt', 'fr', 400000, 500000],
]
const tabela: PrecoPadrao[] = [
  ...PARES.flatMap(([servico, de, para, pj, pf]) =>
    (['pj', 'pf'] as const).map((tipo) =>
      linha({
        servico,
        idiomaOrigem: de,
        idiomaDestino: para,
        direcao: de === 'pt' ? 'versao' : 'traducao',
        tipoCliente: tipo,
        valor: tipo === 'pj' ? pj : pf,
        // R$ 180,00 só na juramentada de francês (a carga do banco), nos dois tipos.
        valorMinimo: servico === 'juramentada' && (de === 'fr' || para === 'fr') ? 18000 : null,
      }),
    ),
  ),
  linha({ servico: 'revisao', direcao: null, idiomaOrigem: 'en', idiomaDestino: null, valor: 100000 }),
  linha({
    servico: 'revisao',
    direcao: null,
    idiomaOrigem: 'en',
    idiomaDestino: null,
    tipoCliente: 'pf',
    valor: 125000,
  }),
]

const doCliente = (p: Partial<PrecoDoCliente>): PrecoDoCliente => ({
  servico: 'simples',
  direcao: 'traducao',
  idiomaOrigem: null,
  idiomaDestino: null,
  unidade: 'lauda',
  valor: 150000,
  moeda: 'BRL',
  ativo: true,
  ...p,
})

const contexto = (c: Partial<ContextoDoPadrao> = {}): ContextoDoPadrao => ({
  padrao: tabela,
  tipoCliente: 'pj',
  ...c,
})

describe('tipo do cliente para o padrão', () => {
  it('agência e empresa estrangeira valem como pessoa jurídica; sem tipo, nulo', () => {
    expect(tipoParaPadrao('pf')).toBe('pf')
    expect(tipoParaPadrao('pj')).toBe('pj')
    expect(tipoParaPadrao('agencia')).toBe('pj')
    expect(tipoParaPadrao('estrangeira')).toBe('pj')
    expect(tipoParaPadrao(null)).toBeNull()
  })
})

describe('preço padrão da Prime', () => {
  it('cada par e tipo devolve o valor da tabela, na direção derivada do par', () => {
    for (const [servico, de, para, pj, pf] of PARES) {
      const ex = item(servico, de, [para])
      expect(precoPadraoSugerido(ex, tabela, 'pj')).toEqual({ valor: pj, unidade: 'lauda' })
      expect(precoPadraoSugerido(ex, tabela, 'pf')).toEqual({ valor: pf, unidade: 'lauda' })
    }
  })
  it('exemplos da spec: PJ simples PT>EN 20,00; PF versão juramentada PT>ES 40,00; PJ juramentada FR>PT 40,00', () => {
    expect(precoPadraoSugerido(item('simples', 'pt', ['en']), tabela, 'pj')?.valor).toBe(200000)
    expect(precoPadraoSugerido(item('juramentada', 'pt', ['es']), tabela, 'pf')?.valor).toBe(400000)
    expect(precoPadraoSugerido(item('juramentada', 'fr', ['pt']), tabela, 'pj')?.valor).toBe(400000)
  })
  it('Certificada e vídeo usam o simples', () => {
    expect(precoPadraoSugerido(item('certificada', 'en', ['pt']), tabela, 'pj')?.valor).toBe(200000)
    expect(precoPadraoSugerido(item('video', 'en', ['pt']), tabela, 'pj')?.valor).toBe(200000)
  })
  it('não cai na outra direção: só existe linha de tradução para PT>EN? Então a versão não sugere', () => {
    const so = [linha({ idiomaOrigem: 'en', idiomaDestino: 'pt', direcao: 'traducao' })]
    expect(precoPadraoSugerido(item('simples', 'pt', ['en']), so, 'pj')).toBeNull()
  })
  it('par sem linha (italiano, alemão, idioma raro, EN>ES) não sugere', () => {
    expect(precoPadraoSugerido(item('simples', 'it', ['pt']), tabela, 'pj')).toBeNull()
    expect(precoPadraoSugerido(item('simples', 'pt', ['de']), tabela, 'pj')).toBeNull()
    expect(precoPadraoSugerido(item('juramentada', 'ja', ['pt']), tabela, 'pj')).toBeNull()
    expect(precoPadraoSugerido(item('simples', 'en', ['es']), tabela, 'pj')).toBeNull()
  })
  it('sem tipo de cliente, sem sugestão', () => {
    expect(precoPadraoSugerido(item('simples', 'en', ['pt']), tabela, null)).toBeNull()
  })
  it('serviço sem preço de tabela (transcrição, interpretação, apostilamento) não sugere', () => {
    expect(precoPadraoSugerido(item('transcricao', 'en'), tabela, 'pj')).toBeNull()
    expect(precoPadraoSugerido(item('interpretacao', 'en', ['pt']), tabela, 'pj')).toBeNull()
    expect(precoPadraoSugerido(item('apostilamento'), tabela, 'pj')).toBeNull()
  })
  it('linha desativada, sem valor ou de outro tipo não conta', () => {
    const ex = item('simples', 'en', ['pt'])
    expect(precoPadraoSugerido(ex, [linha({ ativo: false })], 'pj')).toBeNull()
    expect(precoPadraoSugerido(ex, [linha({ valor: null })], 'pj')).toBeNull()
    expect(precoPadraoSugerido(ex, [linha({ tipoCliente: 'pf' })], 'pj')).toBeNull()
  })
  it('valor zero é preço válido', () => {
    expect(precoPadraoSugerido(item('simples', 'en', ['pt']), [linha({ valor: 0 })], 'pj')?.valor).toBe(0)
  })
  it('mais de um destino: cada destino com a sua sugestão', () => {
    const ex = item('simples', 'pt', ['en', 'es', 'fr'])
    expect(precoPadraoSugerido(ex, tabela, 'pj', 0)?.valor).toBe(200000)
    expect(precoPadraoSugerido(ex, tabela, 'pj', 1)?.valor).toBe(200000)
    expect(precoPadraoSugerido(ex, tabela, 'pj', 2)?.valor).toBe(270000)
  })
  it('versão dupla (EN para ES e PT): só o destino português tem par no padrão', () => {
    const ex = item('simples', 'en', ['pt', 'es'])
    expect(precoPadraoSugerido(ex, tabela, 'pj', 0)?.valor).toBe(200000)
    expect(precoPadraoSugerido(ex, tabela, 'pj', 1)).toBeNull()
  })
  it('revisão: a linha do idioma do texto, pelo tipo do cliente', () => {
    expect(precoPadraoSugerido(item('revisao', 'en'), tabela, 'pj')?.valor).toBe(100000)
    expect(precoPadraoSugerido(item('revisao', 'en'), tabela, 'pf')?.valor).toBe(125000)
    expect(precoPadraoSugerido(item('revisao', 'it'), tabela, 'pj')).toBeNull()
  })
})

describe('preço sugerido: cliente primeiro, padrão depois (T-123)', () => {
  const ex = item('simples', 'pt', ['en'])
  it('cliente sem tabela: padrão pelo tipo', () => {
    expect(precoSugeridoComPadrao(ex, [], contexto())?.valor).toBe(200000)
    expect(precoSugeridoComPadrao(ex, [], contexto({ tipoCliente: 'pf' }))?.valor).toBe(250000)
  })
  it('cliente com preço próprio do serviço usa o dele, nunca o padrão', () => {
    expect(precoSugeridoComPadrao(ex, [doCliente({ direcao: 'versao' })], contexto())?.valor).toBe(150000)
  })
  it('cliente só com preço de tradução e pedido de versão: usa o do cliente (outra direção), não o padrão', () => {
    expect(precoSugeridoComPadrao(ex, [doCliente({ direcao: 'traducao' })], contexto())?.valor).toBe(150000)
  })
  it('preço zero do cliente é preço válido e vence o padrão', () => {
    expect(precoSugeridoComPadrao(ex, [doCliente({ valor: 0 })], contexto())?.valor).toBe(0)
  })
  it('cliente com linha só de revisão pedindo simples: padrão', () => {
    const t = [doCliente({ servico: 'revisao', direcao: null })]
    expect(precoSugeridoComPadrao(ex, t, contexto())?.valor).toBe(200000)
  })
  it('linha do cliente desativada ou sem valor não conta: padrão', () => {
    expect(precoSugeridoComPadrao(ex, [doCliente({ ativo: false })], contexto())?.valor).toBe(200000)
    expect(precoSugeridoComPadrao(ex, [doCliente({ valor: null })], contexto())?.valor).toBe(200000)
  })
  it('cliente novo com tipo escolhido recebe o padrão do tipo', () => {
    expect(precoSugeridoComPadrao(ex, [], contexto({ tipoCliente: 'pf' }))?.valor).toBe(250000)
    expect(precoSugeridoComPadrao(ex, [], contexto({ tipoCliente: 'pj' }))?.valor).toBe(200000)
  })
  it('sem tipo de cliente, sem sugestão do padrão', () => {
    expect(precoSugeridoComPadrao(ex, [], contexto({ tipoCliente: null }))).toBeNull()
  })
  it('agência vale como pessoa jurídica', () => {
    expect(precoSugeridoComPadrao(ex, [], contexto({ tipoCliente: 'agencia' }))?.valor).toBe(200000)
  })
})

describe('revisão: metade da tradução simples do idioma (T-123, 4ª rodada)', () => {
  // Carga do banco: inglês, espanhol e português 10,00 e 12,50; francês 13,50 e 15,00.
  const revisao = (idioma: string, tipo: 'pj' | 'pf', valor: number) =>
    linha({ servico: 'revisao', direcao: null, idiomaOrigem: idioma, idiomaDestino: null, tipoCliente: tipo, valor })
  const tabelaRevisao = [
    revisao('en', 'pj', 100000),
    revisao('en', 'pf', 125000),
    revisao('fr', 'pj', 135000),
    revisao('fr', 'pf', 150000),
  ]
  it('sugere a linha do idioma do texto, pelo tipo do cliente, sem pedir o par', () => {
    const fr = item('revisao', 'fr')
    expect(precoSugeridoComPadrao(fr, [], contexto({ padrao: tabelaRevisao }))?.valor).toBe(135000)
    expect(precoSugeridoComPadrao(fr, [], contexto({ padrao: tabelaRevisao, tipoCliente: 'pf' }))?.valor).toBe(150000)
    expect(precoSugeridoComPadrao(item('revisao', 'en'), [], contexto({ padrao: tabelaRevisao }))?.valor).toBe(100000)
  })
  it('idioma sem linha (italiano, alemão, raro): o consultor digita', () => {
    expect(precoSugeridoComPadrao(item('revisao', 'it'), [], contexto({ padrao: tabelaRevisao }))).toBeNull()
  })
  it('a revisão não tem mínimo', () => {
    expect(minimoDoPadraoSugerido(item('revisao', 'fr'), [], contexto({ padrao: tabelaRevisao }))).toBeNull()
  })
})

describe('mínimo da tabela padrão (T-123, 4ª rodada: nunca menos que R$ 180,00 na juramentada de francês)', () => {
  it('juramentada de francês, tradução e versão, pessoa jurídica e física: R$ 180,00', () => {
    for (const tipoCliente of ['pj', 'pf'] as const) {
      for (const [de, para] of [
        ['fr', 'pt'],
        ['pt', 'fr'],
      ]) {
        expect(minimoDoPadraoSugerido(item('juramentada', de, [para]), [], contexto({ tipoCliente }))).toBe(18000)
      }
    }
  })
  it('só a juramentada de francês: simples de francês e juramentada de inglês ficam sem mínimo', () => {
    expect(minimoDoPadraoSugerido(item('simples', 'fr', ['pt']), [], contexto())).toBeNull()
    expect(minimoDoPadraoSugerido(item('juramentada', 'en', ['pt']), [], contexto())).toBeNull()
  })
  it('só quando o preço vem do padrão: cliente com preço próprio do serviço não recebe o mínimo', () => {
    const ex = item('juramentada', 'fr', ['pt'])
    expect(minimoDoPadraoSugerido(ex, [doCliente({ servico: 'juramentada' })], contexto())).toBeNull()
    // Preço do cliente só de simples: o padrão da juramentada vale, com o mínimo.
    expect(minimoDoPadraoSugerido(ex, [doCliente({ servico: 'simples' })], contexto())).toBe(18000)
  })
  it('sem tipo de cliente, linha desativada ou sem mínimo na linha: nulo', () => {
    const ex = item('juramentada', 'fr', ['pt'])
    expect(minimoDoPadraoSugerido(ex, [], contexto({ tipoCliente: null }))).toBeNull()
    expect(minimoDoPadraoSugerido(ex, [], contexto({ padrao: tabela.map((l) => ({ ...l, ativo: false })) }))).toBeNull()
    expect(
      minimoDoPadraoSugerido(ex, [], contexto({ padrao: tabela.map((l) => ({ ...l, valorMinimo: null })) })),
    ).toBeNull()
  })
  it('cada destino tem o seu: francês no segundo destino', () => {
    const dois = item('juramentada', 'pt', ['en', 'fr'])
    expect(minimoDoPadraoSugerido(dois, [], contexto(), 0)).toBeNull()
    expect(minimoDoPadraoSugerido(dois, [], contexto(), 1)).toBe(18000)
  })

  describe('vigente: some com preço digitado', () => {
    it('vale com o preço ainda igual ao sugerido (em qualquer destino)', () => {
      expect(minimoDoPadraoVigente(18000, 400000, [400000])).toBe(18000)
      expect(minimoDoPadraoVigente(18000, 400000, [300000, 400000])).toBe(18000)
    })
    it('some quando o consultor digita outro preço', () => {
      expect(minimoDoPadraoVigente(18000, 400000, [450000])).toBeNull()
      expect(minimoDoPadraoVigente(18000, 400000, [null])).toBeNull()
    })
    it('sem mínimo guardado ou sem sugestão guardada: nulo', () => {
      expect(minimoDoPadraoVigente(null, 400000, [400000])).toBeNull()
      expect(minimoDoPadraoVigente(18000, null, [null])).toBeNull()
    })
  })
})

describe('grade da tela de configuração', () => {
  it('agrupa em pares com uma coluna para cada tipo; simples antes da juramentada, revisão por último', () => {
    const pares = agruparPares(tabela)
    // 12 pares de tradução e versão mais a revisão em inglês.
    expect(pares).toHaveLength(13)
    expect(pares.map((p) => p.servico)).toEqual([
      ...Array(6).fill('simples'),
      ...Array(6).fill('juramentada'),
      'revisao',
    ])
    const ptEn = pares.find((p) => p.chave === chaveDoPar('simples', 'pt', 'en'))
    expect(ptEn?.pj?.valor).toBe(200000)
    expect(ptEn?.pf?.valor).toBe(250000)
    expect(pares.at(-1)?.idiomaDestino).toBeNull()
  })
  it('par com só um tipo deixa o outro nulo', () => {
    const [par] = agruparPares([linha({ tipoCliente: 'pf' })])
    expect(par.pj).toBeNull()
    expect(par.pf).not.toBeNull()
  })
})

describe('par novo', () => {
  const novo = { servico: 'simples', idiomaOrigem: 'pt', idiomaDestino: 'de' } as const
  it('aceita um par com o português em um dos lados que ainda não está na tabela', () => {
    expect(validarNovoPar(novo, tabela)).toBeNull()
    expect(validarNovoPar({ ...novo, idiomaOrigem: 'de', idiomaDestino: 'pt' }, tabela)).toBeNull()
  })
  it('recusa par sem idioma, igual, sem português ou já existente', () => {
    expect(validarNovoPar({ ...novo, idiomaOrigem: '' }, tabela)).toBe('Escolha o idioma de origem.')
    expect(validarNovoPar({ ...novo, idiomaDestino: '' }, tabela)).toBe('Escolha o idioma de destino.')
    expect(validarNovoPar({ ...novo, idiomaDestino: 'pt' }, tabela)).toBe('Origem e destino precisam ser diferentes.')
    expect(validarNovoPar({ ...novo, idiomaOrigem: 'en', idiomaDestino: 'es' }, tabela)).toBe(
      'Um dos idiomas do par precisa ser o português.',
    )
    expect(validarNovoPar({ ...novo, idiomaDestino: 'en' }, tabela)).toBe('Esse par já está na tabela.')
  })
  it('par desativado pode ser acrescentado de novo (reativa)', () => {
    const desativada = tabela.map((l) =>
      l.idiomaDestino === 'en' && l.idiomaOrigem === 'pt' ? { ...l, ativo: false } : l,
    )
    expect(validarNovoPar({ ...novo, idiomaDestino: 'en' }, desativada)).toBeNull()
  })
  it('revisão só precisa do idioma do texto', () => {
    expect(validarNovoPar({ servico: 'revisao', idiomaOrigem: 'fr', idiomaDestino: '' }, tabela)).toBeNull()
    expect(validarNovoPar({ servico: 'revisao', idiomaOrigem: 'en', idiomaDestino: '' }, tabela)).toBe(
      'Esse par já está na tabela.',
    )
    expect(validarNovoPar({ servico: 'revisao', idiomaOrigem: '', idiomaDestino: '' }, tabela)).toBe(
      'Escolha o idioma.',
    )
  })
})

describe('alteracoesDosPrecos (Salvar único das Configurações)', () => {
  const com = (id: string, p: Partial<PrecoPadrao>) => ({ ...linha(p), id })
  const pares = agruparPares([com('a', { tipoCliente: 'pj' }), com('b', { tipoCliente: 'pf', valor: 150000 })])
  const texto = (m: Record<string, string>) => (l: { id: string }) => m[l.id] ?? ''

  it('sem mudança: nada a gravar', () => {
    const r = alteracoesDosPrecos(pares, texto({ a: '20,00', b: '15,00' }), () => true)
    expect(r.alteradas).toEqual([])
    expect(r.erros).toEqual({})
  })

  it('valor mudado e par desativado entram como alteradas', () => {
    const r = alteracoesDosPrecos(pares, texto({ a: '21,00', b: '15,00' }), () => true)
    expect(r.alteradas.map((l) => [l.id, l.valor])).toEqual([['a', 210000]])
    const d = alteracoesDosPrecos(pares, texto({ a: '20,00', b: '15,00' }), () => false)
    expect(d.alteradas.map((l) => [l.id, l.ativo])).toEqual([
      ['a', false],
      ['b', false],
    ])
  })

  it('valor inválido ou vazio vira erro da linha', () => {
    const r = alteracoesDosPrecos(pares, texto({ a: 'abc', b: '' }), () => true)
    expect(Object.keys(r.erros).sort()).toEqual(['a', 'b'])
    expect(r.erros.b).toBe('Informe o valor')
  })
})
