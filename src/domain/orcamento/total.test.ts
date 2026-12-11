import { describe, expect, it } from 'vitest'
import { itemComLinhas } from '@/testes/subtotal'
import type { Moeda } from '../dinheiro'
import {
  ajusteManual,
  arredondarParaCima5,
  descontoPermitido,
  equivalenteDoDesconto,
  type ItemComSubtotal,
  minimoVigente,
  type ParametrosDoBloco,
  podeDigitarTotal,
  totalDoBloco,
  urgenciaAplicavel,
  valorDoBV,
} from './total'

const trad = (centavos: number, moeda: Moeda = 'BRL') => itemComLinhas('juramentada', [['servico', centavos]], moeda)

const SEM_NADA: ParametrosDoBloco = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
}
const com = (p: Partial<ParametrosDoBloco>): ParametrosDoBloco => ({ ...SEM_NADA, ...p })

describe('urgência (R1, R2)', () => {
  it('20% sobre R$ 1.000,00 e extras de cartório de R$ 300,00 ficam de fora', () => {
    const it = itemComLinhas('juramentada', [
      ['servico', 100_000],
      ['cdt', 10_000],
      ['apostila', 10_000],
      ['reconhecimento', 5_000],
      ['taxa_servico', 3_000],
      ['envio', 2_000],
    ])
    const r = totalDoBloco([it], com({ urgencia: { ativa: true, pct: 2000 } }))
    expect(r.sujeitoAUrgencia).toBe(100_000)
    expect(r.foraDaUrgencia).toBe(30_000)
    expect(r.urgencia).toBe(20_000)
    expect(r.brutoSemMinimo).toBe(150_000)
    expect(r.calculado).toBe(150_000)
  })

  it('R$ 100,10 × 5% = R$ 5,005 arredonda para R$ 5,01', () => {
    const r = totalDoBloco([trad(10_010)], com({ urgencia: { ativa: true, pct: 500 } }))
    expect(r.urgencia).toBe(501)
    expect(r.calculado).toBe(10_511)
  })

  it('urgência desligada, percentual zero ou nulo não acrescenta nada', () => {
    expect(totalDoBloco([trad(10_000)], com({ urgencia: { ativa: false, pct: 2000 } })).urgencia).toBe(0)
    expect(totalDoBloco([trad(10_000)], com({ urgencia: { ativa: true, pct: 0 } })).urgencia).toBe(0)
    expect(totalDoBloco([trad(10_000)], com({ urgencia: { ativa: true, pct: null } })).urgencia).toBe(0)
  })

  it('só Interpretação ou só Apostilamento: urgência zero e não aplicável', () => {
    const int = itemComLinhas('interpretacao', [['cotacao', 50_000]])
    const apo = itemComLinhas('apostilamento', [['apostilamento', 30_000]])
    const p = com({ urgencia: { ativa: true, pct: 5000 } })
    for (const i of [int, apo]) {
      const r = totalDoBloco([i], p)
      expect(r.urgenciaAplicavel).toBe(false)
      expect(r.urgencia).toBe(0)
      expect(r.foraDaUrgencia).toBe(i.subtotal.total)
      expect(r.calculado).toBe(i.subtotal.total)
    }
    expect(urgenciaAplicavel(['interpretacao', 'apostilamento'])).toBe(false)
  })

  it('mistura de Tradução com Interpretação: só a tradução recebe', () => {
    const int = itemComLinhas('interpretacao', [['cotacao', 50_000]])
    const r = totalDoBloco([trad(10_000), int], com({ urgencia: { ativa: true, pct: 1000 } }))
    expect(r.sujeitoAUrgencia).toBe(10_000)
    expect(r.urgencia).toBe(1_000)
    expect(r.calculado).toBe(61_000)
  })

  it('taxa por arquivo entra na urgência (pergunta 5)', () => {
    const it = itemComLinhas('juramentada', [
      ['servico', 10_000],
      ['taxa_arquivo', 1_200],
    ])
    const r = totalDoBloco([it], com({ urgencia: { ativa: true, pct: 1000 } }))
    expect(r.sujeitoAUrgencia).toBe(11_200)
    expect(r.urgencia).toBe(1_120)
  })

  it('vídeo, legendagem, formatação e cotação entram na parte sujeita', () => {
    const it = itemComLinhas('simples', [
      ['servico', 1_000],
      ['cotacao', 2_000],
      ['video', 3_000],
      ['legenda', 4_000],
      ['formatacao', 5_000],
    ])
    expect(totalDoBloco([it], SEM_NADA).sujeitoAUrgencia).toBe(15_000)
  })

  it('orçamento sem itens aceita urgência (aplicável)', () => {
    expect(urgenciaAplicavel([])).toBe(true)
    const r = totalDoBloco([], com({ urgencia: { ativa: true, pct: 1000 } }))
    expect(r.urgenciaAplicavel).toBe(true)
    expect(r.calculado).toBe(0)
  })

  it('percentual fora de 0 a 999,99% é recusado', () => {
    const t = (pct: number) => () => totalDoBloco([trad(10_000)], com({ urgencia: { ativa: true, pct } }))
    expect(t(100_000)).toThrow()
    expect(t(-1)).toThrow()
    expect(t(99_999)).not.toThrow()
  })
})

