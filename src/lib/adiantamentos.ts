import type { PostgrestError } from '@supabase/supabase-js'
import type { Centavos } from '@/domain/dinheiro'
import { type LinhaDoAdiantamento, somaDosAdiantamentos } from '@/domain/financeiro-leitura'
import { supabase } from './supabase'

// Adiantamentos a tradutor (T-198): a parte do valor de um serviço paga antes de ele terminar. Só coordenação e financeiro
// leem (RLS); quem grava é o banco, por `registrar_adiantamento_fornecedor` (src/lib/contasAPagar.ts). Cada um é um
// pagamento próprio: estornado o pagamento, deixa de valer.

const PAGINA = 1000

/** Os adiantamentos em vigor por parte: de um job ou, sem ele, de todos (poucos, lidos de uma vez). */
export async function lerAdiantados(jobId?: string): Promise<Map<string, Centavos>> {
  const todas: LinhaDoAdiantamento[] = []
  for (let de = 0; ; de += PAGINA) {
    const consulta = supabase
      .from('custo_adiantamentos')
      .select('parte_id, valor, pagamentos_fornecedores(estornado_em)')
      .order('id')
      .range(de, de + PAGINA - 1)
    const { data, error } = (await (jobId === undefined ? consulta : consulta.eq('job_id', jobId))) as unknown as {
      data: LinhaDoAdiantamento[] | null
      error: PostgrestError | null
    }
    if (error) throw error
    todas.push(...(data ?? []))
    if ((data ?? []).length < PAGINA) return somaDosAdiantamentos(todas)
  }
}
