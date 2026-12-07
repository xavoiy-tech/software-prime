// Janela do job (T-70): a coordenação abre a janela de alocação; o comercial continua no resumo.
// Usa os logins de teste rls.* da homologação. Só abre e fecha: nada é salvo.
import { expect, test } from '@playwright/test'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

async function abrirPrimeiroJob(page, usuario) {
  await page.goto('/')
  await page.getByLabel('Usuário').fill(usuario)
  await page.getByLabel('Senha').fill(SENHA)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
  await page.getByRole('link', { name: 'Jobs' }).click()
  await expect(page.getByRole('heading', { name: 'Jobs' })).toBeVisible()
  const linha = page.locator('table tbody tr').first()
  const vazio = page.locator('p.vazio')
  await expect(linha.or(vazio)).toBeVisible()
  // Lista vazia: a homologação ainda não tem jobs de teste (`npm run dados-teste`).
  test.skip(await vazio.isVisible(), 'Sem jobs de teste na homologação.')
  await linha.click()
  const janela = page.locator('dialog[open]')
  await expect(janela).toBeVisible()
  return janela
}

test('coordenação abre a janela do job com status e etapas, e fecha sem salvar', async ({ page }) => {
  const janela = await abrirPrimeiroJob(page, 'rls.coordenacao')
  await expect(janela.getByText('O status muda sozinho conforme os executores concluem as etapas.')).toBeVisible()
  await expect(janela.locator('.aloc-item').first()).toBeVisible()
  await expect(janela.getByRole('button', { name: 'Salvar' })).toBeVisible()
  await janela.getByRole('button', { name: 'Fechar' }).first().click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('comercial abre o resumo do job, sem a alocação', async ({ page }) => {
  const janela = await abrirPrimeiroJob(page, 'rls.comercial')
  await expect(janela.locator('.ficha-campos').first()).toBeVisible()
  await expect(janela.getByText('O status muda sozinho conforme os executores concluem as etapas.')).toHaveCount(0)
  await expect(janela.getByRole('button', { name: 'Salvar' })).toHaveCount(0)
})
