// "Ver como" (T-102, N-70): a coordenação vê o sistema como outra pessoa da equipe, sem gravar nada.
// Regras: docs/03 (só a coordenação usa); docs/12 §5 bug 9 (no protótipo o modo deixava gravar por engano);
// protótipo `verComo`/`ehCoordReal` l. 400, seletor l. 632, faixa l. 633, `savePed` l. 1403 (texto do aviso).
// A sessão continua sendo a da coordenação: o bloqueio é no navegador e serve para evitar gravação por engano.

import type { Perfil, TipoPessoa } from './equipe'

/** Funções do banco que só leem: passam no modo. */
export const FUNCOES_DE_LEITURA = [
  'destinos_com_etapas_dos_jobs',
  'estrutura_do_job_para_mudanca',
  'fila_do_executor',
  'historico_do_executor',
  'job_do_executor',
  'meus_avisos',
  'orcamento_tem_job',
  'partes_externas_dos_jobs',
  'segundos_para_desfazer_conclusao',
] as const

/** Funções do banco que gravam: bloqueadas no modo. Toda função chamada pelo código está numa das duas
 * listas (conferido por verComo.guarda.test.ts). */
export const FUNCOES_DE_GRAVACAO = [
  'acrescentar_solicitante',
  'alterar_prazo_cliente',
  'alterar_prazo_entrega',
  'anexar_pdf_nota',
  'aprovar_mudanca_do_job',
  'aprovar_orcamento',
  'arquivar_orcamento',
  'cancelar_job',
  'cancelar_pedido_prazo',
  'concluir_parte',
  'confirmar_job_criado',
  'confirmar_valor_do_fornecedor',
  'criar_cliente_pendente',
  'criar_externo_pendente',
  'dar_baixa_sem_nota',
  'definir_ausencia',
  'descartar_mudanca_do_job',
  'descartar_orcamento',
  'desfazer_aprovacao',
  'desfazer_conclusao',
  'desfazer_correcao',
  'devolver_para_edt',
  'entrar_standby',
  'estornar_baixa_sem_nota',
  'estornar_nota',
  'estornar_pagamento_fornecedor',
  'estornar_recebimento',
  'guardar_mudanca_do_job',
  'informar_custo',
  'iniciar_parte',
  'liberar_job',
  'limpar_custo_manual',
  'manter_valor_da_mudanca',
  'marcar_aprovacao_pagamento',
  'marcar_avisos_lidos',
  'marcar_disponivel_para_liberar',
  'marcar_documento_final_recebido',
  'marcar_enviado',
  'pausar_parte',
  'pedir_correcao_ao_tradutor',
  'priorizar_parte',
  'prorrogar_prazos',
  'reabrir_job',
  'reabrir_orcamento',
  'receber_documento_final',
  'registrar_adiantamento_fornecedor',
  'registrar_disponiveis',
  'registrar_documento_orcamento',
  'registrar_emissao',
  'registrar_erro',
  'registrar_exportacao',
  'registrar_pagamento_fornecedor',
  'registrar_pendencia',
  'registrar_recebimentos',
  'reservar_numero_orcamento',
  'resolver_pendencia',
  'responder_prazo_cliente',
  'retirar_do_job',
  'retomar_parte',
  'sair_standby',
  'salvar_alocacao',
  'salvar_cliente',
  'salvar_cobranca_job',
  'salvar_conclusoes',
  'salvar_financeiro_job',
  'salvar_janela_desfazer_conclusao',
  'salvar_imposto_padrao',
  'salvar_orcamento_e_parcelas',
  'salvar_padrao_cartorio',
  'salvar_pessoa_externa',
  'salvar_pessoa_interna',
  'salvar_tj',
  'solicitar_prazo_cliente',
  'solicitar_prazo_entrega',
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

/**
 * Caminho do pedido relativo ao Supabase e a consulta (`?...`); null se o pedido não for para o Supabase (ou a URL
 * não abrir).
 */
function lerNoSupabase(url: string, base: string): { caminho: string; consulta: URLSearchParams } | null {
  try {
    const b = new URL(base)
    const u = new URL(url, b)
    if (u.origin !== b.origin) return null
    const prefixo = b.pathname.replace(/\/+$/, '')
    if (prefixo && !u.pathname.startsWith(`${prefixo}/`)) return null
    return { caminho: u.pathname.slice(prefixo.length), consulta: u.searchParams }
  } catch {
    return null
  }
}

/** Tipos de pedido de sessão que passam: entrar com usuário e senha e renovar a sessão. */
const SESSAO_PERMITIDA = new Set(['password', 'refresh_token'])

/** Só entrar, renovar a sessão e sair. Trocar senha, cadastro, MFA e demais pedidos do login são bloqueados. */
function loginPermitido(m: string, caminho: string, consulta: URLSearchParams): boolean {
  if (m !== 'POST') return false
  if (caminho === '/auth/v1/logout') return true
  return caminho === '/auth/v1/token' && SESSAO_PERMITIDA.has(consulta.get('grant_type') ?? '')
}

/**
 * O pedido pode sair do navegador com o modo ligado? Padrão: não.
 * Passam: leituras (GET, HEAD, OPTIONS) fora das Edge Functions; do login, só entrar, renovar a sessão e sair; e as
 * funções do banco de `FUNCOES_DE_LEITURA`. Todo o resto é gravação.
 */
export function pedidoPermitidoNoVerComo({ metodo, url, baseSupabase }: PedidoDeRede): boolean {
  const m = metodo.toUpperCase()
  const lido = lerNoSupabase(url, baseSupabase)
  const caminho = lido?.caminho ?? null
  // Edge Function (criar login, redefinir senha...) nunca passa, em método nenhum.
  if (caminho?.startsWith('/functions/v1/')) return false
  // Função do banco, em qualquer método: só as de leitura.
  if (caminho?.startsWith('/rest/v1/rpc/')) {
    const nome = /^\/rest\/v1\/rpc\/([^/]+)$/.exec(caminho)?.[1]
    return (m === 'POST' || METODOS_DE_LEITURA.has(m)) && nome !== undefined && LEITURA.has(decodificar(nome))
  }
  if (METODOS_DE_LEITURA.has(m)) return true
  if (lido === null) return false
  // Link assinado de arquivo (nota, comprovante): o Supabase o pede por POST, mas só lê; envio e troca continuam bloqueados.
  if (m === 'POST' && caminho?.startsWith('/storage/v1/object/sign/')) return true
  return loginPermitido(m, lido.caminho, lido.consulta)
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
