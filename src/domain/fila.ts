// Fila e carga do executor (T-48; docs/05 "Avanço das etapas" e "Aba Executores", docs/12 §3 #7 e #8 e §5 bug 11,
// docs/14 §6 e §3.3 minhas_tarefas()). Regras puras, sem banco e sem tela. Referências do protótipo
// (prototipo/index.html): vExec l.721-741 (ord l.724, bloq l.732, expA l.733, trdDe l.734, mE/L/st0/pr l.735,
// SIT l.736, lrow l.737), cargaHoje l.645, semana l.644, NAOPAL l.643, cel l.646, finOculto l.720,
// histDe/execHist/isoDia/hmTxt l.712-719, pagU l.710, unidades l.552, palBase l.358, palPre l.567,
// partLabels l.568, arqLabels l.566, rodTxt l.1542, imgsX l.279, execFila/filaMap l.694-695 (em andamento.ts).
//
// Reaproveita sem copiar: andamento.ts (etapasAtuais, etapaConcluida, mesmoGrupo), partes.ts (executorPrincipal,
// paginasDaParte, rotuloDaParte), diasUteis.ts (somarDias, diaDaSemana, dataDeInstante) e formato.ts.
//
// Diferenças deliberadas em relação ao protótipo (R16):
// - `pausada` sem `iniciada` vale como disponível (o banco da N-46 deve impedir o dado).
// - A finalização (FIN) some pela PESSOA da linha, não pelo executor principal da etapa (o protótipo escondia a
//   FIN de todos quando o principal coincidia com o da REV).
// - Etapa já iniciada sem divisão não se abre em linhas por arquivo (o protótipo mostrava todas "disponíveis").
// - O histórico escreve "PC1", e não "Doc. PC1".
// - O dia do histórico e a hora usam o fuso de São Paulo, não o do navegador.
// - O desempate da ordem é explícito (o protótipo dependia da ordenação estável do navegador).
// - O histórico ignora etapa removida (no protótipo a etapa removida sai da lista do job).
// - O intervalo de páginas vem da parcial da própria parte (T-71 R11), não da busca por número e arquivo.
// - "Revisão + finalização" só quando a FIN seguinte é mesmo do revisor (revisão da T-70 C): REV movida acima da
//   tradução com a caixa marcada não leva a FIN junto.
//
// Regra 10 do AGENTS.md: nenhuma sigla de etapa, de idioma, de função nem nome de pessoa fixos. A contagem por
// tarefa, as imagens e a finalização do revisor vêm de campos recebidos (`contaEmTarefas`, `mostraImagens`,
// `revisorFinaliza`). As siglas REV, TRD e FIN são as mesmas que `finalizacaoSeguinte` (andamento.ts) já lê.
// Nenhum valor em dinheiro entra ou sai: o executor nunca vê valor.
//
// A data de hoje vem sempre por parâmetro. As funções não alteram a entrada. Datas "AAAA-MM-DD" e horas "HH:MM"
// são comparadas como texto.

import {
  type EtapaParaAndamento,
  etapaConcluida,
  etapasAtuais,
  finalizacaoSeguinte,
  type JobParaAndamento,
  mesmoGrupo,
  type ParteParaAndamento,
} from './andamento'
import { dataDeInstante, diaDaSemana, somarDias } from './diasUteis'
import { formatarDataCurta } from './formato'
import {
  type ArquivoParaDivisao,
  executorPrincipal,
  type IntervaloDaParcial,
  intervaloDaParte,
  type ParcialDoItem,
  paginasDaParte,
  rotuloDaParte,
} from './partes'

// ---------------------------------------------------------------------------
// Tipos

export interface ParteDaFila extends ParteParaAndamento {
  /** Posição da parte na etapa (1, 2…). */
  numero: number
  /** Vazio = etapa sem divisão. */
  arquivoIds: string[]
  /** PC1, PC2…; nulo fora de parcial. */
  parcialNumero: number | null
  /** job_etapa_partes.parcial_id. */
  parcialId?: string | null
  /** Arquivo e páginas da parcial desta parte (T-71 R11); ausente = procurar pelo número. */
  parcial?: IntervaloDaParcial | null
  /** 'AAAA-MM-DD'. */
  prazo: string | null
  /** 'HH:MM'. */
  hora: string | null
  palavras: number | null
  /** Instante ISO; preenchido = prioridade. */
  priorizadaEm: string | null
  iniciadaEm: string | null
  concluidaEm: string | null
  /** Soma das palavras informadas ao concluir. */
  palavrasContadas: number | null
}

