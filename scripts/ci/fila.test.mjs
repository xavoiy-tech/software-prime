import { describe, expect, it } from 'vitest'
import { REF_HOMOLOGACAO } from '../dados-teste/trava.mjs'
import { principal } from './fila.mjs'
import { interpretarFrente } from './fila-logica.mjs'

const URL_HML = `https://${REF_HOMOLOGACAO}.supabase.co`
// Chave de mentira no formato de JWT da homologação (a trava só confere o "ref").
const chave = `x.${Buffer.from(JSON.stringify({ ref: REF_HOMOLOGACAO, role: 'anon' })).toString('base64url')}.y`
const ENV = {
  VITE_SUPABASE_URL: URL_HML,
  VITE_SUPABASE_ANON_KEY: chave,
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  RLS_SENHA_TESTE: 'senha-de-teste-bem-longa',
  GITHUB_RUN_ID: '10',
  GITHUB_RUN_ATTEMPT: '1',
  FILA_JOB: 'rls',
}

/** Fábrica de mentira: `respostas[funcao]` é uma lista de { data, error } ou de funções que lançam. */
function montar({ respostas, logins } = {}) {
  const chamadas = []
  const entradas = [...(logins ?? [])]
  const saidas = { ci_fila_vez: [], ci_fila_sair: [], ...respostas }
  const encerramentos = []
  const criar = () => ({
    contador: { porOrigem: () => ({ inicio: 1 }) },
    async encerrar() {
      encerramentos.push(1)
      return { encerradas: 1, falhas: 0 }
    },
    async entrar() {
      const e = entradas.length ? entradas.shift() : { ok: true }
      if (e.ok) return { cliente: cliente(), token: 't' }
      return { erro: e.erro, status: e.status }
    },
  })
  const cliente = () => ({
    async rpc(funcao, args) {
      chamadas.push({ funcao, args })
      const proxima = saidas[funcao].shift()
      if (typeof proxima === 'function') return proxima()
      return proxima ?? { data: null, error: { message: 'sem resposta combinada' } }
    },
  })
  const saida = { logs: [], erros: [], resumos: [] }
  const deps = {
    env: ENV,
    criar,
    agora: (() => {
      let t = 0
      return () => (t += 1000)
    })(),
    dormir: async () => {},
    log: (t) => (/^fila: logins/.test(t) ? saida.resumos : saida.logs).push(t),
    erro: (t) => saida.erros.push(t),
    pausaSairMs: 0,
  }
  return { deps, chamadas, saida, encerramentos }
}

describe('interpretarFrente', () => {
  it('só aceita inteiro >= 0', () => {
    expect(interpretarFrente(0)).toEqual({ frente: 0 })
    expect(interpretarFrente(3)).toEqual({ frente: 3 })
    for (const ruim of [null, undefined, '', '0', -1, 1.5, Number.NaN, {}, []]) {
      expect(interpretarFrente(ruim).erro).toMatch(/vazia ou inválida/)
    }
  })
})

describe('principal entrar', () => {
  it('resposta vazia (null) nunca vale como "é a sua vez"', async () => {
    const { deps, saida } = montar({
      respostas: {
        ci_fila_vez: [
          { data: null, error: null },
          { data: null, error: null },
          { data: 0, error: null },
        ],
      },
    })
    const codigo = await principal('entrar', deps)
    expect(codigo).toBe(0)
    expect(saida.logs.filter((t) => /falha passageira/.test(t))).toHaveLength(2)
    expect(saida.logs.at(-1)).toMatch(/Chegou a vez/)
  })

  it('só respostas vazias: desiste com erro, sem dar a vez', async () => {
    const vazias = Array.from({ length: 40 }, () => ({ data: null, error: null }))
    const { deps, saida } = montar({ respostas: { ci_fila_vez: vazias } })
    expect(await principal('entrar', deps)).toBe(1)
    expect(saida.erros[0]).toMatch(/não respondeu/)
  })

  it('espera quem está na frente e entra quando chega a vez', async () => {
    const { deps, saida, chamadas } = montar({
      respostas: {
        ci_fila_vez: [
          { data: 2, error: null },
          { data: 1, error: null },
          { data: 0, error: null },
        ],
      },
    })
    expect(await principal('entrar', deps)).toBe(0)
    expect(chamadas.map((c) => c.args.p_execucao)).toEqual(['10-1-rls', '10-1-rls', '10-1-rls'])
    expect(saida.logs.some((t) => /2 na frente/.test(t))).toBe(true)
  })

  it('token recusado: entra de novo e repete a chamada', async () => {
    const { deps } = montar({
      respostas: {
        ci_fila_vez: [
          { data: null, error: { code: 'PGRST301', message: 'JWT expired' } },
          { data: 0, error: null },
        ],
      },
    })
    expect(await principal('entrar', deps)).toBe(0)
  })

  it('função fora do cache: erro fatal com o passo a seguir, sem repetir', async () => {
    const { deps, saida, chamadas } = montar({
      respostas: { ci_fila_vez: [{ data: null, error: { code: 'PGRST202', message: 'x' } }] },
    })
    expect(await principal('entrar', deps)).toBe(1)
    expect(chamadas).toHaveLength(1)
    expect(saida.erros[0]).toMatch(/aplique a migração/)
  })

  it('login de teste que não entra é falha passageira (HTTP 504) e depois passa', async () => {
    const { deps } = montar({
      logins: [{ ok: false, erro: 'HTTP 504', status: 504 }],
      respostas: { ci_fila_vez: [{ data: 0, error: null }] },
    })
    expect(await principal('entrar', deps)).toBe(0)
  })

  it('fora do GitHub Actions: recusa', async () => {
    const { deps, saida } = montar()
    deps.env = { ...ENV, GITHUB_RUN_ID: '' }
    expect(await principal('entrar', deps)).toBe(1)
    expect(saida.erros[0]).toMatch(/GitHub Actions/)
  })

  it('produção é recusada antes de qualquer conexão', async () => {
    const { deps, chamadas, saida } = montar()
    deps.env = { ...ENV, VITE_SUPABASE_URL: 'https://vuufhfsmxezfysqrhbiw.supabase.co' }
    expect(await principal('entrar', deps)).toBe(1)
    expect(chamadas).toHaveLength(0)
    expect(saida.erros[0]).toMatch(/RECUSADO/)
  })
})

