import { describe, expect, it } from 'vitest'
import type { Valor } from './dinheiro'
import {
  agruparAReceber,
  agruparNotaMensal,
  descricaoNota,
  formaPagamentoPadrao,
  type ItemDescricaoNota,
  rotuloCurtoPendencia,
  rotuloDocumento,
  textoPendencia,
} from './financeiro-nota'

const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })
const usd = (centavos: number) => ({ centavos, moeda: 'USD' as const })

const item = (extra: Partial<ItemDescricaoNota> = {}): ItemDescricaoNota => ({
  rotuloServico: 'Tradução Juramentada',
  documentos: 2,
  trajetos: [{ origem: 'Inglês', destino: 'Português' }],
  ...extra,
})

describe('descricaoNota', () => {
  it('um job, sem pedido de compra', () => {
    expect(descricaoNota([item()], [{ rotulo: 'J-10', pedidoCompra: null }])).toBe(
      'Tradução Juramentada de 2 documentos do inglês para o português – Job J-10',
    )
  })
  it('vários jobs, com pedidos de compra repetidos aparecendo uma vez', () => {
    const txt = descricaoNota(
      [item(), item({ rotuloServico: 'Tradução Simples', documentos: 1 })],
      [
        { rotulo: 'J-10', pedidoCompra: 'PC-1' },
        { rotulo: 'J-11', pedidoCompra: 'PC-1' },
        { rotulo: 'J-12', pedidoCompra: 'PC-2' },
        { rotulo: 'J-13', pedidoCompra: null },
      ],
    )
    expect(txt).toBe(
      'Tradução Juramentada de 2 documentos do inglês para o português; Tradução Simples de 1 documento do inglês para o português – Jobs J-10, J-11, J-12, J-13 – Pedido de compra PC-1, PC-2',
    )
  })
  it('versão dupla traz os dois trajetos', () => {
    const dupla = item({
      rotuloServico: 'Versão dupla Simples',
      trajetos: [
        { origem: 'Inglês', destino: 'Português' },
        { origem: 'Português', destino: 'Inglês' },
      ],
    })
    expect(descricaoNota([dupla], [{ rotulo: 'J-1', pedidoCompra: null }])).toContain(
      'de 2 documentos do inglês para o português e do português para o inglês',
    )
  })
  it('serviço de um idioma só usa o idioma de origem', () => {
    const revisao = item({ rotuloServico: 'Revisão', trajetos: [{ origem: 'Inglês', destino: null }] })
    expect(descricaoNota([revisao], [{ rotulo: 'J-1', pedidoCompra: null }])).toBe(
      'Revisão de 2 documentos Inglês – Job J-1',
    )
  })
  it('item sem documentos contados omite "de N documento"', () => {
    expect(descricaoNota([item({ documentos: 0 })], [{ rotulo: 'J-1', pedidoCompra: null }])).toBe(
      'Tradução Juramentada do inglês para o português – Job J-1',
    )
  })
  it('itens repetidos viram um só', () => {
    const txt = descricaoNota([item(), item()], [{ rotulo: 'J-1', pedidoCompra: null }])
    expect(txt.match(/Tradução Juramentada/g)).toHaveLength(1)
  })
})

describe('agruparNotaMensal', () => {
  const j = (
    id: string,
    clienteId: string,
    modo: 'nota' | 'mensal',
    liberadoEm: string | null,
    saldo: Valor = brl(1000),
  ) => ({
    id,
    clienteId,
    modo,
    liberadoEm,
    saldo,
  })
  it('agrupa por cliente e mês da liberação, soma o saldo e deixa os demais "por job"', () => {
    const { mensais, porJob } = agruparNotaMensal([
      j('1', 'A', 'mensal', '2026-11-03', brl(1000)),
      j('2', 'A', 'mensal', '2026-11-28', usd(500)),
      j('3', 'A', 'mensal', '2026-12-02'),
      j('4', 'B', 'mensal', '2026-11-10'),
      j('5', 'A', 'mensal', null),
      j('6', 'A', 'nota', '2026-11-10'),
    ])
    expect(mensais.map((g) => [g.clienteId, g.mes, g.jobs.map((x) => x.id)])).toEqual([
      ['A', '2026-11', ['1', '2']],
      ['A', '2026-12', ['3']],
      ['B', '2026-11', ['4']],
      ['A', null, ['5']],
    ])
    expect(mensais[0].saldos).toEqual({ BRL: 1000, USD: 500, EUR: 0, CAD: 0 })
    expect(porJob.map((x) => x.id)).toEqual(['6'])
  })
})

