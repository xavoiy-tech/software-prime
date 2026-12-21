// Edge Function `logins` (T-19): a coordenação cria o login de uma pessoa da equipe, redefine a
// senha e desativa ou reativa o acesso; cada pessoa troca a própria senha (T-152 C4) e o próprio
// e-mail de recuperação (T-182); um admin marca outros admins e muda o e-mail de recuperação dos
// outros (T-182). É o único lugar com a chave de serviço (API admin do Auth).
// Regras: gestao/tarefas/T-19.md, gestao/tarefas/T-152.md, gestao/tarefas/T-182.md, PROJECT.md
// (login por usuário + senha), AGENTS.md regras 5 a 7.
//
// Segurança:
// - Quem chama manda o próprio token; a função confirma no Auth e no banco que tem acesso ativo
//   (pessoa_atual_id) e: para "definir_admin" e "definir_email", que é admin (eh_admin); para as
//   ações da própria pessoa ("trocar_minha_senha", "meu_email"), nada além disso; para as demais,
//   que é coordenação (eh_coordenacao). Sem isso: 401 ou 403, sem efeito. O banco confere de novo.
// - Ações da própria pessoa: só o próprio login (vem do token, nunca do corpo) e só com a senha
//   atual conferida no Auth.
// - A senha só vai daqui para o Auth: nunca para o banco, para a auditoria, para o log ou para a
//   resposta. Nada do corpo da requisição é registrado em log.
// - Desativar nunca apaga: grava pessoas.login_desativado_em (corta a RLS na hora) e bane no Auth
//   (impede novo login e a renovação da sessão).
//
// - O e-mail de recuperação não vai para o log (nem o de quem chama, nem o da pessoa).
//
// Corpo: { acao: 'criar' | 'redefinir_senha' | 'desativar' | 'reativar' | 'trocar_minha_senha'
//          | 'meu_email' | 'definir_admin' | 'definir_email', ... }.
// Resposta: { ok: true } ou { erro: '<mensagem em português>' } com 400/401/403/404/405/409/429/500.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  ehPerfilLogin,
  MSG_SENHA_ATUAL_VAZIA,
  MSG_SO_ADMIN_REATIVA,
  MSG_SO_ADMIN_REDEFINE,
  normalizarEmail,
  normalizarUsuario,
  podeDesativarLogin,
  validarEmail,
  validarSenha,
  validarTrocaDaPropriaSenha,
  validarUsuario,
} from '../../../src/domain/logins.ts'

const BANIDO = '876000h' // ~100 anos: o Auth não tem "banido sem prazo"
const MSG_SEM_CONFIGURACAO = 'O servidor não está configurado. Fale com o desenvolvedor.'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MSG_SO_ADMIN = 'Só um admin faz isso.'
/** Ações da própria pessoa (qualquer perfil com acesso ativo), sobre o próprio login. */
const ACOES_PROPRIAS = new Set(['trocar_minha_senha', 'meu_email'])
/** Ações só de admin (T-182). */
const ACOES_DE_ADMIN = new Set(['definir_admin', 'definir_email'])

class Recusa extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem)
  }
}

// ---------------------------------------------------------------------------------------------
// Configuração

