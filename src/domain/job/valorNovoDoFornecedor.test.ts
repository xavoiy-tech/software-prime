import { describe, expect, it } from 'vitest'
import {
  type CotacaoGravavel,
  type DestinoGravavel,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
} from '../orcamento/gravacao'
import {
  avisoAoLiberar,
  comValoresNovos,
  conferirValoresNovos,
  type EtapaDePrecoFechado,
  lerValorNovo,
  MSG_VALOR_NOVO_INVALIDO,
  MSG_VALOR_NOVO_VAZIO,
  MSG_VALOR_NOVO_ZERO,
  rotuloDoClienteAprovou,
  rotuloDoValorNovo,
  situacaoDoValorPendente,
  textoDaPendencia,
  textoDoValorAConfirmar,
  valoresNovosDigitados,
} from './valorNovoDoFornecedor'

const etapa = (p: Partial<EtapaDePrecoFechado> = {}): EtapaDePrecoFechado => ({
  itemId: 'i1',
  destinoId: 'd1',
  rotulo: '2. Etapa 2',
  valorHoje: 50_000,
  fornecedorId: 'f1',
  daEquipe: false,
  ...p,
})
const cotacao = (p: Partial<CotacaoGravavel> = {}): CotacaoGravavel => ({
  fornecedorId: 'f1',
  fornecedorValor: 50_000,
  fornecedorMoeda: 'BRL',
  fornecedorPrazoDu: null,
  acrescimoPct: null,
  valorClienteManual: null,
  estimada: false,
  interpretes: [],
  ...p,
})
const pedido = (...cotacoes: CotacaoGravavel[]): OrcamentoGravavel => {
  const item = novoItemGravavel('i1', 'simples', 'd0')
  const destinos = cotacoes.map((c, n): DestinoGravavel => ({ ...item.destinos[0], id: `d${n + 1}`, cotacao: c }))
  return { ...novoOrcamento(), itens: [{ ...item, destinos }] }
}

describe('valor novo digitado na janela', () => {
  it('lê o valor em reais; vazio, zero e texto inválido recusam', () => {
    expect(lerValorNovo('300')).toEqual({ ok: true, valor: 30_000 })
    expect(lerValorNovo('R$ 1.234,50')).toEqual({ ok: true, valor: 123_450 })
    expect(lerValorNovo(' ')).toEqual({ ok: false, mensagem: MSG_VALOR_NOVO_VAZIO })
    expect(lerValorNovo('0,00')).toEqual({ ok: false, mensagem: MSG_VALOR_NOVO_ZERO })
    expect(lerValorNovo('-5')).toEqual({ ok: false, mensagem: MSG_VALOR_NOVO_INVALIDO })
    expect(lerValorNovo('1,234')).toEqual({ ok: false, mensagem: MSG_VALOR_NOVO_INVALIDO })
  })

  it('cada idioma com o valor ou a caixa; a caixa vale mais; o que falta fica fora', () => {
    const etapas = [etapa(), etapa({ destinoId: 'd2' }), etapa({ destinoId: 'd3' })]
    const novos = valoresNovosDigitados(etapas, { d1: '300', d2: '10', d3: '' }, new Set(['d2']))
    expect([...novos]).toEqual([
      ['d1', 30_000],
      ['d2', 'pendente'],
    ])
    expect(conferirValoresNovos(etapas, novos)).toMatchObject({ ok: false })
    expect(conferirValoresNovos(etapas.slice(0, 2), novos)).toMatchObject({ ok: true })
    expect(conferirValoresNovos([], undefined)).toEqual({ ok: true, valores: new Map() })
  })

  it('rótulo com o fornecedor, sem nome e da equipe', () => {
    expect(rotuloDoValorNovo(etapa(), 'Ana Souza', true)).toBe('Valor novo de Ana Souza')
    expect(rotuloDoValorNovo(etapa(), null, false)).toBe('Valor novo do fornecedor: 2. Etapa 2')
    expect(rotuloDoValorNovo(etapa({ daEquipe: true }), null, true)).toBe('Valor novo da equipe')
  })

  it('aplica no fornecedor ou no valor da equipe; o resto do pedido fica igual', () => {
    const orc = pedido(
      cotacao(),
      cotacao({ fornecedorId: null, fornecedorValor: null, valorClienteManual: 20_000 }),
      cotacao({ fornecedorValor: 7_000 }),
    )
    const etapas = [etapa(), etapa({ destinoId: 'd2', daEquipe: true }), etapa({ destinoId: 'd3' })]
    const novo = comValoresNovos(
      orc,
      etapas,
      new Map<string, number | 'pendente'>([
        ['d1', 30_000],
        ['d2', 15_000],
        ['d3', 'pendente'],
      ]),
    )
    expect(novo.itens[0].destinos.map((d) => [d.cotacao?.fornecedorValor, d.cotacao?.valorClienteManual])).toEqual([
      [30_000, null],
      [null, 15_000],
      [7_000, null],
    ])
  })
})

