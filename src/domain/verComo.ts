// "Ver como" (T-102, N-70): a coordenação vê o sistema como outra pessoa da equipe, sem gravar nada.
// Regras: docs/03 (só a coordenação usa); docs/12 §5 bug 9 (no protótipo o modo deixava gravar por engano);
// protótipo `verComo`/`ehCoordReal` l. 400, seletor l. 632, faixa l. 633, `savePed` l. 1403 (texto do aviso).
// A sessão continua sendo a da coordenação: o bloqueio é no navegador e serve para evitar gravação por engano.

import type { Perfil, TipoPessoa } from './equipe'

/** Funções do banco que só leem: passam no modo. */
export const FUNCOES_DE_LEITURA = ['meus_avisos', 'minhas_tarefas', 'meu_historico', 'orcamento_tem_job'] as const

/** Funções do banco que gravam: bloqueadas no modo. Toda função chamada pelo código está numa das duas
 * listas (conferido por verComo.guarda.test.ts). */
export const FUNCOES_DE_GRAVACAO = [
  'acrescentar_solicitante',
  'aprovar_orcamento',
  'arquivar_orcamento',
  'concluir_parte',
  'confirmar_job_criado',
  'criar_cliente_pendente',
  'criar_externo_pendente',
  'descartar_orcamento',
  'desfazer_aprovacao',
  'entrar_standby',
  'iniciar_parte',
  'marcar_avisos_lidos',
  'marcar_documento_final_recebido',
  'marcar_enviado',
  'pausar_parte',
  'priorizar_parte',
  'prorrogar_standby',
  'reabrir_orcamento',
  'receber_documento_final',
  'registrar_documento_orcamento',
  'reservar_numero_orcamento',
  'retomar_parte',
  'sair_standby',
  'salvar_alocacao',
  'salvar_cliente',
  'salvar_conclusoes',
  'salvar_orcamento',
  'salvar_padrao_cartorio',
  'salvar_pessoa_externa',
  'salvar_pessoa_interna',
  'tirar_prioridade',
] as const

export const CODIGO_VER_COMO = 'VER_COMO'
export const MENSAGEM_VER_COMO = 'Modo Ver como: nada é salvo.'

const METODOS_DE_LEITURA = new Set(['GET', 'HEAD', 'OPTIONS'])
const LEITURA = new Set<string>(FUNCOES_DE_LEITURA)

export interface PedidoDeRede {
  metodo: string
  url: string
  /** Endereço do Supabase (VITE_SUPABASE_URL). */
  baseSupabase: string
}

/** Caminho do pedido relativo ao Supabase; null se o pedido não for para o Supabase (ou a URL não abrir). */
function caminhoNoSupabase(url: string, base: string): string | null {
  try {
    const b = new URL(base)
    const u = new URL(url, b)
    if (u.origin !== b.origin) return null
    const prefixo = b.pathname.replace(/\/+$/, '')
    if (prefixo && !u.pathname.startsWith(`${prefixo}/`)) return null
    return u.pathname.slice(prefixo.length)
  } catch {
    return null
  }
}

/**
 * O pedido pode sair do navegador com o modo ligado? Padrão: não.
 * Passam: leituras (GET, HEAD, OPTIONS) fora das Edge Functions; o login (`/auth/v1/`: entrar, renovar, sair); e as
 * funções do banco de `FUNCOES_DE_LEITURA`. Todo o resto é gravação.
 */
export function pedidoPermitidoNoVerComo({ metodo, url, baseSupabase }: PedidoDeRede): boolean {
  const m = metodo.toUpperCase()
  const caminho = caminhoNoSupabase(url, baseSupabase)
  // Edge Function (criar login, redefinir senha...) nunca passa, em método nenhum.
  if (caminho?.startsWith('/functions/v1/')) return false
  // Função do banco, em qualquer método: só as de leitura.
  if (caminho?.startsWith('/rest/v1/rpc/')) {
    const nome = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(caminho)?.[1]
    return (m === 'POST' || METODOS_DE_LEITURA.has(m)) && nome !== undefined && LEITURA.has(decodificar(nome))
  }
  if (METODOS_DE_LEITURA.has(m)) return true
  if (caminho === null) return false
  return caminho.startsWith('/auth/v1/')
}

function decodificar(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Erro devolvido pelo bloqueio: o do banco (`code`) ou o já traduzido das funções do orçamento (`codigo`). */
export function ehBloqueioDoVerComo(erro: unknown): boolean {
  if (typeof erro !== 'object' || erro === null) return false
  const e = erro as { code?: unknown; codigo?: unknown }
  return e.code === CODIGO_VER_COMO || e.codigo === CODIGO_VER_COMO
}

/** Só quem É coordenação (perfil real do login, não o perfil visto) usa o "Ver como". */
export function podeUsarVerComo(perfilReal: Perfil | null | undefined): boolean {
  return perfilReal === 'coordenacao'
}

export interface PessoaDoVerComo {
  id: string
  nome: string
  tipo: TipoPessoa
  perfil: Perfil | null
  ativo: boolean
  /** Login ligado; null = sem login. */
  userId: string | null
  loginDesativadoEm: string | null
}

/** Quem aparece no seletor: internas, ativas, com login ativo e perfil, menos a própria; por nome. */
export function pessoasParaVerComo<T extends PessoaDoVerComo>(
  pessoas: readonly T[],
  euId: string,
): (T & { perfil: Perfil })[] {
  return pessoas
    .filter(
      (p): p is T & { perfil: Perfil } =>
        p.id !== euId && p.tipo === 'INT' && p.ativo && p.perfil !== null && !!p.userId && !p.loginDesativadoEm,
    )
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}
