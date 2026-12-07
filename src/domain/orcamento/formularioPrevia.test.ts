import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import type { Perfil } from '../equipe'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { definirNomesDosArquivos, type EstadoDoFormulario, normalizar } from './formulario'
import { envioDoFormulario } from './formularioGravacao'
import {
  acrescentarPaginaPrevista,
  ajustarRascunhoRecuperado,
  alterarPaginaPrevista,
  desfechoDoDocumentoFinal,
  iniciarDocumentoFinal,
  instrucaoDoDocumentoFinal,
  itemAceitaPaginasPrevistas,
  laudasDoCliente,
  linhasDePaginasPrevistas,
  marcarPrevia,
  montarEnvioDocumentoFinal,
  mostraCaixaDaPrevia,
  podeReceberDocumentoFinal,
  removerPaginaPrevista,
  resumoDasPrevistas,
  type SituacaoParaDocumentoFinal,
  TITULO_DAS_LAUDAS,
  valorAntesDoDocumentoFinal,
} from './formularioPrevia'
import { AVISO_MOEDA_NO_DOCUMENTO_FINAL, mudarMoeda } from './formularioValores'
import {
  type ItemGravavel,
  MARCOS_VAZIOS,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
  type PaginaPrevista,
} from './gravacao'
import type { Servico } from './item'
import { dadosDaPrevia, limparPaginasPrevistasVazias, textoOrcamentoPrevio } from './previa'
import { criarRascunho, lerRascunho } from './rascunho'

let seq = 0
const novoId = () => `id-${++seq}`
const ctx = { novoId }
// O dinheiro formatado usa espaço que não quebra; aqui compara como texto comum.
const espacos = (t: string) => t.replace(/\s/g, ' ')

const pagina = (descricao: string, paginas: number | null, palavras: number | null): PaginaPrevista => ({
  id: novoId(),
  descricao,
  paginas,
  palavras,
})

