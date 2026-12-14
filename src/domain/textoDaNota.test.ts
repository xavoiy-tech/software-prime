import { describe, expect, it } from 'vitest'
import { formatarDinheiro } from './formato'
import {
  linhaDaChavePix,
  linhaDoBanco,
  linhaDoOrcamentoEDoSolicitante,
  linhaDoVencimento,
  linhasDosValores,
  montarTextoDaNota,
  type PagamentoDaNota,
} from './textoDaNota'

const r = (centavos: number) => formatarDinheiro(centavos, 'BRL')

// Dados inventados para o teste: o código não guarda banco nem chave nenhuma.
const semPagamento: PagamentoDaNota = {
  banco: null,
  agencia: null,
  conta: null,
  chave: null,
  tipo: null,
  titular: null,
}
const pagamento = (p: Partial<PagamentoDaNota>): PagamentoDaNota => ({ ...semPagamento, ...p })

describe('linhaDoOrcamentoEDoSolicitante', () => {
  it('orçamento com solicitante', () => {
    expect(linhaDoOrcamentoEDoSolicitante([{ numero: '34395', solicitante: 'Maria Souza' }])).toBe(
      'Orçamento 34395 · Solicitante: Maria Souza',
    )
  })
  it('sem solicitante: só o orçamento', () => {
    expect(linhaDoOrcamentoEDoSolicitante([{ numero: '34395', solicitante: null }])).toBe('Orçamento 34395')
  })
  it('número antigo com U (texto)', () => {
    expect(linhaDoOrcamentoEDoSolicitante([{ numero: 'U123', solicitante: '  ' }])).toBe('Orçamento U123')
  })
  it('nota do mês: números e solicitantes sem repetir, na ordem', () => {
    expect(
      linhaDoOrcamentoEDoSolicitante([
        { numero: '10', solicitante: 'Ana' },
        { numero: '11', solicitante: 'Bia' },
        { numero: '10', solicitante: 'Ana' },
        { numero: '12', solicitante: 'Ana' },
      ]),
    ).toBe('Orçamentos 10, 11, 12 · Solicitantes: Ana, Bia')
  })
  it('sem nada: sem linha', () => {
    expect(linhaDoOrcamentoEDoSolicitante([])).toBeNull()
    expect(linhaDoOrcamentoEDoSolicitante([{ numero: '', solicitante: null }])).toBeNull()
  })
})

describe('linhaDoVencimento', () => {
  const parcelas = [
    { numero: 1, dias: 30, valor: 100000 },
    { numero: 2, dias: 60, valor: 50000 },
    { numero: 3, dias: 90, valor: 150000 },
  ]
  it('sem parcelas: o vencimento da janela', () => {
    expect(linhaDoVencimento({ vencimento: '2027-03-07' })).toBe('Vencimento: 07/03/2027')
  })
  it('sem data: sem linha', () => {
    expect(linhaDoVencimento({ vencimento: null, parcelas: null })).toBeNull()
  })
  it('nota única com 3 parcelas: cada parcela com o valor e o vencimento', () => {
    expect(
      linhaDoVencimento({
        vencimento: '2027-03-08',
        parcelas: { parcelas, vencimentos: ['2027-01-07', '2027-02-08', '2027-03-08'] },
      }),
    ).toBe(
      `Parcelas: 1ª ${r(100000)}, vence 07/01/2027; 2ª ${r(50000)}, vence 08/02/2027; 3ª ${r(150000)}, vence 08/03/2027`,
    )
  })
  it('só uma parcela: "Parcela 2 de 3" com o vencimento dela, primeira e última', () => {
    expect(linhaDoVencimento({ vencimento: '2027-02-08', parcelaVigente: { numero: 2, de: 3 } })).toBe(
      'Parcela 2 de 3 – vence 08/02/2027',
    )
    expect(linhaDoVencimento({ vencimento: '2027-01-07', parcelaVigente: { numero: 1, de: 3 } })).toBe(
      'Parcela 1 de 3 – vence 07/01/2027',
    )
    expect(linhaDoVencimento({ vencimento: '2027-03-08', parcelaVigente: { numero: 3, de: 3 } })).toBe(
      'Parcela 3 de 3 – vence 08/03/2027',
    )
  })
  it('parcela sem vencimento', () => {
    expect(linhaDoVencimento({ vencimento: null, parcelaVigente: { numero: 2, de: 3 } })).toBe(
      'Parcela 2 de 3 – sem vencimento',
    )
  })
})

