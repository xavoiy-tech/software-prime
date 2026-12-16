/**
 * T-167: italiano e alemão prontos na hora, com o valor final digitado. Atravessa os módulos do orçamento (item,
 * ações do formulário, cálculo, status, validação, lista, gravação e prazo) com as marcas do catálogo.
 */
import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import { criarCalendario, somarDiasUteis } from '../diasUteis'
import { conferirMudanca } from '../job/mudanca'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import type { ContextoDoFormulario, EstadoDoFormulario } from './formulario'
import { type ContextoDoPrazo, prazoManualPorFornecedor, sincronizarPrazo, situacaoDoPrazo } from './formularioPrazo'
import {
  AVISO_VALOR_ZERADO,
  aceitaValorDaEquipe,
  aplicarPrecosDoCliente,
  definirValorAoCliente,
  escolherFornecedor,
  mudarPrecoDoDestino,
  mudarValorDoFornecedor,
  normalizarValores,
} from './formularioValores'
import {
  deLinhas,
  type ItemGravavel,
  linhasDoEnvio,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
  paraEnvio,
} from './gravacao'
import { type DestinoItem, podeSerDaEquipe, type Servico, valorDaEquipe } from './item'
import { linhaDaLista } from './lista'
import { bloqueioDoOrcamento } from './validacao'
import { frasesDeCobranca, textoDaCotacao } from './valoresDaTela'

const cat = catalogoDeTeste()

let seq = 0
function bloco(de: string, para: string[], extra: Partial<ItemGravavel> = {}, servico: Servico = 'simples') {
  const base = novoItemGravavel(`t${++seq}`, servico, `t${seq}-d`)
  return {
    ...base,
    idiomaOrigem: de,
    destinos: para.map((idioma, k) => ({ ...base.destinos[0], id: `${base.id}-d${k}`, idioma })),
    palavras: 3000,
    quantidadeArquivos: 1,
    formatacao: servico === 'simples' ? ('texto_corrido' as const) : null,
    arquivos: [
      {
        id: `${base.id}-a`,
        nome: 'contrato.docx',
        paginas: 6,
        imagens: 0,
        digitalizado: false,
        palavrasWord: 3000,
        duracaoSegundos: null,
        selecaoPaginas: '',
        palavras: 3000,
      },
    ],
    ...extra,
  } satisfies ItemGravavel
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      clienteId: 'c1',
      consultorId: 'p1',
      prazoTipo: 'ideal',
      prazo: '2026-12-18',
      prazoCliente: '2026-12-21',
      condicaoPagamento: 'd30',
      itens,
      ...resto,
    },
    clienteTexto: 'Maria',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: 'c1',
  }
}

function formulario(): ContextoDoFormulario {
  let n = 0
  return { catalogo: cat, novoId: () => `novo-${++n}` }
}

function calculo(extra: Partial<ContextoDoCalculo> = {}): ContextoDoCalculo {
  return {
    catalogo: cat,
    parametros: {
      padraoApostila: 4500,
      padraoReconhecimento: 1200,
      acrescimoCartorioPct: 10000,
      acrescimoCotacaoPct: 10000,
      taxasArquivo: [],
    },
    cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
    temJob: false,
    ...extra,
  }
}

const digitar = (e: EstadoDoFormulario, centavos: number | null, k = 0, n = 0) =>
  definirValorAoCliente(e, n, k, centavos, formulario()).estado
const calc = (e: EstadoDoFormulario, extra: Partial<ContextoDoCalculo> = {}) => calcularOrcamento(e, calculo(extra))
const cotacaoDe = (e: EstadoDoFormulario, k = 0) => e.orc.itens[0].destinos[k].cotacao
const externos = [{ id: 'f1', nome: 'Ana Souza', ativo: true }]

