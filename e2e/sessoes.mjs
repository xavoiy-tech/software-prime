// Sessões de login dos testes de tela (T-144).
// Antes, cada teste digitava usuário e senha: dezenas de logins por execução, cada um com uma sessão que ficava
// aberta na homologação. Agora cada perfil entra UMA vez no começo (global-setup.mjs), a sessão fica num arquivo
// temporário e cada teste só a entrega ao navegador. No fim (global-teardown.mjs) as sessões são encerradas.
// Só o banco descartável do CI (T-187): o ambiente passa pela trava antes de qualquer conexão. Nunca imprime senha nem token.

import { appendFileSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { conferirAmbiente } from '../scripts/rls/ambiente.mjs'
import { criarFabrica } from '../scripts/rls/clientes.mjs'
import {
  chaveDeArmazenamento,
  criarContadorLogins,
  encerrarSessao,
  precisaRenovar,
  publicarResumo,
  resumoDeLogins,
  tentarEntrar,
} from '../scripts/rls/sessoes.mjs'

/** Perfis que os testes de tela usam (o `inativo` entra pela tela, de propósito, para provar a recusa). */
export const PERFIS_TELA = ['coordenacao', 'comercial', 'financeiro', 'executor']

const VARIAVEL = 'E2E_SESSOES'
const EVENTOS = 'logins.log'

const pasta = () => {
  const dir = process.env[VARIAVEL]
  if (!dir) throw new Error('As sessões de teste não foram abertas (o global-setup do Playwright não rodou).')
  return dir
}

/** Anota um login feito por qualquer processo (setup, teste ou renovação); o teardown soma tudo. */
export function registrarLogin(origem) {
  appendFileSync(join(pasta(), EVENTOS), `${origem}\n`)
}

function ambienteOuErro() {
  const ambiente = conferirAmbiente(process.env)
  if (!ambiente.ok) throw new Error(ambiente.motivo)
  return ambiente.valores
}

async function entrarComo(perfil, origem) {
  const valores = ambienteOuErro()
  const fabrica = criarFabrica(valores)
  // Uma segunda tentativa só se a homologação não respondeu a tempo (ou deu erro 5xx); senha errada não repete.
  const e = await tentarEntrar(() => {
    registrarLogin(origem)
    return fabrica.entrar(perfil, origem)
  })
  if (e.erro) throw new Error(`O login de teste rls.${perfil} não entrou (${e.erro}).`)
  // A sessão inteira (como o navegador a guarda). Não fica no relatório: só no arquivo temporário.
  const { data } = await e.cliente.auth.getSession()
  return data.session
}

const arquivoDe = (perfil) => join(pasta(), `${perfil}.json`)

/** Global-setup: um login por perfil, um de cada vez (a homologação pode estar lenta). */
export async function abrirSessoes() {
  ambienteOuErro() // recusa produção e variável faltando antes de qualquer conexão
  const dir = mkdtempSync(join(tmpdir(), 'prime-e2e-'))
  process.env[VARIAVEL] = dir
  try {
    for (const perfil of PERFIS_TELA) {
      writeFileSync(arquivoDe(perfil), JSON.stringify(await entrarComo(perfil, 'inicio')))
    }
  } catch (erro) {
    await fecharSessoes() // o Playwright não roda o teardown quando o setup falha: não deixa sessão para trás
    throw erro
  }
}

/** Sessão do perfil para o teste. Se estiver perto de vencer, entra de novo (nunca deixa o navegador renovar). */
export async function sessaoDe(perfil) {
  if (!PERFIS_TELA.includes(perfil)) throw new Error(`Não há sessão de teste para "${perfil}".`)
  const sessao = JSON.parse(readFileSync(arquivoDe(perfil), 'utf8'))
  if (!precisaRenovar(sessao)) return sessao
  const nova = await entrarComo(perfil, 'renovacao')
  const valores = ambienteOuErro()
  await encerrarSessao({
    url: valores.VITE_SUPABASE_URL,
    chave: valores.VITE_SUPABASE_ANON_KEY,
    token: sessao.access_token,
  })
  writeFileSync(arquivoDe(perfil), JSON.stringify(nova))
  return nova
}

/** Onde o app guarda a sessão no navegador. */
export const chaveDaSessao = () => chaveDeArmazenamento(ambienteOuErro().VITE_SUPABASE_URL)

/**
 * Global-teardown: encerra as sessões que esta execução abriu (só elas, escopo local), diz quantos logins
 * foram feitos e apaga o arquivo temporário. Nunca falha a execução.
 */
export async function fecharSessoes() {
  const dir = process.env[VARIAVEL]
  if (!dir) return
  let encerradas = 0
  let falhas = 0
  let valores
  let arquivos = []
  try {
    valores = ambienteOuErro()
    arquivos = readdirSync(dir).filter((a) => a.endsWith('.json'))
  } catch {
    // sem ambiente ou sem a pasta: nada a encerrar, e isto não esconde o erro de quem chamou
  }
  for (const arquivo of arquivos) {
    try {
      const sessao = JSON.parse(readFileSync(join(dir, arquivo), 'utf8'))
      const ok = await encerrarSessao({
        url: valores.VITE_SUPABASE_URL,
        chave: valores.VITE_SUPABASE_ANON_KEY,
        token: sessao.access_token,
      })
      if (ok) encerradas++
      else falhas++
    } catch {
      falhas++
    }
  }
  const contador = criarContadorLogins()
  try {
    for (const origem of readFileSync(join(dir, EVENTOS), 'utf8').split('\n').filter(Boolean)) contador.registrar(origem)
  } catch {
    // sem registro: o resumo mostra 0
  }
  try {
    rmSync(dir, { recursive: true, force: true })
    publicarResumo(
      `testes de tela: ${resumoDeLogins({ porOrigem: contador.porOrigem(), encerradas, falhasAoEncerrar: falhas })}`,
    )
  } catch {
    // só limpeza e informação
  }
}
