/**
 * Leitura do job (T-60, Plano §9): converte as linhas do banco (jobs, job_etapas, job_etapa_partes,
 * parte_arquivos, job_parciais, tipos_etapa e os itens/arquivos do orçamento) nos tipos que as regras já usam
 * (`JobParaFila` de fila.ts, que estende `JobParaAndamento` de andamento.ts, e `EtapaParaReplicar` de partes.ts).
 *
 * - Etapas por `ordem`, partes por `numero`; arquivos da parte na ordem do item (não na de gravação).
 * - Parte de parcial sem arquivos gravados recebe o arquivo da parcial (como `dividirEmParciais` monta).
 * - Parciais do item: só as que alguma parte de etapa não removida usa (as antigas ficam no banco, fora da fila).
 * - Cada parte de parcial leva a `parcial_id` e o intervalo da sua parcial (T-71 R11): duas "PC1" do mesmo arquivo em
 *   etapas diferentes não se confundem. Arquivo leva também o total de páginas sem a seleção (T-71 R12).
 * - `iniciada`/`concluida` pelos instantes; `correcao` = origem 'correcao'; marcas (`contaEmTarefas`,
 *   `mostraImagens`, `replicaParcial`) vindas do tipo de etapa: nenhuma sigla aqui.
 * - Job com a aprovação desfeita não é job: erro. Etapa desfeita (só existe em job desfeito) conta como removida.
 * - Sem dinheiro: nenhuma coluna de valor entra nem sai (o executor nunca vê valor). Não calcula prazo.
 *
 * Sem Supabase: as formas das linhas são declaradas aqui (compatíveis com src/lib/database.types.ts, que o
 * domínio não importa). Nada da entrada é alterado.
 */

import { paginasUsadas } from '../arquivos'
import type { EtapaDaFila, ItemDaFila, JobParaFila, ParteDaFila } from '../fila'
import type { ArquivoParaDivisao, EtapaParaReplicar, IntervaloDaParcial, ParcialDoItem, ParteDaEtapa } from '../partes'

// ---------------------------------------------------------------------------
// Linhas do banco (só as colunas lidas)

export type OrigemEtapa = 'gerada' | 'manual' | 'correcao' | 'rodada'
export type TipoPessoa = 'INT' | 'EXT'

export interface LinhaJob {
  id: string
  prazo: string | null
  /** time do Postgres: 'HH:MM:SS'. */
  prazo_hora: string | null
  /** Clique "Disponível para liberar" ou "Realizado" da coordenação (T-84). */
  pronto_em: string | null
  liberado_em: string | null
  cancelado_em: string | null
  aprovacao_desfeita_em: string | null
}

export interface LinhaEtapa {
  id: string
  job_id: string
  item_id: string | null
  destino_id: string | null
  etapa_cod: string
  cadeia: number
  ordem: number
  revisao_paralela: boolean
  revisor_finaliza: boolean
  rodada: number
  origem: OrigemEtapa
  correcao_de_id?: string | null
  com_erros?: boolean
  removida_em: string | null
  desfeita_em: string | null
}

export interface LinhaParte {
  id: string
  etapa_id: string
  numero: number
  parcial_id: string | null
  executor_id: string | null
  prazo: string | null
  prazo_hora: string | null
  palavras: number | null
  palavras_contadas: number | null
  priorizada_em: string | null
  iniciada_em: string | null
  pausada: boolean
  concluida_em: string | null
}

/**
 * Parte de OUTRA pessoa como `minhas_tarefas` passa a entregar (T-124): sem prazo, hora, palavras, prioridade nem
 * datas, só as marcas. Quando a marca vem, ela vale no lugar da data (a conversão não inventa data).
 */
export type LinhaParteLida = Omit<
  LinhaParte,
  'prazo' | 'prazo_hora' | 'palavras' | 'palavras_contadas' | 'priorizada_em' | 'iniciada_em' | 'concluida_em'
> &
  Partial<
    Pick<
      LinhaParte,
      'prazo' | 'prazo_hora' | 'palavras' | 'palavras_contadas' | 'priorizada_em' | 'iniciada_em' | 'concluida_em'
    >
  > & {
    iniciada?: boolean
    concluida?: boolean
  }

