// Entrada no sistema, igual para todos os testes de tela (T-132).
// A homologação às vezes demora mais de 5 s (várias execuções do CI ao mesmo tempo). A espera é maior, mas uma
// recusa do login falha na hora e a falha diz o que o servidor respondeu (429 = limite de tentativas).
import { expect } from '@playwright/test'

/** Quanto esperar a homologação responder; o playwright.config.mjs usa o mesmo valor em todas as conferências. */
export const ESPERA = 20_000

/** Só preenche e envia a tela de entrada. Para quem espera ser recusado. */
export async function enviarLogin(page, usuario, senha) {
  await page.goto('/')
  await page.getByLabel('Usuário').fill(usuario)
  await page.getByLabel('Senha').fill(senha)
  await page.getByRole('button', { name: 'Entrar' }).click()
}

/** Entra e só volta com o sistema aberto. */
export async function entrar(page, usuario, senha) {
  // Só o número da resposta: o pedido leva a senha e não pode aparecer no relatório.
  let resposta = 'sem resposta'
  const anotar = (r) => {
    if (r.url().includes('/auth/v1/token')) resposta = r.status()
  }
  page.on('response', anotar)
  await enviarLogin(page, usuario, senha)

  const sair = page.getByRole('button', { name: 'Sair' })
  const recusado = page.getByText('Usuário ou senha incorretos.')
  try {
    // "Seu acesso não está ativo" não encerra a espera: aparece de passagem enquanto o cadastro é lido.
    await expect(sair.or(recusado)).toBeVisible({ timeout: ESPERA })
  } catch (erro) {
    const inativo = await page.getByText('Seu acesso não está ativo.').isVisible()
    const tela = inativo ? 'em "Seu acesso não está ativo"' : 'sem abrir o sistema'
    throw new Error(`${usuario} não entrou em ${ESPERA / 1000} s (resposta do login: ${resposta}; ficou ${tela}).`, {
      cause: erro,
    })
  } finally {
    page.off('response', anotar)
  }
  if (await recusado.isVisible()) throw new Error(`O login de ${usuario} foi recusado (resposta ${resposta}).`)
}