describe('quem a equipe pode fazer (R1, R2)', () => {
  it('italiano e alemão com português ou idioma interno, e a revisão deles', () => {
    expect(podeSerDaEquipe(item('simples', 'it', ['pt']), 0, cat)).toBe(true)
    expect(podeSerDaEquipe(item('simples', 'pt', ['de']), 0, cat)).toBe(true)
    expect(podeSerDaEquipe(item('simples', 'it', ['en']), 0, cat)).toBe(true)
    expect(podeSerDaEquipe(item('revisao', 'it'), 0, cat)).toBe(true)
  })

  it('com idioma raro, interpretação, apostilamento ou sem as marcas, não', () => {
    expect(podeSerDaEquipe(item('simples', 'it', ['ja']), 0, cat)).toBe(false)
    expect(podeSerDaEquipe(item('simples', 'ja', ['pt']), 0, cat)).toBe(false)
    expect(podeSerDaEquipe(item('interpretacao', 'it', ['pt']), 0, cat)).toBe(false)
    expect(podeSerDaEquipe(item('apostilamento'), 0, cat)).toBe(false)
    const semMarca = catalogoDeTeste({ it: { valorFechado: false } })
    expect(podeSerDaEquipe(item('simples', 'it', ['pt']), 0, semMarca)).toBe(false)
  })

  it('o valor só vale maior que zero e sem fornecedor', () => {
    const com = (cotacao: DestinoItem['cotacao']) => {
      const it = item('simples', 'it', ['pt'])
      it.destinos[0].cotacao = cotacao
      return valorDaEquipe(it, 0, cat)
    }
    const base = { fornecedorValor: null, estimada: false }
    expect(com({ ...base, valorFechado: 50000 })).toBe(50000)
    expect(com({ ...base, valorFechado: 0 })).toBeNull()
    expect(com({ ...base, valorFechado: null })).toBeNull()
    expect(com({ ...base, valorFechado: 50000, comFornecedor: true })).toBeNull()
    expect(com({ ...base, fornecedorValor: 100, valorFechado: 50000 })).toBeNull()
    expect(com(null)).toBeNull()
  })
})

