// Testes das correções da revisão do PR #25 (T-107): limpar não pode "pular" em silêncio, o sistema de
// homologação tem trava, e o comando recusa ações misturadas e arquivos de ambiente do dia a dia.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { RAIZ } from './ambiente.mjs'
import { entrarComoCoordenacao } from './entrada-coordenacao.mjs'
import { REF_HOMOLOGACAO, REF_PRODUCAO, URL_HOMOLOGACAO, validarAlvo } from './trava.mjs'

const pasta = mkdtempSync(join(tmpdir(), 'dados-teste-rev-'))
afterAll(() => rmSync(pasta, { recursive: true, force: true }))

const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const jwt = (ref, role) => `${codificar({ alg: 'HS256' })}.${codificar({ ref, role })}.assinatura-de-teste`

describe('entrarComoCoordenacao', () => {
  const montar = ({ entradas, ativa }) => {
    const chamadas = { entrar: 0, corrigir: 0 }
    return {
      chamadas,
      args: {
        entrar: async () => {
          const r = entradas[Math.min(chamadas.entrar, entradas.length - 1)]
          chamadas.entrar++
          return r
        },
        pessoaAtiva: async () => ativa,
        corrigirSenha: async () => {
          chamadas.corrigir++
        },
      },
    }
  }
  const falha = { error: { message: 'Invalid login credentials' } }
  const certo = { error: null }

  it('entra de primeira', async () => {
    const { args, chamadas } = montar({ entradas: [certo], ativa: true })
    expect(await entrarComoCoordenacao({ modo: 'limpar', ...args })).toEqual({ ok: true })
    expect(chamadas.corrigir).toBe(0)
  })

  it('limpar com a senha do arquivo trocada: ajusta a senha do login de teste e entra', async () => {
    const { args, chamadas } = montar({ entradas: [falha, certo], ativa: true })
    expect(await entrarComoCoordenacao({ modo: 'limpar', ...args })).toEqual({ ok: true })
    expect(chamadas.corrigir).toBe(1)
  })

  it('limpar que não consegue entrar mesmo assim FALHA (nunca "pula")', async () => {
    const { args } = montar({ entradas: [falha], ativa: true })
    const r = await entrarComoCoordenacao({ modo: 'limpar', ...args })
    expect(r.pular).toBeUndefined()
    expect(r.erro).toMatch(/Nada foi dado como limpo/)
  })

  it('só "pula" quando a coordenação de teste já foi limpa', async () => {
    const { args, chamadas } = montar({ entradas: [falha], ativa: false })
    expect(await entrarComoCoordenacao({ modo: 'limpar', ...args })).toEqual({ pular: true })
    expect(chamadas.corrigir).toBe(0)
  })

  it('semear que não entra é erro, sem mexer na senha', async () => {
    const { args, chamadas } = montar({ entradas: [falha], ativa: true })
    const r = await entrarComoCoordenacao({ modo: 'semear', ...args })
    expect(r.erro).toMatch(/Não consegui entrar/)
    expect(chamadas.corrigir).toBe(0)
  })
})

describe('validarAlvo sem chave de serviço (abrir o sistema)', () => {
  const app = {
    VITE_SUPABASE_URL: URL_HOMOLOGACAO,
    VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
  }
  it('aceita só com endereço e chave pública da homologação', () => {
    expect(validarAlvo(app, { servico: false, destino: 'homologacao' })).toEqual({ ok: true })
    expect(validarAlvo(app, { destino: 'homologacao' }).ok).toBe(false) // sem servico: false, exige a chave de serviço
  })
  it('recusa quando falta o endereço ou a chave pública, ou aparece a produção', () => {
    expect(
      validarAlvo({ VITE_SUPABASE_ANON_KEY: app.VITE_SUPABASE_ANON_KEY }, { servico: false, destino: 'homologacao' })
        .motivo,
    ).toMatch(/VITE_SUPABASE_URL/)
    expect(
      validarAlvo({ VITE_SUPABASE_URL: app.VITE_SUPABASE_URL }, { servico: false, destino: 'homologacao' }).motivo,
    ).toMatch(/VITE_SUPABASE_ANON_KEY/)
    expect(
      validarAlvo(
        { ...app, VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co` },
        { servico: false, destino: 'homologacao' },
      ).ok,
    ).toBe(false)
    expect(
      validarAlvo(
        { ...app, VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon') },
        { servico: false, destino: 'homologacao' },
      ).ok,
    ).toBe(false)
  })
})

function rodar(script, valores, ...args) {
  const arquivo = join(pasta, `ambiente-${Math.random().toString(36).slice(2)}.env`)
  writeFileSync(
    arquivo,
    Object.entries(valores)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n'),
  )
  return spawnSync(process.execPath, [script, '--ambiente', arquivo, ...args], {
    cwd: RAIZ,
    encoding: 'utf8',
    timeout: 30000,
  })
}

describe('npm run dev:homologacao: trava antes de abrir o sistema', () => {
  it('sem o endereço no arquivo, recusa (e não abre apontando para a produção)', () => {
    const r = rodar('scripts/dev-homologacao.mjs', { VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon') })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Falta VITE_SUPABASE_URL/)
    expect(r.stderr).toMatch(/não foi aberto/)
  })

  it('sem a chave pública, recusa', () => {
    const r = rodar('scripts/dev-homologacao.mjs', { VITE_SUPABASE_URL: URL_HOMOLOGACAO })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/VITE_SUPABASE_ANON_KEY/)
  })

  it('com a produção em qualquer valor, recusa', () => {
    const r = rodar('scripts/dev-homologacao.mjs', {
      VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co`,
      VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon'),
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/produção/)
    expect(r.stdout).not.toMatch(/Abrindo/)
  })
})

describe('comando dados-teste: argumentos', () => {
  it('recusa duas ações juntas', () => {
    const r = rodar('scripts/dados-teste.mjs', {}, 'limpar', 'semear')
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/só uma ação/)
  })

  it('--ambiente não aceita os arquivos .env do dia a dia', () => {
    for (const nome of ['.env', '.env.local']) {
      const r = spawnSync(process.execPath, ['scripts/dados-teste.mjs', '--ambiente', join(pasta, nome), 'status'], {
        cwd: RAIZ,
        encoding: 'utf8',
      })
      expect(r.status, nome).toBe(1)
      expect(r.stderr, nome).toMatch(/RECUSADO/)
    }
  })
})