describe('valor mínimo do cliente (R3)', () => {
  const R = (valor: number, moeda: Moeda = 'BRL') => ({ valor, moeda })

  it('bruto R$ 80,00 e mínimo R$ 100,00: vira R$ 100,00 e o desconto incide sobre ele', () => {
    const r = totalDoBloco([trad(8_000)], com({ minimo: R(10_000), desconto: { tipo: 'pct', pct: 1000 } }))
    expect(r.minimoAplicavel).toBe(true)
    expect(r.minimoAplicado).toBe(true)
    expect(r.bruto).toBe(10_000)
    expect(r.desconto).toBe(1_000)
    expect(r.calculado).toBe(9_000)
  })

  it('bruto igual ao mínimo: não aplica', () => {
    const r = totalDoBloco([trad(10_000)], com({ minimo: R(10_000) }))
    expect(r.minimoAplicavel).toBe(false)
    expect(r.bruto).toBe(10_000)
  })

  it('o mínimo é comparado depois da urgência', () => {
    const p = com({ minimo: R(10_500) })
    expect(totalDoBloco([trad(10_000)], p).minimoAplicavel).toBe(true)
    const r = totalDoBloco([trad(10_000)], { ...p, urgencia: { ativa: true, pct: 1000 } })
    expect(r.brutoSemMinimo).toBe(11_000)
    expect(r.minimoAplicavel).toBe(false)
    expect(r.calculado).toBe(11_000)
  })

  it('"não aplicar o mínimo": bruto original e ainda aplicável', () => {
    const r = totalDoBloco([trad(8_000)], com({ minimo: R(10_000), dispensarMinimo: true }))
    expect(r.minimoAplicavel).toBe(true)
    expect(r.minimoAplicado).toBe(false)
    expect(r.bruto).toBe(8_000)
    expect(r.calculado).toBe(8_000)
  })

  it('sem mínimo (nulo ou zero) não aplica', () => {
    expect(totalDoBloco([trad(8_000)], SEM_NADA).minimoAplicavel).toBe(false)
    expect(totalDoBloco([trad(8_000)], com({ minimo: R(0) })).minimoAplicavel).toBe(false)
  })

  it('mínimo maior que o bruto vale e é aplicado', () => {
    const r = totalDoBloco([trad(8_000)], com({ minimo: R(10_000) }))
    expect(r.minimoAplicavel).toBe(true)
    expect(r.calculado).toBe(10_000)
  })

  it('sem itens e com mínimo: o bruto é o mínimo (como no protótipo)', () => {
    const r = totalDoBloco([], com({ minimo: R(10_000) }))
    expect(r.bruto).toBe(10_000)
    expect(r.calculado).toBe(10_000)
  })

  describe('mínimo da tabela padrão (T-123): nunca menos que R$ 180,00 na juramentada de francês', () => {
    const doPadrao = (centavos: number, minimo: number | null = 18_000): ItemComSubtotal => ({
      ...trad(centavos),
      minimoDoPadrao: minimo,
    })
    it('2 laudas a R$ 40,00 = R$ 80,00 sobe para R$ 180,00', () => {
      const r = totalDoBloco([doPadrao(8_000)], SEM_NADA)
      expect(r.minimo).toBe(18_000)
      expect(r.minimoDoPadrao).toBe(true)
      expect(r.minimoAplicavel).toBe(true)
      expect(r.calculado).toBe(18_000)
    })
    it('4 laudas de pessoa jurídica (R$ 160,00) = R$ 180,00; 5 laudas (R$ 200,00) = R$ 200,00', () => {
      expect(totalDoBloco([doPadrao(16_000)], SEM_NADA).calculado).toBe(18_000)
      const cinco = totalDoBloco([doPadrao(20_000)], SEM_NADA)
      expect(cinco.minimoAplicavel).toBe(false)
      expect(cinco.calculado).toBe(20_000)
    })
    it('pelo orçamento inteiro: outro item no orçamento soma antes de comparar com o mínimo', () => {
      const r = totalDoBloco([doPadrao(8_000), trad(7_000)], SEM_NADA)
      expect(r.brutoSemMinimo).toBe(15_000)
      expect(r.calculado).toBe(18_000)
      expect(totalDoBloco([doPadrao(8_000), trad(12_000)], SEM_NADA).calculado).toBe(20_000)
    })
    it('o consultor dispensa o mínimo: vale o bruto', () => {
      const r = totalDoBloco([doPadrao(8_000)], com({ dispensarMinimo: true }))
      expect(r.minimoAplicavel).toBe(true)
      expect(r.minimoAplicado).toBe(false)
      expect(r.calculado).toBe(8_000)
    })
    it('o mínimo é comparado depois da urgência e antes do desconto', () => {
      const r = totalDoBloco(
        [doPadrao(8_000)],
        com({ urgencia: { ativa: true, pct: 1000 }, desconto: { tipo: 'pct', pct: 1000 } }),
      )
      expect(r.brutoSemMinimo).toBe(8_800)
      expect(r.bruto).toBe(18_000)
      expect(r.calculado).toBe(16_200)
    })
    it('item sem mínimo (ou nulo) não muda nada', () => {
      expect(totalDoBloco([trad(8_000)], SEM_NADA).minimo).toBe(0)
      expect(totalDoBloco([doPadrao(8_000, null)], SEM_NADA).calculado).toBe(8_000)
    })
    it('com o mínimo do cliente: vale o maior dos dois, e a frase diz de quem é', () => {
      const cliente = com({ minimo: R(25_000) })
      const maiorDoCliente = totalDoBloco([doPadrao(8_000)], cliente)
      expect(maiorDoCliente.calculado).toBe(25_000)
      expect(maiorDoCliente.minimoDoPadrao).toBe(false)
      const maiorDoPadrao = totalDoBloco([doPadrao(8_000)], com({ minimo: R(10_000) }))
      expect(maiorDoPadrao.calculado).toBe(18_000)
      expect(maiorDoPadrao.minimoDoPadrao).toBe(true)
    })
    it('mínimo em centavos inválido é recusado', () => {
      expect(() => totalDoBloco([doPadrao(8_000, 180.5)], SEM_NADA)).toThrow()
    })
  })

  it('qual mínimo vale: o congelado, senão o do cadastro (só antes da aprovação), senão nenhum', () => {
    const congelado = { valor: 5_000, moeda: 'BRL' as const }
    const cadastro = { valor: 9_000, moeda: 'BRL' as const }
    expect(minimoVigente(congelado, cadastro, 'orcamento')).toBe(congelado)
    expect(minimoVigente(congelado, cadastro, 'aprovado')).toBe(congelado)
    expect(minimoVigente(null, cadastro, 'orcamento')).toBe(cadastro)
    expect(minimoVigente(null, cadastro, null)).toBe(cadastro)
    expect(minimoVigente(null, null, 'orcamento')).toBeNull()
  })

  it('sem mínimo congelado, só o orçamento em aberto usa o do cadastro (aprovado, recusado e cancelado: nenhum)', () => {
    const cadastro = { valor: 9_000, moeda: 'BRL' as const }
    for (const situacao of ['aprovado', 'recusado', 'cancelado', 'entregue'] as const)
      expect(minimoVigente(null, cadastro, situacao)).toBeNull()
  })
})