describe('estados do orçamento (R4, R6)', () => {
  const vazio = () => estado([bloco('it', ['pt'])])

  it('sem nada digitado, aguarda o fornecedor e pede o valor ao cliente ou o do fornecedor', () => {
    const c = calc(vazio())
    expect(c.status).toBe('Aguardando informação do fornecedor')
    expect(bloqueioDoOrcamento(c.paraValidar, { ...regras(), valores: c.valores })?.mensagem).toBe(
      'Valores: informe o valor ao cliente de Tradução Simples (Italiano → Português), ou o do fornecedor',
    )
  })

  it('só com o valor da equipe, fica pronto para envio com o total digitado, sem acréscimo', () => {
    const c = calc(digitar(vazio(), 50000))
    expect(c.status).toBe('Pronto para envio')
    expect(c.total?.total).toBe(50000)
    expect(c.valores.valorAoClienteDaCotacao(0, 0)).toBe(50000)
    expect(c.faltaAoSalvar).toBeNull()
  })

  it('português para alemão também', () => {
    expect(calc(digitar(estado([bloco('pt', ['de'])]), 40000)).status).toBe('Pronto para envio')
  })

  it('com o valor mas sem prazo, fica a completar', () => {
    const e = digitar(estado([bloco('it', ['pt'])], { prazoTipo: null, prazo: null, prazoCliente: null }), 50000)
    expect(calc(e).status).toBe('A completar')
  })

  it('escolher o fornecedor apaga o valor e volta a aguardar; depois o caminho é o de sempre', () => {
    const comFornecedor = escolherFornecedor(digitar(vazio(), 50000), 0, 0, { id: 'f1' }, externos, formulario()).estado
    expect(cotacaoDe(comFornecedor)?.valorClienteManual).toBeNull()
    expect(calc(comFornecedor).status).toBe('Aguardando informação do fornecedor')
    const respondido = mudarValorDoFornecedor(comFornecedor, 0, 0, 30000, formulario()).estado
    expect(calc(respondido).total?.total).toBe(60000)
    // Com fornecedor, "Valor ao cliente" volta a ser o acréscimo.
    expect(cotacaoDe(digitar(respondido, 45000))).toMatchObject({ acrescimoPct: 5000, valorClienteManual: null })
  })

  it('digitar o valor do fornecedor, sem escolher quem, também apaga o valor da equipe', () => {
    const e = mudarValorDoFornecedor(digitar(vazio(), 50000), 0, 0, 20000, formulario()).estado
    expect(cotacaoDe(e)).toMatchObject({ fornecedorValor: 20000, valorClienteManual: null })
    expect(aceitaValorDaEquipe(e.orc.itens[0], 0, cat)).toBe(false)
  })

  it('zero é recusado e apagar volta a aguardar', () => {
    const e = digitar(vazio(), 50000)
    const zero = definirValorAoCliente(e, 0, 0, 0, formulario())
    expect(zero.aviso).toBe(AVISO_VALOR_ZERADO)
    expect(zero.estado).toBe(e)
    expect(calc(digitar(e, null)).status).toBe('Aguardando informação do fornecedor')
    expect(digitar(vazio(), null).orc.itens[0].destinos[0].cotacao).toBeNull()
  })

  it('trocar para um idioma que não permite apaga o valor', () => {
    const e = digitar(vazio(), 50000)
    const troca = (destino: string) => {
      const it = e.orc.itens[0]
      const novo = { ...it, destinos: [{ ...it.destinos[0], idioma: destino }] }
      return normalizarValores({ ...e, orc: { ...e.orc, itens: [novo] } }, cat)
    }
    expect(cotacaoDe(troca('ja'))?.valorClienteManual).toBeNull()
    expect(cotacaoDe(troca('en'))?.valorClienteManual).toBe(50000)
    expect(normalizarValores(e, cat)).toBe(e)
  })

  it('italiano para japonês não aceita valor sem fornecedor', () => {
    const e = estado([bloco('it', ['ja'])])
    expect(digitar(e, 50000)).toBe(e)
  })

  it('dois destinos, só o italiano preenchido: os outros continuam como antes', () => {
    const e = estado([bloco('en', ['pt', 'it'])])
    const preco = e.orc.itens[0].destinos.map((d, k) => (k === 0 ? { ...d, preco: 1000 } : d))
    const comPreco = { ...e, orc: { ...e.orc, itens: [{ ...e.orc.itens[0], destinos: preco }] } }
    expect(calc(comPreco).status).toBe('Aguardando informação do fornecedor')
    const c = calc(digitar(comPreco, 50000, 1))
    expect(c.status).toBe('Pronto para envio')
    expect(c.total?.total).toBe(30000 + 50000)
  })

  it('juramentada física sem o envio continua aguardando', () => {
    const jur = bloco(
      'it',
      ['pt'],
      {
        entrega: 'fisico',
        extras: { ...bloco('it', ['pt']).extras, envio: { meio: 'motoboy', valor: null, diasUteis: 1 } },
      },
      'juramentada',
    )
    expect(calc(digitar(estado([jur]), 50000)).status).toBe('Aguardando informação do fornecedor')
  })
})

describe('o total leva os extras, a urgência, o desconto e o mínimo (R5)', () => {
  const pronto = (resto: Partial<OrcamentoGravavel> = {}, extra: Partial<ItemGravavel> = {}) =>
    digitar(estado([bloco('it', ['pt'], extra)], resto), 10001)

  it('formatação soma por fora', () => {
    const e = pronto({}, { formatacao: 'diagramacao', paginas: 6, precoFormatacao: 100000 })
    expect(calc(e).total?.total).toBe(10001 + 6000)
  })

  it('urgência e desconto em centavos', () => {
    expect(calc(pronto({ urgente: true, urgenciaPct: 5000 })).total?.total).toBe(15002)
    expect(calc(pronto({ descontoTipo: 'pct', descontoPct: 1000 })).total?.total).toBe(9001)
  })

  it('o mínimo do cliente vale', () => {
    const cliente = { nome: 'Maria', tipo: 'pf' as const, moeda: 'BRL' as const, valorMinimo: 18000, solicitantes: [] }
    expect(calc(pronto(), { cliente }).total?.total).toBe(18000)
  })
})

