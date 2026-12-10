import { describe, expect, it } from 'vitest'
import type { ClienteCadastro } from '../clientes'
import { MSG_PARCELAS } from '../parcelas'
import type { EstadoDoFormulario } from './formulario'
import { escolherCliente, escolherTipoDoClienteNovo } from './formularioCabecalho'
import { faltaAindaVale, traduzirErroDaGravacao } from './formularioGravacao'
import {
  type CadastrosDasParcelas,
  comParcelasParaSalvar,
  faltaDasParcelas,
  marcarParcelasCombinadas,
  mudarParcelaCombinada,
  parcelasEstaoMarcadas,
  parcelasParaSalvar,
  parcelasSoParaLer,
  prazosParaCombinar,
  resumoDaUltimaParcela,
} from './formularioParcelas'
import { mudarCondicao } from './formularioValores'
import { deLinhas, type LinhaOrcamento, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import { MSG_PARCELAS_DO_ORCAMENTO } from './parcelasDoOrcamento'

const cliente = (id: string, tipo: ClienteCadastro['tipo'] = 'pj') =>
  ({ id, tipo, nome: id, solicitantes: [] }) as unknown as ClienteCadastro

const CONDICOES = [
  { codigo: '30_60', nome: '30/60', modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60] },
  { codigo: '30_60_90', nome: '30/60/90', modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] },
  { codigo: '30', nome: '30 dias', modo: 'nota', dias: 30, foraOMes: false },
  { codigo: 'avista', nome: 'À vista', modo: 'antecipado', dias: 0, foraOMes: false, parcelasDias: null },
] as const

const cad = (
  clientes: ClienteCadastro[] = [cliente('c1'), cliente('c2'), cliente('pf1', 'pf')],
): CadastrosDasParcelas => ({
  condicoes: CONDICOES,
  clientes,
})

function estado(orc: Partial<OrcamentoGravavel> = {}, extra: Partial<EstadoDoFormulario> = {}): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), clienteId: 'c1', condicaoPagamento: '30_60_90', ...orc },
    clienteTexto: '',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
    documentoFinal: null,
    ...extra,
  }
}

const TRES = [
  { numero: 1, valor: 100000 },
  { numero: 2, valor: 120000 },
  { numero: 3, valor: null },
]

describe('quem pode combinar parcelas (P-47)', () => {
  it('condição com prazos, cliente empresa, orçamento comum: devolve os prazos', () => {
    expect(prazosParaCombinar(estado(), cad())).toEqual([30, 60, 90])
    expect(prazosParaCombinar(estado({ condicaoPagamento: '30_60' }), cad())).toEqual([30, 60])
  })

  it('sem caixa: condição de uma parcela, à vista, sem condição, pessoa física, orçamento interno', () => {
    expect(prazosParaCombinar(estado({ condicaoPagamento: '30' }), cad())).toBeNull()
    expect(prazosParaCombinar(estado({ condicaoPagamento: 'avista' }), cad())).toBeNull()
    expect(prazosParaCombinar(estado({ condicaoPagamento: null }), cad())).toBeNull()
    expect(prazosParaCombinar(estado({ clienteId: 'pf1' }), cad())).toBeNull()
    expect(prazosParaCombinar(estado({ jobOriginalId: 'job-1' }), cad())).toBeNull()
  })

  it('cliente novo digitado como pessoa física não tem caixa', () => {
    const e = estado({ clienteId: null }, { clienteTipoNovo: 'pf' })
    expect(prazosParaCombinar(e, cad())).toBeNull()
    expect(prazosParaCombinar({ ...e, clienteTipoNovo: 'pj' }, cad())).toEqual([30, 60, 90])
  })
})

