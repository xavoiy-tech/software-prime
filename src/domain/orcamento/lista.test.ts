import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item, itemCompleto, orcamento } from '@/testes/orcamento'
import {
  abaDoStatus,
  contarPorAba,
  type EntradaDaLista,
  entregaDoOrcamento,
  linhaDaLista,
  ordenarPorNumero,
  totalDaLinha,
  valoresDaLista,
  valoresParaStatus,
} from './lista'
import type { OrcamentoParaValidar } from './validacao'

const ctx = {
  catalogo: catalogoDeTeste(),
  padroesCartorio: { apostila: 4500, reconhecimento: 1200 },
  hoje: '2026-12-06',
  semRespostaDias: 30,
}

const entrada = (validar: OrcamentoParaValidar, resto: Partial<EntradaDaLista> = {}): EntradaDaLista => ({
  id: 'o1',
  numero: 34396,
  numeroLegado: null,
  validar,
  consultorNome: 'Leonardo',
  moeda: 'BRL',
  recebidoEm: '2026-12-01',
  enviadoEm: null,
  entrega: { data: '2026-12-10', hora: null, tipo: 'ideal' },
  totaisPorOpcao: [10000],
  previa: false,
  documentoFinalEm: null,
  documentoFinalNoJobEm: null,
  valorRevisto: false,
  ...resto,
})

const pronto = () => orcamento([itemCompleto('simples', 'en', ['pt'])])

describe('status e aba da linha', () => {
  it('orçamento completo e com valor está pronto para envio e fica em Pendentes', () => {
    const l = linhaDaLista(entrada(pronto()), ctx)
    expect(l?.status).toBe('Pronto para envio')
    expect(l?.aba).toBe('pendentes')
    expect(l?.statusNaLista).toBe('Pronto para envio')
  })

  it('sem total gravado o orçamento ainda está a completar', () => {
    const l = linhaDaLista(entrada(pronto(), { totaisPorOpcao: [null] }), ctx)
    expect(l?.status).toBe('A completar')
  })

  it('cotação sem valor do fornecedor aguarda o fornecedor, em Pendentes', () => {
    const it = itemCompleto('simples', 'en', ['ja'])
    it.destinos[0].cotacao = { fornecedorValor: null, estimada: false }
    const l = linhaDaLista(entrada(orcamento([it])), ctx)
    expect(l?.status).toBe('Aguardando informação do fornecedor')
    expect(l?.aba).toBe('pendentes')
  })

  it('enviado fica em Aguardando aprovação e mostra os dias sem resposta a partir do limite', () => {
    const o = { ...pronto(), enviadoEm: '2026-11-01' }
    const l = linhaDaLista(entrada(o, { enviadoEm: '2026-11-01T12:00:00Z' }), ctx)
    expect(l?.aba).toBe('aguardando')
    expect(l?.semRespostaDias).toBe(35)
    const recente = linhaDaLista(entrada(o, { enviadoEm: '2026-12-01T12:00:00Z' }), ctx)
    expect(recente?.semRespostaDias).toBe(0)
  })

  it('aprovado vai para Aprovados e mostra "Em andamento"; sem documento final, a marca de espera', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const l = linhaDaLista(entrada(o, { previa: true }), ctx)
    expect(l?.aba).toBe('aprovados')
    expect(l?.statusNaLista).toBe('Em andamento')
    expect(l?.aguardandoDocumentoFinal).toBe(true)
    const comDocumento = entrada(o, { previa: true, documentoFinalEm: '2026-12-02T10:00:00Z' })
    expect(linhaDaLista(comDocumento, ctx)?.aguardandoDocumentoFinal).toBe(false)
    const confirmadoNoJob = entrada(o, { previa: true, documentoFinalNoJobEm: '2026-12-03T10:00:00Z' })
    expect(linhaDaLista(confirmadoNoJob, ctx)?.aguardandoDocumentoFinal).toBe(false)
  })

  it('arquivado não aparece na lista', () => {
    const o = { ...pronto(), arquivadoEm: '2026-12-02' }
    expect(linhaDaLista(entrada(o), ctx)).toBeNull()
    expect(abaDoStatus('Arquivado')).toBeNull()
  })

  it('valor revisto só vale enquanto é orçamento', () => {
    expect(linhaDaLista(entrada(pronto(), { valorRevisto: true }), ctx)?.valorRevisto).toBe(true)
    const aprovado = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    expect(linhaDaLista(entrada(aprovado, { valorRevisto: true }), ctx)?.valorRevisto).toBe(false)
  })

  it('cotação estimada marca "valor estimado"', () => {
    const it = itemCompleto('simples', 'en', ['ja'])
    it.destinos[0].cotacao = { fornecedorValor: 500, estimada: true }
    expect(linhaDaLista(entrada(orcamento([it])), ctx)?.valorEstimado).toBe(true)
  })

  it('número antigo com "U" aparece como está', () => {
    const l = linhaDaLista(entrada(pronto(), { numero: null, numeroLegado: 'U1234' }), ctx)
    expect(l?.numero).toBe('U1234')
  })

  it('orçamento sem serviço escolhido fica a completar', () => {
    const l = linhaDaLista(entrada(orcamento([item('simples')]), { totaisPorOpcao: [] }), ctx)
    expect(l?.status).toBe('A completar')
  })
})

