import type { DadosDaBaixaSemNota } from '@/domain/baixaSemNota'
import { type Centavos, deNumericBanco } from '@/domain/dinheiro'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Baixa sem nota (T-168, parte 3): chamam as funções do banco `dar_baixa_sem_nota` e `estornar_baixa_sem_nota` e
// traduzem o erro. Perfil, job, nota em vigor, data, forma e o saldo o banco confere de novo, sob a trava do job, e a
// tela mostra a frase dele. As regras para a tela conferir antes estão em src/domain/baixaSemNota.ts. As telas (botão,
// janela, estorno) são da parte 4.

export interface BaixaSemNotaDada {
  baixaId: string
  /** O recebimento gravado com o saldo; nulo = o job já estava pago e só recebeu a marca. */
  recebimentoId: string | null
  /** O valor que o banco gravou (o saldo do job no momento da baixa). */
  valor: Centavos
}

/**
 * Dá a baixa sem nota do job (só o financeiro). `dados` vem de `validarBaixaSemNota`: data e forma nulas quando o job
 * já estava pago (o banco as ignora). O valor não é enviado: o banco quita o saldo que encontrar.
 */
export async function darBaixaSemNota(jobId: string, dados: DadosDaBaixaSemNota): Promise<BaixaSemNotaDada> {
  const { data, error } = await supabase.rpc('dar_baixa_sem_nota', {
    p_job_id: jobId,
    ...(dados.data === null ? {} : { p_data: dados.data }),
    ...(dados.forma === null ? {} : { p_forma: dados.forma }),
    ...(dados.motivo === null ? {} : { p_motivo: dados.motivo }),
  })
  if (error) throw erroDaFuncao(error)
  const r = (data ?? {}) as { baixa_id?: string; recebimento_id?: string | null; valor?: string | number }
  return {
    baixaId: r.baixa_id ?? '',
    recebimentoId: r.recebimento_id ?? null,
    valor: deNumericBanco(r.valor ?? 0, 2) ?? 0,
  }
}

/** Estorna a baixa sem nota (motivo obrigatório) e o recebimento que ela gravou. Nada se apaga. */
export async function estornarBaixaSemNota(id: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('estornar_baixa_sem_nota', { p_id: id, p_motivo: motivo.trim() })
  if (error) throw erroDaFuncao(error)
}
