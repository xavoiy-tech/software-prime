// Testes da classificação de resultados do teste de permissões (T-04). Sem rede.
import { describe, expect, it } from 'vitest'
import { classificar, conferirExclusao, INCONCLUSIVO, NEGADO, PERMITIDO } from './resultado.mjs'

const erro = (code, message = 'x') => ({ code, message })

describe('classificar', () => {
  it('select com linhas é permitido; vazio é negado (a RLS filtrou)', () => {
    expect(classificar({ operacao: 'select', linhas: 1 }).resultado).toBe(PERMITIDO)
    expect(classificar({ operacao: 'select', linhas: 0 }).resultado).toBe(NEGADO)
  })

  it('erro 42501 é negado em qualquer operação', () => {
    for (const operacao of ['select', 'insert', 'update', 'delete', 'rpc']) {
      expect(classificar({ operacao, error: erro('42501') }).resultado, operacao).toBe(NEGADO)
    }
  })

  it('insert barrado por restrição de dado (classe 23) prova que a política deixou passar', () => {
    for (const code of ['23502', '23503', '23505', '23514']) {
      expect(classificar({ operacao: 'insert', error: erro(code) }).resultado, code).toBe(PERMITIDO)
    }
  })

  it('update barrado por restrição de dado (23502) é permitido; 0 linhas é negado', () => {
    expect(classificar({ operacao: 'update', error: erro('23502') }).resultado).toBe(PERMITIDO)
    expect(classificar({ operacao: 'update', linhas: 0 }).resultado).toBe(NEGADO)
  })

  it('delete com restrição de dado NÃO prova nada: é inconclusivo', () => {
    expect(classificar({ operacao: 'delete', error: erro('23503') }).resultado).toBe(INCONCLUSIVO)
  })

  it('erro do gatilho (P0001) em insert ou update é inconclusivo; em função é permitido (autorização passou)', () => {
    expect(classificar({ operacao: 'insert', error: erro('P0001') }).resultado).toBe(INCONCLUSIVO)
    expect(classificar({ operacao: 'update', error: erro('P0001') }).resultado).toBe(INCONCLUSIVO)
    expect(classificar({ operacao: 'rpc', error: erro('P0001') }).resultado).toBe(PERMITIDO)
  })

  it('erro de sessão (JWT) é inconclusivo, nunca "negado"', () => {
    expect(classificar({ operacao: 'select', error: erro('PGRST301', 'JWT expired') }).resultado).toBe(INCONCLUSIVO)
    expect(classificar({ operacao: 'select', error: erro('XX000', 'invalid JWT') }).resultado).toBe(INCONCLUSIVO)
  })

  it('"new row violates row-level security" é negado mesmo sem código', () => {
    expect(
      classificar({
        operacao: 'insert',
        error: { message: 'new row violates row-level security policy for table "x"' },
      }).resultado,
    ).toBe(NEGADO)
  })

  it('escrita que termina com linhas é marcada como gravou', () => {
    expect(classificar({ operacao: 'insert', linhas: 1 }).gravou).toBe(true)
    expect(classificar({ operacao: 'update', linhas: 2 }).gravou).toBe(true)
    expect(classificar({ operacao: 'select', linhas: 2 }).gravou).toBe(false)
  })

  it('insert sem erro e sem linha é inconclusivo (nunca passa em silêncio)', () => {
    expect(classificar({ operacao: 'insert', linhas: 0 }).resultado).toBe(INCONCLUSIVO)
  })

  it('função que executa sem erro é permitida', () => {
    expect(classificar({ operacao: 'rpc' }).resultado).toBe(PERMITIDO)
  })
})

describe('conferirExclusao', () => {
  it('só o 42501 prova que não há permissão de excluir', () => {
    expect(conferirExclusao({ error: erro('42501') }).ok).toBe(true)
  })

  it('0 linhas sem erro NÃO basta (a exclusão pode estar liberada)', () => {
    expect(conferirExclusao({ linhas: 0 }).ok).toBe(false)
  })

  it('outro erro e linhas apagadas falham', () => {
    expect(conferirExclusao({ error: erro('23503') }).ok).toBe(false)
    const r = conferirExclusao({ linhas: 1 })
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/APAGOU/)
  })
})
