// "Ver como" (T-102): a coordenação vê o sistema como outra pessoa, sem gravar nada.
// Usa os logins de teste rls.* do banco descartável do CI. Só leitura e navegação: qualquer pedido de gravação que escapasse do
// bloqueio do sistema é abortado aqui antes de chegar ao banco, e contado (tem de ser zero).
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

const NOME = (perfil) => `Teste automático (não mexer): ${perfil}`
const EXECUTOR = NOME('Executor')
const COMERCIAL = NOME('Comercial')
const CLIENTES = /^Clientes\s*\d*$/
const MENU_COORDENACAO = [
  'Visão Geral',
  'Orçamentos',
  'Jobs',
  'Calendário',
  'Executores Internos',
  'Executores Externos',
  'Financeiro',
  'Arquivo',
  CLIENTES,
  'Exportar dados',
  'Configurações',
]
const MENU_COMERCIAL = ['Visão Geral', 'Orçamentos', 'Jobs', 'Calendário', 'Arquivo', CLIENTES]
const FUNCOES_DE_LEITURA = new Set([
  'meus_avisos',
  'fila_do_executor',
  'historico_do_executor',
  'job_do_executor',
  'orcamento_tem_job',
  'segundos_para_desfazer_conclusao',
])
const AVISO = 'Modo Ver como: nada é salvo.'

/** Rede de segurança: aborta e conta todo pedido de gravação ao Supabase (fora do login e das funções de leitura). */
async function barrarGravacoes(page) {
  const barrados = []
  await page.route(/\/(rest|storage|functions)\/v1\//, (rota) => {
    const pedido = rota.request()
    const metodo = pedido.method()
    const caminho = new URL(pedido.url()).pathname
    const rpc = /\/rest\/v1\/rpc\/([^/]+)$/.exec(caminho)?.[1]
    const leitura =
      (['GET', 'HEAD', 'OPTIONS'].includes(metodo) && !caminho.includes('/functions/v1/') && !rpc) ||
      (rpc !== undefined && FUNCOES_DE_LEITURA.has(rpc))
    if (leitura) return rota.continue()
    barrados.push(`${metodo} ${caminho}`)
    return rota.abort()
  })
  return barrados
}

const seletor = (page) => page.getByLabel('Ver o sistema como')
const faixa = (page) => page.locator('.faixa-ver-como')

test('coordenação vê como o executor e o comercial, nada é gravado, e volta a ser ela', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  const barrados = await barrarGravacoes(page)

  // A lista: pessoas com acesso, sem ela mesma e sem o login desativado.
  await expect(seletor(page).locator('option', { hasText: EXECUTOR })).toHaveCount(1)
  await expect(seletor(page).locator('option', { hasText: COMERCIAL })).toHaveCount(1)
  await expect(seletor(page).locator('option', { hasText: NOME('Coordenação') })).toHaveCount(0)
  await expect(seletor(page).locator('option', { hasText: NOME('Coordenação desativada') })).toHaveCount(0)

  await expect(page.getByRole('button', { name: 'Trocar minha senha' })).toBeVisible()

  // Executor: faixa, menu só "Meus serviços", abre nos serviços dele.
  await seletor(page).selectOption({ label: EXECUTOR })
  await expect(faixa(page)).toContainText(`Você está vendo o sistema como ${EXECUTOR}. Nada é salvo neste modo.`)
  await expect(page.locator('nav.abas a')).toHaveText(['Meus serviços'])
  await expect(page.getByRole('heading', { name: 'Meus serviços', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Acessos' })).toHaveCount(0)
  // Trocar a senha é só da própria pessoa: no "Ver como" o item some (T-152 C4).
  await expect(page.getByRole('button', { name: 'Trocar minha senha' })).toHaveCount(0)

  // Sino da pessoa vista: sem marcar como lido.
  await page.getByRole('button', { name: /^Avisos/ }).click()
  const janela = page.locator('dialog[open]')
  await expect(janela).toBeVisible()
  await expect(janela.getByRole('button', { name: 'Marcar todos como lidos' })).toHaveCount(0)
  await expect(janela.getByRole('button', { name: 'Marcar como lido' })).toHaveCount(0)
  await janela.getByRole('button', { name: 'Fechar' }).first().click()

  // Comercial: menu dele, sem Acessos, abre na Visão Geral.
  await seletor(page).selectOption({ label: COMERCIAL })
  await expect(faixa(page)).toContainText(COMERCIAL)
  await expect(page.locator('nav.abas a')).toHaveText(MENU_COMERCIAL)
  await expect(page.getByRole('heading', { name: 'Visão Geral', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Acessos' })).toHaveCount(0)

  // Tentativa de gravar: "Fiz hoje" num cliente (se o banco de teste tiver algum).
  await page.getByRole('navigation').getByRole('link', { name: CLIENTES }).click()
  await expect(page.getByRole('heading', { name: 'Clientes', exact: true })).toBeVisible()
  const fizHoje = page.getByRole('button', { name: 'Fiz hoje' })
  if ((await fizHoje.count()) > 0) {
    await fizHoje.first().click()
    await expect(page.getByText(AVISO, { exact: true })).toBeVisible()
  }

  // Voltar a ser eu.
  await faixa(page).getByRole('button', { name: 'Voltar a ser eu' }).click()
  await expect(faixa(page)).toHaveCount(0)
  await expect(page.locator('nav.abas a')).toHaveText(MENU_COORDENACAO)
  await expect(page.getByRole('link', { name: 'Acessos' })).toBeVisible()

  expect(barrados, 'pedidos de gravação que chegaram à rede').toEqual([])
})

test('recarregar a página encerra o Ver como', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  const barrados = await barrarGravacoes(page)
  await seletor(page).selectOption({ label: EXECUTOR })
  await expect(faixa(page)).toBeVisible()
  await page.reload()
  await expect(page.locator('nav.abas a')).toHaveText(MENU_COORDENACAO)
  await expect(faixa(page)).toHaveCount(0)
  expect(barrados).toEqual([])
})

for (const perfil of ['comercial', 'financeiro', 'executor']) {
  test(`${perfil} não tem o seletor "Ver como"`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await expect(page.locator('nav.abas a').first()).toBeVisible()
    await expect(seletor(page)).toHaveCount(0)
  })
}
