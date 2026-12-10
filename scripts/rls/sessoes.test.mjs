import { describe, expect, it, vi } from 'vitest'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from '../dados-teste/trava.mjs'
import {
  chaveDeArmazenamento,
  comTeto,
  criarContadorLogins,
  encerrarSessao,
  limparSessoesDeTeste,
  mensagemDoTeto,
  precisaRenovar,
  publicarResumo,
  resumoDeLogins,
  tentarEntrar,
} from './sessoes.mjs'

const chave = (ref) => `x.${Buffer.from(JSON.stringify({ ref, role: 'anon' })).toString('base64url')}.y`
const ENV = {
  VITE_SUPABASE_URL: `https://${REF_HOMOLOGACAO}.supabase.co`,
  VITE_SUPABASE_ANON_KEY: chave(REF_HOMOLOGACAO),
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  RLS_SENHA_TESTE: 'senha-de-teste-bem-longa',
}

describe('comTeto', () => {
  it('devolve o resultado quando responde a tempo', async () => {
    await expect(comTeto(Promise.resolve(7), 50, 'lento')).resolves.toBe(7)
  })

  it('falha com a mensagem combinada quando passa do teto', async () => {
    const nuncaResponde = new Promise(() => {})
    await expect(comTeto(nuncaResponde, 10, mensagemDoTeto('rls.coordenacao', 30_000))).rejects.toThrow(
      /rls\.coordenacao não respondeu em 30 s: a homologação está lenta/,
    )
  })

  it('o erro da própria promessa passa sem ser trocado', async () => {
    await expect(comTeto(Promise.reject(new Error('senha errada')), 50, 'lento')).rejects.toThrow('senha errada')
  })
})

describe('contagem de logins', () => {
  it('soma por origem e resume em uma linha', () => {
    const c = criarContadorLogins()
    for (const o of ['inicio', 'inicio', 'inicio', 'inicio', 'tela', 'tela']) c.registrar(o)
    expect(c.total()).toBe(6)
    expect(resumoDeLogins({ porOrigem: c.porOrigem(), encerradas: 5 })).toBe(
      'logins desta execução: 6 (inicio 4, tela 2); sessões encerradas no fim: 5.',
    )
  })

  it('avisa quando alguma sessão não foi encerrada', () => {
    expect(resumoDeLogins({ porOrigem: { inicio: 5 }, encerradas: 4, falhasAoEncerrar: 1 })).toMatch(
      /sessões encerradas no fim: 4; 1 não foi\(ram\) encerrada\(s\)/,
    )
  })

  it('sem login nenhum, mostra zero', () => {
    expect(resumoDeLogins({ porOrigem: {}, encerradas: 0 })).toBe(
      'logins desta execução: 0; sessões encerradas no fim: 0.',
    )
  })

  it('publica no resumo do GitHub quando existe, e nunca falha por causa dele', () => {
    const escrever = vi.fn()
    const anexar = vi.fn()
    publicarResumo('oi', { env: { GITHUB_STEP_SUMMARY: '/tmp/r.md' }, anexar, escrever })
    expect(escrever).toHaveBeenCalledWith('oi')
    expect(anexar).toHaveBeenCalledWith('/tmp/r.md', 'oi\n')
    const quebra = () => {
      throw new Error('sem disco')
    }
    expect(() => publicarResumo('oi', { env: { GITHUB_STEP_SUMMARY: '/x' }, anexar: quebra, escrever })).not.toThrow()
    publicarResumo('oi', { env: {}, anexar, escrever })
    expect(anexar).toHaveBeenCalledTimes(1)
  })
})

describe('sessão guardada para o navegador', () => {
  it('chave do armazenamento: sb-<projeto>-auth-token', () => {
    expect(chaveDeArmazenamento(`https://${REF_HOMOLOGACAO}.supabase.co`)).toBe(`sb-${REF_HOMOLOGACAO}-auth-token`)
  })

  it('renova só quando falta pouco para vencer (ou não dá para saber)', () => {
    const agora = 1_000_000_000_000
    const em = (s) => ({ expires_at: agora / 1000 + s })
    expect(precisaRenovar(em(3000), agora)).toBe(false)
    expect(precisaRenovar(em(299), agora)).toBe(true)
    expect(precisaRenovar(em(-10), agora)).toBe(true)
    expect(precisaRenovar({}, agora)).toBe(true)
    expect(precisaRenovar(null, agora)).toBe(true)
  })
})