describe('desconto (R4, R5)', () => {
  it('15,5% de R$ 100,00 = R$ 15,50', () => {
    const r = totalDoBloco([trad(10_000)], com({ desconto: { tipo: 'pct', pct: 1550 } }))
    expect(r.desconto).toBe(1_550)
    expect(r.calculado).toBe(8_450)
  })

  it('valor fixo vale o digitado', () => {
    const r = totalDoBloco([trad(10_000)], com({ desconto: { tipo: 'valor', valor: 2_500 } }))
    expect(r.desconto).toBe(2_500)
    expect(r.calculado).toBe(7_500)
  })

  it('meio centavo arredonda para cima', () => {
    // 50% de 1 centavo = meio centavo
    const r = totalDoBloco([trad(1)], com({ desconto: { tipo: 'pct', pct: 5000 } }))
    expect(r.desconto).toBe(1)
    expect(r.calculado).toBe(0)
  })

  it('desconto maior que o bruto: total zero, nunca negativo', () => {
    expect(totalDoBloco([trad(10_000)], com({ desconto: { tipo: 'valor', valor: 500_000 } })).calculado).toBe(0)
    expect(totalDoBloco([trad(10_000)], com({ desconto: { tipo: 'pct', pct: 12_000 } })).calculado).toBe(0)
  })

  it('orçamento só de Apostilamento: desconto zero mesmo marcado', () => {
    const apo = itemComLinhas('apostilamento', [['apostilamento', 30_000]])
    const r = totalDoBloco([apo], com({ desconto: { tipo: 'pct', pct: 1000 } }))
    expect(r.descontoPermitido).toBe(false)
    expect(r.desconto).toBe(0)
    expect(r.calculado).toBe(30_000)
    expect(descontoPermitido(['apostilamento', 'apostilamento'])).toBe(false)
    expect(descontoPermitido(['apostilamento', 'simples'])).toBe(true)
    expect(descontoPermitido([])).toBe(true)
  })

  it('percentual acima de 999,99% ou negativo é recusado', () => {
    const t = (pct: number) => () => totalDoBloco([trad(10_000)], com({ desconto: { tipo: 'pct', pct } }))
    expect(t(100_000)).toThrow()
    expect(t(-100)).toThrow()
    expect(() => totalDoBloco([trad(10_000)], com({ desconto: { tipo: 'valor', valor: -1 } }))).toThrow()
  })

  it('equivalentes: 10% de R$ 80,00 = R$ 8,00 e R$ 10,00 de R$ 80,00 = 12,5%', () => {
    expect(equivalenteDoDesconto({ tipo: 'pct', pct: 1000 }, 8_000, true)).toEqual({
      valor: 800,
      pct: 1000,
      pctUmaCasa: 100,
    })
    expect(equivalenteDoDesconto({ tipo: 'valor', valor: 1_000 }, 8_000, true)).toEqual({
      valor: 1_000,
      pct: 1250,
      pctUmaCasa: 125,
    })
    expect(equivalenteDoDesconto({ tipo: 'valor', valor: 1_000 }, 0, true)).toEqual({
      valor: 1_000,
      pct: null,
      pctUmaCasa: null,
    })
    expect(equivalenteDoDesconto(null, 8_000, true)).toEqual({ valor: 0, pct: null, pctUmaCasa: null })
  })

  it('só Apostilamento: o equivalente do desconto não mostra desconto que não existe', () => {
    const apo = itemComLinhas('apostilamento', [['apostilamento', 30_000]])
    const desconto = { tipo: 'pct' as const, pct: 1000 }
    const bloco = totalDoBloco([apo], com({ desconto }))
    expect(equivalenteDoDesconto(desconto, bloco.bruto, bloco.descontoPermitido)).toEqual({
      valor: 0,
      pct: null,
      pctUmaCasa: null,
    })
    const emValor = { tipo: 'valor' as const, valor: 5_000 }
    expect(equivalenteDoDesconto(emValor, bloco.bruto, bloco.descontoPermitido).valor).toBe(0)
  })

  it('o percentual de uma casa é arredondado uma só vez (12,449% mostra 12,4, não 12,5)', () => {
    const r = equivalenteDoDesconto({ tipo: 'valor', valor: 124_490 }, 1_000_000, true)
    expect(r.pct).toBe(1245)
    expect(r.pctUmaCasa).toBe(124)
    expect(ajusteManual(1_000_000, 1_124_490).pctUmaCasa).toBe(124)
    expect(valorDoBV(1_000_000, { tipo: 'valor', valor: 124_490 }).pctUmaCasa).toBe(124)
  })
})

