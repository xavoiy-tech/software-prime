// Contexto dos dados de teste: clientes Supabase, logins de teste e consulta de tabelas (T-107).
// Só é chamado DEPOIS da trava (validarAlvo). Dois clientes:
//   admin  = chave de serviço (pessoas e família, id_legado, logins). Nunca apaga: não tem delete.
//   coord  = login de teste da coordenação + chave pública, exatamente como o app (feriados, configurações...).

import { createClient } from '@supabase/supabase-js'
import { entrarComoCoordenacao } from './entrada-coordenacao.mjs'
import { PESSOAS_EQUIPE } from './fixtures/equipe.mjs'
import { ehMarcadorDeTeste, garantirPessoas, marcador } from './pessoas.mjs'
import { lancar, tabelaAusente } from './sincronia.mjs'

const SEM_SESSAO = { auth: { persistSession: false, autoRefreshToken: false } }
export const SENHA_MINIMA = 12
/** Bloqueio de login equivalente a "para sempre" (100 anos). */
const BLOQUEIO = '876000h'

export function criarContexto({ valores, senha, modo, relatorio }) {
  const url = valores.VITE_SUPABASE_URL.trim()
  const dominio = valores.VITE_LOGIN_DOMAIN?.trim() || 'usuarios.prime.interno'
  const admin = createClient(url, valores.SUPABASE_SERVICE_ROLE_KEY.trim(), SEM_SESSAO)
  const emailDe = (usuario) => `${usuario}@${dominio}`

  const logins = new Map()
  let coordenacao = null

  async function acharUsuarioAuth(email) {
    for (let pagina = 1; pagina <= 50; pagina++) {
      const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: 200 })
      if (error) lancar(error, 'Listar logins')
      const achado = data.users.find((u) => u.email === email)
      if (achado) return achado
      if (data.users.length < 200) return null
    }
    return null
  }

  const raiz = {
    admin,
    modo,
    relatorio,
    somar: (n) => relatorio.somar('base', n),
    aviso: (t) => relatorio.aviso('base', t),
    emailDe,

    paraBloco(nome) {
      return { ...raiz, bloco: nome, somar: (n) => relatorio.somar(nome, n), aviso: (t) => relatorio.aviso(nome, t) }
    },

    /** Cria (ou reaproveita) o login de teste, com a senha de teste e sem bloqueio. Devolve o id do login. */
    async garantirLogin(usuario) {
      if (logins.has(usuario)) return logins.get(usuario)
      const email = emailDe(usuario)
      const existente = await acharUsuarioAuth(email)
      let id
      if (existente) {
        const { error } = await admin.auth.admin.updateUserById(existente.id, {
          password: senha,
          ban_duration: 'none',
          email_confirm: true,
        })
        if (error) lancar(error, `Atualizar o login ${usuario}`)
        id = existente.id
        relatorio.somar('logins de teste', { semMudanca: 1 })
      } else {
        const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true })
        if (error) lancar(error, `Criar o login ${usuario}`)
        id = data.user.id
        relatorio.somar('logins de teste', { criados: 1 })
      }
      logins.set(usuario, id)
      return id
    },

    /** Bloqueia o login de teste (limpeza). Não apaga. Devolve true se mudou algo. */
    async bloquearLogin(userId) {
      const { data, error } = await admin.auth.admin.getUserById(userId)
      if (error) lancar(error, 'Ler login')
      const ate = data.user?.banned_until
      if (ate && new Date(ate) > new Date()) return false
      const { error: erroBloqueio } = await admin.auth.admin.updateUserById(userId, { ban_duration: BLOQUEIO })
      if (erroBloqueio) lancar(erroBloqueio, 'Bloquear login')
      return true
    },

    /** Cliente logado como a coordenação de teste (as permissões do app valem). */
    async coord() {
      if (coordenacao) return coordenacao
      const fixture = PESSOAS_EQUIPE.find((p) => p.perfil === 'coordenacao' && p.usuario)
      if (modo === 'semear') {
        // Garante o login e a pessoa de coordenação antes de entrar (nesta etapa vale a chave de serviço).
        await garantirPessoas(raiz.paraBloco('logins de teste'), [fixture])
      }
      const cliente = createClient(url, valores.VITE_SUPABASE_ANON_KEY.trim(), SEM_SESSAO)
      const email = emailDe(fixture.usuario)
      const resultado = await entrarComoCoordenacao({
        modo,
        entrar: () => cliente.auth.signInWithPassword({ email, password: senha }),
        pessoaAtiva: async () => {
          const { data, error } = await admin
            .from('pessoas')
            .select('ativo')
            .eq('id_legado', marcador(fixture.chave))
            .maybeSingle()
          if (error) lancar(error, 'Ler a coordenação de teste')
          return data?.ativo === true
        },
        corrigirSenha: async () => {
          const existente = await acharUsuarioAuth(email)
          if (!existente) return
          const { error } = await admin.auth.admin.updateUserById(existente.id, {
            password: senha,
            ban_duration: 'none',
          })
          if (error) lancar(error, 'Ajustar a senha do login de teste')
        },
      })
      if (resultado.pular) {
        const e = new Error('a coordenação de teste já foi limpa; nada a fazer nestes blocos')
        e.pular = true
        throw e
      }
      if (resultado.erro) throw new Error(resultado.erro)
      coordenacao = cliente
      return cliente
    },

    /** Existe uma pessoa da coordenação ativa, com login, que NÃO é de teste (nem do teste de permissões)? (O banco exige uma sempre.) */
    async haCoordenacaoReal() {
      const { data, error } = await admin
        .from('pessoas')
        .select('id_legado')
        .eq('tipo', 'INT')
        .eq('ativo', true)
        .eq('perfil', 'coordenacao')
        .not('user_id', 'is', null)
      if (error) lancar(error, 'Ler a coordenação')
      return data.some((p) => !ehMarcadorDeTeste(p.id_legado))
    },

    /** A tabela existe na homologação? (Falta de permissão conta como "existe".) */
    async tabelaExiste(tabela) {
      const { error } = await admin.from(tabela).select('*').limit(0)
      return !tabelaAusente(error)
    },
  }
  return raiz
}
