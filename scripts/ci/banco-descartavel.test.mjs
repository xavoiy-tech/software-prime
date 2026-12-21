// Testes do banco descartável do CI (T-187, parte A). Sem rede e sem Docker.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RAIZ } from '../dados-teste/ambiente.mjs'
import { REF_HOMOLOGACAO, REF_PRODUCAO, URL_DESCARTAVEL } from '../dados-teste/trava.mjs'
import { comandoPsql, linhasDaSaida, primeiroErro, ultimoNumero } from '../testes-banco/banco-local.mjs'
import {
  lerStatus,
  MARCA,
  ORIGEM_TELAS,
  podeGravar,
  sortearSenha,
  textoDoArquivo,
  valoresDasFuncoes,
  valoresDoAmbiente,
} from './banco-descartavel.mjs'

const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
/** Chave nova montada na hora (nenhuma chave fica escrita no arquivo). */
const chaveNova = (prefixo, resto = 'x'.repeat(16)) => prefixo + resto
const jwt = (ref, role) => `${codificar({ alg: 'HS256' })}.${codificar({ ref, role })}.assinatura-de-teste`

const statusLocal = (extra = '') =>
  [
    `API_URL="${URL_DESCARTAVEL}"`,
    'DB_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"',
    `ANON_KEY="${jwt(undefined, 'anon')}"`,
    `SERVICE_ROLE_KEY="${jwt(undefined, 'service_role')}"`,
    `PUBLISHABLE_KEY="${chaveNova('sb_publishable_')}"`,
    `SECRET_KEY="${chaveNova('sb_secret_')}"`,
    extra,
  ].join('\n')

describe('lerStatus (saída de supabase status -o env)', () => {
  it('lê o endereço e prefere as chaves JWT', () => {
    const s = lerStatus(statusLocal())
    expect(s.url).toBe(URL_DESCARTAVEL)
    expect(s.anon).toBe(jwt(undefined, 'anon'))
    expect(s.servico).toBe(jwt(undefined, 'service_role'))
  })

  it('aceita só as chaves novas', () => {
    const [anon, servico] = [chaveNova('sb_publishable_'), chaveNova('sb_secret_')]
    const s = lerStatus(`API_URL=${URL_DESCARTAVEL}\nPUBLISHABLE_KEY=${anon}\nSECRET_KEY=${servico}`)
    expect(s).toEqual({ url: URL_DESCARTAVEL, anon, servico })
  })

  it('sem endereço ou sem chave, devolve erro em português', () => {
    expect(lerStatus('').erro).toMatch(/API_URL/)
    expect(lerStatus(`API_URL=${URL_DESCARTAVEL}\nANON_KEY=a`).erro).toMatch(/chaves/)
  })
})

describe('valoresDoAmbiente (o .env.homologacao temporário do CI)', () => {
  it('monta os valores do banco local e passa na trava do destino descartável', () => {
    const r = valoresDoAmbiente(lerStatus(statusLocal()), 'senha-sorteada-123')
    expect(r.erro).toBeUndefined()
    expect(r.valores.VITE_SUPABASE_URL).toBe(URL_DESCARTAVEL)
    expect(r.valores.DADOS_TESTE_SENHA).toBe('senha-sorteada-123')
    expect(Object.keys(r.valores)).not.toContain('RLS_SENHA_TESTE') // o rls:preparar gera a dele
  })

  it('recusa se o status apontar para a homologação ou a produção', () => {
    const hml = {
      url: `https://${REF_HOMOLOGACAO}.supabase.co`,
      anon: chaveNova('sb_publishable_'),
      servico: chaveNova('sb_secret_'),
    }
    expect(valoresDoAmbiente(hml, 'x'.repeat(20)).erro).toMatch(/homologação/)
    const prod = { url: URL_DESCARTAVEL, anon: jwt(REF_PRODUCAO, 'anon'), servico: chaveNova('sb_secret_') }
    expect(valoresDoAmbiente(prod, 'x'.repeat(20)).erro).toMatch(/produção/)
  })
})

