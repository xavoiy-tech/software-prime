import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import {
  type CalculoDoOrcamento,
  type ContextoDoCalculo,
  calcularOrcamento,
  ERRO_DO_CALCULO,
  situacaoParaMinimo,
} from './calculo'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import type { Servico } from './item'

let seq = 0
const novoId = () => `id-${++seq}`

function bloco(servico: Servico, de: string | null, para: string | null, extra: Partial<ItemGravavel> = {}) {
  const base = novoItemGravavel(novoId(), servico, novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: de,
    destinos: [{ ...base.destinos[0], idioma: para }],
    palavras: 1000,
    quantidadeArquivos: 1,
    formatacao: servico === 'simples' || servico === 'certificada' ? 'nao_aplicavel' : null,
    ...extra,
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function comPreco(it: ItemGravavel, preco: number | null): ItemGravavel {
  return { ...it, destinos: it.destinos.map((d) => ({ ...d, preco })) }
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      clienteId: 'c1',
      consultorId: 'p1',
      prazoTipo: 'data',
      prazo: '2026-12-20',
      condicaoPagamento: 'avista',
      itens,
      ...resto,
    },
    clienteTexto: 'Maria',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: 'c1',
  }
}

function contexto(extra: Partial<ContextoDoCalculo> = {}): ContextoDoCalculo {
  return {
    catalogo: catalogoDeTeste(),
    parametros: {
      padraoApostila: 4500,
      padraoReconhecimento: 1200,
      acrescimoCartorioPct: 0,
      acrescimoCotacaoPct: 3000,
      taxasArquivo: [
        { idioma: 'en', moeda: 'BRL', valor: 1000 },
        { idioma: 'en', moeda: 'USD', valor: 700 },
      ],
    },
    cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
    temJob: false,
    ...extra,
  }
}

const total = (c: CalculoDoOrcamento) => c.total?.total ?? null