describe('valores', () => {
  const dois = [itemCompleto('simples', 'en', ['pt']), itemCompleto('simples', 'es', ['pt'])]

  it('com opções, um valor por opção', () => {
    expect(valoresDaLista(dois, true, false, null, [10000, 25000])).toEqual([
      { opcao: 1, valor: 10000 },
      { opcao: 2, valor: 25000 },
    ])
  })

  it('sem opções, o total digitado vale quando pode; senão, o calculado', () => {
    expect(valoresDaLista(dois, false, false, 30000, [35000])).toEqual([{ opcao: null, valor: 30000 }])
    expect(valoresDaLista(dois, false, true, 30000, [35000])).toEqual([{ opcao: null, valor: 35000 }])
    expect(valoresDaLista(dois, false, false, null, [])).toEqual([{ opcao: null, valor: null }])
  })

  it('para o status, opção sem valor puxa o total para zero', () => {
    const o = orcamento(dois, { comOpcoes: true })
    const v = valoresParaStatus(o, valoresDaLista(dois, true, false, null, [10000, null]))
    expect(v.total).toBe(0)
    expect(v.subtotalDoItem(0)).toBe(10000)
    expect(v.subtotalDoItem(1)).toBe(0)
  })
})

describe('total para os indicadores', () => {
  it('usa o menor das opções, com opção sem valor valendo zero', () => {
    expect(totalDaLinha([{ opcao: null, valor: 12345 }])).toBe(12345)
    expect(
      totalDaLinha([
        { opcao: 1, valor: 500 },
        { opcao: 2, valor: 300 },
      ]),
    ).toBe(300)
    expect(
      totalDaLinha([
        { opcao: 1, valor: 500 },
        { opcao: 2, valor: null },
      ]),
    ).toBe(0)
    expect(totalDaLinha([])).toBe(0)
  })
})

describe('entrega', () => {
  const opcao = (data: string | null) => ({ prazoDaOpcao: { data } })
  const base = { prazo: null, prazoCliente: null, prazoHora: null, prazoTipo: null, comOpcoes: false }

  it('prefere o prazo ao cliente, com a hora e o tipo', () => {
    expect(
      entregaDoOrcamento({
        ...base,
        prazo: '2026-12-10',
        prazoCliente: '2026-12-12',
        prazoHora: '18:00',
        prazoTipo: 'fatal',
        itens: [],
      }),
    ).toEqual({ data: '2026-12-12', hora: '18:00', tipo: 'fatal' })
  })

  it('com opções, mostra a entrega mais próxima', () => {
    const itens = [opcao('2026-12-20'), opcao('2026-12-15'), opcao(null)]
    expect(entregaDoOrcamento({ ...base, comOpcoes: true, prazoTipo: 'ideal', itens }).data).toBe('2026-12-15')
  })

  it('sem prazo nenhum, fica vazia', () => {
    expect(entregaDoOrcamento({ ...base, itens: [opcao(null)] })).toEqual({ data: null, hora: null, tipo: null })
  })
})

describe('ordem e contagem', () => {
  it('número maior primeiro; o número antigo vai para o fim', () => {
    const l = (numero: number | null, id: string) =>
      linhaDaLista(entrada(pronto(), { id, numero, numeroLegado: numero === null ? id : null }), ctx)
    const linhas = [l(100, 'a'), l(null, 'U9'), l(300, 'b'), l(null, 'U10'), l(200, 'c')].filter((x) => x !== null)
    expect(ordenarPorNumero(linhas).map((x) => x.id)).toEqual(['b', 'c', 'a', 'U10', 'U9'])
  })

  it('conta por aba', () => {
    const a = linhaDaLista(entrada(pronto()), ctx)
    const enviado = entrada({ ...pronto(), enviadoEm: '2026-12-01' }, { enviadoEm: '2026-12-01T12:00:00Z' })
    const linhas = [a, a, linhaDaLista(enviado, ctx)].filter((x) => x !== null)
    expect(contarPorAba(linhas)).toEqual({ pendentes: 2, aguardando: 1, aprovados: 0 })
  })
})
