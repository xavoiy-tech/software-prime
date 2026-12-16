import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import {
  type CalculoDoOrcamento,
  type ContextoDoCalculo,
  calcularOrcamento,
  ERRO_DO_CALCULO,
  situacaoParaMinimo,
} from './calculo'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import type { Servico } from './item'

let seq = 0
const novoId = () => `id-${++seq}`

function bloco(servico: Servico, de: string | null, para: string | null, extra: Partial<ItemGravavel> = {}) {
  const base = novoItemGravavel(novoId(), servico, novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: de,
    destinos: [{ ...base.destinos[0], idioma: para }],
    palavras: 1000,
    quantidadeArquivos: 1,
    formatacao: servico === 'simples' || servico === 'certificada' ? 'nao_aplicavel' : null,
    ...extra,
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function comPreco(it: ItemGravavel, preco: number | null): ItemGravavel {
  return { ...it, destinos: it.destinos.map((d) => ({ ...d, preco })) }
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      clienteId: 'c1',
      consultorId: 'p1',
      prazoTipo: 'data',
      prazo: '2026-12-20',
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

function contexto(extra: Partial<ContextoDoCalculo> = {}): ContextoDoCalculo {
  return {
    catalogo: catalogoDeTeste(),
    parametros: {
      padraoApostila: 4500,
      padraoReconhecimento: 1200,
      acrescimoCartorioPct: 0,
      acrescimoCotacaoPct: 3000,
      taxasArquivo: [{ idioma: 'en', valor: 1000 }],
    },
    cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
    temJob: false,
    ...extra,
  }
}

const total = (c: CalculoDoOrcamento) => c.total?.total ?? null

describe('cálculo do orçamento na tela', () => {
  it('orçamento vazio: total zero e "A completar"', () => {
    const vazio: EstadoDoFormulario = {
      orc: novoOrcamento(),
      clienteTexto: '',
      clienteTipoNovo: null,
      solicitanteTexto: '',
      padroesDoClienteAplicados: null,
    }
    const c = calcularOrcamento(vazio, contexto({ cliente: null }))
    expect(total(c)).toBe(0)
    expect(c.totaisPorOpcao).toEqual([0])
    expect(c.status).toBe('A completar')
    expect(c.faltaAoSalvar?.mensagem).toBe('Informe o cliente')
    expect(c.erro).toBeNull()
  })

  it('completo fica "Pronto para envio"; desconto de 100% zera e volta para "A completar"', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const pronto = calcularOrcamento(estado([it]), contexto())
    expect(pronto.faltaAoSalvar).toBeNull()
    expect(total(pronto)).toBeGreaterThan(0)
    expect(pronto.status).toBe('Pronto para envio')

    const zerado = calcularOrcamento(estado([it], { descontoTipo: 'pct', descontoPct: 10000 }), contexto())
    expect(total(zerado)).toBe(0)
    expect(zerado.totaisPorOpcao).toEqual([0])
    expect(zerado.status).toBe('A completar')
  })

  it('opções: um total por opção e o total do orçamento é o menor', () => {
    const barata = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const cara = comPreco(bloco('certificada', 'pt', 'en'), 3000)
    const c = calcularOrcamento(estado([cara, barata], { comOpcoes: true }), contexto())
    expect(c.totaisPorOpcao).toHaveLength(2)
    expect(c.totaisPorOpcao[0]).toBeGreaterThan(c.totaisPorOpcao[1])
    expect(total(c)).toBe(c.totaisPorOpcao[1])
  })

  it('o total digitado não vai para o total de cada opção', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const sem = calcularOrcamento(estado([it]), contexto())
    const com = calcularOrcamento(estado([it], { totalManual: 99900 }), contexto())
    expect(total(com)).toBe(99900)
    expect(com.totaisPorOpcao).toEqual(sem.totaisPorOpcao)
  })

  it('mínimo do cliente vale quando o total fica abaixo dele', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const cliente = {
      nome: 'Maria',
      tipo: 'pf' as const,
      moeda: 'BRL' as const,
      valorMinimo: 1_000_000,
      solicitantes: [],
    }
    expect(total(calcularOrcamento(estado([it]), contexto({ cliente })))).toBe(1_000_000)
  })

  describe('mínimo da tabela padrão: só sobre a juramentada de francês (T-123, T-174)', () => {
    // 1.000 palavras × R$ 0,08 = R$ 80,00; o item guarda o mínimo de R$ 180,00 da tabela e o destino fica marcado.
    const frances = (preco: number, extra: Partial<ItemGravavel> = {}, marcado = true) => {
      const it = comPreco(
        bloco('juramentada', 'fr', 'pt', { unidade: 'palavra', minimoPadrao: 18_000, ...extra }),
        preco,
      )
      return { ...it, destinos: it.destinos.map((d) => ({ ...d, sujeitoAoMinimo: marcado })) }
    }
    const simples = (preco: number) => comPreco(bloco('simples', 'pt', 'en', { unidade: 'palavra' }), preco)
    it('com o preço da tabela, o total sobe para o mínimo', () => {
      const c = calcularOrcamento(estado([frances(800)]), contexto())
      expect(total(c)).toBe(18_000)
      expect(c.totaisPorOpcao).toEqual([18_000])
    })
    it('o consultor muda o preço: o mínimo continua valendo (R$ 30,00 e R$ 90,00 sobem a R$ 180,00; R$ 300,00 fica)', () => {
      expect(total(calcularOrcamento(estado([frances(300)]), contexto()))).toBe(18_000)
      expect(total(calcularOrcamento(estado([frances(900)]), contexto()))).toBe(18_000)
      expect(total(calcularOrcamento(estado([frances(3000)]), contexto()))).toBe(30_000)
    })
    it('o consultor dispensa o mínimo: vale o total dos serviços', () => {
      expect(total(calcularOrcamento(estado([frances(800)], { dispensaMinimo: true }), contexto()))).toBe(8_000)
    })
    it('sem mínimo guardado no item, ou sem destino marcado, nada muda', () => {
      expect(total(calcularOrcamento(estado([frances(800, { minimoPadrao: null })]), contexto()))).toBe(8_000)
      expect(total(calcularOrcamento(estado([frances(800, {}, false)]), contexto()))).toBe(8_000)
    })
    it('orçamento em outra moeda não recebe o mínimo (o valor da tabela é em reais)', () => {
      const emOutraMoeda = { moeda: 'USD' } as unknown as Partial<OrcamentoGravavel>
      const c = calcularOrcamento(estado([frances(800)], emOutraMoeda), contexto())
      expect(c.total?.blocos[0]?.minimoDoPadrao ?? 0).toBe(0)
      expect(total(c)).toBe(8_000)
    })
    it('só o francês sobe: R$ 80,00 de francês + R$ 50,00 de simples = R$ 230,00 (não R$ 180,00)', () => {
      expect(total(calcularOrcamento(estado([frances(800), simples(500)]), contexto()))).toBe(23_000)
    })
    // T-166: a soma dos documentos de francês leva o mínimo uma vez só, nunca R$ 180,00 por documento.
    it('vários documentos de francês: o mínimo entra uma vez sobre a soma, não em cada documento', () => {
      // 3 documentos de R$ 40,00 = R$ 120,00 → R$ 180,00 (e não 3 × R$ 180,00 = R$ 540,00)
      const c = calcularOrcamento(estado([0, 1, 2].map(() => frances(400))), contexto())
      const b = c.total?.blocos[0]
      expect(total(c)).toBe(18_000)
      expect(b?.minimoDoPadrao).toBe(18_000)
      expect(b?.baseDoMinimoDoPadrao).toBe(12_000)
      expect(b?.brutoSemMinimo).toBe(12_000)
      expect(b?.minimoAplicado).toBe(true)
    })
    it('vários documentos de francês: a soma acima de R$ 180,00 não recebe mínimo nenhum', () => {
      expect(total(calcularOrcamento(estado([frances(800), frances(800)]), contexto()))).toBe(18_000)
      const c = calcularOrcamento(estado([frances(1000), frances(1000)]), contexto())
      expect(total(c)).toBe(20_000)
      expect(c.total?.blocos[0]?.minimoAplicado).toBe(false)
    })
    it('a caixa "Não aplicar o mínimo" dispensa o mínimo de todos os documentos', () => {
      const docs = () => [0, 1, 2].map(() => frances(400))
      expect(total(calcularOrcamento(estado(docs()), contexto()))).toBe(18_000)
      expect(total(calcularOrcamento(estado(docs(), { dispensaMinimo: true }), contexto()))).toBe(12_000)
    })
    it('o mínimo entra depois da urgência e antes do desconto', () => {
      // R$ 80,00 + 50% de urgência = R$ 120,00 → R$ 180,00; desconto de 10% sobre R$ 180,00 = R$ 162,00
      const c = calcularOrcamento(
        estado([frances(800)], { urgente: true, urgenciaPct: 5000, descontoTipo: 'pct', descontoPct: 1000 }),
        contexto(),
      )
      expect(total(c)).toBe(16_200)
    })
    it('mínimo do cliente (sobre o orçamento inteiro) convive com o do francês; a caixa tira os dois', () => {
      const cliente = (valorMinimo: number) => ({
        nome: 'Maria',
        tipo: 'pf' as const,
        moeda: 'BRL' as const,
        valorMinimo,
        solicitantes: [],
      })
      const itens = () => [frances(800), simples(1000)]
      // francês R$ 80,00 sobe a R$ 180,00 e o simples soma R$ 100,00 = R$ 280,00; o cliente de R$ 300,00 sobe a R$ 300,00
      expect(total(calcularOrcamento(estado(itens()), contexto({ cliente: cliente(30_000) })))).toBe(30_000)
      expect(total(calcularOrcamento(estado(itens()), contexto({ cliente: cliente(10_000) })))).toBe(28_000)
      expect(
        total(calcularOrcamento(estado(itens(), { dispensaMinimo: true }), contexto({ cliente: cliente(30_000) }))),
      ).toBe(18_000)
    })
    it('com opções, cada opção compara com o mínimo só se tem o item do padrão', () => {
      const c = calcularOrcamento(estado([frances(800), simples(500)], { comOpcoes: true }), contexto())
      expect(c.totaisPorOpcao).toEqual([18_000, 5_000])
    })
  })

  it('arquivado sem mínimo congelado: o mínimo do cadastro não entra (situação recusado)', () => {
    expect(situacaoParaMinimo(true, false)).toBe('recusado')
    expect(situacaoParaMinimo(false, true)).toBe('aprovado')
    expect(situacaoParaMinimo(false, false)).toBe('orcamento')
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const arquivado = estado([it])
    arquivado.orc.marcos = { ...arquivado.orc.marcos, arquivadoEm: '2026-12-01T12:00:00Z' }
    const c = calcularOrcamento(
      arquivado,
      contexto({ cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: 1_000_000, solicitantes: [] } }),
    )
    expect(total(c)).toBeLessThan(1_000_000)
    expect(c.status).toBe('Arquivado')
  })

  it('juramentada PT → EN: a taxa por arquivo entra mesmo sem preço', () => {
    const it = bloco('juramentada', 'pt', 'en', { entrega: 'digital' })
    const dois = { ...definirNomesDosArquivos(it, ['a.pdf', 'b.pdf'], novoId), quantidadeArquivos: 2 }
    expect(calcularOrcamento(estado([dois]), contexto()).totaisPorOpcao).toEqual([2000])
  })

  it('só Interpretação sem prazo: não pede o prazo', () => {
    const it = bloco('interpretacao', 'pt', 'en', {
      palavras: null,
      quantidadeArquivos: null,
      eventos: [{ id: novoId(), data: '2026-12-20', inicio: '09:00', fim: '12:00' }],
    })
    const c = calcularOrcamento(estado([{ ...it, arquivos: [] }], { prazoTipo: null, prazo: null }), contexto())
    expect(c.faltaAoSalvar?.campo.nome).not.toBe('prazo')
    expect(c.faltaAoSalvar?.campo.nome).not.toBe('prazoTipo')
  })

  it('cliente novo: valida com o nome digitado e pede o tipo', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const e = { ...estado([it], { clienteId: null }), clienteTexto: 'Empresa Nova' }
    const c = calcularOrcamento(e, contexto({ cliente: null }))
    expect(c.paraValidar.cliente).toEqual({ id: null, nome: 'Empresa Nova', tipo: null })
    expect(c.faltaAoSalvar?.campo.nome).toBe('clienteTipo')
  })

  it('cliente recém-gravado (T-136): sem ele na lista da tela o tipo some; com a lista nova, o cálculo o reconhece', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), 1000)
    const gravado = { ...estado([it], { clienteId: 'novo-1' }), clienteTexto: 'David' }
    const listaVelha = calcularOrcamento(gravado, contexto({ cliente: null }))
    expect(listaVelha.paraValidar.cliente.tipo).toBeNull()
    const listaNova = calcularOrcamento(gravado, contexto())
    expect(listaNova.paraValidar.cliente).toEqual({ id: 'novo-1', nome: 'Maria', tipo: 'pf' })
    expect(listaNova.faltaAoSalvar).toBeNull()
  })

  it('valor que a conta recusa não derruba a tela: devolve o erro e zera', () => {
    const it = comPreco(bloco('simples', 'pt', 'en'), -1)
    const c = calcularOrcamento(estado([it]), contexto())
    expect(c.erro).toBe(ERRO_DO_CALCULO)
    expect(c.total).toBeNull()
    expect(c.totaisPorOpcao).toEqual([0])
    expect(c.status).toBe('A completar')
  })
})
