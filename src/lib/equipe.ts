import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Capacidade, CapacidadeSelecionada, Funcao, Perfil, PessoaEquipe, TipoEtapa } from '@/domain/equipe'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO, type PessoaDoVerComo } from '@/domain/verComo'
import { supabase } from './supabase'

// Consultas e gravações da equipe interna (T-16). Regras ficam em src/domain/equipe.ts;
// a garantia de permissão é a RLS e a função salvar_pessoa_interna no banco.

export interface PessoaCadastro extends PessoaEquipe {
  nomeAssinatura: string | null
  obs: string | null
}

const CHAVE_PESSOAS = ['pessoas'] as const
const CHAVE_FUNCOES = ['funcoes'] as const
const CHAVE_TIPOS_ETAPA = ['tipos_etapa'] as const
const CHAVE_CAPACIDADES = ['pessoa_capacidades'] as const

/** Todas as pessoas (internas e externas): o nº não se repete entre elas. */
export function usePessoas() {
  return useQuery({
    queryKey: CHAVE_PESSOAS,
    queryFn: async (): Promise<PessoaCadastro[]> => {
      const { data, error } = await supabase
        .from('pessoas')
        .select('id, num, nome, tipo, funcao, perfil, ativo, user_id, nome_assinatura, obs')
      if (error) throw error
      return data.map((p) => ({
        id: p.id,
        num: p.num,
        nome: p.nome,
        tipo: p.tipo,
        funcao: p.funcao,
        perfil: p.perfil,
        ativo: p.ativo,
        userId: p.user_id,
        nomeAssinatura: p.nome_assinatura,
        obs: p.obs,
      }))
    },
  })
}

export function useFuncoes() {
  return useQuery({
    queryKey: CHAVE_FUNCOES,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<(Funcao & { ordem: number })[]> => {
      const { data, error } = await supabase
        .from('funcoes')
        .select('nome, ordem, administrativa, consultor, ativo')
        .order('ordem')
      if (error) throw error
      return data
    },
  })
}

export function useTiposEtapa() {
  return useQuery({
    queryKey: CHAVE_TIPOS_ETAPA,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<TipoEtapa[]> => {
      const { data, error } = await supabase
        .from('tipos_etapa')
        .select('codigo, nome, ordem_padrao, cor, regra_executor, ativo')
        .order('ordem_padrao')
      if (error) throw error
      return data.map((t) => ({
        codigo: t.codigo,
        nome: t.nome,
        ordemPadrao: t.ordem_padrao,
        cor: t.cor,
        regraExecutor: t.regra_executor,
        ativo: t.ativo,
      }))
    },
  })
}

/** Só a coordenação lê (RLS); para os demais perfis a consulta nem é feita. */
export function useCapacidades(habilitada: boolean) {
  return useQuery({
    queryKey: CHAVE_CAPACIDADES,
    enabled: habilitada,
    queryFn: async (): Promise<Capacidade[]> => {
      const { data, error } = await supabase
        .from('pessoa_capacidades')
        .select('pessoa_id, etapa_cod, prioridade, par_raro, ativo')
        .eq('ativo', true)
      if (error) throw error
      return data.map((c) => ({
        pessoaId: c.pessoa_id,
        etapaCod: c.etapa_cod,
        prioridade: c.prioridade,
        parRaro: c.par_raro,
        ativo: c.ativo,
      }))
    },
  })
}

/** Equipe interna ativa para o seletor do "Ver como" (T-102); a consulta só é feita para a coordenação real. */
export function usePessoasDoVerComo(habilitada: boolean) {
  return useQuery({
    queryKey: [...CHAVE_PESSOAS, 'ver-como'],
    enabled: habilitada,
    queryFn: async (): Promise<PessoaDoVerComo[]> => {
      const { data, error } = await supabase
        .from('pessoas')
        .select('id, nome, tipo, perfil, ativo, user_id, login_desativado_em')
        .eq('tipo', 'INT')
        .eq('ativo', true)
      if (error) throw error
      return data.map((p) => ({
        id: p.id,
        nome: p.nome,
        tipo: p.tipo,
        perfil: p.perfil,
        ativo: p.ativo,
        userId: p.user_id,
        loginDesativadoEm: p.login_desativado_em,
      }))
    },
  })
}

export interface DadosPessoaInterna {
  id?: string
  num: string
  nome: string
  funcao: string | null
  perfil: Perfil | null
  nomeAssinatura: string
  obs: string
}

/** Mensagem para a tela: as do banco já vêm em português (raise exception); o resto é genérico. */
export function mensagemDeErro(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  if (e?.code === 'P0001' && e.message) return e.message
  if (e?.code === '42501') return 'Só a coordenação pode alterar a equipe.'
  return 'Não foi possível salvar. Tente de novo.'
}

function useInvalidarEquipe() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: CHAVE_PESSOAS }),
      qc.invalidateQueries({ queryKey: CHAVE_CAPACIDADES }),
    ])
}

/** Grava a pessoa e as capacidades numa única chamada (tudo ou nada). */
export function useSalvarPessoaInterna() {
  const invalidar = useInvalidarEquipe()
  return useMutation({
    mutationFn: async ({
      pessoa,
      capacidades,
    }: {
      pessoa: DadosPessoaInterna
      capacidades: CapacidadeSelecionada[]
    }) => {
      const { data, error } = await supabase.rpc('salvar_pessoa_interna', {
        p_pessoa: {
          id: pessoa.id ?? null,
          num: pessoa.num,
          nome: pessoa.nome,
          funcao: pessoa.funcao,
          perfil: pessoa.perfil,
          nome_assinatura: pessoa.nomeAssinatura,
          obs: pessoa.obs,
        },
        p_capacidades: capacidades.map((c) => ({
          etapa_cod: c.etapaCod,
          prioridade: c.prioridade,
          par_raro: c.parRaro,
        })),
      })
      if (error) throw error
      return data
    },
    onSuccess: invalidar,
  })
}

/** Desativar (exclusão lógica) ou reativar. `desativado_em` é gravado pelo banco. */
export function useDefinirAtivo() {
  const invalidar = useInvalidarEquipe()
  return useMutation({
    mutationFn: async ({ id, ativo }: { id: string; ativo: boolean }) => {
      const { data, error } = await supabase.from('pessoas').update({ ativo }).eq('id', id).select('id')
      if (error) throw error
      // RLS sem permissão devolve 0 linhas em vez de erro
      if (!data.length) throw Object.assign(new Error('sem permissão'), { code: '42501' })
      return data
    },
    onSuccess: invalidar,
  })
}
