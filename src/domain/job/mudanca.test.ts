import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { itemComLinhas } from '@/testes/subtotal'
import { palavrasEstimadas } from '../arquivos'
import { baseDeContagem, criarCalendario, somarDiasUteis } from '../diasUteis'
import type { Moeda } from '../dinheiro'
import type { IdiomaParaEtapas, TipoEtapaParaGeracao } from '../etapas'
import { formatarDinheiro } from '../formato'
import { valorAoCliente } from '../orcamento/cotacao'
import {
  type ArquivoGravavel,
  type CotacaoGravavel,
  type DestinoGravavel,
  type ItemGravavel,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
} from '../orcamento/gravacao'
import { gruposDasOpcoes } from '../orcamento/item'
import { type ParametrosDoTotal, totalDoOrcamento } from '../orcamento/opcoes'
import { centesimosDeLaudas, multiplicarQuantidade } from '../orcamento/quantidade'
import { MSG_JOB_DESFEITO_NO_CANCELAMENTO, MSG_JOB_JA_CANCELADO, MSG_JOB_JA_LIBERADO } from './cancelamento'
import {
  type Alvo,
  AVISO_PALAVRAS_IGUAIS,
  avisoDasPalavrasIguais,
  CAMPOS_DE_PRECO_DO_PEDIDO,
  cabecalhoForaDoPreco,
  chaveDasPalavras,
  classificarRetirada,
  conferirMudanca,
  type DinheiroDoJobNaRetirada,
  diferencaDoPedido,
  type EntradaDaEstrutura,
  type EntradaDasEtapasDaMudanca,
  type EstruturaDoJob,
  type EtapaParaMudanca,
  encaixarArquivosNovos,
  estruturaDoBanco,
  estruturaDoJob,
  etapasDaMudanca,
  etapasDePrecoFechado,
  fatosFinanceirosDoJob,
  itensQuePedemPalavras,
  itensQueUsamOsArquivos,
  lerPalavrasQueFicam,
  MSG_ESTRUTURA_INVALIDA,
  MSG_FALTA_COTACAO,
  MSG_LIBERAR_COM_MUDANCA,
  MSG_LIBERAR_COM_RETIRADA_PARADA,
  MSG_MANTER_COM_PROPOSTA,
  MSG_MANTER_SEM_IMPEDIMENTO,
  MSG_MANTER_SEM_MOTIVO,
  MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO,
  MSG_OPCOES_SERVICO_A_MAIS,
  MSG_PALAVRAS_QUE_FICAM_INTEIRAS,
  MSG_PALAVRAS_QUE_FICAM_PASSAM,
  MSG_PALAVRAS_QUE_FICAM_SEM_MINIMO,
  MSG_PALAVRAS_QUE_FICAM_VAZIAS,
  MSG_PARCELAS_PASSAM,
  MSG_PERFIL_DA_MUDANCA,
  MSG_PERFIL_MANTER_VALOR,
  MSG_PROPOSTA_SEM_MUDANCA,
  MSG_PROPOSTA_TIRA,
  MSG_RETIRADA,
  MSG_SO_ARQUIVO_IDIOMA_SERVICO_PRECO,
  MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
  MSG_VALOR_PAGO_SEM_NOTA,
  type MudancaParaSituacao,
  manterValorPermitido,
  mudancaDeValorPermitida,
  type OQueSai,
  ondeEntraOArquivoNovo,
  type ParteParaMudanca,
  PERFIS_DA_MUDANCA,
  PERFIS_DA_RETIRADA_COMECADA,
  PERFIS_QUE_MANTEM_O_VALOR,
  palavrasDigitadas,
  parcelasDepoisDaMudanca,
  podeMudarOPedido,
  podeRetirar,
  recusaDaLiberacaoPorMudanca,
  recusaDoEstadoNaMudanca,
  retiradaDoPedido,
  servicoNovoDoArquivo,
  situacaoDaMudanca,
  situacaoDepoisDeDescartar,
  TEXTO_DO_AVISO_ETAPAS_NOVAS,
  TEXTO_DO_AVISO_SERVICO_RETIRADO,
  TEXTO_DO_AVISO_VALOR_MANTIDO,
  TEXTO_DO_AVISO_VALOR_MUDOU,
  TEXTO_DO_AVISO_VALOR_MUDOU_COM_ETAPAS,
  textoDaSituacao,
  textoDoAvisoDaMudanca,
  umCampoSo,
  valorNovoDoJob,
} from './mudanca'
import { MSG_VALOR_NOVO_VAZIO, MSG_VALOR_NOVO_ZERO, type ValorNovoInformado } from './valorNovoDoFornecedor'

// ---------------------------------------------------------------------------
// Montagem

const cal = criarCalendario()
const catalogo = catalogoDeTeste()
const SEGUNDA = '2026-11-30'

const idiomas: IdiomaParaEtapas[] = ['pt', 'en', 'es', 'fr', 'it', 'de', 'ja', 'zh'].map((codigo) => ({
  codigo,
  raroJuramentada: ['de', 'zh', 'ja'].includes(codigo),
  alfabetoLatino: !['zh', 'ja'].includes(codigo),
}))
const PREP = ['TRN', 'PR JUR', 'PR SIM', 'DGR', 'MM']
const tiposEtapa: TipoEtapaParaGeracao[] = [
  ...PREP,
  ...['TRD', 'REV', 'REV ORG', 'EDT', 'CONF EDT', 'LEG', 'FIN', 'CERT', 'ASS', 'RF', 'APOST', 'CDT'],
].map((codigo) => ({ codigo, preparacao: PREP.includes(codigo) }))

const arq = (id: string, palavras: number | null = null, nome = `${id}.pdf`): ArquivoGravavel => ({
  id,
  nome,
  paginas: null,
  imagens: null,
  digitalizado: null,
  palavrasWord: null,
  duracaoSegundos: null,
  selecaoPaginas: '',
  palavras,
})
const cot = (p: Partial<CotacaoGravavel> = {}): CotacaoGravavel => ({
  fornecedorId: 'f1',
  fornecedorValor: 30_000,
  fornecedorMoeda: 'BRL',
  fornecedorPrazoDu: 5,
  acrescimoPct: null,
  valorClienteManual: null,
  estimada: false,
  interpretes: [],
  ...p,
})
const dest = (id: string, idioma: string | null, cotacao: CotacaoGravavel | null = null): DestinoGravavel => ({
  id,
  idioma,
  preco: 1000,
  precoVideo: null,
  precoLegendaMinuto: null,
  sujeitoAoMinimo: false,
  cotacao,
})
const bloco = (id: string, servico: ItemGravavel['servico'], p: Partial<ItemGravavel> = {}): ItemGravavel => ({
  ...novoItemGravavel(id, servico, `${id}-d`),
  idiomaOrigem: 'en',
  ...p,
})
/** Simples inglês → espanhol, com dois arquivos. */
const simples = (id: string, p: Partial<ItemGravavel> = {}) =>
  bloco(id, 'simples', { destinos: [dest(`${id}-es`, 'es')], arquivos: [arq(`${id}-a1`), arq(`${id}-a2`)], ...p })

const pedido = (itens: ItemGravavel[], p: Partial<OrcamentoGravavel> = {}): OrcamentoGravavel => ({
  ...novoOrcamento(),
  id: 'orc1',
  numero: 34395,
  atualizadoEm: '2026-12-01T10:00:00Z',
  idsDasOpcoes: ['op1'],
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
const etapa = (
  itemId: string,
  destinoId: string | null,
  p: Partial<EtapaParaMudanca> = {},
  partes: ParteParaMudanca[] = [parte()],
): EtapaParaMudanca => ({
  itemId,
  destinoId,
  cadeia: 1,
  removida: false,
  desfeita: false,
  correcao: false,
  rodada: 1,
  partes,
  ...p,
})
const estrutura = (
  orc: OrcamentoGravavel,
  etapas: EtapaParaMudanca[],
  p: Partial<EntradaDaEstrutura> = {},
): EstruturaDoJob =>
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
    ...p,
  })
/** As etapas de um serviço simples com um destino: TRD, REV e FIN, todas com uma parte. */
const etapasDe = (item: ItemGravavel, cadeia = 1, parteDaTrd: ParteParaMudanca = parte()): EtapaParaMudanca[] => [
  etapa(item.id, item.destinos[0].id, { cadeia }, [parteDaTrd]),
  etapa(item.id, item.destinos[0].id, { cadeia }),
  etapa(item.id, item.destinos[0].id, { cadeia }),
]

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
/** Job sem nota nem recebimento: a retirada nunca é recusada pelo dinheiro. */
const semNotaNemRecebimento = { valorDoJob: 0, semCobranca: false, notaEmVigor: false, recebidoEmVigor: false }
/** Conta de teste: R$ 100,00 por arquivo de cada serviço (a conta real do formulário é injetada pela tela). */
const cemReaisPorArquivo = (orc: OrcamentoGravavel) =>
  totalDoOrcamento(
    orc.itens.map((i) => itemComLinhas(i.servico, [['servico', i.arquivos.length * 10_000]], 'BRL')),
    { ...SEM_NADA, comOpcoes: orc.comOpcoes },
  )

// ---------------------------------------------------------------------------

describe('quem pode e em que estado', () => {
  it('coordenação e comercial mudam; só a coordenação tira o começado', () => {
    expect(PERFIS_DA_MUDANCA).toEqual(['coordenacao', 'comercial'])
    expect(PERFIS_DA_RETIRADA_COMECADA).toEqual(['coordenacao'])
  })

  it('stand by não impede a mudança nem o "Cliente aprovou"', () => {
    const parado = { desfeito: false, cancelado: false, liberado: false, emStandBy: true }
    expect(recusaDoEstadoNaMudanca(parado)).toBeNull()
    expect(podeMudarOPedido({ ...parado, perfil: 'comercial' })).toBe(true)
    expect(podeMudarOPedido({ ...parado, perfil: 'financeiro' })).toBe(false)
    expect(podeMudarOPedido({ ...parado, perfil: 'executor' })).toBe(false)
  })

  it('só job ativo: desfeito, cancelado e liberado recusam com as frases do job', () => {
    const ativo = { desfeito: false, cancelado: false, liberado: false, emStandBy: false }
    expect(recusaDoEstadoNaMudanca({ ...ativo, desfeito: true })).toBe(MSG_JOB_DESFEITO_NO_CANCELAMENTO)
    expect(recusaDoEstadoNaMudanca({ ...ativo, cancelado: true })).toBe(MSG_JOB_JA_CANCELADO)
    expect(recusaDoEstadoNaMudanca({ ...ativo, liberado: true })).toBe(MSG_JOB_JA_LIBERADO)
  })

  it('liberar com mudança aguardando o cliente é recusado', () => {
    expect(recusaDaLiberacaoPorMudanca({ temProposta: true, valorRecusado: false })).toBe(MSG_LIBERAR_COM_MUDANCA)
    expect(recusaDaLiberacaoPorMudanca({ temProposta: false, valorRecusado: false })).toBe(MSG_LIBERAR_COM_MUDANCA)
    // Arquivo a mais com o valor recusado: ainda se descarta.
    expect(recusaDaLiberacaoPorMudanca({ temProposta: true, valorRecusado: true })).toBe(MSG_LIBERAR_COM_MUDANCA)
    expect(recusaDaLiberacaoPorMudanca(null)).toBeNull()
  })

  it('retirada parada por pagamento ou nota: liberar manda pedir à coordenação para manter o valor', () => {
    expect(recusaDaLiberacaoPorMudanca({ temProposta: false, valorRecusado: true })).toBe(
      MSG_LIBERAR_COM_RETIRADA_PARADA,
    )
    expect(MSG_LIBERAR_COM_RETIRADA_PARADA).toContain('peça à coordenação para manter o valor')
  })
})

describe('diferencaDoPedido', () => {
  const atual = pedido([simples('s1')])

  it('proposta igual ao pedido: nada mudou (versão, marcos e parcelas não contam)', () => {
    const proposta = { ...atual, atualizadoEm: '2026-12-02T10:00:00Z', parcelas: [{ numero: 1, valor: 100 }] }
    const d = diferencaDoPedido({ pedidoAtual: atual, proposta })
    expect(d).toMatchObject({ ok: true, vazia: true, outrasMudancas: false, itensNovos: [], arquivosAMais: 0 })
  })

  it('arquivo a mais', () => {
    const s1 = atual.itens[0]
    const proposta = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }])
    const d = diferencaDoPedido({ pedidoAtual: atual, proposta })
    expect(d).toMatchObject({
      ok: true,
      vazia: false,
      outrasMudancas: false,
      arquivosNovos: [{ itemId: 's1', id: 's1-a3' }],
      arquivosAMais: 1,
    })
  })

  it('idioma a mais', () => {
    const s1 = atual.itens[0]
    const proposta = pedido([{ ...s1, destinos: [...s1.destinos, dest('s1-fr', 'fr')] }])
    expect(diferencaDoPedido({ pedidoAtual: atual, proposta })).toMatchObject({
      ok: true,
      destinosNovos: [{ itemId: 's1', id: 's1-fr' }],
      arquivosAMais: 0,
    })
  })

  it('serviço a mais conta os arquivos dele', () => {
    const proposta = pedido([...atual.itens, simples('s2', { arquivos: [arq('s2-a1')] })])
    expect(diferencaDoPedido({ pedidoAtual: atual, proposta })).toMatchObject({
      ok: true,
      itensNovos: ['s2'],
      arquivosAMais: 1,
    })
  })

  it('versão dupla nova: as duas etapas entram como serviços novos', () => {
    const e1 = bloco('d1', 'simples', {
      idiomaOrigem: 'ja',
      destinos: [dest('d1-pt', 'pt')],
      dupla: { grupo: 'g', etapa: 1 },
    })
    const e2 = bloco('d2', 'simples', {
      idiomaOrigem: 'pt',
      destinos: [dest('d2-zh', 'zh')],
      dupla: { grupo: 'g', etapa: 2 },
    })
    const d = diferencaDoPedido({ pedidoAtual: atual, proposta: pedido([...atual.itens, e1, e2]) })
    expect(d).toMatchObject({ ok: true, itensNovos: ['d1', 'd2'] })
  })

  it('preço mudou: outra mudança, sem linha nova', () => {
    const s1 = atual.itens[0]
    const proposta = pedido([{ ...s1, destinos: [{ ...s1.destinos[0], preco: 1200 }] }])
    expect(diferencaDoPedido({ pedidoAtual: atual, proposta })).toMatchObject({
      ok: true,
      outrasMudancas: true,
      vazia: false,
    })
  })

  it('proposta que tira linha é recusada: tirar é por "Tirar do job"', () => {
    const s1 = atual.itens[0]
    const proposta = pedido([{ ...s1, arquivos: [s1.arquivos[0]] }])
    expect(diferencaDoPedido({ pedidoAtual: atual, proposta })).toEqual({
      ok: false,
      mensagem: MSG_PROPOSTA_TIRA,
      itensQueSaem: [],
      destinosQueSaem: [],
      arquivosQueSaem: [{ itemId: 's1', id: 's1-a2' }],
    })
    expect(diferencaDoPedido({ pedidoAtual: atual, proposta: pedido([]) })).toMatchObject({
      ok: false,
      itensQueSaem: ['s1'],
    })
  })

  it('pedido aprovado com opções: serviço a mais é recusado (provisório)', () => {
    const comOpcoes = pedido([simples('s1'), simples('s2')], { comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const proposta = { ...comOpcoes, itens: [...comOpcoes.itens, simples('s3')] }
    expect(diferencaDoPedido({ pedidoAtual: comOpcoes, proposta })).toMatchObject({
      ok: false,
      mensagem: MSG_OPCOES_SERVICO_A_MAIS,
    })
  })
})

