import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { deNumericBanco, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import type { CategoriaExterno, ExternoDaLista, IdiomaOpcao, Par } from '@/domain/externos'
import { faixasDeJson, faixasParaJson } from '@/domain/faixas'
import type { ModoPagamento, PagamentoFornecedor } from '@/domain/pagamentoFornecedor'
import type { RegraCobranca } from '@/domain/regrasCobranca'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import type { Database } from './database.types'
import { supabase } from './supabase'

// Consultas e gravações dos executores externos (T-17). Regras em src/domain; a garantia de permissão
// é a RLS e a função salvar_pessoa_externa no banco (coordenação grava; financeiro lê).

export interface ExternoCadastro extends ExternoDaLista {
  id: string
  email: string | null
  telefone: string | null
  ativo: boolean
  /** Texto exato do banco: volta como está na trava de edição simultânea (não passa por Date). */
  atualizadoEm: string
  formaPagamento: string | null
  pagamento: PagamentoFornecedor
  /** Regras de cobrança ativas; vazio também quando o perfil não pode ler (só coordenação e financeiro leem). */
  regras: RegraCobranca[]
}

/** Colunas lidas de `regras_cobranca`. */
export const COLUNAS_DA_REGRA =
  'id, pessoa_id, etapa_cod, direcao, unidade, valor, moeda, palavras_por_lauda, faixas_digital, faixas_fisico, vigente_desde, vigente_ate, ativo'

type LinhaDaRegra = Pick<
  Database['public']['Tables']['regras_cobranca']['Row'],
  | 'id'
  | 'etapa_cod'
  | 'direcao'
  | 'unidade'
  | 'valor'
  | 'moeda'
  | 'palavras_por_lauda'
  | 'faixas_digital'
  | 'faixas_fisico'
  | 'vigente_desde'
  | 'vigente_ate'
  | 'ativo'
>

/** Uma linha de `regras_cobranca` no formato do domínio. */
export function regraDoBanco(x: LinhaDaRegra): RegraCobranca {
  return {
    id: x.id,
    etapa: x.etapa_cod,
    direcao: x.direcao,
    unidade: x.unidade,
    valor: deNumericBanco(x.valor, 4),
    moeda: moedaDoBanco(x.moeda),
    palavrasPorLauda: x.palavras_por_lauda,
    faixasDigital: faixasDeJson(x.faixas_digital),
    faixasFisico: faixasDeJson(x.faixas_fisico),
    vigenteDesde: x.vigente_desde,
    vigenteAte: x.vigente_ate,
    ativo: x.ativo,
  }
}

const CHAVE_EXTERNOS = ['externos'] as const
const CHAVE_IDIOMAS = ['idiomas'] as const
const CHAVE_FORMAS = ['formas_pagamento'] as const

/**
 * Executores externos com pares e, se `lerValores`, as regras de cobrança.
 * Quem não pode ler as regras nem faz a consulta (a RLS também negaria).
 */
export function useExternos(lerValores: boolean) {
  return useQuery({
    queryKey: [...CHAVE_EXTERNOS, lerValores],
    queryFn: async (): Promise<ExternoCadastro[]> => {
      const [pessoas, externos, pares, regras] = await Promise.all([
        supabase.from('pessoas').select('id, num, nome, email, telefone, obs, ativo, atualizado_em').eq('tipo', 'EXT'),
        supabase
          .from('externos')
          .select('pessoa_id, categorias, variante, forma_pagamento, pagamento_modo, pagamento_dias, pagamento_texto'),
        supabase.from('pessoa_pares').select('pessoa_id, idioma_origem, idioma_destino').eq('ativo', true),
        lerValores
          ? supabase.from('regras_cobranca').select(COLUNAS_DA_REGRA).eq('ativo', true)
          : Promise.resolve({ data: [], error: null }),
      ])
      for (const r of [pessoas, externos, pares, regras]) if (r.error) throw r.error

      const dadosDe = new Map((externos.data ?? []).map((e) => [e.pessoa_id, e]))
      return (pessoas.data ?? []).flatMap((p): ExternoCadastro[] => {
        const e = dadosDe.get(p.id)
        if (!e) return [] // pessoa EXT ainda sem dados de fornecedor
        return [
          {
            id: p.id,
            num: p.num,
            nome: p.nome,
            email: p.email,
            telefone: p.telefone,
            obs: p.obs,
            ativo: p.ativo,
            atualizadoEm: p.atualizado_em,
            variante: e.variante,
            categorias: e.categorias as CategoriaExterno[],
            formaPagamento: e.forma_pagamento,
            pagamento: {
              modo: e.pagamento_modo as ModoPagamento,
              dias: e.pagamento_dias,
              texto: e.pagamento_texto,
            },
            pares: (pares.data ?? [])
              .filter((x) => x.pessoa_id === p.id)
              .map((x): Par => ({ origem: x.idioma_origem, destino: x.idioma_destino })),
            regras: (regras.data ?? []).filter((x) => x.pessoa_id === p.id).map(regraDoBanco),
          },
        ]
      })
    },
  })
}

export interface DadosSensiveis {
  /** Só dígitos. */
  documento: string
  titular: string
  dadosPagamento: string
}

/** CPF/CNPJ e dados para pagamento: só coordenação e financeiro leem (RLS); os outros nem consultam. */
export function useDadosSensiveis(pessoaId: string | null, habilitado: boolean) {
  return useQuery({
    queryKey: ['dados_sensiveis', pessoaId],
    enabled: habilitado && pessoaId !== null,
    // Dado bancário nunca vem do cache: a ficha só abre com o que está gravado agora, senão salvar outro
    // campo traria de volta um Pix antigo. Sem recarga ao voltar para a janela (apagaria o que se digita).
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<DadosSensiveis> => {
      const { data, error } = await supabase
        .from('pessoas_dados_sensiveis')
        .select('documento, titular, dados_pagamento')
        .eq('pessoa_id', pessoaId as string)
        .maybeSingle()
      if (error) throw error
      return {
        documento: data?.documento ?? '',
        titular: data?.titular ?? '',
        dadosPagamento: data?.dados_pagamento ?? '',
      }
    },
  })
}

export interface Prioridades {
  assinatura: boolean
  traducao: boolean
}

/** Marca "mais comuns" (ASS e TRD) da pessoa em pessoa_capacidades: só a coordenação lê. */
export function usePrioridades(pessoaId: string | null, habilitado: boolean) {
  return useQuery({
    queryKey: ['pessoa_capacidades', 'externo', pessoaId],
    enabled: habilitado && pessoaId !== null,
    // Mesmo cuidado dos dados bancários: a marca é regravada a cada salvamento.
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<Prioridades> => {
      const { data, error } = await supabase
        .from('pessoa_capacidades')
        .select('etapa_cod, prioridade')
        .eq('pessoa_id', pessoaId as string)
        .eq('ativo', true)
        .in('etapa_cod', ['ASS', 'TRD'])
      if (error) throw error
      const marcada = (etapa: string) => data.some((c) => c.etapa_cod === etapa && c.prioridade > 0)
      return { assinatura: marcada('ASS'), traducao: marcada('TRD') }
    },
  })
}

export function useIdiomas() {
  return useQuery({
    queryKey: CHAVE_IDIOMAS,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<IdiomaOpcao[]> => {
      const { data, error } = await supabase
        .from('idiomas')
        .select('codigo, nome, sigla, ordem, mais_comum, ativo')
        .order('ordem')
      if (error) throw error
      return data.map((i) => ({
        codigo: i.codigo,
        nome: i.nome,
        sigla: i.sigla,
        ordem: i.ordem,
        maisComum: i.mais_comum,
        ativo: i.ativo,
      }))
    },
  })
}

export interface FormaPagamento {
  codigo: string
  nome: string
  ativo: boolean
}

/** Formas de pagamento que o fornecedor usa (`uso_fornecedor`). */
export function useFormasPagamentoFornecedor() {
  return useQuery({
    queryKey: CHAVE_FORMAS,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<FormaPagamento[]> => {
      const { data, error } = await supabase
        .from('formas_pagamento')
        .select('codigo, nome, ativo')
        .eq('uso_fornecedor', true)
        .order('ordem')
      if (error) throw error
      return data
    },
  })
}

export interface DadosExterno {
  id?: string
  /** `ExternoCadastro.atualizadoEm` lido ao abrir: a gravação recusa se outra pessoa salvou depois. */
  atualizadoEmLido?: string
  num: string
  nome: string
  email: string
  telefone: string
  obs: string
  categorias: CategoriaExterno[]
  variante: string
  formaPagamento: string | null
  pagamento: PagamentoFornecedor
  pares: Par[]
  regras: RegraCobranca[]
  prioridades: Prioridades
  /** Nulo = não mexe (financeiro não grava; a coordenação sempre envia). */
  dadosSensiveis: DadosSensiveis | null
}

/** Mensagem para a tela: as do banco já vêm em português (raise exception). */
export function mensagemDeErroExterno(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  if ((e?.code === 'P0001' || e?.code === 'PT409') && e.message) return e.message
  if (e?.code === '42501') return 'Só a coordenação pode alterar os executores externos.'
  return 'Não foi possível salvar. Tente de novo.'
}

function useInvalidarExternos() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: CHAVE_EXTERNOS }),
      qc.invalidateQueries({ queryKey: ['pessoas'] }),
      qc.invalidateQueries({ queryKey: ['dados_sensiveis'] }),
      qc.invalidateQueries({ queryKey: ['pessoa_capacidades'] }),
    ])
}

