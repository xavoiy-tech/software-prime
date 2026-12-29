import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import type {
  ClienteCadastro,
  CondicaoDoCliente,
  CondicaoPagamento,
  DocumentoFiscal,
  PrecoCliente,
  Solicitante,
  TipoCliente,
  TipoValor,
} from '@/domain/clientes'
import {
  consultoresDeClientes,
  MENSAGEM_VENCIMENTO_BASE_NAO_GRAVADO,
  precisaGravarVencimentoBase,
} from '@/domain/clientes'
import { hoje } from '@/domain/diasUteis'
import { type Centavos, deNumericBanco, type Moeda, moedaDoBanco, paraNumericBanco } from '@/domain/dinheiro'
import type { BaseVencimento } from '@/domain/parcelas'
import { ehTempoEsgotado, MENSAGEM_TEMPO_ESGOTADO } from '@/domain/tempoMaximo'
import { ehBloqueioDoVerComo, MENSAGEM_VER_COMO } from '@/domain/verComo'
import { usePessoas } from './equipe'
import { supabase } from './supabase'

// Consultas e gravações dos clientes (T-18). Regras em src/domain/clientes.ts; a garantia de permissão é a
// RLS e a função salvar_cliente no banco (coordenação, comercial e financeiro; executor nem lê).
// Valores numéricos do banco passam por dinheiro.ts (inteiro na escala), nunca por conta com decimal.

export const CHAVE_CLIENTES = ['clientes'] as const
const CHAVE_CONDICOES = ['condicoes_pagamento'] as const
const CHAVE_FORMAS_CLIENTE = ['formas_pagamento', 'cliente'] as const

const TAMANHO_PAGINA = 1000

async function lerPagina(de: number) {
  const { data, error } = await supabase
    .from('clientes')
    .select(
      `*, cliente_solicitantes(id, nome, email, ativo, criado_em), cliente_precos(servico, direcao, idioma_origem, idioma_destino, unidade, valor, ativo), cliente_dados_fiscais(documento, endereco)`,
    )
    .order('id')
    .range(de, de + TAMANHO_PAGINA - 1)
  if (error) throw error
  return data
}

/** Clientes com solicitantes ativos, preços ativos, documento e endereço, numa consulta só. */
export function useClientes() {
  return useQuery({
    queryKey: CHAVE_CLIENTES,
    queryFn: async (): Promise<ClienteCadastro[]> => {
      // O Supabase corta em 1.000 linhas por consulta: lê em páginas para a lista nunca perder clientes.
      const todos: Awaited<ReturnType<typeof lerPagina>> = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const pagina = await lerPagina(de)
        todos.push(...pagina)
        if (pagina.length < TAMANHO_PAGINA) break
      }
      return todos.map((c): ClienteCadastro => {
        const fiscal = Array.isArray(c.cliente_dados_fiscais) ? c.cliente_dados_fiscais[0] : c.cliente_dados_fiscais
        return {
          id: c.id,
          nome: c.nome,
          tipo: c.tipo,
          email: c.email,
          telefone: c.telefone,
          clienteDesde: c.cliente_desde,
          atendenteId: c.atendente_id,
          moeda: moedaDoBanco(c.moeda),
          valorMinimo: deNumericBanco(c.valor_minimo, 2),
          urgenciaPct: deNumericBanco(c.urgencia_pct, 2) ?? 0,
          bvTipo: c.bv_tipo,
          bvValor: deNumericBanco(c.bv_valor, 2),
          condicaoPagamento: c.condicao_pagamento,
          condicaoDias: c.condicao_dias,
          condicaoTexto: c.condicao_texto,
          documentoFiscal: c.documento_fiscal,
          vencimentoBase: c.vencimento_base,
          formaPagamento: c.forma_pagamento,
          particularidadesTrabalho: c.particularidades_trabalho,
          particularidadesFinanceiro: c.particularidades_financeiro,
          obs: c.obs,
          followUpUltimo: c.follow_up_ultimo,
          followUpDias: c.follow_up_dias,
          pendente: c.pendente,
          ativo: c.ativo,
          atualizadoEm: c.atualizado_em,
          documento: fiscal?.documento ?? '',
          endereco: fiscal?.endereco ?? '',
          solicitantes: [...c.cliente_solicitantes]
            .filter((s) => s.ativo)
            .sort((a, b) => a.criado_em.localeCompare(b.criado_em))
            .map((s): Solicitante => ({ id: s.id, nome: s.nome, email: s.email ?? '' })),
          precos: c.cliente_precos
            .filter((p) => p.ativo)
            .map(
              (p): PrecoCliente => ({
                servico: p.servico,
                direcao: p.direcao,
                idiomaOrigem: p.idioma_origem,
                idiomaDestino: p.idioma_destino,
                unidade:
                  p.unidade === 'palavra' || p.unidade === 'pagina' || p.unidade === 'imagem' ? p.unidade : 'lauda',
                valor: deNumericBanco(p.valor, 4),
              }),
            ),
        }
      })
    },
  })
}

