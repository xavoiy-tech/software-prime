import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item, itemCompleto, orcamento } from '@/testes/orcamento'
import {
  abaDoStatus,
  buscarEOrdenarOrcamentos,
  contarPorAba,
  type EntradaDaLista,
  entregaDoOrcamento,
  type JobDoOrcamentoNaLista,
  type LinhaDaLista,
  linhaDaLista,
  ordenarPorNumero,
  totalDaLinha,
  valoresComJob,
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
  consultorId: 'leo',
  atendenteDoClienteId: null,
  comercialDoJobAusente: false,
  job: null,
  ...resto,
})

const jobAberto = {
  id: 'j1',
  prontoMarcado: false,
  liberadoEm: null,
  cancelado: false,
  standByDesde: null,
  motivoStandBy: null,
}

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

  it('job em andamento: "Aprovados", sem botão; só depois do clique da coordenação vai para "Disponível para liberar"', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const andamento = linhaDaLista(entrada(o, { job: jobAberto }), ctx)
    expect(andamento?.abas).toEqual(['aprovados'])
    expect(andamento?.statusNaLista).toBe('Em andamento')
    expect(andamento?.disponivelParaLiberar).toBe(false)

    const marcado = linhaDaLista(entrada(o, { job: { ...jobAberto, prontoMarcado: true } }), ctx)
    expect(marcado?.abas).toEqual(['aprovados', 'disponiveis'])
    expect(marcado?.aba).toBe('aprovados')
    expect(marcado?.statusNaLista).toBe('Disponível para liberar')
    expect(marcado?.disponivelParaLiberar).toBe(true)
    expect(marcado?.jobId).toBe('j1')
  })

  it('marcado, mas aguardando o documento final: não está em "Disponível para liberar" (R6)', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const l = linhaDaLista(entrada(o, { previa: true, job: { ...jobAberto, prontoMarcado: true } }), ctx)
    expect(l?.abas).toEqual(['aprovados'])
    expect(l?.aguardandoDocumentoFinal).toBe(true)
    expect(l?.statusNaLista).toBe('Disponível para liberar')
    const chegou = linhaDaLista(
      entrada(o, {
        previa: true,
        documentoFinalNoJobEm: '2026-12-09T10:00:00Z',
        job: { ...jobAberto, prontoMarcado: true },
      }),
      ctx,
    )
    expect(chegou?.abas).toEqual(['aprovados', 'disponiveis'])
  })

  it('liberado sai de "Aprovados" e fica só em "Liberados", com a data', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const l = linhaDaLista(
      entrada(o, { job: { ...jobAberto, prontoMarcado: true, liberadoEm: '2026-12-09T15:00:00Z' } }),
      ctx,
    )
    expect(l?.aba).toBe('liberados')
    expect(l?.abas).toEqual(['liberados'])
    expect(l?.statusNaLista).toBe('Liberado')
    expect(l?.liberadoEm).toBe('2026-12-09T15:00:00Z')
    expect(l?.disponivelParaLiberar).toBe(false)
  })

  it('job cancelado mostra "Cancelado", mesmo parado ou marcado (T-77, T-84 detalhe 3)', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const cancelado = { ...jobAberto, cancelado: true }
    expect(linhaDaLista(entrada(o, { job: cancelado }), ctx)?.statusNaLista).toBe('Cancelado')
    const parado = { ...cancelado, standByDesde: '2026-12-03', motivoStandBy: 'cliente' }
    expect(linhaDaLista(entrada(o, { job: parado }), ctx)?.statusNaLista).toBe('Cancelado')
    const marcado = { ...cancelado, prontoMarcado: true }
    const l = linhaDaLista(entrada(o, { job: marcado }), ctx)
    expect(l?.statusNaLista).toBe('Cancelado')
    expect(l?.disponivelParaLiberar).toBe(false)
  })

  it('job parado mostra "Stand by", mas continua podendo ser liberado (D4)', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const l = linhaDaLista(
      entrada(o, { job: { ...jobAberto, prontoMarcado: true, standByDesde: '2026-12-03', motivoStandBy: 'cliente' } }),
      ctx,
    )
    expect(l?.statusNaLista).toBe('Stand by')
    expect(l?.disponivelParaLiberar).toBe(true)
    expect(l?.standByDesde).toBe('2026-12-03')
  })

  it('a contagem de cada aba conta o que a aba mostra', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const linhas = [
      linhaDaLista(entrada(o, { id: 'a', job: jobAberto }), ctx),
      linhaDaLista(entrada(o, { id: 'b', job: { ...jobAberto, prontoMarcado: true } }), ctx),
      linhaDaLista(
        entrada(o, { id: 'c', job: { ...jobAberto, prontoMarcado: true, liberadoEm: '2026-12-09T15:00:00Z' } }),
        ctx,
      ),
    ].filter((x) => x !== null)
    expect(contarPorAba(linhas)).toEqual({ pendentes: 0, aguardando: 0, aprovados: 2, disponiveis: 1, liberados: 1 })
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

  it('aprovado mostra o valor do job, não o total gravado do pedido depois de tirar um arquivo (T-162)', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    // O pedido já caiu para R$ 60,00 (arquivo tirado); o job continua R$ 100,00 até o "Cliente aprovou".
    const l = linhaDaLista(entrada(o, { totaisPorOpcao: [6000], job: { ...jobAberto, valor: 10000 } }), ctx)
    expect(l?.valores).toEqual([{ opcao: null, valor: 10000 }])
    // O indicador "Valor orçado" soma a conta do pedido, como a Visão Geral e o Resumo do ano (revisão C2, item 1).
    expect(l?.valoresDoPedido).toEqual([{ opcao: null, valor: 6000 }])
    const leituraAntiga = linhaDaLista(entrada(o, { totaisPorOpcao: [6000], job: jobAberto }), ctx)
    expect(leituraAntiga?.valores).toEqual([{ opcao: null, valor: 6000 }])
  })

  it('marca "aguardando cliente" só no job ativo com mudança aguardando (T-162 C2)', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const com = (job: Partial<JobDoOrcamentoNaLista>) =>
      linhaDaLista(entrada(o, { job: { ...jobAberto, ...job } }), ctx)?.aguardandoCliente
    expect(com({ mudancaAguardando: true })).toBe(true)
    expect(com({})).toBe(false)
    expect(com({ mudancaAguardando: true, cancelado: true })).toBe(false)
    expect(com({ mudancaAguardando: true, liberadoEm: '2026-12-09T15:00:00Z' })).toBe(false)
    // Orçamento sem job: nunca.
    expect(linhaDaLista(entrada(o, { job: null }), ctx)?.aguardandoCliente).toBe(false)
  })

  it('marca o valor do fornecedor a confirmar no job ativo e no liberado; no cancelado, não (T-196)', () => {
    const o = { ...pronto(), temJob: true, enviadoEm: '2026-12-01' }
    const valorAConfirmar = 'Valor do fornecedor a confirmar'
    const com = (job: Partial<JobDoOrcamentoNaLista>) =>
      linhaDaLista(entrada(o, { job: { ...jobAberto, ...job } }), ctx)?.valorAConfirmar
    expect(com({ valorAConfirmar })).toBe(valorAConfirmar)
    expect(com({ valorAConfirmar, liberadoEm: '2026-12-09T15:00:00Z' })).toBe(valorAConfirmar)
    expect(com({ valorAConfirmar, cancelado: true })).toBeNull()
    expect(com({})).toBeNull()
  })

  it('aprovado com opções: só o valor do job, com o número da opção dele', () => {
    const porOpcao = valoresDaLista(dois, true, false, null, [10000, 25000])
    expect(valoresComJob(porOpcao, { valor: 27000, opcaoNumero: 2 })).toEqual([{ opcao: 2, valor: 27000 }])
    expect(valoresComJob(porOpcao, null)).toEqual(porOpcao)
    expect(valoresComJob(porOpcao, { valor: 0, opcaoNumero: 1 })).toEqual([{ opcao: 1, valor: 0 }])
  })

  it('as duas etapas são uma opção só, com um valor; no formato antigo, como foi salvo (T-196)', () => {
    const etapas = [
      itemCompleto('simples', 'fr', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }),
      itemCompleto('simples', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }),
    ]
    const itens = [...etapas, dois[0]]
    const valores = valoresDaLista(itens, true, false, null, [100000, 90000])
    expect(valores).toEqual([
      { opcao: 1, valor: 100000 },
      { opcao: 2, valor: 90000 },
    ])
    const v = valoresParaStatus(orcamento(itens, { comOpcoes: true }), valores, ctx.catalogo)
    expect([0, 1, 2].map((n) => v.subtotalDoItem(n))).toEqual([100000, 100000, 90000])
    expect(valoresDaLista(itens, true, false, null, [60000, 40000, 90000], true).map((x) => x.valor)).toEqual([
      60000, 40000, 90000,
    ])
    // A versão dupla sozinha: valor único, e o total digitado vale.
    expect(valoresDaLista(etapas, true, false, 95000, [100000])).toEqual([{ opcao: null, valor: 95000 }])
  })

  it('para o status, opção sem valor puxa o total para zero', () => {
    const o = orcamento(dois, { comOpcoes: true })
    const v = valoresParaStatus(o, valoresDaLista(dois, true, false, null, [10000, null]), ctx.catalogo)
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
  let n = 0
  const opcao = (data: string | null) => ({
    id: `op-${++n}`,
    origemExtraDe: null,
    dupla: null,
    prazoDaOpcao: { data },
  })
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
    expect(contarPorAba(linhas)).toEqual({ pendentes: 2, aguardando: 1, aprovados: 0, disponiveis: 0, liberados: 0 })
  })
})