describe('total digitado (R6) e arredondar (R7)', () => {
  it('diferença e % sobre o calculado: R$ 104,89 e R$ 105,00 = +R$ 0,11 e 0,10%', () => {
    expect(ajusteManual(10_489, 10_500)).toEqual({ diferenca: 11, pct: 10, pctUmaCasa: 1 })
  })

  it('digitado igual ao calculado: diferença zero; calculado zero: % nulo; digitado menor: negativo', () => {
    expect(ajusteManual(10_000, 10_000)).toEqual({ diferenca: 0, pct: 0, pctUmaCasa: 0 })
    expect(ajusteManual(0, 500)).toEqual({ diferenca: 500, pct: null, pctUmaCasa: null })
    expect(ajusteManual(10_000, 9_000)).toEqual({ diferenca: -1_000, pct: -1000, pctUmaCasa: -100 })
  })

  it('arredondar para o próximo múltiplo de 5', () => {
    expect(arredondarParaCima5(0)).toBe(0)
    expect(arredondarParaCima5(1)).toBe(500)
    expect(arredondarParaCima5(49_999)).toBe(50_000)
    expect(arredondarParaCima5(50_000)).toBe(50_000)
    expect(arredondarParaCima5(50_001)).toBe(50_500)
    expect(arredondarParaCima5(10_499)).toBe(10_500)
    expect(arredondarParaCima5(10_500)).toBe(10_500)
    expect(arredondarParaCima5(10_501)).toBe(11_000)
  })

  it('arredondar: número grande no limite seguro e estouro', () => {
    const grande = 9_007_199_254_740_500 // múltiplo de 500 abaixo do limite seguro
    expect(arredondarParaCima5(grande)).toBe(grande)
    expect(() => arredondarParaCima5(Number.MAX_SAFE_INTEGER)).toThrow()
    expect(() => arredondarParaCima5(-1)).toThrow()
    expect(() => arredondarParaCima5(10.5)).toThrow()
  })

  it('o total digitado só existe sem opções e sem valor por arquivo (R17)', () => {
    expect(podeDigitarTotal(false, [1, 2], false)).toBe(true)
    expect(podeDigitarTotal(true, [1], false)).toBe(true) // um item só: opções inativas
    expect(podeDigitarTotal(true, [1, 2], false)).toBe(false)
    expect(podeDigitarTotal(false, [1, 2], true)).toBe(false)
  })
})

