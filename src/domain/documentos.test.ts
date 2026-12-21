import { describe, expect, it } from 'vitest'
import { avisoDocumento, formatarDocumento, soDigitos, validarCnpj, validarCpf, validarCpfOuCnpj } from './documentos'

// Números de teste conhecidos, de ninguém.
const CPF = '529.982.247-25'
const CNPJ = '11.222.333/0001-81'

describe('soDigitos', () => {
  it('tira a máscara', () => {
    expect(soDigitos(CNPJ)).toBe('11222333000181')
    expect(soDigitos(' 12 a 3 ')).toBe('123')
  })
})

describe('validarCpf', () => {
  it('aceita com e sem máscara', () => {
    expect(validarCpf(CPF)).toBe(true)
    expect(validarCpf('52998224725')).toBe(true)
  })
  it('recusa dígito verificador errado', () => {
    expect(validarCpf('529.982.247-24')).toBe(false)
    expect(validarCpf('52998224735')).toBe(false)
  })
  it('recusa todos os dígitos iguais, tamanho errado, letras e vazio', () => {
    expect(validarCpf('111.111.111-11')).toBe(false)
    expect(validarCpf('5299822472')).toBe(false)
    expect(validarCpf('529982247255')).toBe(false)
    expect(validarCpf('529.982.247-2a')).toBe(false)
    expect(validarCpf('')).toBe(false)
  })
})

describe('validarCnpj', () => {
  it('aceita com e sem máscara', () => {
    expect(validarCnpj(CNPJ)).toBe(true)
    expect(validarCnpj('11222333000181')).toBe(true)
  })
  it('recusa dígito errado, repetidos, tamanho errado e vazio', () => {
    expect(validarCnpj('11.222.333/0001-82')).toBe(false)
    expect(validarCnpj('11111111111111')).toBe(false)
    expect(validarCnpj('1122233300018')).toBe(false)
    expect(validarCnpj('')).toBe(false)
  })
})

describe('validarCpfOuCnpj', () => {
  it('aceita vazio (campo opcional) e documentos válidos dos dois tipos', () => {
    expect(validarCpfOuCnpj('')).toBe(true)
    expect(validarCpfOuCnpj('   ')).toBe(true)
    expect(validarCpfOuCnpj(CPF)).toBe(true)
    expect(validarCpfOuCnpj(CNPJ)).toBe(true)
  })
  it('recusa documento inválido ou de tamanho errado', () => {
    expect(validarCpfOuCnpj('529.982.247-24')).toBe(false)
    expect(validarCpfOuCnpj('123')).toBe(false)
    expect(validarCpfOuCnpj('11.222.333/0001-82')).toBe(false)
  })
})

describe('formatarDocumento', () => {
  it('aplica a máscara de CPF e de CNPJ e devolve o resto como veio', () => {
    expect(formatarDocumento('52998224725')).toBe(CPF)
    expect(formatarDocumento('11222333000181')).toBe(CNPJ)
    expect(formatarDocumento('123')).toBe('123')
  })
})

describe('avisoDocumento', () => {
  it('PF confere CPF; PJ confere CNPJ; agência aceita os dois', () => {
    expect(avisoDocumento('pf', CPF)).toBeNull()
    expect(avisoDocumento('pf', CNPJ)).toBe('CPF inválido')
    expect(avisoDocumento('pj', CNPJ)).toBeNull()
    expect(avisoDocumento('pj', CPF)).toBe('CNPJ inválido')
    expect(avisoDocumento('agencia', CPF)).toBeNull()
    expect(avisoDocumento('agencia', CNPJ)).toBeNull()
    expect(avisoDocumento('agencia', '123')).toBe('CPF ou CNPJ inválido')
  })
  it('empresa estrangeira (Tax ID) é texto livre e vazio não avisa', () => {
    expect(avisoDocumento('estrangeira', 'EIN 12-3456789')).toBeNull()
    expect(avisoDocumento(null, '123')).toBeNull()
    expect(avisoDocumento(null, CPF)).toBeNull()
    expect(avisoDocumento('pf', '')).toBeNull()
    expect(avisoDocumento('pj', '   ')).toBeNull()
  })
})