describe('pendência do valor', () => {
  const aberta = { destinoId: 'd1', valorMantido: 50_000, daEquipe: false, resolucao: null }

  it('a confirmar; valor novo guardado, aguardando o cliente; resolvida', () => {
    expect(situacaoDoValorPendente(aberta, null)).toEqual({ tipo: 'a-confirmar' })
    // Proposta guardada sem mexer neste valor: continua a confirmar.
    expect(situacaoDoValorPendente(aberta, pedido(cotacao()))).toEqual({ tipo: 'a-confirmar' })
    expect(situacaoDoValorPendente(aberta, pedido(cotacao({ fornecedorValor: 40_000 })))).toEqual({
      tipo: 'aguardando-cliente',
      valorNovo: 40_000,
    })
    const daEquipe = cotacao({ fornecedorId: null, fornecedorValor: null, valorClienteManual: 10_000 })
    expect(situacaoDoValorPendente(aberta, pedido(daEquipe))).toMatchObject({ valorNovo: 10_000 })
    expect(situacaoDoValorPendente({ ...aberta, resolucao: 'confirmado' }, null)).toEqual({ tipo: 'resolvida' })
  })

  it('ao liberar e no "Cliente aprovou", o aviso diz de quem é o valor', () => {
    const daEquipe = { daEquipe: true }
    expect(avisoAoLiberar([])).toBeNull()
    expect(avisoAoLiberar([aberta, daEquipe])).toBe(
      'Valor do fornecedor a confirmar neste job. Depois de liberado, o valor do job não muda mais.',
    )
    expect(avisoAoLiberar([daEquipe])).toBe(
      'Valor da equipe a confirmar neste job. Depois de liberado, o valor do job não muda mais.',
    )
    expect(rotuloDoClienteAprovou([])).toBe('Confirmar: cliente aprovou')
    expect(rotuloDoClienteAprovou([aberta])).toBe('Confirmar: cliente aprovou, com valor do fornecedor a confirmar')
    expect(rotuloDoClienteAprovou([daEquipe])).toBe('Confirmar: cliente aprovou, com valor da equipe a confirmar')
  })

  it('textos: aviso do job e linha de cada pendência', () => {
    expect(textoDoValorAConfirmar([])).toBeNull()
    expect(textoDoValorAConfirmar([aberta, { daEquipe: true }])).toBe('Valor do fornecedor a confirmar')
    expect(textoDoValorAConfirmar([{ daEquipe: true }])).toBe('Valor da equipe a confirmar')
    const onde = { fornecedor: 'Ana', rotulo: 'Etapa 2' }
    expect(textoDaPendencia(aberta, { tipo: 'a-confirmar' }, onde).replace(/\u00a0/g, ' ')).toBe(
      'Valor do fornecedor a confirmar: por enquanto R$ 500,00 · Ana · Etapa 2',
    )
    expect(
      textoDaPendencia(
        aberta,
        { tipo: 'aguardando-cliente', valorNovo: 40_000 },
        { fornecedor: null, rotulo: null },
      ).replace(/\u00a0/g, ' '),
    ).toBe('Valor novo guardado, aguardando o cliente: de R$ 500,00 para R$ 400,00')
  })
})
