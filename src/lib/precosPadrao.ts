import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deNumericBanco, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import type { PrecoPadrao } from '@/domain/orcamento/precoPadrao'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { supabase } from './supabase'

// Tabela padrão de preços da Prime (T-123). Coordenação, comercial e financeiro leem (o formulário do orçamento
// sugere o preço); só a coordenação grava (RLS). As regras de escolha do preço estão em
// src/domain/orcamento/precoPadrao.ts; nenhum valor fica no código.

export interface PrecoPadraoCadastro extends PrecoPadrao {
  id: string
}

export const CHAVE_PRECOS_PADRAO = ['precos_padrao'] as const

export function usePrecosPadrao(habilitada = true) {
  return useQuery({
    enabled: habilitada,
    queryKey: CHAVE_PRECOS_PADRAO,
    queryFn: async (): Promise<PrecoPadraoCadastro[]> => {
      const { data, error } = await supabase
        .from('precos_padrao')
        .select(
          'id, servico, direcao, idioma_origem, idioma_destino, tipo_cliente, unidade, valor, moeda, ativo, valor_minimo',
        )
        .order('id')
      if (error) throw error
      return data.flatMap((l): PrecoPadraoCadastro[] => {
        // Agência e empresa estrangeira não têm linha (o banco só aceita pessoa física e jurídica).
        if (l.tipo_cliente !== 'pf' && l.tipo_cliente !== 'pj') return []
        if (l.unidade !== 'lauda' && l.unidade !== 'palavra') return []
        return [
          {
            id: l.id,
            servico: l.servico,
            direcao: l.direcao,
            idiomaOrigem: l.idioma_origem,
            idiomaDestino: l.idioma_destino,
            tipoCliente: l.tipo_cliente,
            unidade: l.unidade,
            valor: deNumericBanco(l.valor, 4),
            moeda: moedaDoBanco(l.moeda),
            ativo: l.ativo,
            valorMinimo: deNumericBanco(l.valor_minimo, 2),
          },
        ]
      })
    },
  })
}

/** Mensagem para a tela. */
export function mensagemDeErroPrecosPadrao(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string } | null
  if (e?.code === '42501') return 'Só a coordenação pode alterar os preços padrão.'
  if (e?.code === '23505') return 'Esse par já está na tabela.'
  if (e?.code === '23514') return 'Confira os valores: precisam ser zero ou mais.'
  return 'Não foi possível salvar. Tente de novo.'
}

/**
 * Grava as linhas (as alteradas e as novas, com `id` já definido) numa só chamada: tudo ou nada. Quem não está na
 * lista não muda. O valor novo vale para os orçamentos novos; os já salvos guardam o preço que tinham.
 */
export function useGravarPrecosPadrao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (linhas: PrecoPadraoCadastro[]) => {
      if (linhas.length === 0) return
      const { data, error } = await supabase
        .from('precos_padrao')
        .upsert(
          linhas.map((l) => {
            if (l.valor === null) throw new Error('valor obrigatório')
            return {
              id: l.id,
              servico: l.servico,
              direcao: l.direcao,
              idioma_origem: l.idiomaOrigem,
              idioma_destino: l.idiomaDestino,
              tipo_cliente: l.tipoCliente,
              unidade: l.unidade,
              valor: Number(paraNumericBanco(l.valor, 4)),
              moeda: l.moeda,
              ativo: l.ativo,
            }
          }),
          { onConflict: 'id' },
        )
        .select('id')
      if (error) throw error
      // RLS sem permissão pode devolver 0 linhas em vez de erro
      if (data.length !== linhas.length) throw Object.assign(new Error('sem permissão'), { code: '42501' })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_PRECOS_PADRAO }),
  })
}