describe('sessão do login da fila (T-144)', () => {
  it('entrar encerra a sessão que abriu e registra a contagem de logins', async () => {
    const { deps, saida, encerramentos } = montar({ respostas: { ci_fila_vez: [{ data: 0, error: null }] } })
    expect(await principal('entrar', deps)).toBe(0)
    expect(encerramentos).toHaveLength(1)
    expect(saida.resumos.at(-1)).toMatch(/logins desta execução: 1 \(inicio 1\); sessões encerradas no fim: 1/)
  })

  it('sair encerra a sessão mesmo quando a vaga não é liberada', async () => {
    const falhas = Array.from({ length: 4 }, () => ({ data: null, error: { message: 'timeout' } }))
    const { deps, encerramentos } = montar({ respostas: { ci_fila_sair: falhas } })
    expect(await principal('sair', deps)).toBe(0)
    expect(encerramentos).toHaveLength(1)
  })

  it('produção recusada: nada é aberto, então nada precisa ser encerrado', async () => {
    const { deps, encerramentos } = montar()
    deps.env = { ...ENV, VITE_SUPABASE_URL: 'https://vuufhfsmxezfysqrhbiw.supabase.co' }
    expect(await principal('entrar', deps)).toBe(1)
    expect(encerramentos).toHaveLength(0)
  })
})

describe('principal sair', () => {
  it('libera a vaga na primeira tentativa', async () => {
    const { deps, saida } = montar({ respostas: { ci_fila_sair: [{ data: null, error: null }] } })
    expect(await principal('sair', deps)).toBe(0)
    expect(saida.logs[0]).toMatch(/Vaga liberada/)
  })

  it('tenta de novo e termina com aviso e código 0 se nunca conseguir', async () => {
    const falhas = Array.from({ length: 4 }, () => ({ data: null, error: { message: 'timeout' } }))
    const { deps, saida, chamadas } = montar({ respostas: { ci_fila_sair: falhas } })
    expect(await principal('sair', deps)).toBe(0)
    expect(chamadas).toHaveLength(4)
    expect(saida.logs.at(-1)).toMatch(/::warning::.*timeout.*expira sozinha/)
  })

  it('exceção inesperada não falha o job e o motivo aparece no aviso', async () => {
    const lanca = () => {
      throw new Error('rede caiu')
    }
    const { deps, saida } = montar({ respostas: { ci_fila_sair: [lanca, lanca, lanca, lanca] } })
    expect(await principal('sair', deps)).toBe(0)
    expect(saida.logs.at(-1)).toMatch(/::warning::.*exceção inesperada: rede caiu/)
  })

  it('uma exceção seguida de sucesso ainda libera a vaga', async () => {
    const lanca = () => {
      throw new Error('rede caiu')
    }
    const { deps, saida } = montar({ respostas: { ci_fila_sair: [lanca, { data: null, error: null }] } })
    expect(await principal('sair', deps)).toBe(0)
    expect(saida.logs.at(-1)).toMatch(/Vaga liberada/)
  })
})

describe('principal com comando inválido', () => {
  it('devolve 2', async () => {
    const { deps } = montar()
    expect(await principal('outro', deps)).toBe(2)
  })
})
