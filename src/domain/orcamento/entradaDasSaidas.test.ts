import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { entradaDasSaidas } from './entradaDasSaidas'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'

let seq = 0
const novoId = () => `id-${++seq}`

function simples(preco: number | null, dias = 2): ItemGravavel {
  const base = novoItemGravavel(novoId(), 'simples', novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: 'en',
    destinos: [{ ...base.destinos[0], idioma: 'pt', preco }],
    palavras: 1000,
    quantidadeArquivos: 1,
    formatacao: 'nao_aplicavel',
    prazoDaOpcao: { ...base.prazoDaOpcao, dias },
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      numero: 321,
      clienteId: 'c1',
      consultorId: 'p1',
      prazoTipo: 'ideal',
      prazoDias: 2,
      prazo: '2026-12-20',
      prazoCliente: '2026-12-21',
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

const contexto: ContextoDoCalculo = {
  catalogo: catalogoDeTeste(),
  parametros: {
    padraoApostila: 4500,
    padraoReconhecimento: 1200,
    acrescimoCartorioPct: 0,
    acrescimoCotacaoPct: 3000,
    taxasArquivo: [],
  },
  cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
  temJob: false,
}

const entrada = (e: EstadoDoFormulario) =>
  entradaDasSaidas({
    estado: e,
    calculo: calcularOrcamento(e, contexto),
    catalogo: contexto.catalogo,
    parametrosPrazo: PARAMETROS_DE_PRAZO,
  })

describe('entradaDasSaidas', () => {
  it('número, moeda, itens, subtotais e prazo do orçamento', () => {
    const r = entrada(estado([simples(1000)]))
    expect(r).toMatchObject({
      numero: '321',
      moeda: 'BRL',
      comOpcoes: false,
      opcoes: [],
      prazo: { tipo: 'ideal', prazoDias: 2, prazo: '2026-12-20' },
    })
    expect(r?.itens).toHaveLength(1)
    expect(r?.subtotais[0]).toBeGreaterThan(0)
    expect(r?.total).toBe(r?.subtotais[0])
  })

  it('número legado quando não há número; nenhum dos dois = nulo', () => {
    expect(entrada(estado([simples(1000)], { numero: null, numeroLegado: 'U1234' }))?.numero).toBe('U1234')
    expect(entrada(estado([simples(1000)], { numero: null }))?.numero).toBeNull()
  })

  it('com opções: uma opção por linha, com o prazo de cada uma', () => {
    const r = entrada(estado([simples(1000, 2), simples(2000, 5)], { comOpcoes: true }))
    expect(r?.opcoes).toHaveLength(2)
    expect(r?.opcoes.map((o) => o.prazo.prazoDias)).toEqual([2, 5])
    expect((r?.opcoes[1].total ?? 0) > (r?.opcoes[0].total ?? 0)).toBe(true)
  })

  it('desconto ativo quando há percentual ou valor de desconto', () => {
    expect(entrada(estado([simples(1000)], { descontoPct: 1000 }))?.descontoAtivo).toBe(true)
    expect(entrada(estado([simples(1000)]))?.descontoAtivo).toBe(false)
  })
})