describe('marcar e digitar', () => {
  it('marcar cria uma linha por parcela, todas sem valor; desmarcar apaga tudo', () => {
    const marcado = marcarParcelasCombinadas(estado(), true, cad()).estado
    expect(marcado.orc.parcelas).toEqual([
      { numero: 1, valor: null },
      { numero: 2, valor: null },
      { numero: 3, valor: null },
    ])
    expect(parcelasEstaoMarcadas(marcado, cad())).toBe(true)
    const digitado = mudarParcelaCombinada(marcado, 1, 100000).estado
    expect(digitado.orc.parcelas[0]).toEqual({ numero: 1, valor: 100000 })
    expect(marcarParcelasCombinadas(digitado, false, cad()).estado.orc.parcelas).toEqual([])
  })

  it('marcar quando não pode (pessoa física) não faz nada', () => {
    const e = estado({ clienteId: 'pf1' })
    expect(marcarParcelasCombinadas(e, true, cad()).estado).toBe(e)
  })

  it('a última parcela não aceita valor', () => {
    const marcado = marcarParcelasCombinadas(estado(), true, cad()).estado
    expect(mudarParcelaCombinada(marcado, 3, 5000).estado).toBe(marcado)
    expect(mudarParcelaCombinada(marcado, 9, 5000).estado).toBe(marcado)
  })

  it('parcelas de outro tamanho (prazos da condição mudaram) aparecem desmarcadas', () => {
    const velho = estado({
      parcelas: [
        { numero: 1, valor: 100000 },
        { numero: 2, valor: null },
      ],
    })
    expect(parcelasEstaoMarcadas(velho, cad())).toBe(false)
  })
})

describe('o que o salvar envia (revisão do #162)', () => {
  it('caixa marcada e casando com a condição: as digitadas', () => {
    expect(parcelasParaSalvar(estado({ parcelas: TRES }), cad())).toEqual(TRES)
  })

  it('cliente virou pessoa física: lista vazia, mesmo com parcelas no estado', () => {
    const e = estado({ clienteId: 'pf1', parcelas: TRES })
    expect(parcelasParaSalvar(e, cad())).toEqual([])
    expect(comParcelasParaSalvar(e, cad()).orc.parcelas).toEqual([])
  })

  it('a condição mudou de prazos no cadastro: lista vazia', () => {
    expect(parcelasParaSalvar(estado({ condicaoPagamento: '30_60', parcelas: TRES }), cad())).toEqual([])
    expect(parcelasParaSalvar(estado({ condicaoPagamento: '30', parcelas: TRES }), cad())).toEqual([])
  })

  it('sem combinar: lista vazia e o estado não muda', () => {
    const e = estado()
    expect(parcelasParaSalvar(e, cad())).toEqual([])
    expect(comParcelasParaSalvar(e, cad())).toBe(e)
  })
})

describe('falta ao salvar (P-48)', () => {
  it('valor vazio em parcela que não é a última', () => {
    expect(
      faltaDasParcelas([
        { numero: 1, valor: null },
        { numero: 2, valor: null },
      ]),
    ).toBe(MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores)
  })

  it('valor zero', () => {
    expect(
      faltaDasParcelas([
        { numero: 1, valor: 0 },
        { numero: 2, valor: null },
      ]),
    ).toBe(MSG_PARCELAS.maiorQueZero)
  })

  it('completas ou sem combinar: nada falta', () => {
    expect(
      faltaDasParcelas([
        { numero: 1, valor: 100 },
        { numero: 2, valor: null },
      ]),
    ).toBeNull()
    expect(faltaDasParcelas([])).toBeNull()
  })
})

describe('última parcela e avisos (P-49)', () => {
  it('sem opções: mostra o que sobra', () => {
    const r = resumoDaUltimaParcela(TRES, [{ rotulo: '', total: 300000 }], false)
    expect(r.opcoes[0].valor).toBe(80000)
    expect(r.avisos).toEqual([])
  })

  it('sem opções e soma que não deixa sobra: avisa com a frase da soma', () => {
    const r = resumoDaUltimaParcela(TRES, [{ rotulo: '', total: 220000 }], false)
    expect(r.opcoes[0].valor).toBeNull()
    expect(r.avisos).toHaveLength(1)
    expect(r.avisos[0]).toMatch(/^A soma das parcelas .* precisa ficar abaixo do valor aprovado/)
  })

  it('com opções: a última de cada uma e o aviso só na que não tem sobra', () => {
    const r = resumoDaUltimaParcela(
      [
        { numero: 1, valor: 100000 },
        { numero: 2, valor: 100000 },
        { numero: 3, valor: null },
      ],
      [
        { rotulo: 'Opção 1', total: 300000 },
        { rotulo: 'Opção 2', total: 150000 },
      ],
      true,
    )
    expect(r.opcoes.map((o) => o.valor)).toEqual([100000, null])
    expect(r.avisos).toEqual(['Na Opção 2 a soma das parcelas passa do valor.'])
  })

  it('parcelas incompletas não têm sobra nem aviso', () => {
    const r = resumoDaUltimaParcela(
      [
        { numero: 1, valor: null },
        { numero: 2, valor: null },
        { numero: 3, valor: null },
      ],
      [{ rotulo: '', total: 300000 }],
      false,
    )
    expect(r).toEqual({ opcoes: [], avisos: [] })
  })
})

