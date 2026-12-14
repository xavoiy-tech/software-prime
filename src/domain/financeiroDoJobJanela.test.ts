import { describe, expect, it } from 'vitest'
import {
  chaveDoComprovante,
  cobrancaParaGravar,
  dadosAtuaisDoJob,
  dadosIguais,
  dadosParaGravar,
  extensaoDoComprovante,
  faturamentoMensalEfetivo,
  faturamentoParaGravar,
  LIMITE_DO_COMPROVANTE,
  linhasDigitadasDasParcelas,
  MSG_COMPROVANTE,
  ordemDosSalvamentos,
  podeEscolherFaturamento,
  validarComprovante,
} from './financeiroDoJob'
import type { CondicaoDasParcelas, Parcela } from './parcelas'

describe('faturamento na janela do financeiro', () => {
  it('cliente que paga antes nunca é mensal, qualquer que seja a marca', () => {
    expect(faturamentoMensalEfetivo('antecipado', true)).toBe(false)
    expect(faturamentoMensalEfetivo('antecipado', null)).toBe(false)
  })

  it('só escolhe nota individual ou mensal quem não paga antes', () => {
    expect(podeEscolherFaturamento('antecipado')).toBe(false)
    expect(podeEscolherFaturamento('nota')).toBe(true)
    expect(podeEscolherFaturamento('mensal')).toBe(true)
  })

  it('escolher o que já vale não grava marca nova', () => {
    expect(faturamentoParaGravar(null, false, 'nota')).toBeNull()
    expect(faturamentoParaGravar(null, true, 'mensal')).toBeNull()
    expect(faturamentoParaGravar(true, true, 'nota')).toBe(true)
  })

  it('escolher diferente do que vale grava a marca', () => {
    expect(faturamentoParaGravar(null, true, 'nota')).toBe(true)
    expect(faturamentoParaGravar(null, false, 'mensal')).toBe(false)
    expect(faturamentoParaGravar(true, false, 'nota')).toBe(false)
  })

  it('cliente que paga antes não muda a marca', () => {
    expect(faturamentoParaGravar(null, true, 'antecipado')).toBeNull()
  })
})

describe('ordem dos dois salvamentos', () => {
  it('indo para cliente mensal, a cobrança sai primeiro (as parcelas ajustadas precisam sair antes)', () => {
    expect(ordemDosSalvamentos({ mensalAntes: false, mensalDepois: true })).toEqual(['cobranca', 'financeiro'])
  })

  it('nos outros casos o financeiro vai primeiro', () => {
    expect(ordemDosSalvamentos({ mensalAntes: true, mensalDepois: false })).toEqual(['financeiro', 'cobranca'])
    expect(ordemDosSalvamentos({ mensalAntes: false, mensalDepois: false })).toEqual(['financeiro', 'cobranca'])
    expect(ordemDosSalvamentos({ mensalAntes: true, mensalDepois: true })).toEqual(['financeiro', 'cobranca'])
  })
})

describe('o que mudou no financeiro do job', () => {
  const job = {
    previsaoManual: null,
    pedidoCompra: 'PC-1',
    faturamentoMensal: null,
    obsFaturamento: 'Mandar por e-mail',
    comprovantePath: null,
  }
  const entrada = {
    pedidoCompra: 'PC-1',
    previsaoManual: '',
    previsaoAutomatica: '2026-12-30',
    faturamentoMensal: null,
    obsFaturamento: 'Mandar por e-mail',
    comprovantePath: null,
  }

  it('nada digitado de novo: iguais, não chama o banco', () => {
    const lido = dadosParaGravar(entrada)
    expect(lido.ok).toBe(true)
    if (lido.ok) expect(dadosIguais(lido.dados, dadosAtuaisDoJob(job))).toBe(true)
  })

  it('texto vazio e nulo contam como a mesma coisa', () => {
    const lido = dadosParaGravar({ ...entrada, pedidoCompra: '  ', obsFaturamento: '' })
    expect(lido.ok).toBe(true)
    if (lido.ok)
      expect(dadosIguais(lido.dados, dadosAtuaisDoJob({ ...job, pedidoCompra: null, obsFaturamento: '  ' }))).toBe(true)
  })

  it('pedido de compra mudado: diferentes', () => {
    const lido = dadosParaGravar({ ...entrada, pedidoCompra: 'PC-2' })
    expect(lido.ok).toBe(true)
    if (lido.ok) expect(dadosIguais(lido.dados, dadosAtuaisDoJob(job))).toBe(false)
  })

  it('não há imposto no que a janela grava (T-168: o imposto é o padrão de Configurações)', () => {
    const lido = dadosParaGravar(entrada)
    expect(lido.ok).toBe(true)
    if (lido.ok) expect(Object.keys(lido.dados)).not.toContain('impostoPct')
  })
})