describe('conferirMudanca (Guardar mudança e "Cliente aprovou")', () => {
  let n = 0
  const novoId = () => `novo${++n}`
  const juramentada = bloco('j', 'juramentada', {
    destinos: [dest('j-pt', 'pt', cot({ fornecedorValor: 30_000 }))],
    idiomaOrigem: 'de',
    arquivos: [arq('j-a1'), arq('j-a2')],
  })
  const atual = pedido([juramentada])

  it('arquivo a mais que vira serviço à parte com tradutor de fora: recusa até a cotação ser informada', () => {
    n = 0
    const proposta = pedido([{ ...juramentada, arquivos: [...juramentada.arquivos, arq('j-a3')] }])
    const comecado = estrutura(atual, [etapa('j', 'j-pt', {}, [parte({ iniciada: true })])])
    const r = encaixarArquivosNovos({ pedidoAtual: atual, proposta, estrutura: comecado, novoId })
    if (!r.ok) throw new Error(r.mensagem)
    expect(conferirMudanca({ pedidoAtual: atual, proposta: r.pedido, catalogo })).toEqual({
      ok: false,
      mensagem: MSG_FALTA_COTACAO,
    })
    const informada: OrcamentoGravavel = {
      ...r.pedido,
      itens: r.pedido.itens.map((it, k) =>
        k === 1
          ? { ...it, destinos: it.destinos.map((d) => ({ ...d, cotacao: cot({ fornecedorValor: 12_000 }) })) }
          : it,
      ),
    }
    expect(conferirMudanca({ pedidoAtual: atual, proposta: informada, catalogo })).toMatchObject({
      ok: true,
      itensNovos: [informada.itens[1].id],
    })
  })

  it('idioma novo de fornecedor sem valor também recusa; idioma interno não precisa de cotação', () => {
    const s1 = simples('s1')
    const base = pedido([s1])
    const comDe = pedido([{ ...s1, destinos: [...s1.destinos, dest('s1-de', 'de', cot({ fornecedorValor: null }))] }])
    expect(conferirMudanca({ pedidoAtual: base, proposta: comDe, catalogo })).toEqual({
      ok: false,
      mensagem: MSG_FALTA_COTACAO,
    })
    const comEs = pedido([{ ...s1, destinos: [...s1.destinos, dest('s1-es', 'es')] }])
    expect(conferirMudanca({ pedidoAtual: base, proposta: comEs, catalogo })).toMatchObject({ ok: true })
    // Inglês → francês é caso a caso (T-167): também pede o valor.
    const comFr = pedido([{ ...s1, destinos: [...s1.destinos, dest('s1-fr', 'fr')] }])
    expect(conferirMudanca({ pedidoAtual: base, proposta: comFr, catalogo })).toEqual({
      ok: false,
      mensagem: MSG_FALTA_COTACAO,
    })
  })

  it('nada mudou ou proposta que tira: recusa com a frase', () => {
    expect(conferirMudanca({ pedidoAtual: atual, proposta: atual, catalogo })).toEqual({
      ok: false,
      mensagem: MSG_PROPOSTA_SEM_MUDANCA,
    })
    expect(conferirMudanca({ pedidoAtual: atual, proposta: pedido([]), catalogo })).toEqual({
      ok: false,
      mensagem: MSG_PROPOSTA_TIRA,
    })
  })
})

describe('estrutura do job', () => {
  it('maior cadeia conta etapas removidas; o serviço fora do job (outra opção) não entra', () => {
    const orc = pedido([simples('s1'), simples('s2')])
    const e = estruturaDoJob({
      pedido: orc,
      itensDoJob: ['s1'],
      etapas: [...etapasDe(orc.itens[0]), etapa('s1', 's1-es', { cadeia: 4, removida: true })],
      tjsAtivos: [],
      destinosComCusto: [],
      notaEmVigor: false,
      recebidoEmVigor: false,
      realizado: false,
      itensComEventoRealizado: [],
    })
    expect(e.maiorCadeia).toBe(4)
    expect(e.itens.map((i) => i.id)).toEqual(['s1'])
    expect(e.itens[0]).toMatchObject({ temEtapaViva: true, cadeia: 1, comecado: false })
  })

  it('os seguintes "mesmo arquivo" e a outra etapa da dupla usam os arquivos do primeiro', () => {
    const itens = [
      bloco('r', 'revisao', { arquivos: [arq('r-a1')] }),
      bloco('t', 'simples', { mesmoArquivoAnterior: true }),
      bloco('x', 'simples'),
    ]
    expect(itensQueUsamOsArquivos(itens, 'r')).toEqual(['r', 't'])
    const e1 = bloco('d1', 'simples', { dupla: { grupo: 'g', etapa: 1 }, arquivos: [arq('d1-a1')] })
    const filho = bloco('f', 'simples', { origemExtraDe: 'd1' })
    const e2 = bloco('d2', 'simples', { dupla: { grupo: 'g', etapa: 2 } })
    // T-196: o "+ idioma" também usa os arquivos do principal, e o "mesmo arquivo" depois dele também.
    expect(itensQueUsamOsArquivos([e1, filho, e2], 'd1')).toEqual(['d1', 'f', 'd2'])
    const rev = bloco('r2', 'revisao', { mesmoArquivoAnterior: true })
    expect(itensQueUsamOsArquivos([e1, filho, e2, rev, bloco('x', 'simples')], 'd1')).toEqual(['d1', 'f', 'd2', 'r2'])
    expect(itensQueUsamOsArquivos([bloco('x', 'simples'), e1, filho, e2], 'x')).toEqual(['x'])
  })
})

describe('ondeEntraOArquivoNovo', () => {
  const orc = pedido([simples('s1')])
  const s1 = orc.itens[0]
  const onde = (etapas: EtapaParaMudanca[]) =>
    ondeEntraOArquivoNovo({ pedido: orc, itemId: 's1', estrutura: estrutura(orc, etapas) })

  it('ninguém começou: no mesmo serviço', () => {
    expect(onde(etapasDe(s1))).toBe('no_servico')
  })

  it('parte iniciada, concluída, com palavras contadas ou palavras por arquivo: serviço novo', () => {
    expect(onde(etapasDe(s1, 1, parte({ iniciada: true })))).toBe('servico_novo')
    expect(onde(etapasDe(s1, 1, parte({ iniciada: true, concluida: true })))).toBe('servico_novo')
    expect(onde(etapasDe(s1, 1, parte({ comRegistro: true })))).toBe('servico_novo')
  })

  it('etapa dividida por arquivo, sem início: serviço novo', () => {
    const dividida = etapa('s1', 's1-es', {}, [parte({ arquivoIds: ['s1-a1'] }), parte({ arquivoIds: ['s1-a2'] })])
    expect(onde([dividida])).toBe('servico_novo')
  })

  it('trabalho em etapa removida não conta', () => {
    expect(onde([etapa('s1', 's1-es', { removida: true }, [parte({ iniciada: true })])])).toBe('no_servico')
  })

  it('o serviço seguinte "mesmo arquivo" já começou: serviço novo', () => {
    const r = bloco('r', 'revisao', { arquivos: [arq('r-a1')] })
    const t = bloco('t', 'simples', { mesmoArquivoAnterior: true, destinos: [dest('t-es', 'es')] })
    const o = pedido([r, t])
    const e = estrutura(o, [etapa('r', 'r-d'), etapa('t', 't-es', { cadeia: 1 }, [parte({ iniciada: true })])])
    expect(ondeEntraOArquivoNovo({ pedido: o, itemId: 'r', estrutura: e })).toBe('servico_novo')
  })
})

describe('serviço novo do arquivo a mais', () => {
  let n = 0
  const novoId = () => `novo${++n}`

  it('cópia do serviço só com o arquivo novo: preço, fornecedor da cotação e entrega copiados, ids novos', () => {
    n = 0
    const s1 = simples('s1', {
      destinos: [dest('s1-de', 'de', cot())],
      entrega: 'fisico',
      mesmoArquivoAnterior: false,
      palavras: 3000,
    })
    const [novo] = servicoNovoDoArquivo(pedido([s1]), 's1', [arq('s1-a3', 800)], novoId)
    expect(novo.id).not.toBe('s1')
    expect(novo.arquivos.map((a) => a.id)).toEqual(['s1-a3'])
    expect(novo.destinos[0]).toMatchObject({
      idioma: 'de',
      preco: 1000,
      cotacao: { fornecedorId: 'f1', fornecedorMoeda: 'BRL', fornecedorPrazoDu: 5 },
    })
    expect(novo.destinos[0].id).not.toBe('s1-de')
    expect(novo).toMatchObject({ entrega: 'fisico', mesmoArquivoAnterior: false, palavras: 800, origemExtraDe: null })
  })

  it('a cotação do serviço novo não repete o valor do idioma inteiro (cobrança e custo dobrados, M20)', () => {
    n = 0
    const origem = cot({ fornecedorValor: 30_000, valorClienteManual: 45_000 })
    const s1 = simples('s1', { destinos: [dest('s1-de', 'de', origem)] })
    const [novo] = servicoNovoDoArquivo(pedido([s1]), 's1', [arq('s1-a3')], novoId)
    expect(novo.destinos[0].cotacao).toMatchObject({ fornecedorValor: null, valorClienteManual: null })
    const interpretacao = bloco('i', 'interpretacao', {
      destinos: [
        dest('i-pt', 'pt', cot({ fornecedorValor: null, interpretes: [{ id: 'p1', pessoaId: 'x', valor: 9_000 }] })),
      ],
      arquivos: [arq('i-a1')],
    })
    const [copia] = servicoNovoDoArquivo(pedido([interpretacao]), 'i', [arq('i-a2')], novoId)
    expect(copia.destinos[0].cotacao?.interpretes).toEqual([{ id: expect.any(String), pessoaId: 'x', valor: null }])
  })

  it('versão dupla: as duas etapas são copiadas num grupo novo', () => {
    n = 0
    const e1 = bloco('d1', 'simples', { idiomaOrigem: 'ja', dupla: { grupo: 'g', etapa: 1 }, arquivos: [arq('d1-a1')] })
    const e2 = bloco('d2', 'simples', { idiomaOrigem: 'pt', dupla: { grupo: 'g', etapa: 2 } })
    const copia = servicoNovoDoArquivo(pedido([e1, e2]), 'd1', [arq('d1-a2')], novoId)
    expect(copia).toHaveLength(2)
    expect(copia[0].dupla).toEqual({ grupo: copia[1].dupla?.grupo, etapa: 1 })
    expect(copia[0].dupla?.grupo).not.toBe('g')
    expect(copia[0].arquivos.map((a) => a.id)).toEqual(['d1-a2'])
    expect(copia[1].arquivos).toEqual([])
  })

  it('encaixar: em serviço começado, o arquivo novo sai dele e vira serviço novo no fim', () => {
    n = 0
    const atual = pedido([simples('s1')])
    const s1 = atual.itens[0]
    const proposta = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }])
    const comecado = estrutura(atual, etapasDe(s1, 1, parte({ iniciada: true })))
    const r = encaixarArquivosNovos({ pedidoAtual: atual, proposta, estrutura: comecado, novoId })
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens.map((i) => i.arquivos.map((a) => a.id))).toEqual([['s1-a1', 's1-a2'], ['s1-a3']])

    const livre = estrutura(atual, etapasDe(s1))
    expect(encaixarArquivosNovos({ pedidoAtual: atual, proposta, estrutura: livre, novoId })).toEqual({
      ok: true,
      pedido: proposta,
    })
  })

  it('pedido com opções: arquivo a mais em serviço começado é recusado (viraria opção fora do valor do job)', () => {
    n = 0
    const atual = pedido([simples('s1'), simples('s2')], { comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const s1 = atual.itens[0]
    const proposta = { ...atual, itens: [{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }, atual.itens[1]] }
    const job = (etapas: EtapaParaMudanca[]) =>
      estruturaDoJob({
        pedido: atual,
        itensDoJob: ['s1'],
        etapas,
        tjsAtivos: [],
        destinosComCusto: [],
        notaEmVigor: false,
        recebidoEmVigor: false,
        realizado: false,
        itensComEventoRealizado: [],
      })
    expect(
      encaixarArquivosNovos({
        pedidoAtual: atual,
        proposta,
        estrutura: job(etapasDe(s1, 1, parte({ iniciada: true }))),
        novoId,
      }),
    ).toEqual({ ok: false, mensagem: MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO })
    // Ninguém começou: o arquivo entra no próprio serviço da opção do job.
    expect(encaixarArquivosNovos({ pedidoAtual: atual, proposta, estrutura: job(etapasDe(s1)), novoId })).toEqual({
      ok: true,
      pedido: proposta,
    })
  })

  it('pedido com opções: vídeo a mais em serviço que ninguém começou também precisa de serviço à parte: recusa', () => {
    n = 0
    const atual = pedido([simples('s1'), simples('s2')], { comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const s1 = atual.itens[0]
    const proposta = {
      ...atual,
      itens: [{ ...s1, arquivos: [...s1.arquivos, arq('v', null, 'v.mp4')] }, atual.itens[1]],
    }
    const e = estruturaDoJob({
      pedido: atual,
      itensDoJob: ['s1'],
      etapas: etapasDe(s1),
      tjsAtivos: [],
      destinosComCusto: [],
      notaEmVigor: false,
      recebidoEmVigor: false,
      realizado: false,
      itensComEventoRealizado: [],
    })
    const r = encaixarArquivosNovos({ pedidoAtual: atual, proposta, estrutura: e, novoId })
    expect(r).toEqual({ ok: false, mensagem: MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO })
    expect(MSG_OPCOES_ARQUIVO_EM_SERVICO_NOVO).not.toContain('já começado')
  })

  it('vídeo a mais em serviço só de PDF, mesmo sem ninguém ter começado: serviço novo (falta a transcrição)', () => {
    n = 0
    const atual = pedido([simples('s1')])
    const s1 = atual.itens[0]
    const e = estrutura(atual, etapasDe(s1))
    const video = arq('s1-v', null, 'entrevista.mp4')
    expect(ondeEntraOArquivoNovo({ pedido: atual, itemId: 's1', estrutura: e, arquivosNovos: [video] })).toBe(
      'servico_novo',
    )
    expect(ondeEntraOArquivoNovo({ pedido: atual, itemId: 's1', estrutura: e, arquivosNovos: [arq('s1-a3')] })).toBe(
      'no_servico',
    )
    const proposta = pedido([{ ...s1, arquivos: [...s1.arquivos, video] }])
    const r = encaixarArquivosNovos({ pedidoAtual: atual, proposta, estrutura: e, novoId })
    expect(r.ok && r.pedido.itens.map((i) => i.arquivos.map((a) => a.id))).toEqual([['s1-a1', 's1-a2'], ['s1-v']])
  })

  it('encaixar com valor por arquivo: as palavras do serviço voltam à soma dos arquivos que ficam', () => {
    n = 0
    const s1 = simples('s1', { arquivos: [arq('s1-a1', 100), arq('s1-a2', 200)], palavras: 300 })
    const atual = pedido([s1], { valorPorArquivo: true })
    const proposta = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3', 50)], palavras: 350 }], {
      valorPorArquivo: true,
    })
    const r = encaixarArquivosNovos({
      pedidoAtual: atual,
      proposta,
      estrutura: estrutura(atual, etapasDe(s1, 1, parte({ iniciada: true }))),
      novoId,
    })
    expect(r.ok && r.pedido.itens.map((i) => i.palavras)).toEqual([300, 50])
  })
})