describe('busca e ordem da lista (T-150, C-04)', () => {
  const base = linhaDaLista(entrada(pronto()), ctx) as LinhaDaLista
  const l = (id: string, numeroOrdem: number | null, clienteNome: string, data: string | null, servico = 'Tradução') =>
    ({
      ...base,
      id,
      numeroOrdem,
      numero: numeroOrdem === null ? id : String(numeroOrdem),
      clienteNome,
      servico,
      entrega: { data, hora: null, tipo: null },
    }) as LinhaDaLista
  const linhas = [
    l('a', 100, 'Maria José', '2026-12-20'),
    l('b', 300, 'Álvaro Souza', null),
    l('c', 200, 'Zélia', '2026-12-12', 'Juramentada'),
    l('d', 250, 'Acme', '2026-12-12'),
  ]
  const ids = (x: LinhaDaLista[]) => x.map((i) => i.id)

  it('sem busca e sem ordem, o maior número primeiro', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, ''))).toEqual(['b', 'd', 'c', 'a'])
  })

  it('busca por cliente sem diferença de acento nem de maiúscula', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, 'jose'))).toEqual(['a'])
    expect(ids(buscarEOrdenarOrcamentos(linhas, '  ALVARO '))).toEqual(['b'])
  })

  it('busca por número e por serviço', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, '200'))).toEqual(['c'])
    expect(ids(buscarEOrdenarOrcamentos(linhas, 'juramentada'))).toEqual(['c'])
    expect(buscarEOrdenarOrcamentos(linhas, 'inexistente')).toEqual([])
  })

  it('por entrega: a mais próxima primeiro, sem data no fim e empate pelo número maior', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, '', 'entrega'))).toEqual(['d', 'c', 'a', 'b'])
  })

  it('por cliente: A a Z sem considerar acento', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, '', 'cliente'))).toEqual(['d', 'b', 'a', 'c'])
  })

  it('na aba Liberados, por entrega, a mais recente primeiro e sem data no fim', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, '', 'entrega', true))).toEqual(['a', 'd', 'c', 'b'])
  })

  it('a busca também acha pelo consultor', () => {
    expect(ids(buscarEOrdenarOrcamentos(linhas, 'leonardo'))).toEqual(['b', 'd', 'c', 'a'])
    expect(buscarEOrdenarOrcamentos(linhas, 'fulano')).toEqual([])
  })

  it('não altera a lista recebida', () => {
    const antes = ids(linhas)
    buscarEOrdenarOrcamentos(linhas, '', 'cliente')
    expect(ids(linhas)).toEqual(antes)
  })
})

describe('o que falta na linha (T-193)', () => {
  it('"A completar" e "Aguardando" trazem a frase; pronto e enviado não', () => {
    const semCondicao = { ...pronto(), condicaoPagamento: null }
    expect(linhaDaLista(entrada(semCondicao), ctx)?.falta).toBe('Falta: Valores: escolha a condição de pagamento')

    const it = itemCompleto('simples', 'en', ['ja'])
    it.destinos[0].cotacao = { fornecedorValor: null, estimada: false }
    expect(linhaDaLista(entrada(orcamento([it])), ctx)?.falta).toContain('informe o valor do fornecedor')

    expect(linhaDaLista(entrada(pronto()), ctx)?.falta).toBeNull()
    const enviado = { ...semCondicao, enviadoEm: '2026-12-01' }
    expect(linhaDaLista(entrada(enviado), ctx)?.falta).toBeNull()
  })
})
