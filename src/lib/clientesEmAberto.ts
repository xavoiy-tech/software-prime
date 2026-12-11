import type { PostgrestError } from '@supabase/supabase-js'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { emAbertoPorCliente, jobsEmAbertoDasLeituras } from '@/domain/clientesEmAberto'
import { supabase } from './supabase'

// "Em aberto" da lista de Clientes (T-151, auditoria B-02). Antes a tela lia o financeiro inteiro de cada job (notas,
// parcelas, vínculos, em lotes de 100 jobs, um depois do outro) só para somar o saldo. Aqui são duas leituras estreitas,
// feitas ao mesmo tempo e em páginas de 1000: os jobs e os recebimentos (poucas colunas cada; cancelados e estornados saem na conta, em src/domain/). A conta
// é a mesma de antes (`emAbertoPorCliente`, em src/domain/). Só leitura; a permissão é a RLS (financeiro do cliente).
//
// Ainda lê todos os jobs e todos os recebimentos: o total por cliente, sem leitura do financeiro por
// job, pediria uma função (ou visão) no banco que some por cliente. Fica registrado como evolução, sem migração aqui.

const PAGINA = 1000

type Pagina<T> = PromiseLike<{ data: T[] | null; error: PostgrestError | null }>

async function todasAsLinhas<T>(consulta: (de: number, ate: number) => Pagina<T>): Promise<T[]> {
  const todas: T[] = []
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1)
    if (error) throw error
    todas.push(...(data ?? []))
    if ((data ?? []).length < PAGINA) return todas
  }
}

interface LinhaDoJob {
  id: string
  valor: string | null
  moeda: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  // `orcamentos!jobs_orcamento_id_fkey`: o orçamento do job (há duas ligações entre as tabelas desde a T-120).
  orcamentos: { cliente_id: string | null } | null
}

interface LinhaDoRecebimento {
  job_id: string
  valor: string | number
  moeda: string
  estornado_em: string | null
}

/**
 * Em aberto por cliente: soma do saldo dos jobs ativos (sem cancelamento nem aprovação desfeita), em reais. Sob a chave
 * `jobs`: registrar ou estornar um recebimento em qualquer tela deixa a leitura vencida.
 */
export function useEmAbertoPorCliente() {
  const leitura = useQuery({
    queryKey: ['jobs', 'clientes-em-aberto'],
    queryFn: async () => {
      const [jobs, recebimentos] = await Promise.all([
        todasAsLinhas<LinhaDoJob>(
          (de, ate) =>
            supabase
              .from('jobs')
              .select(
                'id, cancelado_em, aprovacao_desfeita_em, valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, orcamentos!jobs_orcamento_id_fkey(cliente_id)',
              )
              .order('id')
              .range(de, ate) as unknown as Pagina<LinhaDoJob>,
        ),
        todasAsLinhas<LinhaDoRecebimento>(
          (de, ate) =>
            supabase
              .from('recebimentos')
              .select('job_id, valor, moeda, estornado_em')
              .order('id')
              .range(de, ate) as unknown as Pagina<LinhaDoRecebimento>,
        ),
      ])
      return jobsEmAbertoDasLeituras(
        jobs.map((j) => ({
          id: j.id,
          clienteId: j.orcamentos?.cliente_id ?? null,
          valor: j.valor,
          moeda: j.moeda,
          canceladoEm: j.cancelado_em,
          aprovacaoDesfeitaEm: j.aprovacao_desfeita_em,
        })),
        recebimentos.map((r) => ({ jobId: r.job_id, valor: r.valor, moeda: r.moeda, estornadoEm: r.estornado_em })),
      )
    },
  })

  const emAberto = useMemo(() => leitura.data && emAbertoPorCliente(leitura.data), [leitura.data])
  return { emAberto, isLoading: leitura.isLoading, error: leitura.error }
}
