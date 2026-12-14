import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type Centavos, deNumericBanco } from '@/domain/dinheiro'
import { situacaoDoStandBy } from '@/domain/job/standby'
import { mensagemDeErroNumeracao, mensagemDeSalvoEmParte, type TipoDeNumero } from '@/domain/numeracao'
import type { LinhaOrcamento, OrcamentoGravavel } from '@/domain/orcamento/gravacao'
import { deLinhas } from '@/domain/orcamento/gravacao'
import type { CatalogoIdiomas } from '@/domain/orcamento/item'
import type { PadroesDoCartorio } from '@/domain/orcamento/validacao'
import { periodosDeStandBy, SELECAO_STANDBY } from './jobs'
import { SELECAO_ARVORE } from './orcamentos'
import { supabase } from './supabase'

// Leituras da aba Orçamentos (T-53, N-21): a lista, o que as regras do status precisam dos cadastros e o card de
// numeração. Só leitura e o ajuste do último número; a permissão é a RLS (financeiro lê os orçamentos, não lê
// a numeração; executor não lê nada). Nenhuma regra aqui: elas ficam em src/domain.

const CHAVE_ORCAMENTOS = ['orcamentos'] as const
const CHAVE_NUMERACAO = ['numeracao'] as const
const TAMANHO_PAGINA = 300

export interface OrcamentoDaConsulta {
  orcamento: OrcamentoGravavel
  /** Total de cada opção gravado pelo formulário (`orcamento_opcoes.total_sistema`); nulo = sem total. */
  totaisPorOpcao: (Centavos | null)[]
}

/** Orçamentos não arquivados, inteiros (a lista calcula o status de cada um). Lê em páginas: o limite por consulta é 1.000. */
export function useOrcamentosDaLista() {
  return useQuery({
    queryKey: [...CHAVE_ORCAMENTOS, 'lista'],
    queryFn: async (): Promise<OrcamentoDaConsulta[]> => {
      const todos: LinhaOrcamento[] = []
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('orcamentos')
          .select(SELECAO_ARVORE)
          .is('arquivado_em', null)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        todos.push(...(data as unknown as LinhaOrcamento[]))
        if (data.length < TAMANHO_PAGINA) break
      }
      return todos.map((l) => ({
        orcamento: deLinhas(l),
        // `total_sistema` de cada opção, na ordem das opções (a conversão para o domínio descarta este campo).
        totaisPorOpcao: [...(l.orcamento_opcoes ?? [])]
          .sort((a, b) => a.numero - b.numero)
          .map((o) => deNumericBanco(o.total_sistema, 2)),
      }))
    },
  })
}

export interface JobDoOrcamento {
  id: string
  numero: number | null
  documentoFinalRecebidoEm: string | null
  aprovadoEm: string
  /** `pronto_em`: a coordenação clicou "Disponível para liberar" (T-84). */
  prontoEm: string | null
  liberadoEm: string | null
  canceladoEm: string | null
  /** Início do stand by aberto; nulo = o job não está parado. */
  standByDesde: string | null
  motivoStandBy: string | null
  /** Valor do job (a cópia congelada, T-162 M8), em centavos; nulo quando a cópia não o tem. */
  valor: Centavos | null
  /** Número da opção do job na cópia, quando o pedido tinha opções. */
  opcaoNumero: number | null
}

/** O valor da cópia congelada em centavos; formato estranho = nulo (a lista mostra o total gravado do pedido). */
function valorDaCopia(v: unknown): Centavos | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null
  try {
    return deNumericBanco(v, 2)
  } catch {
    return null
  }
}

/**
 * Job ativo de cada orçamento (T-63): o que existe e não teve a aprovação desfeita. Coordenação, comercial e
 * financeiro leem (RLS). Fica sob a chave dos orçamentos: invalidar a lista recarrega também os jobs.
 */
export function useJobsDosOrcamentos() {
  return useQuery({
    queryKey: [...CHAVE_ORCAMENTOS, 'jobs'],
    queryFn: async (): Promise<Map<string, JobDoOrcamento>> => {
      const porOrcamento = new Map<string, JobDoOrcamento>()
      for (let de = 0; ; de += TAMANHO_PAGINA) {
        const { data, error } = await supabase
          .from('jobs')
          .select(
            `id, orcamento_id, numero, aprovado_em, documento_final_recebido_em, pronto_em, liberado_em, cancelado_em, valor:orcamento_aprovado->>valor, opcao_numero:orcamento_aprovado->>opcao_numero, ${SELECAO_STANDBY}`,
          )
          .is('aprovacao_desfeita_em', null)
          .order('id')
          .range(de, de + TAMANHO_PAGINA - 1)
        if (error) throw error
        for (const j of data) {
          const standBy = situacaoDoStandBy(periodosDeStandBy(j.standby_periodos))
          porOrcamento.set(j.orcamento_id, {
            id: j.id,
            numero: j.numero,
            aprovadoEm: j.aprovado_em,
            documentoFinalRecebidoEm: j.documento_final_recebido_em,
            prontoEm: j.pronto_em,
            liberadoEm: j.liberado_em,
            canceladoEm: j.cancelado_em,
            standByDesde: standBy.desde,
            motivoStandBy: standBy.motivoStandBy,
            valor: valorDaCopia(j.valor),
            opcaoNumero:
              j.opcao_numero !== null && /^\d+$/.test(String(j.opcao_numero)) ? Number(j.opcao_numero) : null,
          })
        }
        if (data.length < TAMANHO_PAGINA) break
      }
      return porOrcamento
    },
  })
}

