// Fluxos principais que já existem: login, tela Acessos (só coordenação) e acesso sem login.
// Usa os logins de teste rls.* da homologação. Só leitura e navegação: nada é criado nem alterado.
import { expect, test } from '@playwright/test'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

// "Sair" no sistema encerra TODAS as sessões do usuário. Os logins rls.* são compartilhados com o teste de permissões
// e com outras execuções do CI ao mesmo tempo (T-114): aqui o "Sair" encerra só a sessão deste navegador.
test.beforeEach(async ({ page }) => {
  await page.route('**/auth/v1/logout*', (route) => {
    const url = new URL(route.request().url())
    url.searchParams.set('scope', 'local')
    return route.continue({ url: url.href })
  })
})

async function entrar(page, usuario, senha) {
  await page.goto('/')
  await page.getByLabel('Usuário').fill(usuario)
  await page.getByLabel('Senha').fill(senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
}

test('sem login, qualquer endereço mostra a tela de entrada', async ({ page }) => {
  for (const rota of ['/', '/acessos', '/clientes']) {
    await page.goto(rota)
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Acessos' })).toHaveCount(0)
  }
})

test('senha errada não entra e mostra o aviso', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', `${SENHA}-errada`)
  await expect(page.getByText('Usuário ou senha incorretos.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0)
})

test('coordenação entra, vê a lista de logins na tela Acessos e sai', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  await page.getByRole('link', { name: 'Acessos' }).click()
  await expect(page.getByRole('heading', { name: 'Acessos' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'rls.coordenacao', exact: true })).toBeVisible()
  const saida = page.waitForResponse((r) => r.url().includes('/auth/v1/logout') && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Sair' }).click()
  expect((await saida).url()).toContain('scope=local') // sem isto, derrubaria as outras execuções
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
})

for (const perfil of ['comercial', 'financeiro', 'executor']) {
  test(`${perfil} entra, não vê o link Acessos e não abre a tela por endereço`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`, SENHA)
    await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Acessos' })).toHaveCount(0)
    await page.goto('/acessos')
    await expect(page.getByText('Página não encontrada')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Acessos' })).toHaveCount(0)
  })
}

test('executor entra em "Meus serviços" e não vê as outras abas', async ({ page }) => {
  // Enquanto a marca não chega os números ficam escondidos: sem esperar a leitura, a ausência passaria sempre.
  const leituraDaMarca = page.waitForResponse(
    (r) => r.url().includes('ve_indicadores_de_carga') && r.request().method() === 'GET',
  )
  await entrar(page, 'rls.executor', SENHA)
  await expect(page.getByRole('heading', { name: 'Meus serviços' })).toBeVisible()
  // rls.executor tem a função Preparador: a marca vem falsa do banco.
  const marca = await leituraDaMarca
  expect(marca.status()).toBe(200)
  expect(await marca.json()).toEqual({ funcoes: { ve_indicadores_de_carga: false } })
  // O login rls.executor nunca tem serviço (os dados de teste são de outras pessoas).
  await expect(page.getByText('Nenhum serviço atribuído.')).toBeVisible()
  await expect(page.getByText('Esta semana', { exact: true })).toHaveCount(0)
  for (const aba of ['Jobs', 'Orçamentos', 'Visão Geral']) {
    await expect(page.getByRole('link', { name: aba })).toHaveCount(0)
  }
  await page.goto('/jobs')
  await expect(page.getByRole('heading', { name: 'Meus serviços' })).toBeVisible()
})

test('coordenação vê o resumo da equipe e os processos sem executor na aba Executores', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  await page.goto('/executores')
  await expect(page.getByRole('heading', { name: 'Executores Internos' })).toBeVisible()
  await expect(page.getByLabel('Ver trabalho de')).toHaveValue('')
  await expect(page.getByRole('heading', { name: 'Resumo da equipe interna' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Processos sem executor \(\d+\)$/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Cadastro da equipe interna' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Processos abertos' })).toBeVisible()
})

test('login desativado não consegue usar o sistema', async ({ page }) => {
  await entrar(page, 'rls.inativo', SENHA)
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Acessos' })).toHaveCount(0)
})
