import { describe, expect, it } from 'vitest'
import type { CondicaoPagamento, PrecoCliente } from '@/domain/clientes'
import type { Moeda } from '@/domain/dinheiro'
import { catalogoDeTeste } from '@/testes/orcamento'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { type ContextoDoFormulario, type EstadoDoFormulario, normalizar, type ResultadoDaAcao } from './formulario'
import {
  ATALHOS_DE_ACRESCIMO,
  AVISO_ACRESCIMO_ALTO,
  AVISO_SEM_VALOR_DO_FORNECEDOR,
  AVISO_VALOR_MENOR_QUE_O_DO_FORNECEDOR,
  adicionarInterprete,
  aplicarPrecosDoCliente,
  arredondarTotal,
  chaveDaSugestao,
  definirTotalManual,
  definirValorAoCliente,
  dispensarMinimo,
  escolherFornecedor,
  idDoNomeCadastrado,
  marcarEstimada,
  mudarAcrescimo,
  mudarApostilamento,
  mudarBV,
  mudarCondicao,
  mudarDesconto,
  mudarExtra,
  mudarFormaPagamento,
  mudarInterprete,
  mudarPrazoDoFornecedor,
  mudarPrecoDaFormatacao,
  mudarPrecoDoDestino,
  mudarUnidade,
  mudarUnidadeDoVideo,
  mudarUrgencia,
  mudarValorDoFornecedor,
  normalizarValores,
  preencherFormaDoCliente,
  recolocarTaxaPorArquivo,
  removerInterprete,
  type SugestaoAnterior,
  tirarTaxaPorArquivo,
  usarAtalhoDeAcrescimo,
  valorDoFornecedor,
} from './formularioValores'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import type { Servico } from './item'
import type { PrecoPadrao } from './precoPadrao'

// ---------------------------------------------------------------------------
// Auxiliares

function contexto(): ContextoDoFormulario {
  let n = 0
  return { catalogo: catalogoDeTeste(), novoId: () => `id-${++n}` }
}

