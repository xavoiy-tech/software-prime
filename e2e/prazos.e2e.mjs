// Prazos do job (T-74 C): quem vê o bloco "Prazos" e quais botões aparecem. Só leitura: nenhum botão é clicado, nada é
// gravado. Usa os logins de teste rls.* do banco descartável do CI. Os localizadores ficam dentro da janela aberta e da região
// "Prazos", porque o mesmo texto aparece em outros blocos (stand by) e o Playwright recusa localizador ambíguo.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

async function abrirPrimeiroJob(page, usuario) {
  await entrar(page, usuario)
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible()
  const linha = page.locator('table tbody tr').first()
  const vazio = page.locator('p.vazio')
  await expect(linha.or(vazio)).toBeVisible()
  test.skip(await vazio.isVisible(), 'Sem jobs de teste no banco descartável.')
  await linha.click()
  const janela = page.locator('dialog[open]')
  await expect(janela).toBeVisible()
  return janela
}

test('coordenação vê o bloco de prazos, sem alterar o prazo ao cliente direto', async ({ page }) => {
  const janela = await abrirPrimeiroJob(page, 'rls.coordenacao')
  const prazos = janela.getByRole('region', { name: 'Prazos', exact: true })
  await expect(prazos).toBeVisible()
  await expect(prazos.getByRole('button', { name: 'Alterar prazo ao cliente', exact: true })).toHaveCount(0)
  // T-161: a coordenação pede a mudança do prazo de entrega (o comercial autoriza), nunca a altera direto.
  await expect(prazos.getByRole('button', { name: 'Alterar prazo de entrega', exact: true })).toHaveCount(0)
  await expect(prazos.getByRole('button', { name: 'Autorizar', exact: true })).toHaveCount(0)
})

test('comercial vê o bloco de prazos, sem pedir a mudança nem cancelar pedido', async ({ page }) => {
  const janela = await abrirPrimeiroJob(page, 'rls.comercial')
  const prazos = janela.getByRole('region', { name: 'Prazos', exact: true })
  await expect(prazos).toBeVisible()
  await expect(prazos.getByRole('button', { name: 'Pedir mudança do prazo ao cliente', exact: true })).toHaveCount(0)
  await expect(prazos.getByRole('button', { name: 'Pedir mudança do prazo de entrega', exact: true })).toHaveCount(0)
  await expect(prazos.getByRole('button', { name: 'Cancelar pedido', exact: true })).toHaveCount(0)
})
