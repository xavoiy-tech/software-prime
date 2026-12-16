import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { itemComLinhas } from '@/testes/subtotal'
import { type EstadoDoFormulario, marcarServico, responderMesmoServico } from '../orcamento/formulario'
import {
  type ArquivoGravavel,
  type DestinoGravavel,
  type ItemGravavel,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
  paraEnvio,
  paraValidar,
} from '../orcamento/gravacao'
import { type ParametrosDoTotal, totalDoOrcamento } from '../orcamento/opcoes'
import {
  CAMPOS_DE_PRECO_DO_PEDIDO,
  type EtapaParaMudanca,
  estruturaDoJob,
  MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO,
  MSG_PROPOSTA_SEM_MUDANCA,
  MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
  MSG_VALOR_PAGO_SEM_NOTA,
  type ParteParaMudanca,
} from './mudanca'
import {
  aplicarNaMudanca,
  CAMPOS_DE_PRECO_DO_FORMULARIO,
  comCabecalhoDoPedido,
  conferirParaGuardar,
  faltaNaMudanca,
  linhasDoPedido,
  MSG_SEM_CALCULO,
  MSG_TIRAR_PELO_JOB,
  mesmoServicoNaMudanca,
  pedeRevisaoDoValor,
  pedidoComProposta,
  tiraLinhaDoPedido,
  valorDoPedidoAtual,
} from './mudancaNoFormulario'

const catalogo = catalogoDeTeste()

const arq = (id: string): ArquivoGravavel => ({
  id,
  nome: `${id}.pdf`,
  paginas: null,
  imagens: null,
  digitalizado: null,
  palavrasWord: null,
  duracaoSegundos: null,
  selecaoPaginas: '',
  palavras: null,
})
const dest = (id: string, idioma: string): DestinoGravavel => ({
  id,
  idioma,
  preco: 1000,
  precoVideo: null,
  precoLegendaMinuto: null,
  sujeitoAoMinimo: false,
  cotacao: null,
})
const simples = (id: string, p: Partial<ItemGravavel> = {}): ItemGravavel => ({
  ...novoItemGravavel(id, 'simples', `${id}-d`),
  idiomaOrigem: 'en',
  destinos: [dest(`${id}-es`, 'es')],
  arquivos: [arq(`${id}-a1`), arq(`${id}-a2`)],
  ...p,
})
const pedido = (itens: ItemGravavel[], p: Partial<OrcamentoGravavel> = {}): OrcamentoGravavel => ({
  ...novoOrcamento(),
  id: 'orc1',
  numero: 34395,
  atualizadoEm: '2026-12-01T10:00:00Z',
  idsDasOpcoes: ['op1'],
  condicaoPagamento: 'd30',
  documentoFiscal: 'nf',
  obs: 'aprovado assim',
  itens,
  ...p,
})
const parte = (p: Partial<ParteParaMudanca> = {}): ParteParaMudanca => ({
  arquivoIds: [],
  iniciada: false,
  concluida: false,
  comRegistro: false,
  custoPago: false,
  ...p,
})
const etapa = (itemId: string, destinoId: string, partes: ParteParaMudanca[] = [parte()]): EtapaParaMudanca => ({
  itemId,
  destinoId,
  cadeia: 1,
  removida: false,
  desfeita: false,
  correcao: false,
  rodada: 1,
  partes,
})
const estrutura = (orc: OrcamentoGravavel, etapas: EtapaParaMudanca[], financeiro = {}) =>
  estruturaDoJob({
    pedido: orc,
    itensDoJob: orc.itens.map((i) => i.id),
    etapas,
    tjsAtivos: [],
    destinosComCusto: [],
    notaEmVigor: false,
    recebidoEmVigor: false,
    realizado: false,
    itensComEventoRealizado: [],
    ...financeiro,
  })