/** Idiomas como as regras do orçamento os leem (interno, conta palavras e as marcas da T-167). */
export function useCatalogoDeIdiomas() {
  return useQuery({
    queryKey: ['idiomas', 'catalogo'],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<CatalogoIdiomas> => {
      const { data, error } = await supabase
        .from('idiomas')
        .select('codigo, nome, orca_interno, conta_palavras, valor_fechado, caso_a_caso_sem_pt')
      if (error) throw error
      return new Map(
        data.map((i) => [
          i.codigo,
          {
            nome: i.nome,
            orcaInterno: i.orca_interno,
            contaPalavras: i.conta_palavras,
            valorFechado: i.valor_fechado,
            casoACasoSemPt: i.caso_a_caso_sem_pt,
          },
        ]),
      )
    },
  })
}

export interface ParametrosDaLista {
  padroesCartorio: PadroesDoCartorio
  /** Dias para aparecer "sem resposta há X dias". */
  semRespostaDias: number
}

/** Padrões do cartório e prazo de "sem resposta" (`configuracao_empresa`). */
export function useParametrosDaLista() {
  return useQuery({
    queryKey: ['configuracao_empresa', 'lista'],
    queryFn: async (): Promise<ParametrosDaLista> => {
      const { data, error } = await supabase
        .from('configuracao_empresa')
        .select('preco_apostila, preco_reconhecimento_firma, sem_resposta_dias')
        .single()
      if (error) throw error
      return {
        padroesCartorio: {
          apostila: deNumericBanco(data.preco_apostila, 2),
          reconhecimento: deNumericBanco(data.preco_reconhecimento_firma, 2),
        },
        semRespostaDias: data.sem_resposta_dias,
      }
    },
  })
}

// ---------------------------------------------------------------------------
// Numeração

export interface Numeracao {
  /** Último número usado de cada tipo (`contadores`). */
  ultimo: Record<TipoDeNumero, number>
  /** Números liberados ainda não reaproveitados (`numeros_livres`), por tipo. */
  livres: Record<TipoDeNumero, number[]>
  /** Maior número de orçamento já gravado (inclusive arquivado); nulo se não há nenhum. */
  maiorOrcamentoEmUso: number | null
}

/** Só coordenação e comercial leem a numeração (RLS): quem não é, deixa `habilitada` falso. */
export function useNumeracao(habilitada: boolean) {
  return useQuery({
    enabled: habilitada,
    queryKey: CHAVE_NUMERACAO,
    queryFn: async (): Promise<Numeracao> => {
      const [contadores, livres, maior] = await Promise.all([
        supabase.from('contadores').select('tipo, ultimo'),
        supabase.from('numeros_livres').select('tipo, numero').is('usado_em', null),
        supabase
          .from('orcamentos')
          .select('numero')
          .not('numero', 'is', null)
          .order('numero', { ascending: false })
          .limit(1),
      ])
      if (contadores.error) throw contadores.error
      if (livres.error) throw livres.error
      if (maior.error) throw maior.error
      const resultado: Numeracao = {
        ultimo: { orcamento: 0, job: 0 },
        livres: { orcamento: [], job: [] },
        maiorOrcamentoEmUso: maior.data[0]?.numero ?? null,
      }
      for (const c of contadores.data) resultado.ultimo[c.tipo] = c.ultimo
      for (const l of livres.data) resultado.livres[l.tipo].push(l.numero)
      return resultado
    },
  })
}

export interface PedidoAjusteDaNumeracao {
  tipo: TipoDeNumero
  ultimo: number
}

/**
 * Grava o novo último número. Vale uma mudança por vez, na ordem recebida: quem chama manda o orçamento antes
 * do job (a ordem de travamento do banco, T-42). O banco recusa voltar abaixo de um número em uso e audita.
 */
export function useAjustarNumeracao() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (pedidos: PedidoAjusteDaNumeracao[]) => {
      const salvos: TipoDeNumero[] = []
      for (const p of pedidos) {
        try {
          const { data, error } = await supabase
            .from('contadores')
            .update({ ultimo: p.ultimo })
            .eq('tipo', p.tipo)
            .select('tipo')
          if (error) throw error
          // A RLS não dá erro a quem não pode: só devolve zero linhas.
          if (data.length === 0) throw { code: '42501', message: 'sem permissão' }
          salvos.push(p.tipo)
        } catch (erro) {
          if (salvos.length === 0) throw erro
          // O primeiro já gravou: avisa o que ficou salvo e o que não ficou.
          throw {
            code: 'SALVO_EM_PARTE',
            message: mensagemDeSalvoEmParte(salvos[salvos.length - 1], p.tipo, mensagemDeErroNumeracao(erro)),
          }
        }
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: CHAVE_NUMERACAO }),
  })
}