describe('etapasDaMudanca', () => {
  const entrada = (
    pedidoAtual: OrcamentoGravavel,
    pedidoNovo: OrcamentoGravavel,
    etapas: EtapaParaMudanca[],
    p: Partial<EntradaDasEtapasDaMudanca> = {},
  ): EntradaDasEtapasDaMudanca => ({
    pedidoAtual,
    pedidoNovo,
    estrutura: estrutura(pedidoAtual, etapas),
    idiomas,
    tiposEtapa,
    catalogo,
    fornecedoresAtivos: new Set(['f1']),
    dataAprovacao: SEGUNDA,
    cal,
    ...p,
  })
  const atual = pedido([simples('s1')])
  const etapasAtuais = [...etapasDe(atual.itens[0], 1), etapa('s1', 's1-es', { cadeia: 2, correcao: true })]
  const resumo = (xs: ReturnType<typeof etapasDaMudanca>) =>
    xs.map((x) => `${x.item_id}:${x.destino_id}:${x.etapa_cod}:${x.cadeia}`)

  it('nada novo: nenhuma etapa (nunca por cima do que existe, bug 7)', () => {
    expect(etapasDaMudanca(entrada(atual, atual, etapasAtuais))).toEqual([])
  })

  it('serviço novo: as etapas de sempre, cadeia depois da maior do job, no fim', () => {
    const novo = pedido([...atual.itens, simples('s2')])
    const r = etapasDaMudanca(entrada(atual, novo, etapasAtuais))
    expect(resumo(r)).toEqual(['s2:s2-es:TRD:3', 's2:s2-es:REV:3', 's2:s2-es:FIN:3'])
    expect(r.every((x) => x.depois_do_item_id === null && x.executor_id === null && x.prazo === null)).toBe(true)
  })

  it('idioma novo num serviço com etapas: sem a preparação, na cadeia do serviço, depois dele', () => {
    const comDgr = simples('s1', { formatacao: 'diagramacao' })
    const antes = pedido([comDgr])
    const depois = pedido([{ ...comDgr, destinos: [...comDgr.destinos, dest('s1-fr', 'fr')] }])
    const etapas = [etapa('s1', null), ...etapasDe(comDgr)]
    const r = etapasDaMudanca(entrada(antes, depois, etapas))
    expect(resumo(r)).toEqual(['s1:s1-fr:TRD:1', 's1:s1-fr:REV:1', 's1:s1-fr:FIN:1'])
    expect(r.every((x) => x.depois_do_item_id === 's1')).toBe(true)
  })

  it('serviço sem par (revisão): idioma a mais não gera etapa, como na aprovação', () => {
    const rev = bloco('r', 'revisao', { destinos: [dest('r-en', 'en')] })
    const antes = pedido([rev])
    const depois = pedido([{ ...rev, destinos: [...rev.destinos, dest('r-es', 'es')] }])
    expect(etapasDaMudanca(entrada(antes, depois, [etapa('r', 'r-en'), etapa('r', 'r-en')]))).toEqual([])
  })

  it('juramentada nova com reconhecimento, apostila e CDT', () => {
    const jur = bloco('j', 'juramentada', {
      destinos: [dest('j-pt', 'pt')],
      extras: {
        cdt: { valorTotal: 1000, diasUteis: 2 },
        apostila: { valorUnitario: 1000, acrescimoPct: null, diasUteis: 2 },
        reconhecimento: { valorUnitario: 1000, acrescimoPct: null, diasUteis: 1 },
        etiqueta: false,
        taxaServico: null,
        envio: null,
      },
    })
    const r = etapasDaMudanca(entrada(atual, pedido([...atual.itens, jur]), etapasAtuais))
    expect(r.map((x) => x.etapa_cod)).toEqual(['PR JUR', 'TRD', 'REV', 'FIN', 'ASS', 'RF', 'APOST', 'CDT'])
    expect(r[0].destino_id).toBeNull()
  })

  it('certificada nova: TRD, REV e CERT, sem FIN', () => {
    const cert = bloco('c', 'certificada', { destinos: [dest('c-pt', 'pt')] })
    const r = etapasDaMudanca(entrada(atual, pedido([...atual.itens, cert]), etapasAtuais))
    expect(r.map((x) => x.etapa_cod)).toEqual(['TRD', 'REV', 'CERT'])
  })

  it('interpretação e apostilamento novos: nenhuma etapa', () => {
    const interp = bloco('i', 'interpretacao', { destinos: [dest('i-pt', 'pt')] })
    const apost = bloco('a', 'apostilamento', { idiomaOrigem: null })
    expect(etapasDaMudanca(entrada(atual, pedido([...atual.itens, interp, apost]), etapasAtuais))).toEqual([])
  })

  it('fornecedor da cotação: ativo vira executor da TRD com o prazo dele; desativado, só o prazo', () => {
    const cotado = simples('s2', { destinos: [dest('s2-de', 'de', cot({ fornecedorPrazoDu: 3 }))] })
    const novo = pedido([...atual.itens, cotado])
    const prazo = somarDiasUteis(baseDeContagem(SEGUNDA, cal), 3, cal)
    const ativo = etapasDaMudanca(entrada(atual, novo, etapasAtuais))
    expect(ativo[0]).toMatchObject({ etapa_cod: 'TRD', executor_id: 'f1', prazo })
    expect(ativo[1]).toMatchObject({ etapa_cod: 'REV', executor_id: null, prazo: null })
    const desativado = etapasDaMudanca(entrada(atual, novo, etapasAtuais, { fornecedoresAtivos: new Set() }))
    expect(desativado[0]).toMatchObject({ executor_id: null, prazo })
  })

  it('dias úteis com feriado: o prazo da cotação pula o feriado; nada do que já existe ganha prazo novo', () => {
    const comFeriado = criarCalendario([{ data: '2026-12-01', nome: 'Feriado de teste' }])
    const cotado = simples('s2', { destinos: [dest('s2-de', 'de', cot({ fornecedorPrazoDu: 1 }))] })
    const r = etapasDaMudanca(entrada(atual, pedido([...atual.itens, cotado]), etapasAtuais, { cal: comFeriado }))
    expect(r[0].prazo).toBe('2026-12-02')
    expect(r.every((x) => x.item_id === 's2')).toBe(true)
  })

  it('versão dupla nova: as duas etapas na mesma cadeia nova', () => {
    const e1 = bloco('d1', 'simples', {
      idiomaOrigem: 'ja',
      destinos: [dest('d1-pt', 'pt')],
      dupla: { grupo: 'g', etapa: 1 },
    })
    const e2 = bloco('d2', 'simples', {
      idiomaOrigem: 'pt',
      destinos: [dest('d2-zh', 'zh')],
      dupla: { grupo: 'g', etapa: 2 },
    })
    const r = etapasDaMudanca(entrada(atual, pedido([...atual.itens, e1, e2]), etapasAtuais))
    expect(new Set(r.map((x) => x.cadeia))).toEqual(new Set([3]))
    expect(new Set(r.map((x) => x.item_id))).toEqual(new Set(['d1', 'd2']))
  })
})

describe('classificarRetirada e podeRetirar', () => {
  const orc = pedido([simples('s1'), simples('s2')])
  const [s1, s2] = orc.itens
  const classificar = (alvos: Alvo[], etapas: EtapaParaMudanca[], p: Partial<EntradaDaEstrutura> = {}, o = orc) =>
    classificarRetirada({ alvos, pedido: o, estrutura: estrutura(o, etapas, p) })
  const tirarS1 = (etapas: EtapaParaMudanca[], p: Partial<EntradaDaEstrutura> = {}) =>
    classificar([{ alvo: 'item', id: 's1' }], [...etapas, ...etapasDe(s2, 2)], p)

  it('livre: coordenação e comercial tiram, sem motivo', () => {
    const c = tirarS1(etapasDe(s1))
    expect(c).toMatchObject({ classe: 'livre', motivo: null, sai: { itens: ['s1'] } })
    expect(podeRetirar({ perfil: 'comercial', classificacao: c, motivo: '' })).toEqual({ ok: true, motivo: null })
    expect(podeRetirar({ perfil: 'coordenacao', classificacao: c, motivo: null })).toEqual({ ok: true, motivo: null })
  })

  it('começado: o comercial pede à coordenação; a coordenação tira com motivo', () => {
    const c = tirarS1(etapasDe(s1, 1, parte({ iniciada: true })))
    expect(c.classe).toBe('comecada')
    expect(podeRetirar({ perfil: 'comercial', classificacao: c, motivo: 'cliente desistiu' })).toEqual({
      ok: false,
      mensagem: MSG_RETIRADA.comercialComecado,
    })
    expect(podeRetirar({ perfil: 'coordenacao', classificacao: c, motivo: '  ' })).toEqual({
      ok: false,
      mensagem: MSG_RETIRADA.motivo,
    })
    expect(podeRetirar({ perfil: 'coordenacao', classificacao: c, motivo: ' cliente desistiu ' })).toEqual({
      ok: true,
      motivo: 'cliente desistiu',
    })
  })

  it('financeiro e executor nunca tiram', () => {
    const c = tirarS1(etapasDe(s1))
    for (const perfil of ['financeiro', 'executor'] as const) {
      expect(podeRetirar({ perfil, classificacao: c, motivo: 'x' })).toEqual({
        ok: false,
        mensagem: MSG_PERFIL_DA_MUDANCA,
      })
    }
  })

  it('palavras contadas, evento ou parcial também contam como começado', () => {
    expect(tirarS1(etapasDe(s1, 1, parte({ comRegistro: true }))).classe).toBe('comecada')
  })

  it('concluído: bloqueado até a resposta da Fernanda (pergunta 4)', () => {
    const c = tirarS1(etapasDe(s1, 1, parte({ iniciada: true, concluida: true })))
    expect(c).toMatchObject({ classe: 'bloqueada', motivo: MSG_RETIRADA.concluido })
    expect(podeRetirar({ perfil: 'coordenacao', classificacao: c, motivo: 'x' })).toEqual({
      ok: false,
      mensagem: MSG_RETIRADA.concluido,
    })
  })

  it('custo pago, custo do destino e TJ ativo bloqueiam', () => {
    expect(tirarS1(etapasDe(s1, 1, parte({ custoPago: true }))).motivo).toBe(MSG_RETIRADA.custoPago)
    expect(tirarS1(etapasDe(s1), { destinosComCusto: ['s1-es'] }).motivo).toBe(MSG_RETIRADA.custoRegistrado)
    expect(tirarS1(etapasDe(s1), { tjsAtivos: [{ itemId: 's1', destinoId: 's1-es' }] }).motivo).toBe(MSG_RETIRADA.tj)
  })

  it('TJ ativo no serviço bloqueia tirar arquivo dele (a posição dos TJs mudaria)', () => {
    const c = classificar([{ alvo: 'arquivo', id: 's1-a1' }], etapasDe(s1), {
      tjsAtivos: [{ itemId: 's1', destinoId: 's1-es' }],
    })
    expect(c.motivo).toBe(MSG_RETIRADA.tj)
  })

  it('arquivo único de uma parte dividida por arquivo: bloqueado; o outro arquivo segue a parte dele', () => {
    const tres = simples('s1', { arquivos: [arq('a1'), arq('a2'), arq('a3')] })
    const o = pedido([tres, s2])
    const dividida = etapa('s1', 's1-es', {}, [
      parte({ arquivoIds: ['a1', 'a2'], iniciada: true }),
      parte({ arquivoIds: ['a3'] }),
    ])
    const tirar = (id: string) => classificar([{ alvo: 'arquivo', id }], [dividida], {}, o)
    expect(tirar('a3')).toMatchObject({ classe: 'bloqueada', motivo: MSG_RETIRADA.unicoDaParte })
    expect(tirar('a1')).toMatchObject({ classe: 'comecada', sai: { arquivos: [{ itemId: 's1', id: 'a1' }] } })
    const livre = etapa('s1', 's1-es', {}, [parte({ arquivoIds: ['a1', 'a2'] }), parte({ arquivoIds: ['a3', 'a1'] })])
    expect(classificar([{ alvo: 'arquivo', id: 'a2' }], [livre], {}, o).classe).toBe('livre')
  })

  it('último serviço do job: para tirar tudo, cancele o job (inclusive pelo arquivo único)', () => {
    const so = pedido([simples('s1', { arquivos: [arq('a1')] })])
    expect(classificar([{ alvo: 'item', id: 's1' }], [], {}, so).motivo).toBe(MSG_RETIRADA.ultimo)
    expect(classificar([{ alvo: 'arquivo', id: 'a1' }], [], {}, so).motivo).toBe(MSG_RETIRADA.ultimo)
    expect(
      classificar(
        [
          { alvo: 'item', id: 's1' },
          { alvo: 'item', id: 's2' },
        ],
        [],
      ).motivo,
    ).toBe(MSG_RETIRADA.ultimo)
  })

  it('etapa removida, desfeita, de correção ou de rodada seguinte não conta como trabalho', () => {
    const iniciada = [parte({ iniciada: true })]
    for (const p of [{ removida: true }, { desfeita: true }, { correcao: true }, { rodada: 2 }]) {
      expect(tirarS1([...etapasDe(s1), etapa('s1', 's1-es', p, iniciada)]).classe).toBe('livre')
    }
  })

  it('clique repetido: o que já saiu do pedido dá a frase, sem nada a tirar', () => {
    expect(classificar([{ alvo: 'arquivo', id: 'sumiu' }], [])).toEqual({
      classe: 'bloqueada',
      motivo: MSG_RETIRADA.arquivoJaSaiu,
      sai: null,
    })
    expect(classificar([{ alvo: 'destino', id: 'sumiu' }], []).motivo).toBe(MSG_RETIRADA.idiomaJaSaiu)
    expect(classificar([{ alvo: 'item', id: 'sumiu' }], []).motivo).toBe(MSG_RETIRADA.servicoJaSaiu)
  })

  it('arquivo com entrega parcial numa etapa viva: bloqueado, com a frase do banco (revisão B1)', () => {
    const tres = simples('s1', { arquivos: [arq('a1'), arq('a2'), arq('a3')] })
    const o = pedido([tres, s2])
    // A TRD viva: parte 1 cobre todos, parte 2 é a parcial do a2 (que também a torna "começada").
    const trd = etapa('s1', 's1-es', {}, [parte(), parte({ comRegistro: true, parcialArquivoId: 'a2' })])
    const tirar = (id: string, etapas = [trd]) => classificar([{ alvo: 'arquivo', id }], etapas, {}, o)
    expect(tirar('a2')).toMatchObject({ classe: 'bloqueada', motivo: MSG_RETIRADA.parcial })
    expect(tirar('a1').classe).toBe('comecada')
    // A mesma parcial numa etapa removida não segura o arquivo.
    expect(tirar('a2', [{ ...trd, removida: true }]).classe).toBe('livre')
    expect(estrutura(o, [trd]).itens[0].arquivos.map((a) => a.temParcialViva)).toEqual([false, true, false])
  })

  it('serviço de outra opção (fora do job) não sai por aqui', () => {
    const e = estruturaDoJob({
      pedido: orc,
      itensDoJob: ['s1'],
      etapas: etapasDe(s1),
      tjsAtivos: [],
      destinosComCusto: [],
      notaEmVigor: false,
      recebidoEmVigor: false,
      realizado: false,
      itensComEventoRealizado: [],
    })
    expect(classificarRetirada({ alvos: [{ alvo: 'item', id: 's2' }], pedido: orc, estrutura: e }).motivo).toBe(
      MSG_RETIRADA.foraDoJob,
    )
  })

  it('versão dupla e "+ idioma" saem junto com o principal; trabalho na etapa 2 conta', () => {
    const e1 = bloco('d1', 'simples', {
      idiomaOrigem: 'ja',
      destinos: [dest('d1-pt', 'pt')],
      dupla: { grupo: 'g', etapa: 1 },
    })
    const filho = bloco('f', 'simples', { idiomaOrigem: 'zh', destinos: [dest('f-pt', 'pt')], origemExtraDe: 'd1' })
    const e2 = bloco('d2', 'simples', {
      idiomaOrigem: 'pt',
      destinos: [dest('d2-es', 'es')],
      dupla: { grupo: 'g', etapa: 2 },
    })
    const o = pedido([s1, e1, filho, e2])
    const livre = classificar([{ alvo: 'item', id: 'd2' }], [], {}, o)
    expect(livre).toMatchObject({ classe: 'livre', sai: { itens: ['d1', 'f', 'd2'] } })
    const comecado = classificar(
      [{ alvo: 'item', id: 'd1' }],
      [etapa('d2', 'd2-es', {}, [parte({ iniciada: true })])],
      {},
      o,
    )
    expect(comecado.classe).toBe('comecada')
  })

  it('idioma que sai do principal sai também do "+ idioma" de origem', () => {
    const p = simples('p', { destinos: [dest('p-es', 'es'), dest('p-fr', 'fr')] })
    const f = bloco('f', 'simples', {
      idiomaOrigem: 'it',
      destinos: [dest('f-es', 'es'), dest('f-fr', 'fr')],
      origemExtraDe: 'p',
    })
    const o = pedido([p, f])
    const c = classificar([{ alvo: 'destino', id: 'p-fr' }], [], {}, o)
    expect(c.sai?.destinos).toEqual([
      { itemId: 'p', id: 'p-fr' },
      { itemId: 'f', id: 'f-fr' },
    ])
    // Idioma único do serviço = tirar o serviço.
    const um = pedido([simples('s1'), s2])
    expect(classificar([{ alvo: 'destino', id: 's1-es' }], [], {}, um).sai?.itens).toEqual(['s1'])
  })

  it('tirar idioma olha só as etapas daquele idioma', () => {
    const p = simples('p', { destinos: [dest('p-es', 'es'), dest('p-fr', 'fr')] })
    const o = pedido([p])
    const etapas = [etapa('p', 'p-es', {}, [parte({ iniciada: true })]), etapa('p', 'p-fr')]
    expect(classificar([{ alvo: 'destino', id: 'p-fr' }], etapas, {}, o).classe).toBe('livre')
    expect(classificar([{ alvo: 'destino', id: 'p-es' }], etapas, {}, o).classe).toBe('comecada')
  })
})

