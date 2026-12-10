// Antes de todos os testes de tela: um login por perfil (T-144). Veja sessoes.mjs.
import { abrirSessoes } from './sessoes.mjs'

export default async function globalSetup() {
  await abrirSessoes()
}