export interface LinhaParteArquivo {
  parte_id: string
  arquivo_id: string | null
}

export interface LinhaParcial {
  id: string
  job_id: string
  item_id: string | null
  arquivo_id: string | null
  numero: number
  pagina_de: number
  pagina_ate: number
}

/**
 * Parcial como a leitura do executor entrega (T-124 C): a de OUTRA pessoa vem sem `pagina_de` e `pagina_ate` (as chaves
 * nem existem). Quem usa o intervalo (a linha da própria pessoa) tem as páginas; sem elas a parcial só serve para o
 * número e o arquivo (quem é "a PC2 do Doc. 01"), nunca para contar página.
 */
export type LinhaParcialLida = Omit<LinhaParcial, 'pagina_de' | 'pagina_ate'> &
  Partial<Pick<LinhaParcial, 'pagina_de' | 'pagina_ate'>>

export interface LinhaTipoEtapa {
  codigo: string
  conta_como_tarefa: boolean
  mostra_imagens: boolean
  replica_parcial: boolean
}

export interface LinhaArquivoDoItem {
  id: string
  ordem: number
  nome: string | null
  paginas: number | null
  /** Palavras do arquivo no item (digitadas ou aplicadas da contagem). */
  palavras: number | null
  /** Contadas no Word: usadas só quando `palavras` está vazio. */
  palavras_word: number | null
  selecao_paginas: string | null
}

export interface ItemDoJob {
  id: string
  palavras: number | null
  /** Enum `formatacao` do item; imagens só contam nas formatações de imagens. */
  formatacao: string | null
  imagens: number | null
  arquivos: readonly LinhaArquivoDoItem[]
}

export interface EntradaLeituraJob {
  job: LinhaJob
  etapas: readonly LinhaEtapa[]
  partes: readonly LinhaParte[]
  parteArquivos: readonly LinhaParteArquivo[]
  parciais: readonly LinhaParcialLida[]
  tiposEtapa: readonly LinhaTipoEtapa[]
  itens: readonly ItemDoJob[]
  /** pessoas.tipo de cada executor que aparece nas partes. */
  tipoDoExecutor: ReadonlyMap<string, TipoPessoa>
  /** Por parâmetro até a N-41 (standby_periodos). */
  emStandBy?: boolean
  motivoStandBy?: string | null
}

/** A entrada com as partes no formato de `LinhaParteLida` (o job que o executor recebe, T-124). */
export type EntradaLeituraLida = Omit<EntradaLeituraJob, 'partes'> & { partes: readonly LinhaParteLida[] }

// ---------------------------------------------------------------------------
// Ajudantes

const hhmm = (t: string | null): string | null => (t ? t.slice(0, 5) : null)

const porNumero = <T extends { numero: number }>(a: T, b: T) => a.numero - b.numero

function exigirJob(job: LinhaJob): void {
  if (job.aprovacao_desfeita_em) throw new Error('A aprovação deste job foi desfeita: ele não é mais um job.')
}

function etapasDoJob(e: EntradaLeituraLida): LinhaEtapa[] {
  return e.etapas.filter((x) => x.job_id === e.job.id).sort((a, b) => a.ordem - b.ordem)
}

function tipoDa(e: EntradaLeituraLida, codigo: string): LinhaTipoEtapa {
  const t = e.tiposEtapa.find((x) => x.codigo === codigo)
  if (!t) throw new Error(`Tipo de etapa ${codigo} não encontrado.`)
  return t
}

function itemIdDa(etapa: LinhaEtapa): string {
  if (!etapa.item_id) throw new Error('Etapa sem item num job ativo.')
  return etapa.item_id
}

const removida = (etapa: LinhaEtapa) => etapa.removida_em !== null || etapa.desfeita_em !== null

function arquivosDoItem(item: ItemDoJob | undefined): ArquivoParaDivisao[] {
  if (!item) return []
  return [...item.arquivos]
    .sort((a, b) => a.ordem - b.ordem)
    .map((a) => ({
      id: a.id,
      nome: a.nome ?? '',
      palavras: a.palavras ?? a.palavras_word,
      paginas: paginasUsadas({ paginas: a.paginas, selecaoPaginas: a.selecao_paginas ?? '' }),
      paginasTotais: a.paginas ?? 0,
    }))
}

