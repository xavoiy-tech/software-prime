// Dados de teste inventados na HOMOLOGAÇÃO (T-107). Nunca roda na produção.
// Uso:
//   npm run dados-teste                      enche a homologação com dados fictícios (idempotente)
//   npm run dados-teste -- limpar            desativa só o que é de teste (nunca apaga; semear de novo reativa)
//   npm run dados-teste -- status            mostra o que existe, sem gravar
//   opções: --so equipe,externos,clientes   (só esses blocos)   --yes   (não pergunta; uso do Claude)
//
// Lê SÓ o arquivo .env.homologacao (não olha .env.local nem variáveis do terminal). Veja .env.example.
// (--ambiente <arquivo> troca esse arquivo e existe para os testes; recusa .env e .env.local; a trava vale igual.)
// A trava (scripts/dados-teste/trava.mjs) roda antes de qualquer conexão.

import { basename } from 'node:path'
import { argv, exit, stdin } from 'node:process'
import { lerAmbiente } from './dados-teste/ambiente.mjs'
import { BLOCOS } from './dados-teste/blocos/index.mjs'
import { criarContexto, SENHA_MINIMA } from './dados-teste/contexto.mjs'
import { verificarSemDadoReal } from './dados-teste/seguranca.mjs'
import { criarRelatorio, executarBlocos, formatarRelatorio } from './dados-teste/sincronia.mjs'
import { perguntar, perguntarOculto } from './dados-teste/terminal.mjs'
import { URL_HOMOLOGACAO, validarAlvo } from './dados-teste/trava.mjs'

const MODOS = ['semear', 'limpar', 'status']
const falhar = (texto) => {
  console.error(texto)
  exit(1)
}

// 1. Argumentos ----------------------------------------------------------------------------------
const args = argv.slice(2)
const modosPedidos = args.filter((a) => MODOS.includes(a))
if (modosPedidos.length > 1) falhar(`Peça só uma ação por vez (recebi: ${modosPedidos.join(', ')}).`)
const modo = modosPedidos[0] ?? 'semear'
const semPerguntar = args.includes('--yes')
const valorDe = (opcao) => {
  const i = args.indexOf(opcao)
  return i >= 0 ? (args[i + 1] ?? '') : null
}
const indicesDeValor = ['--so', '--ambiente'].map((o) => args.indexOf(o) + 1).filter((i) => i > 0)
const so = valorDe('--so')?.split(',').filter(Boolean) ?? null
// --ambiente <arquivo>: outro arquivo no lugar do .env.homologacao (a trava vale igual; serve aos testes).
const arquivoAmbiente = valorDe('--ambiente')
const desconhecidos = args.filter(
  (a, i) => !MODOS.includes(a) && !['--yes', '--so', '--ambiente'].includes(a) && !indicesDeValor.includes(i),
)
if (desconhecidos.length)
  falhar(`Não entendi: ${desconhecidos.join(' ')}. Use: semear, limpar, status, --so a,b, --yes.`)
if (args.includes('--so') && !so?.length) falhar('Depois de --so, escreva os blocos separados por vírgula.')
if (args.includes('--ambiente') && !arquivoAmbiente) falhar('Depois de --ambiente, escreva o caminho do arquivo.')
const nomes = BLOCOS.map((b) => b.nome)
const nomeErrado = (so ?? []).find((n) => !nomes.includes(n))
if (nomeErrado) falhar(`Bloco "${nomeErrado}" não existe. Blocos: ${nomes.join(', ')}.`)

// 2. Ambiente e trava, ANTES de qualquer conexão -------------------------------------------------
// --ambiente existe para os testes: recusa os arquivos de ambiente do dia a dia (que apontam para a produção).
if (arquivoAmbiente && /^\.env(\.local)?$/.test(basename(arquivoAmbiente))) {
  falhar(
    'RECUSADO: --ambiente não aceita os arquivos .env do dia a dia (que apontam para a produção). O arquivo certo é o .env.homologacao.',
  )
}
const ambiente = arquivoAmbiente ? lerAmbiente(arquivoAmbiente) : lerAmbiente()
if (ambiente.erro) falhar(ambiente.erro)
const valores = ambiente.valores
const alvo = validarAlvo(valores)
if (!alvo.ok) {
  falhar(`RECUSADO: ${alvo.motivo}\nNada foi feito: nenhuma conexão foi aberta.`)
}

