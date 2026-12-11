import type { Query } from '@tanstack/react-query'
import { repetirLeitura } from '@/domain/tempoMaximo'

// Opções padrão das leituras do sistema (T-151, auditoria B-04). Antes não havia nenhuma: toda volta à aba do navegador
// e toda troca de tela relia as listas grandes (jobs, orçamentos, financeiro, arquivo) por inteiro, e a tela piscava.

/** Quanto tempo uma leitura vale ao trocar de tela: dentro disto a tela abre com o que já tem, sem reler. */
export const VALIDADE_DA_LEITURA_MS = 30_000

/** Ao voltar para a aba do navegador, só relê o que ficou mais tempo que isto sem atualizar. */
export const TEMPO_PARA_RELER_AO_VOLTAR_MS = 5 * 60_000

/**
 * Relê ao voltar para a aba? Sim quando a leitura pede dado sempre fresco (`staleTime: 0` declarado nela, como Contas a
 * pagar, custos e o financeiro do job) ou quando já passou do tempo acima. O React Query só relê, de fato, o que
 * também estiver vencido pela validade.
 */
export function relerAoVoltarParaAba(
  dataDaLeitura: number,
  validadeDaConsulta: unknown,
  agora: number = Date.now(),
): boolean {
  if (validadeDaConsulta === 0) return true
  return agora - dataDaLeitura >= TEMPO_PARA_RELER_AO_VOLTAR_MS
}

export const OPCOES_PADRAO_DAS_CONSULTAS = {
  // Leitura que estourou o tempo máximo (30 s) não é repetida sozinha 3 vezes: a tela mostra a falha com "Tentar de novo" (T-147).
  retry: repetirLeitura,
  staleTime: VALIDADE_DA_LEITURA_MS,
  refetchOnWindowFocus: (consulta: Query): boolean =>
    // `staleTime` fica nas opções da consulta (as da leitura que a abriu), que o tipo genérico não mostra.
    relerAoVoltarParaAba(consulta.state.dataUpdatedAt, (consulta.options as { staleTime?: unknown }).staleTime),
}