describe('realizado e evento já acontecido (revisão B4, item 2)', () => {
  const interp = bloco('i', 'interpretacao', { destinos: [dest('i-pt', 'pt')], arquivos: [] })
  const orc = pedido([simples('s1'), interp])
  const tirar = (p: Partial<EntradaDaEstrutura>) =>
    classificarRetirada({ alvos: [{ alvo: 'item', id: 'i' }], pedido: orc, estrutura: estrutura(orc, [], p) })

  it('serviço sem etapa sai livre enquanto nada aconteceu', () => {
    expect(tirar({}).classe).toBe('livre')
  })

  it('job marcado "Realizado": tudo conta como concluído, também o serviço sem etapa', () => {
    expect(tirar({ realizado: true })).toMatchObject({ classe: 'bloqueada', motivo: MSG_RETIRADA.concluido })
    const e = estrutura(orc, [], { realizado: true })
    expect([e.itens[0].concluido, e.itens[1].destinos[0].concluido, e.itens[0].arquivos[0].concluido]).toEqual([
      true,
      true,
      true,
    ])
  })

  it('evento já acontecido: o serviço conta como concluído', () => {
    expect(tirar({ itensComEventoRealizado: ['i'] })).toMatchObject({
      classe: 'bloqueada',
      motivo: MSG_RETIRADA.concluido,
    })
    expect(tirar({ itensComEventoRealizado: ['s1'] }).classe).toBe('livre')
  })
})