export interface EtapaDaFila extends EtapaParaAndamento {
  partes: readonly ParteDaFila[]
  /** job_etapas.revisor_finaliza. */
  revisorFinaliza: boolean
  /** 1 = primeira. */
  rodada: number
  /** origem = 'correcao'. */
  correcao: boolean
  /** job_etapas.correcao_de_id: a etapa que pediu a correção (T-76). */
  correcaoDeId?: string | null
  /** job_etapas.com_erros: concluída pedindo correção (T-76). */
  comErros?: boolean
  /** Marca de tipos_etapa: conta como tarefa na carga (hoje a lista NAOPAL). */
  contaEmTarefas: boolean
  /** Marca de tipos_etapa: mostra a quantidade de imagens (hoje PR, DGR e EDT). */
  mostraImagens: boolean
  /** Palavras do item, ou do job se o item não tem (palBase). */
  palavrasPadrao: number | null
  /** tipos_etapa.replica_parcial (janela do job, T-71). */
  replicaParcial?: boolean
}

export interface ItemDaFila {
  id: string
  /** A posição do arquivo é o índice + 1. */
  arquivos: readonly ArquivoParaDivisao[]
  parciais: readonly ParcialDoItem[]
  /** Já nulo se a formatação não é de imagens. */
  imagens: number | null
}

export interface JobParaFila extends JobParaAndamento {
  id: string
  /** 'AAAA-MM-DD'. */
  prazo: string | null
  /** 'HH:MM'. */
  prazoHora: string | null
  etapas: readonly EtapaDaFila[]
  itens: readonly ItemDaFila[]
}

export type SituacaoDaParte = 'em_andamento' | 'pausado' | 'disponivel'
export type SituacaoDaLinha = SituacaoDaParte | 'aguardando'

export type MotivoDeEspera =
  | { tipo: 'stand_by'; motivo: string | null }
  | {
      tipo: 'etapa'
      etapaCod: string
      executorIds: string[]
      posicaoDoArquivo: string | null
      parcialNumero: number | null
    }
  | { tipo: 'etapas_atuais'; etapas: { etapaCod: string; executorIds: string[] }[] }

export interface LinhaDaFila {
  jobId: string
  etapaId: string
  parteId: string
  itemId: string
  destinoId: string | null
  etapaCod: string
  executorId: string
  situacao: SituacaoDaLinha
  /** Só em 'aguardando'. */
  motivo: MotivoDeEspera | null
  /** Etapa na mesa (R2); falso = espera. */
  etapaAtual: boolean
  prioridade: boolean
  priorizadaEm: string | null
  /** A tela deve dividir "um por arquivo" (dividirUmPorArquivo, T-46) antes de iniciar ou concluir o arquivo. */
  linhaPorArquivo: boolean
  /** Preenchido quando a linha tem posição de arquivo (linha por arquivo ou parte de 1 arquivo). */
  arquivoId: string | null
  /** "02". */
  posicaoDoArquivo: string | null
  arquivoNome: string | null
  /** '', 'Doc. 02', 'PC1', 'Doc. 01-03', 'Parte 2'. */
  rotulo: string
  rodada: number
  correcao: boolean
  /** A REV em que o revisor também finaliza a FIN seguinte: a tela escreve "Revisão + finalização". */
  revisaoComFinalizacao: boolean
  imagens: number | null
  paginas: number
  intervaloDePaginas: { de: number; ate: number } | null
  palavras: number | null
  palavrasSugeridas: number | null
  /** Da parte, sem cair no job: a tela escreve "sem prazo definido" quando vazio. */
  prazo: string | null
  hora: string | null
}

export interface FaixaDeCarga {
  palavras: number
  tarefas: number
}

export interface CargaDoExecutor {
  executorId: string
  hoje: FaixaDeCarga
  amanha: FaixaDeCarga
  semana: FaixaDeCarga
  abertos: number
}

export interface RegistroDoHistorico {
  jobId: string
  etapaId: string
  parteId: string
  etapaCod: string
  rotulo: string
  rodada: number
  correcao: boolean
  iniciadaEm: string | null
  concluidaEm: string
  /** Dia no fuso de São Paulo. */
  dia: string
  palavrasContadas: number | null
}

export interface HistoricoAgrupado {
  /** 'AAAA-MM', do mais novo para o mais antigo. */
  meses: string[]
  mes: string | null
  dias: { dia: string; tarefas: RegistroDoHistorico[]; palavras: number }[]
}

// ---------------------------------------------------------------------------
// Ajudantes

const dois = (n: number): string => String(n).padStart(2, '0')
const positivo = (n: number | null | undefined): number | null => (n != null && n > 0 ? n : null)