describe('linhaDoBanco', () => {
  it('banco, agência e conta da empresa', () => {
    expect(linhaDoBanco(pagamento({ banco: 'Banco Teste', agencia: '0001', conta: '12345-6' }))).toBe(
      'Banco: Banco Teste · Agência: 0001 · Conta: 12345-6',
    )
  })
  it('só o que está preenchido; nada preenchido, sem linha', () => {
    expect(linhaDoBanco(pagamento({ banco: ' Banco Teste ', conta: '  ' }))).toBe('Banco: Banco Teste')
    expect(linhaDoBanco(semPagamento)).toBeNull()
  })
})

describe('linhaDaChavePix', () => {
  it('chave CNPJ formatada, com titular', () => {
    expect(linhaDaChavePix(pagamento({ chave: '12345678000195', tipo: 'cnpj', titular: 'Empresa Teste Ltda' }))).toBe(
      'Chave pix (CNPJ): 12.345.678/0001-95 – Titular: Empresa Teste Ltda',
    )
  })
  it('e-mail, telefone e aleatória, sem titular', () => {
    expect(linhaDaChavePix(pagamento({ chave: 'caixa@exemplo.invalid', tipo: 'email' }))).toBe(
      'Chave pix: caixa@exemplo.invalid',
    )
    expect(linhaDaChavePix(pagamento({ chave: '+5511900000000', tipo: 'telefone', titular: ' ' }))).toBe(
      'Chave pix: +5511900000000',
    )
    expect(linhaDaChavePix(pagamento({ chave: '00000000-aaaa-bbbb-cccc-111111111111', tipo: 'aleatoria' }))).toBe(
      'Chave pix: 00000000-aaaa-bbbb-cccc-111111111111',
    )
  })
  it('sem chave: sem linha', () => {
    expect(linhaDaChavePix(pagamento({ titular: 'Empresa' }))).toBeNull()
    expect(linhaDaChavePix(pagamento({ chave: '  ', tipo: 'email' }))).toBeNull()
  })
})

describe('linhasDosValores', () => {
  it('líquido, bruto e impostos detalhados, nesta ordem', () => {
    expect(linhasDosValores({ liquido: 246000, bruto: 300000, imposto: 54000, impostoPct: 1800 })).toEqual([
      `Valor líquido a pagar: ${r(246000)}`,
      `Valor total bruto: ${r(300000)}`,
      `Impostos (18%): ${r(54000)}`,
    ])
  })
  it('invoice (sem imposto): não há linha de impostos', () => {
    expect(linhasDosValores({ liquido: 300000, bruto: 300000, imposto: 0, impostoPct: 0 })).toEqual([
      `Valor líquido a pagar: ${r(300000)}`,
      `Valor total bruto: ${r(300000)}`,
    ])
  })
  it('percentual quebrado e centavos', () => {
    const linhas = linhasDosValores({ liquido: 83501, bruto: 100001, imposto: 16500, impostoPct: 1650 })
    expect(linhas[1]).toContain('1.000,01')
    expect(linhas[2]).toBe(`Impostos (16,5%): ${r(16500)}`)
  })
  it('valor zero', () => {
    expect(linhasDosValores({ liquido: 0, bruto: 0, imposto: 0, impostoPct: 1800 })).toHaveLength(3)
  })
})

describe('montarTextoDaNota', () => {
  it('as linhas na ordem da resposta da Fernanda, sem o documento do cliente', () => {
    const texto = montarTextoDaNota({
      orcamentos: [{ numero: '34395', solicitante: 'Maria Souza' }],
      vencimento: { vencimento: '2027-03-07' },
      pagamento: pagamento({
        banco: 'Banco Teste',
        agencia: '0001',
        conta: '12345-6',
        chave: '12345678000195',
        tipo: 'cnpj',
      }),
      valores: { liquido: 246000, bruto: 300000, imposto: 54000, impostoPct: 1800 },
    })
    expect(texto.split('\n')).toEqual([
      'Orçamento 34395 · Solicitante: Maria Souza',
      'Vencimento: 07/03/2027',
      'Banco: Banco Teste · Agência: 0001 · Conta: 12345-6',
      'Chave pix (CNPJ): 12.345.678/0001-95',
      `Valor líquido a pagar: ${r(246000)}`,
      `Valor total bruto: ${r(300000)}`,
      `Impostos (18%): ${r(54000)}`,
    ])
  })
  it('sem nada cadastrado, só os valores, sem "undefined" nem "null"', () => {
    const texto = montarTextoDaNota({
      orcamentos: [],
      vencimento: { vencimento: null },
      pagamento: semPagamento,
      valores: { liquido: 0, bruto: 0, imposto: 0, impostoPct: 0 },
    })
    expect(texto).toBe(`Valor líquido a pagar: ${r(0)}\nValor total bruto: ${r(0)}`)
  })
})
