import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { DadosSalvarOrcamento, LinhaOrcamento, OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { deLinhas } from '@/domain/orcamento/gravacao'
import type { Json } from './database.types'
import { supabase } from './supabase'

// Leitura e gravação do orçamento inteiro (T-51). A conversão entre o formato do domínio e o do banco está em
// src/domain/orcamento/gravacao.ts; a permissão é a RLS (executor não lê nada) e a função salvar_orcamento
// (coordenação e comercial), que grava tudo numa transação só e recusa se outra pessoa salvou antes.

const CHAVE_ORCAMENTOS = ['orcamentos'] as const

/** Leitura aninhada do orçamento com opções, itens, destinos, intérpretes, arquivos, extras, eventos e previstas. */
export const SELECAO_ARVORE =
  '*, orcamento_opcoes(*, orcamento_itens(*, orcamento_item_destinos(*, orcamento_destino_profissionais(*)), ' +
  'orcamento_item_arquivos(*), orcamento_item_extras(*), orcamento_item_eventos(*), orcamento_item_paginas_previstas(*)))'

/** O orçamento inteiro; `null` quando não existe ou a pessoa não pode ler. */
export function useOrcamento(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE_ORCAMENTOS, id],
    enabled: id !== null,
    queryFn: async (): Promise<OrcamentoGravavel | null> => {
      const { data, error } = await supabase
        .from('orcamentos')
        .select(SELECAO_ARVORE)
        .eq('id', id ?? '')
        .maybeSingle()
      if (error) throw error
      return data ? deLinhas(data as unknown as LinhaOrcamento) : null
    },
  })
}

export interface OrcamentoGravado {
  id: string
  numero: number | null
  /** Novo `atualizado_em`: a próxima gravação manda este valor como o lido. */
  atualizadoEm: string
}

export interface PedidoSalvarOrcamento {
  dados: DadosSalvarOrcamento
  /** `OrcamentoGravavel.atualizadoEm` lido ao abrir (nulo no orçamento novo). */
  atualizadoEmLido: string | null
}

/** Grava o orçamento inteiro (cabeçalho e partes) numa única chamada; devolve id, número e o novo atualizado_em. */
export function useSalvarOrcamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ dados, atualizadoEmLido }: PedidoSalvarOrcamento): Promise<OrcamentoGravado> => {
      const { data, error } = await supabase.rpc('salvar_orcamento', {
        dados: dados as unknown as Json,
        ...(atualizadoEmLido ? { atualizado_em_esperado: atualizadoEmLido } : {}),
      })
      if (error) throw error
      const r = data as { id: string; numero: number | null; atualizado_em: string }
      return { id: r.id, numero: r.numero, atualizadoEm: r.atualizado_em }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE_ORCAMENTOS }),
  })
}

/** Mensagem para a tela: as do banco já vêm em português (raise exception). */
export function mensagemDeErroOrcamento(erro: unknown): string {
  const e = erro as { code?: string; message?: string } | null
  // 55P03: a numeração está ocupada por outra gravação (ex.: clique duplo demorado); a mensagem do banco pede
  // para tentar de novo.
  if (['P0001', 'PT409', '42501', '55P03'].includes(e?.code ?? '') && e?.message) return e.message
  if (e?.code === '42501') return 'Você não tem permissão para alterar orçamentos.'
  return 'Não foi possível salvar. Tente de novo.'
}