describe('agruparAReceber', () => {
  const j = (
    id: string,
    clienteId: string,
    notaId: string | null,
    vencimento: string | null,
    saldo: Valor = brl(1000),
  ) => ({
    id,
    clienteId,
    notaId,
    vencimento,
    saldo,
  })
  it('agrupa dois jobs da mesma nota e deixa o job sem nota sozinho, em ordem de vencimento', () => {
    const grupos = agruparAReceber([
      j('1', 'A', 'NF-1', '2027-01-10', brl(1000)),
      j('2', 'A', null, '2026-12-20'),
      j('3', 'A', 'NF-1', '2027-01-10', brl(250)),
      j('4', 'B', 'NF-1', '2026-12-30'),
    ])
    expect(grupos.map((g) => g.jobs.map((x) => x.id))).toEqual([['2'], ['4'], ['1', '3']])
    expect(grupos[2].saldos).toEqual({ BRL: 1250, USD: 0, EUR: 0, CAD: 0 })
  })
  it('saldos em euro e dólar canadense não entram nos reais', () => {
    const [grupo] = agruparAReceber([
      j('1', 'A', 'NF-1', '2027-01-10', { centavos: 700, moeda: 'EUR' }),
      j('2', 'A', 'NF-1', '2027-01-10', { centavos: 900, moeda: 'CAD' }),
    ])
    expect(grupo.saldos).toEqual({ BRL: 0, USD: 0, EUR: 700, CAD: 900 })
  })
  it('grupo sem vencimento vem primeiro', () => {
    const grupos = agruparAReceber([j('1', 'A', 'NF-1', '2026-12-20'), j('2', 'B', null, null)])
    expect(grupos.map((g) => g.jobs[0].id)).toEqual(['2', '1'])
  })
})

describe('rótulo, pendência e forma de pagamento', () => {
  it('invoice para documento "invoice" e para a condição legada "fatura"', () => {
    expect(rotuloDocumento('invoice', null)).toBe('invoice')
    expect(rotuloDocumento('nf', 'fatura')).toBe('invoice')
    expect(rotuloDocumento('nf', 'nota')).toBe('nota')
    expect(rotuloDocumento(null, null)).toBe('nota')
  })
  it('pendência "outro" com e sem texto', () => {
    expect(textoPendencia('outro', 'Aguardar contrato')).toBe('Aguardar contrato')
    expect(textoPendencia('outro', '')).toBe('Pendência')
    expect(textoPendencia('outro')).toBe('Pendência')
    expect(rotuloCurtoPendencia('outro', null)).toBe('Pendência')
  })
  it('pendências com tipo fixo', () => {
    expect(textoPendencia('pc')).toBe('Aguardando pedido de compra')
    expect(textoPendencia('aprov', 'prazo até sexta')).toBe(
      'Aguardando aprovação da medição/valor pelo cliente — prazo até sexta',
    )
    expect(rotuloCurtoPendencia('dados')).toBe('Aguardando dados do cliente')
  })
  it('forma de pagamento padrão por moeda', () => {
    expect(formaPagamentoPadrao('BRL')).toBe('Transferência/Pix')
    expect(formaPagamentoPadrao('USD')).toBe('Wire/Swift')
    expect(formaPagamentoPadrao('EUR')).toBe('Wire/Swift')
    expect(formaPagamentoPadrao('CAD')).toBe('Wire/Swift')
  })
})
