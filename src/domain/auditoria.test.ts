import { describe, expect, it } from 'vitest'
import { descreverAlteracao, formatarValorAuditado, type RegistroAuditoria, type Rotulos } from './auditoria'

// Dados fictícios (nenhum dado real).
const rotulos: Rotulos = {
  campos: {
    nome: 'Nome',
    telefone: 'Telefone',
    tipo: 'Tipo',
    moeda: 'Moeda',
    valor: 'Valor',
    pix: 'Pix',
    conta: 'Conta',
  },
  valores: { tipo: { INT: 'Interno', EXT: 'Externo' } },
}

type Alteracao = Pick<RegistroAuditoria, 'acao' | 'camposAlterados' | 'antes' | 'depois'>

describe('formatarValorAuditado', () => {
  it('vazio, booleanos e datas', () => {
    expect(formatarValorAuditado(null)).toBe('vazio')
    expect(formatarValorAuditado(undefined)).toBe('vazio')
    expect(formatarValorAuditado(true)).toBe('Sim')
    expect(formatarValorAuditado(false)).toBe('Não')
    expect(formatarValorAuditado('2026-12-25')).toBe('25/12/2026')
  })

  it('instante com hora no fuso de São Paulo (virada de dia)', () => {
    expect(formatarValorAuditado('2026-12-05T01:30:00+00:00')).toBe('04/12/2026 22:30')
    expect(formatarValorAuditado('2026-12-06T01:50:25.111305+00:00')).toBe('05/12/2026 22:50')
  })

  it('números por texto, sem separador de milhar nem arredondamento', () => {
    expect(formatarValorAuditado(164.14)).toBe('164,14')
    expect(formatarValorAuditado(0)).toBe('0')
    expect(formatarValorAuditado(1234.5)).toBe('1234,5')
    expect(formatarValorAuditado(0.0125)).toBe('0,0125')
    expect(formatarValorAuditado(-3)).toBe('-3')
  })

  it('enum com rótulo, lista e objeto', () => {
    expect(formatarValorAuditado('EXT', 'tipo', rotulos)).toBe('Externo')
    expect(formatarValorAuditado('OUTRO', 'tipo', rotulos)).toBe('OUTRO')
    expect(formatarValorAuditado(['simples', 'juramentada'])).toBe('simples, juramentada')
    expect(formatarValorAuditado({ faixas: [1, 2] })).toBe('(alterado)')
  })
})

describe('descreverAlteracao', () => {
  it('insert e delete', () => {
    expect(
      descreverAlteracao({ acao: 'insert', camposAlterados: ['nome'], antes: null, depois: { nome: 'A' } }, rotulos),
    ).toEqual(['Criado'])
    expect(
      descreverAlteracao({ acao: 'delete', camposAlterados: ['nome'], antes: { nome: 'A' }, depois: null }, rotulos),
    ).toEqual(['Excluído'])
  })

  it('update de 2 campos na ordem de camposAlterados, com valor que era vazio', () => {
    const r: Alteracao = {
      acao: 'update',
      camposAlterados: ['nome', 'telefone'],
      antes: { nome: 'Ana', telefone: null },
      depois: { nome: 'Ana Paula', telefone: '11 90000-0000' },
    }
    expect(descreverAlteracao(r, rotulos)).toEqual(['Nome: Ana → Ana Paula', 'Telefone: vazio → 11 90000-0000'])
  })

  it('enum aparece com o rótulo', () => {
    const r: Alteracao = { acao: 'update', camposAlterados: ['tipo'], antes: { tipo: 'INT' }, depois: { tipo: 'EXT' } }
    expect(descreverAlteracao(r, rotulos)).toEqual(['Tipo: Interno → Externo'])
  })

  it('modo sem valores: uma linha só com os rótulos', () => {
    const r: Alteracao = { acao: 'update', camposAlterados: ['pix', 'conta'], antes: null, depois: null }
    expect(descreverAlteracao(r, { ...rotulos, assunto: 'Dados bancários' })).toEqual([
      'Dados bancários alterados: Pix, Conta',
    ])
    expect(descreverAlteracao(r, rotulos)).toEqual(['Campos alterados: Pix, Conta'])
  })

  it('campo sem rótulo mostra o nome técnico', () => {
    const r: Alteracao = { acao: 'update', camposAlterados: ['obs'], antes: { obs: 'a' }, depois: { obs: 'b' } }
    expect(descreverAlteracao(r, rotulos)).toEqual(['obs: a → b'])
  })

  it('moeda e valor ficam em linhas separadas, como vieram', () => {
    const r: Alteracao = {
      acao: 'update',
      camposAlterados: ['moeda', 'valor'],
      antes: { moeda: 'BRL', valor: 100 },
      depois: { moeda: 'USD', valor: 164.14 },
    }
    expect(descreverAlteracao(r, rotulos)).toEqual(['Moeda: BRL → USD', 'Valor: 100 → 164,14'])
  })
})