describe('retiradaDoPedido', () => {
  const ids = (o: OrcamentoGravavel) => o.itens.map((i) => i.id)

  it('tira o arquivo e recalcula o total pela conta do formulário', () => {
    const orc = pedido([simples('s1'), simples('s2')])
    const r = retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'arquivo', id: 's1-a2' }],
      itensDoJob: ids(orc),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0].arquivos.map((a) => a.id)).toEqual(['s1-a1'])
    expect(r.total.total).toBe(30_000)
    expect(r.totaisPorOpcao).toEqual([30_000])
    expect(orc.itens[0].arquivos).toHaveLength(2)
  })

  // Revisão B4, item 1: a quantidade cobra taxa por arquivo, apostila, reconhecimento e cobrança por documento.
  const porQuantidade = (orc: OrcamentoGravavel) =>
    totalDoOrcamento(
      orc.itens.map((i) => itemComLinhas(i.servico, [['servico', (i.quantidadeArquivos ?? 0) * 10_000]], 'BRL')),
      SEM_NADA,
    )
  const tirarDe = (orc: OrcamentoGravavel, alvos: Alvo[], calcularTotal = porQuantidade) =>
    retiradaDoPedido({
      pedido: orc,
      alvos,
      itensDoJob: ids(orc),
      catalogo,
      calcularTotal,
      dinheiro: semNotaNemRecebimento,
    })

  it('a quantidade de arquivos passa a ser a dos que ficam, e o valor novo deixa de cobrar o que saiu', () => {
    const jur = bloco('j', 'juramentada', {
      destinos: [dest('j-pt', 'pt')],
      arquivos: [arq('c1'), arq('c2'), arq('c3')],
      quantidadeArquivos: 3,
    })
    const orc = pedido([jur, simples('s2', { quantidadeArquivos: 2 })])
    const r = tirarDe(orc, [{ alvo: 'arquivo', id: 'c2' }])
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0].quantidadeArquivos).toBe(2)
    expect(r.pedido.itens[1].quantidadeArquivos).toBe(2)
    expect(r.valorPara).toBe(40_000)
  })

  it('vídeo: as palavras passam a ser a estimativa da duração que fica', () => {
    const video = bloco('v', 'video', {
      destinos: [dest('v-es', 'es')],
      arquivos: [arq('v1', null, 'v1.mp4'), arq('v2', null, 'v2.mp4')],
      videos: [{ duracaoSeg: 60 }, { duracaoSeg: 120 }],
      quantidadeArquivos: 2,
      palavras: palavrasEstimadas(180),
    })
    const orc = pedido([video, simples('s2')])
    const r = tirarDe(orc, [{ alvo: 'arquivo', id: 'v2' }])
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0]).toMatchObject({ videos: [{ duracaoSeg: 60 }], quantidadeArquivos: 1, palavras: 160 })
    // Vídeo sem duração: sem palavras.
    const semDuracao = pedido([{ ...video, videos: [{ duracaoSeg: null }, { duracaoSeg: 120 }] }, simples('s2')])
    const s = tirarDe(semDuracao, [{ alvo: 'arquivo', id: 'v2' }])
    expect(s.ok && s.pedido.itens[0].palavras).toBeNull()
  })

  it('minutos a legendar e páginas da formatação acompanham os arquivos só quando vinham deles', () => {
    const audio = (id: string, seg: number) => ({ ...arq(id, null, `${id}.mp3`), duracaoSegundos: seg })
    const leg = simples('l', { arquivos: [audio('m1', 60), audio('m2', 120)], legenda: true, minutosLegenda: 3 })
    const pag = (id: string, paginas: number) => ({ ...arq(id), paginas })
    const diag = simples('d', { arquivos: [pag('p1', 4), pag('p2', 6)], formatacao: 'diagramacao', paginas: 10 })
    const orc = pedido([leg, diag])
    const r = tirarDe(orc, [
      { alvo: 'arquivo', id: 'm2' },
      { alvo: 'arquivo', id: 'p2' },
    ])
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0].minutosLegenda).toBe(1)
    expect(r.pedido.itens[1].paginas).toBe(4)
    // Digitados à mão, ficam.
    const mao = pedido([
      { ...leg, minutosLegenda: 5 },
      { ...diag, paginas: 12 },
    ])
    const m = tirarDe(mao, [
      { alvo: 'arquivo', id: 'm2' },
      { alvo: 'arquivo', id: 'p2' },
    ])
    expect(m.ok && [m.pedido.itens[0].minutosLegenda, m.pedido.itens[1].paginas]).toEqual([5, 12])
  })

  it('com valor por arquivo, as palavras do serviço caem junto; no vídeo, a duração também sai', () => {
    const s1 = simples('s1', { arquivos: [arq('a1', 100), arq('a2', 250)], palavras: 350 })
    const video = bloco('v', 'video', {
      destinos: [dest('v-es', 'es')],
      arquivos: [arq('v1', null, 'v1.mp4'), arq('v2', null, 'v2.mp4')],
      videos: [{ duracaoSeg: 60 }, { duracaoSeg: 90 }],
    })
    const orc = pedido([s1, video], { valorPorArquivo: true })
    const r = retiradaDoPedido({
      pedido: orc,
      alvos: [
        { alvo: 'arquivo', id: 'a2' },
        { alvo: 'arquivo', id: 'v1' },
      ],
      itensDoJob: ids(orc),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0].palavras).toBe(100)
    expect(r.pedido.itens[1].videos).toEqual([{ duracaoSeg: 90 }])
  })

  it('tira o serviço com a versão dupla e o "+ idioma"; o resto fica', () => {
    const e1 = bloco('d1', 'simples', { dupla: { grupo: 'g', etapa: 1 }, arquivos: [arq('x')] })
    const filho = bloco('f', 'simples', { origemExtraDe: 'd1' })
    const e2 = bloco('d2', 'simples', { dupla: { grupo: 'g', etapa: 2 } })
    const orc = pedido([simples('s1'), e1, filho, e2])
    const r = retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'item', id: 'd1' }],
      itensDoJob: ids(orc),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    expect(r.ok && ids(r.pedido)).toEqual(['s1'])
    expect(r.ok && r.sai.itens).toEqual(['d1', 'f', 'd2'])
  })

  it('tira o idioma (com os intérpretes e a cotação dele)', () => {
    const p = simples('p', { destinos: [dest('p-es', 'es'), dest('p-de', 'de', cot())] })
    const orc = pedido([p, simples('s2')])
    const r = retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'destino', id: 'p-de' }],
      itensDoJob: ids(orc),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    expect(r.ok && r.pedido.itens[0].destinos.map((d) => d.id)).toEqual(['p-es'])
  })

  it('o último serviço não sai; o que já saiu dá a frase', () => {
    const orc = pedido([simples('s1')])
    const tirar = (alvo: Alvo) =>
      retiradaDoPedido({
        pedido: orc,
        alvos: [alvo],
        itensDoJob: ids(orc),
        catalogo,
        calcularTotal: cemReaisPorArquivo,
        dinheiro: semNotaNemRecebimento,
      })
    expect(tirar({ alvo: 'item', id: 's1' })).toEqual({ ok: false, mensagem: MSG_RETIRADA.ultimo })
    expect(tirar({ alvo: 'arquivo', id: 'nao' })).toEqual({ ok: false, mensagem: MSG_RETIRADA.arquivoJaSaiu })
  })

  it('tirar todos os arquivos de um serviço de uma vez é tirar o serviço; do único serviço, cancele o job', () => {
    const tres = simples('s1', { arquivos: [arq('a1'), arq('a2'), arq('a3')] })
    const todos: Alvo[] = ['a1', 'a2', 'a3'].map((id) => ({ alvo: 'arquivo', id }))
    const comOutro = pedido([tres, simples('s2')])
    const r = retiradaDoPedido({
      pedido: comOutro,
      alvos: todos,
      itensDoJob: ids(comOutro),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    expect(r.ok && ids(r.pedido)).toEqual(['s2'])
    expect(r.ok && r.sai).toEqual({ itens: ['s1'], destinos: [], arquivos: [] })
    const so = pedido([tres])
    const tirarTudo = retiradaDoPedido({
      pedido: so,
      alvos: todos,
      itensDoJob: ids(so),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    expect(tirarTudo).toEqual({ ok: false, mensagem: MSG_RETIRADA.ultimo })
    expect(classificarRetirada({ alvos: todos, pedido: so, estrutura: estrutura(so, []) }).motivo).toBe(
      MSG_RETIRADA.ultimo,
    )
  })

  it('tirar todos os idiomas de um serviço de uma vez é tirar o serviço; do único serviço, cancele o job', () => {
    const dois = simples('p', { destinos: [dest('p-es', 'es'), dest('p-fr', 'fr')] })
    const todos: Alvo[] = [
      { alvo: 'destino', id: 'p-es' },
      { alvo: 'destino', id: 'p-fr' },
    ]
    const comOutro = pedido([dois, simples('s2')])
    const c = classificarRetirada({ alvos: todos, pedido: comOutro, estrutura: estrutura(comOutro, []) })
    expect(c.sai).toEqual({ itens: ['p'], destinos: [], arquivos: [] })
    const so = pedido([dois])
    const r = retiradaDoPedido({
      pedido: so,
      alvos: todos,
      itensDoJob: ids(so),
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    expect(r).toEqual({ ok: false, mensagem: MSG_RETIRADA.ultimo })
  })

  it('job com nota ou recebimento: tirar o que muda o valor é recusado antes de tirar (M13); sem mudar, passa', () => {
    const orc = pedido([simples('s1'), simples('s2')])
    const tirar = (dinheiro: Parameters<typeof retiradaDoPedido>[0]['dinheiro']) =>
      retiradaDoPedido({
        pedido: orc,
        alvos: [{ alvo: 'arquivo', id: 's1-a2' }],
        itensDoJob: ids(orc),
        catalogo,
        calcularTotal: cemReaisPorArquivo,
        dinheiro,
      })
    const comSinal = { valorDoJob: 40_000, semCobranca: false, notaEmVigor: false, recebidoEmVigor: true }
    expect(tirar(comSinal)).toEqual({ ok: false, mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO })
    expect(tirar({ ...comSinal, recebidoEmVigor: false, notaEmVigor: true })).toEqual({
      ok: false,
      mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
    })
    // Pago sem nota (T-168): a frase própria; com o valor igual, passa.
    expect(tirar({ ...comSinal, pagoSemNota: true })).toEqual({ ok: false, mensagem: MSG_VALOR_PAGO_SEM_NOTA })
    expect(tirar({ ...comSinal, pagoSemNota: true, valorDoJob: 30_000 })).toMatchObject({ ok: true })
    // Valor do job digitado à mão que não muda com a retirada: passa.
    expect(tirar({ ...comSinal, valorDoJob: 30_000 })).toMatchObject({ ok: true, valorPara: 30_000 })
    expect(tirar({ ...comSinal, recebidoEmVigor: false })).toMatchObject({ ok: true, valorPara: 30_000 })
    // Trabalho sem cobrança: o valor fica zero e nada muda.
    expect(tirar({ ...comSinal, valorDoJob: 0, semCobranca: true })).toMatchObject({ ok: true, valorPara: 0 })
  })

  it('segunda retirada antes do cliente aprovar a primeira: o serviço que já saiu não conta como "sobra serviço"', () => {
    // A cópia do job ainda lista s2 (tirado numa retirada que aguarda o cliente); o pedido atual só tem s1.
    const orc = pedido([simples('s1')])
    const daCopia = ['s1', 's2']
    const tirar = (alvos: Alvo[]) =>
      retiradaDoPedido({
        pedido: orc,
        alvos,
        itensDoJob: daCopia,
        catalogo,
        calcularTotal: cemReaisPorArquivo,
        dinheiro: semNotaNemRecebimento,
      })
    expect(tirar([{ alvo: 'item', id: 's1' }])).toEqual({ ok: false, mensagem: MSG_RETIRADA.ultimo })
    expect(
      tirar([
        { alvo: 'arquivo', id: 's1-a1' },
        { alvo: 'arquivo', id: 's1-a2' },
      ]),
    ).toEqual({ ok: false, mensagem: MSG_RETIRADA.ultimo })
    // A estrutura vinda do banco com o serviço fantasma também não deixa.
    const e = estrutura(orc, [])
    const comFantasma: EstruturaDoJob = {
      ...e,
      itens: [...e.itens, { ...e.itens[0], id: 's2', destinos: [], arquivos: [] }],
    }
    expect(
      classificarRetirada({ alvos: [{ alvo: 'item', id: 's1' }], pedido: orc, estrutura: comFantasma }).motivo,
    ).toBe(MSG_RETIRADA.ultimo)
  })

  it('com opções, os ids das opções ficam alinhados aos serviços', () => {
    const orc = pedido([simples('s1'), simples('s2')], { comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const r = retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'arquivo', id: 's2-a1' }],
      itensDoJob: ['s2'],
      catalogo,
      calcularTotal: cemReaisPorArquivo,
      dinheiro: semNotaNemRecebimento,
    })
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.idsDasOpcoes).toEqual(['op1', 'op2'])
    expect(r.totaisPorOpcao).toEqual([20_000, 10_000])
  })
})

describe('palavras que ficam ao tirar arquivo (T-176, R1)', () => {
  const ids = (o: OrcamentoGravavel) => o.itens.map((i) => i.id)
  /** Conta de teste: palavras (ou laudas) × preço do primeiro idioma (R$ 0,10 por palavra), como a do formulário. */
  const porPalavras = (orc: OrcamentoGravavel) =>
    totalDoOrcamento(
      orc.itens.map((i) => {
        const p = i.palavras ?? 0
        const quantidade = i.unidade === 'lauda' ? centesimosDeLaudas(p) : p * 100
        return itemComLinhas(i.servico, [['servico', multiplicarQuantidade(quantidade, i.destinos[0]?.preco ?? 0)]])
      }),
      { ...SEM_NADA, comOpcoes: orc.comOpcoes },
    )
  const saiDoArquivo = (itemId: string, ...arquivos: string[]): OQueSai => ({
    itens: [],
    destinos: [],
    arquivos: arquivos.map((id) => ({ itemId, id })),
  })
  const pedem = (orc: OrcamentoGravavel, sai: OQueSai) =>
    itensQuePedemPalavras({ pedido: orc, sai, itensDoJob: ids(orc), catalogo }).flatMap((g) => g.itens)
  const traducao = (id = 's1', p: Partial<ItemGravavel> = {}) =>
    simples(id, { arquivos: [arq(`${id}-a1`), arq(`${id}-a2`), arq(`${id}-a3`)], palavras: 1000, ...p })

  it('traduz por palavra ou por lauda, com palavras preenchidas: pede', () => {
    const orc = pedido([traducao('s1'), traducao('s2', { unidade: 'lauda', palavras: 1500 })])
    expect(pedem(orc, saiDoArquivo('s1', 's1-a1'))).toEqual([
      {
        itemId: 's1',
        rotulo: '1. Versão dupla Simples · Inglês → Espanhol',
        palavrasHoje: 1000,
        cobraPorPalavra: true,
      },
    ])
    expect(pedem(orc, saiDoArquivo('s2', 's2-a3'))).toMatchObject([{ itemId: 's2', palavrasHoje: 1500 }])
    // Dois serviços perdem arquivo: os dois pedem; só um perde: só ele.
    const dois = {
      itens: [],
      destinos: [],
      arquivos: [
        { itemId: 's1', id: 's1-a1' },
        { itemId: 's2', id: 's2-a1' },
      ],
    }
    expect(pedem(orc, dois).map((i) => i.itemId)).toEqual(['s1', 's2'])
  })

  it('não pede: vídeo, valor por arquivo, documento, página, sem palavras, cotação, serviço inteiro', () => {
    const video = bloco('v', 'video', {
      destinos: [dest('v-es', 'es')],
      arquivos: [arq('v1', null, 'v1.mp4'), arq('v2', null, 'v2.mp4')],
      videos: [{ duracaoSeg: 60 }, { duracaoSeg: 60 }],
      palavras: 320,
    })
    expect(pedem(pedido([video, traducao('s2')]), saiDoArquivo('v', 'v1'))).toEqual([])
    // Valor por arquivo: as palavras são a soma das dos arquivos.
    const porArquivo = pedido([traducao('s1', { arquivos: [arq('a1', 400), arq('a2', 600)], palavras: 1000 })], {
      valorPorArquivo: true,
    })
    expect(pedem(porArquivo, saiDoArquivo('s1', 'a1'))).toEqual([])
    // Cobrança por documento ou por página.
    const doc = pedido([traducao('s1', { unidade: 'documento' }), traducao('s2', { unidade: 'pagina' })])
    expect(
      pedem(doc, {
        ...saiDoArquivo('s1', 's1-a1'),
        arquivos: [
          { itemId: 's1', id: 's1-a1' },
          { itemId: 's2', id: 's2-a1' },
        ],
      }),
    ).toEqual([])
    // Sem palavras preenchidas.
    expect(pedem(pedido([traducao('s1', { palavras: null })]), saiDoArquivo('s1', 's1-a1'))).toEqual([])
    // Todos os idiomas vão para cotação de fornecedor (alemão).
    const cotado = traducao('s1', { destinos: [dest('s1-de', 'de', cot())] })
    expect(pedem(pedido([cotado]), saiDoArquivo('s1', 's1-a1'))).toEqual([])
    // Serviço que sai inteiro: nada a perguntar.
    const orc = pedido([traducao('s1'), traducao('s2')])
    expect(pedem(orc, { itens: ['s1'], destinos: [], arquivos: [] })).toEqual([])
    // Nada saiu do serviço.
    expect(pedem(orc, saiDoArquivo('s2', 's2-a1'))).toMatchObject([{ itemId: 's2' }])
  })

  it('a etapa 2 da versão dupla e o "+ idioma" pedem as palavras junto com o principal', () => {
    const principal = traducao('s1', { dupla: { grupo: 'g', etapa: 1 } })
    const etapa2 = traducao('s2', { dupla: { grupo: 'g', etapa: 2 }, arquivos: [] })
    const extra = bloco('s3', 'simples', { origemExtraDe: 's1', palavras: 1000 })
    const orc = pedido([principal, etapa2, extra, traducao('s4')])
    expect(pedem(orc, saiDoArquivo('s1', 's1-a1')).map((i) => i.itemId)).toEqual(['s1', 's2', 's3'])
    expect(pedem(orc, saiDoArquivo('s4', 's4-a1')).map((i) => i.itemId)).toEqual(['s4'])
  })

  it('com dois idiomas, o idioma que sai junto não conta; basta um que fique e não vá para cotação', () => {
    const dois = traducao('s1', { destinos: [dest('s1-es', 'es'), dest('s1-de', 'de', cot())] })
    const orc = pedido([dois, traducao('s2')])
    // O espanhol fica: pede.
    expect(pedem(orc, saiDoArquivo('s1', 's1-a1'))).toMatchObject([{ itemId: 's1' }])
    // O espanhol sai junto e só sobra o alemão cotado: não pede.
    const sai = { itens: [], destinos: [{ itemId: 's1', id: 's1-es' }], arquivos: [{ itemId: 's1', id: 's1-a1' }] }
    expect(pedem(orc, sai)).toEqual([])
  })

  it('lerPalavrasQueFicam: de 1 até as de hoje, em número inteiro', () => {
    const ler = (t: string) => lerPalavrasQueFicam(t, 1000)
    expect(ler('')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_VAZIAS })
    expect(ler('  ')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_VAZIAS })
    expect(ler('abc')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_INTEIRAS })
    expect(ler('1,5')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_INTEIRAS })
    expect(ler('-3')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_INTEIRAS })
    expect(ler('0')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_SEM_MINIMO })
    expect(ler('1001')).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_PASSAM(1000) })
    expect(ler('1000')).toEqual({ ok: true, valor: 1000 })
    expect(ler('1')).toEqual({ ok: true, valor: 1 })
    expect(ler(' 600 ')).toEqual({ ok: true, valor: 600 })
    expect(lerPalavrasQueFicam('1.200', 5000)).toEqual({ ok: true, valor: 1200 })
    expect(lerPalavrasQueFicam('1.2', 5000)).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_INTEIRAS })
    expect(MSG_PALAVRAS_QUE_FICAM_PASSAM(1200)).toBe('As palavras que ficam não passam das de hoje (1.200).')
  })

  const tirar = (
    orc: OrcamentoGravavel,
    palavrasNovas?: Map<string, number>,
    alvo = 's1-a3',
    dinheiro: DinheiroDoJobNaRetirada = semNotaNemRecebimento,
  ) =>
    retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'arquivo', id: alvo }],
      itensDoJob: ids(orc),
      catalogo,
      palavrasNovas,
      calcularTotal: porPalavras,
      dinheiro,
    })

  it('1.000 palavras a R$ 0,10: ficando 600, o valor cai de R$ 100,00 para R$ 60,00', () => {
    const orc = pedido([traducao('s1')])
    // Sozinho, o serviço seria o último: coloca outro no job.
    const com = pedido([traducao('s1'), simples('s2', { arquivos: [arq('s2-a1')], palavras: null })])
    expect(porPalavras(com).total).toBe(10_000)
    const r = tirar(com, new Map([['s1', 600]]))
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0].palavras).toBe(600)
    expect(r.pedido.itens[0].arquivos.map((a) => a.id)).toEqual(['s1-a1', 's1-a2'])
    expect(r.total.total).toBe(6_000)
    expect(r.valorPara).toBe(6_000)
    // O pedido original não muda.
    expect(orc.itens[0].palavras).toBe(1000)
    expect(com.itens[0].palavras).toBe(1000)
  })

  it('por lauda: o valor segue as laudas das palavras que ficam (arredondamento da regra única)', () => {
    const com = pedido([traducao('s1', { unidade: 'lauda', palavras: 1234 }), simples('s2', { palavras: null })])
    const r = tirar(com, new Map([['s1', 617]]))
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens[0].palavras).toBe(617)
    expect(r.valorPara).toBe(multiplicarQuantidade(centesimosDeLaudas(617), 1000))
    expect(r.valorPara).toBeLessThan(multiplicarQuantidade(centesimosDeLaudas(1234), 1000))
  })

  it('sem as palavras informadas, a retirada é recusada com a frase do serviço (nunca chuta)', () => {
    const com = pedido([traducao('s1'), simples('s2', { palavras: null })])
    expect(tirar(com)).toEqual({
      ok: false,
      mensagem: `${MSG_PALAVRAS_QUE_FICAM_VAZIAS} (1. Versão dupla Simples · Inglês → Espanhol)`,
    })
    expect(tirar(com, new Map())).toMatchObject({ ok: false })
    expect(tirar(com, new Map([['s1', 0]]))).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_SEM_MINIMO })
    expect(tirar(com, new Map([['s1', 1001]]))).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_PASSAM(1000) })
    expect(tirar(com, new Map([['s1', 10.5]]))).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_INTEIRAS })
  })

  it('palavras iguais às de hoje confirmam, com o valor igual (o aviso fica a cargo da janela)', () => {
    const com = pedido([traducao('s1'), simples('s2', { palavras: null })])
    const r = tirar(com, new Map([['s1', 1000]]))
    expect(r).toMatchObject({ ok: true, valorPara: 10_000 })
    const grupos = itensQuePedemPalavras({
      pedido: com,
      sai: saiDoArquivo('s1', 's1-a3'),
      itensDoJob: ids(com),
      catalogo,
    })
    expect(avisoDasPalavrasIguais(grupos, new Map([['s1', 1000]]))).toBe(AVISO_PALAVRAS_IGUAIS)
    expect(avisoDasPalavrasIguais(grupos, new Map([['s1', 999]]))).toBeNull()
  })

  it('o que não pede palavras não muda com o mapa (serviço que não perdeu arquivo, ou que sai inteiro)', () => {
    const com = pedido([traducao('s1'), traducao('s2')])
    const r = tirar(
      com,
      new Map([
        ['s1', 600],
        ['s2', 5],
      ]),
    )
    if (!r.ok) throw new Error(r.mensagem)
    expect(r.pedido.itens.map((i) => i.palavras)).toEqual([600, 1000])
    const inteiro = retiradaDoPedido({
      pedido: com,
      alvos: [{ alvo: 'item', id: 's2' }],
      itensDoJob: ids(com),
      catalogo,
      calcularTotal: porPalavras,
      dinheiro: semNotaNemRecebimento,
    })
    expect(inteiro).toMatchObject({ ok: true, valorPara: 10_000 })
  })

  it('nota ou pagamento em vigor continua recusando antes de tirar (M13); valor igual passa', () => {
    const com = pedido([traducao('s1'), simples('s2', { palavras: null })])
    const comNota = { valorDoJob: 10_000, semCobranca: false, notaEmVigor: true, recebidoEmVigor: false }
    expect(tirar(com, new Map([['s1', 600]]), 's1-a3', comNota)).toEqual({
      ok: false,
      mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
    })
    expect(tirar(com, new Map([['s1', 1000]]), 's1-a3', comNota)).toMatchObject({ ok: true, valorPara: 10_000 })
  })

  it('trabalho sem cobrança fica em R$ 0,00; palavras que zeram o valor (preço zero) dão R$ 0,00', () => {
    const com = pedido([traducao('s1'), simples('s2', { palavras: null })])
    const semCobranca = { valorDoJob: 0, semCobranca: true, notaEmVigor: false, recebidoEmVigor: false }
    expect(tirar(com, new Map([['s1', 600]]), 's1-a3', semCobranca)).toMatchObject({ ok: true, valorPara: 0 })
    const gratis = pedido([
      traducao('s1', { destinos: [{ ...dest('s1-es', 'es'), preco: 0 }] }),
      simples('s2', { palavras: null }),
    ])
    expect(tirar(gratis, new Map([['s1', 1]]))).toMatchObject({ ok: true, valorPara: 0 })
  })

  it('valor mantido soma depois das palavras novas', () => {
    const com = pedido([traducao('s1'), simples('s2', { palavras: null })])
    const r = tirar(com, new Map([['s1', 600]]), 's1-a3', {
      ...semNotaNemRecebimento,
      valorDoJob: 12_000,
      valorMantido: 2_000,
    })
    expect(r).toMatchObject({ ok: true, valorPara: 8_000 })
  })

  it('versão dupla e "+ idioma" saem juntos e não perguntam palavras de quem sai', () => {
    const e1 = traducao('d1', { dupla: { grupo: 'g', etapa: 1 } })
    const e2 = traducao('d2', { dupla: { grupo: 'g', etapa: 2 }, arquivos: [] })
    const com = pedido([traducao('s1'), e1, e2])
    const r = retiradaDoPedido({
      pedido: com,
      alvos: [{ alvo: 'item', id: 'd1' }],
      itensDoJob: ids(com),
      catalogo,
      calcularTotal: porPalavras,
      dinheiro: semNotaNemRecebimento,
    })
    expect(r.ok && r.sai.itens).toEqual(['d1', 'd2'])
  })

  it('dólar: a conta do formulário só em reais; a moeda do banco recusa antes (T-140)', () => {
    const com = pedido([traducao('s1'), simples('s2', { palavras: null })])
    const emDolar = (orc: OrcamentoGravavel) => ({ ...porPalavras(orc), moeda: 'USD' as Moeda })
    expect(() =>
      retiradaDoPedido({
        pedido: com,
        alvos: [{ alvo: 'arquivo', id: 's1-a3' }],
        itensDoJob: ids(com),
        catalogo,
        palavrasNovas: new Map([['s1', 600]]),
        calcularTotal: emDolar,
        dinheiro: semNotaNemRecebimento,
      }),
    ).toThrow()
  })
})

