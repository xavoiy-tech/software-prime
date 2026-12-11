import { describe, expect, it } from 'vitest'
import { formatarDinheiro } from './formato'
import {
  linhaDoOrcamentoEDoSolicitante,
  linhaDoPagamento,
  linhaDosDadosFiscais,
  linhaDoValorEDaParcela,
  montarTextoDaNota,
  rotuloDoDocumentoDoCliente,
} from './textoDaNota'

const r = (centavos: number) => formatarDinheiro(centavos, 'BRL')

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

describe('linhaDoValorEDaParcela', () => {
  const parcelas = [
    { numero: 1, dias: 30, valor: 100000 },
    { numero: 2, dias: 60, valor: 50000 },
    { numero: 3, dias: 90, valor: 150000 },
  ]
  it('nota única sem parcelas: só o valor', () => {
    expect(linhaDoValorEDaParcela({ total: 300000 })).toBe(`Valor: ${r(300000)}`)
    expect(linhaDoValorEDaParcela({ total: 300000, parcelas: null })).toBe(`Valor: ${r(300000)}`)
  })
  it('nota única com 3 parcelas: total e cada parcela com vencimento', () => {
    expect(
      linhaDoValorEDaParcela({
        total: 300000,
        parcelas: { parcelas, vencimentos: ['2027-01-07', '2027-02-08', '2027-03-08'] },
      }),
    ).toBe(
      `Valor: ${r(300000)} – Parcelas: 1ª ${r(100000)}, vence 07/01/2027; 2ª ${r(50000)}, vence 08/02/2027; 3ª ${r(150000)}, vence 08/03/2027`,
    )
  })
  it('só uma parcela: "Parcela 2 de 3" com o valor e o vencimento daquela parcela', () => {
    expect(
      linhaDoValorEDaParcela({ total: 50000, parcelaVigente: { numero: 2, de: 3, vencimento: '2027-03-07' } }),
    ).toBe(`Parcela 2 de 3 – Valor: ${r(50000)} – vence 07/03/2027`)
  })
  it('primeira e última parcela', () => {
    expect(
      linhaDoValorEDaParcela({ total: 100000, parcelaVigente: { numero: 1, de: 3, vencimento: '2027-01-07' } }),
    ).toBe(`Parcela 1 de 3 – Valor: ${r(100000)} – vence 07/01/2027`)
    expect(
      linhaDoValorEDaParcela({ total: 150000, parcelaVigente: { numero: 3, de: 3, vencimento: '2027-03-08' } }),
    ).toBe(`Parcela 3 de 3 – Valor: ${r(150000)} – vence 08/03/2027`)
  })
  it('parcela sem vencimento', () => {
    expect(linhaDoValorEDaParcela({ total: 50000, parcelaVigente: { numero: 2, de: 3, vencimento: null } })).toBe(
      `Parcela 2 de 3 – Valor: ${r(50000)} – sem vencimento`,
    )
  })
  it('valor zero e centavos', () => {
    expect(linhaDoValorEDaParcela({ total: 0 })).toBe(`Valor: ${r(0)}`)
    expect(linhaDoValorEDaParcela({ total: 100001 })).toContain('1.000,01')
  })
})

