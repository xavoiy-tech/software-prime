import { useRef } from 'react'
import { type Moeda, moedaRetiradaEntre } from '@/domain/dinheiro'

/**
 * Moeda retirada da escolha (o US$, T-139) que o registro aberto já tem: lembra-a enquanto a seção está na tela, para
 * a pessoa poder trocar para real e voltar atrás antes de salvar. Sem moeda retirada, devolve `null`.
 */
export function useMoedaRetirada(atuais: readonly (Moeda | null)[], oferecidas: readonly Moeda[]): Moeda | null {
  const vista = useRef<Moeda | null>(null)
  vista.current = moedaRetiradaEntre(atuais, oferecidas) ?? vista.current
  return vista.current
}
