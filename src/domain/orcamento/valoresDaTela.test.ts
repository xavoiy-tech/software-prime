import { describe, expect, it } from 'vitest'
import type { PrecoCliente } from '@/domain/clientes'
import { criarCalendario } from '@/domain/diasUteis'
import { catalogoDeTeste } from '@/testes/orcamento'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { mudarPrazoDoFornecedor, mudarValorDoFornecedor } from './formularioValores'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import type { Servico } from './item'
import {
  ajustesDoTotal,
  apostilamentoDoItem,
  avisoDoNome,
  campoExtraDaCondicao,
  categoriaDoServico,
  condicoesDaLista,
  type ExternoParaLista,
  extrasDoItem,
  formasDaLista,
  fornecedorDigitado,
  fornecedoresDoAlvo,
  frasesDeCobranca,
  linhasDoItem,
  mapaDeTaxasPorArquivo,
  tabelasPorArquivo,
  textoDaCotacao,
  totalDaTela,
} from './valoresDaTela'

// ---------------------------------------------------------------------------
// Auxiliares

const catalogo = catalogoDeTeste()
let seq = 0
const novoId = () => `id-${++seq}`
const ctx = () => ({ novoId })

function bloco(servico: Servico, de: string | null, para: string | null, extra: Partial<ItemGravavel> = {}) {
  const base = novoItemGravavel(novoId(), servico, novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: de,
    destinos: [{ ...base.destinos[0], idioma: para }],
    palavras: 1000,
    quantidadeArquivos: 1,
    ...extra,
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function comPreco(it: ItemGravavel, preco: number | null): ItemGravavel {
  return { ...it, destinos: it.destinos.map((d) => ({ ...d, preco })) }
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), clienteId: 'c1', consultorId: 'p1', itens, ...resto },
    clienteTexto: 'Maria',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: 'c1',
  }
}

function contextoDoCalculo(extra: Partial<ContextoDoCalculo> = {}): ContextoDoCalculo {
  return {
    catalogo,
    parametros: {
      padraoApostila: 4500,
      padraoReconhecimento: 1200,
      acrescimoCartorioPct: 10000,
      acrescimoCotacaoPct: 10000,
      taxasArquivo: [
        { idioma: 'en', valor: 1200 },
        { idioma: 'es', valor: 1500 },
      ],
    },
    cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
    temJob: false,
    ...extra,
  }
}

const taxas = mapaDeTaxasPorArquivo(contextoDoCalculo().parametros.taxasArquivo)
const calc = (e: EstadoDoFormulario, extra: Partial<ContextoDoCalculo> = {}) =>
  calcularOrcamento(e, contextoDoCalculo(extra))

const precos: PrecoCliente[] = [
  { servico: 'simples', direcao: 'traducao', idiomaOrigem: null, idiomaDestino: null, unidade: 'lauda', valor: 350000 },
]
const clienteComTabela = { nome: 'Acme', moeda: 'BRL' as const, precos, valorMinimo: null }
const clienteSemTabela = { nome: 'Acme', moeda: 'BRL' as const, precos: [], valorMinimo: null }

// ---------------------------------------------------------------------------

describe('frases de cobrança', () => {
  const normal = estado([bloco('simples', 'en', 'pt')])
  const raro = estado([bloco('simples', 'ja', 'pt')])
  const frases = (e: EstadoDoFormulario, c: Parameters<typeof frasesDeCobranca>[1]) =>
    frasesDeCobranca(calc(e), c, catalogo)

  it('sem cliente cadastrado', () => {
    expect(frases(normal, null)).toEqual(['Sem cliente cadastrado: digite o valor de cada linha.'])
  })

  it('cliente com tabela', () => {
    const [primeira, resumo] = frases(normal, clienteComTabela)
    expect(primeira).toBe(
      'Tabela de Acme: já preenchido abaixo conforme o serviço (simples, juramentada, revisão) e a direção (tradução ou versão); pode ser alterado.',
    )
    expect(resumo).toContain('Simples')
  })

  it('cliente sem preço', () => {
    expect(frases(normal, clienteSemTabela)).toEqual(['Acme não tem preço no cadastro: digite o valor de cada linha.'])
  })

  it('todos os destinos em cotação (os idiomas vêm do catálogo)', () => {
    expect(frases(raro, clienteComTabela)).toEqual([
      'Idioma fora de inglês, espanhol e francês: o valor vem da consulta ao fornecedor (preço do cadastro do cliente não se aplica).',
    ])
  })

  it('mistura: a frase da tabela mais os outros idiomas dependem do fornecedor', () => {
    const base = bloco('simples', 'pt', 'en')
    const misto = estado([{ ...base, destinos: [base.destinos[0], { ...base.destinos[0], id: 'd2', idioma: 'ja' }] }])
    const r = frases(misto, clienteComTabela)
    expect(r[0]).toMatch(/^Tabela de Acme/)
    expect(r[r.length - 1]).toBe('Os outros idiomas dependem da consulta ao fornecedor.')
  })

  it('Interpretação não conta como idioma fora da lista (só ela: nada de "Idioma fora de…")', () => {
    const r = frases(estado([bloco('interpretacao', 'en', 'pt')]), clienteComTabela)
    expect(r.join(' ')).not.toContain('Idioma fora de')
    expect(r.join(' ')).not.toContain('Os outros idiomas')
  })

  it('Tradução comum mais Interpretação: sem "os outros idiomas dependem do fornecedor"', () => {
    const r = frases(estado([bloco('simples', 'en', 'pt'), bloco('interpretacao', 'ja', 'pt')]), clienteComTabela)
    expect(r[0]).toMatch(/^Tabela de Acme/)
    expect(r.join(' ')).not.toContain('Os outros idiomas')
  })
})

