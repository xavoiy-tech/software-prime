import { describe, expect, it } from 'vitest'
import {
  type DadosConfiguracao,
  ehModeloWord,
  ehTipoChavePix,
  formatarCnpj,
  JANELA_DE_DESFAZER_MAX_S,
  JANELA_DE_DESFAZER_MIN_S,
  JANELA_DE_DESFAZER_PADRAO_S,
  lerImpostoPadrao,
  lerJanelaDeDesfazer,
  MSG_IMPOSTO,
  MSG_JANELA_DE_DESFAZER,
  PERFIS_DA_JANELA_DE_DESFAZER,
  PERFIS_DO_IMPOSTO_PADRAO,
  podeAlterarImpostoPadrao,
  soDigitos,
  validarCnpj,
  validarConfiguracao,
  validarImposto,
} from './configuracao'

// CNPJ de teste conhecido (número de exemplo para validação, não é de empresa real).
const CNPJ = '11222333000181'

const base: DadosConfiguracao = {
  cnpj: '',
  chavePix: '',
  tipoChavePix: null,
  precoApostila: null,
  precoReconhecimentoFirma: null,
}

describe('validarCnpj', () => {
  it('aceita com e sem máscara', () => {
    expect(validarCnpj(CNPJ)).toBe(true)
    expect(validarCnpj('11.222.333/0001-81')).toBe(true)
    expect(validarCnpj(' 11.222.333/0001-81 ')).toBe(true)
  })
  it('recusa dígito verificador errado', () => {
    expect(validarCnpj('11222333000182')).toBe(false)
    expect(validarCnpj('11222333000171')).toBe(false)
  })
  it('recusa 14 dígitos iguais', () => {
    expect(validarCnpj('00000000000000')).toBe(false)
    expect(validarCnpj('11111111111111')).toBe(false)
  })
  it('recusa tamanho errado, vazio e letras', () => {
    expect(validarCnpj('')).toBe(false)
    expect(validarCnpj('1122233300018')).toBe(false)
    expect(validarCnpj('112223330001811')).toBe(false)
    expect(validarCnpj('1122233300018A')).toBe(false)
    expect(validarCnpj('abc')).toBe(false)
  })
})

describe('soDigitos e formatarCnpj', () => {
  it('tira a máscara', () => {
    expect(soDigitos('11.222.333/0001-81')).toBe(CNPJ)
  })
  it('põe a máscara em 14 dígitos e deixa o resto como veio', () => {
    expect(formatarCnpj(CNPJ)).toBe('11.222.333/0001-81')
    expect(formatarCnpj('11.222.333/0001-81')).toBe('11.222.333/0001-81')
    expect(formatarCnpj('1122')).toBe('1122')
    expect(formatarCnpj('')).toBe('')
  })
})

describe('imposto', () => {
  it('aceita de 0 a 100', () => {
    expect(validarImposto(0)).toBe(true)
    expect(validarImposto(10000)).toBe(true)
    expect(validarImposto(550)).toBe(true)
  })
  it('recusa -1 e 100,01', () => {
    expect(validarImposto(-1)).toBe(false)
    expect(validarImposto(10001)).toBe(false)
    expect(validarImposto(1.5)).toBe(false)
  })
})

describe('validarConfiguracao', () => {
  it('tudo vazio é válido (campos opcionais até preencher)', () => {
    expect(validarConfiguracao(base)).toEqual([])
  })
  it('aceita valores zero', () => {
    expect(validarConfiguracao({ ...base, precoApostila: 0, precoReconhecimentoFirma: 0 })).toEqual([])
  })
  it('recusa CNPJ errado', () => {
    expect(validarConfiguracao({ ...base, cnpj: '123' })).toEqual([{ campo: 'cnpj', mensagem: 'CNPJ inválido' }])
  })
  it('recusa preço negativo', () => {
    const erros = validarConfiguracao({ ...base, precoApostila: -1, precoReconhecimentoFirma: -100 })
    expect(erros.map((e) => e.campo)).toEqual(['precoApostila', 'precoReconhecimentoFirma'])
  })
  it('chave Pix e tipo andam juntos', () => {
    expect(validarConfiguracao({ ...base, chavePix: 'abc' })).toEqual([
      { campo: 'tipoChavePix', mensagem: 'Escolha o tipo da chave Pix' },
    ])
    expect(validarConfiguracao({ ...base, tipoChavePix: 'aleatoria' })).toEqual([
      { campo: 'chavePix', mensagem: 'Informe a chave Pix ou limpe o tipo' },
    ])
    expect(validarConfiguracao({ ...base, chavePix: 'abc-123', tipoChavePix: 'aleatoria' })).toEqual([])
  })
  it('confere a chave Pix de tipo CNPJ ou e-mail', () => {
    expect(validarConfiguracao({ ...base, chavePix: CNPJ, tipoChavePix: 'cnpj' })).toEqual([])
    expect(validarConfiguracao({ ...base, chavePix: '123', tipoChavePix: 'cnpj' })[0].campo).toBe('chavePix')
    expect(validarConfiguracao({ ...base, chavePix: 'a@b.com', tipoChavePix: 'email' })).toEqual([])
    expect(validarConfiguracao({ ...base, chavePix: 'a@b', tipoChavePix: 'email' })[0].campo).toBe('chavePix')
  })
})