const SEM_NADA: ParametrosDoTotal = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
  bv: null,
  totalManual: null,
  comOpcoes: false,
  valorPorArquivo: false,
}
/** R$ 100,00 por arquivo de cada serviço. */
const total = (orc: OrcamentoGravavel) =>
  totalDoOrcamento(
    orc.itens.map((i) => itemComLinhas(i.servico, [['servico', i.arquivos.length * 10_000]], 'BRL')),
    { ...SEM_NADA, comOpcoes: orc.comOpcoes },
  )

describe('campos de preço do cabeçalho', () => {
  it('são os mesmos do banco (fora o mínimo, que fica nos marcos)', () => {
    const snake = (c: string) => c.replace(/[A-Z]/g, (l) => `_${l.toLowerCase()}`)
    expect(CAMPOS_DE_PRECO_DO_FORMULARIO.map(snake).sort()).toEqual(
      CAMPOS_DE_PRECO_DO_PEDIDO.filter((c) => c !== 'valor_minimo').sort(),
    )
  })

  it('o cabeçalho fora do preço fica o do pedido; desconto e urgência vêm da mudança', () => {
    const atual = pedido([simples('s1')])
    const mexido = {
      ...atual,
      condicaoPagamento: 'd306090',
      documentoFiscal: 'sem' as const,
      obs: 'outra',
      prazo: '2027-01-10',
      atualizadoEm: 'outra versão',
      descontoPct: 10,
      urgente: true,
      urgenciaPct: 30,
    }
    const r = comCabecalhoDoPedido(atual, mexido)
    expect(r).toMatchObject({
      condicaoPagamento: 'd30',
      documentoFiscal: 'nf',
      obs: 'aprovado assim',
      prazo: atual.prazo,
      atualizadoEm: atual.atualizadoEm,
      descontoPct: 10,
      urgente: true,
      urgenciaPct: 30,
    })
  })
})

describe('linhas que a mudança não tira', () => {
  const atual = pedido([simples('s1'), simples('s2')])

  it('serviço, idioma e arquivo do pedido não saem; o que entrou a mais sai', () => {
    expect(linhasDoPedido(atual)).toContain('s1-a2')
    const semArquivo = pedido([simples('s1', { arquivos: [arq('s1-a1')] }), simples('s2')])
    const semServico = pedido([simples('s1')])
    const semIdioma = pedido([simples('s1', { destinos: [] }), simples('s2')])
    expect(tiraLinhaDoPedido(atual, semArquivo)).toBe(true)
    expect(tiraLinhaDoPedido(atual, semServico)).toBe(true)
    expect(tiraLinhaDoPedido(atual, semIdioma)).toBe(true)
    const comA3 = pedido([simples('s1', { arquivos: [arq('s1-a1'), arq('s1-a2'), arq('s1-a3')] }), simples('s2')])
    expect(tiraLinhaDoPedido(atual, comA3)).toBe(false)
    expect(tiraLinhaDoPedido(comA3, atual)).toBe(true)
  })

  it('tirar pelo formulário é recusado com a orientação de usar "Tirar do job"', () => {
    const semArquivo = pedido([simples('s1', { arquivos: [arq('s1-a1')] }), simples('s2')])
    const r = aplicarNaMudanca({
      pedidoAtual: atual,
      orc: semArquivo,
      estrutura: estrutura(atual, []),
      novoId: () => 'x',
    })
    expect(r).toEqual({ ok: false, mensagem: MSG_TIRAR_PELO_JOB })
  })
})

