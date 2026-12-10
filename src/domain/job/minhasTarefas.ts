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
  type LinhaParteArquivo,
  type LinhaParteLida,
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

/**
 * Serviço em que a pessoa não tem parte vem só como "esqueleto" (T-124 D5): `id`, `ordem`, `mesmo_arquivo_anterior`,
 * `dupla_grupo`, `dupla_etapa`, destinos e arquivos só com `id` e `ordem`; o resto nulo. Por isso `servico` e os
 * demais campos podem ser nulos.
 */
export interface ItemDaResposta {
  id: string
  ordem: number
  servico: string | null
  idioma_origem: string | null
  destinos: DestinoDaResposta[]
  palavras: number | null
  formatacao: string | null
  imagens: number | null
  paginas: number | null
  entrega: string | null
  legenda: boolean | null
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

/**
 * Parte da pessoa: tudo como sempre. Parte de OUTRA pessoa (T-124 D1, D2): `executor_id` é um apelido ('outro-1',
 * 'outro-2'…) ou nulo, sem prazo, hora, palavras, prioridade, datas nem `atualizado_em`, só as marcas `iniciada`,
 * `pausada` e `concluida`. Enquanto o banco não corta, essas partes ainda chegam inteiras: a conversão aceita os dois.
 */
export type ParteDaResposta = LinhaParteLida & {
  documentos?: number | null
  concluida_por?: string | null
  atualizado_em?: string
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
  /** Executor não recebe (T-124 D6): a chave nem existe na resposta. */
  prazo_cliente?: string | null
  /** Executor não recebe (T-124 D6): a chave nem existe na resposta. */
  pedido_compra?: string | null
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

// ---------------------------------------------------------------------------
// Só a parte dele (T-124)

export interface ArquivosDaPessoa {
  /** A pessoa tem alguma parte (aberta ou concluída, em etapa não removida nem desfeita) neste serviço. */
  temParte: boolean
  /** Os arquivos dela são todos os do serviço (etapa sem divisão, ou a soma das partes cobre tudo). */
  todos: boolean
  /** Ids dos arquivos dela, na ordem do serviço. Vazio sem parte. */
  arquivoIds: string[]
}

type RecorteDoJob = Pick<JobDaResposta, 'itens' | 'etapas' | 'partes' | 'parte_arquivos' | 'parciais'>

/**
 * Arquivos de um serviço que são "dele" (D4): ele tem parte numa etapa do serviço e (i) a parte não tem arquivos nem
 * parcial (etapa sem divisão: todos os arquivos do serviço), ou (ii) o arquivo está nos arquivos da parte, ou (iii) é
 * o arquivo da parcial da parte. A mesma regra vai para o SQL na parte B, com os mesmos casos de teste.
 */
export function arquivosDaPessoaNoItem(job: RecorteDoJob, itemId: string, pessoaId: string): ArquivosDaPessoa {
  const arquivosDoItem = [...(job.itens.find((i) => i.id === itemId)?.arquivos ?? [])]
    .sort((a, b) => a.ordem - b.ordem)
    .map((a) => a.id)
  const etapas = new Set(
    job.etapas.filter((e) => e.item_id === itemId && e.removida_em === null && e.desfeita_em === null).map((e) => e.id),
  )
  const dela = job.partes.filter((p) => etapas.has(p.etapa_id) && p.executor_id === pessoaId)
  if (dela.length === 0) return { temParte: false, todos: false, arquivoIds: [] }

  const idsDela = new Set<string>()
  let todos = false
  for (const p of dela) {
    const daParte = job.parte_arquivos.flatMap((x) => (x.parte_id === p.id && x.arquivo_id ? [x.arquivo_id] : []))
    const parcial = p.parcial_id ? job.parciais.find((x) => x.id === p.parcial_id) : undefined
    if (daParte.length === 0 && !parcial) todos = true
    for (const id of daParte) idsDela.add(id)
    if (parcial?.arquivo_id) idsDela.add(parcial.arquivo_id)
  }
  const ids = todos ? arquivosDoItem : arquivosDoItem.filter((id) => idsDela.has(id))
  return { temParte: true, todos: todos || ids.length === arquivosDoItem.length, arquivoIds: ids }
}

/** Ids dos serviços em que a pessoa tem parte (D5: nos outros ela só recebe o esqueleto). */
export function itensDaPessoa(job: RecorteDoJob, pessoaId: string): Set<string> {
  return new Set(job.itens.filter((i) => arquivosDaPessoaNoItem(job, i.id, pessoaId).temParte).map((i) => i.id))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Campos de uma parte de outra pessoa que nunca podem vir preenchidos. */
const CAMPOS_DA_PARTE_DE_OUTRA = [
  'prazo',
  'prazo_hora',
  'palavras',
  'palavras_contadas',
  'priorizada_em',
  'iniciada_em',
  'concluida_em',
  'concluida_por',
  'documentos',
  'atualizado_em',
] as const

const CAMPOS_DO_SERVICO = [
  'servico',
  'idioma_origem',
  'formatacao',
  'imagens',
  'palavras',
  'paginas',
  'entrega',
  'legenda',
  'legendagem',
] as const

const CAMPOS_DO_ARQUIVO = [
  'nome',
  'paginas',
  'palavras',
  'palavras_word',
  'selecao_paginas',
  'imagens',
  'duracao_seg',
] as const

const preenchido = (v: unknown): boolean => v !== null && v !== undefined

/**
 * O que a resposta de `minhas_tarefas`/`meu_historico` ainda entrega a quem é só executor (vazio = nada vazou):
 * `prazo_cliente`/`pedido_compra`; `pessoas` com alguém além da própria pessoa; parte de outra pessoa com o id real,
 * prazo, palavras, prioridade ou datas; serviço sem parte da pessoa com dados; arquivo que não é dela com nome,
 * páginas ou palavras. Usada pelo caso de permissão (scripts/rls/casos) e pelos testes.
 */
export function vazamentosParaExecutor(json: unknown, pessoaId: string): string[] {
  const r = (json ?? {}) as { jobs?: unknown; pessoas?: unknown }
  const achados: string[] = []
  const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : [])

  for (const p of lista(r.pessoas)) {
    if (p.id !== pessoaId) achados.push(`pessoas: alguém além da própria pessoa (${String(p.id)})`)
  }
  for (const j of lista(r.jobs)) {
    const job = `job ${String(j.numero ?? j.id)}`
    for (const chave of ['prazo_cliente', 'pedido_compra'] as const) {
      if (chave in j) achados.push(`${job}: ${chave}`)
    }
    for (const p of lista(j.partes)) {
      const dono = p.executor_id
      if (dono === null || dono === undefined || dono === pessoaId) continue
      if (typeof dono === 'string' && UUID.test(dono)) {
        achados.push(`${job}: parte ${String(p.id)} com o id real do executor`)
      }
      for (const campo of CAMPOS_DA_PARTE_DE_OUTRA) {
        if (preenchido(p[campo])) achados.push(`${job}: parte ${String(p.id)} de outra pessoa com ${campo}`)
      }
    }
    const recorte = j as unknown as RecorteDoJob
    for (const item of lista(j.itens)) {
      const dela = arquivosDaPessoaNoItem(recorte, String(item.id), pessoaId)
      if (!dela.temParte) {
        for (const campo of CAMPOS_DO_SERVICO) {
          if (preenchido(item[campo])) achados.push(`${job}: serviço sem parte da pessoa com ${campo}`)
        }
        for (const d of lista(item.destinos)) {
          if (preenchido(d.idioma_destino)) achados.push(`${job}: serviço sem parte da pessoa com idioma de destino`)
        }
      }
      for (const a of lista(item.arquivos)) {
        if (dela.arquivoIds.includes(String(a.id))) continue
        for (const campo of CAMPOS_DO_ARQUIVO) {
          if (preenchido(a[campo])) achados.push(`${job}: arquivo que não é da pessoa com ${campo}`)
        }
      }
    }
  }
  return [...new Set(achados)]
}