describe('encerrarSessao', () => {
  const chamar = (resposta) => {
    const buscar = vi.fn(async () => resposta())
    return { buscar, run: () => encerrarSessao({ url: 'https://h.supabase.co', chave: 'k', token: 't', buscar }) }
  }

  it('encerra só esta sessão (escopo local) e conta 204 como encerrada', async () => {
    const { buscar, run } = chamar(() => ({ ok: true, status: 204 }))
    expect(await run()).toBe(true)
    const [url, opcoes] = buscar.mock.calls[0]
    expect(url).toBe('https://h.supabase.co/auth/v1/logout?scope=local')
    expect(opcoes.method).toBe('POST')
    expect(opcoes.headers.Authorization).toBe('Bearer t')
  })

  it('sessão que já não existia (403/404) conta como encerrada; token vencido (401) não', async () => {
    for (const status of [403, 404]) {
      expect(await chamar(() => ({ ok: false, status })).run()).toBe(true)
    }
    expect(await chamar(() => ({ ok: false, status: 401 })).run()).toBe(false)
  })

  it('erro do servidor ou sem rede: não encerrou, mas não lança', async () => {
    expect(await chamar(() => ({ ok: false, status: 504 })).run()).toBe(false)
    const semRede = chamar(() => {
      throw new Error('rede')
    })
    expect(await semRede.run()).toBe(false)
  })
})

describe('limparSessoesDeTeste', () => {
  const montar = ({ falhaEntrar = [], falhaSair = [] } = {}) => {
    const entradas = []
    const saidas = []
    const criarFabrica = vi.fn(() => ({
      async entrar(perfil, origem) {
        entradas.push([perfil, origem])
        if (falhaEntrar.includes(perfil)) return { erro: 'timeout', status: 0 }
        return {
          cliente: {
            auth: {
              async signOut(opcoes) {
                saidas.push([perfil, opcoes.scope])
                return { error: falhaSair.includes(perfil) ? { message: 'recusou' } : null }
              },
            },
          },
        }
      },
    }))
    return { criarFabrica, entradas, saidas }
  }

  it('recusa produção antes de abrir qualquer conexão', async () => {
    const m = montar()
    const env = { ...ENV, VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co` }
    const r = await limparSessoesDeTeste({ env, criarFabrica: m.criarFabrica })
    expect(r.ok).toBe(false)
    expect(r.linhas[0]).toMatch(/RECUSADO/)
    expect(m.criarFabrica).not.toHaveBeenCalled()
  })

  it('recusa produção escondida na chave pública', async () => {
    const m = montar()
    const env = { ...ENV, VITE_SUPABASE_ANON_KEY: chave(REF_PRODUCAO) }
    const r = await limparSessoesDeTeste({ env, criarFabrica: m.criarFabrica })
    expect(r.ok).toBe(false)
    expect(m.criarFabrica).not.toHaveBeenCalled()
  })

  it('entra uma vez com cada login e sai de todos os aparelhos (escopo global)', async () => {
    const m = montar()
    const r = await limparSessoesDeTeste({ env: ENV, criarFabrica: m.criarFabrica })
    expect(r.ok).toBe(true)
    expect(m.entradas.map(([p]) => p)).toEqual(['coordenacao', 'comercial', 'financeiro', 'executor', 'inativo'])
    expect(m.saidas.every(([, escopo]) => escopo === 'global')).toBe(true)
    expect(m.saidas).toHaveLength(5)
    expect(r.linhas.join('\n')).not.toContain(ENV.RLS_SENHA_TESTE)
  })

  it('um login que não entra não impede os outros e o resultado não é ok', async () => {
    const m = montar({ falhaEntrar: ['comercial'], falhaSair: ['executor'] })
    const r = await limparSessoesDeTeste({ env: ENV, criarFabrica: m.criarFabrica })
    expect(r.ok).toBe(false)
    expect(m.saidas.map(([p]) => p)).toEqual(['coordenacao', 'financeiro', 'executor', 'inativo'])
    expect(r.linhas.join('\n')).toMatch(/rls\.comercial: não entrou \(timeout\)/)
    expect(r.linhas.join('\n')).toMatch(/rls\.executor: entrou, mas não consegui encerrar/)
  })
})

describe('tentarEntrar', () => {
  const sequencia = (...respostas) => {
    const entrar = vi.fn(async () => respostas.shift())
    return entrar
  }
  const ok = { cliente: {} }

  it('entrou de primeira: uma só tentativa', async () => {
    const entrar = sequencia(ok)
    expect(await tentarEntrar(entrar)).toBe(ok)
    expect(entrar).toHaveBeenCalledTimes(1)
  })

  it('tempo esgotado ou erro 5xx: tenta uma segunda vez', async () => {
    for (const falha of [{ erro: 'lento', status: 0 }, { erro: 'x', status: 504 }, { erro: 'x' }]) {
      const entrar = sequencia(falha, ok)
      expect(await tentarEntrar(entrar)).toBe(ok)
      expect(entrar).toHaveBeenCalledTimes(2)
    }
  })

  it('só uma repetição: falhando duas vezes, devolve a falha', async () => {
    const entrar = sequencia({ erro: 'lento', status: 0 }, { erro: 'lento 2', status: 0 }, ok)
    expect((await tentarEntrar(entrar)).erro).toBe('lento 2')
    expect(entrar).toHaveBeenCalledTimes(2)
  })

  it('senha recusada (4xx) não repete', async () => {
    const entrar = sequencia({ erro: 'Invalid login credentials', status: 400 }, ok)
    expect((await tentarEntrar(entrar)).status).toBe(400)
    expect(entrar).toHaveBeenCalledTimes(1)
  })
})
