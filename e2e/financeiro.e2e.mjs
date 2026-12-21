// Aba Financeiro › Clientes (a receber) (T-87 C). Só leitura e navegação: nenhuma janela de pagamento é confirmada.
// Única gravação: a meta de um mês antigo no Resumo e projeção (T-90 C), apagada no fim do próprio teste.
import { expect, test } from '@playwright/test'
import { entrar } from './entrar.mjs'

// A aba Financeiro tem duas seções com botões, tabelas e frases de mesmo nome ("Pagos", "Vencido"): cada teste procura só
// dentro da sua seção.
const secaoDoResumo = (page) => page.getByRole('region', { name: 'Resumo e projeção', exact: true })
const secaoDosClientes = (page) => page.getByRole('region', { name: 'Clientes (a receber)' })
const secaoDosFornecedores = (page) => page.getByRole('region', { name: 'Custos e fornecedores (a pagar)' })

const secaoDoFluxo = (page) => page.getByRole('region', { name: 'Fluxo previsto', exact: true })

const FILTROS_A_PAGAR = ['A pagar', 'Pagos', 'Custo por job']
const FILTROS = ['Antecipados', 'A faturar', 'A receber', 'Vencidos', 'Pagos']

for (const perfil of ['coordenacao', 'financeiro']) {
  test(`${perfil} vê o resumo: indicadores, projeção com a meta e a tabela do ano`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }).click()
    const secao = secaoDoResumo(page)
    // É a primeira seção da aba.
    await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Resumo e projeção')
    const indicadores = secao.getByLabel('Indicadores do resumo')
    for (const titulo of ['Orçado hoje', 'Orçado no mês', 'Aprovado hoje', 'Aprovado no mês', 'Média por dia útil'])
      await expect(indicadores.getByText(titulo, { exact: true })).toBeVisible({ timeout: 30_000 })

    const projecao = secao.getByRole('region', { name: 'Projeção', exact: true })
    await expect(projecao.getByLabel('Meta do mês')).toBeVisible()
    // Um mês antigo e o mais novo da lista: a tela segue de pé, com a meta do mês ou o convite para informá-la.
    for (const posicao of [20, 0]) {
      await projecao.getByLabel('Mês', { exact: true }).selectOption({ index: posicao })
      await expect(projecao.getByLabel('Meta do mês')).toBeEnabled()
    }

    // Digita e apaga a meta do mês mais antigo da lista (só no banco descartável do CI); ao fim a meta volta a "sem meta" (zero).
    await projecao.getByLabel('Mês', { exact: true }).selectOption({ index: 35 })
    const campo = projecao.getByLabel('Meta do mês')
    await expect(campo).toBeEnabled()
    await campo.fill('125.000')
    await campo.blur()
    await expect(projecao.getByText('Diferença', { exact: false })).toBeVisible()
    await expect(campo).toHaveValue('125.000,00')
    await campo.fill('')
    await campo.blur()
    await expect(projecao.getByText('Informe a meta do mês para ver a projeção.')).toBeVisible()
    await expect(campo).toHaveValue('')

    const mensal = secao.getByRole('region', { name: 'Mensal', exact: true })
    await mensal.getByLabel('Ano', { exact: true }).selectOption({ index: 1 })
    await expect(mensal.getByRole('columnheader', { name: 'Margem de contribuição' })).toBeVisible()
    await expect(mensal.getByRole('cell', { name: 'Geral', exact: true })).toBeVisible()
    await expect(
      mensal.getByText('Orçamentos contados pelo dia em que foram recebidos', { exact: false }),
    ).toBeVisible()
  })

  test(`${perfil} vê os quatro indicadores e percorre os cinco filtros`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Financeiro', exact: true })).toBeVisible()
    const secao = secaoDosClientes(page)
    await expect(secao.getByRole('heading', { name: 'Clientes (a receber)' })).toBeVisible()
    const indicadores = secao.getByLabel('Indicadores do financeiro dos clientes')
    for (const titulo of ['Antecipado pendente', 'A faturar', 'A receber', 'Vencido'])
      await expect(indicadores.getByText(titulo, { exact: true })).toBeVisible()
    const filtrosDosClientes = secao.getByRole('group', { name: 'Mostrar', exact: true })
    for (const filtro of FILTROS) {
      const botao = filtrosDosClientes.getByRole('button', { name: filtro, exact: true })
      await botao.click()
      await expect(botao).toHaveAttribute('aria-pressed', 'true')
    }
    // "Pagos" é o último filtro: uma tabela ou a frase de lista vazia.
    await expect(secao.locator('table.tabela').or(secao.getByText('Nenhum job quitado ainda.')).first()).toBeVisible()
  })

  test(`${perfil} abre "Custos e fornecedores (a pagar)" com os três indicadores e os três filtros`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }).click()
    const secao = secaoDosFornecedores(page)
    await expect(secao.getByRole('heading', { name: 'Custos e fornecedores (a pagar)' })).toBeVisible()
    // Lê todos os jobs em produção e os liberados no último ano: dá mais tempo.
    const indicadores = secao.getByLabel('Indicadores das contas a pagar')
    for (const titulo of ['A pagar (concluído)', 'Vencido', 'Previsto (em produção)'])
      await expect(indicadores.getByText(titulo, { exact: true })).toBeVisible({ timeout: 30_000 })
    const filtros = secao.getByRole('group', { name: 'Mostrar custos e fornecedores' })
    for (const filtro of FILTROS_A_PAGAR) {
      const botao = filtros.getByRole('button', { name: filtro, exact: true })
      await botao.click()
      await expect(botao).toHaveAttribute('aria-pressed', 'true')
    }
    // "Custo por job" é o último filtro: uma tabela ou a frase de lista vazia.
    await expect(secao.locator('table.tabela').or(secao.getByText('Nenhum job ainda.')).first()).toBeVisible()
  })
  test(`${perfil} abre o fluxo previsto: quatro indicadores, visão por semana e por mês, atrasado e total`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true }).click()
    const secao = secaoDoFluxo(page)
    await expect(secao.getByRole('heading', { name: 'Fluxo previsto', exact: true })).toBeVisible()
    // Lê todos os jobs em produção e os liberados no último ano: dá mais tempo.
    const indicadores = secao.getByLabel('Indicadores do fluxo previsto')
    for (const titulo of [
      'A receber nos próximos 30 dias',
      'A pagar nos próximos 30 dias',
      'Saldo previsto dos próximos 30 dias',
      'Atrasado',
    ])
      await expect(indicadores.getByText(titulo, { exact: true })).toBeVisible({ timeout: 30_000 })
    const visoes = secao.getByRole('group', { name: 'Visão do fluxo', exact: true })
    for (const visao of ['Por mês', 'Por semana']) {
      const botao = visoes.getByRole('button', { name: visao, exact: true })
      await botao.click()
      await expect(botao).toHaveAttribute('aria-pressed', 'true')
    }
    await secao.getByRole('group', { name: 'Horizonte', exact: true }).getByRole('button', { name: '4 semanas', exact: true }).click()
    await secao.getByLabel('Incluir jobs em produção').uncheck()
    // Com ou sem lançamentos no banco de teste: a tabela (com Atrasado e Total) ou a frase de vazio.
    await expect(
      secao.getByRole('cell', { name: 'Total', exact: true }).or(secao.getByText('Nada a receber nem a pagar no período.')),
    ).toBeVisible()
  })
}

test('comercial não vê a aba Financeiro e volta à Visão Geral no endereço dela', async ({ page }) => {
  await entrar(page, 'rls.comercial')
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Financeiro', exact: true })).toHaveCount(0)
  await page.goto('/financeiro')
  await expect(page.getByRole('heading', { name: 'Visão Geral', exact: true })).toBeVisible()
})

test('o Arquivo mostra a coluna Financeiro e a frase da lista', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  await page.getByRole('navigation').getByRole('link', { name: 'Arquivo', exact: true }).click()
  await expect(
    page.getByText('Jobs liberados ao cliente e já faturados, pagos, sem emissão ou sem cobrança.'),
  ).toBeVisible()
  // Sem job concluído no banco de teste a tabela não existe: só a frase de lista vazia.
  await expect(
    page.getByRole('columnheader', { name: 'Financeiro' }).or(page.getByText('Nenhum job concluído ainda.')),
  ).toBeVisible()
})
