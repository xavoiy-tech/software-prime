/**
 * O que a janela do orçamento mostra enquanto os cadastros carregam (T-54, R29: nada do que foi digitado se perde).
 * Uma consulta só "falhou" se nunca trouxe dados: no TanStack Query, uma recarga em segundo plano que falha (a
 * internet cai um instante, a janela volta ao foco) liga o erro mas mantém os dados. Depois que o formulário abriu,
 * ele não é mais trocado por "Carregando…" nem por mensagem de erro.
 */

export interface SituacaoDaConsulta {
  isError: boolean
  data: unknown
}

export type SituacaoDaJanela = 'formulario' | 'erro' | 'carregando' | 'nao-encontrado'

/** Alguma consulta falhou sem nunca ter trazido dados. */
export function falhouAoCarregar(consultas: readonly SituacaoDaConsulta[]): boolean {
  return consultas.some((c) => c.isError && c.data === undefined)
}

export function situacaoDaJanela(s: {
  jaAbriu: boolean
  falhou: boolean
  pronto: boolean
  naoEncontrado: boolean
}): SituacaoDaJanela {
  if (s.jaAbriu) return 'formulario'
  if (s.falhou) return 'erro'
  if (!s.pronto) return 'carregando'
  if (s.naoEncontrado) return 'nao-encontrado'
  return 'formulario'
}
