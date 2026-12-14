import { describe, expect, it } from 'vitest'
import {
  type DadosConfiguracao,
  ehModeloWord,
  ehTipoChavePix,
  ehTipoChavePixConsultor,
  formatarCnpj,
  lerImposto,
  lerImpostoPadrao,
  MSG_IMPOSTO,
  PERFIS_DO_IMPOSTO_PADRAO,
  podeAlterarImpostoPadrao,
  soDigitos,
  validarChavePixConsultor,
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
  impostoPct: null,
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
  it('lê vírgula decimal e porcentagem', () => {
    expect(lerImposto('5,5')).toEqual({ ok: true, pct: 550 })
    expect(lerImposto('0')).toEqual({ ok: true, pct: 0 })
    expect(lerImposto('100')).toEqual({ ok: true, pct: 10000 })
    expect(lerImposto('13,5 %')).toEqual({ ok: true, pct: 1350 })
  })
  it('vazio é permitido e dá null', () => {
    expect(lerImposto('')).toEqual({ ok: true, pct: null })
    expect(lerImposto('  ')).toEqual({ ok: true, pct: null })
  })
  it('recusa fora da faixa, negativo, casas demais e texto, em português', () => {
    expect(lerImposto('100,01')).toEqual({ ok: false, mensagem: 'O imposto vai de 0 a 100' })
    expect(lerImposto('-1')).toEqual({ ok: false, mensagem: 'O imposto não pode ser negativo' })
    expect(lerImposto('5,555')).toEqual({ ok: false, mensagem: 'Use no máximo 2 casas decimais' })
    expect(lerImposto('abc')).toEqual({ ok: false, mensagem: 'Imposto inválido' })
  })
})

describe('validarConfiguracao', () => {
  it('tudo vazio é válido (campos opcionais até preencher)', () => {
    expect(validarConfiguracao(base)).toEqual([])
  })
  it('aceita valores zero e imposto nas pontas', () => {
    expect(validarConfiguracao({ ...base, precoApostila: 0, precoReconhecimentoFirma: 0, impostoPct: 0 })).toEqual([])
    expect(validarConfiguracao({ ...base, impostoPct: 10000 })).toEqual([])
  })
  it('recusa CNPJ errado', () => {
    expect(validarConfiguracao({ ...base, cnpj: '123' })).toEqual([{ campo: 'cnpj', mensagem: 'CNPJ inválido' }])
  })
  it('recusa preço negativo e imposto fora da faixa', () => {
    const erros = validarConfiguracao({ ...base, precoApostila: -1, precoReconhecimentoFirma: -100, impostoPct: 10001 })
    expect(erros.map((e) => e.campo)).toEqual(['precoApostila', 'precoReconhecimentoFirma', 'impostoPct'])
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

describe('validarChavePixConsultor (T-121)', () => {
  // Valores inventados: CPF de exemplo conhecido para validação, e-mail de domínio reservado.
  const CPF = '52998224725'

  it('os dois vazios é válido (vale a chave da empresa)', () => {
    expect(validarChavePixConsultor({ chave: '', tipo: null })).toBeNull()
    expect(validarChavePixConsultor({ chave: '   ', tipo: null })).toBeNull()
  })
  it('tipo e chave andam juntos', () => {
    expect(validarChavePixConsultor({ chave: 'abc', tipo: null })).toEqual({
      campo: 'tipo',
      mensagem: 'Escolha o tipo da chave Pix',
    })
    expect(validarChavePixConsultor({ chave: '  ', tipo: 'aleatoria' })).toEqual({
      campo: 'chave',
      mensagem: 'Informe a chave Pix ou limpe o tipo',
    })
  })
  it('CNPJ e CPF precisam ser válidos, com ou sem máscara', () => {
    expect(validarChavePixConsultor({ chave: CNPJ, tipo: 'cnpj' })).toBeNull()
    expect(validarChavePixConsultor({ chave: '11.222.333/0001-81', tipo: 'cnpj' })).toBeNull()
    expect(validarChavePixConsultor({ chave: '11222333000182', tipo: 'cnpj' })?.mensagem).toMatch(/CNPJ/)
    expect(validarChavePixConsultor({ chave: CPF, tipo: 'cpf' })).toBeNull()
    expect(validarChavePixConsultor({ chave: '529.982.247-25', tipo: 'cpf' })).toBeNull()
    expect(validarChavePixConsultor({ chave: '52998224726', tipo: 'cpf' })?.mensagem).toMatch(/CPF/)
    expect(validarChavePixConsultor({ chave: CNPJ, tipo: 'cpf' })?.mensagem).toMatch(/CPF/)
  })
  it('e-mail confere o formato; telefone e chave aleatória ficam como digitados', () => {
    expect(validarChavePixConsultor({ chave: 'a@exemplo.invalid', tipo: 'email' })).toBeNull()
    expect(validarChavePixConsultor({ chave: 'a@exemplo', tipo: 'email' })?.mensagem).toMatch(/e-mail/)
    expect(validarChavePixConsultor({ chave: '(21) 99999-0000', tipo: 'telefone' })).toBeNull()
    expect(validarChavePixConsultor({ chave: '00000000-0000-4000-8000-000000000321', tipo: 'aleatoria' })).toBeNull()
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
  it('tipo de chave Pix do consultor aceita também o CPF', () => {
    expect(ehTipoChavePixConsultor('cpf')).toBe(true)
    expect(ehTipoChavePixConsultor('aleatoria')).toBe(true)
    expect(ehTipoChavePixConsultor('boleto')).toBe(false)
    expect(ehTipoChavePixConsultor(null)).toBe(false)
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
