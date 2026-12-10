// Filtro "A faturar" da aba Orçamentos e janela de emissão (T-86 C). Só leitura e navegação: a janela é aberta e a
// emissão é tentada SEM número, então o sistema recusa antes de ir ao banco e nada é gravado.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

for (const perfil of ['coordenacao', 'comercial', 'financeiro']) {
  test(`${perfil} abre "A faturar" e, se há job, a janela recusa a emissão sem número`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`, SENHA)
    await page.getByRole('navigation').getByRole('link', { name: 'Orçamentos', exact: true }).click()
    await page.getByRole('button', { name: /^A faturar/ }).click()
    await expect(page.getByRole('button', { name: /^A faturar/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Jobs liberados ao cliente (pessoa jurídica)', { exact: false })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Nota ou fatura por job' })).toBeVisible()
    const emitir = page.getByRole('button', { name: /^Emitir (nota|invoice)$/ }).first()
    const vazio = page.getByText('Nenhum job a faturar.')
    await expect(emitir.or(vazio)).toBeVisible()
    if (await vazio.isVisible()) return
    await emitir.click()
    const janela = page.getByRole('dialog')
    await expect(janela.getByRole('heading', { name: /^Emitir (nota fiscal|invoice\/fatura)$/ })).toBeVisible()
    await janela.getByRole('button', { name: 'Registrar emissão' }).click()
    await expect(janela.getByText('Informe o número da nota/fatura')).toBeVisible()
  })
}

test('executor não tem a aba Orçamentos', async ({ page }) => {
  await entrar(page, 'rls.executor', SENHA)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Orçamentos', exact: true })).toHaveCount(0)
})