/**
 * Parciais em uso: as que alguma parte de etapa não removida aponta. O banco guarda as antigas (refazer a divisão
 * cria linhas novas); entregá-las faria a fila achar a PC1 errada pelo número e acusar sobreposição (revisão PR #44).
 */
function parciaisEmUso(e: EntradaLeituraLida): Set<string> {
  const etapas = new Set(
    etapasDoJob(e)
      .filter((x) => !removida(x))
      .map((x) => x.id),
  )
  return new Set(e.partes.filter((p) => p.parcial_id && etapas.has(p.etapa_id)).map((p) => p.parcial_id as string))
}

function parciaisDoItem(e: EntradaLeituraLida, itemId: string, emUso: ReadonlySet<string>): ParcialDoItem[] {
  return (
    e.parciais
      .filter((p) => p.job_id === e.job.id && p.item_id === itemId && p.arquivo_id !== null && emUso.has(p.id))
      // Parcial de outra pessoa (T-124 C): sem páginas não entra na conta de páginas nem na ordenação.
      .filter(temPaginas)
      .map((p) => ({
        numero: p.numero,
        arquivoId: p.arquivo_id as string,
        paginaDe: p.pagina_de,
        paginaAte: p.pagina_ate,
      }))
      .sort((a, b) => a.numero - b.numero || a.paginaDe - b.paginaDe)
  )
}

/** Arquivos da parte na ordem do item; parte de parcial sem arquivos gravados usa o arquivo da parcial. */
function arquivoIdsDaParte(
  e: EntradaLeituraLida,
  parte: LinhaParteLida,
  parcial: LinhaParcialLida | undefined,
  ordem: ReadonlyMap<string, number>,
): string[] {
  const ids = e.parteArquivos
    .filter((x) => x.parte_id === parte.id && x.arquivo_id !== null)
    .map((x) => x.arquivo_id as string)
  if (ids.length === 0 && parcial?.arquivo_id) ids.push(parcial.arquivo_id)
  return [...new Set(ids)].sort(
    (a, b) => (ordem.get(a) ?? Number.MAX_SAFE_INTEGER) - (ordem.get(b) ?? Number.MAX_SAFE_INTEGER),
  )
}

interface ParteLida {
  linha: LinhaParteLida
  arquivoIds: string[]
  parcialNumero: number | null
  parcial: IntervaloDaParcial | null
}

function temPaginas(p: LinhaParcialLida): p is LinhaParcial {
  return typeof p.pagina_de === 'number' && typeof p.pagina_ate === 'number'
}

function intervaloDa(parcial: LinhaParcialLida | undefined): IntervaloDaParcial | null {
  if (!parcial?.arquivo_id || !temPaginas(parcial)) return null
  return { arquivoId: parcial.arquivo_id, paginaDe: parcial.pagina_de, paginaAte: parcial.pagina_ate }
}

function partesDa(e: EntradaLeituraLida, etapa: LinhaEtapa, ordem: ReadonlyMap<string, number>): ParteLida[] {
  return e.partes
    .filter((p) => p.etapa_id === etapa.id)
    .sort(porNumero)
    .map((p) => {
      const parcial = p.parcial_id ? e.parciais.find((x) => x.id === p.parcial_id) : undefined
      return {
        linha: p,
        arquivoIds: arquivoIdsDaParte(e, p, parcial, ordem),
        parcialNumero: parcial?.numero ?? null,
        parcial: intervaloDa(parcial),
      }
    })
}

function ordemDosArquivos(itens: readonly ItemDoJob[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const it of itens) for (const a of it.arquivos) m.set(a.id, a.ordem)
  return m
}

// ---------------------------------------------------------------------------
// Conversões