describe('linhaDoPagamento', () => {
  // Chave inventada para o teste: o código não guarda chave nenhuma.
  it('chave CNPJ formatada, com titular', () => {
    expect(linhaDoPagamento({ chave: '12345678000195', tipo: 'cnpj', titular: 'Empresa Teste Ltda' })).toBe(
      'Pagamento: Chave pix (CNPJ): 12.345.678/0001-95 – Titular: Empresa Teste Ltda',
    )
  })
  it('e-mail, telefone e aleatória, sem titular', () => {
    expect(linhaDoPagamento({ chave: 'caixa@exemplo.invalid', tipo: 'email', titular: null })).toBe(
      'Pagamento: Chave pix: caixa@exemplo.invalid',
    )
    expect(linhaDoPagamento({ chave: '+5511900000000', tipo: 'telefone', titular: ' ' })).toBe(
      'Pagamento: Chave pix: +5511900000000',
    )
    expect(linhaDoPagamento({ chave: '00000000-aaaa-bbbb-cccc-111111111111', tipo: 'aleatoria', titular: null })).toBe(
      'Pagamento: Chave pix: 00000000-aaaa-bbbb-cccc-111111111111',
    )
  })
  it('sem chave: sem linha', () => {
    expect(linhaDoPagamento({ chave: null, tipo: null, titular: 'Empresa' })).toBeNull()
    expect(linhaDoPagamento({ chave: '  ', tipo: 'email', titular: null })).toBeNull()
  })
})

describe('dados fiscais do cliente', () => {
  it('empresa: CNPJ formatado', () => {
    expect(linhaDosDadosFiscais({ tipoCliente: 'pj', documentoDoCliente: '11222333000181' })).toBe(
      'Dados fiscais: CNPJ do cliente 11.222.333/0001-81',
    )
  })
  it('pessoa física: rótulo CPF', () => {
    expect(linhaDosDadosFiscais({ tipoCliente: 'pf', documentoDoCliente: '12345678909' })).toBe(
      'Dados fiscais: CPF do cliente 123.456.789-09',
    )
  })
  it('cliente de fora: Tax ID sem formatar', () => {
    expect(linhaDosDadosFiscais({ tipoCliente: 'estrangeira', documentoDoCliente: '12-3456789' })).toBe(
      'Dados fiscais: Tax ID do cliente 12-3456789',
    )
  })
  it('número fora do padrão: "Documento"', () => {
    expect(rotuloDoDocumentoDoCliente('pj', '123')).toBe('Documento')
    expect(rotuloDoDocumentoDoCliente(null, '12345678909')).toBe('CPF')
  })
  it('sem documento: sem linha e sem "undefined"', () => {
    expect(linhaDosDadosFiscais({ tipoCliente: 'pj', documentoDoCliente: null })).toBeNull()
    expect(linhaDosDadosFiscais({ tipoCliente: 'pj', documentoDoCliente: '' })).toBeNull()
  })
})

describe('montarTextoDaNota', () => {
  it('orçamento de empresa: as quatro linhas', () => {
    const texto = montarTextoDaNota({
      orcamentos: [{ numero: '34395', solicitante: 'Maria Souza' }],
      valor: { total: 300000 },
      pagamento: { chave: '12345678000195', tipo: 'cnpj', titular: null },
      fiscal: { tipoCliente: 'pj', documentoDoCliente: '11222333000181' },
    })
    expect(texto.split('\n')).toEqual([
      'Orçamento 34395 · Solicitante: Maria Souza',
      `Valor: ${r(300000)}`,
      'Pagamento: Chave pix (CNPJ): 12.345.678/0001-95',
      'Dados fiscais: CNPJ do cliente 11.222.333/0001-81',
    ])
  })
  it('pessoa física sem chave Pix cadastrada: linha de pagamento some', () => {
    const texto = montarTextoDaNota({
      orcamentos: [{ numero: 'U9', solicitante: null }],
      valor: { total: 10000, parcelaVigente: { numero: 1, de: 2, vencimento: '2027-01-07' } },
      pagamento: { chave: null, tipo: null, titular: null },
      fiscal: { tipoCliente: 'pf', documentoDoCliente: '12345678909' },
    })
    expect(texto).not.toMatch(/Pagamento|undefined|null/)
    expect(texto.split('\n')).toHaveLength(3)
    expect(texto).toContain('CPF do cliente')
  })
  it('sem pagamento nem fiscal, só orçamento e valor', () => {
    expect(montarTextoDaNota({ orcamentos: [], valor: { total: 0 } })).toBe(`Valor: ${r(0)}`)
  })
})