// ---------------------------------------------------------------------------

describe('fornecedores da lista', () => {
  const ext = (
    id: string,
    nome: string,
    categorias: ExternoParaLista['categorias'],
    pares: [string, string][],
    ativo = true,
  ) => ({
    id,
    nome,
    categorias,
    pares: pares.map(([origem, destino]) => ({ origem, destino })),
    ativo,
  })
  const externos: ExternoParaLista[] = [
    ext('a', 'Ana', ['simples'], [['ja', 'pt']]),
    ext('b', 'Bia', ['simples'], [['pt', 'ja']]),
    ext('c', 'Caio', ['juramentada'], [['ja', 'pt']]),
    ext('d', 'Duda', ['simples'], [['ja', 'pt']], false),
    ext('e', 'Edu', ['interpretacao'], []),
    ext('f', 'Fábio', ['simples'], [['zh', 'pt']]),
  ]
  const ids = (l: { valor: string }[]) => l.map((o) => o.valor)
  const item = (servico: Servico, de: string | null, para: string | null) => bloco(servico, de, para)

  it('só os ativos do par e da categoria', () => {
    expect(ids(fornecedoresDoAlvo(externos, item('simples', 'ja', 'pt'), 0))).toEqual(['a'])
    expect(ids(fornecedoresDoAlvo(externos, item('simples', 'pt', 'ja'), 0))).toEqual(['b'])
  })

  it('juramentada usa os juramentados', () => {
    expect(categoriaDoServico('juramentada')).toBe('juramentada')
    expect(ids(fornecedoresDoAlvo(externos, item('juramentada', 'ja', 'pt'), 0))).toEqual(['c'])
  })

  it('sem ninguém no par, qualquer um da categoria', () => {
    expect(ids(fornecedoresDoAlvo(externos, item('simples', 'ja', 'ar'), 0)).sort()).toEqual(['a', 'b', 'f'])
  })

  it('Revisão: quem atende o idioma em qualquer par; Interpretação: os intérpretes', () => {
    expect(ids(fornecedoresDoAlvo(externos, item('revisao', 'ja', null), 0)).sort()).toEqual(['a', 'b'])
    expect(ids(fornecedoresDoAlvo(externos, item('interpretacao', 'ja', 'pt'), 0))).toEqual(['e'])
  })

  it('o escolhido aparece mesmo desativado, com a marca', () => {
    const l = fornecedoresDoAlvo(externos, item('simples', 'ja', 'pt'), 0, 'd')
    expect(l.find((o) => o.valor === 'd')?.rotulo).toBe('Duda (desativado)')
  })

  it('texto digitado: cadastrado, desativado, equipe e nome novo', () => {
    const equipe = [{ nome: 'Gabi Interna', ativo: true }]
    expect(fornecedorDigitado('  ana ', externos, equipe)).toEqual({ tipo: 'cadastrado', id: 'a' })
    expect(fornecedorDigitado('Duda', externos, equipe)).toEqual({ tipo: 'desativado', nome: 'Duda' })
    expect(fornecedorDigitado('gabi  interna', externos, equipe)).toEqual({ tipo: 'equipe', nome: 'gabi interna' })
    expect(fornecedorDigitado('Zé Novo', externos, equipe)).toEqual({ tipo: 'novo', nome: 'Zé Novo' })
    expect(fornecedorDigitado('  ', externos, equipe)).toEqual({ tipo: 'vazio' })
    expect(fornecedorDigitado('Aná', externos, equipe)).toEqual({ tipo: 'novo', nome: 'Aná' })
  })

  it('frases sobre o nome digitado', () => {
    expect(avisoDoNome({ tipo: 'novo', nome: 'Zé' })).toBe(
      'Zé não está cadastrado: ele será criado como pendente (coordenação completa depois em Executores Externos).',
    )
    expect(avisoDoNome({ tipo: 'cadastrado', id: 'a' })).toBeNull()
    expect(avisoDoNome({ tipo: 'vazio' })).toBeNull()
    expect(avisoDoNome({ tipo: 'desativado', nome: 'Duda' })).toMatch(/desativado/)
    expect(avisoDoNome({ tipo: 'equipe', nome: 'Gabi' })).toBe(
      'Gabi é da equipe interna: escolha um fornecedor externo.',
    )
  })
})