/** Grava pessoa, fornecedor, pares, valores, "mais comuns" e dados para pagamento numa única chamada. */
export function useSalvarExterno() {
  const invalidar = useInvalidarExternos()
  return useMutation({
    mutationFn: async (d: DadosExterno): Promise<string> => {
      const { data, error } = await supabase.rpc('salvar_pessoa_externa', {
        p_pessoa: {
          id: d.id ?? null,
          atualizado_em_lido: d.atualizadoEmLido ?? null,
          num: d.num,
          nome: d.nome,
          email: d.email,
          telefone: d.telefone,
          obs: d.obs,
        },
        p_externo: {
          categorias: d.categorias,
          variante: d.variante,
          forma_pagamento: d.formaPagamento,
          pagamento_modo: d.pagamento.modo,
          pagamento_dias: d.pagamento.dias,
          pagamento_texto: d.pagamento.texto,
        },
        p_pares: d.pares.map((p) => ({ origem: p.origem, destino: p.destino })),
        p_regras: d.regras.map((r) => ({
          id: r.id ?? null,
          etapa_cod: r.etapa,
          direcao: r.direcao,
          unidade: r.unidade,
          valor: r.valor === null ? null : paraNumericBanco(r.valor, 4),
          moeda: r.moeda,
          palavras_por_lauda: r.palavrasPorLauda,
          faixas_digital: r.faixasDigital ? faixasParaJson(r.faixasDigital) : null,
          faixas_fisico: r.faixasFisico ? faixasParaJson(r.faixasFisico) : null,
          vigente_desde: r.vigenteDesde,
          vigente_ate: r.vigenteAte,
        })),
        p_prioridades: { assinatura: d.prioridades.assinatura, traducao: d.prioridades.traducao },
        p_dados_sensiveis: d.dadosSensiveis
          ? {
              documento: d.dadosSensiveis.documento,
              titular: d.dadosSensiveis.titular,
              dados_pagamento: d.dadosSensiveis.dadosPagamento,
            }
          : null,
      })
      if (error) throw error
      return data
    },
    onSuccess: invalidar,
  })
}

/** Desativar (exclusão lógica) ou reativar o externo. `desativado_em` é gravado pelo banco. */
export function useAlterarAtivoExterno() {
  const invalidar = useInvalidarExternos()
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