describe('tirar arquivo baixa todas as etapas e idiomas que o usam (T-196, entrega B)', () => {
  const ids = (o: OrcamentoGravavel) => o.itens.map((i) => i.id)
  const comPreco = (id: string, idioma: string, preco: number): DestinoGravavel => ({ ...dest(id, idioma), preco })
  /** Conta de teste: palavras × preço de cada idioma; em cotação, o valor do fornecedor, que não depende das palavras. */
  const conta = (orc: OrcamentoGravavel) =>
    totalDoOrcamento(
      orc.itens.map((i) =>
        itemComLinhas(
          i.servico,
          i.destinos.map((d) =>
            d.cotacao
              ? ['cotacao', d.cotacao.fornecedorValor ?? 0]
              : ['servico', multiplicarQuantidade((i.palavras ?? 0) * 100, d.preco ?? 0)],
          ),
        ),
      ),
      {
        ...SEM_NADA,
        comOpcoes: orc.comOpcoes,
        valorPorArquivo: orc.valorPorArquivo,
        grupos: gruposDasOpcoes(orc.itens, orc.opcoesPorServico),
      },
    )
  /** Etapa 1 espanhol → português a R$ 0,10 e etapa 2 português → inglês a R$ 0,12, com 1.000 palavras e dois arquivos. */
  const e1 = (p: Partial<ItemGravavel> = {}) =>
    simples('e1', {
      idiomaOrigem: 'es',
      destinos: [comPreco('e1-pt', 'pt', 1000)],
      dupla: { grupo: 'g', etapa: 1 },
      palavras: 1000,
      ...p,
    })
  const e2 = (p: Partial<ItemGravavel> = {}) =>
    bloco('e2', 'simples', {
      idiomaOrigem: 'pt',
      destinos: [comPreco('e2-en', 'en', 1200)],
      dupla: { grupo: 'g', etapa: 2 },
      palavras: 1000,
      ...p,
    })
  const outroIdioma = (p: Partial<ItemGravavel> = {}) =>
    bloco('f', 'simples', {
      idiomaOrigem: 'en',
      destinos: [comPreco('f-pt', 'pt', 1000)],
      origemExtraDe: 'e1',
      palavras: 300,
      ...p,
    })
  const sai: OQueSai = { itens: [], destinos: [], arquivos: [{ itemId: 'e1', id: 'e1-a2' }] }
  const grupos = (orc: OrcamentoGravavel, itensDoJob = ids(orc), oQueSai = sai) =>
    itensQuePedemPalavras({ pedido: orc, sai: oQueSai, itensDoJob, catalogo })
  const tirar = (
    orc: OrcamentoGravavel,
    palavras: Record<string, number> = {},
    itensDoJob = ids(orc),
    dinheiro: DinheiroDoJobNaRetirada = semNotaNemRecebimento,
    valores: Record<string, ValorNovoInformado> = {},
  ) =>
    retiradaDoPedido({
      pedido: orc,
      alvos: [{ alvo: 'arquivo', id: 'e1-a2' }],
      itensDoJob,
      catalogo,
      palavrasNovas: new Map(Object.entries(palavras)),
      valoresNovos: new Map(Object.entries(valores)),
      calcularTotal: conta,
      dinheiro,
    })
  const feita = (...a: Parameters<typeof tirar>) => {
    const r = tirar(...a)
    if (!r.ok) throw new Error(r.mensagem)
    return r
  }
  const palavrasDe = (orc: OrcamentoGravavel) => orc.itens.map((i) => i.palavras)

  it('contagens iguais: um campo só; ficando 600, as duas etapas baixam (R$ 220,00 → R$ 132,00)', () => {
    const orc = pedido([e1(), e2()])
    const [g] = grupos(orc)
    expect(g).toMatchObject({ principalId: 'e1', mesmasPalavras: true })
    expect(g.itens.map((i) => i.rotulo)).toEqual([
      '1. Etapa 1 · Tradução Simples (intermediária) · Espanhol → Português',
      '2. Etapa 2 · Versão Simples · Português → Inglês',
    ])
    expect(umCampoSo(g, new Set())).toBe(true)
    const novas = palavrasDigitadas([g], { [chaveDasPalavras(g, null)]: '600' }, new Set())
    expect([...novas]).toEqual([
      ['e1', 600],
      ['e2', 600],
    ])
    expect(conta(orc).total).toBe(22_000)
    const r = feita(orc, Object.fromEntries(novas))
    expect(palavrasDe(r.pedido)).toEqual([600, 600])
    expect(r.valorPara).toBe(13_200)
    expect(palavrasDe(orc)).toEqual([1000, 1000])
  })

  it('contagens diferentes: um campo por etapa ou idioma, cada um até as palavras de hoje', () => {
    const orc = pedido([e1({ dupla: null }), outroIdioma()])
    const [g] = grupos(orc)
    expect(g.mesmasPalavras).toBe(false)
    expect(umCampoSo(g, new Set())).toBe(false)
    const ler = (a: string, b: string) =>
      palavrasDigitadas([g], { [chaveDasPalavras(g, 'e1')]: a, [chaveDasPalavras(g, 'f')]: b }, new Set())
    expect(Object.fromEntries(ler('600', '200'))).toEqual({ e1: 600, f: 200 })
    // Passar das de hoje de cada um: o campo recusado fica de fora e a retirada também recusa.
    expect(Object.fromEntries(ler('600', '301'))).toEqual({ e1: 600 })
    const r = feita(orc, { e1: 600, f: 200 })
    expect(palavrasDe(r.pedido)).toEqual([600, 200])
    expect(r.valorPara).toBe(8_000)
    expect(tirar(orc, { e1: 600 })).toMatchObject({ ok: false })
    expect(tirar(orc, { e1: 600, f: 301 })).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_PASSAM(300) })
    expect(tirar(orc, { e1: 600, f: 0 })).toEqual({ ok: false, mensagem: MSG_PALAVRAS_QUE_FICAM_SEM_MINIMO })
  })

  it('contagens iguais que ficam diferentes: a caixa abre um campo para cada', () => {
    const orc = pedido([e1(), e2()])
    const [g] = grupos(orc)
    const separados = new Set(['e1'])
    expect(umCampoSo(g, separados)).toBe(false)
    const textos = {
      [chaveDasPalavras(g, null)]: '900',
      [chaveDasPalavras(g, 'e1')]: '600',
      [chaveDasPalavras(g, 'e2')]: '500',
    }
    const novas = Object.fromEntries(palavrasDigitadas([g], textos, separados))
    expect(novas).toEqual({ e1: 600, e2: 500 })
    expect(feita(orc, novas).valorPara).toBe(12_000)
  })

  it('o serviço seguinte "mesmo arquivo" do job também pede; o que não é do job fica como está', () => {
    const rev = bloco('r', 'revisao', {
      mesmoArquivoAnterior: true,
      destinos: [{ ...dest('r-d', null), preco: 500 }],
      palavras: 1000,
    })
    const orc = pedido([e1({ dupla: null }), rev])
    expect(grupos(orc)[0].itens.map((i) => i.itemId)).toEqual(['e1', 'r'])
    expect(palavrasDe(feita(orc, { e1: 600, r: 600 }).pedido)).toEqual([600, 600])
    // Com opções, a revisão é outra opção, fora do job.
    const comOpcoes = { ...orc, comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] }
    expect(grupos(comOpcoes, ['e1'])[0].itens.map((i) => i.itemId)).toEqual(['e1'])
    expect(palavrasDe(feita(comOpcoes, { e1: 600, r: 600 }, ['e1']).pedido)).toEqual([600, 1000])
  })

  it('serviço que não usa o arquivo não pede nem muda', () => {
    const orc = pedido([e1(), e2(), simples('s3', { palavras: 1000 })])
    expect(grupos(orc)[0].itens.map((i) => i.itemId)).toEqual(['e1', 'e2'])
    expect(palavrasDe(feita(orc, { e1: 600, e2: 600, s3: 5 }).pedido)).toEqual([600, 600, 1000])
  })

  it('dois idiomas de destino no mesmo serviço: um campo, e os dois baixam', () => {
    const dois = e1({
      dupla: null,
      idiomaOrigem: 'pt',
      destinos: [comPreco('a', 'en', 1000), comPreco('b', 'es', 1200)],
    })
    const orc = pedido([dois])
    expect(grupos(orc)[0].itens).toHaveLength(1)
    expect(feita(orc, { e1: 600 }).valorPara).toBe(13_200)
  })

  it('trabalho no formato antigo, só com a etapa 1: a etapa 2, fora do job, não muda; o valor é o da etapa 1', () => {
    const orc = pedido([e1(), e2()], { comOpcoes: true, opcoesPorServico: true, idsDasOpcoes: ['op1', 'op2'] })
    expect(grupos(orc, ['e1'])[0].itens.map((i) => i.itemId)).toEqual(['e1'])
    const r = feita(orc, { e1: 600 }, ['e1'])
    expect(palavrasDe(r.pedido)).toEqual([600, 1000])
    expect(r.valorPara).toBe(6_000)
    expect(r.pedido.idsDasOpcoes).toEqual(['op1', 'op2'])
  })

  it('valor por arquivo: quem tinha as palavras do principal acompanha a soma; outra contagem pede a dela', () => {
    const arquivos = [arq('e1-a1', 400), arq('e1-a2', 600)]
    const orc = pedido([e1({ arquivos }), outroIdioma(), e2()], { valorPorArquivo: true })
    const [g] = grupos(orc)
    expect(g.itens.map((i) => i.itemId)).toEqual(['f'])
    expect(palavrasDe(feita(orc, { f: 100 }).pedido)).toEqual([400, 100, 400])
    expect(tirar(orc)).toMatchObject({ ok: false })
    // Todos iguais: nada a perguntar.
    const iguais = pedido([e1({ arquivos }), e2()], { valorPorArquivo: true })
    expect(grupos(iguais)).toEqual([])
    expect(palavrasDe(feita(iguais).pedido)).toEqual([400, 400])
  })

  it('páginas da formatação da etapa 2 acompanham as do principal só quando eram iguais', () => {
    const pag = (id: string, paginas: number) => ({ ...arq(id), paginas })
    const formatado = { formatacao: 'diagramacao' as const, paginas: 10 }
    const primeira = e1({ arquivos: [pag('e1-a1', 4), pag('e1-a2', 6)], ...formatado })
    const paginas = (segunda: ItemGravavel) =>
      feita(pedido([primeira, segunda]), { e1: 600, e2: 600 }).pedido.itens.map((i) => i.paginas)
    expect(paginas(e2(formatado))).toEqual([4, 4])
    expect(paginas(e2({ ...formatado, paginas: 12 }))).toEqual([4, 12])
    expect(paginas(e2())).toEqual([4, null])
  })

  /** Etapa 2 em preço fechado (R$ 500,00 do fornecedor f1). */
  const fechada = (p: Partial<CotacaoGravavel> = {}) =>
    e2({ destinos: [dest('e2-de', 'de', cot({ fornecedorValor: 50_000, ...p }))] })
  const fechadas = (orc: OrcamentoGravavel, oQueSai = sai) =>
    etapasDePrecoFechado({ pedido: orc, sai: oQueSai, itensDoJob: ids(orc), catalogo })
  const comValor = (
    orc: OrcamentoGravavel,
    palavras: Record<string, number>,
    valores: Record<string, ValorNovoInformado>,
  ) => tirar(orc, palavras, ids(orc), semNotaNemRecebimento, valores)
  const feitaComValor = (...a: Parameters<typeof comValor>) => {
    const r = comValor(...a)
    if (!r.ok) throw new Error(r.mensagem)
    return r
  }

  it('preço fechado (T-196 C): pede o valor novo; com R$ 300,00, as duas etapas entram no valor novo do job', () => {
    const orc = pedido([e1(), fechada()])
    const [g] = grupos(orc)
    expect(g.itens.map((i) => [i.itemId, i.cobraPorPalavra])).toEqual([
      ['e1', true],
      ['e2', false],
    ])
    const [f, ...resto] = fechadas(orc)
    expect(resto).toEqual([])
    expect(f).toEqual({
      itemId: 'e2',
      destinoId: 'e2-de',
      rotulo: '2. Etapa 2 · Versão Simples · Português → Alemão',
      valorHoje: 50_000,
      fornecedorId: 'f1',
      daEquipe: false,
    })
    const r = feitaComValor(orc, { e1: 600, e2: 600 }, { 'e2-de': 30_000 })
    expect(palavrasDe(r.pedido)).toEqual([600, 600])
    expect(r.pedido.itens[1].destinos[0].cotacao).toMatchObject({ fornecedorValor: 30_000, fornecedorId: 'f1' })
    expect(r.valorPara).toBe(36_000)
    expect([...r.valoresNovos]).toEqual([['e2-de', 30_000]])
    // O pedido de antes não muda.
    expect(orc.itens[1].destinos[0].cotacao?.fornecedorValor).toBe(50_000)
  })

  it('preço fechado: valor novo igual ou maior também vale; sem resposta, zero ou quebrado recusam', () => {
    const orc = pedido([e1(), fechada()])
    const p = { e1: 600, e2: 600 }
    expect(feitaComValor(orc, p, { 'e2-de': 50_000 }).valorPara).toBe(56_000)
    expect(feitaComValor(orc, p, { 'e2-de': 70_000 }).valorPara).toBe(76_000)
    expect(comValor(orc, p, {})).toEqual({
      ok: false,
      mensagem: `${MSG_VALOR_NOVO_VAZIO} (2. Etapa 2 · Versão Simples · Português → Alemão)`,
    })
    expect(comValor(orc, p, { 'e2-de': 0 })).toEqual({ ok: false, mensagem: MSG_VALOR_NOVO_ZERO })
    expect(comValor(orc, p, { 'e2-de': 1.5 })).toMatchObject({ ok: false })
  })

  it('preço fechado sem o valor novo: a etapa 1 baixa e a etapa 2 fica com o valor de hoje', () => {
    const orc = pedido([e1(), fechada()])
    const r = feitaComValor(orc, { e1: 600, e2: 600 }, { 'e2-de': 'pendente' })
    expect(r.valorPara).toBe(56_000)
    expect(r.pedido.itens[1].destinos[0].cotacao?.fornecedorValor).toBe(50_000)
    expect([...r.valoresNovos]).toEqual([['e2-de', 'pendente']])
  })

  it('preço fechado: o preço ao cliente sai do valor novo com o acréscimo padrão ou o próprio', () => {
    const comAcrescimo = (orc: OrcamentoGravavel) =>
      totalDoOrcamento(
        orc.itens.map((i) =>
          itemComLinhas(
            i.servico,
            i.destinos.map((d) => [
              'cotacao',
              d.cotacao ? (valorAoCliente(d.cotacao.fornecedorValor, d.cotacao, 10_000) ?? 0) : 0,
            ]),
          ),
        ),
        { ...SEM_NADA, grupos: gruposDasOpcoes(orc.itens, false) },
      )
    const valor = (acrescimoPct: number | null) => {
      const orc = pedido([
        e1({ destinos: [dest('e1-pt', 'pt', cot({ acrescimoPct }))], idiomaOrigem: 'it', dupla: null }),
      ])
      const r = retiradaDoPedido({
        pedido: orc,
        alvos: [{ alvo: 'arquivo', id: 'e1-a2' }],
        itensDoJob: ids(orc),
        catalogo,
        valoresNovos: new Map([['e1-pt', 20_000]]),
        calcularTotal: comAcrescimo,
        dinheiro: semNotaNemRecebimento,
      })
      if (!r.ok) throw new Error(r.mensagem)
      return r.valorPara
    }
    expect(valor(null)).toBe(40_000)
    expect(valor(2_500)).toBe(25_000)
  })

  it('duas etapas de preço fechado: uma informada e a outra pendente', () => {
    const orc = pedido([e1({ destinos: [dest('e1-pt', 'pt', cot())], idiomaOrigem: 'it' }), fechada()])
    expect(fechadas(orc).map((f) => [f.destinoId, f.valorHoje])).toEqual([
      ['e1-pt', 30_000],
      ['e2-de', 50_000],
    ])
    // Tudo em preço fechado: as palavras não são pedidas.
    expect(grupos(orc)).toEqual([])
    const r = feitaComValor(orc, {}, { 'e1-pt': 10_000, 'e2-de': 'pendente' })
    expect(r.valorPara).toBe(60_000)
    expect(comValor(orc, {}, { 'e1-pt': 10_000 })).toMatchObject({ ok: false })
  })

  it('só a etapa de preço fechado, pendente: o valor do job fica igual', () => {
    const orc = pedido([e1({ destinos: [dest('e1-de', 'de', cot())], dupla: null }), simples('s2')])
    const r = feitaComValor(orc, {}, { 'e1-de': 'pendente' })
    expect(r.valorPara).toBe(conta(orc).total)
    // Segunda retirada com a pendência aberta: o valor de hoje é o mantido, e a janela pede de novo.
    expect(fechadas(r.pedido).map((f) => f.valorHoje)).toEqual([30_000])
  })

  it('preço fechado: não pede de quem sai, de quem não usa o arquivo, sem valor ou de interpretação', () => {
    const orc = pedido([e1(), fechada(), simples('s3', { destinos: [dest('s3-de', 'de', cot())] })])
    expect(fechadas(orc).map((f) => f.destinoId)).toEqual(['e2-de'])
    const comDois = pedido([e1({ dupla: null, destinos: [comPreco('a', 'pt', 1000), dest('b', 'de', cot())] })])
    expect(fechadas(comDois).map((f) => f.destinoId)).toEqual(['b'])
    expect(fechadas(comDois, { ...sai, destinos: [{ itemId: 'e1', id: 'b' }] })).toEqual([])
    expect(fechadas(pedido([e1(), fechada({ fornecedorValor: null })]))).toEqual([])
    expect(fechadas(pedido([e1(), fechada({ fornecedorValor: 0 })]))).toEqual([])
  })

  it('formato antigo (sem o valor por etapa): a etapa fora do job não pede valor', () => {
    const orc = pedido([e1(), fechada()], { comOpcoes: true, opcoesPorServico: true, idsDasOpcoes: ['op1', 'op2'] })
    expect(etapasDePrecoFechado({ pedido: orc, sai, itensDoJob: ['e1'], catalogo })).toEqual([])
    expect(feita(orc, { e1: 600 }, ['e1']).valorPara).toBe(6_000)
  })

  it('com nota em vigor, o valor novo recusa; pendente com o mesmo valor passa', () => {
    const orc = pedido([e1({ destinos: [dest('e1-de', 'de', cot())], dupla: null }), simples('s2')])
    const comNota = { ...semNotaNemRecebimento, valorDoJob: conta(orc).total, notaEmVigor: true }
    expect(tirar(orc, {}, ids(orc), comNota, { 'e1-de': 20_000 })).toEqual({
      ok: false,
      mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
    })
    expect(tirar(orc, {}, ids(orc), comNota, { 'e1-de': 'pendente' })).toMatchObject({ ok: true })
  })

  it('etapa 1 em preço fechado e etapa 2 por palavra: as palavras da etapa 2 são pedidas e o valor dela baixa', () => {
    const orc = pedido([e1({ destinos: [dest('e1-pt', 'pt', cot())], idiomaOrigem: 'it' }), e2()])
    expect(grupos(orc)[0].itens.map((i) => [i.itemId, i.cobraPorPalavra])).toEqual([
      ['e1', false],
      ['e2', true],
    ])
    expect(feitaComValor(orc, { e1: 600, e2: 600 }, { 'e1-pt': 'pendente' }).valorPara).toBe(30_000 + 7_200)
  })

  it('aviso das palavras iguais: todas, algumas (diz qual) ou nenhuma; preço fechado não conta', () => {
    const g = grupos(pedido([e1(), e2()]))
    const aviso = (a: number, b: number) =>
      avisoDasPalavrasIguais(
        g,
        new Map([
          ['e1', a],
          ['e2', b],
        ]),
      )
    expect(aviso(1000, 1000)).toBe(AVISO_PALAVRAS_IGUAIS)
    expect(aviso(600, 1000)).toBe(
      'As palavras continuam iguais e o valor não vai baixar: 2. Etapa 2 · Versão Simples · Português → Inglês.',
    )
    expect(aviso(600, 500)).toBeNull()
  })

  it('sem cobrança fica R$ 0,00; com nota em vigor, recusa antes de tirar', () => {
    const orc = pedido([e1(), e2()])
    const novas = { e1: 600, e2: 600 }
    const semCobranca = { ...semNotaNemRecebimento, semCobranca: true }
    expect(feita(orc, novas, ids(orc), semCobranca).valorPara).toBe(0)
    const comNota = { ...semNotaNemRecebimento, valorDoJob: 22_000, notaEmVigor: true }
    expect(tirar(orc, novas, ids(orc), comNota)).toEqual({ ok: false, mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO })
  })

  it('valor mantido antes: a diferença segue no valor novo', () => {
    const orc = pedido([e1(), e2()])
    const dinheiro = { ...semNotaNemRecebimento, valorDoJob: 25_000, valorMantido: 3_000 }
    expect(feita(orc, { e1: 600, e2: 600 }, ids(orc), dinheiro).valorPara).toBe(16_200)
  })

  it('o outro idioma concluído ou com TJ impede tirar o arquivo; começado, só a coordenação', () => {
    const orc = pedido([e1({ dupla: null }), outroIdioma(), simples('s3')])
    const classe = (parteDoFilho: ParteParaMudanca, p: Partial<EntradaDaEstrutura> = {}) =>
      classificarRetirada({
        alvos: [{ alvo: 'arquivo', id: 'e1-a2' }],
        pedido: orc,
        estrutura: estrutura(orc, [...etapasDe(orc.itens[0]), ...etapasDe(orc.itens[1], 2, parteDoFilho)], p),
      })
    expect(classe(parte()).classe).toBe('livre')
    expect(classe(parte({ iniciada: true })).classe).toBe('comecada')
    expect(classe(parte({ iniciada: true, concluida: true })).motivo).toBe(MSG_RETIRADA.concluido)
    expect(classe(parte(), { tjsAtivos: [{ itemId: 'f', destinoId: 'f-pt' }] }).motivo).toBe(MSG_RETIRADA.tj)
  })

  it('arquivo a mais em serviço à parte leva o "+ idioma" ligado à cópia; a contagem própria fica a informar', () => {
    let n = 0
    const novoId = () => `novo-${++n}`
    const copia = (filho: ItemGravavel) =>
      servicoNovoDoArquivo(pedido([e1({ dupla: null }), filho]), 'e1', [arq('a3', 200)], novoId)
    const [principal, filho] = copia(outroIdioma())
    expect(filho.origemExtraDe).toBe(principal.id)
    expect([principal.palavras, filho.palavras]).toEqual([200, null])
    expect(copia(outroIdioma({ palavras: 1000 })).map((i) => i.palavras)).toEqual([200, 200])
  })
})

