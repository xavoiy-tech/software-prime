import type { DataISO } from '@/domain/diasUteis'
import { type Centavos, paraNumericBanco } from '@/domain/dinheiro'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Gravar e estornar recebimentos do cliente (T-87, parte C): chamam as funções do banco da parte B
// (`registrar_recebimentos`, `estornar_recebimento`) e traduzem o erro. Perfil, data no futuro, forma, valor e job
// cancelado o banco confere de novo e a tela mostra a frase dele. As regras para a tela conferir antes estão em
// src/domain/recebimentos.ts e estorno.ts. Tudo em reais (T-140): nunca se envia cotação.

export interface ItemDoRecebimento {
  jobId: string
  valor: Centavos
}

export interface RecebimentosRegistrados {
  /** Quantos avisos "Pagamento recebido: emitir nota" o banco criou para o comercial. */
  avisosCriados: number
}

/**
 * Registra um recebimento por job, todos na mesma data e forma, numa transação só (tudo ou nada). `forma` é o código
 * de `formas_pagamento`.
 */
export async function registrarRecebimentos(p: {
  itens: readonly ItemDoRecebimento[]
  data: DataISO
  forma: string
}): Promise<RecebimentosRegistrados> {
  const { data, error } = await supabase.rpc('registrar_recebimentos', {
    p_itens: p.itens.map((i) => ({ job_id: i.jobId, valor: paraNumericBanco(i.valor, 2) })),
    p_data: p.data,
    p_forma: p.forma,
  })
  if (error) throw erroDaFuncao(error)
  const avisos = (data as { avisos_criados?: number } | null)?.avisos_criados
  return { avisosCriados: typeof avisos === 'number' ? avisos : 0 }
}

/** Estorna o recebimento (motivo obrigatório): ele deixa de valer e o saldo do job volta. Nada se apaga. */
export async function estornarRecebimento(id: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('estornar_recebimento', { p_id: id, p_motivo: motivo.trim() })
  if (error) throw erroDaFuncao(error)
}