/** Etapas vivas (não removidas) na ordem de `ordem`; empate mantém a ordem recebida. */
function etapasOrdenadas(job: Pick<JobParaFila, 'etapas'>): EtapaDaFila[] {
  return job.etapas
    .filter((e) => !e.removida)
    .map((e, pos) => ({ e, pos }))
    .sort((a, b) => a.e.ordem - b.e.ordem || a.pos - b.pos)
    .map((x) => x.e)
}

/** Etapa dividida = qualquer coisa diferente de "1 parte, sem arquivos, sem parcial" (docs/14 §6, T-46). */
function etapaDividida(etapa: Pick<EtapaDaFila, 'partes'>): boolean {
  return !(
    etapa.partes.length === 1 &&
    etapa.partes[0].arquivoIds.length === 0 &&
    etapa.partes[0].parcialNumero === null
  )
}

/** Item igual; destino igual ou vazio (preparação) em um dos lados (l.732 e 734). */
function compativel(a: Pick<EtapaDaFila, 'itemId' | 'destinoId'>, b: Pick<EtapaDaFila, 'itemId' | 'destinoId'>) {
  return a.itemId === b.itemId && (a.destinoId === null || b.destinoId === null || a.destinoId === b.destinoId)
}

function idsDeExecutores(partes: readonly Pick<ParteDaFila, 'executorId'>[]): string[] {
  const ids: string[] = []
  for (const p of partes) if (p.executorId !== null && !ids.includes(p.executorId)) ids.push(p.executorId)
  return ids
}

const itemVazio = (id: string): ItemDaFila => ({ id, arquivos: [], parciais: [], imagens: null })

// ---------------------------------------------------------------------------
// R1: situação da parte

/** `st0` (l.735). Iniciada e não pausada → em andamento; iniciada e pausada → pausado; senão disponível. */
export function situacaoDaParte(parte: Pick<ParteParaAndamento, 'iniciada' | 'pausada'>): SituacaoDaParte {
  if (!parte.iniciada) return 'disponivel'
  return parte.pausada ? 'pausado' : 'em_andamento'
}

// ---------------------------------------------------------------------------
// R8: textos

/** `rodTxt` (l.1542): " · correção · 2ª". */
export function textoDaRodada(rodada: number, correcao: boolean): string {
  return `${correcao ? ' · correção' : ''}${rodada > 1 ? ` · ${rodada}ª` : ''}`
}

/** Rótulo da parte na fila e no histórico: '' (etapa inteira), "Doc. 01-03", "PC1" ou "Parte 2". */
function rotuloDaParteNaFila(etapa: EtapaDaFila, parte: ParteDaFila, arquivos: readonly ArquivoParaDivisao[]): string {
  if (!etapaDividida(etapa)) return ''
  const r = rotuloDaParte(parte, arquivos)
  if (!r) return `Parte ${parte.numero}`
  return parte.parcialNumero !== null ? r : `Doc. ${r}`
}

/**
 * Correção ou rodada 2 em diante gravada com 0 palavras (T-76 R6): conta 0, sem cair nas palavras do documento
 * (`palBase` l.358 usa `??`). Em branco continua caindo no documento.
 */
export function correcaoSemPalavras(
  etapa: Pick<EtapaDaFila, 'correcao' | 'rodada'>,
  parte: Pick<ParteDaFila, 'palavras'>,
): boolean {
  return parte.palavras === 0 && (etapa.correcao || etapa.rodada > 1)
}

/** Palavras da parte (R8): etapa dividida usa as da parte; etapa inteira, as da parte, depois `palavrasPadrao`, depois 0. */
export function palavrasDaParte(etapa: EtapaDaFila, parte: ParteDaFila): number | null {
  if (etapaDividida(etapa)) return parte.palavras
  if (correcaoSemPalavras(etapa, parte)) return 0
  return positivo(parte.palavras) ?? positivo(etapa.palavrasPadrao) ?? 0
}

// ---------------------------------------------------------------------------
// R5: finalização escondida

/**
 * `finOculto` (l.720). A FIN some quando, andando para trás no mesmo item e destino, a primeira REV ou TRD
 * encontrada é uma REV com `revisorFinaliza` e a pessoa da linha é executora de alguma parte dessa REV (ou a
 * FIN não tem executor). `etapas` vem ordenada por `ordem`.
 */