describe('aplicarNaMudanca: onde entra o arquivo a mais (M10)', () => {
  const s1 = simples('s1')
  const atual = pedido([s1])
  const comA3 = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }], { obs: 'mexida' })

  it('serviço que ninguém começou: no mesmo serviço, sem serviço à parte; cabeçalho do pedido', () => {
    const r = aplicarNaMudanca({
      pedidoAtual: atual,
      orc: comA3,
      estrutura: estrutura(atual, [etapa('s1', 's1-es')]),
      novoId: () => 'x',
    })
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.servicoAParte).toBe(false)
    expect(r.orc.itens.map((i) => i.arquivos.map((a) => a.id))).toEqual([['s1-a1', 's1-a2', 's1-a3']])
    expect(r.orc.obs).toBe('aprovado assim')
  })

  it('serviço já começado: o arquivo vai para um serviço à parte, no fim; aplicar de novo não muda nada', () => {
    let n = 0
    const novoId = () => `novo${++n}`
    const comecado = estrutura(atual, [etapa('s1', 's1-es', [parte({ iniciada: true })])])
    const r = aplicarNaMudanca({ pedidoAtual: atual, orc: comA3, estrutura: comecado, novoId })
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.servicoAParte).toBe(true)
    expect(r.orc.itens.map((i) => i.arquivos.map((a) => a.id))).toEqual([['s1-a1', 's1-a2'], ['s1-a3']])
    const de_novo = aplicarNaMudanca({ pedidoAtual: atual, orc: r.orc, estrutura: comecado, novoId })
    expect(de_novo).toEqual({ ok: true, orc: r.orc, servicoAParte: false })
  })

  it('pedido com opções e serviço começado: recusa (pergunta 7)', () => {
    const op = pedido([s1, simples('s2')], { comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const proposta = { ...op, itens: [{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }, op.itens[1]] }
    const comecado = estruturaDoJob({
      pedido: op,
      itensDoJob: ['s1'],
      etapas: [etapa('s1', 's1-es', [parte({ iniciada: true })])],
      tjsAtivos: [],
      destinosComCusto: [],
      notaEmVigor: false,
      recebidoEmVigor: false,
      realizado: false,
      itensComEventoRealizado: [],
    })
    expect(aplicarNaMudanca({ pedidoAtual: op, orc: proposta, estrutura: comecado, novoId: () => 'x' })).toEqual({
      ok: false,
      mensagem: MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO,
    })
  })
})

describe('pedidoComProposta', () => {
  const atual = pedido([simples('s1')])

  it('sem proposta: o próprio pedido', () => {
    expect(pedidoComProposta(atual, null)).toBe(atual)
  })

  it('a proposta guardada volta ao formulário com o arquivo a mais e o cabeçalho do pedido', () => {
    const s1 = atual.itens[0]
    const proposta = paraEnvio(
      { ...atual, obs: 'outra', itens: [{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }] },
      [30_000],
      () => 'op-novo',
    )
    const r = pedidoComProposta(atual, JSON.parse(JSON.stringify(proposta)))
    expect(r.itens[0].arquivos.map((a) => a.id)).toEqual(['s1-a1', 's1-a2', 's1-a3'])
    expect(r).toMatchObject({ id: 'orc1', numero: 34395, obs: 'aprovado assim', atualizadoEm: atual.atualizadoEm })
  })

  it('formato estranho: erro', () => {
    expect(() => pedidoComProposta(atual, 'x')).toThrow('Dados inválidos (proposta).')
    expect(() => pedidoComProposta(atual, { opcoes: 1 })).toThrow('Dados inválidos (proposta).')
  })
})

