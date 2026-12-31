import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { criarCalendario } from '../diasUteis'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { entradaDasSaidas } from './entradaDasSaidas'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import { montarModeloDasSaidas } from './saidas'
import { totalDaTela } from './valoresDaTela'

const CALENDARIO = criarCalendario()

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
    calendario: CALENDARIO,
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

  it('opção com as duas etapas: uma linha e uma opção, com a soma e o prazo dela (T-196)', () => {
    const etapa = (n: 1 | 2, preco: number) => ({ ...simples(preco, 6), dupla: { grupo: 'g', etapa: n } })
    const e = estado([etapa(1, 6000), simples(9000, 3), etapa(2, 4000)], { comOpcoes: true })
    const r = entrada(e)
    expect(r?.opcoes.map((o) => [o.total, o.prazo.prazoDias])).toEqual([
      [100_000, 6],
      [90_000, 3],
    ])
    const tela = totalDaTela(e, calcularOrcamento(e, contexto))
    expect(tela.opcoes.map((o) => o.valor)).toEqual(r?.opcoes.map((o) => o.total))
    expect(tela.opcoes.map((o) => o.rotulo.slice(0, 7))).toEqual(['Opção 1', 'Opção 2'])
    const modelo = r && montarModeloDasSaidas(r)
    expect(modelo?.linhas).toHaveLength(2)
    expect(modelo?.opcoes.map((o) => o.total)).toEqual([100_000, 90_000])
  })

  it('desconto ativo quando há percentual ou valor de desconto', () => {
    expect(entrada(estado([simples(1000)], { descontoPct: 1000 }))?.descontoAtivo).toBe(true)
    expect(entrada(estado([simples(1000)]))?.descontoAtivo).toBe(false)
  })

  it('orçamento antigo sem os dias gravados: dias úteis do recebimento ao prazo do cliente, também nas opções', () => {
    const antigo = {
      prazoTipo: 'fatal' as const,
      prazoDias: null,
      recebidoEm: '2027-04-19',
      prazoCliente: '2027-04-23',
    }
    expect(entrada(estado([simples(1000)], antigo))?.prazo.diasLegado).toBe(3)
    const opcoes = entrada(
      estado([simples(1000, null as never), simples(2000, null as never)], { ...antigo, comOpcoes: true }),
    )
    expect(opcoes?.opcoes.map((o) => o.prazo.diasLegado)).toEqual([3, 3])
    expect(entrada(estado([simples(1000)], { ...antigo, prazoDias: 4 }))?.prazo.diasLegado).toBeNull()
    expect(entrada(estado([simples(1000)], { ...antigo, prazoTipo: 'data' }))?.prazo.diasLegado).toBeNull()
  })

  it('com valor por arquivo (T-175): as linhas de valor de cada item e a urgência de cada opção', () => {
    const juramentada = (): ItemGravavel => {
      const base = simples(1000)
      return {
        ...base,
        servico: 'juramentada',
        entrega: 'fisico',
        extras: { ...base.extras, envio: { meio: 'correios', valor: 3000, diasUteis: null } },
        arquivos: base.arquivos.map((a) => ({ ...a, palavras: 1000 })),
      }
    }
    const r = entrada(estado([juramentada()], { valorPorArquivo: true, urgente: true, urgenciaPct: 2000 }))
    const linhas = r?.linhasDosItens?.[0] ?? []
    expect(linhas.find((l) => l.tipo === 'envio')?.centavos).toBe(3000)
    // A conta fecha: arquivos + envio + urgência = valor antes do desconto (a urgência não incide sobre o envio).
    const arquivos = (r?.arquivosComValor[0] ?? []).reduce((a, f) => a + f.valor, 0)
    expect(arquivos).toBeGreaterThan(0)
    expect(r?.urgenciaValor).toBeGreaterThan(0)
    expect(arquivos + 3000 + (r?.urgenciaValor ?? 0)).toBe(r?.bruto)

    const comOpcoes = entrada(
      estado([juramentada(), simples(2000)], { comOpcoes: true, urgente: true, urgenciaPct: 2000 }),
    )
    expect(comOpcoes?.opcoes.map((o) => (o.urgencia ?? 0) > 0)).toEqual([true, true])
  })
})
