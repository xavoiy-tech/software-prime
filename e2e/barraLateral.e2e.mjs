// Barra lateral do menu (T-134): recolher e expandir, preferência por pessoa, teclado e celular.
// Usa os logins de teste rls.* da homologação. Só leitura e navegação: nada é criado nem alterado.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

// "Sair" no sistema encerra TODAS as sessões do usuário. Os logins rls.* são compartilhados com os outros testes de
// tela, com o teste de permissões e com outras execuções do CI (T-114): aqui o "Sair" encerra só este navegador.
test.beforeEach(async ({ page }) => {
  await page.route('**/auth/v1/logout*', (route) => {
    const url = new URL(route.request().url())
    url.searchParams.set('scope', 'local')
    return route.continue({ url: url.href })
  })
})

const botaoRecolher = (page) => page.getByRole('button', { name: 'Menu lateral' })
const barra = (page) => page.locator('aside.barra')

async function largura(page) {
  const caixa = await barra(page).boundingBox()
  return caixa?.width ?? 0
}

async function sair(page) {
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
}

test('a barra começa expandida, recolhe só com ícones e a escolha sobrevive ao recarregar', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await expect(barra(page)).toBeVisible()
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'true')
  expect(await largura(page)).toBeGreaterThan(200)
  // Não existe mais menu no alto
  await expect(page.locator('header.topo')).toHaveCount(0)

  await botaoRecolher(page).click()
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'false')
  // A largura anima por uma fração de segundo
  await expect.poll(() => largura(page)).toBeLessThan(100)
  // Recolhida, o nome do item continua acessível e a dica aparece ao passar o mouse
  const jobs = page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true })
  await expect(jobs).toBeVisible()
  await expect(jobs).toHaveAttribute('title', 'Jobs')
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Avisos/ })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'false')

  await botaoRecolher(page).click()
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('Ver o sistema como')).toBeVisible()
})

test('a escolha é separada por pessoa no mesmo navegador', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await botaoRecolher(page).click()
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'false')
  await sair(page)

  // Outra pessoa começa expandida, e a escolha dela não muda a da coordenação
  await entrar(page, 'rls.comercial', SENHA)
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'true')
  await sair(page)

  await entrar(page, 'rls.coordenacao', SENHA)
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'false')
})

test('só a coordenação vê Acessos, e o item da tela aberta aparece marcado', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await expect(page.getByRole('link', { name: 'Acessos' })).toBeVisible()
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Visão Geral' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await sair(page)

  await entrar(page, 'rls.comercial', SENHA)
  await expect(page.getByRole('link', { name: 'Acessos' })).toHaveCount(0)
})

test('teclado: "Ir para o conteúdo", botão de recolher e foco visível', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()

  await page.keyboard.press('Tab')
  const pular = page.getByRole('link', { name: 'Ir para o conteúdo' })
  await expect(pular).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#conteudo')).toBeFocused()

  await botaoRecolher(page).focus()
  await page.keyboard.press('Enter')
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Enter')
  await expect(botaoRecolher(page)).toHaveAttribute('aria-expanded', 'true')

  // Os itens do menu são alcançados por Tab
  await page.keyboard.press('Tab')
  await expect(page.locator('nav.abas a').first()).toBeFocused()
})

test.describe('celular', () => {
  test('a barra fica escondida, abre por cima, fecha ao escolher, ao tocar fora e com Esc', async ({ page }) => {
    await entrar(page, 'rls.coordenacao', SENHA)
    await page.setViewportSize({ width: 390, height: 800 })

    const abrir = page.getByRole('button', { name: 'Abrir menu' })
    await expect(abrir).toBeVisible()
    await expect(barra(page)).toHaveCount(0)
    // O sino fica na faixa de cima, um só
    await expect(page.getByRole('button', { name: /^Avisos/ })).toHaveCount(1)

    // Abre e o foco vai para dentro da barra
    await abrir.click()
    await expect(barra(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Fechar menu' })).toBeFocused()
    // Com o menu aberto, o Tab não sai para a tela de trás
    await expect(page.locator('.casca-coluna')).toHaveAttribute('inert', '')

    // Escolher um item fecha, e o foco volta ao botão de menu
    await page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible()
    await expect(barra(page)).toHaveCount(0)
    await expect(abrir).toBeFocused()

    // Esc fecha
    await abrir.click()
    await expect(barra(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(barra(page)).toHaveCount(0)
    await expect(abrir).toBeFocused()

    // Tocar fora fecha
    await abrir.click()
    await expect(barra(page)).toBeVisible()
    await page.mouse.click(370, 400)
    await expect(barra(page)).toHaveCount(0)

    // Sair continua ao alcance dentro da barra
    await abrir.click()
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Acessos' })).toBeVisible()
  })
})
