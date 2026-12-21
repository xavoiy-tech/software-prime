// Abre o sistema (npm run dev) apontando para a HOMOLOGAÇÃO, com a mesma trava dos dados de teste (T-107).
// Lê SÓ o .env.homologacao; recusa se faltar o endereço ou a chave pública, se o endereço não for exatamente o da
// homologação ou se o projeto de produção aparecer em qualquer valor. Sem isto, o Vite completaria o que faltasse
// com o .env.local (produção) e o sistema abriria na produção achando que era a homologação.
// Uso: npm run dev:homologacao   (--ambiente <arquivo> troca o arquivo lido; só para os testes)

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { argv, exit } from 'node:process'
import { ARQUIVO_HOMOLOGACAO, lerAmbiente, RAIZ } from './dados-teste/ambiente.mjs'
import { URL_HOMOLOGACAO, validarAlvo } from './dados-teste/trava.mjs'

const falhar = (texto) => {
  console.error(texto)
  exit(1)
}

const args = argv.slice(2)
const i = args.indexOf('--ambiente')
const arquivo = i >= 0 ? args[i + 1] : ARQUIVO_HOMOLOGACAO
if (i >= 0 && !arquivo) falhar('Depois de --ambiente, escreva o caminho do arquivo.')
const repassar = i >= 0 ? args.filter((_, k) => k !== i && k !== i + 1) : args

// O Vite também lê .env.homologacao.local e ele venceria o .env.homologacao: não passa pela trava, então não se usa.
if (existsSync(`${ARQUIVO_HOMOLOGACAO}.local`)) {
  falhar(
    'RECUSADO: existe um arquivo .env.homologacao.local, que o Vite leria sem passar pela trava. Apague-o e use só o .env.homologacao.',
  )
}

const ambiente = lerAmbiente(arquivo)
if (ambiente.erro) falhar(ambiente.erro)
const alvo = validarAlvo(ambiente.valores, { servico: false, destino: 'homologacao' })
if (!alvo.ok) falhar(`RECUSADO: ${alvo.motivo}\nO sistema não foi aberto.`)

console.log(`Abrindo o sistema apontando para a homologação (${URL_HOMOLOGACAO}).`)

// Variáveis VITE_* do terminal venceriam o arquivo no Vite: tiram-se todas e entram só as do .env.homologacao.
const ambienteFilho = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITE_')))
for (const nome of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_LOGIN_DOMAIN']) {
  if (ambiente.valores[nome]) ambienteFilho[nome] = ambiente.valores[nome].trim()
}

ambienteFilho.VITE_AMBIENTE = 'teste' // faixa "AMBIENTE DE TESTE" na tela (T-184)

const vite = join(RAIZ, 'node_modules', 'vite', 'bin', 'vite.js')
const filho = spawn(process.execPath, [vite, '--mode', 'homologacao', ...repassar], {
  cwd: RAIZ,
  env: ambienteFilho,
  stdio: 'inherit',
})
filho.on('exit', (codigo) => exit(codigo ?? 0))