function primeiraChave(json: string | undefined): string | undefined {
  if (!json) return undefined
  try {
    const obj = JSON.parse(json) as Record<string, string>
    return obj.default ?? Object.values(obj)[0]
  } catch {
    return undefined
  }
}

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? ''
const CHAVE_PUBLICA = Deno.env.get('SUPABASE_ANON_KEY') || primeiraChave(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')) || ''
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || primeiraChave(Deno.env.get('SUPABASE_SECRET_KEYS')) || ''
const DOMINIO_LOGIN = (Deno.env.get('LOGIN_DOMAIN') ?? '').trim()
const ORIGENS_CONFIGURADAS = (Deno.env.get('ORIGENS_PERMITIDAS') ?? '').trim()
if (!ORIGENS_CONFIGURADAS)
  console.error('logins: falta o segredo ORIGENS_PERMITIDAS; só http://localhost:5173 consegue chamar a função')
const ORIGENS = (ORIGENS_CONFIGURADAS || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Origem exata, ou com `*` no lugar de um trecho do endereço (ex.: prévias `https://pr-*-...workers.dev`). */
function origemPermitida(origem: string | null): string | null {
  if (!origem) return null
  for (const o of ORIGENS) {
    if (o === origem) return origem
    if (o.includes('*')) {
      const trechos: string[] = o.split('*').map(escaparRegex)
      if (new RegExp(`^${trechos.join('[a-z0-9-]+')}$`).test(origem)) return origem
    }
  }
  return null
}

function cabecalhos(req: Request): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
  const origem = origemPermitida(req.headers.get('Origin'))
  if (origem) {
    h['Access-Control-Allow-Origin'] = origem
    h['Access-Control-Allow-Methods'] = 'POST, OPTIONS'
    h['Access-Control-Allow-Headers'] = 'authorization, x-client-info, apikey, content-type'
    h['Access-Control-Max-Age'] = '600'
  }
  return h
}

function responder(req: Request, status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: cabecalhos(req) })
}

// ---------------------------------------------------------------------------------------------
// Pessoa e erros do banco

interface Pessoa {
  id: string
  nome: string
  tipo: 'INT' | 'EXT'
  perfil: 'coordenacao' | 'comercial' | 'financeiro' | 'executor' | null
  ativo: boolean
  usuario: string | null
  user_id: string | null
  login_desativado_em: string | null
  admin: boolean
  email_login: string | null
}

async function buscarPessoa(admin: SupabaseClient, id: unknown): Promise<Pessoa> {
  if (typeof id !== 'string' || !UUID.test(id)) throw new Recusa(400, 'Pessoa inválida.')
  const { data, error } = await admin
    .from('pessoas')
    .select('id, nome, tipo, perfil, ativo, usuario, user_id, login_desativado_em, admin, email_login')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Recusa(404, 'Pessoa não encontrada.')
  return data as Pessoa
}

/**
 * Na pessoa que é admin, só outro admin redefine a senha ou reativa o acesso (revisão do PR #235). Conferido antes
 * de tocar no Auth; o banco confere de novo (login_registrar_senha, login_definir_desativado).
 */
async function exigirAdminSeAlvoAdmin(admin: SupabaseClient, autorId: string, pessoa: Pessoa, mensagem: string) {
  if (!pessoa.admin) return
  const { data, error } = await admin.rpc('login_admin_valido', { p_autor: autorId })
  if (error) throw error
  if (data !== true) throw new Recusa(403, mensagem)
}

/** Erro de regra do banco (raise exception, código P0001) vira 409 com a mensagem em português. */
function erroDoBanco(error: { code?: string; message?: string } | null): Error {
  if (error?.code === 'P0001' && error.message) return new Recusa(409, error.message)
  return new Error(`banco: ${error?.code ?? 'desconhecido'}`)
}