describe('lista e gravação', () => {
  it('a lista mostra o mesmo status e valor da janela', () => {
    for (const e of [estado([bloco('it', ['pt'])]), digitar(estado([bloco('it', ['pt'])]), 50000)]) {
      const c = calc(e)
      const l = linhaDaLista(
        {
          id: 'o1',
          numero: 1,
          numeroLegado: null,
          validar: c.paraValidar,
          consultorNome: null,
          moeda: 'BRL',
          recebidoEm: null,
          enviadoEm: null,
          entrega: { data: null, hora: null, tipo: null },
          totaisPorOpcao: c.totaisPorOpcao,
          previa: false,
          documentoFinalEm: null,
          documentoFinalNoJobEm: null,
          valorRevisto: false,
          consultorId: 'p1',
          atendenteDoClienteId: null,
          comercialDoJobAusente: false,
          job: null,
        },
        { ...regras(), hoje: '2026-12-14', semRespostaDias: 30 },
      )
      expect(l?.status).toBe(c.status)
      expect(l?.valores[0].valor).toBe(c.totaisPorOpcao[0])
    }
  })

  it('salvar e reabrir mantém o valor, sem fornecedor e em reais', () => {
    const e = digitar(estado([bloco('it', ['pt'])]), 50000)
    let n = 0
    const dados = paraEnvio(e.orc, [50000], () => `opc-${++n}`)
    expect(dados.opcoes[0].itens[0].destinos[0].cotacao).toMatchObject({
      fornecedor_id: null,
      fornecedor_moeda: 'BRL',
      valor_cliente_manual: '500.00',
    })
    const volta = deLinhas(linhasDoEnvio(dados, { id: 'o1', numero: 1, atualizadoEm: '2026-12-14T12:00:00Z' }))
    expect(calc({ ...e, orc: volta }).status).toBe('Pronto para envio')
    expect(volta.itens[0].destinos[0].cotacao?.valorClienteManual).toBe(50000)
  })

  it('serviço a mais em italiano entra na mudança do pedido com o valor da equipe', () => {
    const atual = digitar(estado([bloco('it', ['pt'])]), 50000)
    const novo = bloco('pt', ['de'])
    const proposta = (e: EstadoDoFormulario) =>
      conferirMudanca({ pedidoAtual: atual.orc, proposta: e.orc, catalogo: cat })
    const semValor = { ...atual, orc: { ...atual.orc, itens: [...atual.orc.itens, novo] } }
    expect(proposta(semValor).ok).toBe(false)
    expect(proposta(digitar(semValor, 20000, 0, 1)).ok).toBe(true)
  })
})

describe('prazo (R7)', () => {
  const ctx: ContextoDoPrazo = {
    catalogo: cat,
    parametros: { laudasPorDia: 20, paginasPorDia: 30, minutosPorDia: 5, folgaPrazoClienteDu: 1, horaPadrao: '18:00' },
    hoje: '2026-10-30',
    calendario: criarCalendario(),
  }
  const semDias = () => estado([bloco('it', ['pt'])], { prazo: null, prazoCliente: null })

  it('com o valor digitado o prazo é sugerido pelas laudas, pulando o feriado, e somem os avisos de fornecedor', () => {
    const antes = sincronizarPrazo(semDias(), ctx)
    expect(antes.orc.prazo).toBeNull()
    expect(situacaoDoPrazo(antes.orc, ctx).sugestao.tipo).toBe('manual_fornecedor')
    const depois = sincronizarPrazo(digitar(antes, 50000), ctx)
    expect(depois.orc.prazoDias).toBe(2)
    expect(depois.orc.prazo).toBe(somarDiasUteis('2026-10-30', 2, ctx.calendario))
    expect(depois.orc.prazo).toBe('2026-11-04')
    expect(situacaoDoPrazo(depois.orc, ctx).fornecedores).toEqual([])
  })

  it('a ordem das seções não muda ao digitar o valor', () => {
    expect(prazoManualPorFornecedor(semDias().orc, ctx)).toBe(true)
    expect(prazoManualPorFornecedor(digitar(semDias(), 50000).orc, ctx)).toBe(true)
  })
})