// ---------------------------------------------------------------------------

describe('linhas do item', () => {
  const linhas = (e: EstadoDoFormulario, n = 0) => {
    const c = calc(e)
    return linhasDoItem(e, c, n, catalogo, taxas)
  }

  it('serviço: rótulo, unidade, quantidade, preço e o subtotal do cálculo (nunca recalculado)', () => {
    const e = estado([comPreco(bloco('simples', 'en', 'pt', { palavras: 1234, unidade: 'lauda' }), 350000)])
    const c = calc(e)
    const { linhas: ls } = linhasDoItem(e, c, 0, catalogo, taxas)
    expect(ls).toHaveLength(1)
    expect(ls[0]).toMatchObject({
      tipo: 'servico',
      campo: 'preco',
      preco: 350000,
      unidade: 'por lauda',
      unidadeAlternavel: 'item',
      unidadeValor: 'lauda',
      quantidade: '8,87',
      rotulo: 'Tradução Simples · Inglês → Português',
    })
    expect(ls[0].subtotal).toBe(c.subtotais[0].linhas[0].centavos)
    expect(ls[0].subtotal).toBe(c.subtotais[0].total)
  })

  it('por palavra mostra a quantidade em palavras', () => {
    const e = estado([comPreco(bloco('simples', 'en', 'pt', { palavras: 1234, unidade: 'palavra' }), 850)])
    expect(linhas(e).linhas[0]).toMatchObject({ unidade: 'por palavra', quantidade: '1.234' })
  })

  it('o número do bloco só aparece com mais de um bloco; com opções, "Opção N"', () => {
    const um = linhas(estado([bloco('simples', 'en', 'pt')])).linhas[0].rotulo
    expect(um).toBe('Tradução Simples · Inglês → Português')
    const dois = estado([bloco('simples', 'en', 'pt'), bloco('revisao', 'en', null)])
    expect(linhas(dois, 0).linhas[0].rotulo).toBe('1. Tradução Simples · Inglês → Português')
    expect(linhas(dois, 1).linhas[0].rotulo).toBe('2. Revisão · Inglês')
    const opcoes = estado([bloco('simples', 'en', 'pt'), bloco('simples', 'es', 'pt')], { comOpcoes: true })
    expect(linhas(opcoes, 1).linhas[0].rotulo).toBe('Opção 2 · Tradução Simples · Espanhol → Português')
  })

  it('com mais de um destino, cada um tem a sua linha e o seu preço; a unidade só na primeira', () => {
    const base = bloco('simples', 'pt', 'en')
    const item: ItemGravavel = {
      ...base,
      destinos: [
        { ...base.destinos[0], preco: 850 },
        { ...base.destinos[0], id: 'd2', idioma: 'es', preco: 900 },
      ],
    }
    const ls = linhas(estado([item])).linhas
    expect(ls.map((l) => [l.destino, l.preco, l.unidadeAlternavel])).toEqual([
      [0, 850, 'item'],
      [1, 900, null],
    ])
    expect(ls[1].falta).toEqual({ nome: 'preco', alvo: 1 })
    expect(ls[0].subtotal + ls[1].subtotal).toBe(calc(estado([item])).subtotais[0].total)
  })

  it('destino em cotação vira a marca da cotação, com o valor ao cliente do cálculo', () => {
    const base = bloco('simples', 'ja', 'pt')
    const e0 = estado([base])
    const e = mudarValorDoFornecedor(e0, 0, 0, 30000, ctx()).estado
    const ls = linhas(e).linhas
    expect(ls).toHaveLength(1)
    expect(ls[0]).toMatchObject({ tipo: 'cotacao', campo: null, subtotal: 60000 })
  })

  it('vídeo: linha de tradução e legendagem por minuto', () => {
    const v = bloco('video', 'en', 'pt', {
      palavras: 480,
      videos: [{ duracaoSeg: 180 }],
      legenda: true,
      legendaTipo: 'srt',
      unidadeVideo: 'lauda',
      destinos: [
        {
          id: 'dv',
          idioma: 'pt',
          preco: null,
          precoVideo: 40000,
          precoLegendaMinuto: 2000,
          sujeitoAoMinimo: false,
          cotacao: null,
        },
      ],
    })
    const c = calc(estado([v]))
    const ls = linhasDoItem(estado([v]), c, 0, catalogo, taxas).linhas
    expect(ls.map((l) => l.tipo)).toEqual(['video', 'legenda'])
    expect(ls[0]).toMatchObject({
      campo: 'precoVideo',
      unidade: 'por lauda',
      unidadeAlternavel: 'video',
      rotulo: 'Vídeo · tradução · Inglês → Português',
    })
    expect(ls[1]).toMatchObject({
      campo: 'precoLegendaMinuto',
      unidade: 'por minuto',
      quantidade: '3,00',
      rotulo: 'Vídeo · legendagem · Inglês → Português',
    })
    expect(ls[1].subtotal).toBe(c.subtotais[0].linhas[1].centavos)
  })

  it('formatação: "× N idiomas" só na Editoração', () => {
    const base = bloco('simples', 'pt', 'en', { formatacao: 'editoracao', paginas: 10, precoFormatacao: 1500 })
    const dois: ItemGravavel = {
      ...base,
      destinos: [base.destinos[0], { ...base.destinos[0], id: 'd2', idioma: 'es' }],
    }
    const fmt = (it: ItemGravavel) => linhas(estado([it])).linhas.find((l) => l.tipo === 'formatacao')
    expect(fmt(dois)).toMatchObject({
      rotulo: 'Editoração × 2 idiomas',
      unidade: 'por página',
      quantidade: '10',
      campo: 'precoFormatacao',
    })
    expect(fmt({ ...dois, formatacao: 'diagramacao' })?.rotulo).toBe('Diagramação')
    const imagens = fmt({ ...base, formatacao: 'imagens_diagramadas', imagens: 7 })
    expect(imagens).toMatchObject({ unidade: 'por imagem', quantidade: '7' })
  })

  it('taxa por arquivo: valor do par, só leitura; ES→EN não tem; "×" tira e a frase aparece', () => {
    const jur = (de: string, para: string, extra: Partial<ItemGravavel> = {}) =>
      comPreco(bloco('juramentada', de, para, { entrega: 'digital', quantidadeArquivos: 2, ...extra }), 100)
    const taxa = (e: EstadoDoFormulario) => linhas(e).linhas.find((l) => l.tipo === 'taxa_arquivo')
    expect(taxa(estado([jur('en', 'pt')]))).toMatchObject({
      campo: null,
      precoTexto: 'R$ 12,00',
      quantidade: '2',
      subtotal: 2400,
      podeTirarTaxa: true,
    })
    expect(taxa(estado([jur('es', 'pt')]))?.precoTexto).toBe('R$ 15,00')
    expect(taxa(estado([jur('es', 'en')]))).toBeUndefined()
    const sem = linhas(estado([jur('en', 'pt', { semTaxaArquivo: true })]))
    expect(sem.linhas.some((l) => l.tipo === 'taxa_arquivo')).toBe(false)
    expect(sem.taxaRemovida).toBe(true)
    expect(linhas(estado([jur('es', 'en', { semTaxaArquivo: true })])).taxaRemovida).toBe(false)
  })
})