let seq = 0
function bloco(servico: Servico, de: string | null, para: string | null, extra: Partial<ItemGravavel> = {}) {
  const base = novoItemGravavel(`i${++seq}`, servico, `d${seq}`)
  return {
    ...base,
    idiomaOrigem: de,
    destinos: [{ ...base.destinos[0], idioma: para }],
    palavras: 1000,
    quantidadeArquivos: 1,
    ...extra,
  } satisfies ItemGravavel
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

const cotacaoDe = (r: ResultadoDaAcao, n = 0, k = 0) => r.estado.orc.itens[n].destinos[k].cotacao

function contextoDoCalculo(extra: Partial<ContextoDoCalculo> = {}): ContextoDoCalculo {
  return {
    catalogo: catalogoDeTeste(),
    parametros: {
      padraoApostila: 4500,
      padraoReconhecimento: 1200,
      acrescimoCartorioPct: 10000,
      acrescimoCotacaoPct: 10000,
      taxasArquivo: [{ idioma: 'en', valor: 1200 }],
    },
    cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
    temJob: false,
    ...extra,
  }
}

// ---------------------------------------------------------------------------
// Preços, unidade e taxa por arquivo

describe('preços do destino', () => {
  it('preço de 4 casas (R$ 0,0850) vira 850 e o subtotal fecha em centavos', () => {
    const e = estado([bloco('simples', 'pt', 'en', { palavras: 1234 })])
    const r = mudarPrecoDoDestino(e, 0, 0, 'preco', 850)
    expect(r.estado.orc.itens[0].destinos[0].preco).toBe(850)
    const c = calcularOrcamento(r.estado, contextoDoCalculo())
    // 1.234 palavras × R$ 0,0850 = R$ 104,89 (meio para cima)
    expect(c.subtotais[0].linhas[0].centavos).toBe(10489)
  })

  it('preço zero é válido e conta zero', () => {
    const e = estado([bloco('simples', 'pt', 'en')])
    const r = mudarPrecoDoDestino(e, 0, 0, 'preco', 0)
    expect(r.estado.orc.itens[0].destinos[0].preco).toBe(0)
    expect(calcularOrcamento(r.estado, contextoDoCalculo()).subtotais[0].total).toBe(0)
  })

  it('mesmo valor devolve o mesmo estado', () => {
    const e = estado([bloco('simples', 'pt', 'en')])
    expect(mudarPrecoDoDestino(e, 0, 0, 'preco', null).estado).toBe(e)
    expect(mudarPrecoDaFormatacao(e, 0, null).estado).toBe(e)
  })

  it('trocar a unidade muda a quantidade, não o preço', () => {
    const e = estado([bloco('simples', 'pt', 'en', { palavras: 1234 })])
    const comPreco = mudarPrecoDoDestino(e, 0, 0, 'preco', 10000).estado
    const lauda = mudarUnidade(comPreco, 0, 'lauda').estado
    expect(lauda.orc.itens[0].destinos[0].preco).toBe(10000)
    expect(lauda.orc.itens[0].unidade).toBe('lauda')
    const porPalavra = calcularOrcamento(comPreco, contextoDoCalculo()).subtotais[0].total
    const porLauda = calcularOrcamento(lauda, contextoDoCalculo()).subtotais[0].total
    expect(porPalavra).toBe(123400)
    expect(porLauda).toBe(887)
  })

  it('unidade do vídeo, preço do vídeo e da formatação', () => {
    const e = estado([bloco('video', 'en', 'pt', { formatacao: null })])
    expect(mudarUnidadeDoVideo(e, 0, 'palavra').estado.orc.itens[0].unidadeVideo).toBe('palavra')
    expect(mudarPrecoDoDestino(e, 0, 0, 'precoVideo', 5000).estado.orc.itens[0].destinos[0].precoVideo).toBe(5000)
    expect(
      mudarPrecoDoDestino(e, 0, 0, 'precoLegendaMinuto', 7000).estado.orc.itens[0].destinos[0].precoLegendaMinuto,
    ).toBe(7000)
    expect(mudarPrecoDaFormatacao(e, 0, 3000).estado.orc.itens[0].precoFormatacao).toBe(3000)
  })

  it('tirar e recolocar a taxa por arquivo vale para o serviço inteiro', () => {
    const e = estado([bloco('juramentada', 'en', 'pt', { entrega: 'digital' })])
    const sem = tirarTaxaPorArquivo(e, 0).estado
    expect(sem.orc.itens[0].semTaxaArquivo).toBe(true)
    expect(tirarTaxaPorArquivo(sem, 0).estado).toBe(sem)
    const volta = recolocarTaxaPorArquivo(sem, 0).estado
    expect(volta.orc.itens[0].semTaxaArquivo).toBe(false)
    const linhas = (x: EstadoDoFormulario) => calcularOrcamento(x, contextoDoCalculo()).subtotais[0].linhas
    expect(linhas(e).some((l) => l.tipo === 'taxa_arquivo' && l.centavos === 1200)).toBe(true)
    expect(linhas(sem).some((l) => l.tipo === 'taxa_arquivo')).toBe(false)
  })

  it('ES→EN não tem taxa por arquivo (par sem português)', () => {
    const e = estado([bloco('juramentada', 'es', 'en', { entrega: 'digital' })])
    expect(calcularOrcamento(e, contextoDoCalculo()).subtotais[0].linhas.some((l) => l.tipo === 'taxa_arquivo')).toBe(
      false,
    )
  })
})

// ---------------------------------------------------------------------------
// Cotação do fornecedor

describe('cotação do fornecedor', () => {
  const raro = () => estado([bloco('simples', 'ja', 'pt')])
  const externos = [
    { id: 'f1', nome: 'Ana Souza', ativo: true },
    { id: 'f2', nome: 'Beto Lima', ativo: false },
  ]

  it('a primeira alteração cria a cotação na moeda do orçamento, com acréscimo padrão (vazio)', () => {
    const c = contexto()
    const r = mudarValorDoFornecedor(raro(), 0, 0, 30000, c)
    expect(cotacaoDe(r)).toMatchObject({
      fornecedorMoeda: 'BRL',
      fornecedorValor: 30000,
      acrescimoPct: null,
      estimada: false,
      interpretes: [],
    })
  })

  it('padrão de 100% e atalhos +50 +80 +100 +200 +300', () => {
    expect(ATALHOS_DE_ACRESCIMO).toEqual([5000, 8000, 10000, 20000, 30000])
    const c = contexto()
    let e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    const v = (x: EstadoDoFormulario) => calcularOrcamento(x, contextoDoCalculo()).valores.valorAoClienteDaCotacao(0, 0)
    expect(v(e)).toBe(60000)
    for (const [pct, esperado] of [
      [5000, 45000],
      [8000, 54000],
      [10000, 60000],
      [20000, 90000],
      [30000, 120000],
    ]) {
      e = usarAtalhoDeAcrescimo(e, 0, 0, pct, c).estado
      expect(v(e)).toBe(esperado)
    }
  })

  it('acréscimo acima de 999,99% é recusado com aviso e o estado fica intacto', () => {
    const c = contexto()
    const e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    const r = mudarAcrescimo(e, 0, 0, 100_000, c)
    expect(r.estado).toBe(e)
    expect(r.aviso).toBe(AVISO_ACRESCIMO_ALTO)
    expect(cotacaoDe(mudarAcrescimo(e, 0, 0, null, c))?.acrescimoPct).toBeNull()
  })

  it('valor ao cliente recalcula o acréscimo (R$ 300 e final R$ 600 = 100%)', () => {
    const c = contexto()
    const e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    const r = definirValorAoCliente(e, 0, 0, 60000, c)
    expect(cotacaoDe(r)?.acrescimoPct).toBe(10000)
    expect(r.aviso).toBeNull()
  })

  it('final de R$ 1.000,00 sobre R$ 300,00 = 233,33% e o valor volta R$ 999,99 (efeito conhecido)', () => {
    const c = contexto()
    const e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    const r = definirValorAoCliente(e, 0, 0, 100000, c)
    expect(cotacaoDe(r)?.acrescimoPct).toBe(23333)
    expect(calcularOrcamento(r.estado, contextoDoCalculo()).valores.valorAoClienteDaCotacao(0, 0)).toBe(99999)
  })

  it('recusa final menor que o do fornecedor, sem valor do fornecedor e acima de 999,99%', () => {
    const c = contexto()
    const e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    const menor = definirValorAoCliente(e, 0, 0, 29999, c)
    expect(menor.estado).toBe(e)
    expect(menor.aviso).toBe(AVISO_VALOR_MENOR_QUE_O_DO_FORNECEDOR)
    const alto = definirValorAoCliente(e, 0, 0, 30000 * 12, c)
    expect(alto.estado).toBe(e)
    expect(alto.aviso).toBe(AVISO_ACRESCIMO_ALTO)
    const sem = mudarPrazoDoFornecedor(raro(), 0, 0, 5, c).estado
    const semValor = definirValorAoCliente(sem, 0, 0, 50000, c)
    expect(semValor.estado).toBe(sem)
    expect(semValor.aviso).toBe(AVISO_SEM_VALOR_DO_FORNECEDOR)
    expect(definirValorAoCliente(raro(), 0, 0, 50000, c).aviso).toBe(AVISO_SEM_VALOR_DO_FORNECEDOR)
  })

  it('valor ao cliente vazio volta ao acréscimo padrão', () => {
    const c = contexto()
    let e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    e = definirValorAoCliente(e, 0, 0, 60000, c).estado
    expect(cotacaoDe(definirValorAoCliente(e, 0, 0, null, c))?.acrescimoPct).toBeNull()
  })

  it('valor estimado liga e desliga', () => {
    const c = contexto()
    const e = marcarEstimada(raro(), 0, 0, true, c).estado
    expect(cotacaoDe({ estado: e, aviso: null })?.estimada).toBe(true)
    expect(cotacaoDe(marcarEstimada(e, 0, 0, false, c))?.estimada).toBe(false)
  })

  it('nome igual a um cadastro ativo (maiúscula e espaços) vira o id; acento diferente é outro nome', () => {
    const c = contexto()
    const r = escolherFornecedor(raro(), 0, 0, { nome: '  ana   SOUZA ' }, externos, c)
    expect(cotacaoDe(r)).toMatchObject({ fornecedorId: 'f1', fornecedorNome: null })
    const acento = escolherFornecedor(raro(), 0, 0, { nome: 'Aná Souza' }, externos, c)
    expect(cotacaoDe(acento)).toMatchObject({ fornecedorId: null, fornecedorNome: 'Aná Souza' })
    expect(idDoNomeCadastrado('ana souza', externos)).toBe('f1')
  })

  it('nome de cadastro desativado não vira id (o banco recusa): fica como nome digitado', () => {
    const c = contexto()
    expect(idDoNomeCadastrado('Beto Lima', externos)).toBeNull()
    const r = escolherFornecedor(raro(), 0, 0, { nome: 'Beto Lima' }, externos, c)
    expect(cotacaoDe(r)).toMatchObject({ fornecedorId: null, fornecedorNome: 'Beto Lima' })
  })

  it('escolher da lista guarda o id e apaga o nome digitado; vazio limpa os dois', () => {
    const c = contexto()
    let e = escolherFornecedor(raro(), 0, 0, { nome: 'Novo Nome' }, externos, c).estado
    e = escolherFornecedor(e, 0, 0, { id: 'f1' }, externos, c).estado
    expect(cotacaoDe({ estado: e, aviso: null })).toMatchObject({ fornecedorId: 'f1', fornecedorNome: null })
    const limpo = escolherFornecedor(e, 0, 0, { nome: '' }, externos, c)
    expect(cotacaoDe(limpo)).toMatchObject({ fornecedorId: null, fornecedorNome: null })
  })

  it('destino que deixa de ir para cotação perde a cotação', () => {
    const c = contexto()
    const e = mudarValorDoFornecedor(raro(), 0, 0, 30000, c).estado
    const interno = { ...e, orc: { ...e.orc, itens: [{ ...e.orc.itens[0], idiomaOrigem: 'en' }] } }
    const n = normalizar(interno, c)
    expect(n.estado.orc.itens[0].destinos[0].cotacao).toBeNull()
    const mantem = normalizar(e, c)
    expect(mantem.estado.orc.itens[0].destinos[0].cotacao?.fornecedorValor).toBe(30000)
  })

  it('prazo do fornecedor', () => {
    const c = contexto()
    const r = mudarPrazoDoFornecedor(raro(), 0, 0, 7, c)
    expect(cotacaoDe(r)?.fornecedorPrazoDu).toBe(7)
  })
})

// ---------------------------------------------------------------------------
// Interpretação

describe('intérpretes', () => {
  const interp = () => estado([bloco('interpretacao', 'en', 'pt', { palavras: null, quantidadeArquivos: null })])

  it('a cotação de Interpretação nasce com um intérprete vazio', () => {
    const c = contexto()
    const r = marcarEstimada(interp(), 0, 0, false, c)
    expect(cotacaoDe(r)?.interpretes).toHaveLength(1)
  })

  it('dois intérpretes somam; um sem valor = sem total; remover o segundo; o primeiro não sai', () => {
    const c = contexto()
    let e = mudarInterprete(interp(), 0, 0, 0, { valor: 50000 }, [], c).estado
    e = adicionarInterprete(e, 0, 0, c).estado
    const cot = () => e.orc.itens[0].destinos[0].cotacao as NonNullable<ReturnType<typeof cotacaoDe>>
    expect(cot().interpretes).toHaveLength(2)
    expect(valorDoFornecedor(cot(), e.orc.itens[0])).toBeNull()
    e = mudarInterprete(e, 0, 0, 1, { valor: 30000 }, [], c).estado
    expect(valorDoFornecedor(cot(), e.orc.itens[0])).toBe(80000)
    // acréscimo padrão (100%): R$ 800 → R$ 1.600; a soma dos intérpretes vale, o destino não guarda valor próprio
    const calc = calcularOrcamento(e, contextoDoCalculo())
    expect(calc.valores.valorAoClienteDaCotacao(0, 0)).toBe(160000)
    expect(removerInterprete(e, 0, 0, 0, c).estado).toBe(e)
    e = removerInterprete(e, 0, 0, 1, c).estado
    expect(cot().interpretes).toHaveLength(1)
    expect(valorDoFornecedor(cot(), e.orc.itens[0])).toBe(50000)
  })

  it('intérprete digitado vira nome; igual a um cadastrado vira id', () => {
    const c = contexto()
    const externos = [{ id: 'p9', nome: 'Carla Dias', ativo: true }]
    let e = mudarInterprete(interp(), 0, 0, 0, { pessoa: { nome: 'Fulano' } }, externos, c).estado
    const cot = () => e.orc.itens[0].destinos[0].cotacao as NonNullable<ReturnType<typeof cotacaoDe>>
    expect(cot().interpretes[0]).toMatchObject({ pessoaId: null, pessoaNome: 'Fulano' })
    e = mudarInterprete(e, 0, 0, 0, { pessoa: { nome: 'carla dias' } }, externos, c).estado
    expect(cot().interpretes[0]).toMatchObject({ pessoaId: 'p9', pessoaNome: null })
  })

  it('Interpretação não tem fornecedor próprio: só a soma e o acréscimo valem', () => {
    const c = contexto()
    const e = mudarInterprete(interp(), 0, 0, 0, { valor: 10000 }, [], c).estado
    const calc = calcularOrcamento(e, contextoDoCalculo())
    expect(calc.total?.total).toBe(20000)
  })
})

// ---------------------------------------------------------------------------
// Extras da juramentada e apostilamento

describe('extras da juramentada', () => {
  const jur = (extras: Partial<ItemGravavel['extras']> = {}) =>
    estado([
      bloco('juramentada', 'en', 'pt', {
        entrega: 'digital',
        extras: {
          cdt: null,
          apostila: { valorUnitario: null, acrescimoPct: null, diasUteis: null },
          reconhecimento: null,
          etiqueta: false,
          taxaServico: null,
          envio: null,
          ...extras,
        },
      }),
    ])

  it('apostila sem valor usa o padrão do cartório; com valor digitado usa o dele e o acréscimo', () => {
    const e = jur()
    const semValor = calcularOrcamento(e, contextoDoCalculo())
    // 1 arquivo × R$ 45,00 + 100% = R$ 90,00
    expect(semValor.subtotais[0].linhas.find((l) => l.tipo === 'apostila')?.centavos).toBe(9000)
    const r = mudarExtra(e, 0, 'apostila', 'valor', 5000)
    expect(r.estado.orc.itens[0].extras.apostila?.valorUnitario).toBe(5000)
    const acr = mudarExtra(r.estado, 0, 'apostila', 'acrescimo', 5000)
    expect(acr.estado.orc.itens[0].extras.apostila?.acrescimoPct).toBe(5000)
    const comValor = calcularOrcamento(acr.estado, contextoDoCalculo())
    expect(comValor.subtotais[0].linhas.find((l) => l.tipo === 'apostila')?.centavos).toBe(7500)
  })

  it('extra que não está marcado não muda; CDT, reconhecimento, taxa e envio', () => {
    const e = jur()
    expect(mudarExtra(e, 0, 'cdt', 'valor', 10000).estado).toBe(e)
    const marcado = jur({
      cdt: { valorTotal: null, diasUteis: null },
      reconhecimento: { valorUnitario: null, acrescimoPct: null, diasUteis: null },
    })
    expect(mudarExtra(marcado, 0, 'cdt', 'valor', 10000).estado.orc.itens[0].extras.cdt?.valorTotal).toBe(10000)
    expect(
      mudarExtra(marcado, 0, 'reconhecimento', 'valor', 2000).estado.orc.itens[0].extras.reconhecimento?.valorUnitario,
    ).toBe(2000)
    expect(mudarExtra(marcado, 0, 'taxa_servico', 'valor', 0).estado.orc.itens[0].extras.taxaServico).toBe(0)
    const envio = mudarExtra(marcado, 0, 'envio', 'valor', 3500).estado.orc.itens[0].extras.envio
    expect(envio).toEqual({ meio: null, valor: 3500, diasUteis: null })
  })

  it('taxa de serviço só existe com CDT, apostilamento ou reconhecimento', () => {
    const c = contexto()
    const com = mudarExtra(jur(), 0, 'taxa_servico', 'valor', 1500).estado
    expect(normalizarValores(com, c.catalogo)).toBe(com)
    const sem = estado([
      bloco('juramentada', 'en', 'pt', {
        entrega: 'digital',
        extras: { cdt: null, apostila: null, reconhecimento: null, etiqueta: true, taxaServico: 1500, envio: null },
      }),
    ])
    expect(normalizarValores(sem, c.catalogo).orc.itens[0].extras.taxaServico).toBeNull()
  })

  it('apostilamento avulso: taxa zero é válida, vazia falta', () => {
    const e = estado([
      bloco('apostilamento', null, null, {
        palavras: null,
        quantidadeArquivos: 3,
        apostilamento: { quantidade: 3, valorCartorio: null, acrescimoPct: null, taxaServico: null },
      }),
    ])
    const r = mudarApostilamento(e, 0, 'taxaServico', 0)
    expect(r.estado.orc.itens[0].apostilamento?.taxaServico).toBe(0)
    expect(calcularOrcamento(e, contextoDoCalculo()).faltaAoSalvar).not.toBeNull()
    const completo = estado(
      [
        {
          ...r.estado.orc.itens[0],
          apostilamento: { quantidade: 3, valorCartorio: 4000, acrescimoPct: 5000, taxaServico: 0 },
        },
      ],
      { prazoTipo: 'data', prazo: '2026-12-20' },
    )
    const calc = calcularOrcamento(completo, contextoDoCalculo())
    expect(calc.faltaAoSalvar).toBeNull()
    // 3 × R$ 40,00 = R$ 120,00 + 50% = R$ 180,00
    expect(calc.subtotais[0].total).toBe(18000)
    expect(
      mudarApostilamento(r.estado, 0, 'valorCartorio', 4500).estado.orc.itens[0].apostilamento?.valorCartorio,
    ).toBe(4500)
  })

  it('apostilamento: cria o apostilamento se ainda não existe', () => {
    const e = estado([bloco('apostilamento', null, null, { quantidadeArquivos: 2 })])
    const r = mudarApostilamento(e, 0, 'taxaServico', 500)
    expect(r.estado.orc.itens[0].apostilamento).toEqual({
      quantidade: 2,
      valorCartorio: null,
      acrescimoPct: null,
      taxaServico: 500,
    })
  })

  it('"+ idioma" de origem não cobra extras (T-43)', () => {
    const principal = bloco('juramentada', 'en', 'pt', {
      entrega: 'digital',
      extras: {
        cdt: { valorTotal: 10000, diasUteis: null },
        apostila: null,
        reconhecimento: null,
        etiqueta: false,
        taxaServico: 0,
        envio: null,
      },
    })
    const filho = { ...bloco('juramentada', 'es', 'pt'), origemExtraDe: principal.id }
    const e = estado([principal, filho])
    const calc = calcularOrcamento(e, contextoDoCalculo())
    expect(calc.subtotais[1].linhas.some((l) => l.tipo === 'cdt')).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Ajustes do total

describe('moeda, urgência, desconto e B.V.', () => {
  it('urgência: ligar com percentual e desligar limpa o valor; escondida só com Interpretação e Apostilamento', () => {
    const e = estado([
      bloco('simples', 'pt', 'en', {
        destinos: [
          {
            id: 'x',
            idioma: 'en',
            preco: 10000,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
      }),
    ])
    const ligada = mudarUrgencia(e, { ativa: true, pct: 2000 }).estado
    expect(ligada.orc).toMatchObject({ urgente: true, urgenciaPct: 2000 })
    const maisCaro = calcularOrcamento(ligada, contextoDoCalculo()).total?.total ?? 0
    const normal = calcularOrcamento(e, contextoDoCalculo()).total?.total ?? 0
    expect(maisCaro).toBeGreaterThan(normal)
    const desligada = mudarUrgencia(ligada, { ativa: false }).estado
    expect(desligada.orc).toMatchObject({ urgente: false, urgenciaPct: 0 })
    expect(mudarUrgencia(desligada, { ativa: false }).estado).toBe(desligada)
    const soInterp = estado([bloco('interpretacao', 'en', 'pt')], { urgente: true, urgenciaPct: 2000 })
    expect(calcularOrcamento(soInterp, contextoDoCalculo()).total?.blocos[0].urgenciaAplicavel).toBe(false)
  })

  it('desconto em % e em R$; desconto de 100% dá total zero e o status não é "Pronto"', () => {
    const base = estado(
      [
        bloco('simples', 'pt', 'en', {
          destinos: [
            {
              id: 'x',
              idioma: 'en',
              preco: 10000,
              precoVideo: null,
              precoLegendaMinuto: null,
              sujeitoAoMinimo: false,
              cotacao: null,
            },
          ],
        }),
      ],
      { prazoTipo: 'data', prazo: '2026-12-20', condicaoPagamento: 'avista', prazoCliente: '2026-12-20' },
    )
    const pct = mudarDesconto(base, { tipo: 'pct', pct: 1000, valor: 5000 }).estado
    expect(pct.orc).toMatchObject({ descontoTipo: 'pct', descontoPct: 1000, descontoValor: null })
    const valor = mudarDesconto(pct, { tipo: 'valor', pct: 1000, valor: 5000 }).estado
    expect(valor.orc).toMatchObject({ descontoTipo: 'valor', descontoPct: null, descontoValor: 5000 })
    const total = (x: EstadoDoFormulario) => calcularOrcamento(x, contextoDoCalculo()).total?.total
    expect(total(base)).toBe(100000)
    expect(total(pct)).toBe(90000)
    expect(total(valor)).toBe(95000)
    const tudo = mudarDesconto(base, { tipo: 'pct', pct: 10000, valor: null }).estado
    expect(total(tudo)).toBe(0)
    expect(calcularOrcamento(tudo, contextoDoCalculo()).status).not.toBe('Pronto para envio')
    expect(mudarDesconto(base, { tipo: 'pct', pct: null, valor: null }).estado).toBe(base)
  })

  it('B.V. em % e em valor, com líquido negativo possível; desligar limpa', () => {
    const base = estado([
      bloco('simples', 'pt', 'en', {
        destinos: [
          {
            id: 'x',
            idioma: 'en',
            preco: 10000,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
      }),
    ])
    const pct = mudarBV(base, { ativo: true, tipo: 'pct', valor: 1000 }).estado
    expect(calcularOrcamento(pct, contextoDoCalculo()).total?.bv).toMatchObject({ valor: 10000, liquido: 90000 })
    const valor = mudarBV(base, { ativo: true, tipo: 'valor', valor: 150000 }).estado
    expect(calcularOrcamento(valor, contextoDoCalculo()).total?.bv.liquido).toBe(-50000)
    const off = mudarBV(valor, { ativo: false, tipo: 'valor', valor: 150000 }).estado
    expect(off.orc.bvValor).toBeNull()
  })
})

describe('valor final, mínimo, condição e forma de pagamento', () => {
  const um = () =>
    estado([
      bloco('simples', 'pt', 'en', {
        palavras: 100,
        destinos: [
          {
            id: 'x',
            idioma: 'en',
            preco: 1234,
            precoVideo: null,
            precoLegendaMinuto: null,
            sujeitoAoMinimo: false,
            cotacao: null,
          },
        ],
      }),
    ])

  it('"Arredondar": 12,34 → 15,00; 15,00 → 15,00', () => {
    expect(arredondarTotal(um(), 1234).estado.orc.totalManual).toBe(1500)
    expect(arredondarTotal(um(), 1500).estado.orc.totalManual).toBe(1500)
    expect(arredondarTotal(um(), 1501).estado.orc.totalManual).toBe(2000)
  })

  it('valor final digitado é descartado com opções e com valor por arquivo', () => {
    const c = contexto()
    const e = definirTotalManual(um(), 5000).estado
    expect(normalizarValores(e, c.catalogo)).toBe(e)
    const comOpcoes = estado([...e.orc.itens, bloco('simples', 'pt', 'es')], { comOpcoes: true, totalManual: 5000 })
    expect(normalizarValores(comOpcoes, c.catalogo).orc.totalManual).toBeNull()
    const porArquivo = { ...e, orc: { ...e.orc, valorPorArquivo: true } }
    expect(normalizarValores(porArquivo, c.catalogo).orc.totalManual).toBeNull()
    expect(definirTotalManual(e, 5000).estado).toBe(e)
    expect(definirTotalManual(e, null).estado.orc.totalManual).toBeNull()
  })

  it('mínimo do cliente: aplicado e dispensado', () => {
    const e = um()
    const cliente = (moeda: 'BRL') =>
      contextoDoCalculo({ cliente: { nome: 'Maria', tipo: 'pf', moeda, valorMinimo: 50000, solicitantes: [] } })
    const aplicado = calcularOrcamento(e, cliente('BRL'))
    expect(aplicado.total?.blocos[0]).toMatchObject({ minimoAplicavel: true, minimoAplicado: true })
    expect(aplicado.total?.total).toBe(50000)
    const dispensado = calcularOrcamento(dispensarMinimo(e, true).estado, cliente('BRL'))
    expect(dispensado.total?.blocos[0]).toMatchObject({ minimoAplicavel: true, minimoAplicado: false })
    expect(dispensado.total?.total).toBe(1234)
    expect(dispensarMinimo(e, false).estado).toBe(e)
  })

  const condicoes: CondicaoPagamento[] = [
    { codigo: 'avista', nome: 'À vista', modo: 'antecipado', dias: 0, foraOMes: false },
    { codigo: 'outro', nome: 'Outro prazo', modo: 'nota', dias: null, foraOMes: false },
    { codigo: 'mensal', nome: 'Faturamento mensal', modo: 'mensal', dias: null, foraOMes: false },
  ]

  it('condição "Outro prazo" pega os dias do primeiro número; sem número, dias 0', () => {
    const e = um()
    const com = mudarCondicao(e, { codigo: 'outro', dias: null, texto: '45 dias após a entrega' }, condicoes).estado
    expect(com.orc).toMatchObject({
      condicaoPagamento: 'outro',
      condicaoDias: 45,
      condicaoTexto: '45 dias após a entrega',
    })
    const sem = mudarCondicao(e, { codigo: 'outro', dias: null, texto: 'combinar depois' }, condicoes).estado
    expect(sem.orc).toMatchObject({ condicaoPagamento: 'outro', condicaoDias: 0, condicaoTexto: 'combinar depois' })
  })

  it('faturamento mensal guarda os dias; código desconhecido limpa; igual não muda', () => {
    const e = um()
    const m = mudarCondicao(e, { codigo: 'mensal', dias: 15, texto: null }, condicoes).estado
    expect(m.orc).toMatchObject({ condicaoPagamento: 'mensal', condicaoDias: 15, condicaoTexto: null })
    expect(mudarCondicao(m, { codigo: 'mensal', dias: 15, texto: null }, condicoes).estado).toBe(m)
    expect(
      mudarCondicao(m, { codigo: null, dias: null, texto: null }, condicoes).estado.orc.condicaoPagamento,
    ).toBeNull()
    expect(mudarCondicao(e, { codigo: 'avista', dias: null, texto: 'x' }, condicoes).estado.orc).toMatchObject({
      condicaoPagamento: 'avista',
      condicaoDias: 0,
      condicaoTexto: null,
    })
  })

  it('forma de pagamento: escolher, limpar e preencher com a do cliente só quando vazia', () => {
    const e = um()
    expect(mudarFormaPagamento(e, 'pix').estado.orc.formaPagamento).toBe('pix')
    expect(mudarFormaPagamento(e, '').estado).toBe(e)
    expect(preencherFormaDoCliente(e, 'boleto').estado.orc.formaPagamento).toBe('boleto')
    const com = mudarFormaPagamento(e, 'pix').estado
    expect(preencherFormaDoCliente(com, 'boleto').estado).toBe(com)
    expect(preencherFormaDoCliente(e, null).estado).toBe(e)
  })
})

// ---------------------------------------------------------------------------
// Preço sugerido pela tabela do cliente

describe('preço sugerido pela tabela do cliente', () => {
  const tabela = (moeda: 'BRL' = 'BRL', extra: PrecoCliente[] = []) => ({
    moeda,
    precos: [
      {
        servico: 'simples',
        direcao: 'traducao',
        idiomaOrigem: null,
        idiomaDestino: null,
        unidade: 'lauda',
        valor: 350000,
      },
      {
        servico: 'simples',
        direcao: 'versao',
        idiomaOrigem: null,
        idiomaDestino: null,
        unidade: 'palavra',
        valor: 850,
      },
      {
        servico: 'diagramacao_pagina',
        direcao: null,
        idiomaOrigem: null,
        idiomaDestino: null,
        unidade: 'pagina',
        valor: 1500,
      },
      ...extra,
    ] as PrecoCliente[],
  })
  const catalogo = catalogoDeTeste()
  const aplicar = (e: EstadoDoFormulario, t = tabela()) => aplicarPrecosDoCliente(e, { cliente: t, catalogo }).estado
  const preco = (e: EstadoDoFormulario, n = 0, k = 0) => e.orc.itens[n].destinos[k].preco

  it('preço vazio recebe a sugestão (e a unidade); guarda a última sugestão', () => {
    const e = aplicar(estado([bloco('simples', 'en', 'pt')]))
    expect(preco(e)).toBe(350000)
    expect(e.orc.itens[0].unidade).toBe('lauda')
    expect(e.orc.itens[0].precoSugerido).toBe(350000)
  })

  it('versão × tradução: PT→EN usa o preço de versão e a unidade dele', () => {
    const e = aplicar(estado([bloco('simples', 'pt', 'en')]))
    expect(preco(e)).toBe(850)
    expect(e.orc.itens[0].unidade).toBe('palavra')
  })

  it('cai na outra direção quando a pedida não tem preço', () => {
    const so = {
      moeda: 'BRL' as const,
      precos: [
        {
          servico: 'simples',
          direcao: 'traducao',
          idiomaOrigem: null,
          idiomaDestino: null,
          unidade: 'lauda',
          valor: 300000,
        },
      ] as PrecoCliente[],
    }
    expect(preco(aplicar(estado([bloco('simples', 'pt', 'en')]), so))).toBe(300000)
  })

  it('preço digitado não é sobrescrito', () => {
    const e = estado([bloco('simples', 'en', 'pt')])
    const digitado = mudarPrecoDoDestino(e, 0, 0, 'preco', 99).estado
    const r = aplicar(digitado)
    expect(r).toBe(digitado)
    expect(preco(r)).toBe(99)
  })

  it('preço ainda igual à sugestão antiga é trocado pela nova', () => {
    const primeira = aplicar(estado([bloco('simples', 'en', 'pt')]))
    const nova = tabela('BRL')
    nova.precos[0] = { ...nova.precos[0], valor: 400000 }
    const r = aplicar(primeira, nova)
    expect(preco(r)).toBe(400000)
    expect(r.orc.itens[0].precoSugerido).toBe(400000)
  })

  describe('troca de cliente com dois destinos de preços diferentes', () => {
    const tabelaPorIdioma = (en: number, es: number | null) => ({
      moeda: 'BRL' as const,
      precos: [['en', en], ...(es === null ? [] : [['es', es]])].map(([idiomaDestino, valor]) => ({
        servico: 'simples',
        direcao: 'versao',
        idiomaOrigem: null,
        idiomaDestino,
        unidade: 'palavra',
        valor,
      })) as PrecoCliente[],
    })
    const A = tabelaPorIdioma(1000, 1200)
    const B = tabelaPorIdioma(2000, 2500)
    const doisDestinos = () => {
      const base = bloco('simples', 'pt', 'en')
      const item: ItemGravavel = {
        ...base,
        destinos: [base.destinos[0], { ...base.destinos[0], id: 'd2', idioma: 'es' }],
      }
      return estado([item])
    }
    const trocar = (e: EstadoDoFormulario, de: typeof A, para: typeof A | null) =>
      aplicarPrecosDoCliente(e, { cliente: para, catalogo, anterior: { estado: e, cliente: de } }).estado

    it('cada destino que ainda era sugestão recebe o preço do novo cliente', () => {
      const e1 = aplicar(doisDestinos(), A)
      expect([preco(e1, 0, 0), preco(e1, 0, 1)]).toEqual([1000, 1200])
      const e2 = trocar(e1, A, B)
      expect([preco(e2, 0, 0), preco(e2, 0, 1)]).toEqual([2000, 2500])
    })

    it('o preço digitado em um dos destinos nunca é trocado', () => {
      const e1 = aplicar(doisDestinos(), A)
      const digitado = mudarPrecoDoDestino(e1, 0, 1, 'preco', 1234).estado
      const e2 = trocar(digitado, A, B)
      expect([preco(e2, 0, 0), preco(e2, 0, 1)]).toEqual([2000, 1234])
    })

    it('novo cliente sem preço para o destino: a sugestão antiga sai e o digitado fica', () => {
      const e1 = aplicar(doisDestinos(), A)
      const digitado = mudarPrecoDoDestino(e1, 0, 0, 'preco', 777).estado
      const e2 = trocar(digitado, A, tabelaPorIdioma(2000, null))
      expect([preco(e2, 0, 0), preco(e2, 0, 1)]).toEqual([777, null])
      const e3 = trocar(e1, A, null)
      expect([preco(e3, 0, 0), preco(e3, 0, 1)]).toEqual([null, null])
    })
  })

  it('cliente sem tabela, ou sem cliente, não muda nada', () => {
    const e = estado([bloco('simples', 'en', 'pt')])
    expect(aplicar(e, { moeda: 'BRL', precos: [] })).toBe(e)
    expect(aplicarPrecosDoCliente(e, { cliente: null, catalogo }).estado).toBe(e)
  })

  it('destino em cotação (idioma raro) não recebe sugestão; Apostilamento e Interpretação também não', () => {
    const e = estado([
      bloco('simples', 'ja', 'pt'),
      bloco('apostilamento', null, null),
      bloco('interpretacao', 'en', 'pt'),
    ])
    expect(aplicar(e)).toBe(e)
  })

  it('cada destino fora de cotação recebe o seu preço; o de cotação fica vazio', () => {
    const base = bloco('simples', 'pt', 'en')
    const item: ItemGravavel = {
      ...base,
      destinos: [
        base.destinos[0],
        { ...base.destinos[0], id: 'd2', idioma: 'ja' },
        { ...base.destinos[0], id: 'd3', idioma: 'es' },
      ],
    }
    const r = aplicar(estado([item]))
    expect(preco(r, 0, 0)).toBe(850)
    expect(preco(r, 0, 1)).toBeNull()
    expect(preco(r, 0, 2)).toBe(850)
  })

  it('vídeo usa o preço da tradução do vídeo', () => {
    const r = aplicar(estado([bloco('video', 'en', 'pt', { palavras: 500 })]))
    expect(r.orc.itens[0].destinos[0].precoVideo).toBe(350000)
    expect(r.orc.itens[0].unidadeVideo).toBe('lauda')
  })

  it('formatação: preço por página da tabela quando vazio; nunca sobrescreve', () => {
    const it = bloco('simples', 'en', 'pt', { formatacao: 'diagramacao', paginas: 3 })
    const r = aplicar(estado([it]))
    expect(r.orc.itens[0].precoFormatacao).toBe(1500)
    const digitado = mudarPrecoDaFormatacao(r, 0, 2000).estado
    expect(aplicar(digitado).orc.itens[0].precoFormatacao).toBe(2000)
  })

  it('chave da sugestão muda com cliente, serviço, idioma e formatação; não com o preço', () => {
    const e = estado([bloco('simples', 'en', 'pt')])
    const chave = chaveDaSugestao(e)
    expect(chaveDaSugestao(mudarPrecoDoDestino(e, 0, 0, 'preco', 5).estado)).toBe(chave)
    expect(chaveDaSugestao({ ...e, orc: { ...e.orc, clienteId: 'c2' } })).not.toBe(chave)
    expect(chaveDaSugestao({ ...e, orc: { ...e.orc, itens: [{ ...e.orc.itens[0], idiomaOrigem: 'es' }] } })).not.toBe(
      chave,
    )
    expect(
      chaveDaSugestao({ ...e, orc: { ...e.orc, itens: [{ ...e.orc.itens[0], formatacao: 'diagramacao' }] } }),
    ).not.toBe(chave)
  })
})

describe('preço padrão da Prime no formulário (T-123)', () => {
  const catalogo = catalogoDeTeste()
  const padrao = (
    servico: PrecoPadrao['servico'],
    de: string,
    para: string | null,
    tipoCliente: 'pf' | 'pj',
    valor: number,
    valorMinimo: number | null = null,
  ): PrecoPadrao => ({
    servico,
    direcao: servico === 'revisao' ? null : de === 'pt' ? 'versao' : 'traducao',
    idiomaOrigem: de,
    idiomaDestino: para,
    tipoCliente,
    unidade: 'lauda',
    valor,
    moeda: 'BRL',
    ativo: true,
    valorMinimo,
  })
  const tabelaPadrao = [
    padrao('simples', 'pt', 'en', 'pj', 200000),
    padrao('simples', 'pt', 'en', 'pf', 250000),
    padrao('simples', 'en', 'pt', 'pj', 200000),
    padrao('simples', 'en', 'pt', 'pf', 250000),
    padrao('simples', 'pt', 'es', 'pj', 200000),
    padrao('revisao', 'fr', null, 'pj', 135000),
    padrao('revisao', 'fr', null, 'pf', 150000),
    padrao('juramentada', 'fr', 'pt', 'pj', 400000, 18000),
    padrao('juramentada', 'fr', 'pt', 'pf', 500000, 18000),
    padrao('juramentada', 'en', 'pt', 'pj', 320000),
  ]
  type TabelaDoClienteTeste = { moeda: Moeda; precos: PrecoCliente[] }
  const semTabela: TabelaDoClienteTeste = { moeda: 'BRL', precos: [] }
  const doCliente = (valor: number): TabelaDoClienteTeste => ({
    moeda: 'BRL',
    precos: [
      { servico: 'simples', direcao: 'traducao', idiomaOrigem: null, idiomaDestino: null, unidade: 'lauda', valor },
    ] as PrecoCliente[],
  })
  const aplicar = (
    e: EstadoDoFormulario,
    cliente: TabelaDoClienteTeste | null,
    tipoCliente: 'pf' | 'pj' | 'agencia' | null,
    anterior: SugestaoAnterior | null = null,
  ) => aplicarPrecosDoCliente(e, { cliente, catalogo, padrao: tabelaPadrao, tipoCliente, anterior }).estado
  const preco = (e: EstadoDoFormulario, n = 0, k = 0) => e.orc.itens[n].destinos[k].preco

  it('cliente sem preço próprio recebe o padrão do tipo, com unidade lauda', () => {
    const e = aplicar(estado([bloco('simples', 'pt', 'en')]), semTabela, 'pj')
    expect(preco(e)).toBe(200000)
    expect(e.orc.itens[0].unidade).toBe('lauda')
    expect(e.orc.itens[0].precoSugerido).toBe(200000)
    expect(preco(aplicar(estado([bloco('simples', 'pt', 'en')]), semTabela, 'pf'))).toBe(250000)
  })

  it('agência vale como pessoa jurídica', () => {
    expect(preco(aplicar(estado([bloco('simples', 'pt', 'en')]), semTabela, 'agencia'))).toBe(200000)
  })

  it('cliente com preço próprio do serviço (mesmo de outra direção) usa o dele, não o padrão', () => {
    expect(preco(aplicar(estado([bloco('simples', 'pt', 'en')]), doCliente(310000), 'pj'))).toBe(310000)
  })

  it('preço digitado não é sobrescrito pelo padrão', () => {
    const digitado = mudarPrecoDoDestino(estado([bloco('simples', 'pt', 'en')]), 0, 0, 'preco', 99).estado
    const r = aplicar(digitado, semTabela, 'pj')
    expect(r).toBe(digitado)
    expect(preco(r)).toBe(99)
  })

  it('cliente novo: trocar o tipo troca a sugestão enquanto o preço não foi digitado', () => {
    const novo = estado([bloco('simples', 'pt', 'en')], { clienteId: null })
    const pj = aplicar({ ...novo, clienteTipoNovo: 'pj' }, null, 'pj')
    expect(preco(pj)).toBe(200000)
    const pf = aplicar({ ...pj, clienteTipoNovo: 'pf' }, null, 'pf', {
      estado: pj,
      cliente: null,
      padrao: tabelaPadrao,
      tipoCliente: 'pj',
    })
    expect(preco(pf)).toBe(250000)
    // Depois de digitar, trocar o tipo não mexe mais.
    const digitado = mudarPrecoDoDestino(pf, 0, 0, 'preco', 123).estado
    const volta = aplicar({ ...digitado, clienteTipoNovo: 'pj' }, null, 'pj', {
      estado: pf,
      cliente: null,
      padrao: tabelaPadrao,
      tipoCliente: 'pf',
    })
    expect(preco(volta)).toBe(123)
  })

  it('sem tipo de cliente (orçamento sem cliente), sem padrão', () => {
    const e = estado([bloco('simples', 'pt', 'en')], { clienteId: null })
    expect(aplicar(e, null, null)).toBe(e)
  })

  it('par sem linha no padrão (italiano, alemão, raro) não sugere', () => {
    const e = estado([bloco('simples', 'it', 'pt'), bloco('simples', 'pt', 'de'), bloco('juramentada', 'ja', 'pt')])
    expect(aplicar(e, semTabela, 'pj')).toBe(e)
  })

  it('cada destino recebe o padrão do seu par; o de cotação fica vazio', () => {
    const base = bloco('simples', 'pt', 'en')
    const item: ItemGravavel = {
      ...base,
      destinos: [
        base.destinos[0],
        { ...base.destinos[0], id: 'd2', idioma: 'ja' },
        { ...base.destinos[0], id: 'd3', idioma: 'es' },
      ],
    }
    const r = aplicar(estado([item]), semTabela, 'pj')
    expect([preco(r, 0, 0), preco(r, 0, 1), preco(r, 0, 2)]).toEqual([200000, null, 200000])
  })

  it('troca de cliente com padrão: sai a sugestão do padrão quando o novo cliente não tem sugestão nenhuma', () => {
    const e1 = aplicar(estado([bloco('simples', 'pt', 'en')]), semTabela, 'pj')
    expect(preco(e1)).toBe(200000)
    const e2 = aplicar(e1, null, null, { estado: e1, cliente: semTabela, padrao: tabelaPadrao, tipoCliente: 'pj' })
    expect(preco(e2)).toBeNull()
  })

  it('revisão: a metade da simples do idioma do texto, pelo tipo do cliente; o consultor ajusta', () => {
    const e = aplicar(estado([bloco('revisao', 'fr', null)]), semTabela, 'pj')
    expect(preco(e)).toBe(135000)
    expect(preco(aplicar(estado([bloco('revisao', 'fr', null)]), semTabela, 'pf'))).toBe(150000)
    const ajustado = mudarPrecoDoDestino(e, 0, 0, 'preco', 120000).estado
    expect(aplicar(ajustado, semTabela, 'pj')).toBe(ajustado)
  })

  it('juramentada de francês: o item guarda o mínimo da tabela junto com a sugestão', () => {
    const e = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, 'pj')
    expect(preco(e)).toBe(400000)
    expect(e.orc.itens[0].minimoPadrao).toBe(18000)
    expect(e.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(true)
    // Sem mínimo na linha (juramentada de inglês): nada guardado.
    const ingles = aplicar(estado([bloco('juramentada', 'en', 'pt')]), semTabela, 'pj')
    expect(ingles.orc.itens[0].minimoPadrao).toBeNull()
    expect(ingles.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(false)
  })

  it('juramentada com dois destinos, francês em segundo: o item guarda o mínimo do francês', () => {
    const base = bloco('juramentada', 'pt', 'en')
    const item: ItemGravavel = {
      ...base,
      destinos: [base.destinos[0], { ...base.destinos[0], id: 'd2', idioma: 'fr' }],
    }
    const e = aplicar(estado([item]), semTabela, 'pj')
    // PT>EN não tem linha de juramentada nesta tabela de teste; o francês vem da linha PT>FR.
    expect(e.orc.itens[0].minimoPadrao).toBeNull()
    const completa = [
      ...tabelaPadrao,
      padrao('juramentada', 'pt', 'en', 'pj', 340000),
      padrao('juramentada', 'pt', 'fr', 'pj', 400000, 18000),
    ]
    const r = aplicarPrecosDoCliente(estado([item]), {
      cliente: semTabela,
      catalogo,
      padrao: completa,
      tipoCliente: 'pj',
    }).estado
    expect([preco(r, 0, 0), preco(r, 0, 1)]).toEqual([340000, 400000])
    expect(r.orc.itens[0].minimoPadrao).toBe(18000)
    expect(r.orc.itens[0].destinos.map((d) => d.sujeitoAoMinimo)).toEqual([false, true])
    // T-174: o consultor digita outro preço no francês e o mínimo continua (só some pela caixa "Não aplicar o mínimo").
    const digitado = mudarPrecoDoDestino(r, 0, 1, 'preco', 450000).estado
    const depois = aplicarPrecosDoCliente(digitado, {
      cliente: semTabela,
      catalogo,
      padrao: completa,
      tipoCliente: 'pj',
      anterior: { estado: r, cliente: semTabela, padrao: completa, tipoCliente: 'pj' },
    }).estado
    expect(depois.orc.itens[0].minimoPadrao).toBe(18000)
    expect(depois.orc.itens[0].destinos.map((d) => d.sujeitoAoMinimo)).toEqual([false, true])
    expect(preco(depois, 0, 1)).toBe(450000)
  })

  it('cliente com preço próprio da juramentada: o preço é o dele e o mínimo continua (T-174)', () => {
    const base = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, 'pj')
    const comPrecoProprio = {
      moeda: 'BRL' as const,
      precos: [
        {
          servico: 'juramentada',
          direcao: 'traducao',
          idiomaOrigem: null,
          idiomaDestino: null,
          unidade: 'lauda',
          valor: 450000,
        },
      ] as PrecoCliente[],
    }
    const trocado = aplicar(base, comPrecoProprio, 'pj', {
      estado: base,
      cliente: semTabela,
      padrao: tabelaPadrao,
      tipoCliente: 'pj',
    })
    expect(preco(trocado)).toBe(450000)
    expect(trocado.orc.itens[0].minimoPadrao).toBe(18000)
    expect(trocado.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(true)
  })

  it('trocar o idioma para um par sem mínimo tira o mínimo e a marca do destino (T-174)', () => {
    const base = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, 'pj')
    expect(base.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(true)
    const ingles = { ...base, orc: { ...base.orc, itens: [{ ...base.orc.itens[0], idiomaOrigem: 'en' }] } }
    const depois = aplicar(ingles, semTabela, 'pj', {
      estado: base,
      cliente: semTabela,
      padrao: tabelaPadrao,
      tipoCliente: 'pj',
    })
    expect(depois.orc.itens[0].minimoPadrao).toBeNull()
    expect(depois.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(false)
  })

  it('sem tipo de cliente: sem mínimo (T-174)', () => {
    const novo = estado([bloco('juramentada', 'fr', 'pt')], { clienteId: null })
    expect(aplicar(novo, null, null)).toBe(novo)
  })

  it('orçamento em outra moeda: sem mínimo e sem marca no destino (T-174)', () => {
    const emOutraMoeda = estado([bloco('juramentada', 'fr', 'pt')], { moeda: 'USD' as never })
    const r = aplicar(emOutraMoeda, semTabela, 'pj')
    expect(r.orc.itens[0].minimoPadrao).toBeNull()
    expect(r.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(false)
  })

  it('pessoa física e pessoa jurídica: o mínimo vale para os dois tipos (T-174)', () => {
    for (const tipo of ['pj', 'pf'] as const) {
      const r = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, tipo)
      expect(r.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(true)
    }
  })

  it('mudar o tipo do cliente novo atualiza a sugestão e mantém o mínimo da linha', () => {
    const novo = estado([bloco('juramentada', 'fr', 'pt')], { clienteId: null })
    const pj = aplicar({ ...novo, clienteTipoNovo: 'pj' }, null, 'pj')
    const pf = aplicar({ ...pj, clienteTipoNovo: 'pf' }, null, 'pf', {
      estado: pj,
      cliente: null,
      padrao: tabelaPadrao,
      tipoCliente: 'pj',
    })
    expect(preco(pf)).toBe(500000)
    expect(pf.orc.itens[0].minimoPadrao).toBe(18000)
  })

  it('o orçamento salvo guarda o mínimo: mudar a tabela depois não o altera ao abrir', () => {
    const salvo = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, 'pj')
    const tabelaNova = tabelaPadrao.map((l) => (l.valorMinimo === null ? l : { ...l, valorMinimo: 20000 }))
    const aberto = aplicarPrecosDoCliente(salvo, {
      cliente: semTabela,
      catalogo,
      padrao: tabelaNova,
      tipoCliente: 'pj',
    }).estado
    expect(aberto.orc.itens[0].minimoPadrao).toBe(18000)
    expect(aberto.orc.itens[0].destinos[0].sujeitoAoMinimo).toBe(true)
  })

  it('chave da sugestão muda quando o cliente cadastrado passa a ser pessoa física (T-190)', () => {
    const cadastrado = estado([bloco('simples', 'pt', 'en')], { clienteId: 'c1' })
    // Sem tipo vale como empresa: informar "pessoa jurídica" não confere os preços de novo.
    expect(chaveDaSugestao(cadastrado, 'pj')).toBe(chaveDaSugestao(cadastrado, null))
    expect(chaveDaSugestao(cadastrado, 'pf')).not.toBe(chaveDaSugestao(cadastrado, 'pj'))
  })

  it('informado "pessoa física", o preço sugerido passa à tabela de pessoa física e o digitado fica (T-190)', () => {
    const sugerido = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, 'pj')
    const comoPf = (e: EstadoDoFormulario) =>
      aplicarPrecosDoCliente(e, {
        cliente: semTabela,
        catalogo,
        padrao: tabelaPadrao,
        tipoCliente: 'pf',
        anterior: { estado: sugerido, cliente: semTabela, padrao: tabelaPadrao, tipoCliente: 'pj' },
      }).estado.orc.itens[0].destinos[0].preco
    const precoPf = aplicar(estado([bloco('juramentada', 'fr', 'pt')]), semTabela, 'pf').orc.itens[0].destinos[0].preco
    expect(precoPf).not.toBe(sugerido.orc.itens[0].destinos[0].preco)
    expect(comoPf(sugerido)).toBe(precoPf)
    const digitado = mudarPrecoDoDestino(sugerido, 0, 0, 'preco', 12345).estado
    expect(comoPf(digitado)).toBe(12345)
  })

  it('chave da sugestão muda com o tipo do cliente novo, não com o do cliente cadastrado', () => {
    const novo = estado([bloco('simples', 'pt', 'en')], { clienteId: null })
    expect(chaveDaSugestao({ ...novo, clienteTipoNovo: 'pf' })).not.toBe(
      chaveDaSugestao({ ...novo, clienteTipoNovo: 'pj' }),
    )
    const cadastrado = estado([bloco('simples', 'pt', 'en')])
    expect(chaveDaSugestao({ ...cadastrado, clienteTipoNovo: 'pf' })).toBe(chaveDaSugestao(cadastrado))
  })
})

describe('fornecedor sempre em reais (T-140)', () => {
  it('a cotação nasce em R$ e o acréscimo automático vale sempre', () => {
    const c = contexto()
    let e = estado([bloco('simples', 'ja', 'pt')])
    e = mudarValorDoFornecedor(e, 0, 0, 15000, c).estado
    expect(cotacaoDe({ estado: e, aviso: null })).toMatchObject({ fornecedorMoeda: 'BRL', valorClienteManual: null })
    expect(calcularOrcamento(e, contextoDoCalculo()).total?.total).toBeGreaterThan(15000)
  })
})
