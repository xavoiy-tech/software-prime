import { describe, expect, it } from 'vitest'
import { lerValorPagoAgora } from './contasAPagar'
import type { GrupoParaPagar } from './contasAPagarDosJobs'
import { escolhaDepoisDaLeitura, escolhaInicial, marcarServico, pagamentoEscolhido } from './escolhaDoPagamento'

/** Grupo do adiantado com cada serviço como [chave, falta, já adiantado]. */
function adiantado(...servicos: [string, number, number][]): GrupoParaPagar {
  const itens = servicos.map(([chave, centavos, jaAdiantado]) => ({
    chave,
    adiantado: jaAdiantado,
    valor: { centavos, moeda: 'BRL' },
  }))
  const total = { centavos: servicos.reduce((s, [, c]) => s + c, 0), moeda: 'BRL' }
  return { fornecedorId: 'f1', vencimento: null, itens, servicos: itens, total } as unknown as GrupoParaPagar
}
const chaves = (g: GrupoParaPagar) => g.itens.map((i) => i.chave)

describe('repetir o clique depois de um erro não paga outra vez (T-198)', () => {
  it('a resposta se perdeu, mas o banco gravou: o valor digitado some e o serviço precisa ser marcado de novo', () => {
    const digitada = { ...escolhaInicial(adiantado(['p1', 100000, 0])), valorDigitado: '500,00' }
    const relida = adiantado(['p1', 50000, 50000])
    const depois = escolhaDepoisDaLeitura(digitada, relida)
    expect(depois.conferir).toBe(true)
    // O segundo clique não tem o que pagar.
    expect(pagamentoEscolhido(depois, relida)).toMatchObject({ aPagar: { itens: [] }, textoDoValor: '' })
    // Marcado de novo, o campo continua vazio: nem os 500,00 digitados nem o que falta.
    const marcada = pagamentoEscolhido(marcarServico(depois, 'p1', true), relida)
    expect(chaves(marcada.aPagar)).toEqual(['p1'])
    expect(marcada.textoDoValor).toBe('')
    expect(lerValorPagoAgora(marcada.textoDoValor, 50000).ok).toBe(false)
  })

  it('outra pessoa registrou o mesmo valor antes: a segunda também para e confere', () => {
    const digitada = { ...escolhaInicial(adiantado(['p1', 100000, 20000])), valorDigitado: '300,00' }
    const relida = adiantado(['p1', 70000, 50000])
    const depois = escolhaDepoisDaLeitura(digitada, relida)
    expect(depois).toMatchObject({ conferir: true, valorDigitado: null })
    expect(pagamentoEscolhido(depois, relida).aPagar.itens).toEqual([])
  })

  it('dois serviços, pago o primeiro e a resposta se perdeu: o que sobrou não vira o escolhido', () => {
    const grupo = adiantado(['p1', 10000, 0], ['p2', 20000, 0])
    const marcada = marcarServico(escolhaInicial(grupo), 'p1', true)
    expect(chaves(pagamentoEscolhido(marcada, grupo).aPagar)).toEqual(['p1'])
    const relida = adiantado(['p2', 20000, 0])
    const depois = escolhaDepoisDaLeitura(marcada, relida)
    expect(pagamentoEscolhido(depois, relida)).toMatchObject({ aPagar: { itens: [] }, comValorAberto: null })
    // Nem numa segunda releitura igual.
    expect(escolhaDepoisDaLeitura(depois, relida)).toBe(depois)
  })

  it('nada mudou (o erro foi antes de gravar): a escolha fica, para tentar de novo; a ordem da lista não conta', () => {
    const grupo = adiantado(['p1', 10000, 0], ['p2', 20000, 0])
    const escolha = { ...marcarServico(escolhaInicial(grupo), 'p1', true), valorDigitado: '50,00' }
    expect(escolhaDepoisDaLeitura(escolha, adiantado(['p2', 20000, 0], ['p1', 10000, 0]))).toBe(escolha)
  })
})

describe('escolha ao abrir a janela', () => {
  it('um serviço adiantado: já é o escolhido, com o que falta no campo', () => {
    const grupo = adiantado(['p1', 60000, 40000])
    expect(pagamentoEscolhido(escolhaInicial(grupo), grupo)).toMatchObject({ aPagar: grupo, textoDoValor: '600,00' })
  })

  it('mais de um: nenhum marcado; o campo de valor só com um marcado', () => {
    const grupo = adiantado(['p1', 10000, 0], ['p2', 20000, 0])
    const inicial = escolhaInicial(grupo)
    expect(pagamentoEscolhido(inicial, grupo).aPagar.itens).toEqual([])
    const um = marcarServico(inicial, 'p2', true)
    expect(pagamentoEscolhido(um, grupo).textoDoValor).toBe('200,00')
    expect(pagamentoEscolhido(marcarServico(um, 'p1', true), grupo).comValorAberto).toBeNull()
    expect(pagamentoEscolhido(marcarServico(um, 'p2', false), grupo).aPagar.itens).toEqual([])
  })

  it('"A pagar" (com vencimento): o grupo inteiro, sem campo de valor; se mudar, pede para conferir', () => {
    const grupo = { ...adiantado(['p1', 10000, 0], ['p2', 20000, 0]), vencimento: '2027-01-04' } as GrupoParaPagar
    const inicial = escolhaInicial(grupo)
    expect(pagamentoEscolhido(inicial, grupo)).toMatchObject({ aPagar: grupo, comValorAberto: null })
    const relida = { ...adiantado(['p2', 20000, 0]), vencimento: '2027-01-04' } as GrupoParaPagar
    const depois = escolhaDepoisDaLeitura(inicial, relida)
    expect(depois).toMatchObject({ conferir: true, marcaServicos: false })
  })
})
