import type { Centavos } from '@/domain/dinheiro'
import { paraNumericBanco } from '@/domain/dinheiro'
import type { MotivoArquivamento } from '@/domain/orcamento/transicoes'
import type { Database } from './database.types'
import { supabase } from './supabase'

// As "portas" do orçamento no banco (T-52, N-20): reservar número, enviar, arquivar, reabrir, descartar,
// cadastros pendentes e padrão do cartório. Uma função aqui para cada função do banco, só chamando e traduzindo
// o erro; nenhuma regra de negócio (as regras ficam em src/domain/orcamento/transicoes.ts e no banco).
// Quem pode cada uma vem de `PERFIS_POR_FUNCAO` (domínio); a garantia é o banco (perfil conferido na função).
// As telas (N-21, N-22, N-24, N-26) só usam estas funções e invalidam as próprias consultas depois.

type TipoCliente = Database['public']['Enums']['tipo_cliente']
type CategoriaExterno = Database['public']['Enums']['categoria_externo']

/** Erro do banco já traduzido para a tela. `PT409` = outra pessoa mexeu antes (feche e abra de novo). */
export class ErroDoOrcamento extends Error {
  readonly codigo: string | null
  constructor(mensagem: string, codigo: string | null) {
    super(mensagem)
    this.name = 'ErroDoOrcamento'
    this.codigo = codigo
  }
  /** Alterado por outra pessoa: a tela recarrega o orçamento em vez de insistir. */
  get alteradoPorOutraPessoa(): boolean {
    return this.codigo === 'PT409'
  }
}

/**
 * As mensagens do banco já vêm em português (`raise exception`). Permissão (42501) e conflito (PT409) também
 * trazem texto próprio; qualquer outro erro vira uma frase genérica.
 */
export function mensagemDeErroFuncaoOrcamento(erro: unknown): string {
  const e = erro as { code?: string; message?: string } | null
  if (['P0001', 'PT409', '42501', '55P03'].includes(e?.code ?? '') && e?.message) return e.message
  if (e?.code === '42501') return 'Você não tem permissão para esta ação.'
  return 'Não foi possível concluir. Tente de novo.'
}

function falha(erro: { code?: string; message?: string }): never {
  throw new ErroDoOrcamento(mensagemDeErroFuncaoOrcamento(erro), erro.code ?? null)
}

// ---------------------------------------------------------------------------
// Reservar número e cadastros pendentes

export interface PedidoReservarNumero {
  /** Cliente já cadastrado. Sem ele, informe `clienteNome` (e `clienteTipo`, se for novo). */
  clienteId?: string | null
  clienteNome?: string
  clienteTipo?: TipoCliente | null
  /** Só para cliente que não é pessoa física. */
  solicitanteNome?: string
  consultorId?: string | null
  /** AAAA-MM-DD; sem ele vale hoje (fuso de São Paulo). */
  recebidoEm?: string
}

export interface NumeroReservado {
  id: string
  numero: number
  clienteId: string
  clienteNome: string
  /** O cliente foi criado agora como pendente. */
  clienteCriado: boolean
  solicitanteId: string | null
  /** A próxima gravação manda este valor como o lido. */
  atualizadoEm: string
}

interface RespostaReservar {
  id: string
  numero: number
  cliente_id: string
  cliente_nome: string
  cliente_criado: boolean
  solicitante_id: string | null
  atualizado_em: string
}

/** Cria o orçamento mínimo ("A completar") e devolve o número. Cliente novo vira cliente pendente. */
export async function reservarNumeroOrcamento(p: PedidoReservarNumero): Promise<NumeroReservado> {
  const dados = {
    ...(p.clienteId ? { cliente_id: p.clienteId } : {}),
    ...(p.clienteNome ? { cliente_nome: p.clienteNome } : {}),
    ...(p.clienteTipo ? { cliente_tipo: p.clienteTipo } : {}),
    ...(p.solicitanteNome ? { solicitante_nome: p.solicitanteNome } : {}),
    ...(p.consultorId ? { consultor_id: p.consultorId } : {}),
    ...(p.recebidoEm ? { recebido_em: p.recebidoEm } : {}),
  }
  const { data, error } = await supabase.rpc('reservar_numero_orcamento', { p_dados: dados })
  if (error) falha(error)
  const r = data as unknown as RespostaReservar
  return {
    id: r.id,
    numero: r.numero,
    clienteId: r.cliente_id,
    clienteNome: r.cliente_nome,
    clienteCriado: r.cliente_criado,
    solicitanteId: r.solicitante_id,
    atualizadoEm: r.atualizado_em,
  }
}

export interface ClientePendente {
  id: string
  nome: string
  tipo: TipoCliente
  /** `false`: já existia um cliente ativo com esse nome (devolvido o dele). */
  criado: boolean
}

