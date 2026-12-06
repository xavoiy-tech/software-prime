// Casos de funções do teste de permissões (T-04): funções executáveis por `authenticated` ou só pela chave de serviço.
// Chamadas SEM efeito: as que gravam (salvar_*, login_*) recebem dado inválido de propósito e recusam antes de gravar.
//
//   executam   perfis que passam da autorização (a função executa, ou recusa só o dado inválido, P0001)
//   verifica   (perfil, valor) => texto do problema, ou nulo; confere o valor devolvido
//   semSucesso a chamada nunca pode terminar com sucesso (se terminar, a função gravou: o teste para)
// Sem login e todos os não listados em `executam` precisam ser recusados (42501).

const C = ['coordenacao']
const CCF = ['coordenacao', 'comercial', 'financeiro']
const COM_LOGIN = ['coordenacao', 'comercial', 'financeiro', 'executor', 'inativo']
const NINGUEM = []
const ZERO = '00000000-0000-0000-0000-000000000000'

const perfilEsperado = {
  coordenacao: 'coordenacao',
  comercial: 'comercial',
  financeiro: 'financeiro',
  executor: 'executor',
}

export const FUNCOES = [
  {
    funcao: 'perfil_atual',
    migracao: '20261206170000_logins.sql',
    args: {},
    executam: COM_LOGIN,
    // desativado: a função devolve nulo (perde tudo)
    verifica: (perfil, v) =>
      (perfilEsperado[perfil] ?? null) === v ? null : `devolveu ${v === null ? 'nulo' : 'outro perfil'} para ${perfil}`,
  },
  {
    funcao: 'eh_coordenacao',
    migracao: '20261205000000_fundacao.sql',
    args: {},
    executam: COM_LOGIN,
    verifica: (perfil, v) => (v === (perfil === 'coordenacao') ? null : `devolveu ${v} para ${perfil}`),
  },
  {
    funcao: 'pessoa_atual_id',
    migracao: '20261206170000_logins.sql',
    args: {},
    executam: COM_LOGIN,
    verifica: (perfil, v) =>
      perfil === 'inativo' ? (v === null ? null : 'devolveu id para a pessoa desativada') : v ? null : 'devolveu nulo',
  },
  {
    funcao: 'tem_perfil',
    migracao: '20261206120000_equipe_interna.sql',
    args: { perfis: '{coordenacao,financeiro}' },
    executam: COM_LOGIN,
    verifica: (perfil, v) => {
      const esperado = perfil === 'coordenacao' || perfil === 'financeiro'
      return v === esperado ? null : `devolveu ${v} para ${perfil}`
    },
  },
  {
    funcao: 'faixas_validas',
    migracao: '20261206150100_externos.sql',
    args: { f: [] },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (typeof v === 'boolean' ? null : 'não devolveu verdadeiro/falso'),
  },
  {
    funcao: 'salvar_pessoa_interna',
    migracao: '20261206120000_equipe_interna.sql',
    args: { p_pessoa: {} },
    executam: C,
    semSucesso: true,
  },
  {
    funcao: 'salvar_pessoa_externa',
    migracao: '20261206150100_externos.sql',
    args: { p_pessoa: {}, p_externo: {} },
    executam: C,
    provisorio: ['financeiro'], // T-20 #10: o financeiro grava externos?
    semSucesso: true,
  },
  {
    funcao: 'salvar_cliente',
    migracao: '20261206160000_clientes.sql',
    args: { dados: {} },
    executam: CCF, // financeiro provisório (T-20 #10)
    provisorio: ['financeiro'],
    semSucesso: true,
  },
  // Só a chave de serviço (Edge Function `logins`, T-19): nenhum perfil nem o visitante pode chamar.
  {
    funcao: 'login_autor_valido',
    migracao: '20261206170000_logins.sql',
    args: { p_autor: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
  {
    funcao: 'login_vincular',
    migracao: '20261206170000_logins.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO, p_user_id: ZERO, p_usuario: 'x', p_perfil: 'executor' },
    executam: NINGUEM,
    semSucesso: true,
  },
  {
    funcao: 'login_definir_desativado',
    migracao: '20261206170000_logins.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO, p_desativado: true },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-42: só a chave de serviço (importação, T-23). Dado inválido (número 0, motivo vazio) para nunca gravar.
  // proximo_numero e as funções internas da numeração não têm grant para ninguém (só funções do banco chamam).
  {
    funcao: 'liberar_numero',
    migracao: '20261206180000_numeracao.sql',
    args: { p_tipo: 'job', p_numero: 0, p_motivo: '' },
    executam: NINGUEM,
    semSucesso: true,
  },
  // T-51: gravação do orçamento. Envio vazio: a autorização passa (coordenação e comercial) e a função recusa
  // "Escolha um cliente." (P0001) antes de gravar qualquer coisa.
  {
    funcao: 'salvar_orcamento',
    migracao: '20261206190100_salvar_orcamento.sql',
    args: { dados: {} },
    executam: ['coordenacao', 'comercial'],
    semSucesso: true,
  },
  // Só verdadeiro/falso (a política de alteração do cabeçalho a chama com o papel de quem está logado).
  {
    funcao: 'orcamento_tem_job',
    migracao: '20261206190000_orcamentos.sql',
    args: { p_orcamento_id: ZERO },
    executam: COM_LOGIN,
    verifica: (_perfil, v) => (v === false ? null : `devolveu ${v}`),
  },
  {
    funcao: 'login_registrar_senha',
    migracao: '20261206170100_logins_senha.sql',
    args: { p_autor: ZERO, p_pessoa: ZERO },
    executam: NINGUEM,
    semSucesso: true,
  },
]

/** Funções executáveis que não precisam de caso, com o motivo (vazio hoje). */
export const FUNCOES_ISENTAS = {}
