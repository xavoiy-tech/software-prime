// Suporte do desenvolvedor aos acessos (T-182, Parte 4). Hoje: marcar ou desmarcar um admin por comando (o primeiro
// admin não tem outro admin para marcá-lo). O "recuperar <usuario>" (link de nova senha) entra com a Parte 2.
// Uso:
//   npm run suporte:hml -- admin <usuario> [--tirar]          homologação (lê só .env.homologacao; recusa produção)
//   npm run suporte -- admin <usuario> [--tirar] --yes        produção (lê .env.local; só com autorização)
//
// Não abre nenhuma porta nova na Edge Function: usa a chave de serviço e a função do banco suporte_definir_admin, que
// confere o alvo (coordenação interna, ativa, com acesso ativo) e mantém pelo menos um admin com acesso ativo.

import { argv, env, exit } from 'node:process'
import { createClient } from '@supabase/supabase-js'
import { ARQUIVO_HOMOLOGACAO, lerAmbiente } from './dados-teste/ambiente.mjs'
import { REF_PRODUCAO, URL_HOMOLOGACAO, validarAlvo } from './dados-teste/trava.mjs'

const falhar = (texto) => {
  console.error(texto)
  exit(1)
}

const USO =
  'Uso: npm run suporte:hml -- admin <usuario> [--tirar]   (produção: npm run suporte -- admin <usuario> [--tirar] --yes)'

const args = argv.slice(2)
const homologacao = args.includes('--homologacao')
const confirmado = args.includes('--yes')
const tirar = args.includes('--tirar')
const posicionais = args.filter((a) => !a.startsWith('--'))
const desconhecidos = args.filter((a) => a.startsWith('--') && !['--homologacao', '--yes', '--tirar'].includes(a))
if (desconhecidos.length) falhar(`Não entendi: ${desconhecidos.join(' ')}.\n${USO}`)
const [comando, usuarioBruto] = posicionais
if (comando !== 'admin' || !usuarioBruto || posicionais.length !== 2) falhar(USO)
const usuario = usuarioBruto.trim().toLowerCase()

// Alvo, ANTES de qualquer conexão.
let url
let chave
if (homologacao) {
  const ambiente = lerAmbiente(ARQUIVO_HOMOLOGACAO)
  if (ambiente.erro) falhar(ambiente.erro)
  const alvo = validarAlvo(ambiente.valores, { destino: 'homologacao' })
  if (!alvo.ok) falhar(`RECUSADO: ${alvo.motivo}\nNada foi feito: nenhuma conexão foi aberta.`)
  url = ambiente.valores.VITE_SUPABASE_URL.trim()
  chave = ambiente.valores.SUPABASE_SERVICE_ROLE_KEY.trim()
  console.log(`Alvo: ${URL_HOMOLOGACAO} (homologação)`)
} else {
  url = env.VITE_SUPABASE_URL
  chave = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !chave) falhar('Faltam VITE_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY no .env.local.')
  if (!confirmado)
    falhar(
      'RECUSADO: este comando mexe na PRODUÇÃO (a Prime de verdade). Só com autorização do desenvolvedor; repita com --yes.\nNada foi feito.',
    )
  console.log(`Alvo: ${url.includes(REF_PRODUCAO) ? 'PRODUÇÃO' : url}`)
}

const admin = createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } })

const { data: pessoa, error: erroPessoa } = await admin
  .from('pessoas')
  .select('id, nome, admin')
  .eq('usuario', usuario)
  .maybeSingle()
if (erroPessoa) falhar(`Não foi possível ler a pessoa (${erroPessoa.code ?? 'erro'}).`)
if (!pessoa) falhar(`Nenhuma pessoa com o usuário "${usuario}".`)

const { error } = await admin.rpc('suporte_definir_admin', { p_pessoa: pessoa.id, p_admin: !tirar })
if (error) falhar(error.code === 'P0001' ? `RECUSADO: ${error.message}` : `Falhou (${error.code ?? 'erro'}).`)

console.log(
  tirar
    ? pessoa.admin
      ? `"${usuario}" (${pessoa.nome}) deixou de ser admin.`
      : `"${usuario}" (${pessoa.nome}) já não era admin.`
    : pessoa.admin
      ? `"${usuario}" (${pessoa.nome}) já era admin.`
      : `"${usuario}" (${pessoa.nome}) agora é admin.`,
)
