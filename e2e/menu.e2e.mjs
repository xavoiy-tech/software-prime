// Menu por perfil e página inicial (T-101).
// Usa os logins de teste rls.* do banco descartável do CI. Só leitura e navegação: nada é criado nem alterado.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

// A aba Clientes pode ter o número de follow-ups vencidos junto do nome.
const CLIENTES = /^Clientes\s*\d*$/

const MENU = {
  coordenacao: [
    'Visão Geral',
    'Orçamentos',
    'Jobs',
    'Calendário',
    'Executores Internos',
    'Executores Externos',
    'Financeiro',
    'Arquivo',
    CLIENTES,
    'Exportar dados',
    'Configurações',
  ],
  comercial: ['Visão Geral', 'Orçamentos', 'Jobs', 'Calendário', 'Arquivo', CLIENTES],
  financeiro: ['Visão Geral', 'Orçamentos', 'Jobs', 'Executores Externos', 'Financeiro', 'Arquivo', CLIENTES, 'Exportar dados'],
  executor: ['Meus serviços'],
}

for (const [perfil, abas] of Object.entries(MENU)) {
  test(`${perfil} vê só as suas abas e entra na sua página inicial`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await expect(page.locator('nav.abas a')).toHaveText(abas)
    const inicial = perfil === 'executor' ? 'Meus serviços' : 'Visão Geral'
    await expect(page.getByRole('heading', { name: inicial, exact: true })).toBeVisible()
    // A aba Financeiro é só da coordenação e do financeiro: os demais voltam ao início.
    await page.goto('/financeiro')
    const naAba = perfil === 'coordenacao' || perfil === 'financeiro'
    await expect(page.getByRole('heading', { name: naAba ? 'Financeiro' : inicial, exact: true })).toBeVisible()
  })
}

for (const perfil of ['comercial', 'financeiro']) {
  test(`${perfil} no endereço dos executores internos volta à Visão Geral`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await page.goto('/executores')
    await expect(page.getByRole('heading', { name: 'Visão Geral', exact: true })).toBeVisible()
    await expect(page).toHaveURL(/\/$/)
  })
}
