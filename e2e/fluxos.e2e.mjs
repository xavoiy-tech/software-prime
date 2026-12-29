// Fluxos principais que já existem: login, tela Acessos (só coordenação) e acesso sem login.
// Usa os logins de teste rls.* do banco descartável do CI. Só leitura e navegação: nada é criado nem alterado.
import { expect, test } from '@playwright/test'
import { encerrarSessaoDaPagina, entrar, enviarLogin, protegerSessaoCompartilhada, sairSoDestaSessao } from './entrar.mjs'

const SENHA = process.env.RLS_SENHA_TESTE

test.beforeAll(() => {
  if (!SENHA) throw new Error('Falta RLS_SENHA_TESTE (senha dos logins de teste do banco descartável do CI).')
})

// "Sair" no sistema encerra a sessão no servidor, e ela é compartilhada com os outros testes da execução (T-144):
// aqui o navegador sai, mas o pedido de saída não chega ao servidor.
test.beforeEach(async ({ page }) => {
  await protegerSessaoCompartilhada(page)
})

test('sem login, qualquer endereço mostra a tela de entrada', async ({ page }) => {
  for (const rota of ['/', '/acessos', '/clientes']) {
    await page.goto(rota)
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Acessos' })).toHaveCount(0)
  }
})

test('senha errada não entra e mostra o aviso', async ({ page }) => {
  await enviarLogin(page, 'rls.coordenacao', `${SENHA}-errada`)
  await expect(page.getByText('Usuário ou senha incorretos.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0)
})

test('coordenação entra, vê a lista de logins na tela Acessos e sai', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  await page.getByRole('link', { name: 'Acessos' }).click()
  await expect(page.getByRole('heading', { name: 'Acessos' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'rls.coordenacao', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
})

for (const perfil of ['comercial', 'financeiro', 'executor']) {
  test(`${perfil} entra, não vê o link Acessos e não abre a tela por endereço`, async ({ page }) => {
    await entrar(page, `rls.${perfil}`)
    await expect(page.getByRole('link', { name: 'Acessos' })).toHaveCount(0)
    await page.goto('/acessos')
    await expect(page.getByText('Página não encontrada')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Acessos' })).toHaveCount(0)
  })
}

test('executor entra em "Meus serviços" e não vê as outras abas', async ({ page }) => {
  // Enquanto a marca não chega os números ficam escondidos: sem esperar a leitura, a ausência passaria sempre.
  const leituraDaMarca = page.waitForResponse(
    (r) => r.url().includes('ve_indicadores_de_carga') && r.request().method() === 'GET',
  )
  await entrar(page, 'rls.executor')
  await expect(page.getByRole('heading', { name: 'Meus serviços' })).toBeVisible()
  // rls.executor tem a função Preparador: a marca vem falsa do banco.
  const marca = await leituraDaMarca
  expect(marca.status()).toBe(200)
  expect(await marca.json()).toEqual({ funcoes: { ve_indicadores_de_carga: false } })
  // O login rls.executor nunca tem serviço (os dados de teste são de outras pessoas).
  await expect(page.getByText('Nenhum serviço atribuído.')).toBeVisible()
  await expect(page.getByText('Esta semana', { exact: true })).toHaveCount(0)
  for (const aba of ['Jobs', 'Orçamentos', 'Visão Geral']) {
    await expect(page.getByRole('link', { name: aba })).toHaveCount(0)
  }
  await page.goto('/jobs')
  await expect(page.getByRole('heading', { name: 'Meus serviços' })).toBeVisible()
})

test('coordenação vê o resumo da equipe e os processos sem executor na aba Executores', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  await page.goto('/executores')
  await expect(page.getByRole('heading', { name: 'Executores Internos' })).toBeVisible()
  await expect(page.getByLabel('Ver trabalho de')).toHaveValue('')
  await expect(page.getByRole('heading', { name: 'Resumo da equipe interna' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Processos sem executor \(\d+\)$/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Cadastro da equipe interna' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Processos abertos' })).toBeVisible()
})

test('login desativado não consegue usar o sistema', async ({ page }) => {
  // Este login não usa a sessão compartilhada: se o sistema o desconectar, vale só para ele.
  await sairSoDestaSessao(page)
  await enviarLogin(page, 'rls.inativo', SENHA)
  try {
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sair' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Acessos' })).toHaveCount(0)
  } finally {
    await encerrarSessaoDaPagina(page) // este login foi aberto pela tela: a sessão dele também é encerrada no fim
  }
})

test('o destino do segundo idioma de origem fica na linha dele, abaixo do primeiro destino', async ({ page }) => {
  await entrar(page, 'rls.coordenacao')
  await page.goto('/orcamentos')
  await page.getByRole('button', { name: '+ Novo orçamento' }).click()
  const janela = page.getByRole('dialog')
  // Revelação progressiva: serviços só com cliente; idiomas só depois do arquivo. Nada disso é salvo.
  await janela.getByRole('combobox', { name: 'Cliente *', exact: true }).fill('Cliente do teste de tela')
  // Sair do campo mostra a faixa do nome não cadastrado, que empurra o que está abaixo: esperar antes de clicar.
  await janela.getByRole('combobox', { name: 'Cliente *', exact: true }).blur()
  await expect(janela.getByText('Este nome não está no cadastro de clientes.')).toBeVisible()
  await janela.getByRole('button', { name: 'Sim', exact: true }).click()
  await janela.getByRole('button', { name: 'Juramentada', exact: true }).click()
  const arquivos = janela.getByLabel('Arquivo(s) *')
  await arquivos.fill('arquivo.pdf')
  await arquivos.blur()
  const origem = janela.getByRole('group', { name: 'De *' })
  await origem.getByRole('button', { name: '+ idioma' }).click()
  const outraOrigem = await origem.getByLabel('Outro idioma de origem').boundingBox()
  const destino = await janela.getByLabel('Idioma de destino 1').boundingBox()
  const copia = await janela.getByTitle('Os idiomas de origem vão todos para o mesmo destino').boundingBox()
  expect(Math.abs(copia.x - destino.x)).toBeLessThan(2)
  expect(copia.y).toBeGreaterThanOrEqual(destino.y + destino.height)
  expect(Math.abs(copia.y + copia.height / 2 - (outraOrigem.y + outraOrigem.height / 2))).toBeLessThan(8)
})