// ---------------------------------------------------------------------------

describe('texto da cotação', () => {
  const raro = (resto: Partial<OrcamentoGravavel> = {}) => estado([bloco('simples', 'ja', 'pt')], resto)
  const texto = (e: EstadoDoFormulario, hoje = '2026-12-14', cal = criarCalendario()) =>
    textoDaCotacao(e, calc(e), 0, 0, { acrescimoCotacaoPct: 10000 }, { hoje, calendario: cal })

  it('sem valor do fornecedor: nada de "nosso valor em cima"', () => {
    const t = texto(raro())
    expect(t?.nossoValor).toBeNull()
    expect(t?.acrescimoEfetivo).toBe(10000)
  })

  it('com valor: "Nosso valor em cima: R$ x"', () => {
    const e = mudarValorDoFornecedor(raro(), 0, 0, 30000, ctx()).estado
    const t = texto(e)
    expect(t?.nossoValor).toBe('Nosso valor em cima: R$ 300,00')
    expect(t?.valorAoCliente).toBe(60000)
  })

  it('prazo do fornecedor em dias úteis (feriado no caminho) e o aviso de prazo não posterior', () => {
    let e = mudarPrazoDoFornecedor(raro(), 0, 0, 5, ctx()).estado
    // Segunda 21/12 + 5 dias úteis: 22, 23, 24, (25 é feriado), 28, 29: o fornecedor entrega em 29/12.
    expect(texto(e, '2026-12-21')?.avisoDoPrazo).toBeNull()
    e = { ...e, orc: { ...e.orc, prazo: '2026-12-29' } }
    expect(texto(e, '2026-12-21')?.avisoDoPrazo).toBe(
      'O prazo do orçamento (29/12/2026) não é posterior à entrega do fornecedor.',
    )
    e = { ...e, orc: { ...e.orc, prazo: '2026-12-30' } }
    expect(texto(e, '2026-12-21')?.avisoDoPrazo).toBeNull()
  })

  it('sem prazo informado: nenhum aviso de prazo', () => {
    expect(texto(raro())?.avisoDoPrazo).toBeNull()
  })

  it('interpretação: total dos intérpretes e sem frase de prazo próprio', () => {
    const e0 = estado([bloco('interpretacao', 'en', 'pt', { palavras: null, quantidadeArquivos: null })])
    const sem = textoDaCotacao(
      e0,
      calc(e0),
      0,
      0,
      { acrescimoCotacaoPct: 10000 },
      { hoje: '2026-12-14', calendario: criarCalendario() },
    )
    expect(sem?.avisoDoPrazo).toBeNull()
    expect(sem?.totalDosInterpretes).toBeNull()
  })
})