function regras() {
  return { catalogo: cat, padroesCartorio: { apostila: 4500, reconhecimento: 1200 } }
}

describe('pares sem português (R3)', () => {
  const precos = [
    {
      servico: 'simples' as const,
      direcao: 'traducao' as const,
      idiomaOrigem: 'en',
      idiomaDestino: 'fr',
      valor: 10000,
      unidade: 'lauda' as const,
    },
  ]

  it('inglês → francês não recebe preço nem da tabela do cliente; vale o valor final ou o fornecedor', () => {
    const e = estado([bloco('en', ['fr'])])
    const sugerido = aplicarPrecosDoCliente(e, { cliente: { precos, moeda: 'BRL' }, catalogo: cat }).estado
    expect(sugerido.orc.itens[0].destinos[0].preco).toBeNull()
    expect(calc(e).status).toBe('Aguardando informação do fornecedor')
    expect(calc(digitar(e, 50000)).status).toBe('Pronto para envio')
    expect(calc(digitar(e, 50000)).total?.total).toBe(50000)
  })

  it('dois destinos (es e fr a partir de en): o espanhol é por preço e o francês pelo valor digitado', () => {
    const base = bloco('en', ['es', 'fr'])
    const destinos = base.destinos.map((d, k) => (k === 0 ? { ...d, preco: 1000 } : d))
    const e = estado([{ ...base, destinos }])
    expect(calc(e).status).toBe('Aguardando informação do fornecedor')
    const c = calc(digitar(e, 50000, 1))
    expect(c.status).toBe('Pronto para envio')
    expect(c.total?.total).toBe(30000 + 50000)
  })
})

describe('a legendagem marcada não sai de graça', () => {
  const PEDE_LEGENDA = 'Valores: informe o valor da legendagem'
  const simplesComVideo = (de: string, para: string) => {
    const base = bloco(de, [para])
    const video = { ...base.arquivos[0], nome: 'entrevista.mp4', duracaoSegundos: 600 }
    return { ...base, arquivos: [video], legenda: true, legendaTipo: 'srt' as const, minutosLegenda: 10 }
  }
  const video = (de: string, para: string) => ({
    ...bloco(de, [para], {}, 'video'),
    videos: [{ duracaoSeg: 600 }],
    legenda: true,
    legendaTipo: 'srt' as const,
  })
  const comLegenda = (e: EstadoDoFormulario) => mudarPrecoDoDestino(e, 0, 0, 'precoLegendaMinuto', 50000).estado

  it.each([
    ['simples inglês → francês', () => simplesComVideo('en', 'fr')],
    ['simples espanhol → francês', () => simplesComVideo('es', 'fr')],
    ['simples italiano → português', () => simplesComVideo('it', 'pt')],
    ['vídeo inglês → francês', () => video('en', 'fr')],
    ['vídeo português → alemão', () => video('pt', 'de')],
  ])('%s: o valor final não inclui a legenda, que continua sendo pedida', (_, novo) => {
    const so = calc(digitar(estado([novo()]), 50000))
    expect(so.status).toBe('A completar')
    expect(so.faltaAoSalvar?.mensagem).toContain(PEDE_LEGENDA)
    expect(so.faltaAoSalvar?.campo).toMatchObject({ nome: 'precoLegenda', item: 0 })

    const completo = calc(comLegenda(digitar(estado([novo()]), 50000)))
    expect(completo.status).toBe('Pronto para envio')
    // 50.000 da tradução + 10 minutos × R$ 5,00 de legenda.
    expect(completo.total?.total).toBe(55000)
  })

  it('par sem português com fornecedor: a legenda continua pedida, como antes', () => {
    const escolhido = escolherFornecedor(
      estado([simplesComVideo('en', 'fr')]),
      0,
      0,
      { id: 'f1' },
      externos,
      formulario(),
    ).estado
    const e = mudarValorDoFornecedor(escolhido, 0, 0, 30000, formulario()).estado
    expect(calc(e).status).toBe('A completar')
    expect(calc(e).faltaAoSalvar?.mensagem).toContain(PEDE_LEGENDA)
    expect(calc(comLegenda(e)).status).toBe('Pronto para envio')
  })

  // T-174 (resposta 13 da rodada 5): vale em qualquer caminho de cotação, também com fornecedor e em idioma raro.
  it.each([
    ['italiano', 'it', 'pt'],
    ['alemão', 'pt', 'de'],
    ['japonês só com fornecedor', 'ja', 'pt'],
  ])('%s com fornecedor e legenda marcada: sem o valor da legendagem o orçamento fica "A completar"', (_, de, para) => {
    const e = mudarValorDoFornecedor(estado([simplesComVideo(de, para)]), 0, 0, 30000, formulario()).estado
    expect(calc(e).status).toBe('A completar')
    expect(calc(e).faltaAoSalvar?.mensagem).toContain(PEDE_LEGENDA)
    expect(calc(e).faltaAoSalvar?.campo).toMatchObject({ nome: 'precoLegenda', item: 0 })
    expect(calc(comLegenda(e)).status).toBe('Pronto para envio')
  })

  it('vídeo em idioma de cotação com fornecedor: a legendagem também é pedida', () => {
    for (const [de, para] of [
      ['it', 'pt'],
      ['pt', 'de'],
      ['ja', 'pt'],
    ]) {
      const e = mudarValorDoFornecedor(estado([video(de, para)]), 0, 0, 30000, formulario()).estado
      expect(calc(e).faltaAoSalvar?.mensagem).toContain('legendagem')
    }
  })

  it('sem legendagem marcada nada muda: o valor do fornecedor basta', () => {
    for (const de of ['it', 'ja']) {
      const sem = { ...simplesComVideo(de, 'pt'), legenda: false, legendaTipo: null, minutosLegenda: null }
      const e = mudarValorDoFornecedor(estado([sem]), 0, 0, 30000, formulario()).estado
      expect(calc(e).faltaAoSalvar).toBeNull()
    }
  })

  it('o valor da legendagem zero é recusado (precisa ser maior que zero)', () => {
    const e = mudarValorDoFornecedor(estado([simplesComVideo('it', 'pt')]), 0, 0, 30000, formulario()).estado
    const zero = mudarPrecoDoDestino(e, 0, 0, 'precoLegendaMinuto', 0).estado
    expect(calc(zero).status).toBe('A completar')
    expect(calc(zero).faltaAoSalvar?.mensagem).toContain(PEDE_LEGENDA)
  })
})

