// Motor do teste de permissões: tabela aposentada que pode estar vazia (T-175). Clientes falsos, sem banco.
import { describe, expect, it } from 'vitest'
import { rodarTabela } from './motor.mjs'
import { PERFIS } from './perfis.mjs'

const NEGADO_42501 = { code: '42501', message: 'permission denied for table x' }

/** Consulta falsa: uma promessa (como a do cliente real) que aceita os encadeamentos do motor. */
function consulta(resultado) {
  const q = Promise.resolve(resultado)
  for (const m of ['select', 'limit', 'match']) q[m] = () => q
  return q
}

/** Cliente falso: leitura devolve `linhas`; escrita dá permission denied. */
function cliente(linhas) {
  const escrita = () => consulta({ data: null, error: NEGADO_42501 })
  return {
    from: () => ({
      select: () => consulta({ data: linhas, error: null }),
      insert: escrita,
      update: escrita,
      delete: escrita,
    }),
  }
}

const caso = {
  tabela: 'aposentada',
  migracao: '20261216110000_x.sql',
  chave: 'pessoa_id',
  colunaNula: 'criado_em',
  leitura: ['coordenacao'],
  permiteInserir: [],
  permiteAlterar: [],
}

const todos = (leituraDosOutros) =>
  Object.fromEntries(PERFIS.map((p) => [p, cliente(p === 'coordenacao' ? [] : leituraDosOutros)]))

describe('rodarTabela com a tabela vazia', () => {
  it('sem podeFicarVazia: pede os dados de teste', async () => {
    const r = await rodarTabela(caso, todos([]), { gravou: false })
    expect(r.join('\n')).toMatch(/sem dados de teste/)
  })

  it('com podeFicarVazia: segue, sem exigir a leitura de quem pode ler', async () => {
    const r = await rodarTabela({ ...caso, podeFicarVazia: true }, todos([]), { gravou: false })
    expect(r).toEqual([])
  })

  it('com podeFicarVazia, quem não pode ler e enxerga linha ainda é apontado', async () => {
    const r = await rodarTabela({ ...caso, podeFicarVazia: true }, todos([{ pessoa_id: 'x' }]), { gravou: false })
    expect(r.length).toBeGreaterThan(0)
  })
})