function bloco(servico: Servico = 'simples', extra: Partial<ItemGravavel> = {}): ItemGravavel {
  const base = novoItemGravavel(novoId(), servico, novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: 'en',
    destinos: [{ ...base.destinos[0], idioma: 'pt', preco: 1000 }], // R$ 0,10 por palavra
    palavras: 1000,
    quantidadeArquivos: 1,
    formatacao: 'nao_aplicavel',
    ...extra,
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      id: 'orc-1',
      atualizadoEm: '2026-12-07T10:00:00+00:00',
      clienteId: 'c1',
      consultorId: 'p1',
      prazoTipo: 'data',
      prazo: '2026-12-20',
      condicaoPagamento: 'avista',
      previa: true,
      idsDasOpcoes: ['op-1', 'op-2', 'op-3'],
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
const calcular = (e: EstadoDoFormulario) => calcularOrcamento(e, contexto)
const previstasDe = (e: EstadoDoFormulario, n = 0) => e.orc.itens[n].paginasPrevistas

describe('quem aceita páginas previstas (R2)', () => {
  it('traduções e revisão sim; interpretação, apostilamento, vídeo e transcrição não', () => {
    for (const s of ['simples', 'juramentada', 'certificada', 'revisao'] as const)
      expect(itemAceitaPaginasPrevistas(s)).toBe(true)
    for (const s of ['interpretacao', 'apostilamento', 'video', 'transcricao'] as const)
      expect(itemAceitaPaginasPrevistas(s)).toBe(false)
  })

  it('serviço que não aceita não recebe linha', () => {
    const e = estado([bloco('transcricao')])
    expect(acrescentarPaginaPrevista(e, 0, ctx).estado).toBe(e)
    expect(alterarPaginaPrevista(e, 0, 0, { paginas: 2 }, ctx).estado).toBe(e)
  })
})

describe('caixa "Orçamento prévio" (R1, R4)', () => {
  it('desmarcar limpa as páginas previstas de todos os itens; marcar de novo começa vazio', () => {
    const e = estado([1, 2, 3].map(() => bloco('simples', { paginasPrevistas: [pagina('Apostila', 1, 100)] })))
    const sem = marcarPrevia(e, false).estado
    expect(sem.orc.previa).toBe(false)
    expect(sem.orc.itens.map((it) => it.paginasPrevistas)).toEqual([[], [], []])
    const de_novo = marcarPrevia(sem, true).estado
    expect(de_novo.orc.previa).toBe(true)
    expect(de_novo.orc.itens.map((it) => it.paginasPrevistas)).toEqual([[], [], []])
  })

  it('marcar não cria dado; a tela mostra uma linha em branco', () => {
    const e = marcarPrevia(estado([bloco()], { previa: false }), true).estado
    expect(previstasDe(e)).toEqual([])
    expect(linhasDePaginasPrevistas(e.orc.itens[0])).toEqual([{ descricao: '', paginas: null, palavras: null }])
  })

  it('entre o "Recebi o documento final" e a gravação a prévia não volta', () => {
    const e = iniciarDocumentoFinal(estado([bloco()]), 10000)
    expect(marcarPrevia(e, true).estado).toBe(e)
  })
})

describe('depois do documento final registrado', () => {
  const marcos = { ...MARCOS_VAZIOS, documentoFinalEm: '2026-12-07T15:00:00+00:00' }

  it('a caixa não é oferecida e não se marca a prévia de novo', () => {
    const e = estado([bloco()], { previa: false, marcos })
    expect(mostraCaixaDaPrevia(e)).toBe(false)
    expect(marcarPrevia(e, true).estado).toBe(e)
  })

  it('antes de registrar a caixa aparece; durante o fluxo, não', () => {
    const e = estado([bloco()], { previa: false })
    expect(mostraCaixaDaPrevia(e)).toBe(true)
    expect(mostraCaixaDaPrevia(iniciarDocumentoFinal(estado([bloco()]), 1))).toBe(false)
  })

  it('orçamento que já venha prévio com o documento registrado ainda pode ser desmarcado', () => {
    const e = estado([bloco()], { previa: true, marcos })
    expect(mostraCaixaDaPrevia(e)).toBe(true)
    expect(marcarPrevia(e, false).estado.orc.previa).toBe(false)
  })

  it('rascunho antigo recuperado não traz a prévia de volta', () => {
    const velho = estado([bloco('simples', { paginasPrevistas: [pagina('Selo', 1, 10)] })], { marcos })
    const ajustado = ajustarRascunhoRecuperado({ ...velho, documentoFinal: { valorAntes: 100 } })
    expect(ajustado.orc.previa).toBe(false)
    expect(previstasDe(ajustado)).toEqual([])
    expect(ajustado.documentoFinal).toBeNull()
    const semRegistro = estado([bloco()])
    expect(ajustarRascunhoRecuperado(semRegistro)).toBe(semRegistro)
  })
})

describe('moeda durante o documento final', () => {
  it('não troca (o valor de antes está na moeda gravada); depois de salvar, troca normal', () => {
    const f = iniciarDocumentoFinal(estado([bloco()]), 10000)
    const r = mudarMoeda(f, 'USD')
    expect(r.estado).toBe(f)
    expect(r.aviso).toBe(AVISO_MOEDA_NO_DOCUMENTO_FINAL)
    expect(mudarMoeda(estado([bloco()]), 'USD').estado.orc.moeda).toBe('USD')
  })
})

describe('linhas de páginas previstas (R2, R4)', () => {
  it('digitar na linha em branco cria a linha; só descrição, só páginas ou só palavras', () => {
    let e = alterarPaginaPrevista(estado([bloco()]), 0, 0, { descricao: 'Notarização' }, ctx).estado
    expect(previstasDe(e)).toMatchObject([{ descricao: 'Notarização', paginas: null, palavras: null }])
    e = alterarPaginaPrevista(e, 0, 0, { paginas: 2 }, ctx).estado
    e = alterarPaginaPrevista(e, 0, 0, { palavras: 500 }, ctx).estado
    expect(previstasDe(e)).toMatchObject([{ descricao: 'Notarização', paginas: 2, palavras: 500 }])
  })

  it('"+ página prevista" acrescenta mantendo a que estava na tela; "×" remove', () => {
    let e = acrescentarPaginaPrevista(estado([bloco()]), 0, ctx).estado
    expect(previstasDe(e)).toHaveLength(2)
    e = alterarPaginaPrevista(e, 0, 1, { descricao: 'Selo' }, ctx).estado
    e = removerPaginaPrevista(e, 0, 0).estado
    expect(previstasDe(e)).toMatchObject([{ descricao: 'Selo' }])
    expect(removerPaginaPrevista(e, 0, 5).estado).toBe(e)
  })

  it('número negativo ou fracionário é recusado', () => {
    const e = estado([bloco()])
    for (const mudanca of [{ paginas: -1 }, { paginas: 1.5 }, { palavras: -3 }, { palavras: 0.5 }])
      expect(alterarPaginaPrevista(e, 0, 0, mudanca, ctx).estado).toBe(e)
  })

  it('na gravação, a linha totalmente vazia some e a que só tem descrição fica', () => {
    const e = estado([bloco('simples', { paginasPrevistas: [pagina('  ', null, null), pagina('Selo', null, null)] })])
    expect(limparPaginasPrevistasVazias(e.orc).itens[0].paginasPrevistas).toMatchObject([{ descricao: 'Selo' }])
    const envio = envioDoFormulario(e, { totaisPorOpcao: [100] })
    expect(envio.opcoes[0].itens[0].paginas_previstas).toMatchObject([{ ordem: 0, descricao: 'Selo' }])
  })

  it('orçamento não prévio não grava páginas previstas', () => {
    const e = estado([bloco('simples', { paginasPrevistas: [pagina('Selo', 1, 10)] })], { previa: false })
    expect(envioDoFormulario(e, { totaisPorOpcao: [100] }).opcoes[0].itens[0].paginas_previstas).toEqual([])
  })

  it('onde a caixa não aparece, nada fica escondido ("mesmo arquivo" e opção espelhada)', () => {
    const previstas = [pagina('Selo', 1, 10)]
    const catalogo = catalogoDeTeste()
    const ligado = estado([bloco(), bloco('revisao', { mesmoArquivoAnterior: true, paginasPrevistas: previstas })], {
      mesmoServicoEPar: false,
    })
    expect(previstasDe(normalizar(ligado, { catalogo, novoId }, ligado).estado, 1)).toEqual([])
    const espelho = estado(
      [bloco('simples', { paginasPrevistas: previstas }), bloco('certificada', { paginasPrevistas: previstas })],
      { comOpcoes: true, opcoesMesmosArquivos: true, mesmoServicoEPar: false },
    )
    const depois = normalizar(espelho, { catalogo, novoId }, espelho).estado
    expect(previstasDe(depois, 0)).toHaveLength(1)
    expect(previstasDe(depois, 1)).toEqual([])
  })
})

describe('resumo embaixo da caixa', () => {
  const item = (palavras: number | null, ...linhas: PaginaPrevista[]) => ({ palavras, paginasPrevistas: linhas })

  it('só páginas, só palavras, as duas e nada', () => {
    expect(resumoDasPrevistas(item(1000, pagina('a', 2, null)))).toBe('Previstas: 2 pág.')
    expect(resumoDasPrevistas(item(null, pagina('a', null, 500)))).toBe('Previstas: 500 palavras')
    expect(resumoDasPrevistas(item(null, pagina('a', 2, 500), pagina('b', 1, 660)))).toBe(
      'Previstas: 3 pág. · 1.160 palavras',
    )
    expect(resumoDasPrevistas(item(1000))).toBe('')
    expect(resumoDasPrevistas(item(1000, pagina('só descrição', null, null)))).toBe('')
  })

  it('com palavras no documento, mostra o total', () => {
    expect(resumoDasPrevistas(item(1000, pagina('a', 2, 500)))).toBe(
      'Previstas: 2 pág. · 500 palavras · total com o documento: 1.500 palavras',
    )
  })
})

describe('as previstas entram no valor e nas laudas (R3)', () => {
  const com = () => bloco('simples', { paginasPrevistas: [pagina('Notarização', 1, 160)] })

  it('1.000 palavras e 160 previstas: valor e laudas sobem; sem a prévia são ignoradas', () => {
    expect(calcular(estado([bloco()])).valores.total).toBe(10000)
    expect(calcular(estado([com()])).valores.total).toBe(11600)
    expect(calcular(estado([com()], { previa: false })).valores.total).toBe(10000)
    expect(laudasDoCliente(com(), true).centesimos).toBeGreaterThan(laudasDoCliente(com(), false).centesimos ?? 0)
    expect(laudasDoCliente(com(), true).titulo).toContain('inclui as palavras das páginas previstas')
    expect(laudasDoCliente(com(), false).titulo).toBe(TITULO_DAS_LAUDAS)
    expect(laudasDoCliente({ palavras: null, paginasPrevistas: [] }, true).centesimos).toBeNull()
  })

  it('vale em dólar e com preço zero', () => {
    expect(calcular(estado([com()], { moeda: 'USD' })).valores.total).toBe(11600)
    const gratis = com()
    gratis.destinos = [{ ...gratis.destinos[0], preco: 0 }]
    expect(calcular(estado([gratis])).valores.total).toBe(0)
  })
})

describe('dados da prévia para as saídas (R5)', () => {
  it('soma as páginas e junta as descrições sem repetir', () => {
    const e = estado([
      bloco('simples', { paginasPrevistas: [pagina('Apostila', 1, null), pagina('apostila ', 2, 100)] }),
      bloco('certificada', { paginasPrevistas: [pagina('Assinaturas', null, 50)] }),
    ])
    expect(textoOrcamentoPrevio(dadosDaPrevia(e.orc))).toContain(
      'considerando 3 páginas previstas (apostila, assinaturas)',
    )
  })

  it('prévia sem nenhum dado: frase sem "considerando"; não prévio: nulo', () => {
    expect(textoOrcamentoPrevio(dadosDaPrevia(estado([bloco()]).orc))).not.toContain('considerando')
    expect(dadosDaPrevia(estado([bloco()], { previa: false }).orc)).toBeNull()
  })
})

describe('botão "Recebi o documento final" (R6, R9)', () => {
  const base: SituacaoParaDocumentoFinal = {
    salvo: true,
    previa: true,
    documentoFinalEm: null,
    arquivado: false,
    temJob: false,
    emEdicao: false,
    perfil: 'coordenacao',
  }

  it('coordenação e comercial sim; financeiro, executor e sem login não', () => {
    expect(podeReceberDocumentoFinal(base)).toBe(true)
    expect(podeReceberDocumentoFinal({ ...base, perfil: 'comercial' })).toBe(true)
    for (const perfil of ['financeiro', 'executor', null] as (Perfil | null)[])
      expect(podeReceberDocumentoFinal({ ...base, perfil })).toBe(false)
  })

  it('não aparece com job, arquivado, já registrado, sem prévia, em edição ou sem salvar', () => {
    for (const mudanca of [
      { temJob: true },
      { arquivado: true },
      { documentoFinalEm: '2026-12-07T10:00:00Z' },
      { previa: false },
      { emEdicao: true },
      { salvo: false },
    ])
      expect(podeReceberDocumentoFinal({ ...base, ...mudanca })).toBe(false)
  })
})

describe('ao clicar no botão (R6)', () => {
  const previstas = () => [pagina('Notarização', 1, 160)]

  it('desmarca a prévia, tira as páginas e guarda o valor de antes', () => {
    const e = estado([bloco('simples', { paginasPrevistas: previstas() })])
    const valor = valorAntesDoDocumentoFinal(calcular(e))
    const f = iniciarDocumentoFinal(e, valor)
    expect(f.documentoFinal).toEqual({ valorAntes: 11600 })
    expect(f.orc.previa).toBe(false)
    expect(previstasDe(f)).toEqual([])
    expect(calcular(f).valores.total).toBe(10000)
  })

  it('com opções, o valor de antes é o menor; com total digitado, o digitado', () => {
    const caro = bloco('certificada')
    caro.destinos = [{ ...caro.destinos[0], preco: 3000 }]
    const opcoes = estado([bloco('simples', { paginasPrevistas: previstas() }), caro], {
      comOpcoes: true,
      opcoesMesmosArquivos: false,
    })
    expect(valorAntesDoDocumentoFinal(calcular(opcoes))).toBe(11600)
    expect(valorAntesDoDocumentoFinal(calcular(estado([bloco()], { totalManual: 50000 })))).toBe(50000)
  })

  it('com a conta em erro não há valor de antes', () => {
    expect(valorAntesDoDocumentoFinal({ erro: 'x', valores: calcular(estado([bloco()])).valores })).toBeNull()
  })

  it('a instrução mostra o valor anterior na moeda', () => {
    expect(espacos(instrucaoDoDocumentoFinal(123456, 'BRL'))).toContain('valor anterior (R$ 1.234,56)')
    expect(espacos(instrucaoDoDocumentoFinal(100, 'USD'))).toContain('(US$ 1,00)')
    expect(instrucaoDoDocumentoFinal(null, 'BRL')).not.toContain('valor anterior')
  })

  it('o rascunho guarda e devolve a marca do documento final', () => {
    const f = iniciarDocumentoFinal(estado([bloco()]), 11600)
    const lido = lerRascunho(JSON.stringify(criarRascunho(f, new Date('2026-12-07T12:00:00Z'))))
    expect(lido?.estado.documentoFinal).toEqual({ valorAntes: 11600 })
  })
})

describe('desfecho ao salvar (R7)', () => {
  const semNbsp = (r: { aviso: string }) => ({ ...r, aviso: espacos(r.aviso) })
  const d = (antes: number | null, depois: number, enviado = false) =>
    desfechoDoDocumentoFinal({ antes, depois, enviado, moeda: 'BRL' })

  it('valor igual, antes nulo ou zero com zero: não mudou', () => {
    for (const r of [d(10000, 10000, true), d(null, 500, true), d(0, 0)])
      expect(r).toEqual({ mudou: false, reenviar: false, aviso: 'Documento final confirmado: o valor não mudou' })
  })

  it('um centavo já é mudança; enviado pede o reenvio', () => {
    expect(semNbsp(d(10000, 10001, true))).toEqual({
      mudou: true,
      reenviar: true,
      aviso: 'Valor mudou de R$ 100,00 para R$ 100,01: reenvie o orçamento ao cliente',
    })
  })

  it('não enviado: sem a segunda parte; diminuiu; milhar e dólar', () => {
    expect(semNbsp(d(123456, 100000))).toEqual({
      mudou: true,
      reenviar: false,
      aviso: 'Valor mudou de R$ 1.234,56 para R$ 1.000,00',
    })
    expect(espacos(desfechoDoDocumentoFinal({ antes: 100, depois: 250, enviado: false, moeda: 'USD' }).aviso)).toBe(
      'Valor mudou de US$ 1,00 para US$ 2,50',
    )
  })
})

describe('pedido de gravação do documento final', () => {
  it('leva valores com 2 casas, sem prévia e sem páginas previstas', () => {
    const e = estado([bloco('simples', { paginasPrevistas: [pagina('Selo', 1, 160)] })])
    const f = iniciarDocumentoFinal(e, 11600)
    const envio = montarEnvioDocumentoFinal(f, calcular(f))
    expect(envio).toMatchObject({
      p_orcamento_id: 'orc-1',
      p_valor_antes: '116.00',
      p_valor_novo: '100.00',
      p_atualizado_em_esperado: '2026-12-07T10:00:00+00:00',
    })
    expect(envio.p_dados.id).toBe('orc-1')
    expect(envio.p_dados.previa).toBe(false)
    expect(envio.p_dados.opcoes[0].itens[0].paginas_previstas).toEqual([])
  })

  it('sem valor de antes manda nulo; sem a marca ou sem orçamento salvo recusa', () => {
    const f = iniciarDocumentoFinal(estado([bloco()]), null)
    expect(montarEnvioDocumentoFinal(f, calcular(f)).p_valor_antes).toBeNull()
    const normal = estado([bloco()])
    expect(() => montarEnvioDocumentoFinal(normal, calcular(normal))).toThrow()
    const novo = iniciarDocumentoFinal(estado([bloco()], { id: null }), 1)
    expect(() => montarEnvioDocumentoFinal(novo, calcular(novo))).toThrow()
  })
})
