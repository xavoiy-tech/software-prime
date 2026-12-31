import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'
import { hoje } from '@/domain/diasUteis'
import { deNumericBanco, moedaDoBanco } from '@/domain/dinheiro'
import { situacaoDoStandBy } from '@/domain/job/standby'
import type { LinhaOrcamento } from '@/domain/orcamento/gravacao'
import { deLinhas, itemDoDominio } from '@/domain/orcamento/gravacao'
import { totalDaLinha, valoresDaLista } from '@/domain/orcamento/lista'
import type { JobParaPainel, OrcamentoFeito } from '@/domain/painel'
import { CHAVES_DAS_LISTAS_ABERTAS, type LinhaStandBy, periodosDeStandBy, SELECAO_STANDBY } from './jobs'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Leituras dos indicadores do dia: faixa da aba Orçamentos (T-98, N-66) e Visão Geral (T-97, N-65). Só leitura e
// conversão de colunas; as contas ficam em src/domain/painel.ts. Coordenação, comercial e financeiro
// leem (RLS). Ficam sob a chave dos orçamentos: invalidar a lista recarrega também os indicadores.

const CHAVE = ['orcamentos', 'indicadores'] as const
const TAMANHO_PAGINA = 300
/** Janela de leitura, em dias: cobre o "hoje" de São Paulo em qualquer fuso do instante gravado. */
const DIAS_DA_JANELA = 3

interface LinhaDoIndicador {
  id: string
  numero: number | null
  aprovado_em: string
  aprovacao_desfeita_em: string | null
  pronto_em: string | null
  liberado_em: string | null
  cancelado_em: string | null
  prazo: string | null
  prazo_hora: string | null
  prazo_cliente: string | null
  valor: string | null
  moeda: string | null
  standby_periodos: LinhaStandBy[]
}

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
 * Jobs que importam para a faixa: os ainda abertos e os aprovados ou liberados na janela. Job com período de stand
 * by aberto está parado (não conta como atrasado). O valor e a moeda vêm da cópia congelada na aprovação
 * (`jobs.orcamento_aprovado`).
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
            `id, numero, aprovado_em, aprovacao_desfeita_em, pronto_em, liberado_em, cancelado_em, prazo, prazo_hora, prazo_cliente, valor:orcamento_aprovado->>valor, moeda:orcamento_aprovado->>moeda, ${SELECAO_STANDBY}`,
          )
          .is('aprovacao_desfeita_em', null)
          .or(`and(liberado_em.is.null,cancelado_em.is.null),aprovado_em.gte.${desde},liberado_em.gte.${desde}`)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const j of data as unknown as LinhaDoIndicador[]) {
          jobs.push({
            id: j.id,
            numero: j.numero,
            orcamentoNumero: null,
            moeda: j.moeda === null ? 'BRL' : moedaDoBanco(j.moeda),
            total: deNumericBanco(j.valor, 2) ?? 0,
            aprovadoEm: j.aprovado_em,
            aprovacaoDesfeita: j.aprovacao_desfeita_em !== null,
            liberadoEm: j.liberado_em,
            prazoCliente: j.prazo_cliente,
            prazo: j.prazo,
            prazoHora: j.prazo_hora,
            liberado: j.liberado_em !== null,
            prontoMarcado: j.pronto_em !== null,
            cancelado: j.cancelado_em !== null,
            emStandBy: situacaoDoStandBy(periodosDeStandBy(j.standby_periodos)).emStandBy,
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

/**
 * Orçamentos criados na janela, para "Orçamentos feitos hoje" da Visão Geral: inclui os arquivados. O total segue a
 * mesma regra da lista (`valoresDaLista` e `totalDaLinha`).
 */
export function useOrcamentosFeitosParaVisaoGeral() {
  return useQuery({
    queryKey: [...CHAVE, 'feitos'],
    queryFn: async (): Promise<OrcamentoFeito[]> => {
      const desde = inicioDaJanela()
      const feitos: OrcamentoFeito[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('orcamentos')
          .select(SELECAO_ARVORE)
          .gte('criado_em', desde)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const l of data as unknown as (LinhaOrcamento & { criado_em: string; origem: string })[]) {
          // O orçamento interno do trabalho sem cobrança (T-120) não é orçamento de cliente: fica fora do "feitos hoje".
          if (l.job_original_id) continue
          const o = deLinhas(l)
          const totaisPorOpcao = [...(l.orcamento_opcoes ?? [])]
            .sort((a, b) => a.numero - b.numero)
            .map((x) => deNumericBanco(x.total_sistema, 2))
          const valores = valoresDaLista(
            o.itens.map(itemDoDominio),
            o.comOpcoes,
            o.valorPorArquivo,
            o.totalManual,
            totaisPorOpcao,
            o.opcoesPorServico,
          )
          feitos.push({
            moeda: o.moeda,
            total: totalDaLinha(valores),
            criadoEm: l.criado_em,
            importado: l.origem !== 'sistema',
          })
        }
        if (data.length < TAMANHO_PAGINA) break
      }
      return feitos
    },
  })
}

const RELEITURA_MS = 60_000

/**
 * Mantém a Visão Geral em dia: relê a cada 60 s com a aba visível e devolve a função para reler ao fechar uma
 * janela. Devolve também o dia de hoje, que vira sozinho à meia-noite e ao voltar para a aba.
 * A releitura automática nunca toca no job aberto numa janela (`['jobs', 'resumo', id]`): uma falha ali apagaria o
 * que ainda não foi salvo.
 */
export function useReleituraDaVisaoGeral() {
  const queryClient = useQueryClient()
  const [dia, setDia] = useState(() => hoje())
  const reler = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['jobs'] })
    void queryClient.invalidateQueries({ queryKey: CHAVE })
  }, [queryClient])
  useEffect(() => {
    const virarODia = () => {
      if (document.visibilityState === 'visible') setDia(hoje())
    }
    const intervalo = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      setDia(hoje())
      for (const queryKey of CHAVES_DAS_LISTAS_ABERTAS) void queryClient.invalidateQueries({ queryKey })
      void queryClient.invalidateQueries({ queryKey: CHAVE })
    }, RELEITURA_MS)
    document.addEventListener('visibilitychange', virarODia)
    return () => {
      window.clearInterval(intervalo)
      document.removeEventListener('visibilitychange', virarODia)
    }
  }, [queryClient])
  return { dia, reler }
}