describe('trocar condição, cliente ou tipo apaga as parcelas (P-52)', () => {
  it('outra condição apaga; a mesma não', () => {
    const e = estado({ parcelas: TRES, condicaoDias: 30 })
    const novas = mudarCondicao(e, { codigo: '30_60', dias: null, texto: null }, CONDICOES as never).estado
    expect(novas.orc.parcelas).toEqual([])
    expect(mudarCondicao(e, { codigo: '30_60_90', dias: null, texto: null }, CONDICOES as never).estado).toBe(e)
  })

  it('outro cliente da mesma condição também apaga', () => {
    const e = estado({ parcelas: TRES })
    expect(escolherCliente(e, 'c2', 'c2', [cliente('c1'), cliente('c2')]).orc.parcelas).toEqual([])
  })

  it('o mesmo cliente não apaga', () => {
    const e = estado({ parcelas: TRES })
    expect(escolherCliente(e, 'c1', 'c1', [cliente('c1')]).orc.parcelas).toEqual(TRES)
  })

  it('digitar um nome que ainda não é cliente cadastrado não apaga', () => {
    const e = estado({ parcelas: TRES })
    expect(escolherCliente(e, 'Acm', null, [cliente('c1')]).orc.parcelas).toEqual(TRES)
  })

  it('tipo do cliente novo muda: apaga', () => {
    const e = estado({ clienteId: null, parcelas: TRES })
    expect(escolherTipoDoClienteNovo(e, 'pf', []).orc.parcelas).toEqual([])
  })
})

describe('leitura do banco', () => {
  it('orcamento_parcelas volta ao estado em centavos, na ordem, a última sem valor', () => {
    const linha = {
      moeda: 'BRL',
      orcamento_opcoes: [],
      orcamento_parcelas: [
        { numero: 2, valor: '1200.00' },
        { numero: 3, valor: null },
        { numero: 1, valor: 1000 },
      ],
    } as unknown as LinhaOrcamento
    expect(deLinhas(linha).parcelas).toEqual(TRES)
  })

  it('leitura sem parcelas: lista vazia', () => {
    expect(deLinhas({ moeda: 'BRL', orcamento_opcoes: [] } as unknown as LinhaOrcamento).parcelas).toEqual([])
  })
})

describe('frases na tela', () => {
  it('a falta das parcelas continua enquanto o campo está vazio e some quando se corrige', () => {
    const f = { mensagem: MSG_PARCELAS_DO_ORCAMENTO.valorDasAnteriores, origem: 'salvar' as const }
    const base = { faltaAoSalvar: null, erro: null, faltaParaReservar: null }
    expect(faltaAindaVale(f, { ...base, faltaDasParcelas: f.mensagem })).toBe(true)
    expect(faltaAindaVale(f, { ...base, faltaDasParcelas: null })).toBe(false)
  })

  it('a recusa do banco por falta de sobra aparece como a frase dele, sem troca', () => {
    const mensagem =
      'A soma das parcelas (R$ 3.000,00) precisa ficar abaixo do valor aprovado (R$ 3.000,00). Corrija as parcelas do orçamento.'
    expect(traduzirErroDaGravacao({ code: 'P0001', message: mensagem }, false).mensagem).toBe(mensagem)
  })
})

describe('depois de "Recebi o documento final" (revisão do #166)', () => {
  it('as parcelas só se leem: esse salvar não as grava', () => {
    const e = estado({ parcelas: TRES })
    expect(parcelasSoParaLer(e, false)).toBe(false)
    expect(parcelasSoParaLer(e, true)).toBe(true)
    expect(parcelasSoParaLer({ ...e, documentoFinal: { valorAntes: 300000 } as never }, false)).toBe(true)
  })
})
