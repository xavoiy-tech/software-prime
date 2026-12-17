import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  aprovadoEmDaParte,
  dataBaseDoPagamento,
  opcaoQuandoPagar,
  opcoesQuandoPagar,
  pagamentoDaOpcao,
  QUANDO_PAGAR_PADRAO,
  textoPagamento,
  validarPagamento,
  vencimentoDoPagamento,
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

describe('dataBaseDoPagamento e vencimentoDoPagamento (T-169 C)', () => {
  const aprov = { modo: 'aprovacao' as const, dias: null }

  it('"mediante aprovação" sem marcação não tem data nem vencimento', () => {
    expect(dataBaseDoPagamento({ modo: 'aprovacao', concluidaEm: '2027-03-01' })).toBeNull()
    expect(dataBaseDoPagamento({ modo: 'aprovacao', concluidaEm: '2027-03-01', aprovadoEm: null })).toBeNull()
    expect(vencimentoDoPagamento({ ...aprov, concluidaEm: '2027-03-01', aprovadoEm: null }, cal)).toBeNull()
  })

  it('com marcação vence no dia da marcação, não no da conclusão', () => {
    // Concluída na segunda 01/03; marcada três dias depois, na quinta 04/03.
    expect(vencimentoDoPagamento({ ...aprov, concluidaEm: '2027-03-01', aprovadoEm: '2027-03-04' }, cal)).toBe(
      '2027-03-04',
    )
    expect(vencimentoDoPagamento({ ...aprov, concluidaEm: '2027-03-01', aprovadoEm: '2027-03-01' }, cal)).toBe(
      '2027-03-01',
    )
  })

  it('marcação em sábado, domingo ou feriado passa ao próximo dia útil pelo calendário recebido', () => {
    const v = (aprovadoEm: string, c = cal) =>
      vencimentoDoPagamento({ ...aprov, concluidaEm: '2027-03-01', aprovadoEm }, c)
    expect(v('2027-03-06')).toBe('2027-03-08') // sábado
    expect(v('2027-03-07')).toBe('2027-03-08') // domingo
    const comFeriado = criarCalendario([{ data: '2027-03-04', nome: 'Feriado local' }])
    expect(v('2027-03-04')).toBe('2027-03-04') // sem o feriado, é quinta normal
    expect(v('2027-03-04', comFeriado)).toBe('2027-03-05')
  })

  it('marcação anterior à conclusão (conclusão desfeita e refeita) é ignorada', () => {
    expect(dataBaseDoPagamento({ modo: 'aprovacao', concluidaEm: '2027-03-05', aprovadoEm: '2027-03-01' })).toBeNull()
  })

  it('forma trocada no cadastro: a marcação é ignorada e conta da conclusão', () => {
    expect(
      vencimentoDoPagamento({ modo: 'dias', dias: 30, concluidaEm: '2027-03-01', aprovadoEm: '2027-03-09' }, cal),
    ).toBe('2027-03-31')
    expect(dataBaseDoPagamento({ modo: 'mes20', concluidaEm: '2027-03-01', aprovadoEm: '2027-03-09' })).toBe(
      '2027-03-01',
    )
  })

  it('os outros modos contam da conclusão e nunca ficam sem vencimento', () => {
    for (const modo of ['dias', 'mes20', 'outro', 'antecipado', 'combinado'] as const)
      expect(
        vencimentoDoPagamento({ modo, dias: modo === 'dias' ? 10 : null, concluidaEm: '2027-03-01' }, cal),
      ).not.toBeNull()
  })

  it('virada de ano: marcada em 30/12 e 02/01', () => {
    const v = (aprovadoEm: string) => vencimentoDoPagamento({ ...aprov, concluidaEm: '2026-12-28', aprovadoEm }, cal)
    expect(v('2026-12-30')).toBe('2026-12-30')
    // 02/01/2027 é sábado: passa para a segunda 04/01.
    expect(v('2027-01-02')).toBe('2027-01-04')
  })
})

describe('aprovadoEmDaParte', () => {
  const c = '2026-12-04T15:00:00Z'
  it('sem conclusão não há data', () => {
    expect(aprovadoEmDaParte({ marcadaEm: '2026-12-08T13:00:00Z', concluidaEm: null, jobCancelado: false })).toBeNull()
  })
  it('sem marcação não há data', () => {
    expect(aprovadoEmDaParte({ marcadaEm: null, concluidaEm: c, jobCancelado: false })).toBeNull()
  })
  it('a marcação vira o dia de São Paulo (23h de 08/12 em SP já é 09/12 em UTC)', () => {
    expect(aprovadoEmDaParte({ marcadaEm: '2026-12-09T02:30:00Z', concluidaEm: c, jobCancelado: false })).toBe(
      '2026-12-08',
    )
  })
  it('marcação anterior à conclusão, mesmo no mesmo dia, não vale', () => {
    expect(aprovadoEmDaParte({ marcadaEm: '2026-12-04T10:00:00Z', concluidaEm: c, jobCancelado: false })).toBeNull()
  })
  it('job cancelado conta da data que a leitura entrega', () => {
    expect(aprovadoEmDaParte({ marcadaEm: null, concluidaEm: c, jobCancelado: true })).toBe('2026-12-04')
  })
})

describe('conclusão desfeita e refeita (T-181 R7)', () => {
  it('"mediante aprovação": a marcação antiga, anterior à nova conclusão, é ignorada', () => {
    // Concluída em 04/12, aprovada em 05/12 (11h), desfeita, concluída de novo em 07/12 (15h): a marcação é velha.
    const nova = '2026-12-07T15:00:00Z'
    expect(aprovadoEmDaParte({ marcadaEm: '2026-12-05T14:00:00Z', concluidaEm: nova, jobCancelado: false })).toBeNull()
    expect(
      vencimentoDoPagamento(
        { modo: 'aprovacao', dias: null, concluidaEm: '2026-12-07', aprovadoEm: null },
        criarCalendario(),
      ),
    ).toBeNull()
  })

  it('30 dias: o vencimento novo conta da nova conclusão, passando ao próximo dia útil se for folga', () => {
    // Antes: concluída em 01/03/2027 vencia em 31/03. Refeita em 05/03 (um dia útil): vence 04/04 (domingo) -> 05/04.
    const antes = vencimentoDoPagamento({ modo: 'dias', dias: 30, concluidaEm: '2027-03-01' }, criarCalendario())
    const depois = vencimentoDoPagamento({ modo: 'dias', dias: 30, concluidaEm: '2027-03-05' }, criarCalendario())
    expect(antes).toBe('2027-03-31')
    expect(depois).toBe('2027-04-05')
  })

  it('mes20: concluir de novo em outro mês muda o dia 20 que vale', () => {
    expect(vencimentoDoPagamento({ modo: 'mes20', dias: null, concluidaEm: '2027-03-30' }, criarCalendario())).toBe(
      '2027-04-20',
    )
    expect(vencimentoDoPagamento({ modo: 'mes20', dias: null, concluidaEm: '2027-04-02' }, criarCalendario())).toBe(
      '2027-05-20',
    )
  })
})