describe('frases da tela', () => {
  const cliente = { nome: 'Acme', moeda: 'BRL' as const, precos: [], valorMinimo: null }
  const frases = (e: EstadoDoFormulario) => frasesDeCobranca(calc(e), cliente, cat)

  it('italiano e alemão não saem como idioma que depende do fornecedor', () => {
    expect(frases(estado([bloco('it', ['pt']), bloco('pt', ['de'])]))).toEqual([
      'Sem preço automático em Italiano → Português e Português → Alemão: digite o valor final ou escolha o fornecedor para cotar fora.',
    ])
    expect(frases(estado([bloco('it', ['pt']), bloco('ja', ['pt'])]))[1]).toBe(
      'Os outros idiomas dependem da consulta ao fornecedor.',
    )
  })

  it('com o valor da equipe, o aviso de prazo do fornecedor não aparece', () => {
    const e = digitar(estado([bloco('it', ['pt'])], { prazo: '2026-12-15' }), 50000)
    const item0 = e.orc.itens[0]
    const d = item0.destinos[0]
    const comPrazo = {
      ...d,
      cotacao: d.cotacao ? { ...d.cotacao, fornecedorPrazoDu: 20 } : null,
    }
    const com = estado([{ ...item0, destinos: [comPrazo] }], { prazo: '2026-12-15' })
    const texto = textoDaCotacao(
      com,
      calc(com),
      0,
      0,
      { acrescimoCotacaoPct: 10000 },
      {
        hoje: '2026-12-14',
        calendario: criarCalendario(),
      },
    )
    expect(texto).toMatchObject({ valorAoCliente: 50000, avisoDoPrazo: null, nossoValor: null })
  })
})
