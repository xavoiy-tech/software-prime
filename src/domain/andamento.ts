// Andamento e status do job (T-45; docs/05 "Avanço das etapas" e "Status do job"; docs/02 "Status de job").
// Regras puras, sem banco e sem tela. Referências do protótipo (prototipo/index.html):
// pend l.547, unidades l.552, alocado l.553, execTxt l.554, feito l.560, flui l.575, grupoAtual0 l.576,
// grupoAtual l.577-583, stCode l.584, comPill l.594, execFila l.695, ativo/late l.525-526, alcOn l.884,
// qsalva l.1681, mesmoGr/finDe/antDe l.1539-1541.
//
// Diferenças deliberadas em relação ao protótipo:
// - "A alocar" (ALC) segue docs/05 e docs/02, não o protótipo (docs/12 §3 #7: o protótipo lê `x.ini`,
//   que não existe nas etapas, e por isso só saía de ALC ao concluir). Sai quando todas as etapas
//   têm executor ou quando qualquer parte começa ou termina; é calculado, então volta se um executor
//   for retirado antes de qualquer parte começar.
// - O status do job nunca é gravado nem clicável (docs/09 princípio 3; docs/12 §5 bug 3). O `setStatus`
//   e o código morto `jobFlags` (bug 11) não são reproduzidos.
// - O atraso conta pelo prazo de entrega do job, em dias corridos (pergunta 1 da T-22).
//
// A data de hoje vem sempre por parâmetro. As funções não alteram a entrada.

import type { StatusConsultor } from './cores'
import { diasAte } from './prazo-rotulo'

export interface ParteParaAndamento {
  id: string
  executorId: string | null
  /** pessoas.tipo = externo (protótipo: pes(e)?.tipo === 'EXT'). */
  executorExterno: boolean
  /** iniciada_em preenchido. */
  iniciada: boolean
  pausada: boolean
  /** concluida_em preenchido. */
  concluida: boolean
}

export interface EtapaParaAndamento {
  id: string
  /** tipos_etapa.codigo. */
  etapaCod: string
  itemId: string
  /** Nulo nas etapas de preparação. */
  destinoId: string | null
  cadeia: number
  ordem: number
  revisaoParalela: boolean
  /** removida_em preenchido: a etapa é ignorada. */
  removida?: boolean
  partes: readonly ParteParaAndamento[]
}

export interface JobParaAndamento {
  etapas: readonly EtapaParaAndamento[]
  /** liberado_em preenchido. */
  liberado: boolean
  /** cancelado_em preenchido. */
  cancelado: boolean
  /** Existe período aberto em standby_periodos. */
  emStandBy: boolean
  motivoStandBy?: string | null
  /** pronto_em preenchido: a coordenação clicou "Disponível para liberar" ou "Realizado" (T-84). */
  prontoMarcado: boolean
}

export type TipoStatusJob = 'liberado' | 'cancelado' | 'stand_by' | 'a_alocar' | 'sem_etapas' | 'pronto' | 'em_producao'

export interface StatusJob {
  /** 'LIB' | 'CANCELADO' | 'STBY' | 'ALC' | '—' | 'PRONTO' | siglas ligadas por "/" (ex.: 'TRD/REV'). */
  codigo: string
  tipo: TipoStatusJob
  /** Ids das etapas atuais (vazio fora de 'em_producao'). */
  etapasAtuais: string[]
}

export type RotuloConsultorJob = StatusConsultor | 'Cancelado'

export interface StatusParaConsultor {
  rotulo: RotuloConsultorJob
  dica: string
}

export type EstadoNaLista = 'concluida' | 'atual' | 'aguardando'

export interface SituacaoExecutorDaEtapa {
  estado: EstadoNaLista
  executores: { executorId: string; situacao: 'em andamento' | 'pausado' | 'na fila' }[]
  /** Há parte aberta sem executor (a tela mostra "alocar"). */
  faltaAlocar: boolean
  totalPartes: number
}

export interface AndamentoDoJob {
  status: StatusJob
  /** Por id da etapa (etapas removidas ficam de fora). */
  porEtapa: Map<string, SituacaoExecutorDaEtapa & { alocada: boolean }>
}

// ---------------------------------------------------------------------------
// R1, R2: etapa concluída e etapa alocada

/** `feito` (l.560): todas as partes concluídas. Etapa sem partes (dado inválido) conta como não concluída. */
export function etapaConcluida(etapa: EtapaParaAndamento): boolean {
  return etapa.partes.length > 0 && etapa.partes.every((p) => p.concluida)
}

/** `alocado` (l.553): toda parte está concluída ou tem executor. Etapa sem partes não está alocada. */
export function etapaAlocada(etapa: EtapaParaAndamento): boolean {
  return etapa.partes.length > 0 && etapa.partes.every((p) => p.concluida || p.executorId !== null)
}

// ---------------------------------------------------------------------------
// R3, R4: etapa atual de cada cadeia