describe('B.V. (R8)', () => {
  it('10% de R$ 90,00 = R$ 9,00 e líquido R$ 81,00', () => {
    expect(valorDoBV(9_000, { tipo: 'pct', pct: 1000 })).toEqual({
      valor: 900,
      liquido: 8_100,
      pct: 1000,
      pctUmaCasa: 100,
    })
  })

  it('em valor: R$ 10,00 de R$ 90,00 = 11,11%', () => {
    expect(valorDoBV(9_000, { tipo: 'valor', valor: 1_000 })).toEqual({
      valor: 1_000,
      liquido: 8_000,
      pct: 1111,
      pctUmaCasa: 111,
    })
  })

  it('sem B.V. é zero e o líquido é o total', () => {
    expect(valorDoBV(9_000, null)).toEqual({ valor: 0, liquido: 9_000, pct: null, pctUmaCasa: null })
  })

  it('B.V. maior que o total: líquido negativo (pergunta 7)', () => {
    expect(valorDoBV(1_000, { tipo: 'valor', valor: 1_500 }).liquido).toBe(-500)
  })

  it('total zero com B.V. em valor: % nulo; percentual fora de faixa recusado', () => {
    expect(valorDoBV(0, { tipo: 'valor', valor: 100 }).pct).toBeNull()
    expect(() => valorDoBV(1_000, { tipo: 'pct', pct: 100_000 })).toThrow()
  })
})

describe('moeda', () => {
  it('subtotal fora do real é recusado', () => {
    expect(() => totalDoBloco([trad(1_000, 'USD' as never)], SEM_NADA)).toThrow()
  })

  it('R$ de ponta a ponta', () => {
    const r = totalDoBloco(
      [trad(10_000)],
      com({ urgencia: { ativa: true, pct: 1000 }, desconto: { tipo: 'valor', valor: 500 } }),
    )
    expect(r.moeda).toBe('BRL')
    expect(r.calculado).toBe(10_500)
  })

  it('valor zero em tudo: total zero', () => {
    expect(totalDoBloco([trad(0)], com({ urgencia: { ativa: true, pct: 1000 } })).calculado).toBe(0)
  })

  it('total do item que não bate com as linhas é recusado', () => {
    const quebrado: ItemComSubtotal = { servico: 'simples', subtotal: { ...trad(1_000).subtotal, total: 999 } }
    expect(() => totalDoBloco([quebrado], SEM_NADA)).toThrow()
  })
})
