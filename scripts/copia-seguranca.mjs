// Cópia de segurança do banco e dos arquivos, trancada com senha e guardada no Cloudflare R2 (T-10).
// Uso:
//   npm run copia -- fazer [--origem producao|homologacao]   gera, tranca, envia, confere e limpa as antigas
//   npm run copia -- status                                    última cópia, quantidade e espaço (só leitura)
//   npm run copia -- lista                                     todas as cópias guardadas (só leitura)
//   npm run copia -- conferir [nome]   (ou: abrir [nome])      baixa, abre num temporário, mostra e apaga
//   npm run copia -- restaurar [nome] --destino <ref> [--yes]  só num projeto Supabase novo e vazio
//
// Configuração só no .env.local (e, com --origem homologacao, no .env.homologacao); nomes no .env.example.
// Nenhum segredo vai por argumento, e nenhuma saída mostra senha, chave ou endereço do banco (R11).
// Procedimento completo: docs/13, seção "Cópia de segurança".

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { argv, env, exit, stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { criarStorageSupabase } from './copia-seguranca/arquivos.mjs'
import { ambienteDoFilho } from './copia-seguranca/banco.mjs'
import { conferir, fazer, lista, PASTAS_ATIVAS, restaurar, status } from './copia-seguranca/comandos.mjs'
import { lerConfiguracao, segredosConhecidos } from './copia-seguranca/config.mjs'
import { ErroDaCopia, limparMensagem } from './copia-seguranca/nucleo.mjs'
import { criarR2 } from './copia-seguranca/r2.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const USO =
  'Use: npm run copia -- fazer [--origem producao|homologacao] | status | lista | conferir [nome] | ' +
  'restaurar [nome] --destino <ref> [--yes]'
const COMANDOS = {
  fazer: 'fazer',
  status: 'status',
  lista: 'lista',
  conferir: 'conferir',
  abrir: 'conferir',
  restaurar: 'restaurar',
}

let segredos = segredosConhecidos(env)
const escrever = (texto) => console.log(limparMensagem(texto, segredos))
const falhar = (texto) => {
  console.error(limparMensagem(texto, segredos))
  exit(1)
}

// 1. Argumentos (nenhum segredo entra por aqui) ---------------------------------------------------
const args = argv.slice(2)
const opcoes = { '--origem': null, '--destino': null }
const soltos = []
let semPerguntar = false
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a in opcoes) {
    opcoes[a] = args[i + 1] ?? ''
    i += 1
  } else if (a === '--yes') semPerguntar = true
  else if (a.startsWith('--')) falhar(`Não entendi a opção ${a}. ${USO}`)
  else soltos.push(a)
}
const comando = COMANDOS[soltos[0]]
if (!comando) falhar(USO)
const nome = soltos[1] ?? null
if (soltos.length > 2) falhar(`Argumentos demais. ${USO}`)
if (nome && !['conferir', 'restaurar'].includes(comando)) falhar(`O comando ${soltos[0]} não recebe nome. ${USO}`)
if (opcoes['--destino'] !== null && comando !== 'restaurar') falhar('--destino só vale para restaurar.')
if (comando === 'restaurar' && !opcoes['--destino']) falhar('Informe o projeto de destino: --destino <ref>.')
const origem = opcoes['--origem'] ?? 'producao'

// 2. Configuração ----------------------------------------------------------------------------------
let envHomologacao = null
const arquivoHml = join(RAIZ, '.env.homologacao')
if (origem === 'homologacao' && existsSync(arquivoHml)) envHomologacao = parseEnv(readFileSync(arquivoHml, 'utf8'))
segredos = segredosConhecidos(env, envHomologacao ?? {})

// Interrompido (Ctrl+C, terminal fechado, sinal de parada): apaga as pastas temporárias antes de sair. Se o
// processo for morto sem aviso (computador desligado, tarefa encerrada à força), a próxima execução as apaga.
for (const sinal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'])
  process.on(sinal, () => {
    for (const pasta of PASTAS_ATIVAS) {
      try {
        rmSync(pasta, { recursive: true, force: true, maxRetries: 3 })
      } catch {
        // a próxima execução apaga
      }
    }
    console.error('Interrompido. As pastas temporárias foram apagadas; nada foi enviado pela metade.')
    exit(130)
  })

/**
 * Executor real: sem shell, sem segredo em argumento, só o ambiente necessário (o com PG* vem pronto de
 * banco.mjs) e com tempo limite: o programa que passar do tempo é encerrado e conta como falha.
 */
function executar(programa, argumentos, { ambiente, tempoLimiteMs } = {}) {
  return new Promise((resolve, reject) => {
    const filho = spawn(programa, argumentos, {
      env: ambiente ?? ambienteDoFilho(env),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(tempoLimiteMs ? { timeout: tempoLimiteMs, killSignal: 'SIGKILL' } : {}),
    })
    let saida = ''
    let erro = ''
    filho.stdout.on('data', (b) => {
      if (saida.length < 10_000_000) saida += b
    })
    filho.stderr.on('data', (b) => {
      erro = (erro + b).slice(-20_000)
    })
    filho.on('error', reject)
    filho.on('close', (codigo, sinal) =>
      resolve(
        codigo === null
          ? {
              codigo: 1,
              saida,
              erro: `${erro}
encerrado por tempo limite ou interrupção (${sinal})`,
            }
          : { codigo, saida, erro },
      ),
    )
  })
}

/** Pastas do PostgreSQL no Windows (o instalador não mexe no PATH). A mais nova primeiro. */
function pastasPostgres() {
  const base = join(env.ProgramFiles ?? 'C:\\Program Files', 'PostgreSQL')
  if (process.platform !== 'win32' || !existsSync(base)) return []
  return readdirSync(base)
    .filter((v) => /^\d+$/.test(v))
    .sort((a, b) => Number(b) - Number(a))
    .map((v) => join(base, v, 'bin'))
}

function versaoDoSistema() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: RAIZ,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: ambienteDoFilho(env),
    }).trim()
  } catch {
    return 'local'
  }
}

async function confirmar(pergunta, esperado) {
  if (semPerguntar) return true
  if (!stdin.isTTY)
    throw new ErroDaCopia('Sem terminal para confirmar. Rode num terminal, ou use --yes se for de propósito.')
  const rl = createInterface({ input: stdin, output: stdout })
  const resposta = await rl.question(pergunta)
  rl.close()
  return resposta.trim() === esperado
}

try {
  const config = lerConfiguracao({ comando, origem, env, envHomologacao })
  const ctx = {
    config,
    r2: criarR2(config.r2),
    executar,
    pastasPostgres: pastasPostgres(),
    storageOrigem: () => criarStorageSupabase(config.storage.url, config.storage.chave),
    storageDestino: () => criarStorageSupabase(config.destino.storage.url, config.destino.storage.chave),
    agora: () => new Date(),
    log: escrever,
    pastaTemporariaBase: tmpdir(),
    raiz: RAIZ,
    versao: versaoDoSistema(),
    ambienteBase: env,
    confirmar,
  }
  if (comando === 'fazer') await fazer(ctx)
  else if (comando === 'status') await status(ctx)
  else if (comando === 'lista') await lista(ctx)
  else if (comando === 'conferir') await conferir(ctx, nome)
  else if (comando === 'restaurar') await restaurar(ctx, nome, opcoes['--destino'])
} catch (e) {
  if (e instanceof ErroDaCopia) falhar(e.message)
  // Erro inesperado: só a mensagem limpa, nunca a pilha nem a causa (podem carregar endereço ou chave).
  falhar(`Falha inesperada: ${e?.message ?? 'erro desconhecido'}`)
}
