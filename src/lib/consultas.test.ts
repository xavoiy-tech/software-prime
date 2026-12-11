import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import {
  OPCOES_PADRAO_DAS_CONSULTAS,
  relerAoVoltarParaAba,
  TEMPO_PARA_RELER_AO_VOLTAR_MS,
  VALIDADE_DA_LEITURA_MS,
} from './consultas'

describe('relerAoVoltarParaAba', () => {
  const agora = 1_000_000_000
  it('leitura recente não é refeita ao voltar para a aba', () => {
    expect(relerAoVoltarParaAba(agora - 60_000, undefined, agora)).toBe(false)
    expect(relerAoVoltarParaAba(agora - (TEMPO_PARA_RELER_AO_VOLTAR_MS - 1), VALIDADE_DA_LEITURA_MS, agora)).toBe(false)
  })

  it('leitura antiga é refeita ao voltar', () => {
    expect(relerAoVoltarParaAba(agora - TEMPO_PARA_RELER_AO_VOLTAR_MS, undefined, agora)).toBe(true)
  })

  it('leitura que declara validade zero é sempre refeita', () => {
    expect(relerAoVoltarParaAba(agora - 1_000, 0, agora)).toBe(true)
  })
})

describe('opções padrão das consultas', () => {
  it('a leitura comum não é refeita ao voltar logo; a que declara validade zero é', async () => {
    const c = new QueryClient({ defaultOptions: { queries: OPCOES_PADRAO_DAS_CONSULTAS } })
    const comum = new QueryObserver(c, { queryKey: ['comum'], queryFn: async () => 1 })
    const fresca = new QueryObserver(c, { queryKey: ['fresca'], queryFn: async () => 1, staleTime: 0 })
    const desligar = [comum.subscribe(() => {}), fresca.subscribe(() => {})]
    await Promise.all([comum.refetch(), fresca.refetch()])
    const aoVoltar = (chave: string) =>
      OPCOES_PADRAO_DAS_CONSULTAS.refetchOnWindowFocus(c.getQueryCache().find({ queryKey: [chave] }) as never)
    expect(c.getQueryCache().find({ queryKey: ['comum'] })?.options.retry).toBe(OPCOES_PADRAO_DAS_CONSULTAS.retry)
    expect(aoVoltar('comum')).toBe(false)
    expect(aoVoltar('fresca')).toBe(true)
    for (const d of desligar) d()
  })
})