describe('valorNovoDoJob', () => {
  const linha = (centavos: number) => itemComLinhas('simples', [['servico', centavos]], 'BRL')

  it('sem opções: o total; trabalho sem cobrança: sempre zero', () => {
    const orc = pedido([simples('s1')])
    const total = totalDoOrcamento([linha(110_000)], SEM_NADA)
    expect(valorNovoDoJob({ pedido: orc, total, itensDoJob: ['s1'], semCobranca: false })).toBe(110_000)
    expect(valorNovoDoJob({ pedido: orc, total, itensDoJob: ['s1'], semCobranca: true })).toBe(0)
  })

  it('com opções: o da opção do job, não o menor', () => {
    const orc = pedido([simples('s1'), simples('s2')], { comOpcoes: true })
    const total = totalDoOrcamento([linha(10_000), linha(25_050)], { ...SEM_NADA, comOpcoes: true })
    expect(valorNovoDoJob({ pedido: orc, total, itensDoJob: ['s2'], semCobranca: false })).toBe(25_050)
  })

  it('opção com duas etapas: a soma das duas; no formato antigo, só a do job, como na aprovação (T-196)', () => {
    const itens = [
      { ...simples('e1'), dupla: { grupo: 'g', etapa: 1 as const } },
      { ...simples('e2'), dupla: { grupo: 'g', etapa: 2 as const } },
      simples('s'),
    ]
    const linhas = [linha(60_000), linha(40_000), linha(50_000)]
    const valor = (orc: OrcamentoGravavel, itensDoJob: string[]) =>
      valorNovoDoJob({
        pedido: orc,
        total: totalDoOrcamento(linhas, {
          ...SEM_NADA,
          comOpcoes: true,
          grupos: gruposDasOpcoes(orc.itens, orc.opcoesPorServico),
        }),
        itensDoJob,
        semCobranca: false,
      })
    const novo = pedido(itens, { comOpcoes: true })
    expect(valor(novo, ['e1', 'e2'])).toBe(100_000)
    expect(valor(novo, ['s'])).toBe(50_000)
    const antigo = pedido(itens, { comOpcoes: true, opcoesPorServico: true })
    expect(valor(antigo, ['e1'])).toBe(60_000)
    expect(valor(antigo, ['e2'])).toBe(40_000)
  })

  it('outra moeda é recusada (só reais, T-140)', () => {
    const total = { ...totalDoOrcamento([linha(100)], SEM_NADA), moeda: 'USD' as Moeda }
    expect(() =>
      valorNovoDoJob({ pedido: pedido([simples('s1')]), total, itensDoJob: ['s1'], semCobranca: false }),
    ).toThrow('moeda fora do real')
  })
})

describe('situacaoDaMudanca', () => {
  const orc = pedido([simples('s1')])
  const brl = (v: number) => formatarDinheiro(v, 'BRL')
  const aguardando = (valorPara: number, p: Partial<MudancaParaSituacao> = {}): MudancaParaSituacao => ({
    situacao: 'aguardando' as const,
    valorPara,
    proposta: null,
    retiradas: [],
    ...p,
  })

  it('de R$ 800,00 para R$ 1.100,00, com o arquivo a mais contado', () => {
    const s1 = orc.itens[0]
    const proposta = pedido([{ ...s1, arquivos: [...s1.arquivos, arq('s1-a3')] }])
    const s = situacaoDaMudanca({
      copia: { valor: 80_000, moeda: 'BRL' },
      mudanca: aguardando(110_000, { proposta }),
      pedidoAtual: orc,
    })
    expect(s).toMatchObject({
      aguardandoCliente: true,
      valorDe: 80_000,
      valorPara: 110_000,
      diferenca: 30_000,
      arquivosAMais: 1,
    })
    expect(textoDaSituacao(s)).toBe(
      `Aguardando o cliente aprovar o novo valor (de ${brl(80_000)} para ${brl(110_000)})`,
    )
  })

  it('para menos, com o que saiu contado', () => {
    const s = situacaoDaMudanca({
      copia: { valor: 80_000, moeda: 'BRL' },
      mudanca: aguardando(60_000, { retiradas: [{ alvo: 'arquivo' }, { alvo: 'destino' }] }),
      pedidoAtual: orc,
    })
    expect(s).toMatchObject({ aguardandoCliente: true, diferenca: -20_000, arquivosAMenos: 1, outrosAMenos: 1 })
  })

  it('valor igual e sem arquivo a mais: nada aguarda o cliente', () => {
    const s = situacaoDaMudanca({
      copia: { valor: 80_000, moeda: 'BRL' },
      mudanca: aguardando(80_000),
      pedidoAtual: orc,
    })
    expect(s.aguardandoCliente).toBe(false)
    expect(textoDaSituacao(s)).toBeNull()
  })

  it('arquivo a mais sem mudar o valor ainda aguarda o cliente (só entra em produção depois)', () => {
    const s = situacaoDaMudanca({
      copia: { valor: 80_000, moeda: 'BRL' },
      mudanca: aguardando(80_000, { proposta: orc }),
      pedidoAtual: orc,
    })
    expect(s.aguardandoCliente).toBe(true)
    expect(textoDaSituacao(s)).toBe(`Aguardando o cliente aprovar a mudança (o valor continua ${brl(80_000)})`)
  })

  it('valor zero: trabalho sem cobrança, e job que passa a R$ 0,00', () => {
    const sem = situacaoDaMudanca({
      copia: { valor: 0, moeda: 'BRL' },
      mudanca: aguardando(0, { proposta: orc }),
      pedidoAtual: orc,
    })
    expect(textoDaSituacao(sem)).toContain(brl(0))
    const zera = situacaoDaMudanca({ copia: { valor: 50_000, moeda: 'BRL' }, mudanca: aguardando(0), pedidoAtual: orc })
    expect(textoDaSituacao(zera)).toBe(`Aguardando o cliente aprovar o novo valor (de ${brl(50_000)} para ${brl(0)})`)
  })

  it('centavos exatos: R$ 0,10 + R$ 0,20 = R$ 0,30', () => {
    const s = situacaoDaMudanca({ copia: { valor: 10, moeda: 'BRL' }, mudanca: aguardando(10 + 20), pedidoAtual: orc })
    expect(s.diferenca).toBe(20)
    expect(textoDaSituacao(s)).toContain('0,30')
  })

  it('mudança aprovada ou descartada: nada aguarda', () => {
    for (const situacao of ['aprovada', 'descartada'] as const) {
      const s = situacaoDaMudanca({
        copia: { valor: 80_000, moeda: 'BRL' },
        mudanca: aguardando(110_000, { situacao }),
        pedidoAtual: orc,
      })
      expect(s).toMatchObject({ aguardandoCliente: false, valorPara: 80_000, diferenca: 0 })
    }
  })

  it('outra moeda é recusada', () => {
    expect(() =>
      situacaoDaMudanca({ copia: { valor: 100, moeda: 'USD' as Moeda }, mudanca: null, pedidoAtual: orc }),
    ).toThrow('moeda fora do real')
  })

  it('descartar com retirada que mudou o valor continua aguardando; sem retirada, descartada', () => {
    expect(situacaoDepoisDeDescartar({ temRetirada: false, valorDe: 100, valorDoPedidoAtual: 200 })).toEqual({
      situacao: 'descartada',
      valorPara: 100,
    })
    // Com retirada e o mesmo valor: nada para o cliente aprovar, a mudança fica aprovada (M8), não "descartada".
    expect(situacaoDepoisDeDescartar({ temRetirada: true, valorDe: 200, valorDoPedidoAtual: 200 })).toEqual({
      situacao: 'aprovada',
      valorPara: 200,
    })
  })

  it('descartar depois de tirar e guardar outro arquivo: o valor volta ao do pedido atual, sem o arquivo descartado', () => {
    // Tirou um arquivo (R$ 1.000,00 -> R$ 800,00), guardou outro (R$ 950,00) e descartou: aguarda R$ 800,00.
    expect(situacaoDepoisDeDescartar({ temRetirada: true, valorDe: 100_000, valorDoPedidoAtual: 80_000 })).toEqual({
      situacao: 'aguardando',
      valorPara: 80_000,
    })
  })
})

