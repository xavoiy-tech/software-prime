import { useQuery } from '@tanstack/react-query'
import { type Calendario, criarCalendario, type FeriadoExtra } from '@/domain/diasUteis'
import { supabase } from './supabase'

/** Chave do cache. A futura tela de cadastro de feriados invalida esta chave após salvar. */
export const CHAVE_FERIADOS_EXTRAS = ['feriados_extras'] as const

async function carregarFeriadosExtras(): Promise<FeriadoExtra[]> {
  const { data, error } = await supabase.from('feriados_extras').select('data, nome').eq('ativo', true)
  if (error) throw error
  return (data ?? []) as FeriadoExtra[]
}

// Função estável: o TanStack Query só recalcula o calendário quando os extras mudam.
function paraCalendario(extras: FeriadoExtra[]): Calendario {
  return criarCalendario(extras)
}

export interface EstadoCalendario {
  /** Disponível só quando `pronto`; antes disso nenhuma tela deve calcular prazo. */
  calendario: Calendario | undefined
  pronto: boolean
  /** Mensagem para a tela quando não foi possível carregar os feriados extras. */
  erro: string | null
}

/** Calendário de feriados (nacionais + extras ativos), carregado uma vez e mantido em cache. */
export function useCalendario(): EstadoCalendario {
  const consulta = useQuery({
    queryKey: CHAVE_FERIADOS_EXTRAS,
    queryFn: carregarFeriadosExtras,
    select: paraCalendario,
    staleTime: 60 * 60 * 1000,
  })
  return {
    calendario: consulta.data,
    pronto: consulta.isSuccess,
    erro: consulta.isError ? 'Não foi possível carregar os feriados.' : null,
  }
}
