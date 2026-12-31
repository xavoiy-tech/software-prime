import { describe, expect, it } from 'vitest'
import {
  type CotacaoGravavel,
  complementoDoItem,
  type DadosSalvarOrcamento,
  deLinhas,
  type ItemGravavel,
  itemDoDominio,
  itemParaPrazo,
  juntarOpcoes,
  type LinhaOrcamento,
  linhasDoEnvio,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
  paraEnvio,
  paraValidar,
} from './gravacao'
import type { CatalogoIdiomas, Servico } from './item'
import { COMPLEMENTO_VAZIO } from './subtotais'

// ---------------------------------------------------------------------------
// Auxiliares

const CATALOGO: CatalogoIdiomas = new Map([
  ['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }],
  ['en', { nome: 'Inglês', orcaInterno: true, contaPalavras: true }],
  ['es', { nome: 'Espanhol', orcaInterno: true, contaPalavras: true }],
  ['ja', { nome: 'Japonês', orcaInterno: false, contaPalavras: false }],
])

const GRAVADO = { id: 'orc-1', numero: 34396, atualizadoEm: '2026-12-06T15:00:00.123456+00:00' }

function gerador(prefixo = 'opc-novo') {
  let n = 0
  return () => `${prefixo}-${++n}`
}

function item(id: string, servico: Servico, extra: Partial<ItemGravavel> = {}): ItemGravavel {
  return { ...novoItemGravavel(id, servico, `${id}-d0`), ...extra }
}

function orcamento(extra: Partial<OrcamentoGravavel> = {}): OrcamentoGravavel {
  return { ...novoOrcamento(), clienteId: 'cli-1', consultorId: 'pes-1', ...extra }
}

function cotacao(extra: Partial<CotacaoGravavel> = {}): CotacaoGravavel {
  return {
    fornecedorId: 'ext-1',
    fornecedorValor: null,
    fornecedorMoeda: 'BRL',
    fornecedorPrazoDu: null,
    acrescimoPct: null,
    valorClienteManual: null,
    estimada: false,
    interpretes: [],
    ...extra,
  }
}

/** O PostgREST devolve numeric como número JSON: "0.0850" vira 0.085. */
function comoPostgrest<T>(x: T): T {
  if (Array.isArray(x)) return x.map(comoPostgrest) as T
  if (x && typeof x === 'object')
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, comoPostgrest(v)])) as T
  if (typeof x === 'string' && /^-?\d+\.\d+$/.test(x)) return Number(x) as T
  return x
}

function idaEVolta(orc: OrcamentoGravavel, totais: (number | null)[] = [], numeroJson = false) {
  const dados = paraEnvio(orc, totais, gerador())
  const linhas = linhasDoEnvio(dados, GRAVADO)
  const volta = deLinhas(numeroJson ? comoPostgrest(linhas) : linhas)
  const esperado: OrcamentoGravavel = {
    ...orc,
    id: GRAVADO.id,
    numero: GRAVADO.numero,
    atualizadoEm: GRAVADO.atualizadoEm,
    idsDasOpcoes: dados.opcoes.map((o) => o.id),
  }
  return { dados, volta, esperado }
}

/** Nenhum número com casa decimal no envio (dinheiro só como texto exato). */
function numerosNaoInteiros(x: unknown, caminho = ''): string[] {
  if (Array.isArray(x)) return x.flatMap((v, i) => numerosNaoInteiros(v, `${caminho}[${i}]`))
  if (x && typeof x === 'object') return Object.entries(x).flatMap(([k, v]) => numerosNaoInteiros(v, `${caminho}.${k}`))
  return typeof x === 'number' && !Number.isInteger(x) ? [caminho] : []
}

// ---------------------------------------------------------------------------
// Casos do bloco de dados de teste (Plano §7)

const simples = (): OrcamentoGravavel =>
  orcamento({
    recebidoEm: '2026-12-01',
    prazoTipo: 'fatal',
    prazo: '2026-12-10',
    prazoHora: '18:00',
    prazoDias: 5,
    condicaoPagamento: 'd30',
    condicaoDias: 30,
    formaPagamento: 'boleto',
    itens: [
      item('i-simples', 'simples', {
        idiomaOrigem: 'pt',
        destinos: [
          {
            id: 'd-en',
            idioma: 'en',
            preco: 850,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: true,
            cotacao: null,
          },
        ],
        palavras: 1234,
        quantidadeArquivos: 1,
        precoSugerido: 850,
        minimoPadrao: 18000,
        arquivos: [
          {
            id: 'a-1',
            nome: 'contrato.docx',
            paginas: 6,
            imagens: 0,
            digitalizado: false,
            palavrasWord: 1200,
            duracaoSegundos: null,
            selecaoPaginas: '',
            palavras: 1234,
          },
        ],
      }),
    ],
  })

