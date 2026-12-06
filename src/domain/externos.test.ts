import { describe, expect, it } from 'vitest'
import {
  adicionarPar,
  agruparIdiomas,
  type ExternoDaLista,
  filtrarExternos,
  funcaoDoExterno,
  type IdiomaOpcao,
  idiomasDosPares,
  inverterPar,
  ordenarExternos,
  type Par,
  paresCurto,
  prioridadesValidas,
  removerPar,
  siglaDoIdioma,
  siglasPorCodigo,
  validarExterno,
} from './externos'

// Dados fictícios (nenhuma pessoa real).
const SIGLAS = { pt: 'PT', en: 'EN', es: 'ES', fr: 'FR', ja: 'JA' }

const par = (origem: string, destino: string): Par => ({ origem, destino })

describe('funcaoDoExterno', () => {
  it('só intérprete → Intérprete; o resto → Tradutor externo', () => {
    expect(funcaoDoExterno(['interpretacao'])).toBe('Intérprete')
    expect(funcaoDoExterno(['simples'])).toBe('Tradutor externo')
    expect(funcaoDoExterno(['juramentada', 'interpretacao'])).toBe('Tradutor externo')
    expect(funcaoDoExterno(['simples', 'juramentada'])).toBe('Tradutor externo')
  })
})

describe('prioridadesValidas', () => {
  it('assinatura só para quem é Tradutor Juramentado', () => {
    expect(prioridadesValidas(['simples'], { assinatura: true, traducao: false })).toBe(false)
    expect(prioridadesValidas(['juramentada'], { assinatura: true, traducao: false })).toBe(true)
    expect(prioridadesValidas(['simples'], { assinatura: false, traducao: true })).toBe(true)
  })
})

describe('validarExterno', () => {
  it('pede nome, categoria e variante com as mensagens do protótipo', () => {
    expect(validarExterno({ nome: ' ', categorias: [], temVariante: true, variante: ' ' })).toEqual([
      'Informe o nome',
      'Marque pelo menos uma categoria',
      'Informe qual é a variante',
    ])
  })
  it('o nº, se digitado, tem só números', () => {
    const base = { nome: 'Fulano', categorias: ['simples'] as const, temVariante: false, variante: '' }
    expect(validarExterno({ ...base, num: '12a' })).toEqual(['O nº deve ter só números'])
    expect(validarExterno({ ...base, num: ' 119 ' })).toEqual([])
    expect(validarExterno({ ...base, num: '' })).toEqual([])
  })
  it('variante só é exigida se a caixa estiver marcada', () => {
    expect(validarExterno({ nome: 'Fulano', categorias: ['simples'], temVariante: false, variante: '' })).toEqual([])
    expect(validarExterno({ nome: 'Fulano', categorias: ['simples'], temVariante: true, variante: 'x' })).toEqual([])
  })
})

describe('pares', () => {
  it('"nos dois sentidos" grava os dois, sem duplicar', () => {
    const r = adicionarPar([par('en', 'pt')], 'en', 'pt', true)
    expect(r).toEqual({ pares: [par('en', 'pt'), par('pt', 'en')] })
    const de = adicionarPar([], 'en', 'pt', true)
    expect('pares' in de && de.pares).toHaveLength(2)
  })

  it('um sentido só', () => {
    expect(adicionarPar([], 'es', 'pt', false)).toEqual({ pares: [par('es', 'pt')] })
  })

  it('recusa origem igual ao destino e campo vazio', () => {
    expect('erro' in adicionarPar([], 'en', 'en', false)).toBe(true)
    expect('erro' in adicionarPar([], '', 'en', false)).toBe(true)
    expect('erro' in adicionarPar([], 'en', '', true)).toBe(true)
  })

  it('"⇄ contrário" acrescenta o inverso uma vez só', () => {
    const um = [par('en', 'pt')]
    const dois = inverterPar(um, par('en', 'pt'))
    expect(dois).toEqual([par('en', 'pt'), par('pt', 'en')])
    expect(inverterPar(dois, par('en', 'pt'))).toEqual(dois)
  })

  it('remover tira só o par escolhido', () => {
    expect(removerPar([par('en', 'pt'), par('pt', 'en')], par('en', 'pt'))).toEqual([par('pt', 'en')])
  })
})

