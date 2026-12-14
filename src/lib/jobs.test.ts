import { describe, expect, it, vi } from 'vitest'

type Linha = { id: string; liberado_em: string | null; aprovacao_desfeita_em: string | null }

const tabela = vi.hoisted(() => ({ linhas: [] as Linha[] }))

/** Como o supabase-js: a consulta é um só objeto, e cada filtro se acumula nele. */
vi.mock('./supabase', () => ({
  supabase: {
    from: () => {
      const filtros: ((l: Linha) => boolean)[] = []
      const valor = (l: Linha, coluna: string) => l[coluna as keyof Linha]
      const filtrar = (f: (l: Linha) => boolean) => {
        filtros.push(f)
        return consulta
      }
      const consulta = {
        select: () => consulta,
        order: () => consulta,
        is: (coluna: string, v: null) => filtrar((l) => valor(l, coluna) === v),
        not: (coluna: string, _op: 'is', v: null) => filtrar((l) => valor(l, coluna) !== v),
        gte: (coluna: string, v: string) => filtrar((l) => (valor(l, coluna) ?? '') >= v),
        range: async (de: number, ate: number) => ({
          data: tabela.linhas.filter((l) => filtros.every((f) => f(l))).slice(de, ate + 1),
          error: null,
        }),
      }
      return consulta
    },
  },
}))

import { lerEmPaginas } from './jobs'

const job = (id: string, liberado_em: string | null = null, aprovacao_desfeita_em: string | null = null): Linha => ({
  id,
  liberado_em,
  aprovacao_desfeita_em,
})

tabela.linhas = [
  job('aberto'),
  job('antigo', '2026-01-10T12:00:00Z'),
  job('recente', '2026-12-10T12:00:00Z'),
  job('desfeito', null, '2026-12-01T12:00:00Z'),
]

const lidos = async (liberados: boolean, desde?: string) =>
  (await lerEmPaginas<Linha>('*', liberados, desde)).map((l) => l.id)

describe('lerEmPaginas (jobs)', () => {
  it('em aberto traz só os não liberados (T-172)', async () => {
    expect(await lidos(false)).toEqual(['aberto'])
    expect(await lidos(false, '2026-12-01')).toEqual(['aberto'])
  })

  it('liberados traz o histórico, ou só o que foi liberado desde o dia pedido', async () => {
    expect(await lidos(true)).toEqual(['antigo', 'recente'])
    expect(await lidos(true, '2026-12-01')).toEqual(['recente'])
  })
})