/** Acha o cliente de mesmo nome ou cria um cliente pendente (BRL; pessoa física = à vista). */
export async function criarClientePendente(
  nome: string,
  tipo: TipoCliente | null,
  solicitante?: string,
): Promise<ClientePendente> {
  const { data, error } = await supabase.rpc('criar_cliente_pendente', {
    p_nome: nome,
    ...(tipo ? { p_tipo: tipo } : {}),
    ...(solicitante ? { p_solicitante: solicitante } : {}),
  })
  if (error) falha(error)
  return data as unknown as ClientePendente
}

/** Acrescenta o solicitante ao cliente que não é pessoa física (já existindo, devolve o dele). */
export async function acrescentarSolicitante(clienteId: string, nome: string, email?: string): Promise<string> {
  const { data, error } = await supabase.rpc('acrescentar_solicitante', {
    p_cliente_id: clienteId,
    p_nome: nome,
    ...(email ? { p_email: email } : {}),
  })
  if (error) falha(error)
  return data
}

export interface ExternoPendente {
  id: string
  nome: string
  criado: boolean
}

/** Acha a pessoa de mesmo nome ou cria um fornecedor (ou intérprete) pendente, pago 30 dias após a entrega. */
export async function criarExternoPendente(
  nome: string,
  categoria: CategoriaExterno,
  par?: { origem: string; destino: string },
): Promise<ExternoPendente> {
  const { data, error } = await supabase.rpc('criar_externo_pendente', {
    p_nome: nome,
    p_categoria: categoria,
    ...(par ? { p_origem: par.origem, p_destino: par.destino } : {}),
  })
  if (error) falha(error)
  return data as unknown as ExternoPendente
}

// ---------------------------------------------------------------------------
// Mudanças de situação

/**
 * `atualizadoEmEsperado`: o `atualizado_em` lido ao abrir a tela. Se outra pessoa mexeu depois, a função recusa
 * (`ErroDoOrcamento.alteradoPorOutraPessoa`).
 */
const versao = (atualizadoEmEsperado?: string | null) =>
  atualizadoEmEsperado ? { p_atualizado_em_esperado: atualizadoEmEsperado } : {}

/** Marca como enviado; devolve a data e hora gravadas. */
export async function marcarEnviado(orcamentoId: string, atualizadoEmEsperado?: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('marcar_enviado', {
    p_orcamento_id: orcamentoId,
    ...versao(atualizadoEmEsperado),
  })
  if (error) falha(error)
  return data
}

/** Arquiva um orçamento enviado ("O cliente recusou" ou "O cliente não respondeu"); devolve a data gravada. */
export async function arquivarOrcamento(
  orcamentoId: string,
  motivo: Exclude<MotivoArquivamento, 'descartado'>,
  atualizadoEmEsperado?: string | null,
): Promise<string> {
  const { data, error } = await supabase.rpc('arquivar_orcamento', {
    p_orcamento_id: orcamentoId,
    p_motivo: motivo,
    ...versao(atualizadoEmEsperado),
  })
  if (error) falha(error)
  return data
}

/** Reabre o orçamento arquivado (inclusive o descartado); devolve o novo `atualizado_em`. */
export async function reabrirOrcamento(orcamentoId: string, atualizadoEmEsperado?: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('reabrir_orcamento', {
    p_orcamento_id: orcamentoId,
    ...versao(atualizadoEmEsperado),
  })
  if (error) falha(error)
  return data
}

/** Descarta um orçamento ainda não enviado (fica guardado, o número não volta); devolve a data gravada. */
export async function descartarOrcamento(orcamentoId: string, atualizadoEmEsperado?: string | null): Promise<string> {
  const { data, error } = await supabase.rpc('descartar_orcamento', {
    p_orcamento_id: orcamentoId,
    ...versao(atualizadoEmEsperado),
  })
  if (error) falha(error)
  return data
}

// ---------------------------------------------------------------------------
// Padrão do cartório

/**
 * Salva o valor padrão da apostila e/ou do reconhecimento de firma (em centavos, maior que zero). Devolve se
 * alguma coisa mudou (valor igual ao atual não faz nada).
 */
export async function salvarPadraoCartorio(valores: {
  apostila?: Centavos
  reconhecimentoFirma?: Centavos
}): Promise<boolean> {
  const { data, error } = await supabase.rpc('salvar_padrao_cartorio', {
    ...(valores.apostila !== undefined ? { p_apostila: Number(paraNumericBanco(valores.apostila, 2)) } : {}),
    ...(valores.reconhecimentoFirma !== undefined
      ? { p_reconhecimento_firma: Number(paraNumericBanco(valores.reconhecimentoFirma, 2)) }
      : {}),
  })
  if (error) falha(error)
  return data
}
