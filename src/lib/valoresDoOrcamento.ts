import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useAviso } from '@/app/ui'
import type { Centavos } from '@/domain/dinheiro'
import { mensagemDeErroFuncaoOrcamento } from '@/domain/orcamento/transicoes'
import type { ExternoParaLista } from '@/domain/orcamento/valoresDaTela'
import { registrarErro } from './erros'
import { useExternos } from './externos'
import { salvarPadraoCartorio } from './orcamentoFuncoes'
import { supabase } from './supabase'

// Leituras e gravações da tela de valores do orçamento (T-56). As regras ficam em src/domain/orcamento.

/**
 * Fornecedores e intérpretes para a cotação: os externos cadastrados (ativos e desativados; a lista só mostra os
 * ativos). Sem valores de cobrança: o comercial lê só nomes, categorias e pares (RLS).
 */
export function useFornecedoresDoOrcamento(): { externos: ExternoParaLista[]; pronto: boolean } {
  const consulta = useExternos(false)
  const externos = useMemo<ExternoParaLista[]>(
    () =>
      (consulta.data ?? []).map((e) => ({
        id: e.id,
        nome: e.nome,
        categorias: e.categorias,
        pares: e.pares,
        ativo: e.ativo,
      })),
    [consulta.data],
  )
  return { externos, pronto: consulta.data !== undefined }
}

/** "Salvar como padrão" do cartório (apostila ou reconhecimento de firma). Avisa o resultado; não muda o orçamento. */
export function useSalvarPadraoCartorio() {
  const { avisar, avisarErro } = useAviso()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (valores: { apostila?: Centavos; reconhecimentoFirma?: Centavos }) => salvarPadraoCartorio(valores),
    onSuccess: () => {
      avisar('Valor padrão do cartório atualizado')
      void qc.invalidateQueries({ queryKey: ['configuracao_empresa'] })
    },
    onError: (e) => avisarErro(mensagemDeErroFuncaoOrcamento(e)),
  })
}

/**
 * Depois de salvar: a forma de pagamento escolhida passa a ser a do cliente quando ele ainda não tinha uma
 * (mesma regra do protótipo). Só atualiza a forma; falha não desfaz o orçamento (quem chama só avisa).
 */
export async function salvarFormaDoCliente(clienteId: string, forma: string): Promise<void> {
  const { error } = await supabase.from('clientes').update({ forma_pagamento: forma }).eq('id', clienteId)
  if (error) {
    // Não passa por useMutation nem por erroDaFuncao: registra aqui (T-10).
    registrarErro(error, 'gravacao')
    throw error
  }
}
