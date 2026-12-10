import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deNumericBanco, moedaDoBanco } from '@/domain/dinheiro'
import type { ParametrosDeCalculo } from '@/domain/orcamento/calculo'
import type { DadosSalvarOrcamento, LinhaOrcamento, OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { deLinhas } from '@/domain/orcamento/gravacao'
import { type ParcelaCombinada, parcelasParaEnvio } from '@/domain/orcamento/parcelasDoOrcamento'
import { mensagemDeErroFuncaoOrcamento } from '@/domain/orcamento/transicoes'
import type { ParametrosPrazo } from '@/domain/prazo-orcamento'
import type { Json } from './database.types'
import { supabase } from './supabase'

// Leitura e gravação do orçamento inteiro (T-51). A conversão entre o formato do domínio e o do banco está em
// src/domain/orcamento/gravacao.ts; a permissão é a RLS (executor não lê nada) e a função salvar_orcamento
// (coordenação e comercial), que grava tudo numa transação só e recusa se outra pessoa salvou antes. A tela chama
// salvar_orcamento_e_parcelas (T-83 B5): a mesma gravação mais as parcelas combinadas, na mesma transação.

const CHAVE_ORCAMENTOS = ['orcamentos'] as const

/** Leitura aninhada do orçamento com opções, itens, destinos, intérpretes, arquivos, extras, eventos e previstas. */
export const SELECAO_ARVORE =
  '*, orcamento_opcoes(*, orcamento_itens(*, orcamento_item_destinos(*, orcamento_destino_profissionais(*)), ' +
  'orcamento_item_arquivos(*), orcamento_item_extras(*), orcamento_item_eventos(*), orcamento_item_paginas_previstas(*))), ' +
  'orcamento_parcelas(numero, valor)'

/** O orçamento inteiro; `null` quando não existe ou a pessoa não pode ler. */
export function useOrcamento(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE_ORCAMENTOS, id],
    enabled: id !== null,
    // A janela lê do banco toda vez que abre, mesmo com cópia guardada no navegador (T-115).
    refetchOnMount: 'always',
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
  /**
   * As parcelas combinadas a gravar. Sempre vai a chave: lista vazia remove as que existem (caixa desmarcada ou bloco
   * escondido), e o banco recusa lista não vazia quando o orçamento não pode ter parcelas.
   */
  parcelas: readonly ParcelaCombinada[]
}

/** Grava o orçamento inteiro (cabeçalho, partes e parcelas) numa única chamada; devolve id, número e o novo atualizado_em. */
export function useSalvarOrcamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ dados, atualizadoEmLido, parcelas }: PedidoSalvarOrcamento): Promise<OrcamentoGravado> => {
      const { data, error } = await supabase.rpc('salvar_orcamento_e_parcelas', {
        dados: { ...dados, parcelas: parcelasParaEnvio(parcelas) } as unknown as Json,
        ...(atualizadoEmLido ? { atualizado_em_esperado: atualizadoEmLido } : {}),
      })
      if (error) throw error
      const r = data as { id: string; numero: number | null; atualizado_em: string }
      return { id: r.id, numero: r.numero, atualizadoEm: r.atualizado_em }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE_ORCAMENTOS }),
  })
}

/**
 * Mensagem para a tela: as do banco já vêm em português (raise exception); "permission denied" em inglês vira a
 * frase padrão (T-52). O formulário usa `traduzirErroDaGravacao`, que também trata o clique duplo.
 */
export function mensagemDeErroOrcamento(erro: unknown): string {
  return mensagemDeErroFuncaoOrcamento(erro)
}

// ---------------------------------------------------------------------------
// O que o formulário do orçamento lê além do orçamento (T-54)

/** Idioma para as listas De/Para do formulário. */
export interface IdiomaDaLista {
  codigo: string
  nome: string
  ordem: number
  maisComum: boolean
  ativo: boolean
}

/** Idiomas em ordem (inclusive os desativados, para mostrar o valor atual de um orçamento antigo). */
export function useIdiomasDoFormulario() {
  return useQuery({
    queryKey: ['idiomas', 'formulario'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<IdiomaDaLista[]> => {
      const { data, error } = await supabase
        .from('idiomas')
        .select('codigo, nome, ordem, mais_comum, ativo')
        .order('ordem')
        .order('nome')
      if (error) throw error
      return data.map((i) => ({
        codigo: i.codigo,
        nome: i.nome,
        ordem: i.ordem,
        maisComum: i.mais_comum,
        ativo: i.ativo,
      }))
    },
  })
}

export interface ParametrosDoOrcamento {
  calculo: ParametrosDeCalculo
  prazo: ParametrosPrazo
}

/** `configuracao_empresa` (cartório, acréscimos, prazo) e as taxas por arquivo ativas. */
export function useParametrosDoOrcamento() {
  return useQuery({
    queryKey: ['configuracao_empresa', 'orcamento'],
    queryFn: async (): Promise<ParametrosDoOrcamento> => {
      const [config, taxas] = await Promise.all([
        supabase
          .from('configuracao_empresa')
          .select(
            'preco_apostila, preco_reconhecimento_firma, acrescimo_cartorio_pct, acrescimo_cotacao_pct, laudas_por_dia, paginas_por_dia, minutos_por_dia, folga_prazo_cliente_du, hora_padrao_fatal',
          )
          .single(),
        supabase.from('taxas_arquivo').select('idioma_codigo, moeda, valor').eq('ativo', true),
      ])
      if (config.error) throw config.error
      if (taxas.error) throw taxas.error
      const c = config.data
      return {
        calculo: {
          padraoApostila: deNumericBanco(c.preco_apostila, 2),
          padraoReconhecimento: deNumericBanco(c.preco_reconhecimento_firma, 2),
          acrescimoCartorioPct: deNumericBanco(c.acrescimo_cartorio_pct, 2) ?? 0,
          acrescimoCotacaoPct: deNumericBanco(c.acrescimo_cotacao_pct, 2) ?? 0,
          taxasArquivo: taxas.data.flatMap((t) => {
            const valor = deNumericBanco(t.valor, 2)
            moedaDoBanco(t.moeda)
            return valor === null ? [] : [{ idioma: t.idioma_codigo, valor }]
          }),
        },
        prazo: {
          laudasPorDia: c.laudas_por_dia,
          paginasPorDia: c.paginas_por_dia,
          minutosPorDia: c.minutos_por_dia,
          folgaPrazoClienteDu: c.folga_prazo_cliente_du,
          horaPadrao: c.hora_padrao_fatal.slice(0, 5),
        },
      }
    },
  })
}

/** O orçamento já virou job (só leitura sem "Editar"). Orçamento novo: falso sem consultar. */
export function useTemJob(id: string | null) {
  return useQuery({
    queryKey: [...CHAVE_ORCAMENTOS, id, 'tem-job'],
    enabled: id !== null,
    refetchOnMount: 'always',
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.rpc('orcamento_tem_job', { p_orcamento_id: id ?? '' })
      if (error) throw error
      return data
    },
  })
}
