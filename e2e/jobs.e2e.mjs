// Janela do job (T-70): a coordenação abre a janela de alocação; o comercial continua no resumo.
// Usa os logins de teste rls.* do banco descartável do CI. Só abre e fecha: nada é salvo.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'
import { sessaoDe } from './sessoes.mjs'

// T-172: a tela vinha vazia por erro na leitura e o teste pulava como se não houvesse jobs. Quem decide é o banco.
async function haJobEmAndamento(page, usuario) {
  const sessao = await sessaoDe(usuario.replace(/^rls\./, ''))
  const resposta = await page.request.get(
    `${process.env.VITE_SUPABASE_URL}/rest/v1/jobs?select=standby_periodos(fim)` +
      '&aprovacao_desfeita_em=is.null&liberado_em=is.null&cancelado_em=is.null',
    { headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${sessao.access_token}` } },
  )
  expect(resposta.status()).toBe(200)
  // Job em stand by não aparece em "Em andamento".
  return (await resposta.json()).some((j) => !j.standby_periodos.some((p) => p.fim === null))
}

async function abrirPrimeiroJob(page, usuario) {
  await entrar(page, usuario)
  // Só a aba do menu: os números da Visão Geral também são links cujo nome começa com "Jobs".
  await page.getByRole('navigation').getByRole('link', { name: 'Jobs', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Jobs', exact: true })).toBeVisible()
  const linha = page.locator('table tbody tr').first()
  const vazio = page.locator('p.vazio')
  if (await haJobEmAndamento(page, usuario)) {
    await expect(linha, 'há job em aberto no banco, mas a tela Jobs não o mostra').toBeVisible()
  } else {
    await expect(linha.or(vazio)).toBeVisible()
    // Sem job em andamento: o banco descartável não tem jobs de teste (`npm run dados-teste`).
    test.skip(await vazio.isVisible(), 'Sem jobs de teste no banco descartável.')
  }
  await linha.click()
  const janela = page.locator('dialog[open]')
  await expect(janela).toBeVisible()
  return janela
}

test('coordenação abre a janela do job com status e etapas, e fecha sem salvar', async ({ page }) => {
  const janela = await abrirPrimeiroJob(page, 'rls.coordenacao')
  await expect(janela.locator('.aloc-status')).toBeVisible()
  await expect(janela.locator('.aloc-item').first()).toBeVisible()
  await expect(janela.getByRole('button', { name: 'Salvar' })).toBeVisible()
  await janela.getByRole('button', { name: 'Fechar' }).first().click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('comercial abre o resumo do job, sem a alocação', async ({ page }) => {
  const janela = await abrirPrimeiroJob(page, 'rls.comercial')
  await expect(janela.locator('.ficha-campos').first()).toBeVisible()
  await expect(janela.locator('.aloc-status')).toHaveCount(0)
  await expect(janela.getByRole('button', { name: 'Salvar' })).toHaveCount(0)
})