describe('arquivos gravados', () => {
  it('o texto começa pela marca e tem uma variável por linha', () => {
    const texto = textoDoArquivo({ A: '1', B: '2' })
    expect(texto.split('\n')).toEqual([MARCA, 'A=1', 'B=2', ''])
  })

  it('só sobrescreve arquivo que não existe ou que este script gravou', () => {
    expect(podeGravar(null)).toBe(true)
    expect(podeGravar(textoDoArquivo({ A: '1' }))).toBe(true)
    expect(podeGravar('VITE_SUPABASE_URL=https://exemplo\n')).toBe(false)
    expect(podeGravar(`# comentário\n${MARCA}\n`)).toBe(false)
  })

  it('a função logins local aceita a origem dos testes de tela', () => {
    expect(valoresDasFuncoes()).toEqual({ LOGIN_DOMAIN: 'usuarios.prime.interno', ORIGENS_PERMITIDAS: ORIGEM_TELAS })
    const playwright = readFileSync(join(RAIZ, 'playwright.config.mjs'), 'utf8')
    expect(playwright).toContain(`baseURL: '${ORIGEM_TELAS}'`)
  })

  it('a senha sorteada é longa e muda a cada vez', () => {
    const a = sortearSenha()
    expect(a.length).toBeGreaterThanOrEqual(24)
    expect(a).toMatch(/^[\w-]+$/)
    expect(sortearSenha()).not.toBe(a)
  })
})

describe('linha de comando', () => {
  it('fora do CI recusa sem gravar nada', () => {
    const r = spawnSync(process.execPath, ['scripts/ci/banco-descartavel.mjs', 'montar'], {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, CI: '' },
      timeout: 30000,
    })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/Só roda no CI/)
  })
})

describe('quem grava dado inventado não aponta para projeto remoto (T-187)', () => {
  const arquivos = [
    'scripts/dados-teste/blocos/jobs.mjs',
    'scripts/dados-teste/blocos/financeiro.mjs',
    'scripts/testes-banco/rodar.mjs',
    'scripts/testes-banco/banco-local.mjs',
    'scripts/testes-banco/concorrencia-alocacao.mjs',
    'scripts/testes-banco/concorrencia-aprovacao.mjs',
    'scripts/testes-banco/concorrencia-documento-final.mjs',
    'scripts/testes-banco/concorrencia-orcamento.mjs',
    'scripts/testes-banco/concorrencia-trabalho.mjs',
  ]
  for (const arquivo of arquivos) {
    it(arquivo, () => {
      const codigo = readFileSync(join(RAIZ, arquivo), 'utf8')
      expect(codigo).not.toMatch(/--remote=|--linked|REF_HOMOLOGACAO|URL_HOMOLOGACAO/)
    })
  }
})

describe('SQL de dono no banco local (psql)', () => {
  it('o comando aponta só para a porta local e para no primeiro erro', () => {
    const c = comandoPsql('/tmp/x.sql')
    expect(c).toContain('-h 127.0.0.1 -p 54322')
    expect(c).toContain('ON_ERROR_STOP=1')
    expect(c).not.toMatch(/supabase\.co|pooler/)
    expect(c).not.toContain('read_only')
    expect(comandoPsql('/tmp/x.sql', { leitura: true })).toContain('default_transaction_read_only = on')
  })

  it('lê os valores, o último número e o primeiro erro', () => {
    expect(linhasDaSaida('\n tudo certo \n\n')).toEqual(['tudo certo'])
    expect(ultimoNumero('3\n')).toBe(3)
    expect(ultimoNumero('')).toBeNaN()
    expect(primeiroErro('psql:x.sql:9: ERROR:  FALHOU: a\nLINE 1: select')).toBe('ERROR:  FALHOU: a')
    expect(primeiroErro('ok')).toBeNull()
  })
})