const juramentadaFisica = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-jur', 'juramentada', {
        idiomaOrigem: 'en',
        destinos: [
          {
            id: 'd-pt',
            idioma: 'pt',
            preco: 351000,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
        entrega: 'fisico',
        semTaxaArquivo: true,
        unidade: 'lauda',
        extras: {
          cdt: { valorTotal: 4500, diasUteis: 2 },
          apostila: { valorUnitario: null, acrescimoPct: null, diasUteis: 3 },
          reconhecimento: { valorUnitario: 894, acrescimoPct: 15000, diasUteis: 1 },
          etiqueta: true,
          taxaServico: 0,
          envio: { meio: 'correios', valor: 3500, diasUteis: 2 },
        },
      }),
    ],
  })

const versaoDupla = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-et1', 'juramentada', {
        idiomaOrigem: 'ja',
        destinos: [
          {
            id: 'd-et1',
            idioma: 'pt',
            preco: null,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: cotacao({ fornecedorValor: 80000, fornecedorPrazoDu: 5 }),
          },
        ],
        dupla: { grupo: 'g-1', etapa: 1 },
      }),
      item('i-et2', 'juramentada', {
        idiomaOrigem: 'pt',
        destinos: [
          {
            id: 'd-et2',
            idioma: 'en',
            preco: 351000,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: cotacao({ fornecedorId: null, estimada: true }),
          },
        ],
        dupla: { grupo: 'g-1', etapa: 2 },
      }),
    ],
  })

const comCotacaoEmReais = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-cot', 'simples', {
        idiomaOrigem: 'ja',
        destinos: [
          {
            id: 'd-cot',
            idioma: 'en',
            preco: null,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: cotacao({ fornecedorValor: 150000 }),
          },
        ],
      }),
    ],
  })

const interpretacao = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-int', 'interpretacao', {
        idiomaOrigem: 'en',
        destinos: [
          {
            id: 'd-int',
            idioma: 'pt',
            preco: null,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: cotacao({
              fornecedorId: null,
              acrescimoPct: 5000,
              interpretes: [
                { id: 'p-1', pessoaId: 'ext-5', valor: 80000 },
                { id: 'p-2', pessoaId: 'ext-6', valor: 0 },
              ],
            }),
          },
        ],
        eventos: [
          { id: 'e-1', data: '2026-12-14', inicio: '09:00', fim: '17:30' },
          { id: 'e-2', data: '2026-12-15', inicio: '22:00', fim: '02:00' },
        ],
      }),
    ],
  })

const apostilamentoAvulso = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-apo', 'apostilamento', {
        apostilamento: { quantidade: 3, valorCartorio: null, acrescimoPct: null, taxaServico: 0 },
      }),
    ],
  })

