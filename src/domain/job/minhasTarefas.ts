/**
 * Leitura da fila e do histórico do executor (T-78, N-46): o formato que `minhas_tarefas` e `meu_historico`
 * devolvem (spec gestao/tarefas/T-78.md, Plano §6; docs/14 §3.3) e a conversão para as entradas de `leitura.ts`
 * (`EntradaLeituraJob`) e daí para `JobParaFila` (fila.ts), sem refazer regra nenhuma.
 *
 * Nenhum valor em dinheiro nem moeda existe nestes tipos: o banco monta o job coluna a coluna e nunca devolve
 * preço, total, cotação, fornecedor ou condição de pagamento. `CHAVES_DE_VALOR` e `chavesDeValor` servem ao teste de
 * permissão (scripts/rls/casos/funcoes.mjs) e aos testes do banco para provar isso.
 *
 * Sem Supabase: as formas são declaradas aqui (compatíveis com o JSON das funções). Nada da entrada é alterado.
 */

import type { JobParaFila } from '../fila'
import {
  type EntradaLeituraJob,
  type ItemDoJob,
  jobParaFila,
  type LinhaArquivoDoItem,
  type LinhaEtapa,
  type LinhaParcial,
  type LinhaParte,
  type LinhaParteArquivo,
  type LinhaTipoEtapa,
  type TipoPessoa,
} from './leitura'

// ---------------------------------------------------------------------------
// Formato da resposta (Plano §6)

export interface ArquivoDaResposta extends LinhaArquivoDoItem {
  imagens: number | null
  duracao_seg: number | null
}

export interface DestinoDaResposta {
  id: string
  ordem: number
  idioma_destino: string | null
}

export interface ItemDaResposta {
  id: string
  ordem: number
  servico: string
  idioma_origem: string | null
  destinos: DestinoDaResposta[]
  palavras: number | null
  formatacao: string | null
  imagens: number | null
  paginas: number | null
  entrega: string | null
  legenda: boolean
  legendagem: string | null
  legenda_antes: boolean
  mesmo_arquivo_anterior: boolean
  dupla_grupo: string | null
  dupla_etapa: number | null
  arquivos: ArquivoDaResposta[]
}

export interface EtapaDaResposta extends LinhaEtapa {
  com_erros: boolean
  correcao_de_id: string | null
}

export interface ParteDaResposta extends LinhaParte {
  documentos: number | null
  concluida_por: string | null
  atualizado_em: string
}

export interface PalavrasDaResposta {
  parte_id: string
  arquivo_id: string | null
  palavras: number
}

export interface JobDaResposta {
  id: string
  numero: number | null
  orcamento_numero: number | null
  orcamento_numero_legado: string | null
  cliente_nome: string | null
  aprovado_em: string
  prazo_tipo: string | null
  prazo: string | null
  prazo_hora: string | null
  prazo_cliente: string | null
  pedido_compra: string | null
  previa: boolean
  documento_final_recebido_em: string | null
  /** Observações para a execução (orcamentos.obs). */
  obs: string | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
  em_standby: boolean
  motivo_standby: string | null
  atualizado_em: string
  itens: ItemDaResposta[]
  etapas: EtapaDaResposta[]
  partes: ParteDaResposta[]
  parte_arquivos: LinhaParteArquivo[]
  parte_arquivo_palavras: PalavrasDaResposta[]
  parciais: LinhaParcial[]
}

export interface PessoaDaResposta {
  id: string
  nome: string
  tipo: TipoPessoa
}

export interface TipoEtapaDaResposta extends LinhaTipoEtapa {
  nome: string
  cor: string
  exige_palavras: boolean
  preparacao: boolean
  recebe_palavras: boolean
}

export interface RespostaMinhasTarefas {
  pessoa_id: string
  jobs: JobDaResposta[]
  pessoas: PessoaDaResposta[]
  tipos_etapa: TipoEtapaDaResposta[]
}

export interface RespostaHistorico extends RespostaMinhasTarefas {
  /** 'AAAA-MM', do mais novo para o mais antigo (fuso de São Paulo). */
  meses: string[]
  mes: string | null
}

