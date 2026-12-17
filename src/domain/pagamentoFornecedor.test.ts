import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  opcaoQuandoPagar,
  opcoesQuandoPagar,
  pagamentoDaOpcao,
  QUANDO_PAGAR_PADRAO,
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

  it('o feriado vem só do calendário recebido: com e sem ele, datas diferentes', () => {
    const comRecesso = criarCalendario([{ data: '2027-04-20', nome: 'Recesso' }])
    expect(vencimentoFornecedor('2027-03-15', 'mes20', null, cal)).toBe('2027-04-20')
    expect(vencimentoFornecedor('2027-03-15', 'mes20', null, comRecesso)).toBe('2027-04-22')
  })

  it('feriado na sexta e na segunda em sequência: vence na terça', () => {
    const emenda = criarCalendario([
      { data: '2027-03-12', nome: 'Recesso' },
      { data: '2027-03-15', nome: 'Recesso' },
    ])
    expect(vencimentoFornecedor('2027-03-12', 'aprovacao', null, emenda)).toBe('2027-03-16')
  })

  it('mes20: conclusão no dia 1, no dia 20 e no dia 31 cai no dia 20 do mês seguinte', () => {
    for (const dia of ['2027-03-01', '2027-03-20', '2027-03-31'])
      expect(vencimentoFornecedor(dia, 'mes20', null, cal)).toBe('2027-04-20')
  })

  it('mes20 de janeiro: dia 20 de fevereiro (sábado) passa para a segunda', () => {
    expect(vencimentoFornecedor('2027-01-04', 'mes20', null, cal)).toBe('2027-02-22')
  })

  it('dias: 1 dia, 30 dias na virada de ano e conclusão num sábado', () => {
    expect(vencimentoFornecedor('2027-05-13', 'dias', 1, cal)).toBe('2027-05-14')
    expect(vencimentoFornecedor('2027-12-15', 'dias', 30, cal)).toBe('2028-01-14')
    expect(vencimentoFornecedor('2027-05-15', 'dias', 30, cal)).toBe('2027-06-14')
  })

  it('conclusão num feriado nos modos sem contagem: próximo dia útil', () => {
    for (const modo of ['aprovacao', 'outro', 'antecipado', 'combinado'] as const)
      expect(vencimentoFornecedor('2027-04-21', modo, null, cal)).toBe('2027-04-22')
  })

  it('o padrão de quem não tem regra no cadastro é 30 dias', () => {
    expect(QUANDO_PAGAR_PADRAO).toEqual({ modo: 'dias', dias: 30 })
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
    expect(textoPagamento('antecipado', null, null)).toBe('Adiantado, antes do trabalho')
    expect(textoPagamento('combinado', null, null)).toBe('Combinado caso a caso')
  })
})

describe('validarPagamento', () => {
  it('dias exige número maior que zero', () => {
    expect(validarPagamento({ modo: 'dias', dias: null, texto: null })).toEqual(['Informe quantos dias após a entrega'])
    expect(validarPagamento({ modo: 'dias', dias: 0, texto: null })).toHaveLength(1)
    expect(validarPagamento({ modo: 'dias', dias: -1, texto: null })).toHaveLength(1)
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

  it('as seis formas da Fernanda e "Outro" aparecem sempre, na ordem dela', () => {
    expect(opcoesQuandoPagar().map((o) => o.valor)).toEqual([
      'aprovacao',
      'd30',
      'dias',
      'mes20',
      'antecipado',
      'combinado',
      'outro',
    ])
    expect(opcoesQuandoPagar().map((o) => o.rotulo)).toContain('Adiantado, antes do trabalho')
    expect(opcoesQuandoPagar().map((o) => o.rotulo)).toContain('Combinado caso a caso')
  })

  it('adiantado e caso a caso são opções próprias, gravadas sem dias nem texto e aceitas pela validação', () => {
    expect(opcaoQuandoPagar('antecipado', null)).toBe('antecipado')
    expect(opcaoQuandoPagar('combinado', null)).toBe('combinado')
    expect(pagamentoDaOpcao('antecipado', 45, 'x')).toEqual({ modo: 'antecipado', dias: null, texto: null })
    expect(validarPagamento({ modo: 'antecipado', dias: null, texto: null })).toEqual([])
    expect(validarPagamento({ modo: 'combinado', dias: null, texto: null })).toEqual([])
  })

  it('adiantado e caso a caso vencem no dia da conclusão (próximo dia útil se for folga)', () => {
    expect(vencimentoFornecedor('2027-03-17', 'antecipado', null, cal)).toBe('2027-03-17')
    expect(vencimentoFornecedor('2027-03-17', 'combinado', null, cal)).toBe('2027-03-17')
    expect(vencimentoFornecedor('2027-03-20', 'antecipado', null, cal)).toBe('2027-03-22')
    expect(vencimentoFornecedor('2027-03-20', 'combinado', null, cal)).toBe('2027-03-22')
  })

  it('a opção vira o que se grava, sem dias nem texto de outro modo', () => {
    expect(pagamentoDaOpcao('d30', 99, 'x')).toEqual({ modo: 'dias', dias: 30, texto: null })
    expect(pagamentoDaOpcao('dias', 45, 'x')).toEqual({ modo: 'dias', dias: 45, texto: null })
    expect(pagamentoDaOpcao('outro', 45, ' x ')).toEqual({ modo: 'outro', dias: null, texto: 'x' })
    expect(pagamentoDaOpcao('mes20', 45, 'x')).toEqual({ modo: 'mes20', dias: null, texto: null })
    expect(pagamentoDaOpcao('combinado', null, '')).toEqual({ modo: 'combinado', dias: null, texto: null })
  })
})