/** `flui` (l.575): a seguinte entra se for revisão em paralelo ou se a anterior tem parte concluída. */
function fluxoLibera(anterior: EtapaParaAndamento, seguinte: EtapaParaAndamento): boolean {
  return seguinte.revisaoParalela || anterior.partes.some((p) => p.concluida)
}

/** `grupoAtual` (l.577-583). Devolve as etapas atuais na ordem de `ordem`. */
export function etapasAtuais(etapas: readonly EtapaParaAndamento[]): EtapaParaAndamento[] {
  const pendentes = etapas
    .filter((e) => !e.removida && !etapaConcluida(e))
    .map((e, pos) => ({ e, pos }))
    .sort((a, b) => a.e.ordem - b.e.ordem || a.pos - b.pos)
    .map((x) => x.e)

  const cadeias = new Map<number, EtapaParaAndamento[]>()
  for (const e of pendentes) {
    const lista = cadeias.get(e.cadeia)
    if (lista) lista.push(e)
    else cadeias.set(e.cadeia, [e])
  }

  const entram = new Set<EtapaParaAndamento>()
  for (const lista of cadeias.values()) {
    const destinosUsados = new Set<string>()
    for (let i = 0; i < lista.length; i++) {
      const y = lista[i]
      if (y.destinoId === null) {
        // Preparação: só entra se nenhum destino já entrou; a cadeia para aí (l.581).
        if (destinosUsados.size === 0) {
          entram.add(y)
          for (let j = i + 1; j < lista.length && fluxoLibera(lista[j - 1], lista[j]); j++) entram.add(lista[j])
        }
        break
      }
      if (destinosUsados.has(y.destinoId)) continue
      destinosUsados.add(y.destinoId)
      entram.add(y)
      for (
        let j = i + 1;
        j < lista.length && fluxoLibera(lista[j - 1], lista[j]) && lista[j].destinoId === y.destinoId;
        j++
      )
        entram.add(lista[j])
    }
  }
  return pendentes.filter((e) => entram.has(e))
}

// ---------------------------------------------------------------------------
// R5, R6: status do job

function etapasVivas(etapas: readonly EtapaParaAndamento[]): EtapaParaAndamento[] {
  return etapas.filter((e) => !e.removida)
}

/** ALC (R6; docs/05, docs/02): nenhuma parte iniciada nem concluída e nem toda etapa alocada. */
function emAlocacao(etapas: readonly EtapaParaAndamento[]): boolean {
  if (etapas.length === 0) return false
  const algumaComecou = etapas.some((e) => e.partes.some((p) => p.iniciada || p.concluida))
  if (algumaComecou) return false
  return !etapas.every(etapaAlocada)
}

/**
 * `stCode` (l.584), com o ALC de docs/05. Job sem etapas (interpretação, apostilamento) fica PRONTO quando a
 * coordenação marca "Realizado" (T-84 R3).
 */
export function statusDoJob(job: JobParaAndamento): StatusJob {
  const sem = (codigo: string, tipo: TipoStatusJob): StatusJob => ({ codigo, tipo, etapasAtuais: [] })
  if (job.liberado) return sem('LIB', 'liberado')
  if (job.cancelado) return sem('CANCELADO', 'cancelado')
  if (job.emStandBy) return sem('STBY', 'stand_by')

  const etapas = etapasVivas(job.etapas)
  if (emAlocacao(etapas)) return sem('ALC', 'a_alocar')
  if (etapas.length === 0) return job.prontoMarcado ? sem('PRONTO', 'pronto') : sem('—', 'sem_etapas')
  if (etapas.every(etapaConcluida)) return sem('PRONTO', 'pronto')

  const atuais = etapasAtuais(etapas)
  return {
    codigo: [...new Set(atuais.map((e) => e.etapaCod))].join('/'),
    tipo: 'em_producao',
    etapasAtuais: atuais.map((e) => e.id),
  }
}

// ---------------------------------------------------------------------------
// R7: status que o consultor vê

/**
 * Chave de transição (T-84): enquanto nenhuma tela grava o clique da coordenação, as listas tratam o job pronto como
 * marcado, para o comercial não perder o "Disponível para liberar". A parte C apaga a chave junto com o botão.
 */
export const TELA_TEM_O_CLIQUE: boolean = false

/**
 * `comPill` (l.594): a fase interna (TRD, REV...) nunca aparece para o consultor. "Disponível para liberar" só depois
 * do clique da coordenação; antes dele, o job pronto continua "Em andamento" (T-84 R4).
 */
export function statusParaConsultor(
  status: StatusJob,
  motivoStandBy: string | null | undefined,
  prontoMarcado: boolean,
): StatusParaConsultor {
  switch (status.tipo) {
    case 'liberado':
      return { rotulo: 'Liberado', dica: '' }
    case 'cancelado':
      return { rotulo: 'Cancelado', dica: '' }
    case 'stand_by':
      return { rotulo: 'Stand by', dica: motivoStandBy ?? '' }
    case 'pronto':
      return { rotulo: prontoMarcado ? 'Disponível para liberar' : 'Em andamento', dica: '' }
    default:
      return { rotulo: 'Em andamento', dica: '' }
  }
}

