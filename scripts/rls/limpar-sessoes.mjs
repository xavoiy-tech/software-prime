// `npm run sessoes:limpar` (T-144): apaga as sessões antigas dos logins rls.* na HOMOLOGAÇÃO.
// Cada teste antigo deixava sessões abertas (chegaram a ~3.860), e o banco de testes ficou lento.
// Só a homologação (a trava recusa produção antes de abrir qualquer conexão). Não usa a chave de serviço.
// Rode com a fila de testes parada: derruba a sessão de quem estiver testando com esses logins.
//   npm run sessoes:limpar            explica e não faz nada
//   npm run sessoes:limpar -- --yes   limpa (pode repetir sem problema)

import { argv, exit } from 'node:process'
import { conferirAmbiente } from './ambiente.mjs'
import { criarFabrica } from './clientes.mjs'
import { limparSessoesDeTeste } from './sessoes.mjs'

const confirmado = argv.includes('--yes')

// Não grava dado inventado (só encerra sessões): continua valendo na homologação (T-187).
const ambiente = conferirAmbiente(process.env, { destino: 'homologacao' })
if (!ambiente.ok) {
  console.error(ambiente.motivo)
  exit(1)
}

if (!confirmado) {
  console.log(
    'Este comando encerra todas as sessões de login dos usuários de teste de permissão (rls.*) na homologação.\n' +
      'Rode só com a fila de testes parada (nenhum teste de permissão ou de tela em andamento).\n' +
      'Para limpar: npm run sessoes:limpar -- --yes',
  )
  exit(0)
}

const { ok, linhas } = await limparSessoesDeTeste({ env: process.env, criarFabrica })
for (const linha of linhas) console.log(`  ${linha}`)
if (!ok) {
  console.error('A limpeza não terminou em todos os logins. Veja acima e rode de novo quando a homologação responder.')
  exit(1)
}
console.log('Limpeza concluída.')
exit(0)