describe('cálculo do orçamento na tela', () => {
  it('orçamento vazio: total zero e "A completar"', () => {
    const vazio: EstadoDoFormulario = {
      orc: novoOrcamento(),
      clienteTexto: '',
      clienteTipoNovo: null,
      solicitanteTexto: '',
      padroesDoClienteAplicados: null,
    }
    const c = calcularOrcamento(vazio, contexto({ cliente: null }))
    expect(total(c)).toBe(0)
    expect(c.totaisPorOpcao).toEqual([0])
    expect(c.status).toBe('A completar')
    expect(c.faltaAoSalvar?.mensagem).toBe('Informe o cliente')
    expect(c.erro).toBeNull()
  })

  it('completo fica "Pronto para envio"; desconto de 100% zera e volta para "A completar"', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const pronto = calcularOrcamento(estado([it]), contexto())
    expect(pronto.faltaAoSalvar).toBeNull()
    expect(total(pronto)).toBeGreaterThan(0)
    expect(pronto.status).toBe('Pronto para envio')

    const zerado = calcularOrcamento(estado([it], { descontoTipo: 'pct', descontoPct: 10000 }), contexto())
    expect(total(zerado)).toBe(0)
    expect(zerado.totaisPorOpcao).toEqual([0])
    expect(zerado.status).toBe('A completar')
  })

  it('orçamento em US$ com cotação em R$ sem valor ao cliente: nada é somado entre moedas', () => {
    const it = bloco('simples', 'ja', 'pt', {
      destinos: [
        {
          id: novoId(),
          idioma: 'pt',
          preco: null,
          precoVideo: null,
          precoLegendaMinuto: null,
          cotacao: {
            fornecedorId: null,
            fornecedorValor: 50000,
            fornecedorMoeda: 'BRL',
            fornecedorPrazoDu: 5,
            acrescimoPct: null,
            valorClienteManual: null,
            estimada: false,
            interpretes: [],
          },
        },
      ],
    })
    const c = calcularOrcamento(estado([it], { moeda: 'USD' }), contexto())
    expect(c.erro).toBeNull()
    expect(c.subtotais[0].total).toBe(0)
    expect(c.valores.valorAoClienteDaCotacao(0, 0)).toBeNull()
    expect(c.totaisPorOpcao).toEqual([0])
    expect(c.status).not.toBe('Pronto para envio')
  })

  it('opções: um total por opção e o total do orçamento é o menor', () => {
    const barata = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const cara = comPreco(bloco('certificada', 'pt', 'en'), 3000)
    const c = calcularOrcamento(estado([cara, barata], { comOpcoes: true }), contexto())
    expect(c.totaisPorOpcao).toHaveLength(2)
    expect(c.totaisPorOpcao[0]).toBeGreaterThan(c.totaisPorOpcao[1])
    expect(total(c)).toBe(c.totaisPorOpcao[1])
  })

  it('o total digitado não vai para o total de cada opção', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const sem = calcularOrcamento(estado([it]), contexto())
    const com = calcularOrcamento(estado([it], { totalManual: 99900 }), contexto())
    expect(total(com)).toBe(99900)
    expect(com.totaisPorOpcao).toEqual(sem.totaisPorOpcao)
  })

  it('mínimo do cliente vale na mesma moeda e não em outra', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const cli = (moeda: 'BRL' | 'USD') => ({
      cliente: { nome: 'Maria', tipo: 'pf' as const, moeda, valorMinimo: 1_000_000, solicitantes: [] },
    })
    const mesma = calcularOrcamento(estado([it]), contexto(cli('BRL')))
    expect(total(mesma)).toBe(1_000_000)
    const outra = calcularOrcamento(estado([it]), contexto(cli('USD')))
    expect(outra.total?.blocos[0].minimoEmOutraMoeda).toBe(true)
    expect(total(outra)).toBeLessThan(1_000_000)
  })

  it('arquivado sem mínimo congelado: o mínimo do cadastro não entra (situação recusado)', () => {
    expect(situacaoParaMinimo(true, false)).toBe('recusado')
    expect(situacaoParaMinimo(false, true)).toBe('aprovado')
    expect(situacaoParaMinimo(false, false)).toBe('orcamento')
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const arquivado = estado([it])
    arquivado.orc.marcos = { ...arquivado.orc.marcos, arquivadoEm: '2026-12-01T12:00:00Z' }
    const c = calcularOrcamento(
      arquivado,
      contexto({ cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: 1_000_000, solicitantes: [] } }),
    )
    expect(total(c)).toBeLessThan(1_000_000)
    expect(c.status).toBe('Arquivado')
  })

  it('juramentada PT → EN: a taxa por arquivo da moeda do orçamento entra mesmo sem preço', () => {
    const it = bloco('juramentada', 'pt', 'en', { entrega: 'digital' })
    const dois = { ...definirNomesDosArquivos(it, ['a.pdf', 'b.pdf'], novoId), quantidadeArquivos: 2 }
    expect(calcularOrcamento(estado([dois]), contexto()).totaisPorOpcao).toEqual([2000])
    expect(calcularOrcamento(estado([dois], { moeda: 'USD' }), contexto()).totaisPorOpcao).toEqual([1400])
  })

  it('só Interpretação sem prazo: não pede o prazo', () => {
    const it = bloco('interpretacao', 'pt', 'en', {
      palavras: null,
      quantidadeArquivos: null,
      eventos: [{ id: novoId(), data: '2026-12-20', inicio: '09:00', fim: '12:00' }],
    })
    const c = calcularOrcamento(estado([{ ...it, arquivos: [] }], { prazoTipo: null, prazo: null }), contexto())
    expect(c.faltaAoSalvar?.campo.nome).not.toBe('prazo')
    expect(c.faltaAoSalvar?.campo.nome).not.toBe('prazoTipo')
  })

  it('cliente novo: valida com o nome digitado e pede o tipo', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const e = { ...estado([it], { clienteId: null }), clienteTexto: 'Empresa Nova' }
    const c = calcularOrcamento(e, contexto({ cliente: null }))
    expect(c.paraValidar.cliente).toEqual({ id: null, nome: 'Empresa Nova', tipo: null })
    expect(c.faltaAoSalvar?.campo.nome).toBe('clienteTipo')
  })

  it('cliente recém-gravado (T-136): sem ele na lista da tela o tipo some; com a lista nova, o cálculo o reconhece', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const gravado = { ...estado([it], { clienteId: 'novo-1' }), clienteTexto: 'David' }
    const listaVelha = calcularOrcamento(gravado, contexto({ cliente: null }))
    expect(listaVelha.paraValidar.cliente.tipo).toBeNull()
    const listaNova = calcularOrcamento(gravado, contexto())
    expect(listaNova.paraValidar.cliente).toEqual({ id: 'novo-1', nome: 'Maria', tipo: 'pf' })
    expect(listaNova.faltaAoSalvar).toBeNull()
  })

  it('valor que a conta recusa não derruba a tela: devolve o erro e zera', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), -1)
    const c = calcularOrcamento(estado([it]), contexto())
    expect(c.erro).toBe(ERRO_DO_CALCULO)
    expect(c.total).toBeNull()
    expect(c.totaisPorOpcao).toEqual([0])
    expect(c.status).toBe('A completar')
  })
})