describe('comprovante de pagamento do cliente', () => {
  const pdf = { name: 'pix.pdf', type: 'application/pdf', size: 1000 }

  it('aceita PDF, PNG e JPEG', () => {
    expect(validarComprovante(pdf)).toBeNull()
    expect(validarComprovante({ name: 'a.png', type: 'image/png', size: 10 })).toBeNull()
    expect(validarComprovante({ name: 'a.jpeg', type: 'image/jpeg', size: 10 })).toBeNull()
  })

  it('sem tipo informado, vale a extensão do nome', () => {
    expect(extensaoDoComprovante({ name: 'FOTO.JPEG', type: '' })).toBe('jpg')
    expect(extensaoDoComprovante({ name: 'x.pdf', type: '' })).toBe('pdf')
    expect(extensaoDoComprovante({ name: 'x.docx', type: '' })).toBeNull()
  })

  it('recusa outro tipo', () => {
    expect(validarComprovante({ name: 'a.docx', type: 'application/msword', size: 10 })).toBe(MSG_COMPROVANTE.tipo)
  })

  it('recusa mais de 10 MB e aceita exatamente 10 MB', () => {
    expect(validarComprovante({ ...pdf, size: LIMITE_DO_COMPROVANTE + 1 })).toBe(MSG_COMPROVANTE.tamanho)
    expect(validarComprovante({ ...pdf, size: LIMITE_DO_COMPROVANTE })).toBeNull()
  })

  it('a chave no depósito é ano/código.extensão', () => {
    expect(chaveDoComprovante('2026-12-10', '3f2a', 'pdf')).toBe('2026/3f2a.pdf')
  })
})

describe('cobrancaParaGravar', () => {
  const condicao: CondicaoDasParcelas = {
    modo: 'nota',
    dias: null,
    parcelasDias: [30, 60, 90],
    clientePessoaFisica: false,
  }
  const total = 300000
  const padrao = [
    { diasTexto: '30', valorTexto: '1.000,00' },
    { diasTexto: '60', valorTexto: '1.000,00' },
    { diasTexto: '90', valorTexto: '1.000,00' },
  ]
  const base = { baseDoJob: null, baseEscolhida: null, noPadrao: false, parcelasGravadas: [], total, condicao }

  it('linhas iguais às da condição não gravam nada', () => {
    const r = cobrancaParaGravar({ ...base, linhas: padrao })
    expect(r).toMatchObject({ ok: true, mudou: false, parcelas: [] })
  })

  it('500 + 1.000 + 1.500 grava as três parcelas', () => {
    const linhas = [
      { diasTexto: '30', valorTexto: '500,00' },
      { diasTexto: '60', valorTexto: '1.000,00' },
      { diasTexto: '90', valorTexto: '1.500,00' },
    ]
    const r = cobrancaParaGravar({ ...base, linhas })
    expect(r).toEqual({
      ok: true,
      mudou: true,
      base: null,
      parcelas: [
        { numero: 1, dias: 30, valor: 50000 },
        { numero: 2, dias: 60, valor: 100000 },
        { numero: 3, dias: 90, valor: 150000 },
      ],
      desfazAjustadas: false,
    })
  })

  it('soma diferente do valor do job é recusada, dizendo a diferença', () => {
    const linhas = [
      { diasTexto: '30', valorTexto: '500,00' },
      { diasTexto: '60', valorTexto: '1.000,00' },
      { diasTexto: '90', valorTexto: '1.000,00' },
    ]
    const r = cobrancaParaGravar({ ...base, linhas })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.mensagens.join(' ')).toContain('2.500,00')
  })

  it('linhas iguais às gravadas não mudam nada (e não congelam)', () => {
    const gravadas: Parcela[] = [
      { numero: 1, dias: 30, valor: 50000 },
      { numero: 2, dias: 60, valor: 100000 },
      { numero: 3, dias: 90, valor: 150000 },
    ]
    const r = cobrancaParaGravar({
      ...base,
      parcelasGravadas: gravadas,
      linhas: linhasDigitadasDasParcelas(gravadas),
    })
    expect(r).toMatchObject({ ok: true, mudou: false, parcelas: gravadas })
  })

  it('"Voltar ao padrão" manda lista vazia e conta como mudança quando havia parcelas gravadas', () => {
    const gravadas: Parcela[] = [
      { numero: 1, dias: 30, valor: 50000 },
      { numero: 2, dias: 60, valor: 250000 },
    ]
    const r = cobrancaParaGravar({ ...base, parcelasGravadas: gravadas, linhas: [], noPadrao: true })
    expect(r).toMatchObject({ ok: true, mudou: true, parcelas: [] })
  })

  it('mudar só a base grava a cobrança', () => {
    const r = cobrancaParaGravar({ ...base, linhas: padrao, baseEscolhida: 'nota' })
    expect(r).toMatchObject({ ok: true, mudou: true, base: 'nota', parcelas: [] })
  })

  it('virar cliente mensal desfaz as parcelas ajustadas', () => {
    const gravadas: Parcela[] = [
      { numero: 1, dias: 30, valor: 50000 },
      { numero: 2, dias: 60, valor: 250000 },
    ]
    const r = cobrancaParaGravar({
      ...base,
      parcelasGravadas: gravadas,
      linhas: linhasDigitadasDasParcelas(gravadas),
      condicao: { ...condicao, modo: 'mensal' },
    })
    expect(r).toMatchObject({ ok: true, mudou: true, parcelas: [], desfazAjustadas: true })
  })

  it('pessoa física não tem parcelas: nada para gravar', () => {
    const r = cobrancaParaGravar({
      ...base,
      linhas: [],
      noPadrao: true,
      condicao: { ...condicao, clientePessoaFisica: true },
    })
    expect(r).toMatchObject({ ok: true, mudou: false, parcelas: [], desfazAjustadas: false })
  })
})
