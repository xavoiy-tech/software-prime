// Mostra as falhas do sistema registradas no banco (T-10 B), agrupadas: quantas vezes, em que tela, quando, versão e
// perfil (nunca nome de pessoa). SÓ LEITURA: faz apenas `select`.
// Uso: npm run erros -- [--dias 7] [--limite 20]       (lê .env.local: produção, só com autorização)
//      npm run erros:hml -- [--dias 7] [--limite 20]   (lê .env.homologacao)
// Na homologação (T-187), que guarda dados reais, só o resumo: origem, tela, código e quantidade. A mensagem pode
// carregar um valor digitado, então nem é lida.
// Requer VITE_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo .env usado.

import { argv, env, exit } from 'node:process'
import { createClient } from '@supabase/supabase-js'
import { REF_HOMOLOGACAO } from './dados-teste/trava.mjs'
import { agrupar, agruparResumo, descreverGrupo, descreverResumo } from './erros/agrupar.mjs'

const falhar = (texto) => {
  console.error(texto)
  exit(1)
}

function numeroDaOpcao(nome, padrao) {
  const i = argv.indexOf(nome)
  if (i < 0) return padrao
  const n = Number(argv[i + 1])
  if (!Number.isInteger(n) || n < 1 || n > 365) falhar(`Depois de ${nome}, escreva um número inteiro de 1 a 365.`)
  return n
}
const dias = numeroDaOpcao('--dias', 7)
const limite = numeroDaOpcao('--limite', 20)

const url = env.VITE_SUPABASE_URL
const chave = env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !chave) falhar('Faltam VITE_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY no arquivo .env usado.')

const admin = createClient(url, chave, { auth: { persistSession: false } })
const desde = new Date(Date.now() - dias * 86_400_000).toISOString()
const resumido = url.toLowerCase().includes(REF_HOMOLOGACAO)

const { data: erros, error } = await admin
  .from('erros_sistema')
  .select(resumido ? 'origem, rota, codigo' : 'criado_em, origem, rota, mensagem, codigo, versao, pessoa_id')
  .gte('criado_em', desde)
  .order('criado_em', { ascending: false })
  .limit(5000)
if (error) {
  falhar(
    error.code === '42P01' || error.code === 'PGRST205'
      ? 'A tabela de erros ainda não existe neste banco (falta aplicar a migração da T-10).'
      : `Não foi possível ler os erros (${error.code ?? 'sem código'}).`,
  )
}

if (resumido) {
  if (erros.length === 0) {
    console.log(`Nenhum erro registrado nos últimos ${dias} dia(s).`)
    exit(0)
  }
  const grupos = agruparResumo(erros)
  console.log(
    `Homologação (só o resumo): ${erros.length} erro(s) em ${grupos.length} tipo(s), nos últimos ${dias} dia(s).\n`,
  )
  for (const g of grupos.slice(0, limite)) console.log(descreverResumo(g))
  if (grupos.length > limite) console.log(`... e mais ${grupos.length - limite} tipo(s). Use --limite para ver mais.`)
  exit(0)
}

const { data: pessoas, error: ePessoas } = await admin.from('pessoas').select('id, perfil')
if (ePessoas) falhar(`Não foi possível ler os perfis (${ePessoas.code ?? 'sem código'}).`)
const perfilDe = Object.fromEntries(pessoas.map((p) => [p.id, p.perfil]))

if (erros.length === 0) {
  console.log(`Nenhum erro registrado nos últimos ${dias} dia(s).`)
  exit(0)
}
const grupos = agrupar(erros, perfilDe)
console.log(`${erros.length} erro(s) em ${grupos.length} tipo(s), nos últimos ${dias} dia(s).\n`)
for (const g of grupos.slice(0, limite)) console.log(`${descreverGrupo(g)}\n`)
if (grupos.length > limite) console.log(`... e mais ${grupos.length - limite} tipo(s). Use --limite para ver mais.`)
if (erros.length === 5000) console.log('Atenção: só os 5000 mais recentes foram lidos.')
