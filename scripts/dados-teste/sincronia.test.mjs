// Testes do núcleo (T-107): comparação, idempotência, desativação, blocos sem tabela e segunda trava.
// Sem rede: um banco falso em memória responde ao pouco que o núcleo usa (select/in, insert, update/match).
import { describe, expect, it } from 'vitest'
import { verificarSemDadoReal } from './seguranca.mjs'
import {
  criarRelatorio,
  desativar,
  executarBlocos,
  formatarRelatorio,
  igual,
  ordemDaLimpeza,
  sincronizar,
  tabelaAusente,
} from './sincronia.mjs'

function bancoFalso(inicial = {}) {
  const dados = structuredClone(inicial)
  const chamadas = { insert: 0, update: 0 }
  const linhas = (t) => {
    dados[t] ??= []
    return dados[t]
  }
  return {
    dados,
    chamadas,
    from: (tabela) => ({
      select: () => ({
        in: (col, valores) =>
          Promise.resolve({
            data: linhas(tabela)
              .filter((r) => valores.includes(r[col]))
              .map((r) => ({ ...r })),
            error: null,
          }),
      }),
      insert: (novas) => {
        chamadas.insert++
        linhas(tabela).push(...novas.map((r) => ({ ...r })))
        return Promise.resolve({ error: null })
      },
      update: (mudanca) => ({
        match: (cond) => {
          chamadas.update++
          for (const r of linhas(tabela)) {
            if (Object.entries(cond).every(([k, v]) => r[k] === v)) Object.assign(r, mudanca)
          }
          return Promise.resolve({ error: null })
        },
      }),
    }),
  }
}

const novoCtx = (nome = 'bloco') => {
  const relatorio = criarRelatorio()
  return { relatorio, somar: (n) => relatorio.somar(nome, n), nome }
}

