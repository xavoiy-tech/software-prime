// Aba Financeiro › Clientes (a receber) (T-87 C). Só leitura e navegação: nenhuma janela de pagamento é confirmada.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

const FILTROS = ['Antecipados', 'A faturar', 'A receber', 'Vencidos', 'Pagos']

for (const perfil of ['coordenacao', 'financeiro']) {
  test(`${perfil} vê os quatro indicadores e percorre os cinco filtros`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`, SENHA)
    await page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Financeiro', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Clientes (a receber)' })).toBeVisible()
    const indicadores = page.getByLabel('Indicadores do financeiro dos clientes')
    for (const titulo of ['Antecipado pendente', 'A faturar', 'A receber', 'Vencido'])
      await expect(indicadores.getByText(titulo, { exact: true })).toBeVisible()
    for (const filtro of FILTROS) {
      const botao = page.getByRole('button', { name: filtro, exact: true })
      await botao.click()
      await expect(botao).toHaveAttribute('aria-pressed', 'true')
    }
    // "Pagos" é o último filtro: uma tabela ou a frase de lista vazia.
    await expect(page.locator('table.tabela').or(page.getByText('Nenhum job quitado ainda.'))).toBeVisible()
  })
}

test('comercial não vê a aba Financeiro e volta à Visão Geral no endereço dela', async ({ page }) => {
  await entrar(page, 'rls.comercial', SENHA)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true })).toHaveCount(0)
  await page.goto('/financeiro')
  await expect(page.getByRole('heading', { name: 'Visão Geral', exact: true })).toBeVisible()
})

test('o Arquivo mostra a coluna Financeiro e a frase da lista', async ({ page }) => {
  await entrar(page, 'rls.coordenacao', SENHA)
  await page.getByRole('navigation').getByRole('link', { name: 'Arquivo', exact: true }).click()
  await expect(
    page.getByText('Jobs liberados ao cliente e já faturados, pagos, sem emissão ou sem cobrança.'),
  ).toBeVisible()
  // Sem job concluído na homologação a tabela não existe: só a frase de lista vazia.
  await expect(
    page.getByRole('columnheader', { name: 'Financeiro' }).or(page.getByText('Nenhum job concluído ainda.')),
  ).toBeVisible()
})