function texto(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

// ---------------------------------------------------------------------------------------------
// Ações

async function criar(admin: SupabaseClient, autorId: string, corpo: Record<string, unknown>) {
  if (!DOMINIO_LOGIN) {
    console.error('logins: falta o segredo LOGIN_DOMAIN')
    throw new Recusa(500, MSG_SEM_CONFIGURACAO)
  }
  const usuario = normalizarUsuario(texto(corpo.usuario))
  const senha = texto(corpo.senha)
  const erroUsuario = validarUsuario(usuario)
  if (erroUsuario) throw new Recusa(400, erroUsuario)
  const erroSenha = validarSenha(senha)
  if (erroSenha) throw new Recusa(400, erroSenha)
  if (!ehPerfilLogin(corpo.perfil)) throw new Recusa(400, 'Escolha o perfil.')
  const perfil = corpo.perfil

  const pessoa = await buscarPessoa(admin, corpo.pessoa_id)
  if (pessoa.tipo !== 'INT') throw new Recusa(409, 'Executor externo não tem acesso ao sistema.')
  if (!pessoa.ativo) throw new Recusa(409, 'Esta pessoa está desativada.')
  if (pessoa.user_id) throw new Recusa(409, 'Esta pessoa já tem login.')

  const { data: repetido, error: erroRepetido } = await admin
    .from('pessoas')
    .select('id')
    .eq('usuario', usuario)
    .neq('id', pessoa.id)
    .limit(1)
  if (erroRepetido) throw erroRepetido
  if (repetido.length) throw new Recusa(409, 'Este usuário já existe.')

  const { data: criado, error: erroCriar } = await admin.auth.admin.createUser({
    email: `${usuario}@${DOMINIO_LOGIN}`,
    password: senha,
    email_confirm: true,
  })
  if (erroCriar || !criado.user) {
    const codigo = (erroCriar as { code?: string } | null)?.code
    if (codigo === 'email_exists' || codigo === 'user_already_exists') throw new Recusa(409, 'Este usuário já existe.')
    if (codigo === 'weak_password') throw new Recusa(400, 'Senha fraca demais. Escolha outra.')
    throw new Error(`auth: ${codigo ?? 'erro ao criar'}`)
  }

  const { error: erroVinculo } = await admin.rpc('login_vincular', {
    p_autor: autorId,
    p_pessoa: pessoa.id,
    p_user_id: criado.user.id,
    p_usuario: usuario,
    p_perfil: perfil,
  })
  if (erroVinculo) {
    // Não deixa login órfão no Auth: o usuário acabou de ser criado e não está ligado a ninguém.
    const { error: erroRemover } = await admin.auth.admin.deleteUser(criado.user.id)
    if (erroRemover) console.error('logins: falha ao remover login órfão', criado.user.id)
    throw erroDoBanco(erroVinculo)
  }
}

async function redefinirSenha(admin: SupabaseClient, autorId: string, corpo: Record<string, unknown>) {
  const senha = texto(corpo.senha)
  const erroSenha = validarSenha(senha)
  if (erroSenha) throw new Recusa(400, erroSenha)
  const pessoa = await buscarPessoa(admin, corpo.pessoa_id)
  if (pessoa.tipo !== 'INT' || !pessoa.user_id) throw new Recusa(409, 'Esta pessoa ainda não tem login.')
  await exigirAdminSeAlvoAdmin(admin, autorId, pessoa, MSG_SO_ADMIN_REDEFINE)
  // 1º o registro (auditoria: quem, de quem, quando; nunca a senha). Se ele falhar, nada muda.
  // Se o Auth falhar depois, fica o registro de uma tentativa, nunca uma troca sem registro.
  const { error: erroRegistro } = await admin.rpc('login_registrar_senha', { p_autor: autorId, p_pessoa: pessoa.id })
  if (erroRegistro) throw erroDoBanco(erroRegistro)
  const { error } = await admin.auth.admin.updateUserById(pessoa.user_id, { password: senha })
  if (error) {
    const codigo = (error as { code?: string }).code
    if (codigo === 'weak_password') throw new Recusa(400, 'Senha fraca demais. Escolha outra.')
    if (codigo === 'same_password') throw new Recusa(400, 'A nova senha é igual à atual.')
    throw new Error(`auth: ${codigo ?? 'erro ao redefinir'}`)
  }
  // 2º o aviso à pessoa (T-152 C1), só depois da troca: troca que falhou não avisa. A própria coordenação
  // trocando a sua não recebe aviso (o banco confere). Se o aviso falhar, a senha já mudou e a data em
  // Acessos continua valendo como registro: responde sucesso e deixa só o id no log.
  const { error: erroAviso } = await admin.rpc('login_avisar_senha_redefinida', {
    p_autor: autorId,
    p_pessoa: pessoa.id,
  })
  if (erroAviso) console.error('logins: falha ao avisar troca de senha', pessoa.id)
}

interface Eu {
  pessoaId: string
  userId: string
  /** E-mail do login no Auth (o interno sintético); serve só para conferir a senha atual. */
  email: string
}

/**
 * Confere a senha atual da própria pessoa no Auth (T-152 C4; extraída na T-182 sem mudar o
 * comportamento), com um cliente descartável cuja sessão é encerrada em seguida. Senha errada: 400.
 */
async function conferirSenhaAtual(admin: SupabaseClient, eu: Eu, atual: string) {
  const conferencia = createClient(URL_SUPABASE, CHAVE_PUBLICA, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: entrou, error: erroAtual } = await conferencia.auth.signInWithPassword({
    email: eu.email,
    password: atual,
  })
  if (erroAtual || !entrou.session || entrou.user?.id !== eu.userId) {
    const codigo = (erroAtual as { code?: string; status?: number } | null)?.code
    const status = (erroAtual as { status?: number } | null)?.status
    if (codigo === 'over_request_rate_limit' || status === 429)
      throw new Recusa(429, 'Muitas tentativas. Espere alguns minutos e tente de novo.')
    if (codigo === 'invalid_credentials' || status === 400) throw new Recusa(400, 'A senha atual não confere.')
    throw new Error(`auth: ${codigo ?? 'erro ao conferir a senha atual'}`)
  }
  // A sessão aberta só para conferir a senha não fica valendo.
  const { error: erroEncerrar } = await admin.auth.admin.signOut(entrou.session.access_token, 'local')
  if (erroEncerrar) console.error('logins: falha ao encerrar a sessão de conferência', eu.pessoaId)
}

/**
 * A própria pessoa troca a senha (T-152 C4). O login vem do token (nunca do corpo); a senha atual é
 * conferida no Auth antes de qualquer gravação.
 */
async function trocarMinhaSenha(admin: SupabaseClient, eu: Eu, corpo: Record<string, unknown>) {
  const atual = texto(corpo.senha_atual)
  const nova = texto(corpo.senha)
  const erros = validarTrocaDaPropriaSenha(atual, nova)
  if (erros) throw new Recusa(400, erros.atual ?? erros.nova ?? 'Pedido inválido.')

  await conferirSenhaAtual(admin, eu, atual)

  // 1º o registro (data e autor = a própria pessoa; nunca a senha). Se ele falhar, nada muda.
  const { error: erroRegistro } = await admin.rpc('login_registrar_propria_senha', { p_pessoa: eu.pessoaId })
  if (erroRegistro) throw erroDoBanco(erroRegistro)
  const { error } = await admin.auth.admin.updateUserById(eu.userId, { password: nova })
  if (error) {
    const codigo = (error as { code?: string }).code
    if (codigo === 'weak_password') throw new Recusa(400, 'Senha fraca demais. Escolha outra.')
    if (codigo === 'same_password') throw new Recusa(400, 'A nova senha precisa ser diferente da atual.')
    throw new Error(`auth: ${codigo ?? 'erro ao trocar a senha'}`)
  }
}

/** E-mail do corpo, já normalizado e validado (mesma regra do banco). */
function emailDoCorpo(corpo: Record<string, unknown>): string {
  const email = normalizarEmail(texto(corpo.email))
  const erro = validarEmail(email)
  if (erro) throw new Recusa(400, erro)
  return email
}

/**
 * A própria pessoa muda o seu e-mail de recuperação (T-182), confirmando com a senha atual. Sem aviso
 * (foi ela mesma). O login vem do token, nunca do corpo.
 */
async function meuEmail(admin: SupabaseClient, eu: Eu, corpo: Record<string, unknown>) {
  const atual = texto(corpo.senha_atual)
  if (atual === '') throw new Recusa(400, MSG_SENHA_ATUAL_VAZIA)
  const email = emailDoCorpo(corpo)
  await conferirSenhaAtual(admin, eu, atual)
  const { error } = await admin.rpc('login_definir_email', { p_autor: eu.pessoaId, p_pessoa: eu.pessoaId, p_email: email })
  if (error) throw erroDoBanco(error)
}

/** Um admin marca ou desmarca outra pessoa da coordenação como admin (T-182). O banco confere tudo de novo. */
async function definirAdmin(admin: SupabaseClient, autorId: string, corpo: Record<string, unknown>) {
  if (typeof corpo.admin !== 'boolean') throw new Recusa(400, 'Pedido inválido.')
  const pessoa = await buscarPessoa(admin, corpo.pessoa_id)
  const { error } = await admin.rpc('login_definir_admin', {
    p_autor: autorId,
    p_pessoa: pessoa.id,
    p_admin: corpo.admin,
  })
  if (error) throw erroDoBanco(error)
}

/**
 * Um admin muda o e-mail de recuperação de outra pessoa (T-182); o banco avisa a pessoa. O próprio
 * e-mail muda pelo menu, com a senha atual ("meu_email").
 */
async function definirEmail(admin: SupabaseClient, autorId: string, corpo: Record<string, unknown>) {
  const pessoa = await buscarPessoa(admin, corpo.pessoa_id)
  if (pessoa.id === autorId)
    throw new Recusa(409, 'O seu e-mail de recuperação muda no menu, em "Meu e-mail de recuperação".')
  const email = emailDoCorpo(corpo)
  const { error } = await admin.rpc('login_definir_email', { p_autor: autorId, p_pessoa: pessoa.id, p_email: email })
  if (error) throw erroDoBanco(error)
}

async function desativar(admin: SupabaseClient, autorId: string, corpo: Record<string, unknown>) {
  const pessoa = await buscarPessoa(admin, corpo.pessoa_id)
  const { count, error: erroContagem } = await admin
    .from('pessoas')
    .select('id', { count: 'exact', head: true })
    .eq('tipo', 'INT')
    .eq('ativo', true)
    .eq('perfil', 'coordenacao')
    .not('user_id', 'is', null)
    .is('login_desativado_em', null)
  if (erroContagem) throw erroContagem
  const recusa = podeDesativarLogin({ autorId, alvo: pessoa, coordenacoesComLoginAtivo: count ?? 0 })
  if (recusa) throw new Recusa(409, recusa)

  // 1º o banco (corta a RLS na hora e confere de novo, com trava), depois o Auth.
  const { error: erroBanco } = await admin.rpc('login_definir_desativado', {
    p_autor: autorId,
    p_pessoa: pessoa.id,
    p_desativado: true,
  })
  if (erroBanco) throw erroDoBanco(erroBanco)

  const { error: erroBanir } = await admin.auth.admin.updateUserById(pessoa.user_id!, { ban_duration: BANIDO })
  if (erroBanir) {
    const { error: erroDesfazer } = await admin.rpc('login_definir_desativado', {
      p_autor: autorId,
      p_pessoa: pessoa.id,
      p_desativado: false,
    })
    if (erroDesfazer) console.error('logins: falha ao desfazer a desativação', pessoa.id)
    throw new Error('auth: erro ao banir')
  }
}

async function reativar(admin: SupabaseClient, autorId: string, corpo: Record<string, unknown>) {
  const pessoa = await buscarPessoa(admin, corpo.pessoa_id)
  if (pessoa.tipo !== 'INT' || !pessoa.user_id) throw new Recusa(409, 'Esta pessoa ainda não tem login.')
  // Antes de tirar o bloqueio no Auth: uma recusa do banco depois deixaria o login desbloqueado no Auth.
  if (pessoa.login_desativado_em) await exigirAdminSeAlvoAdmin(admin, autorId, pessoa, MSG_SO_ADMIN_REATIVA)
  const { error: erroAuth } = await admin.auth.admin.updateUserById(pessoa.user_id, { ban_duration: 'none' })
  if (erroAuth) throw new Error('auth: erro ao reativar')
  const { error: erroBanco } = await admin.rpc('login_definir_desativado', {
    p_autor: autorId,
    p_pessoa: pessoa.id,
    p_desativado: false,
  })
  if (erroBanco) {
    // O banco recusou (ex.: outra pessoa tirou a marca de admin de quem chama no meio): o acesso continua
    // desativado, então o bloqueio no Auth volta.
    if (pessoa.login_desativado_em) {
      const { error: erroBanir } = await admin.auth.admin.updateUserById(pessoa.user_id, { ban_duration: BANIDO })
      if (erroBanir) console.error('logins: falha ao refazer o bloqueio', pessoa.id)
    }
    throw erroDoBanco(erroBanco)
  }
}

// ---------------------------------------------------------------------------------------------
// Entrada

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabecalhos(req) })
  if (req.method !== 'POST') return responder(req, 405, { erro: 'Método não permitido.' })

  let acao = '-'
  try {
    if (!URL_SUPABASE || !CHAVE_PUBLICA || !CHAVE_SERVICO) {
      console.error('logins: configuração incompleta (URL ou chaves)')
      return responder(req, 500, { erro: MSG_SEM_CONFIGURACAO })
    }

    // 1. Quem chama: token válido no Auth.
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return responder(req, 401, { erro: 'Entre de novo no sistema.' })
    const comoQuemChama = createClient(URL_SUPABASE, CHAVE_PUBLICA, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const { data: usuarioAuth, error: erroToken } = await comoQuemChama.auth.getUser(token)
    if (erroToken || !usuarioAuth.user) return responder(req, 401, { erro: 'Entre de novo no sistema.' })

    // 2. Tem acesso ativo (mesma regra das políticas RLS)?
    const { data: autorId, error: erroAutor } = await comoQuemChama.rpc('pessoa_atual_id')
    if (erroAutor) throw erroAutor

    // 3. Corpo (nunca vai para o log: tem senha).
    let corpo: Record<string, unknown>
    try {
      const lido = await req.json()
      if (!lido || typeof lido !== 'object' || Array.isArray(lido)) throw new Error()
      corpo = lido as Record<string, unknown>
    } catch {
      return responder(req, 400, { erro: 'Pedido inválido.' })
    }
    acao = texto(corpo.acao)

    // 4. Ações da própria pessoa: qualquer perfil com acesso ativo. Ações de admin: só admin (T-182).
    //    As demais: só coordenação.
    const propria = ACOES_PROPRIAS.has(acao)
    const deAdmin = ACOES_DE_ADMIN.has(acao)
    const recusaPerfil = deAdmin ? MSG_SO_ADMIN : 'Só a coordenação gerencia os acessos.'
    if (typeof autorId !== 'string')
      return responder(req, 403, { erro: propria ? 'Seu acesso não está ativo.' : recusaPerfil })
    if (!propria) {
      const { data: autorizado, error: erroPerfil } = await comoQuemChama.rpc(deAdmin ? 'eh_admin' : 'eh_coordenacao')
      if (erroPerfil) throw erroPerfil
      if (autorizado !== true) return responder(req, 403, { erro: recusaPerfil })
    }

    // 5. Daqui em diante, a chave de serviço.
    const admin = createClient(URL_SUPABASE, CHAVE_SERVICO, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const emailDoLogin = usuarioAuth.user.email
    if (propria && !emailDoLogin)
      return responder(req, 409, {
        erro:
          acao === 'trocar_minha_senha'
            ? 'Este login não tem como trocar a senha. Fale com a coordenação.'
            : 'Este login não tem como confirmar a senha. Fale com a coordenação.',
      })
    const eu: Eu = { pessoaId: autorId, userId: usuarioAuth.user.id, email: emailDoLogin ?? '' }
    switch (acao) {
      case 'trocar_minha_senha':
        await trocarMinhaSenha(admin, eu, corpo)
        break
      case 'meu_email':
        await meuEmail(admin, eu, corpo)
        break
      case 'definir_admin':
        await definirAdmin(admin, autorId, corpo)
        break
      case 'definir_email':
        await definirEmail(admin, autorId, corpo)
        break
      case 'criar':
        await criar(admin, autorId, corpo)
        break
      case 'redefinir_senha':
        await redefinirSenha(admin, autorId, corpo)
        break
      case 'desativar':
        await desativar(admin, autorId, corpo)
        break
      case 'reativar':
        await reativar(admin, autorId, corpo)
        break
      default:
        return responder(req, 400, { erro: 'Ação desconhecida.' })
    }
    // Rastro sem senha: ação, quem fez e de quem (ids).
    console.log('logins: ok', acao, 'autor', autorId, 'pessoa', propria ? autorId : texto(corpo.pessoa_id))
    return responder(req, 200, { ok: true })
  } catch (e) {
    if (e instanceof Recusa) return responder(req, e.status, { erro: e.message })
    // Só a ação e o tipo do erro; nunca o corpo nem a senha.
    console.error('logins: erro inesperado', acao, e instanceof Error ? e.message : 'desconhecido')
    return responder(req, 500, { erro: 'Não foi possível concluir. Tente de novo.' })
  }
})
