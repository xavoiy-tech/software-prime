// Aba Arquivo (T-100): quem vê, as duas listas e o "Reabrir" por perfil.
// Usa os logins de teste rls.* da homologação. Só leitura e navegação: nada é reaberto nem salvo.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

/** Abre a aba pelo menu e passa pelas duas listas; devolve quantas linhas há nos orçamentos arquivados. */
async function abrirArquivo(page, usuario) {
  await entrar(page, usuario, SENHA)
  // Só a aba do menu, pelo nome exato: outros links da tela podem ter nomes parecidos.
  await page.getByRole('navigation').getByRole('link', { name: 'Arquivo', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Arquivo', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Jobs concluídos/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Buscar job, orçamento, cliente ou serviço')).toBeVisible()
  // As duas leituras passaram: com falha, a tela mostraria o aviso no lugar das listas.
  const linhas = page.locator('main table tbody tr')
  await expect(linhas.first().or(page.getByText('Nenhum job concluído ainda.'))).toBeVisible()
  await page.getByRole('button', { name: /^Orçamentos arquivados/ }).click()
  await expect(page.getByRole('button', { name: /^Orçamentos arquivados/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(linhas.first().or(page.getByText('Nenhum orçamento arquivado.'))).toBeVisible()
  return linhas.count()
}

for (const perfil of ['coordenacao', 'comercial']) {
  test(`${perfil} vê o Arquivo e pode reabrir os orçamentos arquivados`, async ({ page }) => {
    const total = await abrirArquivo(page, `rls.${perfil}`)
    await expect(page.getByRole('button', { name: /^Reabrir / })).toHaveCount(total)
  })
}

test('financeiro vê o Arquivo, sem o botão "Reabrir"', async ({ page }) => {
  await abrirArquivo(page, 'rls.financeiro')
  await expect(page.getByRole('button', { name: /^Reabrir/ })).toHaveCount(0)
})

test('executor não tem a aba e, pelo endereço, volta a "Meus serviços"', async ({ page }) => {
  await entrar(page, 'rls.executor', SENHA)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Arquivo', exact: true })).toHaveCount(0)
  await page.goto('/arquivo')
  await expect(page.getByRole('heading', { name: 'Meus serviços' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Arquivo', exact: true })).toHaveCount(0)
})