export function useCondicoesPagamento() {
  return useQuery({
    queryKey: CHAVE_CONDICOES,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<Array<CondicaoPagamento & { ativo: boolean }>> => {
      const { data, error } = await supabase
        .from('condicoes_pagamento')
        .select('codigo, nome, modo, dias, fora_o_mes, parcelas_dias, ativo')
        .order('ordem')
      if (error) throw error
      return data.map((c) => ({
        codigo: c.codigo,
        nome: c.nome,
        modo: c.modo,
        dias: c.dias,
        foraOMes: c.fora_o_mes,
        parcelasDias: c.parcelas_dias,
        ativo: c.ativo,
      }))
    },
  })
}

export interface FormaPagamentoCliente {
  codigo: string
  nome: string
  ativo: boolean
}

/** Formas de pagamento que o cliente usa (`uso_cliente`). */
export function useFormasPagamento() {
  return useQuery({
    queryKey: CHAVE_FORMAS_CLIENTE,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<FormaPagamentoCliente[]> => {
      const { data, error } = await supabase
        .from('formas_pagamento')
        .select('codigo, nome, ativo')
        .eq('uso_cliente', true)
        .order('ordem')
      if (error) throw error
      return data
    },
  })
}

/** Pessoas que podem atender clientes: internas, ativas, de perfil comercial ou coordenação. */
export function useConsultores() {
  const pessoas = usePessoas()
  const data = useMemo(() => (pessoas.data ? consultoresDeClientes(pessoas.data) : undefined), [pessoas.data])
  return { data, isError: pessoas.isError }
}

export interface DadosCliente {
  id?: string
  /** `ClienteCadastro.atualizadoEm` lido ao abrir: a gravação recusa se outra pessoa salvou depois. */
  atualizadoEmLido?: string
  nome: string
  /** Nulo = sem tipo (T-126): grava nulo. */
  tipo: TipoCliente | null
  email: string
  telefone: string
  clienteDesde: string | null
  atendenteId: string | null
  moeda: Moeda
  valorMinimo: Centavos | null
  urgenciaPct: number
  bvTipo: TipoValor
  bvValor: number | null
  condicao: CondicaoDoCliente
  documentoFiscal: DocumentoFiscal
  vencimentoBase: BaseVencimento
  /** Base já gravada: só atualiza `vencimento_base` se mudou. */
  vencimentoBaseLida?: BaseVencimento
  formaPagamento: string | null
  particularidadesTrabalho: string
  particularidadesFinanceiro: string
  obs: string
  followUpUltimo: string | null
  followUpDias: number
  documento: string
  endereco: string
  solicitantes: Solicitante[]
  precos: PrecoCliente[]
}

/** Mensagem para a tela: as do banco já vêm em português (raise exception). */
export function mensagemDeErroCliente(erro: unknown): string {
  if (erro instanceof ErroVencimentoBaseNaoGravado) return erro.message
  if (ehBloqueioDoVerComo(erro)) return MENSAGEM_VER_COMO
  if (ehTempoEsgotado(erro)) return MENSAGEM_TEMPO_ESGOTADO
  const e = erro as { code?: string; message?: string } | null
  if ((e?.code === 'P0001' || e?.code === 'PT409') && e.message) return e.message
  if (e?.code === '42501') return 'Você não tem permissão para alterar clientes.'
  return 'Não foi possível salvar. Tente de novo.'
}

function useInvalidarClientes() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: CHAVE_CLIENTES })
}

/** A ficha foi salva, mas o campo "Vencimento conta da" não. */
export class ErroVencimentoBaseNaoGravado extends Error {
  constructor(
    readonly idSalvo: string,
    readonly atualizadoEm: string | undefined,
    readonly causa: unknown,
  ) {
    super(MENSAGEM_VENCIMENTO_BASE_NAO_GRAVADO)
  }
}