describe('paresCurto', () => {
  it('↔ quando há os dois sentidos, com o estrangeiro primeiro', () => {
    expect(paresCurto([par('pt', 'en'), par('en', 'pt')], SIGLAS)).toBe('EN ↔ PT')
    expect(paresCurto([par('en', 'pt'), par('pt', 'en')], SIGLAS)).toBe('EN ↔ PT')
  })

  it('→ quando há um sentido só', () => {
    expect(paresCurto([par('pt', 'es')], SIGLAS)).toBe('PT → ES')
    expect(paresCurto([par('es', 'pt')], SIGLAS)).toBe('ES → PT')
  })

  it('pares com português primeiro, separados por " · ", sem repetir', () => {
    const pares = [par('es', 'fr'), par('en', 'pt'), par('pt', 'en'), par('pt', 'ja')]
    expect(paresCurto(pares, SIGLAS)).toBe('EN ↔ PT · PT → JA · ES → FR')
  })

  it('sem pares, texto vazio (a tela mostra "a preencher")', () => {
    expect(paresCurto([], SIGLAS)).toBe('')
  })

  it('idioma sem sigla conhecida aparece em maiúsculas', () => {
    expect(paresCurto([par('xx', 'pt')], SIGLAS)).toBe('XX → PT')
  })
})

describe('idiomasDosPares e siglas', () => {
  it('lista os idiomas sem o português e sem repetir', () => {
    expect(idiomasDosPares([par('en', 'pt'), par('pt', 'en'), par('es', 'fr')])).toEqual(['en', 'es', 'fr'])
  })

  it('sigla curta ou, se nula, as 3 primeiras letras do nome', () => {
    expect(siglaDoIdioma({ nome: 'Inglês', sigla: 'EN' })).toBe('EN')
    expect(siglaDoIdioma({ nome: 'Catalão', sigla: null })).toBe('CAT')
    expect(siglasPorCodigo([{ codigo: 'ca', nome: 'Catalão', sigla: null }])).toEqual({ ca: 'CAT' })
  })
})

describe('agruparIdiomas', () => {
  const idioma = (codigo: string, nome: string, maisComum: boolean, ordem: number, ativo = true): IdiomaOpcao => ({
    codigo,
    nome,
    sigla: null,
    maisComum,
    ordem,
    ativo,
  })
  const todos = [
    idioma('de', 'Alemão', false, 5),
    idioma('en', 'Inglês', true, 1),
    idioma('pt', 'Português', true, 2),
    idioma('la', 'Latim', false, 30, false),
  ]

  it('"Mais comuns" no topo; desativado só entra se estiver em uso', () => {
    const g = agruparIdiomas(todos)
    expect(g.maisComuns.map((i) => i.codigo)).toEqual(['en', 'pt'])
    expect(g.outros.map((i) => i.codigo)).toEqual(['de'])
    expect(agruparIdiomas(todos, new Set(['la'])).outros.map((i) => i.codigo)).toEqual(['de', 'la'])
  })
})

describe('filtrarExternos e ordenarExternos', () => {
  const base = { variante: null, obs: null, pares: [] as Par[] }
  const lista: ExternoDaLista[] = [
    { ...base, num: '10', nome: 'Ana Souza', categorias: ['simples'], pares: [par('en', 'pt')] },
    { ...base, num: '2', nome: 'Bruno Lima', categorias: ['juramentada'], variante: 'espanhol da Argentina' },
    { ...base, num: null, nome: 'Zélia Prado', categorias: ['interpretacao'], obs: 'Atende fora do horário' },
    { ...base, num: null, nome: 'Carla Dias', categorias: ['simples', 'juramentada'], pares: [par('es', 'fr')] },
  ]
  const todos = { busca: '', idioma: '', categoria: '' as const }

  it('busca sem acento em nome, nº, variante e observações', () => {
    expect(filtrarExternos(lista, { ...todos, busca: 'zelia' }).map((x) => x.nome)).toEqual(['Zélia Prado'])
    expect(filtrarExternos(lista, { ...todos, busca: 'ARGENTINA' }).map((x) => x.nome)).toEqual(['Bruno Lima'])
    expect(filtrarExternos(lista, { ...todos, busca: 'horario' }).map((x) => x.nome)).toEqual(['Zélia Prado'])
    expect(filtrarExternos(lista, { ...todos, busca: '10' }).map((x) => x.nome)).toEqual(['Ana Souza'])
  })

  it('filtra por idioma (nas duas pontas do par) e por categoria', () => {
    expect(filtrarExternos(lista, { ...todos, idioma: 'en' }).map((x) => x.nome)).toEqual(['Ana Souza'])
    expect(filtrarExternos(lista, { ...todos, idioma: 'fr' }).map((x) => x.nome)).toEqual(['Carla Dias'])
    expect(filtrarExternos(lista, { ...todos, categoria: 'juramentada' }).map((x) => x.nome)).toEqual([
      'Bruno Lima',
      'Carla Dias',
    ])
  })

  it('ordem por nº numérico (2 antes de 10), sem nº por último, depois nome', () => {
    expect(ordenarExternos(lista).map((x) => x.nome)).toEqual(['Bruno Lima', 'Ana Souza', 'Carla Dias', 'Zélia Prado'])
  })
})