export function finalizacaoOculta(
  etapas: readonly EtapaDaFila[],
  etapa: EtapaDaFila,
  executorId: string | null,
): boolean {
  if (etapa.etapaCod !== 'FIN') return false
  const i = etapas.findIndex((e) => e.id === etapa.id)
  for (let j = i - 1; j >= 0; j--) {
    const z = etapas[j]
    if (z.removida || !mesmoGrupo(z, etapa)) continue
    if (z.etapaCod === 'REV') {
      if (!z.revisorFinaliza) return false
      const semExecutor = executorId === null || etapa.partes.every((p) => p.executorId === null)
      return semExecutor || z.partes.some((p) => p.executorId === executorId)
    }
    if (z.etapaCod === 'TRD') return false
  }
  return false
}

/**
 * A REV leva a finalização junto na fila da pessoa: a caixa "o revisor também finaliza" está marcada, existe FIN
 * seguinte no mesmo grupo sem REV ou TRD no meio (`finalizacaoSeguinte`) e essa FIN some da fila da pessoa
 * (`finalizacaoOculta`). REV movida acima da tradução não leva a FIN (revisão da T-70 C).
 */
function revisaoComFinalizacao(etapas: readonly EtapaDaFila[], etapa: EtapaDaFila, executorId: string): boolean {
  if (etapa.etapaCod !== 'REV' || !etapa.revisorFinaliza) return false
  const seguinte = finalizacaoSeguinte(etapas, etapa)
  const fin = seguinte && etapas.find((e) => e.id === seguinte.id)
  return !!fin && finalizacaoOculta(etapas, fin, executorId)
}

// ---------------------------------------------------------------------------
// R3, R4, R10: motivo de espera

export interface ReferenciaDaLinha {
  posicaoDoArquivo: string | null
  parcialNumero: number | null
  arquivoId: string | null
}

/** `trdDe` (l.734): a linha da mesa espera a etapa anterior daquele documento? `null` = livre. */
function motivoNaMesa(ordenadas: readonly EtapaDaFila[], i: number, etapa: EtapaDaFila, linha: ReferenciaDaLinha) {
  let y: EtapaDaFila | null = null
  for (let j = i - 1; j >= 0; j--) {
    if (compativel(ordenadas[j], etapa)) {
      y = ordenadas[j]
      break
    }
  }
  if (!y || etapaConcluida(y)) return null

  const chaveArquivo = linha.posicaoDoArquivo !== null
  const chaveParcial = linha.parcialNumero !== null
  if (etapaDividida(y) && (chaveArquivo || chaveParcial)) {
    const cobrem = y.partes.filter((q) =>
      chaveParcial
        ? q.parcialNumero === linha.parcialNumero
        : q.parcialNumero === null && linha.arquivoId !== null && q.arquivoIds.includes(linha.arquivoId),
    )
    if (cobrem.length > 0 && cobrem.every((q) => q.concluida)) return null
    const motivo: MotivoDeEspera = {
      tipo: 'etapa',
      etapaCod: y.etapaCod,
      executorIds: idsDeExecutores(cobrem.length > 0 ? cobrem : y.partes),
      posicaoDoArquivo: chaveParcial ? null : linha.posicaoDoArquivo,
      parcialNumero: chaveParcial ? linha.parcialNumero : null,
    }
    return motivo
  }
  const principal = executorPrincipal(y.partes)
  const motivo: MotivoDeEspera = {
    tipo: 'etapa',
    etapaCod: y.etapaCod,
    executorIds: principal === null ? [] : [principal],
    posicaoDoArquivo: null,
    parcialNumero: null,
  }
  return motivo
}

/** `bloq` (l.732): etapa que não está na mesa. */
function motivoNaEspera(ordenadas: readonly EtapaDaFila[], i: number, etapa: EtapaDaFila): MotivoDeEspera {
  for (let j = i - 1; j >= 0; j--) {
    const z = ordenadas[j]
    if (etapaConcluida(z) || !compativel(z, etapa)) continue
    return {
      tipo: 'etapa',
      etapaCod: z.etapaCod,
      executorIds: idsDeExecutores(z.partes.filter((q) => !q.concluida)),
      posicaoDoArquivo: null,
      parcialNumero: null,
    }
  }
  const porId = new Map(ordenadas.map((e) => [e.id, e]))
  const etapas = etapasAtuais(ordenadas).map((a) => {
    const e = porId.get(a.id) ?? (a as EtapaDaFila)
    return { etapaCod: e.etapaCod, executorIds: etapaDividida(e) ? [] : idsDeExecutores(e.partes) }
  })
  return { tipo: 'etapas_atuais', etapas }
}

/**
 * R3 e R4. `naMesa` = a etapa é atual (e o job não está em stand by). `null` = a linha está livre.
 * Job em stand by: sempre "stand by", com o motivo do job.
 */
