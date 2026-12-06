// Cria (ou atualiza a senha de) um usuário de login e liga à pessoa da equipe.
// Uso: npm run criar-usuario -- <usuario> "<Nome>" <perfil> [num]
//   perfil: coordenacao | comercial | financeiro | executor
// A senha é pedida no terminal (não fica no histórico do shell).
// Requer .env.local com VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e VITE_LOGIN_DOMAIN.
// Homologação: npm run criar-usuario:hml -- ... (lê .env.homologacao).

import { argv, env, exit, stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { createClient } from '@supabase/supabase-js'

const PERFIS = ['coordenacao', 'comercial', 'financeiro', 'executor']
const [usuarioBruto, nome, perfil, num] = argv.slice(2)

if (!usuarioBruto || !nome || !PERFIS.includes(perfil)) {
  console.error('Uso: npm run criar-usuario -- <usuario> "<Nome>" <coordenacao|comercial|financeiro|executor> [num]')
  exit(1)
}

const url = env.VITE_SUPABASE_URL
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY
const dominio = env.VITE_LOGIN_DOMAIN || 'usuarios.prime.interno'
if (!url || !serviceKey) {
  console.error('Faltam VITE_SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY no arquivo .env usado')
  exit(1)
}

const usuario = usuarioBruto.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const email = `${usuario}@${dominio}`

const senha = await perguntarOculto(`Senha para "${usuario}" (mín. 8 caracteres): `)
if (senha.length < 8) {
  console.error('Senha curta demais.')
  exit(1)
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false } })

// Procura usuário existente pelo e-mail interno
const { data: lista, error: erroLista } = await admin.auth.admin.listUsers({ perPage: 1000 })
if (erroLista) throw erroLista
let user = lista.users.find((u) => u.email === email)

if (user) {
  const { error } = await admin.auth.admin.updateUserById(user.id, { password: senha })
  if (error) throw error
  console.log(`Senha de "${usuario}" atualizada.`)
} else {
  const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true })
  if (error) throw error
  user = data.user
  console.log(`Login "${usuario}" criado.`)
}

const { error: erroPessoa } = await admin
  .from('pessoas')
  .upsert({ usuario, nome, perfil, num: num ?? null, tipo: 'INT', user_id: user.id }, { onConflict: 'usuario' })
if (erroPessoa) throw erroPessoa

console.log(`Pessoa "${nome}" ligada ao login, perfil ${perfil}.`)

/** Lê uma linha do terminal sem mostrar o que é digitado (mostra * no lugar). */
async function perguntarOculto(pergunta) {
  if (!stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout })
    const r = await rl.question(pergunta)
    rl.close()
    return r
  }
  stdout.write(pergunta)
  stdin.setRawMode(true)
  stdin.resume()
  stdin.setEncoding('utf8')
  return new Promise((resolve) => {
    let valor = ''
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', onData)
          stdout.write('\n')
          resolve(valor)
          return
        }
        if (c === '\u0003') {
          stdout.write('\n')
          exit(130)
        }
        if (c === '\u007f' || c === '\b') {
          if (valor.length) {
            valor = valor.slice(0, -1)
            stdout.write('\b \b')
          }
          continue
        }
        valor += c
        stdout.write('*')
      }
    }
    stdin.on('data', onData)
  })
}
