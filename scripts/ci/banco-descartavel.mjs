// Banco descartável do CI (T-187, parte A). Cada rodada do job `banco` cria um banco novo no próprio executor do GitHub
// (`supabase start`, montado pelas migrações), enche com os dados inventados, roda os testes e o joga fora no fim.
// Nenhuma conexão com a homologação nem com a produção: elas guardam dados reais.
//
// Uso (só no CI; recusa sem CI=true, para nunca sobrescrever o .env.homologacao da máquina do desenvolvedor):
//   node scripts/ci/banco-descartavel.mjs funcoes   ANTES do `supabase start`: grava supabase/functions/.env
//                                                   (LOGIN_DOMAIN e ORIGENS_PERMITIDAS da função `logins` local)
//   node scripts/ci/banco-descartavel.mjs montar    DEPOIS: lê `supabase status -o env`, grava o .env.homologacao
//                                                   temporário (chaves locais e senha sorteada) e roda
//                                                   `rls:preparar` e `dados-teste`
// Nunca imprime chave nem senha.

import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { argv, execPath, exit } from 'node:process'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { ARQUIVO_HOMOLOGACAO, RAIZ } from '../dados-teste/ambiente.mjs'
import { URL_DESCARTAVEL, validarAlvo } from '../dados-teste/trava.mjs'
import { estaNoCi } from './no-ci.mjs'

/** Primeira linha do arquivo gravado aqui: só um arquivo com ela pode ser sobrescrito. */
export const MARCA =
  '# Gerado por scripts/ci/banco-descartavel.mjs (banco descartável do CI, T-187). Não é a homologação.'
export const DOMINIO_LOGIN = 'usuarios.prime.interno'
/** Endereço do `vite preview` dos testes de tela (playwright.config.mjs). */
export const ORIGEM_TELAS = 'http://localhost:4173'
export const ARQUIVO_FUNCOES = join(RAIZ, 'supabase', 'functions', '.env')

/**
 * Lê a saída de `supabase status -o env`. Prefere as chaves JWT (ANON_KEY, SERVICE_ROLE_KEY) e aceita as novas
 * (PUBLISHABLE_KEY, SECRET_KEY). Devolve { url, anon, servico } ou { erro }.
 */
export function lerStatus(texto) {
  const v = parseEnv(String(texto ?? ''))
  const url = v.API_URL?.trim()
  const anon = (v.ANON_KEY ?? v.PUBLISHABLE_KEY)?.trim()
  const servico = (v.SERVICE_ROLE_KEY ?? v.SECRET_KEY)?.trim()
  if (!url || !anon || !servico) {
    return { erro: 'A saída de "supabase status -o env" não trouxe API_URL e as duas chaves (pública e de serviço).' }
  }
  return { url, anon, servico }
}

/** Valores do .env.homologacao temporário, já conferidos pela trava (destino descartável, CI=true). */
export function valoresDoAmbiente({ url, anon, servico }, senhaDadosTeste) {
  const valores = {
    VITE_SUPABASE_URL: url,
    VITE_SUPABASE_ANON_KEY: anon,
    SUPABASE_SERVICE_ROLE_KEY: servico,
    VITE_LOGIN_DOMAIN: DOMINIO_LOGIN,
    DADOS_TESTE_SENHA: senhaDadosTeste,
  }
  const alvo = validarAlvo(valores, { destino: 'descartavel', ci: true })
  return alvo.ok ? { valores } : { erro: alvo.motivo }
}

/** Texto do arquivo .env (valores sem aspas: chaves e senhas sorteadas não têm espaço nem `#`). */
export function textoDoArquivo(valores) {
  return `${MARCA}\n${Object.entries(valores)
    .map(([k, val]) => `${k}=${val}`)
    .join('\n')}\n`
}

export const valoresDasFuncoes = () => ({ LOGIN_DOMAIN: DOMINIO_LOGIN, ORIGENS_PERMITIDAS: ORIGEM_TELAS })

/** Só sobrescreve arquivo que não existe ou que foi gravado por este script (marca na primeira linha). */
export function podeGravar(conteudoAtual) {
  return conteudoAtual === null || conteudoAtual.split('\n')[0] === MARCA
}

/** Senha sorteada (24 caracteres, sem símbolos que atrapalhem o .env). */
export const sortearSenha = () => randomBytes(18).toString('base64url')

function gravar(caminho, texto) {
  const atual = existsSync(caminho) ? readFileSync(caminho, 'utf8') : null
  if (!podeGravar(atual)) {
    throw new Error(`${caminho} já existe e não foi gravado por este script: parei sem mexer nele.`)
  }
  writeFileSync(caminho, texto)
}

function rodarNode(script, args) {
  const r = spawnSync(execPath, [script, ...args], { cwd: RAIZ, stdio: 'inherit' })
  if (r.status !== 0) throw new Error(`${script} terminou com erro (código ${r.status}).`)
}

function principal(acao) {
  if (!estaNoCi()) {
    throw new Error(
      'Só roda no CI do GitHub (CI=true). Na sua máquina não há banco descartável e o .env.homologacao é seu.',
    )
  }
  if (acao === 'funcoes') {
    gravar(ARQUIVO_FUNCOES, textoDoArquivo(valoresDasFuncoes()))
    console.log('Ambiente da função logins (banco descartável) gravado.')
    return
  }
  if (acao === 'montar') {
    const r = spawnSync('npx supabase status -o env', { cwd: RAIZ, encoding: 'utf8', shell: true })
    if (r.status !== 0) throw new Error('"supabase status" falhou: o banco descartável não está no ar.')
    const status = lerStatus(r.stdout)
    if (status.erro) throw new Error(status.erro)
    if (status.url.replace(/\/$/, '') !== URL_DESCARTAVEL) {
      throw new Error(`O banco local não está em ${URL_DESCARTAVEL}; parei.`)
    }
    const ambiente = valoresDoAmbiente(status, sortearSenha())
    if (ambiente.erro) throw new Error(ambiente.erro)
    gravar(ARQUIVO_HOMOLOGACAO, textoDoArquivo(ambiente.valores))
    console.log('Ambiente temporário do banco descartável gravado (chaves locais e senha sorteada; nada é mostrado).')
    rodarNode('scripts/rls/preparar.mjs', ['--yes'])
    rodarNode('scripts/dados-teste.mjs', ['--yes'])
    console.log('Banco descartável pronto: logins rls.* e dados inventados.')
    return
  }
  throw new Error('Uso: node scripts/ci/banco-descartavel.mjs funcoes|montar')
}

if (argv[1] === fileURLToPath(import.meta.url)) {
  try {
    principal(argv[2])
  } catch (e) {
    console.error(`banco descartável: ${e instanceof Error ? e.message : e}`)
    exit(1)
  }
}
