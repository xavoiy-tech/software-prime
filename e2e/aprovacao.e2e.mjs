// Aprovação do orçamento (T-192): a janela "Job criado" fica na frente mesmo depois que o orçamento recarrega.
// E a opção escolhida leva para o job as duas etapas da versão dupla (T-196).
// Usa os logins de teste rls.* e os dados inventados do banco descartável do CI. São os únicos testes de tela que gravam:
// aprovam um orçamento "para aprovar" e cancelam a aprovação no fim (também quando falham, para a nova tentativa).
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'
import { sessaoDe } from './sessoes.mjs'

/** Orçamento de teste enviado, completo, sem opções e com prazo: aprova direto. */
const MARCADOR = 'teste:orc-ap1'
/** Duas opções; a 1ª é uma versão dupla certificada (alemão → português → inglês). */
const MARCADOR_DUAS_ETAPAS = 'teste:orc-ap8'

/** Chamadas ao banco com a sessão do perfil, para achar o orçamento e desfazer o que sobrar. */
async function bancoDe(page, perfil) {
  const sessao = await sessaoDe(perfil)
  const base = `${process.env.VITE_SUPABASE_URL}/rest/v1`
  const headers = { apikey: process.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${sessao.access_token}` }
  return {
    async ler(caminho) {
      const resposta = await page.request.get(`${base}/${caminho}`, { headers })
      expect(resposta.status()).toBe(200)
      return resposta.json()
    },
    async desfazerAprovacao(orcamentoId) {
      const jobs = await this.ler(`jobs?select=id&orcamento_id=eq.${orcamentoId}&aprovacao_desfeita_em=is.null`)
      for (const job of jobs) {
        const resposta = await page.request.post(`${base}/rpc/desfazer_aprovacao`, {
          headers,
          data: { p_job_id: job.id },
        })
        expect(resposta.ok()).toBe(true)
      }
    },
  }
}

test('a janela "Job criado" fica na frente depois de aprovar', async ({ page }) => {
  await entrar(page, 'rls.comercial')
  const banco = await bancoDe(page, 'comercial')
  const [orcamento] = await banco.ler(`orcamentos?select=id,numero&id_legado=eq.${MARCADOR}`)
  expect(orcamento, `falta o orçamento ${MARCADOR} nos dados de teste`).toBeTruthy()
  await banco.desfazerAprovacao(orcamento.id)

  // Leituras do orçamento ainda sem resposta: a janela só é conferida depois que a recarga termina. A resposta
  // demora um pouco de propósito, para a recarga acontecer depois de a aprovação responder, como na internet de verdade.
  let emVoo = 0
  await page.route(`**/rest/v1/orcamentos?*id=eq.${orcamento.id}*`, async (route) => {
    emVoo += 1
    await new Promise((ok) => setTimeout(ok, 1000))
    await route.continue()
  })
  const terminou = (r) => {
    if (r.url().includes('/rest/v1/orcamentos?') && r.url().includes(`id=eq.${orcamento.id}`)) emVoo -= 1
  }
  page.on('requestfinished', terminou)
  page.on('requestfailed', terminou)

  try {
    await page.goto('/orcamentos')
    await page.getByRole('button', { name: /^Aguardando aprovação/ }).click()
    await page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: String(orcamento.numero), exact: true }) })
      .click()
    await page.getByRole('button', { name: 'Aprovado', exact: true }).click()

    const jobCriado = page
      .locator('dialog[open]')
      .filter({ has: page.getByRole('heading', { name: /^Job \d+ criado$/ }) })
    await expect(jobCriado).toBeVisible()
    await expect.poll(() => emVoo).toBe(0)
    // Folga para a tela redesenhar com o que acabou de chegar.
    await page.waitForTimeout(1000)

    // Com outra janela por cima, o clique não chega ao botão e o teste falha aqui.
    const sim = jobCriado.getByRole('button', { name: 'Sim', exact: true })
    for (const n of [0, 1]) {
      await sim.nth(n).click({ timeout: 5000 })
      await expect(sim.nth(n)).toHaveAttribute('aria-pressed', 'true')
    }
    await jobCriado.getByRole('button', { name: 'Cancelar aprovação' }).click({ timeout: 5000 })
    await jobCriado.getByRole('button', { name: 'Confirmar: cancelar aprovação' }).click({ timeout: 5000 })
    await expect(jobCriado).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Aprovado', exact: true })).toBeVisible()
  } finally {
    await banco.desfazerAprovacao(orcamento.id)
  }
})

test('aprovar a opção com duas etapas leva as duas para o job', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  const banco = await bancoDe(page, 'coordenacao')
  const [orcamento] = await banco.ler(`orcamentos?select=id,numero&id_legado=eq.${MARCADOR_DUAS_ETAPAS}`)
  expect(orcamento, `falta o orçamento ${MARCADOR_DUAS_ETAPAS} nos dados de teste`).toBeTruthy()
  await banco.desfazerAprovacao(orcamento.id)

  try {
    await page.goto('/orcamentos')
    await page.getByRole('button', { name: /^Aguardando aprovação/ }).click()
    await page
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: String(orcamento.numero), exact: true }) })
      .click()

    const janela = page.locator('dialog[open]')
    await expect(janela.getByRole('heading', { name: /^Opção 1 · Etapa 1/ })).toBeVisible()
    await expect(janela.getByRole('heading', { name: /^Opção 1 · Etapa 2/ })).toBeVisible()
    await expect(janela.getByRole('heading', { name: /^Opção 2 · / })).toBeVisible()

    await page.getByRole('button', { name: 'Aprovado', exact: true }).click()
    // Uma opção só para as duas etapas, com a soma delas: 600,00 + 400,00.
    const opcoes = page.getByRole('group', { name: 'Opção aprovada' }).getByRole('button', { name: /^Opção/ })
    await expect(opcoes).toHaveCount(2)
    await expect(opcoes.first()).toContainText('Versão dupla Certificada')
    await expect(opcoes.first()).toContainText('1.000,00')
    await opcoes.first().click()

    const jobCriado = page
      .locator('dialog[open]')
      .filter({ has: page.getByRole('heading', { name: /^Job \d+ criado$/ }) })
    const sim = jobCriado.getByRole('button', { name: 'Sim', exact: true })
    for (const n of [0, 1]) {
      await sim.nth(n).click()
      await expect(sim.nth(n)).toHaveAttribute('aria-pressed', 'true')
    }
    await jobCriado.getByRole('button', { name: 'Alocar agora' }).click()

    const servicos = page.getByRole('group', { name: 'Serviço', exact: true })
    await expect(servicos.getByRole('button', { name: /Etapa 1/ })).toBeVisible()
    await expect(servicos.getByRole('button', { name: /Etapa 2/ })).toBeVisible()
  } finally {
    await banco.desfazerAprovacao(orcamento.id)
  }
})
