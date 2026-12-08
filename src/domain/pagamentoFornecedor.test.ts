import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  opcaoQuandoPagar,
  opcoesQuandoPagar,
  pagamentoDaOpcao,
  textoPagamento,
  validarPagamento,
  vencimentoFornecedor,
} from './pagamentoFornecedor'

const cal = criarCalendario()

describe('vencimentoFornecedor', () => {
  it('mes20: dia 20 do mês seguinte', () => {
    expect(vencimentoFornecedor('2027-03-15', 'mes20', null, cal)).toBe('2027-04-20')
    expect(vencimentoFornecedor('2026-12-25', 'mes20', null, cal)).toBe('2027-01-20')
  })

  it('mes20 num sábado passa para a segunda', () => {
    expect(vencimentoFornecedor('2027-01-20', 'mes20', null, cal)).toBe('2027-02-22')
  })

  it('mes20 em dezembro: dia 20 de janeiro do ano seguinte', () => {
    expect(vencimentoFornecedor('2027-12-10', 'mes20', null, cal)).toBe('2028-01-20')
  })

  it('dias: conclusão + N dias corridos, com fevereiro bissexto e não bissexto', () => {
    expect(vencimentoFornecedor('2027-01-31', 'dias', 30, cal)).toBe('2027-03-02')
    expect(vencimentoFornecedor('2028-01-31', 'dias', 30, cal)).toBe('2028-03-01')
  })

  it('30 dias caindo num domingo passa para a segunda', () => {
    expect(vencimentoFornecedor('2027-03-05', 'dias', 30, cal)).toBe('2027-04-05')
  })

  it('caindo no Natal (sexta) passa para a segunda', () => {
    expect(vencimentoFornecedor('2026-11-25', 'dias', 30, cal)).toBe('2026-12-28')
  })

  it('feriado extra do calendário também pula', () => {
    const comExtra = criarCalendario([{ data: '2027-03-02', nome: 'Recesso' }])
    expect(vencimentoFornecedor('2027-01-31', 'dias', 30, comExtra)).toBe('2027-03-03')
  })

  it('dias sem número usa 30', () => {
    expect(vencimentoFornecedor('2027-01-01', 'dias', null, cal)).toBe('2027-02-01')
  })

  it('aprovação, outro, antecipado e combinado: a própria data da conclusão', () => {
    for (const modo of ['aprovacao', 'outro', 'antecipado', 'combinado'] as const)
      expect(vencimentoFornecedor('2027-05-14', modo, null, cal)).toBe('2027-05-14')
  })

  it('conclusão num sábado vence na segunda', () => {
    expect(vencimentoFornecedor('2027-05-15', 'aprovacao', null, cal)).toBe('2027-05-17')
  })

  it('data inválida é erro', () => {
    expect(() => vencimentoFornecedor('2027-02-30', 'mes20', null, cal)).toThrow(RangeError)
  })
})

describe('textoPagamento', () => {
  it('descreve cada modo', () => {
    expect(textoPagamento('dias', 45, null)).toBe('45 dias após a entrega')
    expect(textoPagamento('dias', null, null)).toBe('30 dias após a entrega')
    expect(textoPagamento('mes20', null, null)).toBe('Dia 20 do mês seguinte')
    expect(textoPagamento('aprovacao', null, null)).toBe('Mediante aprovação')
    expect(textoPagamento('outro', null, 'Metade na entrega')).toBe('Metade na entrega')
    expect(textoPagamento('outro', null, ' ')).toBe('Outro')
    expect(textoPagamento('antecipado', null, null)).toBe('Antecipado')
    expect(textoPagamento('combinado', null, null)).toBe('Combinado caso a caso')
  })
})

describe('validarPagamento', () => {
  it('dias exige número maior que zero', () => {
    expect(validarPagamento({ modo: 'dias', dias: null, texto: null })).toEqual(['Informe quantos dias após a entrega'])
    expect(validarPagamento({ modo: 'dias', dias: 0, texto: null })).toHaveLength(1)
    expect(validarPagamento({ modo: 'dias', dias: 45, texto: null })).toEqual([])
  })
  it('outro exige texto', () => {
    expect(validarPagamento({ modo: 'outro', dias: null, texto: '  ' })).toEqual(['Descreva a forma de pagamento'])
    expect(validarPagamento({ modo: 'outro', dias: null, texto: 'x' })).toEqual([])
  })
  it('os demais modos não pedem nada', () => {
    expect(validarPagamento({ modo: 'mes20', dias: null, texto: null })).toEqual([])
  })
})

describe('opções do formulário', () => {
  it('30 dias é opção própria; outra quantidade de dias é "dias"', () => {
    expect(opcaoQuandoPagar('dias', 30)).toBe('d30')
    expect(opcaoQuandoPagar('dias', null)).toBe('d30')
    expect(opcaoQuandoPagar('dias', 45)).toBe('dias')
    expect(opcaoQuandoPagar('mes20', null)).toBe('mes20')
  })

  it('modo legado só aparece se já estiver gravado', () => {
    expect(opcoesQuandoPagar(null).map((o) => o.valor)).toEqual(['aprovacao', 'd30', 'dias', 'mes20', 'outro'])
    expect(opcoesQuandoPagar('antecipado').map((o) => o.valor)).toContain('antecipado')
    expect(opcoesQuandoPagar('mes20')).toHaveLength(5)
  })

  it('a opção vira o que se grava, sem dias nem texto de outro modo', () => {
    expect(pagamentoDaOpcao('d30', 99, 'x')).toEqual({ modo: 'dias', dias: 30, texto: null })
    expect(pagamentoDaOpcao('dias', 45, 'x')).toEqual({ modo: 'dias', dias: 45, texto: null })
    expect(pagamentoDaOpcao('outro', 45, ' x ')).toEqual({ modo: 'outro', dias: null, texto: 'x' })
    expect(pagamentoDaOpcao('mes20', 45, 'x')).toEqual({ modo: 'mes20', dias: null, texto: null })
    expect(pagamentoDaOpcao('combinado', null, '')).toEqual({ modo: 'combinado', dias: null, texto: null })
  })
})