// ---------------------------------------------------------------------------

describe('extras e apostilamento', () => {
  const padroes = { apostila: 4500, reconhecimento: 1200, acrescimoPct: 10000 }
  const jur = (extras: ItemGravavel['extras']) =>
    estado([comPreco(bloco('juramentada', 'en', 'pt', { entrega: 'digital', quantidadeArquivos: 2, extras }), 100)])
  const vazio = { cdt: null, apostila: null, reconhecimento: null, etiqueta: false, taxaServico: null, envio: null }

  it('só aparecem os extras marcados, com o subtotal do cálculo', () => {
    const e = jur({
      ...vazio,
      cdt: { valorTotal: 10000, diasUteis: null },
      apostila: { valorUnitario: null, acrescimoPct: null, diasUteis: null },
      taxaServico: 1500,
    })
    const extras = extrasDoItem(e, calc(e), 0, padroes)
    expect(extras.map((x) => x.tipo)).toEqual(['cdt', 'apostila', 'taxa_servico', 'envio'])
    expect(extras[0].subtotal).toBe(10000)
    // 2 arquivos × R$ 45,00 (padrão) + 100% = R$ 180,00
    expect(extras[1]).toMatchObject({
      subtotal: 18000,
      padrao: 4500,
      valor: null,
      acrescimoEfetivo: 10000,
      salvarComoPadrao: null,
    })
    expect(extras[2].subtotal).toBe(1500)
  })

  it('valor diferente do padrão oferece "Salvar como padrão"; igual ao padrão ou zero, não', () => {
    const com = (v: number | null) =>
      extrasDoItem(
        jur({ ...vazio, apostila: { valorUnitario: v, acrescimoPct: null, diasUteis: null } }),
        calc(jur({ ...vazio, apostila: { valorUnitario: v, acrescimoPct: null, diasUteis: null } })),
        0,
        padroes,
      )[0]
    expect(com(5000).salvarComoPadrao).toBe(5000)
    expect(com(4500).salvarComoPadrao).toBeNull()
    expect(com(0).salvarComoPadrao).toBeNull()
    expect(com(null).salvarComoPadrao).toBeNull()
  })

  it('apostilamento avulso: "Salvar como padrão" é oferecido em R$', () => {
    const avulso = estado([bloco('apostilamento', null, null)])
    const item = {
      ...avulso.orc.itens[0],
      apostilamento: { quantidade: 2, valorCartorio: 1500, acrescimoPct: null, taxaServico: 0 },
    }
    const real = estado([item])
    expect(apostilamentoDoItem(real, calc(real), 0, padroes)?.salvarComoPadrao).toBe(1500)
  })

  it('envio ao cliente só quando a entrega pede; "+ idioma" de origem não tem extras', () => {
    const fisico = estado([
      comPreco(
        bloco('juramentada', 'en', 'pt', {
          entrega: 'fisico',
          extras: { ...vazio, envio: { meio: 'correios', valor: 3500, diasUteis: 2 } },
        }),
        100,
      ),
    ])
    const extras = extrasDoItem(fisico, calc(fisico), 0, padroes)
    expect(extras).toEqual([
      expect.objectContaining({
        tipo: 'envio',
        valor: 3500,
        subtotal: 3500,
        rotulo: 'Envio ao cliente (Correios) *',
        falta: 'envioValor',
      }),
    ])
    const principal = bloco('juramentada', 'en', 'pt', {
      entrega: 'digital',
      extras: { ...vazio, cdt: { valorTotal: 1000, diasUteis: null }, taxaServico: 0 },
    })
    const filho = { ...bloco('juramentada', 'es', 'pt'), origemExtraDe: principal.id }
    const e = estado([principal, filho])
    expect(extrasDoItem(e, calc(e), 1, padroes)).toEqual([])
  })

  it('apostilamento avulso: a frase do cartório e o subtotal', () => {
    const it = bloco('apostilamento', null, null, {
      palavras: null,
      quantidadeArquivos: 3,
      apostilamento: { quantidade: 3, valorCartorio: 4000, acrescimoPct: 5000, taxaServico: 1500 },
    })
    const e = estado([it])
    const a = apostilamentoDoItem(e, calc(e), 0, padroes)
    expect(a?.frase).toBe('Cartório: 3 × R$ 40,00 = R$ 120,00 · com acréscimo: R$ 180,00 · + taxa de serviço R$ 15,00')
    expect(a?.subtotal).toBe(19500)
    expect(a?.salvarComoPadrao).toBe(4000)
    expect(a?.acrescimoEfetivo).toBe(5000)
  })

  it('apostilamento sem valor usa o padrão e o acréscimo da configuração', () => {
    const it = bloco('apostilamento', null, null, {
      palavras: null,
      quantidadeArquivos: 2,
      apostilamento: { quantidade: 2, valorCartorio: null, acrescimoPct: null, taxaServico: 0 },
    })
    const e = estado([it])
    const a = apostilamentoDoItem(e, calc(e), 0, padroes)
    expect(a?.frase).toBe('Cartório: 2 × R$ 45,00 = R$ 90,00 · com acréscimo: R$ 180,00 · + taxa de serviço R$ 0,00')
    expect(a?.salvarComoPadrao).toBeNull()
    expect(apostilamentoDoItem(estado([bloco('simples', 'en', 'pt')]), calc(e), 0, padroes)).toBeNull()
  })
})

