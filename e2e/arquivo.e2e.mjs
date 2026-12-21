// Aba Arquivo (T-100): quem vê, as duas listas e o "Reabrir" por perfil.
// Usa os logins de teste rls.* do banco descartável do CI. Só leitura e navegação: nada é reaberto nem salvo.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

/** Abre a aba pelo menu e passa pelas duas listas; devolve quantas linhas há nos orçamentos arquivados. */
async function abrirArquivo(page, usuario) {
  await entrar(page, usuario)
  // Só a aba do menu, pelo nome exato: outros links da tela podem ter nomes parecidos.
  await page.getByRole('navigation').getByRole('link', { name: 'Arquivo', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Arquivo', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Jobs concluídos/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Buscar job, orçamento, cliente ou serviço')).toBeVisible()
  // As duas leituras passaram: com falha, a tela mostraria o aviso no lugar das listas. A tela abre no período de
  // 12 meses, então a lista vazia diz "neste período"; sem período, sem essas palavras. O banco descartável do CI não
  // tem orçamento arquivado (a homologação antiga tinha os que os testes de concorrência deixavam).
  const linhas = page.locator('main table tbody tr')
  await expect(linhas.first().or(page.getByText(/^Nenhum job concluído (ainda|neste período)\.$/))).toBeVisible()
  await page.getByRole('button', { name: /^Orçamentos arquivados/ }).click()
  await expect(page.getByRole('button', { name: /^Orçamentos arquivados/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(linhas.first().or(page.getByText(/^Nenhum orçamento arquivado( neste período)?\.$/))).toBeVisible()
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
  await entrar(page, 'rls.executor')
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Arquivo', exact: true })).toHaveCount(0)
  await page.goto('/arquivo')
  await expect(page.getByRole('heading', { name: 'Meus serviços' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Arquivo', exact: true })).toHaveCount(0)
})
