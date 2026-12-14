import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ehModeloWord,
  ehTipoChavePix,
  ehTipoChavePixConsultor,
  type ModeloWord,
  type TipoChavePix,
  type TipoChavePixConsultor,
} from '@/domain/configuracao'
import { type Centavos, deNumericBanco, type Moeda, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { supabase } from './supabase'

// Consultas e gravações das configurações da empresa (T-14). Valida em src/domain/configuracao.ts;
// a garantia de permissão é a RLS (só a coordenação altera; comercial e financeiro leem). O imposto padrão tem gravação
// própria (`salvar_imposto_padrao`: coordenação e financeiro; T-168).

export interface ConfiguracaoEmpresa {
  cnpj: string | null
  razaoSocial: string | null
  chavePix: string | null
  tipoChavePix: TipoChavePix | null
  titularPix: string | null
  /** Conta da própria empresa, impressa no texto da nota (T-155). */
  banco: string | null
  agencia: string | null
  conta: string | null
  precoApostila: Centavos | null
  precoReconhecimentoFirma: Centavos | null
  moedaPrecos: Moeda
  /** Imposto padrão, o de todo job (T-168), na escala 2 (18% = 1800). O banco nunca o deixa vazio. */
  impostoPct: number
}

export interface AssinaturaConsultor {
  pessoaId: string
  cargo: string | null
  modeloWord: ModeloWord
  /** Chave da imagem da assinatura no bucket `modelos` (T-66), ou nulo. */
  imagemAssinaturaPath: string | null
}

const CHAVE_CONFIGURACAO = ['configuracao_empresa'] as const
const CHAVE_ASSINATURAS = ['assinaturas_consultores'] as const

export function useConfiguracaoEmpresa(habilitada = true) {
  return useQuery({
    enabled: habilitada,
    queryKey: CHAVE_CONFIGURACAO,
    queryFn: async (): Promise<ConfiguracaoEmpresa> => {
      const { data, error } = await supabase
        .from('configuracao_empresa')
        .select(
          'cnpj, razao_social, chave_pix, tipo_chave_pix, titular_pix, banco, agencia, conta, preco_apostila, preco_reconhecimento_firma, moeda_precos, imposto_padrao_pct',
        )
        .single()
      if (error) throw error
      const impostoPct = deNumericBanco(data.imposto_padrao_pct, 2)
      // Nunca 18% em silêncio: sem o padrão gravado, a leitura falha e a tela mostra o erro (AGENTS 10).
      if (impostoPct === null) throw new Error('O imposto padrão não está preenchido em Configurações.')
      return {
        cnpj: data.cnpj,
        razaoSocial: data.razao_social,
        chavePix: data.chave_pix,
        tipoChavePix: ehTipoChavePix(data.tipo_chave_pix) ? data.tipo_chave_pix : null,
        titularPix: data.titular_pix,
        banco: data.banco,
        agencia: data.agencia,
        conta: data.conta,
        precoApostila: deNumericBanco(data.preco_apostila, 2),
        precoReconhecimentoFirma: deNumericBanco(data.preco_reconhecimento_firma, 2),
        moedaPrecos: moedaDoBanco(data.moeda_precos),
        impostoPct,
      }
    },
  })
}

export function useAssinaturas(habilitada = true) {
  return useQuery({
    enabled: habilitada,
    queryKey: CHAVE_ASSINATURAS,
    queryFn: async (): Promise<AssinaturaConsultor[]> => {
      const { data, error } = await supabase
        .from('assinaturas_consultores')
        .select('pessoa_id, cargo, modelo_word, imagem_assinatura_path')
      if (error) throw error
      return data.map((a) => ({
        pessoaId: a.pessoa_id,
        cargo: a.cargo,
        modeloWord: ehModeloWord(a.modelo_word) ? a.modelo_word : 'padrao',
        imagemAssinaturaPath: a.imagem_assinatura_path,
      }))
    },
  })
}

/** Chave Pix própria do consultor (T-121, R4). Os dois campos vêm juntos ou nenhum (vale a chave da empresa). */
export interface PixDoConsultor {
  pessoaId: string
  chave: string | null
  tipo: TipoChavePixConsultor | null
}

const CHAVE_PIX_CONSULTORES = ['consultores_pix'] as const

/** Lê as chaves Pix dos consultores (coordenação, comercial e financeiro; a chave sai impressa no orçamento). */
export function usePixDosConsultores(habilitada = true) {
  return useQuery({
    enabled: habilitada,
    queryKey: CHAVE_PIX_CONSULTORES,
    queryFn: async (): Promise<PixDoConsultor[]> => {
      const { data, error } = await supabase.from('consultores_pix').select('pessoa_id, chave_pix, tipo_chave_pix')
      if (error) throw error
      return data.map((p) => {
        const tipo = ehTipoChavePixConsultor(p.tipo_chave_pix) ? p.tipo_chave_pix : null
        // Tipo e chave andam juntos: se um dos dois não serve, a linha vale como vazia (chave da empresa).
        return { pessoaId: p.pessoa_id, chave: tipo ? p.chave_pix : null, tipo }
      })
    },
  })
}

const vazioParaNulo = (texto: string): string | null => {
  const t = texto.trim()
  return t === '' ? null : t
}

/**
 * Inteiro na escala 2 → número da coluna numeric(_,2). O texto de `paraNumericBanco` ("164.14") volta
 * idêntico no JSON (14 dígitos cabem nos 15 da precisão do número), então não há arredondamento.
 */
const paraColuna = (escala2: number | null): number | null =>
  escala2 === null ? null : Number(paraNumericBanco(escala2, 2))

/** Mensagem para a tela. Erro de regra do banco já vem em português; o resto é genérico. */
export function mensagemDeErroConfiguracao(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  if (e?.code === 'P0001' && e.message) return e.message
  if (e?.code === '42501') return 'Só a coordenação pode alterar as configurações.'
  return 'Não foi possível salvar. Tente de novo.'
}

/** Dados já conferidos por `validarConfiguracao`; `cnpj` só com dígitos (ou vazio). */
export interface GravarConfiguracao {
  cnpj: string
  razaoSocial: string
  chavePix: string
  tipoChavePix: TipoChavePix | null
  titularPix: string
  banco: string
  agencia: string
  conta: string
  precoApostila: Centavos | null
  precoReconhecimentoFirma: Centavos | null
}

export function useSalvarConfiguracao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (d: GravarConfiguracao) => {
      const { data, error } = await supabase
        .from('configuracao_empresa')
        .update({
          cnpj: vazioParaNulo(d.cnpj),
          razao_social: vazioParaNulo(d.razaoSocial),
          chave_pix: vazioParaNulo(d.chavePix),
          tipo_chave_pix: d.tipoChavePix,
          titular_pix: vazioParaNulo(d.titularPix),
          banco: vazioParaNulo(d.banco),
          agencia: vazioParaNulo(d.agencia),
          conta: vazioParaNulo(d.conta),
          preco_apostila: paraColuna(d.precoApostila),
          preco_reconhecimento_firma: paraColuna(d.precoReconhecimentoFirma),
        })
        .eq('id', true)
        .select('id')
      if (error) throw error
      // RLS sem permissão devolve 0 linhas em vez de erro
      if (!data.length) throw Object.assign(new Error('sem permissão'), { code: '42501' })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_CONFIGURACAO }),
  })
}