// ---------------------------------------------------------------------------

describe('ajustes e total', () => {
  const um = (resto: Partial<OrcamentoGravavel> = {}) =>
    estado([comPreco(bloco('simples', 'en', 'pt', { unidade: 'palavra' }), 100_000)], resto)
  const cliente = (valorMinimo: number | null, moeda: 'BRL' = 'BRL') => ({ valorMinimo, moeda })
  const ajustes = (e: EstadoDoFormulario, c: ReturnType<typeof cliente> | null = null) =>
    ajustesDoTotal(
      e,
      calc(e, {
        cliente: {
          nome: 'M',
          tipo: 'pf',
          moeda: c?.moeda ?? 'BRL',
          valorMinimo: c?.valorMinimo ?? null,
          solicitantes: [],
        },
      }),
    )

  it('mínimo aplicado: a frase, a caixa e o dispensado', () => {
    // 1.000 palavras × R$ 10,00 = R$ 10.000,00; mínimo R$ 15.000,00
    const a = ajustes(um(), cliente(1_500_000))
    expect(a.minimo).toEqual({
      frase:
        'Valor mínimo de cobrança deste cliente: R$ 15.000,00 · os serviços somam R$ 10.000,00, então o orçamento sai pelo mínimo.',
      mostrarCaixa: true,
      dispensado: false,
    })
    expect(ajustes(um({ dispensaMinimo: true }), cliente(1_500_000)).minimo?.dispensado).toBe(true)
    expect(ajustes(um(), cliente(500)).minimo).toBeNull()
  })

  it('mínimo da tabela padrão (T-174): a frase fala só do serviço que sobe e diz que o resto soma por fora', () => {
    const frances = () => {
      const it = comPreco(bloco('juramentada', 'fr', 'pt', { unidade: 'palavra' }), 800)
      return { ...it, minimoPadrao: 18_000, destinos: it.destinos.map((d) => ({ ...d, sujeitoAoMinimo: true })) }
    }
    const doPadrao = (extra: Partial<OrcamentoGravavel> = {}) => estado([frances()], extra)
    // O formatador usa espaço sem quebra entre o R$ e o número.
    const semNbsp = (s: string | undefined) => s?.replace(/\s/g, ' ')
    // 1.000 palavras × R$ 0,08 = R$ 80,00; mínimo da tabela padrão R$ 180,00
    const a = ajustes(doPadrao())
    expect(semNbsp(a.minimo?.frase)).toBe(
      'Valor mínimo deste serviço (tabela de preços padrão): R$ 180,00 · este serviço soma R$ 80,00, então ele sai pelo mínimo.',
    )
    expect(a.minimo).toMatchObject({ mostrarCaixa: true, dispensado: false })
    expect(ajustes(doPadrao({ dispensaMinimo: true })).minimo?.dispensado).toBe(true)
    // Francês R$ 80,00 + simples R$ 10.000,00: o francês sobe a R$ 180,00 e a frase continua sendo a do francês.
    const comSimples = estado([frances(), comPreco(bloco('simples', 'en', 'pt', { unidade: 'palavra' }), 100_000)])
    expect(semNbsp(ajustes(comSimples).minimo?.frase)).toContain(
      'este serviço soma R$ 80,00, então ele sai pelo mínimo; o resto do orçamento soma por fora.',
    )
    // Dois mínimos ao mesmo tempo: uma frase para cada, cada um com a sua origem.
    const dois = semNbsp(ajustes(doPadrao(), cliente(1_500_000)).minimo?.frase)
    expect(dois).toContain('Valor mínimo deste serviço (tabela de preços padrão): R$ 180,00')
    expect(dois).toContain(
      'Valor mínimo de cobrança deste cliente: R$ 15.000,00 · os serviços somam R$ 180,00, então o orçamento sai pelo mínimo.',
    )
    // Sem nome de idioma fixo no texto.
    expect(a.minimo?.frase).not.toMatch(/franc/i)
  })

  it('desconto: equivalente em R$ (percentual) e em % (valor); escondido só com Apostilamento', () => {
    const pct = ajustes(um({ descontoTipo: 'pct', descontoPct: 1000 }))
    expect(pct.descontoEquivalente).toBe('= R$ 1.000,00')
    const valor = ajustes(um({ descontoTipo: 'valor', descontoValor: 125_000 }))
    expect(valor.descontoEquivalente).toBe('≈ 12,5% de desconto')
    expect(ajustes(um()).descontoEquivalente).toBeNull()
    const apo = estado([
      bloco('apostilamento', null, null, {
        palavras: null,
        quantidadeArquivos: 1,
        apostilamento: { quantidade: 1, valorCartorio: 4000, acrescimoPct: 0, taxaServico: 0 },
      }),
    ])
    expect(ajustes(apo).descontoVisivel).toBe(false)
    expect(ajustes(um()).descontoVisivel).toBe(true)
  })

  it('urgência escondida só com Interpretação e Apostilamento', () => {
    expect(ajustes(um()).urgenciaVisivel).toBe(true)
    const int = estado([bloco('interpretacao', 'en', 'pt', { palavras: null, quantidadeArquivos: null })])
    expect(ajustes(int).urgenciaVisivel).toBe(false)
  })

  it('B.V.: "= R$ x · líquido" em % e "≈ y% · líquido" em valor', () => {
    const pct = ajustes(um({ bvTipo: 'pct', bvValor: 1000 }))
    expect(pct.bv).toBe('= R$ 1.000,00 · líquido para a empresa: R$ 9.000,00')
    const valor = ajustes(um({ bvTipo: 'valor', bvValor: 125_000 }))
    expect(valor.bv).toBe('≈ 12,5% · líquido para a empresa: R$ 8.750,00')
    expect(ajustes(um()).bv).toBeNull()
  })

  it('valor final ajustado: a frase com a diferença; sem ajuste, nada', () => {
    const a = ajustes(um({ totalManual: 1_050_000 }))
    expect(a.podeAjustarOValorFinal).toBe(true)
    expect(a.calculado).toBe(1_000_000)
    expect(a.ajuste).toBe('Calculado pelo sistema: R$ 10.000,00 · ajustado manualmente (+R$ 500,00, +5,0%)')
    expect(ajustes(um()).ajuste).toBeNull()
    const menos = ajustes(um({ totalManual: 950_000 })).ajuste
    expect(menos).toBe('Calculado pelo sistema: R$ 10.000,00 · ajustado manualmente (-R$ 500,00, -5,0%)')
  })

  it('com opções ou valor por arquivo não dá para ajustar o valor final', () => {
    const opc = estado([comPreco(bloco('simples', 'en', 'pt'), 1000), comPreco(bloco('simples', 'es', 'pt'), 2000)], {
      comOpcoes: true,
    })
    expect(ajustes(opc).podeAjustarOValorFinal).toBe(false)
    expect(ajustes(um({ valorPorArquivo: true })).podeAjustarOValorFinal).toBe(false)
  })

  it('total: o valor e, com opções, uma linha por opção ("de X, com desconto"); total = menor das opções', () => {
    const e = estado(
      [
        comPreco(bloco('simples', 'en', 'pt', { unidade: 'palavra' }), 100_000),
        comPreco(bloco('simples', 'es', 'pt', { unidade: 'palavra' }), 200_000),
      ],
      {
        comOpcoes: true,
        descontoTipo: 'pct',
        descontoPct: 1000,
      },
    )
    const c = calc(e)
    const t = totalDaTela(e, c)
    expect(t.total).toBe(900_000)
    expect(t.opcoes).toEqual([
      { rotulo: 'Opção 1 · Tradução Simples', valor: 900_000, deBruto: 1_000_000 },
      { rotulo: 'Opção 2 · Tradução Simples', valor: 1_800_000, deBruto: 2_000_000 },
    ])
    const sem = totalDaTela(um(), calc(um()))
    expect(sem.opcoes).toEqual([])
    expect(sem.total).toBe(1_000_000)
  })
})

