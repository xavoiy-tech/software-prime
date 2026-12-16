// Testes da classificação de resultados do teste de permissões (T-04). Sem rede.
import { describe, expect, it } from 'vitest'
import {
  classificar,
  conferirExclusao,
  conferirIsolamento,
  conferirRecusaDoStorage,
  conferirSoAPropria,
  INCONCLUSIVO,
  NEGADO,
  PERMITIDO,
} from './resultado.mjs'

const erro = (code, message = 'x') => ({ code, message })

describe('conferirRecusaDoStorage', () => {
  it('a política do Storage e a falta de login são recusa por permissão', () => {
    const rls = { message: 'new row violates row-level security policy', statusCode: '403' }
    expect(conferirRecusaDoStorage(rls).ok).toBe(true)
    expect(conferirRecusaDoStorage({ message: 'Unauthorized', status: 400 }).ok).toBe(true)
  })

  it('envio sem erro é falha grave; tipo de arquivo ou rede não provam nada', () => {
    expect(conferirRecusaDoStorage(null)).toEqual({ ok: false, detalhe: 'ENVIOU (sem erro)' })
    expect(conferirRecusaDoStorage({ message: 'mime type not supported', statusCode: '415' }).ok).toBe(false)
    expect(conferirRecusaDoStorage({ message: 'fetch failed' }).ok).toBe(false)
  })
})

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

describe('conferirIsolamento (T-61: só o dono lê)', () => {
  it('o dono precisa ver exatamente 1 linha', () => {
    expect(conferirIsolamento({ ehDono: true, linhas: 1 }).ok).toBe(true)
    expect(conferirIsolamento({ ehDono: true, linhas: 0 }).ok).toBe(false)
    expect(conferirIsolamento({ ehDono: true, error: erro('42501') }).ok).toBe(false)
  })

  it('outro perfil vê 0 linhas; ver a linha de outra pessoa falha', () => {
    expect(conferirIsolamento({ ehDono: false, linhas: 0 }).ok).toBe(true)
    const r = conferirIsolamento({ ehDono: false, linhas: 1 })
    expect(r.ok).toBe(false)
    expect(r.detalhe).toMatch(/VÊ/)
  })

  it('o visitante barrado por permissão (42501) está certo; outro erro não prova nada', () => {
    expect(conferirIsolamento({ ehDono: false, error: erro('42501') }).ok).toBe(true)
    expect(conferirIsolamento({ ehDono: false, error: erro('PGRST205') }).ok).toBe(false)
  })
})

describe('conferirSoAPropria (T-152: o executor lê só a própria linha)', () => {
  it('exatamente a própria linha está certo', () => {
    expect(conferirSoAPropria({ ids: ['a'], idProprio: 'a' })).toEqual({ ok: true, detalhe: 'vê só a própria linha' })
  })

  it('nenhuma linha, mais de uma ou a linha de outra pessoa falham', () => {
    expect(conferirSoAPropria({ ids: [], idProprio: 'a' }).ok).toBe(false)
    const varias = conferirSoAPropria({ ids: ['a', 'b'], idProprio: 'a' })
    expect(varias.ok).toBe(false)
    expect(varias.detalhe).toMatch(/VÊ 2 linhas/)
    expect(conferirSoAPropria({ ids: ['b'], idProprio: 'a' }).detalhe).toMatch(/não é a dele/)
  })

  it('erro na leitura falha (o login precisa ler o próprio cadastro)', () => {
    expect(conferirSoAPropria({ error: erro('42501'), idProprio: 'a' }).ok).toBe(false)
  })
})
