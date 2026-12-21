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

const USUARIO_MAXIMO = 30

/**
 * Sugestão de usuário a partir de um nome ou do que foi digitado: minúsculas, sem acento, partes
 * separadas por ponto ("Chiquinha Madruga" → "chiquinha.madruga"). Nome longo demais fica com o
 * primeiro e o último nome. Pode sair vazia (ex.: só símbolos); a validação continua valendo.
 */
export function sugerirUsuario(texto: string): string {
  const partes = normalizarUsuario(texto)
    .split(/[\s.]+/)
    .map((p) => p.replace(/[^a-z0-9_-]/g, '').replace(/^[_-]+|[_-]+$/g, ''))
    .filter(Boolean)
  let u = partes.join('.')
  if (u.length > USUARIO_MAXIMO && partes.length > 1) u = `${partes[0]}.${partes[partes.length - 1]}`
  return u.slice(0, USUARIO_MAXIMO).replace(/[._-]+$/, '')
}

/** Complemento da mensagem com a sugestão corrigida, quando ela for válida. */
function comSugestao(texto: string, mensagem: string): string {
  const s = sugerirUsuario(texto)
  return USUARIO_VALIDO.test(s) ? `${mensagem}: ${s}` : `${mensagem}.`
}

/**
 * null = válido. De 2 a 30 caracteres: letras, números, ponto, hífen e sublinhado; começa por letra
 * ou número. As mensagens trazem a sugestão corrigida ("Sem espaço. Use ponto no lugar: ana.paula").
 */
export function validarUsuario(texto: string): string | null {
  const u = normalizarUsuario(texto)
  if (u === '') return 'Informe o usuário.'
  if (/\s/.test(u)) return comSugestao(texto, 'Sem espaço. Use ponto no lugar')
  if (u.length < 2) return 'O usuário precisa ter pelo menos 2 letras ou números.'
  if (u.length > USUARIO_MAXIMO) return comSugestao(texto, `No máximo ${USUARIO_MAXIMO} caracteres. Sugestão`)
  if (!USUARIO_VALIDO.test(u))
    return comSugestao(texto, 'Só letras, números, ponto, hífen ou sublinhado, começando por letra ou número. Sugestão')
  return null
}

/** null = válida. Mínimo de 8 caracteres e não pode ser só espaços. */
export function validarSenha(senha: string): string | null {
  if (senha.trim() === '') return 'Informe a senha.'
  if (senha.length < SENHA_MINIMA) return `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`
  return null
}

export const MSG_SENHA_ATUAL_VAZIA = 'Informe a senha atual.'
export const MSG_SENHA_IGUAL = 'A nova senha precisa ser diferente da atual.'

/**
 * "Trocar minha senha" (T-152 C4): null = pode enviar. Senão, a mensagem de cada campo (null no campo sem erro).
 * A nova segue a mesma regra de qualquer senha (`validarSenha`) e não pode repetir a atual.
 */
export function validarTrocaDaPropriaSenha(
  atual: string,
  nova: string,
): { atual: string | null; nova: string | null } | null {
  const erroAtual = atual === '' ? MSG_SENHA_ATUAL_VAZIA : null
  const erroNova = validarSenha(nova) ?? (atual !== '' && nova === atual ? MSG_SENHA_IGUAL : null)
  return erroAtual || erroNova ? { atual: erroAtual, nova: erroNova } : null
}

/**
 * Linha da tela Acessos com a última troca de senha (T-152 C2): "Senha trocada em 16/12/2026 por Fernanda".
 * Data no fuso de São Paulo. Sem data (nunca trocada pelo sistema), vazio; sem nome, só a data.
 */
export function textoSenhaTrocada(em: string | null | undefined, porNome: string | null | undefined): string {
  if (!em) return ''
  const d = new Date(em)
  if (Number.isNaN(d.getTime())) return ''
  const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(d)
  const nome = (porNome ?? '').trim()
  return nome ? `Senha trocada em ${data} por ${nome}` : `Senha trocada em ${data}`
}

// ---------------------------------------------------------------------------------------------
// E-mail de recuperação e marca de admin (T-182, Parte 1)

export const MSG_EMAIL_VAZIO = 'Informe o e-mail.'
export const MSG_EMAIL_INVALIDO = 'Confira o e-mail.'
/** O mesmo formato do check do banco (`pessoas_email_login_valido`): algo@algo.algo, sem espaço. */
const EMAIL_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Sem espaços nas pontas e em minúsculas: "  Ana@Gmail.COM " → "ana@gmail.com" (como o banco grava). */
export function normalizarEmail(texto: string): string {
  return texto.trim().toLowerCase()
}

/** null = válido. Vazio: "Informe o e-mail."; fora do formato algo@algo.algo: "Confira o e-mail." */
export function validarEmail(texto: string): string | null {
  const e = normalizarEmail(texto)
  if (e === '') return MSG_EMAIL_VAZIO
  return EMAIL_VALIDO.test(e) ? null : MSG_EMAIL_INVALIDO
}

/**
 * E-mail mascarado para avisos e confirmações: "ana.souza@gmail.com" → "a***@gmail.com". Igual ao que o banco grava no
 * aviso. Texto sem "@" (ou começando por "@") vira só "***".
 */
export function mascararEmail(email: string): string {
  const e = normalizarEmail(email)
  const arroba = e.indexOf('@')
  if (arroba <= 0) return '***'
  return `${e[0]}***${e.slice(arroba)}`
}

export interface PessoaComMarca extends PessoaLogin {
  id: string
  ativo: boolean
  admin: boolean
}

export interface AcoesDeAdmin {
  tornarAdmin: boolean
  tirarAdmin: boolean
  mudarEmail: boolean
}

const NENHUMA_ACAO: AcoesDeAdmin = { tornarAdmin: false, tirarAdmin: false, mudarEmail: false }

/**
 * Botões de admin numa linha de Acessos (só conveniência: o banco confere de novo). Quem não é admin não vê nenhum.
 * "Tornar admin" e "Tirar admin": só em linhas da coordenação com acesso ativo; ninguém tira a própria marca.
 * "Mudar e-mail de recuperação": em quem tem login, menos a própria linha (o próprio e-mail muda no menu, com a senha).
 */
export function acoesDeAdmin(eu: { id: string; admin?: boolean | null }, p: PessoaComMarca): AcoesDeAdmin {
  if (!eu.admin || p.tipo !== 'INT') return NENHUMA_ACAO
  const coordenacaoAtiva = p.ativo && p.perfil === 'coordenacao' && situacaoLogin(p) === 'ativo'
  const propria = p.id === eu.id
  return {
    tornarAdmin: coordenacaoAtiva && !p.admin,
    tirarAdmin: coordenacaoAtiva && p.admin && !propria,
    mudarEmail: !!p.user_id && !propria,
  }
}

export const MSG_SO_ADMIN_DESATIVA = 'Só um admin desativa o acesso de outro admin.'
export const MSG_SO_ADMIN_REATIVA = 'Só um admin reativa o acesso de outro admin.'
export const MSG_SO_ADMIN_REDEFINE = 'Só um admin redefine a senha de outro admin.'

/**
 * Redefinir senha, desativar e reativar na linha de um admin: só outro admin (revisão do PR #235). Em linha de quem
 * não é admin, qualquer coordenação. Só esconde os botões: o banco e a Edge Function recusam do mesmo jeito.
 */
export function podeMexerNoAcesso(eu: { admin?: boolean | null }, p: { admin: boolean }): boolean {
  return !p.admin || !!eu.admin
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