const tresOpcoes = (): OrcamentoGravavel =>
  orcamento({
    comOpcoes: true,
    itens: ['a', 'b', 'c'].map((k, n) =>
      item(`i-op-${k}`, 'simples', {
        idiomaOrigem: 'pt',
        destinos: [
          {
            id: `d-op-${k}`,
            idioma: 'en',
            preco: 850 + n,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
        palavras: 1000,
        prazoDaOpcao: { dias: 3 + n, data: `2026-12-1${n}`, clienteDias: 4 + n, manual: n === 2 },
      }),
    ),
  })

const previa = (): OrcamentoGravavel =>
  orcamento({
    previa: true,
    itens: [
      item('i-prev', 'simples', {
        idiomaOrigem: 'en',
        destinos: [
          {
            id: 'd-prev',
            idioma: 'pt',
            preco: 900,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
        palavras: 500,
        paginasPrevistas: [
          { id: 'pv-1', descricao: 'Notarização', paginas: 2, palavras: 300 },
          { id: 'pv-2', descricao: '', paginas: 1, palavras: null },
        ],
      }),
    ],
  })

const valorZero = (): OrcamentoGravavel =>
  orcamento({
    totalManual: 0,
    itens: [
      item('i-zero', 'simples', {
        idiomaOrigem: 'pt',
        destinos: [
          {
            id: 'd-zero',
            idioma: 'en',
            preco: 0,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
          {
            id: 'd-zero-cot',
            idioma: 'ja',
            preco: null,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: cotacao({ fornecedorValor: 0, acrescimoPct: 0 }),
          },
        ],
      }),
    ],
  })

const video = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-vid', 'video', {
        idiomaOrigem: 'en',
        destinos: [
          {
            id: 'd-vid',
            idioma: 'pt',
            preco: null,
            precoVideo: 351000,
            precoLegendaMinuto: 120000,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
        unidade: 'minuto',
        unidadeVideo: 'palavra',
        videos: [{ duracaoSeg: 90 }, { duracaoSeg: null }, { duracaoSeg: 61 }],
        legenda: true,
        legendaTipo: 'srt',
        legendaAntes: true,
      }),
    ],
  })

const maisIdioma = (): OrcamentoGravavel =>
  orcamento({
    itens: [
      item('i-princ', 'juramentada', {
        idiomaOrigem: 'en',
        destinos: [
          {
            id: 'd-princ',
            idioma: 'pt',
            preco: 351000,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
        entrega: 'digital',
      }),
      item('i-filho', 'juramentada', {
        idiomaOrigem: 'es',
        origemExtraDe: 'i-princ',
        destinos: [
          {
            id: 'd-filho',
            idioma: 'pt',
            preco: 351000,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
        entrega: 'digital',
      }),
    ],
  })

const CASOS: [string, () => OrcamentoGravavel][] = [
  ['simples PT→EN por palavra', simples],
  ['juramentada física com extras', juramentadaFisica],
  ['versão dupla com etapa 2 estimada', versaoDupla],
  ['orçamento com cotação do fornecedor', comCotacaoEmReais],
  ['interpretação com 2 intérpretes e 2 dias', interpretacao],
  ['apostilamento avulso', apostilamentoAvulso],
  ['3 opções', tresOpcoes],
  ['prévia com páginas previstas', previa],
  ['valor zero', valorZero],
  ['vídeo com legenda SRT', video],
  ['"+ idioma" de origem', maisIdioma],
]

// ---------------------------------------------------------------------------

describe('ida e volta: deLinhas(linhasDoEnvio(paraEnvio(orc))) devolve o mesmo orçamento', () => {
  for (const [nome, caso] of CASOS) {
    it(nome, () => {
      const { volta, esperado } = idaEVolta(caso(), [123456])
      expect(volta).toEqual(esperado)
    })
    it(`${nome} (numeric como número JSON do PostgREST)`, () => {
      const { volta, esperado } = idaEVolta(caso(), [123456], true)
      expect(volta).toEqual(esperado)
    })
  }

  it('orçamento já gravado mantém id e ids das opções; opção que falta ganha id novo', () => {
    const orc = { ...tresOpcoes(), id: 'orc-1', idsDasOpcoes: ['opc-a', 'opc-b'] }
    const dados = paraEnvio(orc, [], gerador())
    expect(dados.id).toBe('orc-1')
    expect(dados.opcoes.map((o) => o.id)).toEqual(['opc-a', 'opc-b', 'opc-novo-1'])
  })

  it('orçamento novo não envia id (o banco cria e numera)', () => {
    expect('id' in paraEnvio(simples(), [], gerador())).toBe(false)
  })

  it('orçamento reservado sem opção (T-52) volta sem itens e sem ids de opção', () => {
    const linhas: LinhaOrcamento = {
      ...linhasDoEnvio(paraEnvio(orcamento(), [], gerador()), GRAVADO),
      orcamento_opcoes: [],
    }
    const volta = deLinhas(linhas)
    expect(volta.itens).toEqual([])
    expect(volta.idsDasOpcoes).toEqual([])
    expect(paraEnvio(volta, [], gerador()).opcoes).toEqual([
      expect.objectContaining({ id: 'opc-novo-1', numero: 1, itens: [] }),
    ])
  })
})

describe('dinheiro exato no envio', () => {
  it('preço 0,0850 → "0.0850" → 850 dezmilésimos', () => {
    const dados = paraEnvio(simples(), [], gerador())
    expect(dados.opcoes[0].itens[0].destinos[0].preco_unitario).toBe('0.0850')
    expect(deLinhas(linhasDoEnvio(dados, GRAVADO)).itens[0].destinos[0].preco).toBe(850)
  })

  it('mínimo da tabela padrão 180,00 → "180.00" → 18000 centavos e o destino marcado; nulo continua nulo (T-123, T-174)', () => {
    const dados = paraEnvio(simples(), [], gerador())
    expect(dados.opcoes[0].itens[0].minimo_padrao).toBe('180.00')
    expect(dados.opcoes[0].itens[0].destinos[0].sujeito_ao_minimo).toBe(true)
    expect(deLinhas(linhasDoEnvio(dados, GRAVADO)).itens[0].destinos[0].sujeitoAoMinimo).toBe(true)
    expect(deLinhas(linhasDoEnvio(dados, GRAVADO)).itens[0].minimoPadrao).toBe(18000)
    expect(deLinhas(linhasDoEnvio(paraEnvio(valorZero(), [], gerador()), GRAVADO)).itens[0].minimoPadrao).toBeNull()
  })

  it('total 1.234,56 → "1234.56"; zero → "0.00"; nulo continua nulo', () => {
    const dados = paraEnvio(valorZero(), [123456], gerador())
    expect(dados.opcoes[0].total_sistema).toBe('1234.56')
    expect(dados.total_manual).toBe('0.00')
    expect(paraEnvio(simples(), [null], gerador()).opcoes[0].total_sistema).toBeNull()
    expect(paraEnvio(simples(), [], gerador()).total_manual).toBeNull()
  })

  it('percentuais em escala 2 viram texto: 150% → "150.00"; urgência 0 → "0.00"', () => {
    const dados = paraEnvio(juramentadaFisica(), [], gerador())
    expect(dados.urgencia_pct).toBe('0.00')
    expect(dados.opcoes[0].itens[0].extras.find((x) => x.tipo === 'reconhecimento_firma')?.acrescimo_pct).toBe('150.00')
  })

  it('nenhum número com casas decimais no envio', () => {
    for (const [nome, caso] of CASOS) {
      expect(numerosNaoInteiros(paraEnvio(caso(), [123456], gerador())), nome).toEqual([])
    }
  })

  it('valor em centavos não inteiro é recusado (nunca vira float no banco)', () => {
    const orc = orcamento({ totalManual: 10.5 })
    expect(() => paraEnvio(orc, [], gerador())).toThrow()
  })
})

describe('opções (R24)', () => {
  it('sem opções, 3 itens → 1 opção com os 3, prazos da opção nulos', () => {
    const orc = { ...tresOpcoes(), comOpcoes: false }
    const dados = paraEnvio(orc, [], gerador())
    expect(dados.opcoes).toHaveLength(1)
    expect(dados.opcoes[0]).toMatchObject({ numero: 1, prazo_dias: null, prazo: null, prazo_cliente_dias: null })
    expect(dados.opcoes[0].itens.map((i) => [i.id, i.ordem])).toEqual([
      ['i-op-a', 0],
      ['i-op-b', 1],
      ['i-op-c', 2],
    ])
  })

  it('"o cliente vai escolher" com 1 item → 1 opção (opções inativas)', () => {
    const orc = { ...simples(), comOpcoes: true }
    const dados = paraEnvio(orc, [], gerador())
    expect(dados.opcoes).toHaveLength(1)
    expect(dados.com_opcoes).toBe(true)
    expect(deLinhas(linhasDoEnvio(dados, GRAVADO)).comOpcoes).toBe(true)
  })

  it('com 3 itens → 3 opções numeradas 1..3, cada uma com o prazo do seu item', () => {
    const dados = paraEnvio(tresOpcoes(), [1000, 2000, null], gerador())
    expect(dados.opcoes.map((o) => [o.numero, o.itens.map((i) => i.id), o.prazo_dias, o.prazo_manual])).toEqual([
      [1, ['i-op-a'], 3, false],
      [2, ['i-op-b'], 4, false],
      [3, ['i-op-c'], 5, true],
    ])
    expect(dados.opcoes.map((o) => o.total_sistema)).toEqual(['10.00', '20.00', null])
  })

  it('desligar as opções devolve os prazos das opções ao vazio', () => {
    const dados = paraEnvio({ ...tresOpcoes(), comOpcoes: false }, [], gerador())
    const volta = deLinhas(linhasDoEnvio(dados, GRAVADO))
    expect(volta.itens.every((i) => i.prazoDaOpcao.dias === null && !i.prazoDaOpcao.manual)).toBe(true)
  })
})

describe('etapas e idiomas na mesma opção (T-196)', () => {
  const PRAZO = { dias: 6, data: '2026-12-15', clienteDias: 7, manual: true }
  /** As duas etapas da versão dupla com os serviços avulsos no meio: a opção 1 não é contínua na lista. */
  const agrupado = (): OrcamentoGravavel => {
    const [e1, e2] = versaoDupla().itens
    const [a, b] = tresOpcoes().itens
    return {
      ...tresOpcoes(),
      itens: [{ ...e1, prazoDaOpcao: PRAZO }, a, { ...e2, prazoDaOpcao: PRAZO }, b],
      idsDasOpcoes: ['op-1', 'op-2', 'op-3'],
    }
  }
  /** O mesmo orçamento como era gravado antes: uma opção por serviço, cada uma com o seu prazo. */
  const antigo = (): OrcamentoGravavel => {
    const orc = agrupado()
    return {
      ...orc,
      opcoesPorServico: true,
      idsDasOpcoes: ['op-1', 'op-2', 'op-3', 'op-4'],
      itens: orc.itens.map((it, n) => ({
        ...it,
        prazoDaOpcao: { dias: n + 2, data: `2026-12-1${n}`, clienteDias: n + 3, manual: false },
      })),
    }
  }
  const gravar = (orc: OrcamentoGravavel) => paraEnvio(orc, [100000, 20000, 30000, 40000], gerador())
  const reler = (orc: OrcamentoGravavel) => deLinhas(linhasDoEnvio(gravar(orc), GRAVADO))

  it('uma opção com as duas etapas, um total e um prazo; a posição de cada serviço não muda', () => {
    const dados = gravar(agrupado())
    expect(
      dados.opcoes.map((o) => [o.id, o.numero, o.total_sistema, o.prazo_dias, o.itens.map((i) => i.ordem)]),
    ).toEqual([
      ['op-1', 1, '1000.00', 6, [0, 2]],
      ['op-2', 2, '200.00', 3, [1]],
      ['op-3', 3, '300.00', 4, [3]],
    ])
  })

  it('ida e volta: a mesma ordem, os mesmos ids e prazos, sem a marca do formato antigo', () => {
    const volta = reler(agrupado())
    expect(volta.opcoesPorServico).toBeUndefined()
    expect(volta.idsDasOpcoes).toEqual(['op-1', 'op-2', 'op-3'])
    expect(volta.itens.map((i) => i.id)).toEqual(agrupado().itens.map((i) => i.id))
    expect(volta.itens.map((i) => i.prazoDaOpcao)).toEqual(agrupado().itens.map((i) => i.prazoDaOpcao))
  })

  it('ordem contada por opção (importado): vale a ordem das opções', () => {
    const linhas = linhasDoEnvio(gravar(agrupado()), GRAVADO)
    for (const o of linhas.orcamento_opcoes ?? [])
      (o.orcamento_itens ?? []).forEach((i, n) => {
        i.ordem = n
      })
    const [e1, a, e2, b] = agrupado().itens.map((i) => i.id)
    expect(deLinhas(linhas).itens.map((i) => i.id)).toEqual([e1, e2, a, b])
  })

  it('formato antigo: a leitura marca, e o pedido volta a ser gravado igual (job já aprovado)', () => {
    const dados = gravar(antigo())
    expect(dados.opcoes.map((o) => o.itens.length)).toEqual([1, 1, 1, 1])
    const volta = reler(antigo())
    expect(volta.opcoesPorServico).toBe(true)
    expect(gravar(volta).opcoes).toEqual(dados.opcoes)
  })

  it('juntar: a opção do serviço principal fica, com o maior prazo; preços e serviços não mudam', () => {
    const lido = reler(antigo())
    const junto = juntarOpcoes(lido)
    expect(junto.opcoesPorServico).toBeUndefined()
    expect(junto.idsDasOpcoes).toEqual(['op-1', 'op-2', 'op-4'])
    expect(junto.itens.map((i) => i.prazoDaOpcao.dias)).toEqual([4, 3, 4, 5])
    const semPrazo = (o: OrcamentoGravavel) => o.itens.map(({ prazoDaOpcao: _, ...it }) => it)
    expect(semPrazo(junto)).toEqual(semPrazo(lido))
    expect(gravar(junto).opcoes.map((o) => o.itens.length)).toEqual([2, 1, 1])
    // Já no formato novo: o mesmo objeto.
    expect(juntarOpcoes(junto)).toBe(junto)
  })

  it('opções sem nada ligado nunca são do formato antigo', () => {
    expect(reler(tresOpcoes()).opcoesPorServico).toBeUndefined()
  })
})

describe('moeda (sempre real, T-140)', () => {
  it('orçamento com cotação: moeda e fornecedor_moeda BRL', () => {
    const orc = comCotacaoEmReais()
    const dados = paraEnvio(orc, [], gerador())
    expect(dados.moeda).toBe('BRL')
    expect(dados.opcoes[0].itens[0].destinos[0].cotacao).toMatchObject({
      fornecedor_moeda: 'BRL',
      fornecedor_valor: '1500.00',
    })
    const c = complementoDoItem(orc.itens[0])
    expect(c.cotacoes[0]?.acrescimoPct).toBe(orc.itens[0].destinos[0].cotacao?.acrescimoPct)
  })

  it('moeda fora do real na leitura é erro (não vira BRL por suposição)', () => {
    const linhas = linhasDoEnvio(paraEnvio(simples(), [], gerador()), GRAVADO)
    expect(() => deLinhas({ ...linhas, moeda: 'GBP' })).toThrow(/moeda fora do real/)
    expect(() => deLinhas({ ...linhas, moeda: 'USD' })).toThrow(/moeda fora do real/)
  })
})

describe('valor zero grava zero (não some)', () => {
  it('preço 0, cotação 0, acréscimo 0, intérprete 0 e taxa de serviço 0', () => {
    const z = paraEnvio(valorZero(), [], gerador()).opcoes[0].itens[0]
    expect(z.destinos[0].preco_unitario).toBe('0.0000')
    expect(z.destinos[1].cotacao).toMatchObject({ fornecedor_valor: '0.00', acrescimo_pct: '0.00' })
    const int = paraEnvio(interpretacao(), [], gerador()).opcoes[0].itens[0]
    expect(int.destinos[0].cotacao?.interpretes[1].valor).toBe('0.00')
    const apo = paraEnvio(apostilamentoAvulso(), [], gerador()).opcoes[0].itens[0]
    expect(apo.extras.find((x) => x.tipo === 'taxa_servico')?.valor).toBe('0.00')
  })

  it('CDT com valor 0 continua marcado e com 0', () => {
    const orc = juramentadaFisica()
    orc.itens[0].extras = { ...orc.itens[0].extras, cdt: { valorTotal: 0, diasUteis: null } }
    const volta = deLinhas(linhasDoEnvio(paraEnvio(orc, [], gerador()), GRAVADO))
    expect(volta.itens[0].extras.cdt).toEqual({ valorTotal: 0, diasUteis: null })
  })
})

describe('cotação (D6, D7)', () => {
  it('destino sem cotação não manda bloco de cotação', () => {
    expect(paraEnvio(simples(), [], gerador()).opcoes[0].itens[0].destinos[0].cotacao).toBeNull()
  })

  it('cotação só com a moeda volta como cotação com valor nulo', () => {
    const orc = comCotacaoEmReais()
    orc.itens[0].destinos[0].cotacao = cotacao({ fornecedorId: null })
    const volta = deLinhas(linhasDoEnvio(paraEnvio(orc, [], gerador()), GRAVADO))
    expect(volta.itens[0].destinos[0].cotacao).toEqual(cotacao({ fornecedorId: null }))
  })

  it('interpretação: o destino não guarda fornecedor nem valor; o valor é a soma dos intérpretes', () => {
    const orc = interpretacao()
    orc.itens[0].destinos[0].cotacao = cotacao({
      fornecedorId: 'ext-9',
      fornecedorValor: 99999,
      interpretes: [
        { id: 'p-1', pessoaId: 'ext-5', valor: 80000 },
        { id: 'p-2', pessoaId: 'ext-6', valor: 20000 },
      ],
    })
    const cot = paraEnvio(orc, [], gerador()).opcoes[0].itens[0].destinos[0].cotacao
    expect(cot).toMatchObject({ fornecedor_id: null, fornecedor_valor: null })
    expect(itemDoDominio(orc.itens[0]).destinos[0].cotacao?.fornecedorValor).toBe(100000)
    expect(complementoDoItem(orc.itens[0]).cotacoes[0]?.interpretes).toEqual([{ valor: 80000 }, { valor: 20000 }])
  })

  it('interpretação com um intérprete sem valor: valor do fornecedor nulo', () => {
    const orc = interpretacao()
    const c = orc.itens[0].destinos[0].cotacao as CotacaoGravavel
    c.interpretes = [...c.interpretes, { id: 'p-3', pessoaId: null, valor: null }]
    expect(itemDoDominio(orc.itens[0]).destinos[0].cotacao?.fornecedorValor).toBeNull()
  })

  it('fora da interpretação, intérpretes não são enviados', () => {
    const orc = comCotacaoEmReais()
    const c = orc.itens[0].destinos[0].cotacao as CotacaoGravavel
    c.interpretes = [{ id: 'p-x', pessoaId: 'ext-1', valor: 100 }]
    expect(paraEnvio(orc, [], gerador()).opcoes[0].itens[0].destinos[0].cotacao?.interpretes).toEqual([])
  })
})

describe('extras (R22)', () => {
  it('juramentada física: uma linha por extra marcado, com acréscimo, dias e meio de envio', () => {
    const extras = paraEnvio(juramentadaFisica(), [], gerador()).opcoes[0].itens[0].extras
    expect(extras).toEqual([
      { tipo: 'cdt', quantidade: null, valor: '45.00', acrescimo_pct: null, dias_uteis: 2, meio_envio: null },
      { tipo: 'apostila', quantidade: null, valor: null, acrescimo_pct: null, dias_uteis: 3, meio_envio: null },
      {
        tipo: 'reconhecimento_firma',
        quantidade: null,
        valor: '8.94',
        acrescimo_pct: '150.00',
        dias_uteis: 1,
        meio_envio: null,
      },
      { tipo: 'etiqueta', quantidade: null, valor: null, acrescimo_pct: null, dias_uteis: null, meio_envio: null },
      {
        tipo: 'taxa_servico',
        quantidade: null,
        valor: '0.00',
        acrescimo_pct: null,
        dias_uteis: null,
        meio_envio: null,
      },
      { tipo: 'envio', quantidade: null, valor: '35.00', acrescimo_pct: null, dias_uteis: 2, meio_envio: 'correios' },
    ])
  })

  it('apostilamento avulso (3 apostilas, cartório nulo, taxa 0) vira apostila + taxa_servico e volta', () => {
    const dados = paraEnvio(apostilamentoAvulso(), [], gerador())
    expect(dados.opcoes[0].itens[0].extras).toEqual([
      { tipo: 'apostila', quantidade: 3, valor: null, acrescimo_pct: null, dias_uteis: null, meio_envio: null },
      {
        tipo: 'taxa_servico',
        quantidade: null,
        valor: '0.00',
        acrescimo_pct: null,
        dias_uteis: null,
        meio_envio: null,
      },
    ])
    const volta = deLinhas(linhasDoEnvio(dados, GRAVADO)).itens[0]
    expect(volta.apostilamento).toEqual({ quantidade: 3, valorCartorio: null, acrescimoPct: null, taxaServico: 0 })
    expect(volta.extras.apostila).toBeNull()
  })

  it('acréscimos dos extras chegam ao complemento de valor', () => {
    const c = complementoDoItem(juramentadaFisica().itens[0])
    expect(c.acrescimoReconhecimentoPct).toBe(15000)
    expect(c.acrescimoApostilaPct).toBeNull()
    const apo = apostilamentoAvulso()
    ;(apo.itens[0].apostilamento as { acrescimoPct: number | null }).acrescimoPct = 8000
    expect(complementoDoItem(apo.itens[0]).acrescimoApostilamentoPct).toBe(8000)
  })
})

describe('"+ idioma" de origem e versão dupla', () => {
  it('filho aponta para o principal, na mesma opção', () => {
    const dados = paraEnvio(maisIdioma(), [], gerador())
    expect(dados.opcoes).toHaveLength(1)
    expect(dados.opcoes[0].itens.map((i) => [i.id, i.item_origem_de_id])).toEqual([
      ['i-princ', null],
      ['i-filho', 'i-princ'],
    ])
    expect(itemDoDominio(maisIdioma().itens[1]).origemExtraDe).toBe('i-princ')
  })

  it('versão dupla: mesmo grupo, etapas 1 e 2; etapa 2 juramentada sem "mesmo arquivo"', () => {
    const itens = paraEnvio(versaoDupla(), [], gerador()).opcoes[0].itens
    expect(itens.map((i) => [i.dupla_grupo, i.dupla_etapa, i.mesmo_arquivo_anterior])).toEqual([
      ['g-1', 1, false],
      ['g-1', 2, false],
    ])
    expect(itens[1].destinos[0].cotacao?.estimada).toBe(true)
  })
})

describe('vídeo e arquivos', () => {
  it('durações [90, nulo, 61] vão e voltam', () => {
    const dados = paraEnvio(video(), [], gerador())
    expect(dados.opcoes[0].itens[0].videos_duracao_seg).toEqual([90, null, 61])
    expect(deLinhas(linhasDoEnvio(dados, GRAVADO)).itens[0].videos).toEqual([
      { duracaoSeg: 90 },
      { duracaoSeg: null },
      { duracaoSeg: 61 },
    ])
  })

  it('palavras do Word e digitadas ficam separadas; seleção "1-3, 6" preservada', () => {
    const orc = simples()
    orc.itens[0].arquivos[0] = {
      ...orc.itens[0].arquivos[0],
      palavrasWord: 980,
      palavras: 1100,
      selecaoPaginas: '1-3, 6',
    }
    const a = paraEnvio(orc, [], gerador()).opcoes[0].itens[0].arquivos[0]
    expect([a.palavras_word, a.palavras, a.selecao_paginas]).toEqual([980, 1100, '1-3, 6'])
    const volta = deLinhas(linhasDoEnvio(paraEnvio(orc, [], gerador()), GRAVADO)).itens[0].arquivos[0]
    expect([volta.palavrasWord, volta.palavras, volta.selecaoPaginas]).toEqual([980, 1100, '1-3, 6'])
  })

  it('minutos de legenda com 2 casas vão como texto exato', () => {
    const orc = video()
    orc.itens[0].minutosLegenda = 12.45
    const dados = paraEnvio(orc, [], gerador())
    expect(dados.opcoes[0].itens[0].minutos_legenda).toBe('12.45')
    expect(deLinhas(linhasDoEnvio(dados, GRAVADO)).itens[0].minutosLegenda).toBe(12.45)
  })

  it('arquivo sem nome vai como nulo e volta vazio; horas do banco "HH:MM:SS" voltam "HH:MM"', () => {
    const orc = simples()
    orc.itens[0].arquivos[0] = { ...orc.itens[0].arquivos[0], nome: '' }
    const linhas = linhasDoEnvio(paraEnvio(orc, [], gerador()), GRAVADO)
    expect(linhas.orcamento_opcoes[0].orcamento_itens[0].orcamento_item_arquivos[0].nome).toBeNull()
    const comSegundos: LinhaOrcamento = { ...linhas, prazo_hora: '18:00:00' }
    const volta = deLinhas(comSegundos)
    expect(volta.itens[0].arquivos[0].nome).toBe('')
    expect(volta.prazoHora).toBe('18:00')
  })
})

describe('adaptadores para as regras', () => {
  it('complementoDoItem nunca devolve o complemento vazio e a unidade vem do item', () => {
    const c = complementoDoItem(juramentadaFisica().itens[0])
    expect(c).not.toBe(COMPLEMENTO_VAZIO)
    expect(c.unidade).toBe('lauda')
    expect(c.semTaxaArquivo).toBe(true)
    expect(c.cotacoes).toEqual([null])
  })

  it('complemento: palavras previstas somadas; páginas dos documentos com a seleção quando parcial', () => {
    expect(complementoDoItem(previa().itens[0]).palavrasPrevistas).toBe(300)
    const orc = simples()
    orc.itens[0].arquivos[0] = { ...orc.itens[0].arquivos[0], selecaoPaginas: '1-3' }
    expect(complementoDoItem(orc.itens[0]).paginasDosDocumentos).toEqual([6])
    orc.itens[0].paginasParciais = true
    expect(complementoDoItem(orc.itens[0]).paginasDosDocumentos).toEqual([3])
  })

  it('complemento: duração só dos arquivos de áudio e vídeo', () => {
    const orc = simples()
    orc.itens[0].arquivos = [
      { ...orc.itens[0].arquivos[0], id: 'a-v', nome: 'entrevista.mp4', duracaoSegundos: 125 },
      { ...orc.itens[0].arquivos[0], id: 'a-w', nome: 'roteiro.docx', duracaoSegundos: 999 },
    ]
    expect(complementoDoItem(orc.itens[0]).segundosAudioVideo).toBe(125)
    expect(itemDoDominio(orc.itens[0]).temArquivoDeMidia).toBe(true)
  })

  it('itemDoDominio: nomes dos arquivos e risco de formatação (PDF sem formatação escolhida)', () => {
    const orc = simples()
    orc.itens[0].arquivos[0] = { ...orc.itens[0].arquivos[0], nome: 'certidao.pdf' }
    const it = itemDoDominio(orc.itens[0])
    expect(it.nomesArquivos).toEqual(['certidao.pdf'])
    expect(it.formatacaoEmRisco).toBe(true)
    orc.itens[0].formatacao = 'diagramacao'
    expect(itemDoDominio(orc.itens[0]).formatacaoEmRisco).toBe(false)
  })

  it('itemParaPrazo: envio pelos Correios conta no prazo, por motoboy não', () => {
    const it = juramentadaFisica().itens[0]
    const correios = itemParaPrazo(it, CATALOGO).extras.find((x) => x.tipo === 'envio')
    expect(correios).toEqual({ tipo: 'envio', diasUteis: 2, descricao: 'Correios' })
    it.extras = { ...it.extras, envio: { meio: 'motoboy', valor: 2000, diasUteis: null } }
    expect(itemParaPrazo(it, CATALOGO).extras.find((x) => x.tipo === 'envio')?.descricao).toBe('Motoboy')
  })

  it('itemParaPrazo: destino com idioma não interno é externo e leva o prazo do fornecedor', () => {
    const p = itemParaPrazo(versaoDupla().itens[0], CATALOGO)
    expect(p.destinos).toEqual([{ externo: true, fornecedorPrazoDu: 5 }])
    expect(itemParaPrazo(simples().itens[0], CATALOGO).destinos).toEqual([{ externo: false, fornecedorPrazoDu: null }])
    expect(itemParaPrazo(video().itens[0], CATALOGO).segundosVideo).toBe(151)
  })

  it('paraValidar: cliente e solicitante dos cadastros, datas dos marcos no fuso de São Paulo', () => {
    const orc = { ...simples(), solicitanteId: 'sol-1' }
    orc.marcos = { ...orc.marcos, enviadoEm: '2026-12-02T01:30:00+00:00' }
    const v = paraValidar(orc, {
      cliente: { nome: 'Cliente Exemplo', tipo: 'pj' },
      nomeDoSolicitante: 'Aline Exemplo',
      temJob: false,
    })
    expect(v.cliente).toEqual({ id: 'cli-1', nome: 'Cliente Exemplo', tipo: 'pj' })
    expect(v.solicitante).toBe('Aline Exemplo')
    expect(v.enviadoEm).toBe('2026-12-01')
    expect(v.prazo).toEqual({ tipo: 'fatal', data: '2026-12-10', dataCliente: null })
    expect(v.itens[0].nomesArquivos).toEqual(['contrato.docx'])
  })

  it('paraValidar: solicitante digitado prevalece; sem cliente fica sem nome', () => {
    const orc = { ...simples(), clienteId: null, solicitanteNome: '  Bruno Exemplo ' }
    const v = paraValidar(orc, { cliente: null, nomeDoSolicitante: null, temJob: false })
    expect(v.cliente).toEqual({ id: null, nome: '', tipo: null })
    expect(v.solicitante).toBe('Bruno Exemplo')
  })
})

describe('formato do envio', () => {
  it('textos vazios viram nulo; marcos e número nunca vão no envio', () => {
    const orc = simples()
    orc.obs = '   '
    orc.marcos = { ...orc.marcos, enviadoEm: '2026-12-02T10:00:00Z', valorMinimo: 5000 }
    const dados: DadosSalvarOrcamento = paraEnvio({ ...orc, numero: 999 }, [], gerador())
    expect(dados.obs).toBeNull()
    for (const chave of ['numero', 'enviado_em', 'arquivado_em', 'valor_minimo', 'documento_final_em']) {
      expect(chave in dados, chave).toBe(false)
    }
  })
})
