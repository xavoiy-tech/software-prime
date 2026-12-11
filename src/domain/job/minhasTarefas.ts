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
  type EntradaLeituraLida,
  type ItemDoJob,
  jobParaFila,
  type LinhaArquivoDoItem,
  type LinhaEtapa,
  type LinhaParcialLida,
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
  /**
   * Chave opaca do nome do arquivo no job (a B entrega, em todos os arquivos, um número igual para nomes iguais; nulo
   * quando o arquivo não tem nome). Serve só para numerar os arquivos ORG sem revelar o nome dos arquivos que não são
   * da pessoa (T-124, revisão do PR 165). Ausente = o banco de hoje: vale o nome.
   */
  nome_chave?: number | null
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
  /**
   * "+ idioma" de origem: id do serviço principal, de onde este tira os arquivos (a B passa a entregar; ausente =
   * banco de hoje, ver `itemDeOndeVemOsArquivos`).
   */
  item_origem_de_id?: string | null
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
  /** As parciais das partes dos outros vêm sem `pagina_de` e `pagina_ate` (T-124 B). */
  parciais: LinhaParcialLida[]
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
    (j): EntradaLeituraLida => ({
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
 * De qual serviço vêm os arquivos de `itemId` (T-124, revisão do PR 165). Um serviço que tem arquivos próprios usa os
 * seus. Os que são gravados SEM arquivos usam os de outro bloco: "mesmo arquivo do bloco anterior", etapa 2 da versão
 * dupla (o bloco da etapa 1 do mesmo grupo) e "+ idioma" de origem (o serviço principal). A mesma regra de
 * `itemDeOndeHerda` (tj.ts), lida do que o banco entrega. Enquanto o banco não entrega `item_origem_de_id` (hoje), um
 * serviço sem arquivos que não é interpretação nem vídeo usa o bloco anterior, como o protótipo (`aplicarHeranca`).
 * Segue a cadeia até um serviço com arquivos; sem fonte, o próprio serviço.
 */
export function itemDeOndeVemOsArquivos(job: Pick<RecorteDoJob, 'itens'>, itemId: string): string {
  const itens = [...job.itens].sort((a, b) => a.ordem - b.ordem)
  let n = itens.findIndex((i) => i.id === itemId)
  if (n < 0) return itemId
  for (let passos = 0; passos < itens.length; passos++) {
    const it = itens[n]
    if (it.arquivos.length > 0 || n === 0) return it.id
    let fonte = -1
    if (it.dupla_etapa === 2 && it.dupla_grupo) {
      fonte = itens.findIndex((x, k) => k < n && x.dupla_grupo === it.dupla_grupo && x.dupla_etapa === 1)
    } else if (it.item_origem_de_id) {
      fonte = itens.findIndex((x, k) => k < n && x.id === it.item_origem_de_id)
    }
    const herda =
      it.mesmo_arquivo_anterior ||
      it.dupla_etapa === 2 ||
      !!it.item_origem_de_id ||
      (it.item_origem_de_id === undefined && it.servico !== 'interpretacao' && it.servico !== 'video')
    if (!herda) return it.id
    n = fonte >= 0 ? fonte : n - 1
  }
  return itens[n].id
}

/**
 * Arquivos de um serviço que são "dele" (D4): ele tem parte numa etapa do serviço e (i) a parte não tem arquivos nem
 * parcial (etapa sem divisão: todos os arquivos do serviço), ou (ii) o arquivo está nos arquivos da parte, ou (iii) é
 * o arquivo da parcial da parte. Serviço que usa os arquivos de outro bloco: os arquivos dele são os do bloco de onde
 * vêm (`itemDeOndeVemOsArquivos`), com as mesmas divisões. A mesma regra vai para o SQL na parte B, com os mesmos
 * casos de teste.
 */
export function arquivosDaPessoaNoItem(job: RecorteDoJob, itemId: string, pessoaId: string): ArquivosDaPessoa {
  const fonte = job.itens.find((i) => i.id === itemDeOndeVemOsArquivos(job, itemId))
  const arquivosDoItem = [...(fonte?.arquivos ?? [])].sort((a, b) => a.ordem - b.ordem).map((a) => a.id)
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

/** Como o banco chama quem não é a pessoa (T-124 D2): 'outro-1', 'outro-2'… Nome, usuário ou e-mail não passam. */
const APELIDO_DE_OUTRO = /^outro-\d+$/

/** Campos de uma parte de outra pessoa (ou sem executor) que nunca podem vir preenchidos. */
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

/**
 * O que o job pode ter na resposta ao executor (D6). Qualquer outra chave (`prazo_cliente`, `pedido_compra` e o que
 * vier a ser acrescentado) conta como vazamento até alguém decidir que pode sair.
 */
const CHAVES_PERMITIDAS_NO_JOB: ReadonlySet<string> = new Set([
  'id',
  'numero',
  'orcamento_numero',
  'orcamento_numero_legado',
  'cliente_nome',
  'aprovado_em',
  'prazo_tipo',
  'prazo',
  'prazo_hora',
  'previa',
  'documento_final_recebido_em',
  'obs',
  'liberado_em',
  'cancelado_em',
  'aprovacao_desfeita_em',
  'em_standby',
  'motivo_standby',
  'atualizado_em',
  'itens',
  'etapas',
  'partes',
  'parte_arquivos',
  'parte_arquivo_palavras',
  'parciais',
])

const preenchido = (v: unknown): boolean => v !== null && v !== undefined

/**
 * O que a resposta de `minhas_tarefas`/`meu_historico` ainda entrega a quem é só executor (vazio = nada vazou):
 * chave do job fora da lista permitida (`prazo_cliente`, `pedido_compra`…); `pessoas` com alguém além da própria
 * pessoa; parte que não é da pessoa (também a sem executor) com prazo, palavras, prioridade ou datas, ou com um
 * `executor_id` que não seja o apelido `outro-N`; palavras por arquivo de arquivo que não é dela; páginas das
 * parciais dos outros; serviço sem parte da pessoa com dados; arquivo que não é dela com nome, páginas ou palavras.
 * Usada pelo caso de permissão (scripts/rls/casos) e pelos testes.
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
    for (const chave of Object.keys(j)) {
      if (!CHAVES_PERMITIDAS_NO_JOB.has(chave)) achados.push(`${job}: ${chave}`)
    }
    const partes = lista(j.partes)
    for (const p of partes) {
      const dono = p.executor_id
      if (dono === pessoaId) continue
      if (preenchido(dono) && !(typeof dono === 'string' && APELIDO_DE_OUTRO.test(dono))) {
        achados.push(
          `${job}: parte ${String(p.id)} com ${typeof dono === 'string' ? 'um nome ou id real' : 'um valor estranho'} no executor`,
        )
      }
      for (const campo of CAMPOS_DA_PARTE_DE_OUTRA) {
        if (preenchido(p[campo])) achados.push(`${job}: parte ${String(p.id)} de outra pessoa com ${campo}`)
      }
    }
    const dela = new Set(partes.filter((p) => p.executor_id === pessoaId).map((p) => String(p.id)))
    const parciaisDela = new Set(
      partes.flatMap((p) => (p.executor_id === pessoaId && p.parcial_id ? [String(p.parcial_id)] : [])),
    )

    // Itens e arquivos: com o recorte já seguro para resposta malformada.
    const itens: Record<string, unknown>[] &
      { arquivos: Record<string, unknown>[]; destinos: Record<string, unknown>[] }[] = lista(j.itens).map((i) => ({
      ...i,
      arquivos: lista(i.arquivos),
      destinos: lista(i.destinos),
    }))
    const recorte = {
      itens,
      etapas: lista(j.etapas),
      partes,
      parte_arquivos: lista(j.parte_arquivos),
      parciais: lista(j.parciais),
    } as unknown as RecorteDoJob
    const arquivosDela = new Set<string>()
    for (const item of itens) {
      const doItem = arquivosDaPessoaNoItem(recorte, String(item.id), pessoaId)
      for (const id of doItem.arquivoIds) arquivosDela.add(id)
      if (!doItem.temParte) {
        for (const campo of CAMPOS_DO_SERVICO) {
          if (preenchido(item[campo])) achados.push(`${job}: serviço sem parte da pessoa com ${campo}`)
        }
        for (const d of item.destinos) {
          if (preenchido(d.idioma_destino)) achados.push(`${job}: serviço sem parte da pessoa com idioma de destino`)
        }
      }
    }
    // Ela tem só alguns dos arquivos do bloco de onde o serviço tira os arquivos: o total do serviço (palavras,
    // páginas) entregaria, por subtração, o tamanho dos arquivos dos colegas (revisão do PR 173). A tela soma
    // só os arquivos dela. "Completo" é o critério do banco (`item_completo` de job_cortado_para_executor): todos os
    // arquivos do bloco são dela em algum serviço (ela pode ter parte dos arquivos aqui e o bloco inteiro no serviço
    // que herda dele), ou o bloco não tem arquivo. `imagens` não entra: é número digitado no serviço, não a soma dos
    // arquivos, e a quantidade a formatar é o trabalho dela (T-153).
    for (const item of itens) {
      if (!arquivosDaPessoaNoItem(recorte, String(item.id), pessoaId).temParte) continue
      const fonte = itens.find((i) => i.id === itemDeOndeVemOsArquivos(recorte, String(item.id))) ?? item
      if (lista(fonte.arquivos).every((a) => arquivosDela.has(String(a.id)))) continue
      for (const campo of ['palavras', 'paginas'] as const) {
        if (preenchido(item[campo])) achados.push(`${job}: serviço com só parte dos arquivos da pessoa com ${campo}`)
      }
    }
    // Um arquivo é dela em qualquer serviço que o use (o bloco de origem e os que herdam dele).
    for (const item of itens) {
      for (const a of item.arquivos) {
        if (arquivosDela.has(String(a.id))) continue
        for (const campo of CAMPOS_DO_ARQUIVO) {
          if (preenchido(a[campo])) achados.push(`${job}: arquivo que não é da pessoa com ${campo}`)
        }
      }
    }
    for (const w of lista(j.parte_arquivo_palavras)) {
      const dele = dela.has(String(w.parte_id)) && (w.arquivo_id === null || arquivosDela.has(String(w.arquivo_id)))
      if (!dele) achados.push(`${job}: palavras por arquivo de parte ou arquivo que não é da pessoa`)
    }
    for (const pc of lista(j.parciais)) {
      if (parciaisDela.has(String(pc.id))) continue
      for (const campo of ['pagina_de', 'pagina_ate'] as const) {
        if (preenchido(pc[campo])) achados.push(`${job}: parcial de outra pessoa com ${campo}`)
      }
    }
  }
  return [...new Set(achados)]
}