export function motivoDeEspera(
  job: Pick<JobParaFila, 'etapas' | 'emStandBy' | 'motivoStandBy'>,
  etapa: EtapaDaFila,
  linha: ReferenciaDaLinha,
  naMesa: boolean,
): MotivoDeEspera | null {
  if (job.emStandBy) return { tipo: 'stand_by', motivo: job.motivoStandBy ?? null }
  const ordenadas = etapasOrdenadas(job)
  const i = ordenadas.findIndex((e) => e.id === etapa.id)
  return naMesa ? motivoNaMesa(ordenadas, i, etapa, linha) : motivoNaEspera(ordenadas, i, etapa)
}

/**
 * R10 e T-124 R2. O nome das etapas entra por função. Nome de outra pessoa nunca aparece: só a própria pessoa (quem
 * olha a lista) vira "(você)", quando é dela alguma parte da etapa anterior.
 */
export function textoDoMotivo(
  motivo: MotivoDeEspera,
  nomes: { nomeDaEtapa: (etapaCod: string) => string; ehVoce: (executorId: string) => boolean },
): string {
  const quem = (ids: readonly string[]) => (ids.some(nomes.ehVoce) ? ' (você)' : '')
  const etapa = (cod: string) => nomes.nomeDaEtapa(cod).toLowerCase()
  switch (motivo.tipo) {
    case 'stand_by':
      return `Job em stand by${motivo.motivo ? `: ${motivo.motivo}` : ''}`
    case 'etapa': {
      const doc =
        motivo.parcialNumero !== null
          ? ` da PC${motivo.parcialNumero}`
          : motivo.posicaoDoArquivo !== null
            ? ` do Doc. ${motivo.posicaoDoArquivo}`
            : ''
      return `Aguardando ${etapa(motivo.etapaCod)}${doc}${quem(motivo.executorIds)}`
    }
    case 'etapas_atuais':
      return `Aguardando ${motivo.etapas.map((e) => `${etapa(e.etapaCod)}${quem(e.executorIds)}`).join(', ')}`.trimEnd()
  }
}

// ---------------------------------------------------------------------------
// R2, R6 a R9: fila

interface DocumentoDaLinha {
  linhaPorArquivo: boolean
  arquivo: { id: string; nome: string; posicao: string; paginas: number; palavras: number | null } | null
  /** Parcial: só o nome do arquivo, sem posição. */
  arquivoDaParcial: ArquivoParaDivisao | null
}

/** `expA` (l.733): quais linhas nascem de uma parte aberta. */
function documentosDaParte(etapa: EtapaDaFila, parte: ParteDaFila, item: ItemDaFila): DocumentoDaLinha[] {
  const daqui = (a: ArquivoParaDivisao, posicao: number): DocumentoDaLinha['arquivo'] => ({
    id: a.id,
    nome: a.nome,
    posicao: dois(posicao),
    paginas: a.paginas || 0,
    palavras: a.palavras,
  })
  const nenhum: DocumentoDaLinha = { linhaPorArquivo: false, arquivo: null, arquivoDaParcial: null }

  if (!etapaDividida(etapa)) {
    if (item.arquivos.length >= 2 && !parte.iniciada) {
      return item.arquivos.map((a, k) => ({ linhaPorArquivo: true, arquivo: daqui(a, k + 1), arquivoDaParcial: null }))
    }
    if (item.arquivos.length === 1) {
      return [{ linhaPorArquivo: false, arquivo: daqui(item.arquivos[0], 1), arquivoDaParcial: null }]
    }
    return [nenhum]
  }
  if (parte.parcialNumero !== null) {
    const a = item.arquivos.find((x) => parte.arquivoIds.includes(x.id)) ?? null
    return [{ linhaPorArquivo: false, arquivo: null, arquivoDaParcial: a }]
  }
  if (parte.arquivoIds.length === 1) {
    const k = item.arquivos.findIndex((x) => x.id === parte.arquivoIds[0])
    if (k >= 0) return [{ linhaPorArquivo: false, arquivo: daqui(item.arquivos[k], k + 1), arquivoDaParcial: null }]
  }
  return [nenhum]
}

interface ChaveDeOrdem {
  grupo: number
  prioridade: number
  prazo: string | null
  hora: string
  prazoDoJob: string | null
  indiceDoJob: number
  ordemDaEtapa: number
  numeroDaParte: number
  indiceDoDocumento: number
}

function grupoDaLinha(situacao: SituacaoDaLinha, prioridade: boolean, naMesa: boolean): number {
  if (situacao === 'aguardando') return naMesa ? 5 : 6
  if (situacao === 'em_andamento') return 1
  if (situacao === 'pausado') return 3
  return prioridade ? 2 : 4
}