describe('conferirParaGuardar', () => {
  const s1 = simples('s1')
  const atual = pedido([s1])
  const comA3 = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }])
  const job = { valor: 20_000, itensDoJob: ['s1'], semCobranca: false }
  const livre = { notaEmVigor: false, recebidoEmVigor: false, pagoSemNota: false }

  it('arquivo a mais: valor novo pela conta da aprovação (de R$ 200,00 para R$ 300,00)', () => {
    expect(
      conferirParaGuardar({
        pedidoAtual: atual,
        proposta: comA3,
        total: total(comA3),
        catalogo,
        job,
        estrutura: livre,
      }),
    ).toEqual({ ok: true, valorPara: 30_000 })
  })

  it('nada mudou: recusa', () => {
    expect(
      conferirParaGuardar({
        pedidoAtual: atual,
        proposta: atual,
        total: total(atual),
        catalogo,
        job,
        estrutura: livre,
      }),
    ).toEqual({ ok: false, mensagem: MSG_PROPOSTA_SEM_MUDANCA })
  })

  it('tirar: recusa com a orientação', () => {
    const sem = pedido([{ ...s1, arquivos: [arq('s1-a1')] }])
    expect(
      conferirParaGuardar({ pedidoAtual: atual, proposta: sem, total: total(sem), catalogo, job, estrutura: livre }),
    ).toEqual({ ok: false, mensagem: MSG_TIRAR_PELO_JOB })
  })

  it('valor muda com nota, recebimento ou baixa sem nota: recusa (M13); sem cobrança, valor zero passa', () => {
    const base = { pedidoAtual: atual, proposta: comA3, total: total(comA3), catalogo, job }
    expect(conferirParaGuardar({ ...base, estrutura: { ...livre, recebidoEmVigor: true } })).toEqual({
      ok: false,
      mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
    })
    expect(conferirParaGuardar({ ...base, estrutura: { ...livre, notaEmVigor: true } })).toEqual({
      ok: false,
      mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
    })
    expect(conferirParaGuardar({ ...base, estrutura: { ...livre, pagoSemNota: true, recebidoEmVigor: true } })).toEqual(
      {
        ok: false,
        mensagem: MSG_VALOR_PAGO_SEM_NOTA,
      },
    )
    expect(
      conferirParaGuardar({
        ...base,
        job: { ...job, valor: 0, semCobranca: true },
        estrutura: { ...livre, recebidoEmVigor: true },
      }),
    ).toEqual({ ok: true, valorPara: 0 })
  })

  it('sem o cálculo: recusa', () => {
    expect(
      conferirParaGuardar({ pedidoAtual: atual, proposta: comA3, total: null, catalogo, job, estrutura: livre }),
    ).toEqual({ ok: false, mensagem: MSG_SEM_CALCULO })
  })

  // Revisão B5 (2), detalhe 2: depois de "Manter o valor" o job vale R$ 20,00 a mais que a conta do pedido.
  it('valor mantido: a diferença vai junto no valor novo e não se perde', () => {
    const r = conferirParaGuardar({
      pedidoAtual: atual,
      proposta: comA3,
      total: total(comA3),
      catalogo,
      job: { ...job, valor: 22_000, valorMantido: 2_000 },
      estrutura: livre,
    })
    expect(r).toEqual({ ok: true, valorPara: 32_000 })
    // Sem cobrança: sempre zero, com ou sem diferença.
    expect(
      conferirParaGuardar({
        pedidoAtual: atual,
        proposta: comA3,
        total: total(comA3),
        catalogo,
        job: { ...job, valor: 0, semCobranca: true, valorMantido: 2_000 },
        estrutura: livre,
      }),
    ).toEqual({ ok: true, valorPara: 0 })
  })
})