describe('mudancaDeValorPermitida (provisório, pergunta 1)', () => {
  const base = { valorDe: 80_000, valorPara: 110_000, notaEmVigor: false, recebidoEmVigor: false }

  it('sem nota nem recebimento: passa', () => {
    expect(mudancaDeValorPermitida(base)).toEqual({ ok: true })
  })

  it('com nota ou com recebimento: recusa com a frase', () => {
    const recusa = { ok: false, mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO }
    expect(mudancaDeValorPermitida({ ...base, notaEmVigor: true })).toEqual(recusa)
    expect(mudancaDeValorPermitida({ ...base, recebidoEmVigor: true })).toEqual(recusa)
  })

  it('valor igual sempre passa', () => {
    expect(mudancaDeValorPermitida({ ...base, valorPara: 80_000, notaEmVigor: true, recebidoEmVigor: true })).toEqual({
      ok: true,
    })
  })

  it('nota e recebimento estornados não contam', () => {
    const fatos = fatosFinanceirosDoJob({
      notas: [{ estornadoEm: '2026-12-01T10:00:00Z' }],
      recebimentos: [{ estornadoEm: '2026-12-02T10:00:00Z' }],
    })
    expect(fatos).toEqual({ notaEmVigor: false, recebidoEmVigor: false, pagoSemNota: false })
    expect(mudancaDeValorPermitida({ ...base, ...fatos })).toEqual({ ok: true })
    expect(fatosFinanceirosDoJob({ notas: [{ estornadoEm: null }], recebimentos: [] }).notaEmVigor).toBe(true)
  })

  it('pago sem nota (T-168): frase própria, antes da de nota ou pagamento; valor igual passa (decisão de 14/12)', () => {
    const fatos = fatosFinanceirosDoJob({
      notas: [],
      recebimentos: [{ estornadoEm: null }],
      baixasSemNota: [{ estornadoEm: null }],
    })
    expect(fatos).toEqual({ notaEmVigor: false, recebidoEmVigor: true, pagoSemNota: true })
    expect(mudancaDeValorPermitida({ ...base, ...fatos })).toEqual({ ok: false, mensagem: MSG_VALOR_PAGO_SEM_NOTA })
    expect(mudancaDeValorPermitida({ ...base, ...fatos, valorPara: 80_000 })).toEqual({ ok: true })
    // Baixa estornada não conta: volta a valer a regra da nota ou do pagamento.
    const estornada = fatosFinanceirosDoJob({
      notas: [],
      recebimentos: [{ estornadoEm: null }],
      baixasSemNota: [{ estornadoEm: '2026-12-10T10:00:00Z' }],
    })
    expect(estornada.pagoSemNota).toBe(false)
    expect(mudancaDeValorPermitida({ ...base, ...estornada })).toEqual({
      ok: false,
      mensagem: MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
    })
    // Desfazer a baixa não destrava (o recebimento dela continua): a frase não manda desfazer (revisão B5, item 2).
    expect(MSG_VALOR_PAGO_SEM_NOTA).not.toContain('desfaça')
    expect(MSG_VALOR_PAGO_SEM_NOTA).toContain('fale com o financeiro')
  })

  it('cabeçalho na mudança (revisão B5, item 1): só os campos de preço mudam', () => {
    const antes = { condicao_pagamento: 'd30', documento_fiscal: 'nf', desconto_pct: 0, obs: null, atualizado_em: 'a' }
    expect(cabecalhoForaDoPreco(antes, { ...antes, desconto_pct: 10, total_manual: 500, atualizado_em: 'b' })).toEqual(
      [],
    )
    expect(
      cabecalhoForaDoPreco(antes, { ...antes, condicao_pagamento: 'd30_60_90', documento_fiscal: 'sem', obs: 'x' }),
    ).toEqual(['condicao_pagamento', 'documento_fiscal', 'obs'])
    // Campo que some ou aparece também conta (nulo e ausente são iguais).
    expect(cabecalhoForaDoPreco({ canal: 'email' }, {})).toEqual(['canal'])
    expect(cabecalhoForaDoPreco({ canal: null }, {})).toEqual([])
    // "Mesmo serviço e par" (revisão C1, item 1): de "Sim" ou vazio para "Não" passa; a volta e o vazio, não.
    expect(cabecalhoForaDoPreco({ mesmo_servico_e_par: true }, { mesmo_servico_e_par: false })).toEqual([])
    expect(cabecalhoForaDoPreco({ mesmo_servico_e_par: null }, { mesmo_servico_e_par: false })).toEqual([])
    expect(cabecalhoForaDoPreco({ mesmo_servico_e_par: false }, { mesmo_servico_e_par: true })).toEqual([
      'mesmo_servico_e_par',
    ])
    expect(cabecalhoForaDoPreco({ mesmo_servico_e_par: true }, { mesmo_servico_e_par: null })).toEqual([
      'mesmo_servico_e_par',
    ])
  })

  it('manter o valor (revisão B5, item 4): só com motivo, sem arquivo a mais e com o valor novo recusado', () => {
    const recebido = { ...base, notaEmVigor: false, recebidoEmVigor: true }
    expect(manterValorPermitido({ ...recebido, temProposta: false, motivo: 'cliente já pagou o sinal' })).toEqual({
      ok: true,
    })
    expect(manterValorPermitido({ ...recebido, pagoSemNota: true, temProposta: false, motivo: 'pago' })).toEqual({
      ok: true,
    })
    expect(manterValorPermitido({ ...recebido, temProposta: false, motivo: '  ' })).toEqual({
      ok: false,
      mensagem: MSG_MANTER_SEM_MOTIVO,
    })
    expect(manterValorPermitido({ ...recebido, temProposta: true, motivo: 'x' })).toEqual({
      ok: false,
      mensagem: MSG_MANTER_COM_PROPOSTA,
    })
    // Nada impede o valor novo (sem nota nem pagamento, ou o valor não muda): é "Cliente aprovou".
    expect(
      manterValorPermitido({ ...base, notaEmVigor: false, recebidoEmVigor: false, temProposta: false, motivo: 'x' }),
    ).toEqual({ ok: false, mensagem: MSG_MANTER_SEM_IMPEDIMENTO })
    expect(manterValorPermitido({ ...recebido, valorPara: base.valorDe, temProposta: false, motivo: 'x' })).toEqual({
      ok: false,
      mensagem: MSG_MANTER_SEM_IMPEDIMENTO,
    })
    expect(PERFIS_QUE_MANTEM_O_VALOR).toEqual(['coordenacao'])
  })

  it('valor negativo ou quebrado é erro de programação', () => {
    expect(() => mudancaDeValorPermitida({ ...base, valorPara: -1 })).toThrow(RangeError)
    expect(() => mudancaDeValorPermitida({ ...base, valorPara: 10.5 })).toThrow(RangeError)
  })
})

describe('parcelasDepoisDaMudanca', () => {
  const p = (numero: number, dias: number, valor: number) => ({ numero, dias, valor })

  it('30/60: a última absorve a diferença', () => {
    expect(parcelasDepoisDaMudanca({ vigentes: [p(2, 60, 50_000), p(1, 30, 50_000)], valorNovo: 110_000 })).toEqual({
      ok: true,
      parcelas: [p(1, 30, 50_000), p(2, 60, 60_000)],
      trocada: p(2, 60, 60_000),
    })
  })

  it('30/60/90 com valor menor', () => {
    const r = parcelasDepoisDaMudanca({
      vigentes: [p(1, 30, 30_000), p(2, 60, 30_000), p(3, 90, 40_000)],
      valorNovo: 80_000,
    })
    expect(r).toMatchObject({ ok: true, trocada: p(3, 90, 20_000) })
  })

  it('sobra exatamente R$ 0,01: passa; não sobra: recusa', () => {
    const vigentes = [p(1, 30, 50_000), p(2, 60, 50_000)]
    expect(parcelasDepoisDaMudanca({ vigentes, valorNovo: 50_001 })).toMatchObject({ ok: true, trocada: p(2, 60, 1) })
    expect(parcelasDepoisDaMudanca({ vigentes, valorNovo: 50_000 })).toEqual({
      ok: false,
      mensagem: MSG_PARCELAS_PASSAM,
    })
    expect(parcelasDepoisDaMudanca({ vigentes: [p(1, 30, 50_000)], valorNovo: 0 })).toEqual({
      ok: false,
      mensagem: MSG_PARCELAS_PASSAM,
    })
  })

  it('sem parcelas gravadas: nada a fazer; última com o mesmo valor: nada a trocar', () => {
    expect(parcelasDepoisDaMudanca({ vigentes: [], valorNovo: 100 })).toEqual({ ok: true, parcelas: [], trocada: null })
    expect(parcelasDepoisDaMudanca({ vigentes: [p(1, 30, 100)], valorNovo: 100 })).toMatchObject({ trocada: null })
  })
})

describe('avisos', () => {
  it('textos sem dinheiro; sem mudar valor nem etapas, sem aviso', () => {
    expect(textoDoAvisoDaMudanca({ tipo: 'aprovada', mudouValor: true, etapasNovas: 0 })).toBe(
      TEXTO_DO_AVISO_VALOR_MUDOU,
    )
    expect(textoDoAvisoDaMudanca({ tipo: 'aprovada', mudouValor: true, etapasNovas: 2 })).toBe(
      TEXTO_DO_AVISO_VALOR_MUDOU_COM_ETAPAS,
    )
    expect(textoDoAvisoDaMudanca({ tipo: 'aprovada', mudouValor: false, etapasNovas: 3 })).toBe(
      TEXTO_DO_AVISO_ETAPAS_NOVAS,
    )
    expect(textoDoAvisoDaMudanca({ tipo: 'aprovada', mudouValor: false, etapasNovas: 0 })).toBeNull()
    expect(textoDoAvisoDaMudanca({ tipo: 'retirada' })).toBe(TEXTO_DO_AVISO_SERVICO_RETIRADO)
    for (const t of [
      TEXTO_DO_AVISO_VALOR_MUDOU,
      TEXTO_DO_AVISO_VALOR_MUDOU_COM_ETAPAS,
      TEXTO_DO_AVISO_ETAPAS_NOVAS,
      TEXTO_DO_AVISO_SERVICO_RETIRADO,
    ]) {
      expect(t).not.toMatch(/R\$|\d/)
    }
  })
})

describe('estruturaDoBanco (o que estrutura_do_job_para_mudanca devolve, parte B3)', () => {
  const fatos = {
    comecado: false,
    concluido: false,
    tem_custo_pago: false,
    tem_custo_registrado: false,
    tem_tj_ativo: false,
  }
  const doBanco = {
    maior_cadeia: 2,
    nota_em_vigor: false,
    recebido_em_vigor: true,
    pago_sem_nota: true,
    itens: [
      {
        id: 's1',
        tem_etapa_viva: true,
        cadeia: 1,
        dividido_por_arquivo: true,
        ...fatos,
        comecado: true,
        destinos: [{ id: 's1-es', tem_etapa_viva: true, ...fatos, comecado: true }],
        arquivos: [
          { id: 'a1', ...fatos, comecado: true, unico_da_parte: true, tem_parcial_viva: false },
          { id: 'a2', ...fatos, unico_da_parte: false, tem_parcial_viva: true },
        ],
      },
      {
        id: 's2',
        tem_etapa_viva: false,
        cadeia: null,
        dividido_por_arquivo: false,
        ...fatos,
        destinos: [],
        arquivos: [],
      },
    ],
  }

  it('lê cada fato para a forma do domínio', () => {
    const e = estruturaDoBanco(doBanco)
    expect(e).toMatchObject({ maiorCadeia: 2, notaEmVigor: false, recebidoEmVigor: true, pagoSemNota: true })
    expect(e.itens[0]).toMatchObject({
      id: 's1',
      temEtapaViva: true,
      cadeia: 1,
      divididoPorArquivo: true,
      comecado: true,
    })
    expect(e.itens[0].destinos).toEqual([
      {
        id: 's1-es',
        temEtapaViva: true,
        comecado: true,
        concluido: false,
        temCustoPago: false,
        temCustoRegistrado: false,
        temTjAtivo: false,
      },
    ])
    expect(e.itens[0].arquivos.map((a) => [a.id, a.comecado, a.unicoDaParte, a.temParcialViva])).toEqual([
      ['a1', true, true, false],
      ['a2', false, false, true],
    ])
    expect(e.itens[1].cadeia).toBeNull()
  })

  it('a estrutura lida classifica como a montada pelo domínio (arquivo com parcial em uso: bloqueado)', () => {
    const o = pedido([simples('s1', { arquivos: [arq('a1'), arq('a2')] }), simples('s2')])
    const c = classificarRetirada({
      alvos: [{ alvo: 'arquivo', id: 'a2' }],
      pedido: o,
      estrutura: estruturaDoBanco(doBanco),
    })
    expect(c).toMatchObject({ classe: 'bloqueada', motivo: MSG_RETIRADA.parcial })
  })

  it('formato diferente é erro: um fato que falta nunca vira "falso"', () => {
    expect(() => estruturaDoBanco(null)).toThrow(MSG_ESTRUTURA_INVALIDA)
    expect(() => estruturaDoBanco({ ...doBanco, nota_em_vigor: 't' })).toThrow(MSG_ESTRUTURA_INVALIDA)
    const { pago_sem_nota: _p, ...semBaixa } = doBanco
    expect(() => estruturaDoBanco(semBaixa)).toThrow(MSG_ESTRUTURA_INVALIDA)
    const semParcial = {
      ...doBanco,
      itens: [{ ...doBanco.itens[0], arquivos: [{ id: 'a1', ...fatos, unico_da_parte: false }] }],
    }
    expect(() => estruturaDoBanco(semParcial)).toThrow(MSG_ESTRUTURA_INVALIDA)
    expect(() => estruturaDoBanco({ ...doBanco, maior_cadeia: -1 })).toThrow(MSG_ESTRUTURA_INVALIDA)
  })
})

describe('as frases do banco (partes B1 e B3) são as do domínio', () => {
  const migracao = (nome: string) => readFileSync(resolve(__dirname, `../../../supabase/migrations/${nome}`), 'utf-8')
  const literal = (t: string) => `'${t.replaceAll("'", "''")}'`

  it('guardar, descartar e a estrutura do job (20261214140000)', () => {
    const sql = migracao('20261214140000_mudanca_do_job_guardar.sql')
    for (const t of [
      MSG_PERFIL_DA_MUDANCA,
      MSG_PROPOSTA_TIRA,
      MSG_PROPOSTA_SEM_MUDANCA,
      MSG_FALTA_COTACAO,
      MSG_OPCOES_SERVICO_A_MAIS,
      MSG_JOB_DESFEITO_NO_CANCELAMENTO,
      MSG_JOB_JA_CANCELADO,
      MSG_JOB_JA_LIBERADO,
    ]) {
      expect(sql).toContain(literal(t))
    }
  })

  it('a parcial em uso (gatilho da B1, 20261214110000)', () => {
    expect(migracao('20261214110000_mudanca_do_job_estrutura.sql')).toContain(literal(MSG_RETIRADA.parcial))
  })

  it.each([
    ['tirar do job e as recusas novas de guardar (B4)', '20261214210000_retirar_do_job.sql'],
    ['tirar do job, correções da revisão B4', '20261214250000_retirar_do_job_correcoes.sql'],
    ['"Cliente aprovou" e a recusa do valor (B5)', '20261215010000_aprovar_mudanca_do_job.sql'],
  ])('%s (%s)', (_, arquivo) => {
    const sql = migracao(arquivo)
    for (const t of [
      ...Object.values(MSG_RETIRADA),
      MSG_PERFIL_DA_MUDANCA,
      MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
      TEXTO_DO_AVISO_SERVICO_RETIRADO,
      MSG_JOB_DESFEITO_NO_CANCELAMENTO,
      MSG_JOB_JA_CANCELADO,
      MSG_JOB_JA_LIBERADO,
    ]) {
      expect(sql).toContain(literal(t))
    }
  })

  it('o "Cliente aprovou" (B5, revisão 20261215020000): pago sem nota, parcelas, cotação, cabeçalho e avisos', () => {
    const sql = migracao('20261215020000_cliente_aprovou_correcoes.sql')
    for (const t of [
      ...CAMPOS_DE_PRECO_DO_PEDIDO,
      MSG_SO_ARQUIVO_IDIOMA_SERVICO_PRECO,
      MSG_PERFIL_MANTER_VALOR,
      MSG_MANTER_SEM_MOTIVO,
      MSG_MANTER_COM_PROPOSTA,
      MSG_MANTER_SEM_IMPEDIMENTO,
      TEXTO_DO_AVISO_VALOR_MANTIDO,
      MSG_VALOR_COM_NOTA_OU_PAGAMENTO,
      MSG_VALOR_PAGO_SEM_NOTA,
      MSG_PARCELAS_PASSAM,
      MSG_FALTA_COTACAO,
      TEXTO_DO_AVISO_VALOR_MUDOU,
      TEXTO_DO_AVISO_VALOR_MUDOU_COM_ETAPAS,
      TEXTO_DO_AVISO_ETAPAS_NOVAS,
    ]) {
      expect(sql).toContain(literal(t))
    }
  })
})