// ---------------------------------------------------------------------------
// R8: situação na coluna do executor

/** `execFila` (l.695): olha só as partes abertas da etapa. `atuais` vem de `etapasAtuais`. */
export function situacaoNaColunaDoExecutor(
  etapa: EtapaParaAndamento,
  atuais: readonly EtapaParaAndamento[],
): SituacaoExecutorDaEtapa {
  const totalPartes = etapa.partes.length
  if (etapaConcluida(etapa)) return { estado: 'concluida', executores: [], faltaAlocar: false, totalPartes }

  const estado: EstadoNaLista = atuais.some((a) => a.id === etapa.id) ? 'atual' : 'aguardando'
  const abertas = etapa.partes.filter((p) => !p.concluida)
  const ids = [...new Set(abertas.map((p) => p.executorId).filter((id): id is string => id !== null))]
  const executores = ids.map((executorId) => {
    const dele = abertas.filter((p) => p.executorId === executorId)
    const situacao: 'em andamento' | 'pausado' | 'na fila' = dele.some(
      (p) => (p.iniciada || p.executorExterno) && !p.pausada,
    )
      ? 'em andamento'
      : dele.some((p) => p.pausada)
        ? 'pausado'
        : 'na fila'
    return { executorId, situacao }
  })
  return {
    estado,
    executores,
    faltaAlocar: totalPartes === 0 || abertas.some((p) => p.executorId === null),
    totalPartes,
  }
}

/** Devolve o status do job e a situação de cada etapa (a situação reaproveita uma só lista de etapas atuais). */
export function andamentoDoJob(job: JobParaAndamento): AndamentoDoJob {
  const vivas = etapasVivas(job.etapas)
  const atuais = etapasAtuais(vivas)
  const porEtapa = new Map<string, SituacaoExecutorDaEtapa & { alocada: boolean }>()
  for (const e of vivas) porEtapa.set(e.id, { ...situacaoNaColunaDoExecutor(e, atuais), alocada: etapaAlocada(e) })
  return { status: statusDoJob(job), porEtapa }
}

// ---------------------------------------------------------------------------
// R9: atraso

export interface EntradaAtraso {
  /** Prazo de entrega do job (AAAA-MM-DD). */
  prazo: string | null | undefined
  /** Hoje (AAAA-MM-DD), recebido por parâmetro. */
  hoje: string
  liberado: boolean
  cancelado: boolean
  emStandBy: boolean
}

/** `late` (l.526): só atrasa job em andamento, com prazo, cujo prazo já passou (dias corridos). */
export function jobAtrasado({ prazo, hoje, liberado, cancelado, emStandBy }: EntradaAtraso): boolean {
  if (liberado || cancelado || emStandBy || !prazo) return false
  const d = diasAte(prazo, hoje)
  return d !== null && d < 0
}

// ---------------------------------------------------------------------------
// R10: ajudantes de cadeia (recebem as etapas já ordenadas por `ordem`)

/** `mesmoGr` (l.1539): mesmo item e mesmo destino. */
export function mesmoGrupo(
  a: Pick<EtapaParaAndamento, 'itemId' | 'destinoId'>,
  b: Pick<EtapaParaAndamento, 'itemId' | 'destinoId'>,
): boolean {
  return a.itemId === b.itemId && a.destinoId === b.destinoId
}

/** `finDe` (l.1540): a próxima FIN do mesmo grupo (ignora etapas removidas), ou nenhuma se antes aparecer REV ou TRD. */
export function finalizacaoSeguinte(
  etapas: readonly EtapaParaAndamento[],
  etapa: EtapaParaAndamento,
): EtapaParaAndamento | null {
  const i = etapas.findIndex((e) => e.id === etapa.id)
  if (i < 0) return null
  for (let j = i + 1; j < etapas.length; j++) {
    const y = etapas[j]
    if (y.removida || !mesmoGrupo(etapa, y)) continue
    if (y.etapaCod === 'FIN') return y
    if (y.etapaCod === 'REV' || y.etapaCod === 'TRD') return null
  }
  return null
}

/** `antDe` (l.1541): a última etapa (ignora etapas removidas) antes dela, do mesmo grupo, com aquela sigla. */
export function etapaAnteriorDoCodigo(
  etapas: readonly EtapaParaAndamento[],
  etapa: EtapaParaAndamento,
  codigo: string,
): EtapaParaAndamento | null {
  const i = etapas.findIndex((e) => e.id === etapa.id)
  if (i < 0) return null
  for (let j = i - 1; j >= 0; j--) {
    const y = etapas[j]
    if (!y.removida && y.etapaCod === codigo && mesmoGrupo(etapa, y)) return y
  }
  return null
}
