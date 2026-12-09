import { useRef } from 'react'
import type { Moeda } from '@/domain/dinheiro'

/**
 * Moeda retirada da escolha (o US$, T-139) que o registro aberto já tem: lembra-a enquanto a seção está na tela, para
 * a pessoa poder trocar para real e voltar atrás antes de salvar. Sem moeda retirada, devolve `null`.
 */
export function useMoedaRetirada(atual: Moeda | null, oferecidas: readonly Moeda[]): Moeda | null {
  const vista = useRef<Moeda | null>(null)
  if (atual !== null && !oferecidas.includes(atual)) vista.current = atual
  return vista.current
}
