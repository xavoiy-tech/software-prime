// Logins da equipe interna (T-19): normalização e validação do usuário, senha mínima, perfil
// sugerido pela função, situação do acesso e quem pode ser desativado.
// Regras: PROJECT.md (login por usuário + senha, sem cadastro aberto), docs/03 (perfis; externo sem
// acesso), supabase/config.jsonc (senha mínima de 8), docs/12 §5 bug 10 (nada por primeiro nome).
// Módulo puro e SEM imports: a Edge Function `logins` (Deno) usa as mesmas funções.

export type PerfilLogin = 'coordenacao' | 'comercial' | 'financeiro' | 'executor'
/**
 * sem_login: ainda sem login; sem_perfil: tem login, mas sem perfil gravado na Equipe ("Sem acesso"
 * lá), então não entra em nada; ativo; desativado (pela tela Acessos).
 */
export type SituacaoLogin = 'sem_login' | 'sem_perfil' | 'ativo' | 'desativado'

export const PERFIS_LOGIN: readonly PerfilLogin[] = ['coordenacao', 'comercial', 'financeiro', 'executor']

export const SENHA_MINIMA = 8
const USUARIO_VALIDO = /^[a-z0-9][a-z0-9._-]{1,29}$/

export const MSG_PROPRIO_LOGIN = 'Você não pode desativar o seu próprio acesso.'
export const MSG_ULTIMA_COORDENACAO_LOGIN =
  'O sistema precisa de pelo menos uma pessoa da coordenação com acesso ativo.'
export const MSG_JA_DESATIVADO = 'Este acesso já está desativado.'
export const MSG_SEM_LOGIN = 'Esta pessoa ainda não tem login.'

/** Minúsculas, sem acento e sem espaços nas pontas: "  Júnia " → "junia". */
export function normalizarUsuario(texto: string): string {
  return texto.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

/** null = válido. De 2 a 30 caracteres: letras, números, ponto, hífen e sublinhado; começa por letra ou número. */
export function validarUsuario(texto: string): string | null {
  const u = normalizarUsuario(texto)
  if (u === '') return 'Informe o usuário.'
  if (u.length < 2) return 'O usuário precisa ter pelo menos 2 caracteres.'
  if (u.length > 30) return 'O usuário pode ter no máximo 30 caracteres.'
  if (!USUARIO_VALIDO.test(u))
    return 'Use só letras, números, ponto, hífen ou sublinhado, começando por letra ou número (sem espaço nem @).'
  return null
}

/** null = válida. Mínimo de 8 caracteres e não pode ser só espaços. */
export function validarSenha(senha: string): string | null {
  if (senha.trim() === '') return 'Informe a senha.'
  if (senha.length < SENHA_MINIMA) return `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`
  return null
}

export function ehPerfilLogin(valor: unknown): valor is PerfilLogin {
  return typeof valor === 'string' && (PERFIS_LOGIN as readonly string[]).includes(valor)
}

// Perfil vinha da função no protótipo (FUNCOES, ehMestre); aqui é só a sugestão inicial.
const PERFIL_POR_FUNCAO: Record<string, PerfilLogin> = {
  'gerente de projetos': 'coordenacao',
  coordenacao: 'coordenacao',
  comercial: 'comercial',
  financeiro: 'financeiro',
}

/** Perfil sugerido ao criar o login; a coordenação pode trocar. Função desconhecida ou vazia → executor. */
export function perfilSugerido(funcao: string | null | undefined): PerfilLogin {
  const chave = normalizarUsuario(funcao ?? '').replace(/\s+/g, ' ')
  return PERFIL_POR_FUNCAO[chave] ?? 'executor'
}

/**
 * Perfil inicial do "Criar login": o já gravado na Equipe; só sem ele, a sugestão pela função.
 * Assim nunca se troca sem querer um perfil escolhido antes (ex.: Financeiro por Executor).
 */
export function perfilInicial(perfilGravado: PerfilLogin | null, funcao: string | null | undefined): PerfilLogin {
  return perfilGravado ?? perfilSugerido(funcao)
}

export interface PessoaLogin {
  tipo: 'INT' | 'EXT'
  perfil: PerfilLogin | null
  user_id: string | null
  login_desativado_em: string | null
}

/**
 * Situação do acesso; externo não tem login (null, não aparece na tela). Login sem perfil não
 * entra em nada (perfil_atual() nulo): é "sem_perfil", nunca "ativo".
 */
export function situacaoLogin(p: PessoaLogin): SituacaoLogin | null {
  if (p.tipo !== 'INT') return null
  if (!p.user_id) return 'sem_login'
  if (p.login_desativado_em) return 'desativado'
  return p.perfil ? 'ativo' : 'sem_perfil'
}

export interface AlvoDesativacao extends PessoaLogin {
  id: string
  ativo: boolean
}

/**
 * null = pode desativar. Recusa: sem login, já desativado, o próprio login e o último login ativo
 * de coordenação. `coordenacoesComLoginAtivo` conta as pessoas internas ativas com perfil
 * coordenação, login ligado e não desativado (incluindo o alvo, se for uma delas).
 */
export function podeDesativarLogin({
  autorId,
  alvo,
  coordenacoesComLoginAtivo,
}: {
  autorId: string
  alvo: AlvoDesativacao
  coordenacoesComLoginAtivo: number
}): string | null {
  const situacao = situacaoLogin(alvo)
  if (situacao === null || situacao === 'sem_login') return MSG_SEM_LOGIN
  if (situacao === 'desativado') return MSG_JA_DESATIVADO
  if (alvo.id === autorId) return MSG_PROPRIO_LOGIN
  if (alvo.perfil === 'coordenacao' && alvo.ativo && coordenacoesComLoginAtivo <= 1) return MSG_ULTIMA_COORDENACAO_LOGIN
  return null
}
