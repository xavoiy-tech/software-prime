// Aba Financeiro › Clientes (a receber) (T-87 C). Só leitura e navegação: nenhuma janela de pagamento é confirmada.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste da homologação).')
})

const FILTROS_A_PAGAR = ['A pagar', 'Pagos', 'Custo por job']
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
    // A aba tem duas seções com filtros de mesmo nome ("Pagos"): cada uma é procurada no seu grupo.
    const filtrosDosClientes = page.getByRole('group', { name: 'Mostrar', exact: true })
    for (const filtro of FILTROS) {
      const botao = filtrosDosClientes.getByRole('button', { name: filtro, exact: true })
      await botao.click()
      await expect(botao).toHaveAttribute('aria-pressed', 'true')
    }
    // "Pagos" é o último filtro: uma tabela ou a frase de lista vazia.
    await expect(page.locator('table.tabela').or(page.getByText('Nenhum job quitado ainda.'))).toBeVisible()
  })

  test(`${perfil} abre "Custos e fornecedores (a pagar)" com os três indicadores e os três filtros`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`, SENHA)
    await page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Custos e fornecedores (a pagar)' })).toBeVisible()
    // Lê todos os jobs em produção e os liberados no último ano: dá mais tempo.
    const indicadores = page.getByLabel('Indicadores das contas a pagar')
    for (const titulo of ['A pagar (concluído)', 'Vencido', 'Previsto (em produção)'])
      await expect(indicadores.getByText(titulo, { exact: true })).toBeVisible({ timeout: 30_000 })
    const filtros = page.getByRole('group', { name: 'Mostrar custos e fornecedores' })
    for (const filtro of FILTROS_A_PAGAR) {
      const botao = filtros.getByRole('button', { name: filtro, exact: true })
      await botao.click()
      await expect(botao).toHaveAttribute('aria-pressed', 'true')
    }
    // "Custo por job" é o último filtro: uma tabela ou a frase de lista vazia.
    await expect(page.locator('table.tabela').or(page.getByText('Nenhum job ainda.'))).toBeVisible()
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