/** Grava cliente, documento, endereço, solicitantes e preços numa única chamada (uma transação no banco). */
export function useSalvarCliente() {
  const invalidar = useInvalidarClientes()
  return useMutation({
    mutationFn: async (d: DadosCliente): Promise<string> => {
      const { data, error } = await supabase.rpc('salvar_cliente', {
        dados: {
          id: d.id ?? null,
          nome: d.nome,
          tipo: d.tipo,
          email: d.email,
          telefone: d.telefone,
          cliente_desde: d.clienteDesde,
          atendente_id: d.atendenteId,
          moeda: d.moeda,
          valor_minimo: d.valorMinimo === null ? null : paraNumericBanco(d.valorMinimo, 2),
          urgencia_pct: paraNumericBanco(d.urgenciaPct, 2),
          bv_tipo: d.bvTipo,
          bv_valor: d.bvValor === null ? null : paraNumericBanco(d.bvValor, 2),
          condicao_pagamento: d.condicao.codigo,
          condicao_dias: d.condicao.dias,
          condicao_texto: d.condicao.texto,
          documento_fiscal: d.documentoFiscal,
          forma_pagamento: d.formaPagamento,
          particularidades_trabalho: d.particularidadesTrabalho,
          particularidades_financeiro: d.particularidadesFinanceiro,
          obs: d.obs,
          follow_up_ultimo: d.followUpUltimo,
          follow_up_dias: d.followUpDias,
          documento: d.documento,
          endereco: d.endereco,
          solicitantes: d.solicitantes.map((s) => ({ id: s.id, nome: s.nome, email: s.email })),
          precos: d.precos.map((p) => ({
            servico: p.servico,
            direcao: p.direcao,
            idioma_origem: p.idiomaOrigem,
            idioma_destino: p.idiomaDestino,
            unidade: p.unidade,
            valor: p.valor === null ? null : paraNumericBanco(p.valor, 4),
          })),
        },
        atualizado_em_esperado: d.atualizadoEmLido,
      })
      if (error) throw error
      if (precisaGravarVencimentoBase(d.vencimentoBase, d.vencimentoBaseLida)) {
        const { data: linhas, error: erroBase } = await supabase
          .from('clientes')
          .update({ vencimento_base: d.vencimentoBase })
          .eq('id', data)
          .select('id')
        let falhou: unknown = erroBase
        if (!falhou && !linhas?.length) falhou = Object.assign(new Error('sem permissão'), { code: '42501' })
        if (falhou) {
          // A ficha já foi salva: devolve o id e a versão nova para a tela seguir editando o mesmo cliente.
          const { data: atual } = await supabase.from('clientes').select('atualizado_em').eq('id', data).maybeSingle()
          throw new ErroVencimentoBaseNaoGravado(data, atual?.atualizado_em, falhou)
        }
      }
      return data
    },
    onSettled: invalidar,
  })
}

/** RLS sem permissão devolve 0 linhas em vez de erro: vira erro de permissão. */
function exigirLinha(data: unknown[]) {
  if (!data.length) throw Object.assign(new Error('sem permissão'), { code: '42501' })
}

/**
 * T-190: grava o tipo no cadastro do cliente que ainda está sem ele. Só essa coluna, e só se estiver vazia (nunca
 * troca um tipo já preenchido). Devolve `false` quando nada foi gravado. Só termina depois de reler o cadastro.
 */
export function useInformarTipoDoCliente() {
  const qc = useQueryClient()
  const invalidar = useInvalidarClientes()
  return useMutation({
    mutationFn: async ({ id, tipo }: { id: string; tipo: TipoCliente }): Promise<boolean> => {
      const { data, error } = await supabase
        .from('clientes')
        .update({ tipo })
        .eq('id', id)
        .is('tipo', null)
        .select('id')
      if (error) throw error
      if (!data.length) return false
      // Gravado: a tela já passa a mostrar, mesmo que a releitura demore ou falhe.
      qc.setQueryData<ClienteCadastro[]>(CHAVE_CLIENTES, (lista) =>
        lista?.map((c) => (c.id === id ? { ...c, tipo } : c)),
      )
      return true
    },
    onSettled: invalidar,
  })
}

/** "Fiz hoje": grava a data de hoje (São Paulo) como último follow-up. */
export function useFollowUpHoje() {
  const invalidar = useInvalidarClientes()
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from('clientes')
        .update({ follow_up_ultimo: hoje() })
        .eq('id', id)
        .select('id')
      if (error) throw error
      exigirLinha(data)
    },
    onSettled: invalidar,
  })
}

/** Desativar (exclusão lógica) ou reativar o cliente. `desativado_em` é gravado pelo banco. */
export function useAlterarAtivoCliente() {
  const invalidar = useInvalidarClientes()
  return useMutation({
    mutationFn: async ({ id, ativo }: { id: string; ativo: boolean }) => {
      const { data, error } = await supabase.from('clientes').update({ ativo }).eq('id', id).select('id')
      if (error) throw error
      exigirLinha(data)
    },
    onSettled: invalidar,
  })
}
