import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect } from 'react'
import type { ArgumentosDaCoordenacao } from '@/domain/job/filaDaCoordenacao'
import { mensagemDeErroFuncaoOrcamento } from '@/domain/orcamento/transicoes'
import { supabase } from './supabase'

// Botões embaixo da situação (T-82, T-119): `pausar_parte` (coordenação e o executor da parte), `priorizar_parte` e
// `tirar_prioridade` (só coordenação); o banco decide quem pode. Mais a releitura do resumo da equipe da aba
// Executores. Nenhuma regra aqui.

const RELEITURA_MS = 60_000

function conferir(error: { code?: string; message?: string } | null): void {
  if (error) throw new Error(mensagemDeErroFuncaoOrcamento(error))
}

export async function pausarParte(args: ArgumentosDaCoordenacao): Promise<void> {
  const { error } = await supabase.rpc('pausar_parte', args)
  conferir(error)
}

export async function priorizarParte(args: ArgumentosDaCoordenacao): Promise<void> {
  const { error } = await supabase.rpc('priorizar_parte', args)
  conferir(error)
}

export async function tirarPrioridade(args: ArgumentosDaCoordenacao): Promise<void> {
  const { error } = await supabase.rpc('tirar_prioridade', args)
  conferir(error)
}

/** Relê os jobs (resumo, processos sem executor e "Processos abertos") depois de uma ação. */
export function useRelerJobs() {
  const queryClient = useQueryClient()
  return useCallback(() => queryClient.invalidateQueries({ queryKey: ['jobs'] }), [queryClient])
}

/** Relê os jobs em aberto a cada 60 s, só com a tela visível. Voltar à aba e reconectar já são da consulta. */
export function useReleituraDaEquipe(ligada: boolean) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!ligada) return
    const intervalo = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void queryClient.invalidateQueries({ queryKey: ['jobs', 'lista', 'abertos'] })
    }, RELEITURA_MS)
    return () => window.clearInterval(intervalo)
  }, [ligada, queryClient])
}