/** Texto nulo por último. */
function cmpNuloUltimo(a: string | null, b: string | null): number {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a < b ? -1 : 1
}

/** Mais recente primeiro; sem prioridade por último. */
function cmpPrioridade(a: number, b: number): number {
  return b - a
}

function comparar(a: ChaveDeOrdem, b: ChaveDeOrdem): number {
  return (
    a.grupo - b.grupo ||
    (a.grupo <= 2 ? cmpPrioridade(a.prioridade, b.prioridade) : 0) ||
    cmpNuloUltimo(a.prazo, b.prazo) ||
    (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0) ||
    cmpNuloUltimo(a.prazoDoJob, b.prazoDoJob) ||
    a.indiceDoJob - b.indiceDoJob ||
    a.ordemDaEtapa - b.ordemDaEtapa ||
    a.numeroDaParte - b.numeroDaParte ||
    a.indiceDoDocumento - b.indiceDoDocumento
  )
}

const instante = (iso: string | null): number => {
  if (iso === null) return 0
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? 0 : t
}

/**
 * `vExec` (l.721-741). As linhas de "Meus serviços" de uma pessoa, já na ordem de R7: (1) em andamento, (2)
 * disponíveis com prioridade, (3) pausados, (4) disponíveis sem prioridade, (5) aguardando da mesa, (6) espera.
 * `jobs` na ordem em que a tela os lê (serve de desempate). A entrada não é alterada.
 */
export function filaDoExecutor(jobs: readonly JobParaFila[], executorId: string): LinhaDaFila[] {
  const itens: { linha: LinhaDaFila; chave: ChaveDeOrdem }[] = []

  jobs.forEach((job, indiceDoJob) => {
    if (job.liberado || job.cancelado) return
    const ordenadas = etapasOrdenadas(job)
    const naMesaIds = new Set(job.emStandBy ? [] : etapasAtuais(ordenadas).map((e) => e.id))
    const itensDoJob = new Map(job.itens.map((i) => [i.id, i]))

    for (const etapa of ordenadas) {
      if (etapaConcluida(etapa)) continue
      const minhas = etapa.partes.filter((p) => !p.concluida && p.executorId === executorId)
      if (minhas.length === 0) continue
      if (finalizacaoOculta(ordenadas, etapa, executorId)) continue
      const naMesa = naMesaIds.has(etapa.id)
      const item = itensDoJob.get(etapa.itemId) ?? itemVazio(etapa.itemId)

      for (const parte of minhas) {
        documentosDaParte(etapa, parte, item).forEach((doc, indiceDoDocumento) => {
          const referencia: ReferenciaDaLinha = {
            posicaoDoArquivo: doc.arquivo?.posicao ?? null,
            parcialNumero: parte.parcialNumero,
            arquivoId: doc.arquivo?.id ?? null,
          }
          const motivo = motivoDeEspera(job, etapa, referencia, naMesa)
          const situacao: SituacaoDaLinha = motivo !== null || !naMesa ? 'aguardando' : situacaoDaParte(parte)
          const prioridade = parte.priorizadaEm !== null
          const linha = montarLinha(job, etapa, parte, item, doc, executorId, {
            situacao,
            motivo: situacao === 'aguardando' ? motivo : null,
            naMesa,
            comFinalizacao: revisaoComFinalizacao(ordenadas, etapa, executorId),
          })
          itens.push({
            linha,
            chave: {
              grupo: grupoDaLinha(linha.situacao, prioridade, naMesa),
              prioridade: instante(parte.priorizadaEm),
              prazo: parte.prazo || job.prazo || null,
              hora: parte.hora ?? '',
              prazoDoJob: job.prazo,
              indiceDoJob,
              ordemDaEtapa: etapa.ordem,
              numeroDaParte: parte.numero,
              indiceDoDocumento,
            },
          })
        })
      }
    }
  })

  return itens
    .map((x, seq) => ({ ...x, seq }))
    .sort((a, b) => comparar(a.chave, b.chave) || a.seq - b.seq)
    .map((x) => x.linha)
}