describe('listas fechadas', () => {
  it('modelo de Word', () => {
    expect(ehModeloWord('padrao')).toBe(true)
    expect(ehModeloWord('coordenacao')).toBe(true)
    expect(ehModeloWord('outro')).toBe(false)
    expect(ehModeloWord(null)).toBe(false)
  })
  it('tipo de chave Pix', () => {
    expect(ehTipoChavePix('email')).toBe(true)
    expect(ehTipoChavePix('cpf')).toBe(false)
  })
})

describe('imposto padrão (T-168)', () => {
  it('lê o percentual digitado, com vírgula ou "%"', () => {
    expect(lerImpostoPadrao('18')).toEqual({ ok: true, pct: 1800 })
    expect(lerImpostoPadrao('6,25')).toEqual({ ok: true, pct: 625 })
    expect(lerImpostoPadrao('16 %')).toEqual({ ok: true, pct: 1600 })
    expect(lerImpostoPadrao('0')).toEqual({ ok: true, pct: 0 })
    expect(lerImpostoPadrao('100')).toEqual({ ok: true, pct: 10000 })
  })
  it('vazio é recusado: o padrão nunca fica sem valor', () => {
    expect(lerImpostoPadrao('')).toEqual({ ok: false, mensagem: MSG_IMPOSTO.informe })
    expect(lerImpostoPadrao('  ')).toEqual({ ok: false, mensagem: 'Informe o imposto.' })
  })
  it('recusa acima de 100, negativo, casas demais e texto', () => {
    expect(lerImpostoPadrao('100,5')).toEqual({ ok: false, mensagem: 'O imposto vai de 0 a 100.' })
    expect(lerImpostoPadrao('-1')).toEqual({ ok: false, mensagem: 'O imposto não pode ser negativo.' })
    expect(lerImpostoPadrao('6,255')).toEqual({ ok: false, mensagem: 'Use no máximo 2 casas decimais.' })
    expect(lerImpostoPadrao('abc')).toEqual({ ok: false, mensagem: 'Imposto inválido.' })
  })
  it('coordenação e financeiro alteram o padrão; comercial e executor não', () => {
    expect(PERFIS_DO_IMPOSTO_PADRAO).toEqual(['coordenacao', 'financeiro'])
    expect(podeAlterarImpostoPadrao('coordenacao')).toBe(true)
    expect(podeAlterarImpostoPadrao('financeiro')).toBe(true)
    expect(podeAlterarImpostoPadrao('comercial')).toBe(false)
    expect(podeAlterarImpostoPadrao('executor')).toBe(false)
    expect(podeAlterarImpostoPadrao(null)).toBe(false)
  })
})

describe('tempo para desfazer a conclusão (T-181)', () => {
  it('o padrão e os limites são os da coluna do banco (60; de 10 a 600)', () => {
    expect([JANELA_DE_DESFAZER_PADRAO_S, JANELA_DE_DESFAZER_MIN_S, JANELA_DE_DESFAZER_MAX_S]).toEqual([60, 10, 600])
    expect(PERFIS_DA_JANELA_DE_DESFAZER).toEqual(['coordenacao'])
  })
  it('lê números inteiros de 10 a 600', () => {
    expect(lerJanelaDeDesfazer('60')).toEqual({ ok: true, segundos: 60 })
    expect(lerJanelaDeDesfazer(' 10 ')).toEqual({ ok: true, segundos: 10 })
    expect(lerJanelaDeDesfazer('600')).toEqual({ ok: true, segundos: 600 })
  })
  it('recusa vazio, fora da faixa, zero, negativo e decimal', () => {
    expect(lerJanelaDeDesfazer('')).toEqual({ ok: false, mensagem: MSG_JANELA_DE_DESFAZER.informe })
    expect(lerJanelaDeDesfazer('9')).toEqual({ ok: false, mensagem: MSG_JANELA_DE_DESFAZER.faixa })
    expect(lerJanelaDeDesfazer('601')).toEqual({ ok: false, mensagem: MSG_JANELA_DE_DESFAZER.faixa })
    expect(lerJanelaDeDesfazer('0')).toEqual({ ok: false, mensagem: MSG_JANELA_DE_DESFAZER.faixa })
    expect(lerJanelaDeDesfazer('-5')).toEqual({ ok: false, mensagem: MSG_JANELA_DE_DESFAZER.inteiro })
    expect(lerJanelaDeDesfazer('30,5')).toEqual({ ok: false, mensagem: MSG_JANELA_DE_DESFAZER.inteiro })
  })
})
