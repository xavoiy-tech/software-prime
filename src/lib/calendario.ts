import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { LinhaJobDoCalendario } from '@/domain/calendario'
import { hoje } from '@/domain/diasUteis'
import { situacaoDoStandBy } from '@/domain/job/standby'
import { type LinhaStandBy, periodosDeStandBy, SELECAO_STANDBY } from './jobs'
import { supabase } from './supabase'

// Leitura da aba Calendário (T-99). Só leitura (a permissão é a RLS) e só do período mostrado; nenhuma conta aqui.

const TAMANHO_PAGINA = 100
const RELEITURA_MS = 60_000

/** O prefixo `jobs` faz a janela do job, ao gravar, mandar o calendário reler. */
export const CHAVE_JOBS_DO_CALENDARIO = ['jobs', 'calendario'] as const

const SELECAO =
  'id, numero, opcao_id, prazo, prazo_hora, prazo_tipo, liberado_em, cancelado_em, aprovacao_desfeita_em, ' +
  `${SELECAO_STANDBY}, orcamentos!jobs_orcamento_id_fkey(numero, cliente_id, orcamento_opcoes(id, orcamento_itens(palavras)))`

interface LinhaDoBanco {
  id: string
  numero: number | null
  opcao_id: string | null
  prazo: string | null
  prazo_hora: string | null
  prazo_tipo: string | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  standby_periodos: LinhaStandBy[]
  orcamentos: {
    numero: number | null
    cliente_id: string | null
    orcamento_opcoes: { id: string; orcamento_itens: { palavras: number | null }[] }[]
  } | null
}

/** Sem o nome do cliente, que a tela busca no cadastro. */
export type JobLidoDoCalendario = Omit<LinhaJobDoCalendario, 'cliente'> & { clienteId: string | null }

function converter(l: LinhaDoBanco): JobLidoDoCalendario {
  const aprovada = l.orcamentos?.orcamento_opcoes.find((o) => o.id === l.opcao_id)
  return {
    id: l.id,
    numero: l.numero,
    opcaoId: l.opcao_id,
    prazo: l.prazo,
    prazoHora: l.prazo_hora,
    prazoTipo: l.prazo_tipo,
    liberadoEm: l.liberado_em,
    canceladoEm: l.cancelado_em,
    aprovacaoDesfeitaEm: l.aprovacao_desfeita_em,
    orcamentoNumero: l.orcamentos?.numero ?? null,
    clienteId: l.orcamentos?.cliente_id ?? null,
    palavrasDosItens: (aprovada?.orcamento_itens ?? []).map((i) => i.palavras),
    standBy: situacaoDoStandBy(periodosDeStandBy(l.standby_periodos)).emStandBy,
  }
}

/** Jobs com prazo entre `inicio` e `fim`, sem cancelados nem aprovações desfeitas. Relê a cada 60 s com a aba visível. */
export function useJobsDoCalendario(inicio: string, fim: string) {
  return useQuery({
    queryKey: [...CHAVE_JOBS_DO_CALENDARIO, inicio, fim],
    refetchInterval: RELEITURA_MS,
    queryFn: async (): Promise<JobLidoDoCalendario[]> => {
      const todos: LinhaDoBanco[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('jobs')
          .select(SELECAO)
          .is('aprovacao_desfeita_em', null)
          .is('cancelado_em', null)
          .gte('prazo', inicio)
          .lte('prazo', fim)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        todos.push(...(data as unknown as LinhaDoBanco[]))
        if (data.length < TAMANHO_PAGINA) break
      }
      return todos.map(converter)
    },
  })
}

/** O dia de hoje em São Paulo, que vira sozinho à meia-noite e ao voltar para a aba. */
export function useHoje(): string {
  const [dia, setDia] = useState(() => hoje())
  useEffect(() => {
    const atualizar = () => {
      if (document.visibilityState === 'visible') setDia(hoje())
    }
    const intervalo = window.setInterval(atualizar, RELEITURA_MS)
    document.addEventListener('visibilitychange', atualizar)
    return () => {
      window.clearInterval(intervalo)
      document.removeEventListener('visibilitychange', atualizar)
    }
  }, [])
  return dia
}