/** Mensagem do imposto padrão para a tela: as recusas do banco já vêm em português (P0001 e PT409). */
export function mensagemDeErroDoImposto(erro: unknown): string {
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  if ((e?.code === 'P0001' || e?.code === 'PT409') && e.message) return e.message
  if (e?.code === '42501') return 'Você não tem permissão para mudar o imposto.'
  return 'Não foi possível salvar o imposto. Tente de novo.'
}

/**
 * Grava o imposto padrão (`salvar_imposto_padrao`, T-168): coordenação e financeiro. `anterior` é o que a tela leu ao
 * abrir; se outra pessoa mudou antes, o banco recusa ("Feche e abra de novo"). Já conferido por `lerImpostoPadrao`.
 */
export function useSalvarImpostoPadrao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ pct, anterior }: { pct: number; anterior: number }) => {
      const { error } = await supabase.rpc('salvar_imposto_padrao', {
        p_pct: Number(paraNumericBanco(pct, 2)),
        p_pct_anterior: Number(paraNumericBanco(anterior, 2)),
      })
      if (error) throw error
    },
    // As telas calculam o imposto de cada job a partir da configuração: relê-la basta. Também na recusa (outra pessoa
    // pode ter mudado o imposto: a tela passa a mostrar o valor novo).
    onSettled: () => qc.invalidateQueries({ queryKey: CHAVE_CONFIGURACAO }),
  })
}

/** Cria a linha da pessoa se ainda não existir (upsert por pessoa_id). */
export function useSalvarAssinaturas() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (linhas: { pessoaId: string; cargo: string; modeloWord: ModeloWord }[]) => {
      if (linhas.length === 0) return
      const { error } = await supabase.from('assinaturas_consultores').upsert(
        linhas.map((l) => ({ pessoa_id: l.pessoaId, cargo: vazioParaNulo(l.cargo), modelo_word: l.modeloWord })),
        { onConflict: 'pessoa_id' },
      )
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_ASSINATURAS }),
  })
}

/**
 * Grava a chave Pix de cada consultor alterado (upsert por pessoa_id). Chave e tipo vazios põem os dois em nulo
 * (nunca apaga a linha): volta a valer a chave da empresa. Já conferido por `validarChavePixConsultor`.
 */
export function useSalvarPixDosConsultores() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (linhas: { pessoaId: string; chave: string; tipo: TipoChavePixConsultor | null }[]) => {
      if (linhas.length === 0) return
      const { error } = await supabase.from('consultores_pix').upsert(
        linhas.map((l) => {
          const chave = vazioParaNulo(l.chave)
          return { pessoa_id: l.pessoaId, chave_pix: chave, tipo_chave_pix: chave === null ? null : l.tipo }
        }),
        { onConflict: 'pessoa_id' },
      )
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHAVE_PIX_CONSULTORES }),
  })
}
