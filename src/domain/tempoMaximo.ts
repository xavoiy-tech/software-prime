import { pedidoPermitidoNoVerComo } from './verComo'

// Tempo máximo de espera por pedido ao servidor (T-147, auditoria B-01) e leitura do erro de entrada (B-06).
// Sem isso, um servidor travado deixava o botão de salvar "gravando" para sempre.

/** Espera padrão por resposta do servidor (até chegar o cabeçalho da resposta; a leitura do corpo não conta). */
export const TEMPO_MAXIMO_PADRAO_MS = 30_000

/** Arquivos (envio e leitura de modelos, notas, comprovantes) podem ser grandes: espera bem maior. */
export const TEMPO_MAXIMO_ARQUIVO_MS = 300_000

/**
 * Exceção explícita, por pedido: cabeçalho com o tempo em milissegundos (`0` = sem limite). Quem chama põe o
 * cabeçalho no pedido (`setHeader` no banco, `headers` nas Edge Functions); ele é retirado antes de ir à rede.
 */
export const CABECALHO_TEMPO_MAXIMO = 'x-prime-tempo-maximo-ms'

export const CODIGO_TEMPO_ESGOTADO = 'TEMPO_ESGOTADO'
/**
 * O servidor pode ter gravado mesmo sem responder a tempo: quem clica de novo sem conferir lança o mesmo pagamento
 * ou orçamento duas vezes. Por isso toda mensagem de gravação com tempo esgotado manda conferir antes.
 */
export const MENSAGEM_TEMPO_ESGOTADO =
  'O sistema não respondeu a tempo. Antes de tentar de novo, confira se a alteração já foi salva.'

function caminhoDe(url: string, baseSupabase: string): string | null {
  try {
    const u = new URL(url)
    return u.origin === new URL(baseSupabase).origin ? u.pathname : null
  } catch {
    return null
  }
}

/** Valor do cabeçalho de exceção: número de ms, `0` para sem limite; qualquer outra coisa é ignorada. */
export function lerTempoDoCabecalho(valor: string | null | undefined): number | null | undefined {
  if (valor === null || valor === undefined || !/^\d+$/.test(valor.trim())) return undefined
  const ms = Number(valor.trim())
  return ms === 0 ? null : ms
}

/**
 * Tempo máximo do pedido em ms, ou `null` para esperar sem limite.
 * Ordem: exceção do cabeçalho; arquivos (Storage) com tempo maior; o resto com o padrão.
 */
export function tempoMaximoDoPedido(p: {
  url: string
  baseSupabase: string
  cabecalho?: string | null
}): number | null {
  const excecao = lerTempoDoCabecalho(p.cabecalho)
  if (excecao !== undefined) return excecao
  const caminho = caminhoDe(p.url, p.baseSupabase)
  if (caminho?.startsWith('/storage/v1/')) return TEMPO_MAXIMO_ARQUIVO_MS
  return TEMPO_MAXIMO_PADRAO_MS
}

/**
 * O erro devolvido quando o pedido estourou o tempo máximo: `code` do banco, `codigo` já traduzido, ou o status 408
 * (o Storage devolve só o status, em `status` ou `statusCode`).
 */
export function ehTempoEsgotado(erro: unknown): boolean {
  if (typeof erro !== 'object' || erro === null) return false
  const e = erro as { code?: unknown; codigo?: unknown; status?: unknown; statusCode?: unknown }
  return (
    e.code === CODIGO_TEMPO_ESGOTADO ||
    e.codigo === CODIGO_TEMPO_ESGOTADO ||
    e.status === 408 ||
    e.statusCode === 408 ||
    e.statusCode === '408'
  )
}

/** Repetição automática de leitura: até 3 vezes, mas nunca depois de tempo esgotado (a tela mostra "Tentar de novo"). */
export function repetirLeitura(tentativasFeitas: number, erro: unknown): boolean {
  return tentativasFeitas < 3 && !ehTempoEsgotado(erro)
}

/**
 * Pedido de login e de renovação da sessão (`/auth/v1/`). O cliente de login só trata como "falha de rede, tente
 * de novo" o erro sem resposta; um 408 comum faria a renovação do token apagar a sessão (a pessoa seria
 * desconectada). Por isso, nesses pedidos o corte precisa parecer queda de rede.
 */
export function ehPedidoDeLogin(url: string, baseSupabase: string): boolean {
  return caminhoDe(url, baseSupabase)?.startsWith('/auth/v1/') ?? false
}

export const MENSAGEM_LOGIN_INCORRETO = 'Usuário ou senha incorretos.'
export const MENSAGEM_LOGIN_SEM_REDE = 'Não consegui falar com o sistema. Confira a internet e tente de novo.'
export const MENSAGEM_LOGIN_MUITAS_TENTATIVAS = 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'

/**
 * Texto da tela de entrada para o erro do login. Só a recusa do servidor (400, 401, 403, 422) quer dizer
 * "usuário ou senha incorretos"; internet fora, tempo esgotado e servidor com defeito são outra coisa.
 */
export function mensagemDeErroDoLogin(erro: unknown): string {
  const status = typeof erro === 'object' && erro !== null ? (erro as { status?: unknown }).status : undefined
  if (status === 429) return MENSAGEM_LOGIN_MUITAS_TENTATIVAS
  if (status === 400 || status === 401 || status === 403 || status === 422) return MENSAGEM_LOGIN_INCORRETO
  return MENSAGEM_LOGIN_SEM_REDE
}

/** No máximo uma releitura das telas por minuto depois de gravação com tempo esgotado (servidor lento não vira ciclo). */
export const INTERVALO_RELEITURA_MS = 60_000

/**
 * Gravação de verdade: o que o "Ver como" bloqueia (tabela, função que grava, Edge Function, envio de arquivo).
 * Leitura (GET, `meus_avisos` e as outras funções de leitura, link assinado de arquivo) não conta.
 */
export function ehGravacao(p: { metodo: string; url: string; baseSupabase: string }): boolean {
  return !pedidoPermitidoNoVerComo(p)
}

/** Relê as telas só se acabou de estourar uma gravação e a última releitura foi há um minuto ou mais. */
export function deveReler(p: { gravacao: boolean; agora: number; ultimaReleitura: number | null }): boolean {
  if (!p.gravacao) return false
  return p.ultimaReleitura === null || p.agora - p.ultimaReleitura >= INTERVALO_RELEITURA_MS
}