/** `lrow` (l.737): os dados de uma linha. */
function montarLinha(
  job: JobParaFila,
  etapa: EtapaDaFila,
  parte: ParteDaFila,
  item: ItemDaFila,
  doc: DocumentoDaLinha,
  executorId: string,
  estado: { situacao: SituacaoDaLinha; motivo: MotivoDeEspera | null; naMesa: boolean; comFinalizacao: boolean },
): LinhaDaFila {
  const arquivo = doc.arquivo
  const rotulo =
    doc.linhaPorArquivo && arquivo ? `Doc. ${arquivo.posicao}` : rotuloDaParteNaFila(etapa, parte, item.arquivos)

  let paginas: number
  if (doc.linhaPorArquivo && arquivo) paginas = arquivo.paginas
  else paginas = paginasDaParte(parte, item.arquivos, item.parciais)

  const pc = intervaloDaParte(parte, item.parciais)
  const intervaloDePaginas = pc ? { de: pc.paginaDe, ate: pc.paginaAte } : null

  const palavras =
    doc.linhaPorArquivo && arquivo && !correcaoSemPalavras(etapa, parte)
      ? arquivo.palavras
      : palavrasDaParte(etapa, parte)

  let palavrasSugeridas: number | null = null
  if (parte.parcialNumero === null) {
    palavrasSugeridas = positivo(arquivo?.palavras)
    if (palavrasSugeridas === null && parte.arquivoIds.length === 1) palavrasSugeridas = positivo(parte.palavras)
  } else {
    palavrasSugeridas = positivo(parte.palavras)
  }

  return {
    jobId: job.id,
    etapaId: etapa.id,
    parteId: parte.id,
    itemId: etapa.itemId,
    destinoId: etapa.destinoId,
    etapaCod: etapa.etapaCod,
    executorId,
    situacao: estado.situacao,
    motivo: estado.motivo,
    etapaAtual: estado.naMesa,
    prioridade: parte.priorizadaEm !== null,
    priorizadaEm: parte.priorizadaEm,
    linhaPorArquivo: doc.linhaPorArquivo,
    arquivoId: arquivo?.id ?? null,
    posicaoDoArquivo: arquivo?.posicao ?? null,
    arquivoNome: arquivo?.nome ?? doc.arquivoDaParcial?.nome ?? null,
    rotulo,
    rodada: etapa.rodada,
    correcao: etapa.correcao,
    revisaoComFinalizacao: estado.comFinalizacao,
    imagens: etapa.mostraImagens && item.imagens !== null && item.imagens > 0 ? item.imagens : null,
    paginas,
    intervaloDePaginas,
    palavras,
    palavrasSugeridas,
    prazo: parte.prazo || null,
    hora: parte.prazo ? parte.hora || null : null,
  }
}

// ---------------------------------------------------------------------------
// R11, R12: carga

/** `semana` (l.644): domingo a sábado em dias corridos, sem feriado. */
export function semanaDe(hoje: string): { inicio: string; fim: string } {
  const inicio = somarDias(hoje, -diaDaSemana(hoje))
  return { inicio, fim: somarDias(inicio, 6) }
}

const faixaVazia = (): FaixaDeCarga => ({ palavras: 0, tarefas: 0 })

/**
 * `cargaHoje` (l.645). Soma por pessoa, em dias corridos: cada parte aberta (etapa atual ou não, job em stand by
 * incluído) com o prazo da parte, ou o do job. A etapa de contagem por tarefa soma 1 tarefa; a outra, as palavras.
 */
export function cargaDoExecutor(jobs: readonly JobParaFila[], executorId: string, hoje: string): CargaDoExecutor {
  const amanha = somarDias(hoje, 1)
  const { inicio, fim } = semanaDe(hoje)
  const carga: CargaDoExecutor = {
    executorId,
    hoje: faixaVazia(),
    amanha: faixaVazia(),
    semana: faixaVazia(),
    abertos: 0,
  }
  for (const job of jobs) {
    if (job.liberado || job.cancelado) continue
    for (const etapa of job.etapas) {
      if (etapa.removida || etapaConcluida(etapa)) continue
      for (const parte of etapa.partes) {
        if (parte.concluida || parte.executorId !== executorId) continue
        carga.abertos++
        const dia = parte.prazo || job.prazo
        if (!dia) continue
        const palavras = etapa.contaEmTarefas ? 0 : (palavrasDaParte(etapa, parte) ?? 0)
        const tarefas = etapa.contaEmTarefas ? 1 : 0
        const somar = (faixa: FaixaDeCarga) => {
          faixa.palavras += palavras
          faixa.tarefas += tarefas
        }
        if (dia === hoje) somar(carga.hoje)
        if (dia === amanha) somar(carga.amanha)
        if (dia >= inicio && dia <= fim) somar(carga.semana)
      }
    }
  }
  return carga
}

/** Uma carga por pessoa, na ordem recebida (a ordenação do painel é da tela). */
export function cargaDaEquipe(
  jobs: readonly JobParaFila[],
  executorIds: readonly string[],
  hoje: string,
): CargaDoExecutor[] {
  return executorIds.map((id) => cargaDoExecutor(jobs, id, hoje))
}

// ---------------------------------------------------------------------------
// R13: partes sem executor