/** Job inteiro no formato da fila e do andamento (N-36/N-47 leem pela RLS e convertem aqui). */
export function jobParaFila(e: EntradaLeituraLida): JobParaFila {
  exigirJob(e.job)
  const ordem = ordemDosArquivos(e.itens)

  const etapas: EtapaDaFila[] = etapasDoJob(e).map((etapa) => {
    const tipo = tipoDa(e, etapa.etapa_cod)
    const item = e.itens.find((i) => i.id === etapa.item_id)
    const partes: ParteDaFila[] = partesDa(e, etapa, ordem).map(({ linha: p, arquivoIds, parcialNumero, parcial }) => ({
      id: p.id,
      numero: p.numero,
      executorId: p.executor_id,
      executorExterno: p.executor_id !== null && e.tipoDoExecutor.get(p.executor_id) === 'EXT',
      iniciada: p.iniciada ?? (p.iniciada_em ?? null) !== null,
      pausada: p.pausada,
      concluida: p.concluida ?? (p.concluida_em ?? null) !== null,
      arquivoIds,
      parcialNumero,
      parcialId: parcialNumero === null ? null : p.parcial_id,
      parcial,
      prazo: p.prazo ?? null,
      hora: hhmm(p.prazo_hora ?? null),
      palavras: p.palavras ?? null,
      priorizadaEm: p.priorizada_em ?? null,
      iniciadaEm: p.iniciada_em ?? null,
      concluidaEm: p.concluida_em ?? null,
      palavrasContadas: p.palavras_contadas ?? null,
    }))
    return {
      id: etapa.id,
      etapaCod: etapa.etapa_cod,
      itemId: itemIdDa(etapa),
      destinoId: etapa.destino_id,
      cadeia: etapa.cadeia,
      ordem: etapa.ordem,
      revisaoParalela: etapa.revisao_paralela,
      removida: removida(etapa),
      partes,
      revisorFinaliza: etapa.revisor_finaliza,
      rodada: etapa.rodada,
      correcao: etapa.origem === 'correcao',
      correcaoDeId: etapa.correcao_de_id ?? null,
      comErros: etapa.com_erros ?? false,
      contaEmTarefas: tipo.conta_como_tarefa,
      mostraImagens: tipo.mostra_imagens,
      replicaParcial: tipo.replica_parcial,
      palavrasPadrao: item?.palavras ?? null,
    }
  })

  const emUso = parciaisEmUso(e)
  const itens: ItemDaFila[] = e.itens.map((it) => ({
    id: it.id,
    arquivos: arquivosDoItem(it),
    parciais: parciaisDoItem(e, it.id, emUso),
    imagens: it.formatacao?.startsWith('imagens_') && it.imagens !== null && it.imagens > 0 ? it.imagens : null,
  }))

  return {
    id: e.job.id,
    prazo: e.job.prazo,
    prazoHora: hhmm(e.job.prazo_hora),
    liberado: e.job.liberado_em !== null,
    cancelado: e.job.cancelado_em !== null,
    emStandBy: e.emStandBy ?? false,
    motivoStandBy: e.motivoStandBy ?? null,
    prontoMarcado: e.job.pronto_em !== null,
    etapas,
    itens,
  }
}

/** Etapas do job no formato da replicação de partes (partes.ts), com a marca `replica_parcial` do tipo. */
export function etapasParaReplicar(e: EntradaLeituraLida): EtapaParaReplicar[] {
  exigirJob(e.job)
  const ordem = ordemDosArquivos(e.itens)
  return etapasDoJob(e).map((etapa) => ({
    id: etapa.id,
    itemId: itemIdDa(etapa),
    destinoId: etapa.destino_id,
    ordem: etapa.ordem,
    replicaParcial: tipoDa(e, etapa.etapa_cod).replica_parcial,
    removida: removida(etapa),
    partes: partesDa(e, etapa, ordem).map(
      ({ linha: p, arquivoIds, parcialNumero, parcial }): ParteDaEtapa => ({
        id: p.id,
        arquivoIds,
        parcialNumero,
        parcial,
        executorId: p.executor_id,
        prazo: p.prazo ?? null,
        hora: hhmm(p.prazo_hora ?? null),
        palavras: p.palavras ?? null,
        iniciada: p.iniciada ?? (p.iniciada_em ?? null) !== null,
        pausada: p.pausada,
        concluida: p.concluida ?? (p.concluida_em ?? null) !== null,
      }),
    ),
  }))
}
