// Testes do comando `npm run dados-teste` como um todo (T-107): recusa ANTES de abrir qualquer conexão.
// O comando é executado de verdade (processo filho), mas só com arquivos que a trava recusa: nada sai da máquina.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { RAIZ } from './ambiente.mjs'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from './trava.mjs'

const pasta = mkdtempSync(join(tmpdir(), 'dados-teste-'))
afterAll(() => rmSync(pasta, { recursive: true, force: true }))

const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const jwt = (ref, role) => `${codificar({ alg: 'HS256' })}.${codificar({ ref, role })}.assinatura-de-teste`

function rodar(valores, ...args) {
  return rodarScript('scripts/dados-teste.mjs', valores, { CI: 'true' }, ...args)
}

function rodarScript(script, valores, extra, ...args) {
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
    // Variáveis do terminal apontando para a homologação não podem completar um arquivo incompleto.
    env: {
      ...process.env,
      VITE_SUPABASE_URL: `https://${REF_HOMOLOGACAO}.supabase.co`,
      SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'service_role'),
      VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
      ...extra,
    },
    timeout: 30000,
  })
}

/** O .env.homologacao completo da máquina do desenvolvedor (a homologação guarda dados reais desde a T-187). */
const homologacao = () => ({
  VITE_SUPABASE_URL: `https://${REF_HOMOLOGACAO}.supabase.co`,
  VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
  SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'service_role'),
  DADOS_TESTE_SENHA: 'senha-de-teste-1',
  RLS_SENHA_TESTE: 'x'.repeat(20),
})

describe('quem grava dado inventado recusa a homologação antes de conectar (T-187)', () => {
  for (const script of ['scripts/dados-teste.mjs', 'scripts/rls/preparar.mjs']) {
    for (const ci of ['true', '']) {
      it(`${script} com CI="${ci}"`, () => {
        const r = rodarScript(script, homologacao(), { CI: ci }, '--yes')
        expect(r.status).toBe(1)
        expect(r.stderr).toMatch(/RECUSADO/)
        expect(r.stderr).toMatch(/homologação, que guarda dados reais/)
        expect(r.stderr).toMatch(/nenhuma conexão foi aberta/)
        expect(r.stdout).not.toMatch(/Alvo:/)
      })
    }
  }

  it('o banco local fora do CI também é recusado', () => {
    const local = {
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: jwt(undefined, 'anon'),
      SUPABASE_SERVICE_ROLE_KEY: jwt(undefined, 'service_role'),
      DADOS_TESTE_SENHA: 'senha-de-teste-1',
    }
    for (const [script, ...args] of [
      ['scripts/dados-teste.mjs', 'status'],
      ['scripts/rls/preparar.mjs', '--yes'],
    ]) {
      const r = rodarScript(script, local, { CI: '' }, ...args)
      expect(r.status, script).toBe(1)
      expect(r.stderr, script).toMatch(/só roda no CI/)
    }
  })
})

describe('comando dados-teste: recusa antes de conectar', () => {
  it('arquivo com a URL da produção: recusado, sem pergunta e sem conexão', () => {
    const r = rodar(
      {
        VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co`,
        VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon'),
        SUPABASE_SERVICE_ROLE_KEY: jwt(REF_PRODUCAO, 'service_role'),
      },
      '--yes',
    )
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/RECUSADO/)
    expect(r.stderr).toMatch(/produção/)
    expect(r.stderr).toMatch(/nenhuma conexão foi aberta/)
    expect(r.stdout).not.toMatch(/Alvo:/)
  })

  it('produção escondida só na chave de serviço também é recusada', () => {
    const r = rodar(
      {
        VITE_SUPABASE_URL: `https://${REF_HOMOLOGACAO}.supabase.co`,
        VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
        SUPABASE_SERVICE_ROLE_KEY: jwt(REF_PRODUCAO, 'service_role'),
      },
      'limpar',
      '--yes',
    )
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/RECUSADO/)
  })

  it('não completa um arquivo incompleto com variáveis do terminal', () => {
    const r = rodar({ VITE_SUPABASE_ANON_KEY: jwt(undefined, 'anon') }, 'status')
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Falta VITE_SUPABASE_URL/)
  })

  it('arquivo de ambiente inexistente: avisa em português', () => {
    const r = spawnSync(
      process.execPath,
      ['scripts/dados-teste.mjs', '--ambiente', join(pasta, 'nao-existe.env'), 'status'],
      {
        cwd: RAIZ,
        encoding: 'utf8',
      },
    )
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/\.env\.homologacao/)
  })

  it('opção desconhecida e bloco inexistente são recusados', () => {
    expect(rodar({}, '--apagar-tudo').stderr).toMatch(/Não entendi/)
    expect(rodar({}, '--so', 'inexistente').stderr).toMatch(/não existe/)
  })
})

describe('o código dos dados de teste não lê o ambiente do terminal nem o .env.local', () => {
  const arquivos = [
    join(RAIZ, 'scripts', 'dados-teste.mjs'),
    ...readdirSync(join(RAIZ, 'scripts', 'dados-teste'), { recursive: true })
      .filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))
      .map((f) => join(RAIZ, 'scripts', 'dados-teste', f)),
  ]

  it('não usa process.env, loadEnv nem importa env de node:process', () => {
    expect(arquivos.length).toBeGreaterThan(10)
    for (const f of arquivos) {
      const codigo = readFileSync(f, 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('//'))
        .join('\n')
      expect(codigo, f).not.toMatch(/process\.env|loadEnv|import\.meta\.env/)
      expect(codigo, f).not.toMatch(/import\s*\{[^}]*\benv\b[^}]*\}\s*from\s*'node:process'/)
      expect(codigo, f).not.toMatch(/\.env\.local/)
    }
  })

  it('o comando do package.json não usa --env-file', () => {
    const pacote = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8'))
    expect(pacote.scripts['dados-teste']).toBe('node scripts/dados-teste.mjs')
    expect(pacote.scripts['dev:homologacao']).toBe('node scripts/dev-homologacao.mjs')
  })
})
