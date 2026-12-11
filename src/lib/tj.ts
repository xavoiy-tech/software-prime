import { useQuery } from '@tanstack/react-query'
import {
  type BlocoParaGravar,
  type CatalogoDoTj,
  numeroDoJobDoTj,
  type RegistroDeTj,
  type TjUsado,
} from '@/domain/job/tj'
import { erroDaFuncao } from './orcamentoFuncoes'
import { supabase } from './supabase'

// TJ, o termo da tradução juramentada (T-75, N-43, parte C). Só leitura e gravação: quem decide o que é um TJ, quantos
// são e o que sugerir está em src/domain/job/tj.ts. A permissão é a RLS (`tjs`: coordenação, comercial e financeiro leem;
// só a coordenação grava, e só por `salvar_tj`).

/** Colunas de `tjs` que as regras leem, para ir junto do orçamento do job. */
export const SELECAO_TJS =
  'tjs(id, item_id, destino_id, ordem, numero, livro, juramentado_id, folha_inicial, folha_final, criado_em, ' +
  'atualizado_em, removido_em)'

export interface LinhaDoTj {
  id: string
  item_id: string | null
  destino_id: string | null
  ordem: number
  numero: number
  livro: string | null
  juramentado_id: string | null
  folha_inicial: number | null
  folha_final: number | null
  criado_em: string
  atualizado_em: string
  /** Retirado (exclusão lógica): não conta. */
  removido_em: string | null
}

/** Só os TJs ativos: o retirado não conta como usado (R4). */
export function registrosDeTj(linhas: readonly LinhaDoTj[] | null | undefined): RegistroDeTj[] {
  return (linhas ?? [])
    .filter((l) => l.removido_em === null)
    .map((l) => ({
      id: l.id,
      itemId: l.item_id,
      destinoId: l.destino_id,
      ordem: l.ordem,
      numero: l.numero,
      livro: l.livro,
      juramentadoId: l.juramentado_id,
      folhaInicial: l.folha_inicial,
      folhaFinal: l.folha_final,
      gravadoEm: l.criado_em,
      atualizadoEm: l.atualizado_em,
    }))
}

/** Quais idiomas pedem TJ, e quais só perto da assinatura (marcas do banco, nunca o nome). */
export function useCatalogoDoTj() {
  return useQuery({
    queryKey: ['idiomas', 'tj'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<CatalogoDoTj> => {
      const { data, error } = await supabase.from('idiomas').select('codigo, exige_tj, tj_so_na_assinatura')
      if (error) throw error
      return new Map(
        data.map((i) => [i.codigo, { exigeTj: i.exige_tj, soNaAssinatura: i.tj_so_na_assinatura }] as const),
      )
    },
  })
}

const TAMANHO_PAGINA = 1000

interface LinhaDoUsado {
  destino_id: string | null
  numero: number
  livro: string | null
  juramentado_id: string | null
  folha_final: number | null
  atualizado_em: string
  orcamentos: { jobs: { numero: number | null; aprovacao_desfeita_em: string | null }[] } | null
}

/**
 * Os TJs usados em qualquer job, com livro (para sugerir o próximo número e a próxima folha e avisar número repetido).
 * Em páginas: o histórico só cresce. A chave começa por `jobs` para a janela do job reler depois de gravar.
 */
export function useTjsUsados(habilitado = true) {
  return useQuery({
    enabled: habilitado,
    queryKey: ['jobs', 'tj-usados'],
    refetchOnMount: 'always',
    queryFn: async (): Promise<TjUsado[]> => {
      const usados: TjUsado[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('tjs')
          .select(
            'destino_id, numero, livro, juramentado_id, folha_final, atualizado_em, ' +
              'orcamentos(jobs!jobs_orcamento_id_fkey(numero, aprovacao_desfeita_em))',
          )
          .is('removido_em', null)
          .not('livro', 'is', null)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        const linhas = data as unknown as LinhaDoUsado[]
        for (const l of linhas) {
          usados.push({
            destinoId: l.destino_id,
            numero: l.numero,
            livro: l.livro,
            juramentadoId: l.juramentado_id,
            folhaFinal: l.folha_final,
            gravadoEm: l.atualizado_em,
            jobNumero: numeroDoJobDoTj(
              (l.orcamentos?.jobs ?? []).map((j) => ({
                numero: j.numero,
                aprovacaoDesfeita: !!j.aprovacao_desfeita_em,
              })),
            ),
          })
        }
        if (linhas.length < TAMANHO_PAGINA) break
      }
      return usados
    },
  })
}

/**
 * Grava os blocos de TJ que mudaram (`salvar_tj`: tudo ou nada). Só a coordenação; job liberado também. As recusas já vêm
 * em português; "alterado por outra pessoa" é `ErroDoOrcamento.alteradoPorOutraPessoa`.
 */
export async function salvarTj(jobId: string, blocos: readonly BlocoParaGravar[]): Promise<void> {
  const { error } = await supabase.rpc('salvar_tj', { p_job_id: jobId, p_blocos: blocos as unknown as never })
  if (error) throw erroDaFuncao(error)
}