// ---------------------------------------------------------------------------

describe('tabela por arquivo', () => {
  const arq = (
    it: ItemGravavel,
    palavras: (number | null)[],
    nomes = palavras.map((_, i) => `arq${i + 1}.docx`),
  ): ItemGravavel => {
    const novo = definirNomesDosArquivos(it, nomes, novoId)
    return { ...novo, arquivos: novo.arquivos.map((a, i) => ({ ...a, palavras: palavras[i] })) }
  }
  const base = () => comPreco(bloco('simples', 'en', 'pt', { unidade: 'palavra', palavras: 3000 }), 10_000)
  const tabelas = (e: EstadoDoFormulario) => tabelasPorArquivo(e, calc(e), catalogo, taxas)

  it('sem a caixa "Valor por arquivo" não há tabela', () => {
    const e = estado([arq(base(), [1000, 2000])])
    expect(tabelas(e)).toEqual([])
  })

  it('cada arquivo com a tradução; a soma fecha com o serviço', () => {
    const e = estado([arq(base(), [1000, 2000])], { valorPorArquivo: true })
    const [t] = tabelas(e)
    expect(t.resultado.arquivos.map((a) => [a.nome, a.palavras, a.traducao])).toEqual([
      ['arq1.docx', 1000, 100000],
      ['arq2.docx', 2000, 200000],
    ])
    expect(t.resultado.totalDoServico).toBe(300000)
    expect(t.aviso).toBeNull()
  })

  it('diferença abaixo de R$ 1,00 vai para o último arquivo', () => {
    // 3 arquivos de 333 palavras a R$ 0,0100 = R$ 3,33 cada; as 1000 palavras do serviço dão R$ 10,00.
    const it = comPreco(bloco('simples', 'en', 'pt', { unidade: 'palavra', palavras: 1000 }), 100)
    const e = estado([arq(it, [333, 333, 333])], { valorPorArquivo: true })
    const [t] = tabelas(e)
    expect(t.resultado.arquivos.map((a) => a.traducao)).toEqual([333, 333, 334])
    expect(t.resultado.ajustado).toBe(true)
    expect(t.aviso).toBeNull()
  })

  it('palavras muito diferentes do serviço: avisa que não fecha', () => {
    const e = estado([arq(base(), [100, 100])], { valorPorArquivo: true })
    const [t] = tabelas(e)
    expect(t.aviso).toContain('não fecha com o valor do serviço')
  })

  it('arquivo sem palavras informadas = sem tabela', () => {
    const e = estado([arq(base(), [1000, null])], { valorPorArquivo: true })
    expect(tabelas(e)).toEqual([])
  })

  it('Vídeo, Interpretação e Apostilamento nunca têm tabela', () => {
    const v = arq(bloco('video', 'en', 'pt', { videos: [{ duracaoSeg: 60 }], unidadeVideo: 'palavra' }), [100])
    const i = arq(bloco('interpretacao', 'en', 'pt'), [100])
    const a = arq(bloco('apostilamento', null, null), [100])
    expect(tabelas(estado([v], { valorPorArquivo: true }))).toEqual([])
    expect(tabelas(estado([i], { valorPorArquivo: true }))).toEqual([])
    expect(tabelas(estado([a], { valorPorArquivo: true }))).toEqual([])
  })

  it('juramentada leva a taxa por arquivo inteira em cada arquivo', () => {
    const it = comPreco(
      bloco('juramentada', 'en', 'pt', { unidade: 'palavra', palavras: 3000, entrega: 'digital' }),
      10_000,
    )
    const e = estado([arq(it, [1000, 2000])], { valorPorArquivo: true })
    const [t] = tabelas(e)
    expect(t.resultado.arquivos.map((a) => a.traducao)).toEqual([101200, 201200])
  })
})

