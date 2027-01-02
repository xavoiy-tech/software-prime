// Exportar dados (T-103). Usa os logins de teste rls.* do banco descartável do CI.
// Única gravação: o registro do download (quem, quando, qual conjunto, quantas linhas), como em qualquer uso.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

for (const perfil of ['comercial', 'executor']) {
  test(`${perfil} não vê "Exportar dados" e o endereço o manda de volta ao início`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Exportar dados', exact: true })).toHaveCount(0)
    await page.goto('/exportar')
    const inicial = perfil === 'executor' ? 'Meus serviços' : 'Visão Geral'
    await expect(page.getByRole('heading', { name: inicial, exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Exportar dados', exact: true })).toHaveCount(0)
  })
}

test('financeiro baixa "A pagar" em CSV e não tem "Etapas e partes dos jobs"', async ({ page }) => {
  await entrar(page, 'rls.financeiro')
  await page.getByRole('navigation').getByRole('link', { name: 'Exportar dados', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Exportar dados', exact: true })).toBeVisible()
  await expect(page.getByText('Etapas e partes dos jobs', { exact: true })).toHaveCount(0)

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByRole('button', { name: 'Baixar A pagar aos fornecedores', exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^prime-a-pagar-\d{4}-\d{2}-\d{2}\.csv$/)
  const arquivo = await readFile(await download.path(), 'utf8')
  // UTF-8 com BOM, cabeçalho em português, separado por ponto e vírgula e fim de linha do Windows
  expect(arquivo.startsWith('\uFEFFJob;Cliente;Fornecedor;Valor;Adiantado;Moeda;Vencimento;Situação;Data do pagamento\r\n')).toBe(true)
  await expect(page.getByText(/A pagar aos fornecedores: \d+ linhas? baixadas?/)).toBeVisible()
})

test('coordenação vê todas as planilhas, inclusive "Etapas e partes dos jobs"', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  await page.getByRole('navigation').getByRole('link', { name: 'Exportar dados', exact: true }).click()
  await expect(page.getByText('Etapas e partes dos jobs', { exact: true })).toBeVisible()
})