describe('valorDoPedidoAtual (Descartar mudança)', () => {
  const atual = pedido([simples('s1'), simples('s2')])
  const job = { valor: 40_000, itensDoJob: ['s1', 's2'], semCobranca: false }

  it('o valor do pedido como está gravado; sem cobrança, zero', () => {
    expect(valorDoPedidoAtual({ pedidoAtual: atual, total: total(atual), job })).toBe(40_000)
    expect(valorDoPedidoAtual({ pedidoAtual: atual, total: null, job: { ...job, semCobranca: true } })).toBe(0)
    expect(valorDoPedidoAtual({ pedidoAtual: atual, total: null, job })).toBeNull()
  })

  it('valor mantido: o descarte devolve a conta do pedido mais a diferença mantida', () => {
    expect(valorDoPedidoAtual({ pedidoAtual: atual, total: total(atual), job: { ...job, valorMantido: 2_000 } })).toBe(
      42_000,
    )
  })

  it('serviço que já saiu do pedido não conta (a cópia do job ainda o lista)', () => {
    const op = pedido([simples('s1'), simples('s2')], { comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const r = valorDoPedidoAtual({ pedidoAtual: op, total: total(op), job: { ...job, itensDoJob: ['s0', 's2'] } })
    expect(r).toBe(20_000)
  })
})

describe('faltaNaMudanca', () => {
  const regras = { catalogo, padroesCartorio: { apostila: null, reconhecimento: null } }
  const validar = (orc: OrcamentoGravavel) =>
    paraValidar(orc, { cliente: { nome: 'Agência', tipo: 'pj' }, nomeDoSolicitante: null, temJob: true })
  const s1 = simples('s1', { palavras: 500 })

  it('falta do cabeçalho do pedido (solicitante, consultor, prazo) não conta: vale a primeira dos serviços', () => {
    const semCabecalho = pedido([s1], { clienteId: 'c1', consultorId: null, prazoTipo: null, prazo: null })
    const completo = pedido([s1], {
      clienteId: 'c1',
      consultorId: 'p1',
      solicitanteNome: 'Ana',
      prazoTipo: 'data',
      prazo: '2026-12-20',
    })
    const doServico = faltaNaMudanca(validar(semCabecalho), regras)
    expect(doServico?.campo.item).toBe(0)
    expect(doServico).toEqual(faltaNaMudanca(validar(completo), regras))
  })
})

describe('serviço a mais em pedido de um serviço, respondido "Sim" (revisão C1, item 1)', () => {
  const s1 = simples('s1')
  const atual = pedido([s1], { mesmoServicoEPar: true })
  const estado = (orc: OrcamentoGravavel): EstadoDoFormulario => ({
    orc,
    clienteTexto: 'Acme',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  })
  // Cada alteração do formulário passa por aplicarNaMudanca, como na tela.
  const naTela = (orc: OrcamentoGravavel) => {
    const r = aplicarNaMudanca({ pedidoAtual: atual, orc, estrutura: estrutura(atual, []), novoId: () => 'x' })
    if (!r.ok) throw new Error(r.mensagem)
    return r.orc
  }

  it('"Não" fica, e o serviço a mais entra sem mexer no serviço aprovado', () => {
    let n = 0
    const novoId = () => `novo${++n}`
    const comNao = naTela(responderMesmoServico(estado(atual), false).estado.orc)
    expect(comNao.mesmoServicoEPar).toBe(false)
    const comJuramentada = naTela(marcarServico(estado(comNao), 'juramentada', true, { novoId }).estado.orc)
    expect(comJuramentada.itens.map((i) => i.servico)).toEqual(['simples', 'juramentada'])
    expect(comJuramentada.itens[0]).toEqual(s1)
    expect(comJuramentada.mesmoServicoEPar).toBe(false)
  })

  it('a resposta só vai para "Não": "Sim" de novo volta à do pedido; de "Não" não volta', () => {
    expect(mesmoServicoNaMudanca(true, false)).toBe(false)
    expect(mesmoServicoNaMudanca(null, false)).toBe(false)
    expect(mesmoServicoNaMudanca(true, true)).toBe(true)
    expect(mesmoServicoNaMudanca(null, true)).toBe(null)
    expect(mesmoServicoNaMudanca(false, true)).toBe(false)
    expect(mesmoServicoNaMudanca(false, null)).toBe(false)
  })
})

describe('pedeRevisaoDoValor (revisão C1, item 2)', () => {
  const s1 = simples('s1')
  const atual = pedido([s1])
  const comA3 = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }])
  const job = { valor: 20_000, semCobranca: false }

  it('arquivo a mais e o valor igual: pede para rever; valor diferente ou sem arquivo novo, não', () => {
    expect(pedeRevisaoDoValor({ pedidoAtual: atual, proposta: comA3, valorPara: 20_000, job })).toBe(true)
    expect(pedeRevisaoDoValor({ pedidoAtual: atual, proposta: comA3, valorPara: 30_000, job })).toBe(false)
    const comIdioma = pedido([{ ...s1, destinos: [...s1.destinos, dest('s1-fr', 'fr')] }])
    expect(pedeRevisaoDoValor({ pedidoAtual: atual, proposta: comIdioma, valorPara: 20_000, job })).toBe(false)
  })

  it('sem cobrança: o valor é sempre zero, não pede', () => {
    expect(
      pedeRevisaoDoValor({ pedidoAtual: atual, proposta: comA3, valorPara: 0, job: { valor: 0, semCobranca: true } }),
    ).toBe(false)
  })
})
