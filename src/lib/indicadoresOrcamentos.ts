import { useQuery } from '@tanstack/react-query'
import { deNumericBanco, type Moeda } from '@/domain/dinheiro'
import type { JobParaPainel } from '@/domain/painel'
import { supabase } from './supabase'

// Leituras da faixa de indicadores do dia da aba Orçamentos (T-98, N-66). Só leitura e conversão de colunas;
// as contas ficam em `indicadoresDaAbaOrcamentos` (src/domain/painel.ts). Coordenação, comercial e financeiro
// leem (RLS). Ficam sob a chave dos orçamentos: invalidar a lista recarrega também os indicadores.

const CHAVE = ['orcamentos', 'indicadores'] as const
const TAMANHO_PAGINA = 300
/** Janela de leitura, em dias: cobre o "hoje" de São Paulo em qualquer fuso do instante gravado. */
const DIAS_DA_JANELA = 3

function inicioDaJanela(): string {
  return new Date(Date.now() - DIAS_DA_JANELA * 24 * 60 * 60 * 1000).toISOString()
}

/** Instante de criação dos orçamentos criados na janela (os mais antigos não podem ser "de hoje"). */
export function useCriacaoRecenteDosOrcamentos() {
  return useQuery({
    queryKey: [...CHAVE, 'criacao'],
    queryFn: async (): Promise<Map<string, string>> => {
      const mapa = new Map<string, string>()
      const desde = inicioDaJanela()
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('orcamentos')
          .select('id, criado_em')
          .gte('criado_em', desde)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const o of data) mapa.set(o.id, o.criado_em)
        if (data.length < TAMANHO_PAGINA) break
      }
      return mapa
    },
  })
}

/**
 * Jobs que importam para a faixa: os ainda abertos e os aprovados ou liberados na janela. O stand by só passa a
 * existir com a N-41 (`standby_periodos`); até lá nenhum job conta como parado. O valor e a moeda vêm da cópia
 * congelada na aprovação (`jobs.orcamento_aprovado`).
 */
export function useJobsParaIndicadores() {
  return useQuery({
    queryKey: [...CHAVE, 'jobs'],
    queryFn: async (): Promise<JobParaPainel[]> => {
      const desde = inicioDaJanela()
      const jobs: JobParaPainel[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('jobs')
          .select(
            'id, numero, aprovado_em, aprovacao_desfeita_em, liberado_em, cancelado_em, prazo, prazo_hora, prazo_cliente, valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda',
          )
          .is('aprovacao_desfeita_em', null)
          .or(`and(liberado_em.is.null,cancelado_em.is.null),aprovado_em.gte.${desde},liberado_em.gte.${desde}`)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const j of data) {
          jobs.push({
            id: j.id,
            numero: j.numero,
            orcamentoNumero: null,
            moeda: (j.moeda === 'USD' ? 'USD' : 'BRL') as Moeda,
            total: deNumericBanco(j.valor as string | null, 2) ?? 0,
            aprovadoEm: j.aprovado_em,
            aprovacaoDesfeita: j.aprovacao_desfeita_em !== null,
            liberadoEm: j.liberado_em,
            prazoCliente: j.prazo_cliente,
            prazo: j.prazo,
            prazoHora: j.prazo_hora,
            liberado: j.liberado_em !== null,
            cancelado: j.cancelado_em !== null,
            emStandBy: false,
            // Os indicadores do dia não olham etapas nem itens.
            etapas: [],
            itens: [],
          })
        }
        if (data.length < TAMANHO_PAGINA) break
      }
      return jobs
    },
  })
}