// 3. Confirmação ---------------------------------------------------------------------------------
const descricao = {
  semear: 'ENCHER de dados fictícios',
  limpar: 'DESATIVAR os dados de teste de',
  status: 'consultar',
}[modo]
console.log(`Alvo: ${URL_HOMOLOGACAO} (homologação)`)
if (modo !== 'status' && !semPerguntar) {
  if (!stdin.isTTY) falhar('Sem terminal para perguntar. Rode num terminal, ou use --yes se for de propósito.')
  const resposta = await perguntar(`Vou ${descricao} a homologação. Para continuar, digite "homologacao": `)
  if (resposta.toLowerCase() !== 'homologacao') falhar('Cancelado.')
}

// 4. Senha dos logins de teste (não vale para status) --------------------------------------------
let senha = valores.DADOS_TESTE_SENHA
if (modo !== 'status' && (!senha || senha.length < SENHA_MINIMA)) {
  if (senha) console.log(`DADOS_TESTE_SENHA tem menos de ${SENHA_MINIMA} caracteres; vou pedir outra.`)
  if (!stdin.isTTY) falhar('Defina DADOS_TESTE_SENHA (mínimo 12 caracteres) no .env.homologacao.')
  senha = await perguntarOculto(`Senha dos logins de teste (mín. ${SENHA_MINIMA} caracteres; vale só na homologação): `)
  if (senha.length < SENHA_MINIMA) falhar('Senha curta demais.')
}

// 5. Conexão e segunda trava ---------------------------------------------------------------------
const relatorio = criarRelatorio()
const ctx = criarContexto({ valores, senha, modo, relatorio })
const limpo = await verificarSemDadoReal(ctx.admin)
if (!limpo.ok) falhar(`RECUSADO: ${limpo.motivo}`)

// 6. Execução ------------------------------------------------------------------------------------
if (modo === 'status') {
  await mostrarStatus()
  exit(0)
}

if (modo === 'limpar' && !(await ctx.haCoordenacaoReal())) {
  falhar(
    'RECUSADO: não existe, na homologação, outra pessoa da coordenação ativa com login além da de teste. ' +
      'O sistema exige sempre uma coordenação ativa. Crie o seu login (npm run criar-usuario) e rode de novo.',
  )
}

await executarBlocos(ctx, BLOCOS, { modo, so })

console.log(modo === 'limpar' ? 'Limpeza (desativação) concluída:' : 'Dados de teste:')
for (const linha of formatarRelatorio(relatorio, modo)) console.log(linha)
if (modo === 'semear') {
  console.log(
    'Logins de teste (senha: a de DADOS_TESTE_SENHA): teste.coordenacao, teste.comercial, teste.financeiro, teste.executor',
  )
}
exit(relatorio.temFalha() ? 1 : 0)

async function mostrarStatus() {
  const { data, error } = await ctx.admin.from('pessoas').select('tipo, ativo').like('id_legado', 'teste:%')
  if (error) falhar(`Não consegui ler as pessoas de teste: ${error.message}`)
  const conta = (tipo, ativo) => data.filter((p) => p.tipo === tipo && p.ativo === ativo).length
  console.log('Pessoas de teste:')
  console.log(`  equipe interna: ${conta('INT', true)} ativas, ${conta('INT', false)} inativas`)
  console.log(`  externos: ${conta('EXT', true)} ativos, ${conta('EXT', false)} inativos`)
  console.log('Blocos:')
  for (const bloco of BLOCOS) {
    let faltando = null
    for (const t of bloco.depende ?? []) if (!(await ctx.tabelaExiste(t))) faltando ??= t
    console.log(`  ${bloco.nome}: ${faltando ? `será pulado (falta a tabela ${faltando})` : 'pronto'}`)
  }
}
