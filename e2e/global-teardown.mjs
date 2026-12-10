// Depois de todos os testes de tela: encerra as sessões abertas e mostra a contagem de logins (T-144).
import { fecharSessoes } from './sessoes.mjs'

export default async function globalTeardown() {
  await fecharSessoes()
}