describe('igual', () => {
  it('trata nulo e ausente como iguais, números como números e JSON sem ordem de chaves', () => {
    expect(igual(undefined, null)).toBe(true)
    expect(igual(null, 0)).toBe(false)
    expect(igual(0.085, 0.085)).toBe(true)
    expect(igual('45.5000', 45.5)).toBe(true)
    expect(igual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toBe(true)
    expect(igual({ a: 1 }, { a: 2 })).toBe(false)
    expect(igual(['simples'], ['simples', 'juramentada'])).toBe(false)
    expect(igual('2026-12-16', '2026-12-16')).toBe(true)
  })
})

describe('tabelaAusente', () => {
  it('reconhece o erro de tabela inexistente e ignora os outros', () => {
    expect(
      tabelaAusente({ code: 'PGRST205', message: "Could not find the table 'public.x' in the schema cache" }),
    ).toBe(true)
    expect(tabelaAusente({ code: '42P01', message: 'relation "x" does not exist' })).toBe(true)
    expect(tabelaAusente({ code: '42501', message: 'permission denied for table x' })).toBe(false)
    expect(tabelaAusente(null)).toBe(false)
  })
})

describe('sincronizar (idempotência)', () => {
  const linhas = [
    { id: 'a', chave: 'k1', valor: 10, ativo: true },
    { id: 'b', chave: 'k2', valor: 20, ativo: true },
  ]
  const opcoes = (banco) => ({
    cliente: banco,
    tabela: 't',
    chave: ['chave'],
    filtro: { coluna: 'chave', valores: ['k1', 'k2'] },
    linhas,
  })

  it('primeira rodada cria; segunda não grava nada', async () => {
    const banco = bancoFalso()
    const ctx1 = novoCtx()
    expect(await sincronizar(ctx1, opcoes(banco))).toEqual({ criados: 2, atualizados: 0, semMudanca: 0 })
    expect(banco.chamadas).toEqual({ insert: 1, update: 0 })

    const ctx2 = novoCtx()
    expect(await sincronizar(ctx2, opcoes(banco))).toEqual({ criados: 0, atualizados: 0, semMudanca: 2 })
    expect(banco.chamadas).toEqual({ insert: 1, update: 0 }) // nenhuma gravação nova
    expect(banco.dados.t).toHaveLength(2)
  })

  it('corrige só o que mudou, sem tocar no id nem em colunas fora da fixture', async () => {
    const banco = bancoFalso({ t: [{ id: 'zzz', chave: 'k1', valor: 99, ativo: false, minha_nota: 'x' }] })
    const resultado = await sincronizar(novoCtx(), opcoes(banco))
    expect(resultado).toEqual({ criados: 1, atualizados: 1, semMudanca: 0 })
    const k1 = banco.dados.t.find((r) => r.chave === 'k1')
    expect(k1).toMatchObject({ id: 'zzz', valor: 10, ativo: true, minha_nota: 'x' })
  })

  it('não toca em linhas que não são da fixture', async () => {
    const banco = bancoFalso({ t: [{ id: 'meu', chave: 'k99', valor: 1, ativo: true }] })
    await sincronizar(novoCtx(), opcoes(banco))
    expect(banco.dados.t.find((r) => r.chave === 'k99')).toEqual({ id: 'meu', chave: 'k99', valor: 1, ativo: true })
  })

  it('soma o resultado no relatório do bloco', async () => {
    const ctx = novoCtx('equipe')
    await sincronizar(ctx, opcoes(bancoFalso()))
    expect(ctx.relatorio.pegar('equipe')).toMatchObject({ criados: 2, atualizados: 0, semMudanca: 0 })
  })
})

describe('desativar (limpar nunca apaga)', () => {
  it('desativa só o que está ativo e conta o resto como já inativo', async () => {
    const banco = bancoFalso({
      t: [
        { id: 1, ativo: true },
        { id: 2, ativo: false },
      ],
    })
    const ctx = novoCtx()
    const r = await desativar(ctx, {
      cliente: banco,
      tabela: 't',
      chave: ['id'],
      linhas: banco.dados.t.map((x) => ({ ...x })),
    })
    expect(r).toEqual({ criados: 0, atualizados: 1, semMudanca: 1 })
    expect(banco.dados.t).toEqual([
      { id: 1, ativo: false },
      { id: 2, ativo: false },
    ])
    expect(banco.dados.t).toHaveLength(2)
  })
})

describe('ordem da limpeza', () => {
  it('vai ao contrário, e o bloco marcado limpaPorUltimo sai por último', () => {
    const blocos = [{ nome: 'feriados' }, { nome: 'equipe', limpaPorUltimo: true }, { nome: 'externos' }]
    expect(ordemDaLimpeza(blocos).map((b) => b.nome)).toEqual(['externos', 'feriados', 'equipe'])
  })
})

describe('executarBlocos', () => {
  const montar = (existentes) => {
    const relatorio = criarRelatorio()
    const ctx = {
      relatorio,
      tabelaExiste: async (t) => existentes.includes(t),
      paraBloco: (nome) => ({ somar: (n) => relatorio.somar(nome, n) }),
    }
    return { ctx, relatorio }
  }

  it('bloco cuja tabela não existe é pulado com aviso e os outros rodam', async () => {
    const { ctx, relatorio } = montar(['pessoas'])
    const rodou = []
    const blocos = [
      { nome: 'a', depende: ['pessoas'], semear: async () => rodou.push('a') },
      { nome: 'b', depende: ['externos'], semear: async () => rodou.push('b') },
      { nome: 'c', semear: async () => rodou.push('c') },
    ]
    await executarBlocos(ctx, blocos, { modo: 'semear' })
    expect(rodou).toEqual(['a', 'c'])
    expect(relatorio.pegar('b').pulado).toMatch(/externos/)
    expect(relatorio.temFalha()).toBe(false)
  })

  it('erro de tabela inexistente durante o bloco também vira "pulado", não falha', async () => {
    const { ctx, relatorio } = montar([])
    const blocos = [
      {
        nome: 'a',
        semear: async () => {
          throw Object.assign(new Error('x'), { code: 'PGRST205' })
        },
      },
      { nome: 'b', semear: async () => {} },
    ]
    await executarBlocos(ctx, blocos, { modo: 'semear' })
    expect(relatorio.pegar('a').pulado).toBeTruthy()
    expect(relatorio.temFalha()).toBe(false)
  })

  it('falha num bloco não derruba os outros e aparece no relatório', async () => {
    const { ctx, relatorio } = montar([])
    const rodou = []
    const blocos = [
      {
        nome: 'a',
        semear: async () => {
          throw new Error('deu ruim')
        },
      },
      { nome: 'b', semear: async () => rodou.push('b') },
    ]
    await executarBlocos(ctx, blocos, { modo: 'semear' })
    expect(rodou).toEqual(['b'])
    expect(relatorio.temFalha()).toBe(true)
    expect(formatarRelatorio(relatorio, 'semear').join('\n')).toMatch(/a: FALHOU. deu ruim/)
  })

  it('--so roda só os blocos pedidos e a limpeza usa limpar na ordem certa', async () => {
    const { ctx } = montar([])
    const rodou = []
    const blocos = [
      { nome: 'a', semear: async () => {}, limpar: async () => rodou.push('a') },
      { nome: 'b', semear: async () => {}, limpar: async () => rodou.push('b'), limpaPorUltimo: true },
      { nome: 'c', semear: async () => {}, limpar: async () => rodou.push('c') },
    ]
    await executarBlocos(ctx, blocos, { modo: 'limpar', so: ['a', 'b'] })
    expect(rodou).toEqual(['a', 'b'])
  })
})

describe('verificarSemDadoReal (segunda trava)', () => {
  const cliente = (respostas) => ({
    from: (tabela) => ({
      select: () => ({ in: () => Promise.resolve(respostas[tabela] ?? { count: 0, error: null }) }),
    }),
  })

  it('passa quando não há registro do protótipo ou das planilhas', async () => {
    expect(await verificarSemDadoReal(cliente({}))).toEqual({ ok: true })
  })

  it('para quando alguma tabela tem origem prototipo ou planilha', async () => {
    const r = await verificarSemDadoReal(cliente({ pessoas: { count: 3, error: null } }))
    expect(r.ok).toBe(false)
    expect(r.motivo).toMatch(/dado real/)
  })

  it('ignora tabela que ainda não existe, mas para se não conseguir conferir', async () => {
    const ausente = { count: null, error: { code: 'PGRST205', message: 'Could not find the table' } }
    expect(await verificarSemDadoReal(cliente({ clientes: ausente, orcamentos: ausente, jobs: ausente }))).toEqual({
      ok: true,
    })
    const quebrada = { count: null, error: { code: '42501', message: 'permission denied' } }
    const r = await verificarSemDadoReal(cliente({ pessoas: quebrada }))
    expect(r.ok).toBe(false)
  })
})