// ---------------------------------------------------------------------------
// Conversões

function itemDoJob(i: ItemDaResposta): ItemDoJob {
  return {
    id: i.id,
    palavras: i.palavras,
    formatacao: i.formatacao,
    imagens: i.imagens,
    arquivos: i.arquivos.map((a) => ({
      id: a.id,
      ordem: a.ordem,
      nome: a.nome,
      paginas: a.paginas,
      palavras: a.palavras,
      palavras_word: a.palavras_word,
      selecao_paginas: a.selecao_paginas,
    })),
  }
}

/** Uma entrada de `leitura.ts` por job, com o tipo de cada executor (de `pessoas`) e o stand by do job. */
export function entradasDasMinhasTarefas(r: Pick<RespostaMinhasTarefas, 'jobs' | 'pessoas' | 'tipos_etapa'>) {
  const tipoDoExecutor = new Map(r.pessoas.map((p) => [p.id, p.tipo] as const))
  return r.jobs.map(
    (j): EntradaLeituraJob => ({
      job: {
        id: j.id,
        prazo: j.prazo,
        prazo_hora: j.prazo_hora,
        // `minhas_tarefas` não entrega o clique: o executor só vê job com etapas, onde ele não muda o status.
        pronto_em: null,
        liberado_em: j.liberado_em,
        cancelado_em: j.cancelado_em,
        aprovacao_desfeita_em: j.aprovacao_desfeita_em,
      },
      etapas: j.etapas,
      partes: j.partes,
      parteArquivos: j.parte_arquivos,
      parciais: j.parciais,
      tiposEtapa: r.tipos_etapa,
      itens: j.itens.map(itemDoJob),
      tipoDoExecutor,
      emStandBy: j.em_standby,
      motivoStandBy: j.motivo_standby,
    }),
  )
}

/** Os jobs no formato da fila (`filaDoExecutor`, `cargaDoExecutor`, `historicoDoExecutor`), na ordem recebida. */
export function jobsDasMinhasTarefas(
  r: Pick<RespostaMinhasTarefas, 'jobs' | 'pessoas' | 'tipos_etapa'>,
): JobParaFila[] {
  return entradasDasMinhasTarefas(r).map(jobParaFila)
}

/** Palavras informadas por arquivo, por parte (para `palavrasDaPreparacao`, trabalho.ts). */
export function palavrasPorParte(r: Pick<RespostaMinhasTarefas, 'jobs'>): Map<string, Map<string, number>> {
  const m = new Map<string, Map<string, number>>()
  for (const j of r.jobs) {
    for (const w of j.parte_arquivo_palavras) {
      if (w.arquivo_id === null) continue
      const daParte = m.get(w.parte_id) ?? new Map<string, number>()
      daParte.set(w.arquivo_id, w.palavras)
      m.set(w.parte_id, daParte)
    }
  }
  return m
}

// ---------------------------------------------------------------------------
// Nenhuma chave de valor (Plano §6 "Nunca entram")

/** Pedaços de nome de chave que indicam dinheiro, cotação ou dado comercial; nenhum pode aparecer na resposta. */
export const CHAVES_DE_VALOR = [
  'valor',
  'preco',
  'total',
  'desconto',
  'bv',
  'minimo',
  'urgencia',
  'moeda',
  'cotacao',
  'fornecedor',
  'profission',
  'extras',
  'condicao',
  'forma_pagamento',
  'documento_fiscal',
  'obs_faturamento',
  'orcamento_aprovado',
  'imposto',
  'previsao',
  'custo',
] as const

function proibida(chave: string): boolean {
  const k = chave.toLowerCase()
  return CHAVES_DE_VALOR.some((p) => (p === 'bv' ? k === 'bv' || k.startsWith('bv_') : k.includes(p)))
}

/** Todas as chaves de valor encontradas em qualquer nível do JSON (vazio = nenhuma), sem repetir, em ordem. */
export function chavesDeValor(json: unknown): string[] {
  const achadas = new Set<string>()
  const visitar = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visitar)
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (proibida(k)) achadas.add(k)
        visitar(x)
      }
    }
  }
  visitar(json)
  return [...achadas].sort()
}