/** `vExec` l.727 (bug 11): partes abertas sem executor, de etapas não removidas dos jobs não liberados nem cancelados. */
export function partesSemExecutor(
  jobs: readonly JobParaFila[],
): { jobId: string; etapaId: string; parteId: string; etapaCod: string; rotulo: string }[] {
  const saida: { jobId: string; etapaId: string; parteId: string; etapaCod: string; rotulo: string }[] = []
  for (const job of jobs) {
    if (job.liberado || job.cancelado) continue
    const itens = new Map(job.itens.map((i) => [i.id, i]))
    for (const etapa of job.etapas) {
      if (etapa.removida) continue
      const arquivos = itens.get(etapa.itemId)?.arquivos ?? []
      for (const parte of etapa.partes) {
        if (parte.concluida || parte.executorId !== null) continue
        saida.push({
          jobId: job.id,
          etapaId: etapa.id,
          parteId: parte.id,
          etapaCod: etapa.etapaCod,
          rotulo: rotuloDaParteNaFila(etapa, parte, arquivos),
        })
      }
    }
  }
  return saida
}

// ---------------------------------------------------------------------------
// R14: histórico

/** `histDe` (l.715). Partes concluídas da pessoa em qualquer job, da conclusão mais recente para a mais antiga. */
export function historicoDoExecutor(jobs: readonly JobParaFila[], executorId: string): RegistroDoHistorico[] {
  const registros: { registro: RegistroDoHistorico; t: number }[] = []
  for (const job of jobs) {
    const itens = new Map(job.itens.map((i) => [i.id, i]))
    for (const etapa of job.etapas) {
      if (etapa.removida) continue
      const arquivos = itens.get(etapa.itemId)?.arquivos ?? []
      for (const parte of etapa.partes) {
        if (parte.executorId !== executorId || !parte.concluidaEm) continue
        registros.push({
          t: instante(parte.concluidaEm),
          registro: {
            jobId: job.id,
            etapaId: etapa.id,
            parteId: parte.id,
            etapaCod: etapa.etapaCod,
            rotulo: rotuloDaParteNaFila(etapa, parte, arquivos),
            rodada: etapa.rodada,
            correcao: etapa.correcao,
            iniciadaEm: parte.iniciadaEm,
            concluidaEm: parte.concluidaEm,
            dia: dataDeInstante(parte.concluidaEm),
            palavrasContadas: parte.palavrasContadas,
          },
        })
      }
    }
  }
  return registros
    .map((x, seq) => ({ ...x, seq }))
    .sort((a, b) => b.t - a.t || a.seq - b.seq)
    .map((x) => x.registro)
}

/** `execHist` (l.716): meses do mais novo ao mais antigo; o mês escolhido, se existir, senão o mais novo. */
export function agruparHistorico(
  registros: readonly RegistroDoHistorico[],
  mesEscolhido?: string | null,
): HistoricoAgrupado {
  const meses = [...new Set(registros.map((r) => r.dia.slice(0, 7)))].sort().reverse()
  const mes = mesEscolhido != null && meses.includes(mesEscolhido) ? mesEscolhido : (meses[0] ?? null)
  const doMes = registros
    .map((r, seq) => ({ r, seq, t: instante(r.concluidaEm) }))
    .filter((x) => mes !== null && x.r.dia.startsWith(mes))
    .sort((a, b) => b.t - a.t || a.seq - b.seq)
    .map((x) => x.r)
  const dias = [...new Set(doMes.map((r) => r.dia))].sort().reverse()
  return {
    meses,
    mes,
    dias: dias.map((dia) => {
      const tarefas = doMes.filter((r) => r.dia === dia)
      return { dia, tarefas, palavras: tarefas.reduce((s, r) => s + (r.palavrasContadas ?? 0), 0) }
    }),
  }
}

const DIAS_DA_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']

/** `diaTxt` (l.717): "05/12 · sexta · hoje". */
export function rotuloDoDia(dia: string, hoje: string): string {
  return `${formatarDataCurta(dia)} · ${DIAS_DA_SEMANA[diaDaSemana(dia)]}${dia === hoje ? ' · hoje' : ''}`
}

const formatoHora = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** `hmTxt` (l.718), no fuso de São Paulo: "05/12 · 14:30". Instante ilegível devolve "—". */
export function horaCurta(instanteIso: string): string {
  const t = new Date(instanteIso)
  if (Number.isNaN(t.getTime())) return '—'
  const p = Object.fromEntries(formatoHora.formatToParts(t).map((x) => [x.type, x.value]))
  return `${p.day}/${p.month} · ${p.hour}:${p.minute}`
}
