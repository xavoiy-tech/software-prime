// Entrada no sistema, igual para todos os testes de tela (T-132).
// T-144: `entrar` não digita senha. Entrega ao navegador a sessão que o perfil abriu uma única vez no começo da
// execução (global-setup.mjs), então a homologação recebe 4 logins por execução em vez de um por teste. A tela de
// entrada de verdade continua coberta por `enviarLogin` (senha errada, login desativado).
// A espera é maior, mas uma recusa do login falha na hora e a falha diz o que o servidor respondeu.
import { expect } from '@playwright/test'
import { chaveDaSessao, registrarLogin, sessaoDe } from './sessoes.mjs'

/** Quanto esperar a homologação responder; o playwright.config.mjs usa o mesmo valor em todas as conferências. */
export const ESPERA = 30_000

// Página em branco do mesmo endereço do sistema: o navegador só guarda a sessão de um endereço estando nele.
const PAGINA_EM_BRANCO = '/sessao-de-teste.html'

/**
 * "Sair" no sistema encerraria a sessão no servidor, e ela é compartilhada pelos testes seguintes da mesma execução
 * (e por outras execuções, T-114). O navegador sai do mesmo jeito, mas o pedido de saída não chega ao servidor.
 */
export async function protegerSessaoCompartilhada(page) {
  await page.route('**/auth/v1/logout*', (route) => route.fulfill({ status: 204, body: '' }))
}

/** Para quem entra pela tela e não usa a sessão compartilhada: o "Sair" vale só para esta sessão (escopo local, T-114). */
export async function sairSoDestaSessao(page) {
  await page.unroute('**/auth/v1/logout*')
  await page.route('**/auth/v1/logout*', (route) => {
    const url = new URL(route.request().url())
    url.searchParams.set('scope', 'local')
    return route.continue({ url: url.href })
  })
}

/** Só preenche e envia a tela de entrada. Para quem espera ser recusado. */
export async function enviarLogin(page, usuario, senha) {
  registrarLogin('tela')
  await page.goto('/')
  await page.getByLabel('Usuário').fill(usuario)
  await page.getByLabel('Senha').fill(senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
}

/**
 * Quem entrou pela tela (enviarLogin) e ficou com sessão aberta a encerra no fim do teste, só a dela.
 * Sem sessão guardada no navegador, não faz nada.
 */
export async function encerrarSessaoDaPagina(page) {
  const chave = chaveDaSessao()
  const guardada = await page.evaluate((k) => localStorage.getItem(k), chave).catch(() => null)
  if (!guardada) return
  const token = JSON.parse(guardada)?.access_token
  if (!token) return
  await page.request
    .post(`${process.env.VITE_SUPABASE_URL}/auth/v1/logout?scope=local`, {
      headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    })
    .catch(() => null)
}

/** Entra e só volta com o sistema aberto. `senha` não é mais usada: a sessão vem do começo da execução. */
export async function entrar(page, usuario, _senha) {
  const perfil = usuario.replace(/^rls\./, '')
  const sessao = await sessaoDe(perfil)
  await page.route(`**${PAGINA_EM_BRANCO}`, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>teste</title>' }),
  )
  await page.goto(PAGINA_EM_BRANCO)
  await page.evaluate(([chave, valor]) => localStorage.setItem(chave, valor), [chaveDaSessao(), JSON.stringify(sessao)])

  // Só o número da resposta: o pedido leva credenciais e não pode aparecer no relatório.
  let resposta = 'sem resposta'
  const anotar = (r) => {
    if (r.url().includes('/auth/v1/')) resposta = `${new URL(r.url()).pathname.split('/').pop()} ${r.status()}`
  }
  page.on('response', anotar)
  await page.goto('/')

  const sair = page.getByRole('button', { name: 'Sair' })
  // Só aparece quando o banco respondeu que não há acesso (T-133): encerra a espera na hora.
  const inativo = page.getByText('Seu acesso não está ativo.')
  try {
    await expect(sair.or(inativo)).toBeVisible({ timeout: ESPERA })
  } catch (erro) {
    const semConexao = await page.getByText('Falha de conexão.').isVisible()
    const tela = semConexao ? 'em "Falha de conexão"' : 'sem abrir o sistema (a sessão de teste pode ter sido encerrada)'
    throw new Error(`${usuario} não entrou em ${ESPERA / 1000} s (última resposta do login: ${resposta}; ficou ${tela}).`, {
      cause: erro,
    })
  } finally {
    page.off('response', anotar)
  }
  if (await inativo.isVisible()) throw new Error(`${usuario} entrou, mas apareceu "Seu acesso não está ativo".`)
}