// ---------------------------------------------------------------------------

describe('listas de pagamento', () => {
  const condicoes = [
    { codigo: 'a', nome: 'A', modo: 'nota' as const, dias: 30, foraOMes: false, ativo: true },
    { codigo: 'b', nome: 'B', modo: 'nota' as const, dias: 45, foraOMes: false, ativo: false },
  ]
  it('condições ativas mais a atual, mesmo desativada', () => {
    expect(condicoesDaLista(condicoes, null).map((c) => c.codigo)).toEqual(['a'])
    expect(condicoesDaLista(condicoes, 'b').map((c) => c.codigo)).toEqual(['a', 'b'])
  })
  it('o campo ao lado da condição: texto em "Outro prazo", dias no faturamento mensal, nada nas outras', () => {
    const lista = [
      { codigo: 'a', nome: 'À vista', modo: 'antecipado' as const, dias: 0, foraOMes: false },
      { codigo: 'mensal', nome: 'Faturamento mensal', modo: 'mensal' as const, dias: null, foraOMes: false },
      { codigo: 'outro', nome: 'Outro prazo', modo: 'nota' as const, dias: null, foraOMes: false },
    ]
    expect(campoExtraDaCondicao('outro', lista)).toBe('texto')
    expect(campoExtraDaCondicao('mensal', lista)).toBe('dias')
    expect(campoExtraDaCondicao('a', lista)).toBeNull()
    expect(campoExtraDaCondicao(null, lista)).toBeNull()
    expect(campoExtraDaCondicao('desconhecida', lista)).toBeNull()
  })
  it('formas ativas mais a atual', () => {
    const formas = [
      { codigo: 'pix', nome: 'Pix', ativo: true },
      { codigo: 'ted', nome: 'TED', ativo: false },
    ]
    expect(formasDaLista(formas, null).map((f) => f.codigo)).toEqual(['pix'])
    expect(formasDaLista(formas, 'ted').map((f) => f.codigo)).toEqual(['pix', 'ted'])
  })
})
