/**
 * Regras da janela do job (alocação) (T-70, N-38, PR A). docs/05 "Janela do job (alocação)", "Avanço das etapas" e
 * "Status do job"; docs/03 (só a coordenação edita); docs/12 §1 e §5 bugs 3, 9, 10, 13. Protótipo (prototipo/index.html):
 * stOpts l. 1529, mesmoGr/finDe/antDe/rodTxt l. 1539-1542, qExtras l. 1547-1548, qMvBtns l. 1552, trkList/trkSel/
 * trkTabs/trkWrap l. 1553-1556, renderQuick l. 1563-1572, qPartes l. 1573-1575, syncQ l. 1576, qmv l. 1658,
 * qsalva l. 1681, jurProc/parProc/extProc l. 911-914, procsHtml l. 926.
 *
 * Funções puras, sem banco e sem tela. A tela guarda um `EstadoDaAlocacao` e o troca pelas funções daqui
 * (`moverEtapa`, `definirExecutor`…); ao salvar, manda `mudancasDaAlocacao` para a função do banco (`salvar_alocacao`,
 * PR B), que confere de novo o que importa. Reaproveita sem copiar: andamento.ts (`etapaConcluida`,
 * `finalizacaoSeguinte`, `etapaAnteriorDoCodigo`), partes.ts (`executorPrincipal`, `rotuloDaParte`), fila.ts
 * (`textoDaRodada`, `situacaoDaParte`) e executores.ts (`mesmaPessoaTrdRev`). `etapaDividida` e o rótulo da parte
 * repetem funções privadas de fila.ts (o plano não deixava mexer nela); exportá-las de lá numa tarefa futura.
 *
 * Diferenças deliberadas em relação ao protótipo:
 * - ↑↓ troca com a vizinha do MESMO ITEM (o protótipo trocava com a vizinha da lista inteira, às vezes de outro item
 *   escondido na aba; pergunta 6). Etapa concluída ou dividida não se move (no protótipo ela não tinha ↑↓).
 * - "O revisor também finaliza": a FIN fica travada na tela com o executor principal da REV (o protótipo sobrescrevia
 *   a FIN a cada atualização da janela, sem mostrar). FIN concluída ou dividida não muda.
 * - A tela manda só as linhas que mudaram, com a versão lida (docs/12 §1: nada de "o último a salvar vence").
 * - Status nunca é clicável nem gravado (bug 3): as etiquetas são só informação.
 *
 * Sem dinheiro (nenhum valor entra nem sai) e sem conta de prazo (datas "AAAA-MM-DD" e horas "HH:MM" passam como
 * texto). Nenhuma sigla fixa além de REV e TRD (constantes de executores.ts); a FIN é achada por `finalizacaoSeguinte`.
 * As funções não alteram a entrada.
 */

import {
  type EtapaParaAndamento,
  etapaAnteriorDoCodigo,
  etapaConcluida,
  finalizacaoSeguinte,
  type JobParaAndamento,
  type ParteParaAndamento,
  type StatusJob,
} from '../andamento'
import type { Perfil, TipoPessoa } from '../equipe'
import {
  type ConsultaExecutores,
  ETAPA_REVISAO,
  ETAPA_TRADUCAO,
  MSG_MESMA_PESSOA_TRD_REV,
  mesmaPessoaTrdRev,
} from '../executores'
import { type SituacaoDaParte, situacaoDaParte, textoDaRodada } from '../fila'
import { type ArquivoParaDivisao, executorPrincipal, rotuloDaParte } from '../partes'

// ---------------------------------------------------------------------------
// Entrada (lida do banco pela tela; nomes de leitura.ts e andamento.ts)

export interface ParteDaAlocacao extends ParteParaAndamento {
  /** Posição na etapa (1, 2…). */
  numero: number
  /** job_etapa_partes.atualizado_em: a versão que a tela leu. */
  atualizadoEm: string
  /** Vazio = etapa sem divisão por arquivos. */
  arquivoIds: string[]
  /** PC1, PC2…; nulo fora de parcial. */
  parcialNumero: number | null
  /** 'AAAA-MM-DD'. */
  prazo: string | null
  /** 'HH:MM'. */
  hora: string | null
  /** Palavras previstas da parte. */
  palavras: number | null
  /** Soma das palavras informadas ao concluir. */
  palavrasContadas: number | null
  /** Arquivos com palavras informadas ao concluir (linhas de parte_arquivo_palavras). */
  arquivosContados: number
}

export interface EtapaDaAlocacao extends EtapaParaAndamento {
  /** job_etapas.atualizado_em: a versão que a tela leu. */
  atualizadoEm: string
  revisorFinaliza: boolean
  /** 1 = primeira. */
  rodada: number
  /** origem = 'correcao'. */
  correcao: boolean
  /** tipos_etapa.exige_palavras (etapas de preparação). */
  exigePalavras: boolean
  partes: readonly ParteDaAlocacao[]
}

export interface DestinoDaAlocacao {
  id: string
  /** Código do idioma. */
  idioma: string | null
  /** orcamento_item_destinos.fornecedor_id: fornecedor cotado nesse destino. */
  fornecedorId: string | null
}

export interface ItemDaAlocacao {
  id: string
  /** Rótulo da aba (ver `rotuloDaAba`). */
  rotulo: string
  /** Código do idioma de origem. */
  idiomaOrigem: string | null
  /** O serviço do item é juramentada. */
  juramentada: boolean
  /** Na ordem do item. */
  destinos: readonly DestinoDaAlocacao[]
  /** Na ordem do item. */
  arquivos: readonly ArquivoParaDivisao[]
}

export interface JobDaAlocacao {
  liberado: boolean
  cancelado: boolean
  emStandBy: boolean
  motivoStandBy?: string | null
  /** `removida` = removida ou desfeita (como em leitura.ts). */
  etapas: readonly EtapaDaAlocacao[]
  itens: readonly ItemDaAlocacao[]
}

// ---------------------------------------------------------------------------
// Estado editável

export interface ParteEditavel {
  id: string
  atualizadoEm: string
  executorId: string | null
  prazo: string | null
  hora: string | null
}

export interface EtapaEditavel {
  id: string
  atualizadoEm: string
  ordem: number
  revisorFinaliza: boolean
  revisaoParalela: boolean
  /** Na ordem de `numero`. */
  partes: readonly ParteEditavel[]
}

export interface EstadoDaAlocacao {
  /** O que foi lido (não muda com a edição). */
  base: JobDaAlocacao
  /** Só etapas vivas (sem removidas e desfeitas), na ordem de `ordem`. */
  etapas: readonly EtapaEditavel[]
}

// ---------------------------------------------------------------------------
// Textos

export const FRASE_STATUS_AUTOMATICO = 'O status muda sozinho conforme os executores concluem as etapas.'
export const NOTA_A_ALOCAR = 'Quando todas as etapas em aberto tiverem executor, o job sai de A alocar.'
export const NOTA_REVISOR_FINALIZA = 'O revisor também finaliza.'
export const MSG_HORA_SEM_PRAZO = 'Informe o prazo antes da hora.'
export const MSG_ALOCACAO_SALVA = 'Alocação salva.'
export const MSG_ALOCACAO_ALTERADA = 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.'

// ---------------------------------------------------------------------------
// Quem edita (R1, D7)

export const PERFIS_DA_ALOCACAO: readonly Perfil[] = ['coordenacao']

/** Só a coordenação edita, e só job em andamento: liberado ou cancelado abre só para ver. */
export function podeEditarAlocacao(perfil: Perfil | null, job: { liberado: boolean; cancelado: boolean }): boolean {
  return perfil !== null && PERFIS_DA_ALOCACAO.includes(perfil) && !job.liberado && !job.cancelado
}

// ---------------------------------------------------------------------------
// Ajudantes

/** Etapa dividida = qualquer coisa diferente de "1 parte, sem arquivos, sem parcial" (mesma definição de fila.ts). */
function etapaDividida(etapa: { partes: readonly Pick<ParteDaAlocacao, 'arquivoIds' | 'parcialNumero'>[] }): boolean {
  return !(
    etapa.partes.length === 1 &&
    etapa.partes[0].arquivoIds.length === 0 &&
    etapa.partes[0].parcialNumero === null
  )
}

/** Por `ordem`; empate mantém a ordem recebida. */
function porOrdem<T extends { ordem: number }>(lista: readonly T[]): T[] {
  return lista
    .map((e, pos) => ({ e, pos }))
    .sort((a, b) => a.e.ordem - b.e.ordem || a.pos - b.pos)
    .map((x) => x.e)
}

const vazioParaNulo = (v: string | null | undefined): string | null => (v ? v : null)

const milhar = (n: number) => n.toLocaleString('pt-BR')

function baseDaEtapa(estado: EstadoDaAlocacao, id: string): EtapaDaAlocacao {
  const e = estado.base.etapas.find((x) => x.id === id)
  if (!e) throw new Error('Etapa não encontrada neste job.')
  return e
}

/** As etapas vivas com os valores da tela (ainda não salvos), na ordem atual. */
function etapasDoEstado(estado: EstadoDaAlocacao): EtapaDaAlocacao[] {
  return estado.etapas.map((ed) => {
    const b = baseDaEtapa(estado, ed.id)
    const partes = ed.partes.map((pe): ParteDaAlocacao => {
      const p = b.partes.find((x) => x.id === pe.id)
      if (!p) throw new Error('Parte não encontrada neste job.')
      return {
        ...p,
        executorId: pe.executorId,
        // Executor trocado na tela: o tipo só vem do cadastro; aqui não muda o status (só a coluna do executor).
        executorExterno: pe.executorId === p.executorId ? p.executorExterno : false,
        prazo: pe.prazo,
        hora: pe.hora,
      }
    })
    return {
      ...b,
      ordem: ed.ordem,
      revisorFinaliza: ed.revisorFinaliza,
      revisaoParalela: ed.revisaoParalela,
      partes,
    }
  })
}

const editavel = (e: EtapaDaAlocacao): boolean => !etapaConcluida(e) && !etapaDividida(e)

/** A vizinha viva do mesmo item, para cima (-1) ou para baixo (1). */
function vizinhaDoItem(vista: readonly EtapaDaAlocacao[], i: number, direcao: -1 | 1): number | null {
  const item = vista[i].itemId
  for (let j = i + direcao; j >= 0 && j < vista.length; j += direcao) if (vista[j].itemId === item) return j
  return null
}

/** FINs travadas pela caixa "O revisor também finaliza" (R11): a FIN seguinte, aberta e não dividida. */
function finsDoRevisor(vista: readonly EtapaDaAlocacao[]): Map<string, EtapaDaAlocacao> {
  const fins = new Map<string, EtapaDaAlocacao>()
  for (const rev of vista) {
    if (rev.etapaCod !== ETAPA_REVISAO || !rev.revisorFinaliza) continue
    const seguinte = finalizacaoSeguinte(vista, rev)
    const fin = seguinte && vista.find((e) => e.id === seguinte.id)
    if (fin && editavel(fin)) fins.set(fin.id, rev)
  }
  return fins
}

// ---------------------------------------------------------------------------
// Estado inicial (R6)

/** O que a tela edita: só etapas vivas, por `ordem`; partes por `numero`. Igual ao banco (nada sincronizado aqui). */
export function estadoInicial(job: JobDaAlocacao): EstadoDaAlocacao {
  const vivas = porOrdem(job.etapas.filter((e) => !e.removida))
  return {
    base: job,
    etapas: vivas.map((e) => ({
      id: e.id,
      atualizadoEm: e.atualizadoEm,
      ordem: e.ordem,
      revisorFinaliza: e.revisorFinaliza,
      revisaoParalela: e.revisaoParalela,
      partes: [...e.partes]
        .sort((a, b) => a.numero - b.numero)
        .map((p) => ({
          id: p.id,
          atualizadoEm: p.atualizadoEm,
          executorId: p.executorId,
          prazo: p.prazo,
          hora: p.hora,
        })),
    })),
  }
}

/** O job no formato do andamento, com os valores ainda não salvos (etiqueta de status e linhas refletem a edição). */
export function estadoParaAndamento(estado: EstadoDaAlocacao): JobParaAndamento {
  const vivas = etapasDoEstado(estado)
  const ids = new Set(vivas.map((e) => e.id))
  return {
    liberado: estado.base.liberado,
    cancelado: estado.base.cancelado,
    emStandBy: estado.base.emStandBy,
    motivoStandBy: estado.base.motivoStandBy ?? null,
    etapas: [...vivas, ...estado.base.etapas.filter((e) => !ids.has(e.id))],
  }
}

// ---------------------------------------------------------------------------
// Etiquetas de status (R4)

/**
 * `stOpts` (l. 1529): ALC e depois cada sigla das etapas vivas na ordem de `ordem`, com "TRD/REV" antes da REV que
 * está em paralelo com uma TRD anterior do mesmo grupo. Com 2 ou mais itens, depois do ALC, pela ordem padrão do
 * tipo de etapa ("TRD/REV" logo antes da REV). Não são clicáveis.
 */
export function etiquetasDeStatus(
  etapas: readonly EtapaParaAndamento[],
  ordemPadrao: (etapaCod: string) => number,
  qtdItens: number,
): string[] {
  const vivas = porOrdem(etapas.filter((e) => !e.removida))
  const paralela = `${ETAPA_TRADUCAO}/${ETAPA_REVISAO}`
  const siglas: string[] = []
  for (const e of vivas) {
    const emParalelo =
      e.etapaCod === ETAPA_REVISAO && e.revisaoParalela && etapaAnteriorDoCodigo(vivas, e, ETAPA_TRADUCAO) !== null
    if (emParalelo && !siglas.includes(paralela)) siglas.push(paralela)
    if (!siglas.includes(e.etapaCod)) siglas.push(e.etapaCod)
  }
  if (qtdItens > 1) {
    const peso = (s: string) => (s === paralela ? ordemPadrao(ETAPA_REVISAO) - 0.5 : ordemPadrao(s))
    siglas.sort((a, b) => peso(a) - peso(b))
  }
  return ['ALC', ...siglas]
}

/**
 * Em destaque: as siglas do status atual (`code.split('/')`, l. 1567). A etiqueta "TRD/REV" acende quando TRD e REV
 * estão ambas no status (ex.: "TRD/REV/FIN" com dois itens).
 */
export function siglaEmDestaque(sigla: string, status: Pick<StatusJob, 'codigo'>): boolean {
  const noStatus = status.codigo.split('/')
  return sigla.split('/').every((s) => noStatus.includes(s))
}

/** Nota abaixo das etiquetas: só com o job "A alocar". */
export function notaDoStatus(status: Pick<StatusJob, 'tipo'>): string | null {
  return status.tipo === 'a_alocar' ? NOTA_A_ALOCAR : null
}

// ---------------------------------------------------------------------------
// Abas por item (R5)

export interface AbaDoJob {
  /** Nulo = "Todos". */
  itemId: string | null
  rotulo: string
  /** Etapas em aberto do item (não concluídas, não removidas); nulo na aba "Todos". */
  abertas: number | null
}

/** "serviço · idiomas", como o bloco do resumo (`blocosDoResumo`). */
export function rotuloDaAba(bloco: { titulo: string; idiomas: string }): string {
  return bloco.idiomas ? `${bloco.titulo} · ${bloco.idiomas}` : bloco.titulo
}

/**
 * `trkList`/`trkTabs` (l. 1553-1555): uma aba por item que tem etapa viva, na ordem dos itens, e "Todos" no fim.
 * Menos de 2 itens com etapas: nenhuma aba.
 */
export function abasDoJob(
  etapas: readonly EtapaParaAndamento[],
  itens: readonly Pick<ItemDaAlocacao, 'id' | 'rotulo'>[],
): AbaDoJob[] {
  const vivas = etapas.filter((e) => !e.removida)
  const cobertos = [...new Set(vivas.map((e) => e.itemId))]
  if (cobertos.length < 2) return []
  const posicao = (id: string) => {
    const k = itens.findIndex((i) => i.id === id)
    return k < 0 ? Number.MAX_SAFE_INTEGER : k
  }
  const abas: AbaDoJob[] = cobertos
    .map((id, pos) => ({ id, pos }))
    .sort((a, b) => posicao(a.id) - posicao(b.id) || a.pos - b.pos)
    .map(({ id }) => ({
      itemId: id,
      rotulo: itens.find((i) => i.id === id)?.rotulo ?? '',
      abertas: vivas.filter((e) => e.itemId === id && !etapaConcluida(e)).length,
    }))
  return [...abas, { itemId: null, rotulo: 'Todos', abertas: null }]
}

/** A primeira aba começa selecionada; sem abas, tudo aparece (nulo = "Todos"). */
export function abaInicial(abas: readonly AbaDoJob[]): string | null {
  return abas[0]?.itemId ?? null
}

/** A troca de aba só esconde linhas (`trkWrap`, l. 1556): nada do estado muda. */
export function etapaNaAba(itemId: string, abaSelecionada: string | null): boolean {
  return abaSelecionada === null || abaSelecionada === itemId
}

// ---------------------------------------------------------------------------
// Linhas (R6, R7, R10, R11, R12)

export interface LinhaDaParte {
  id: string
  numero: number
  /** "Doc. 01-03", "PC1" ou "Parte 2"; vazio na etapa sem divisão. */
  rotulo: string
  executorId: string | null
  prazo: string | null
  hora: string | null
  situacao: SituacaoDaParte | 'concluida'
}

export interface LinhaDaAlocacao {
  id: string
  etapaCod: string
  itemId: string
  destinoId: string | null
  /** " · correção · 2ª" (`rodTxt`). */
  rotuloRodada: string
  /** O item tem 2 ou mais destinos e a etapa tem destino. */
  mostraDestino: boolean
  /** Código do idioma do destino quando `mostraDestino`. */
  destinoIdioma: string | null
  /** "1.200 pal.": etapa que não exige palavras, sem divisão, com palavras previstas. */
  palavrasTexto: string | null
  /** "1.200 palavras · 3 arq.": etapa de preparação concluída com contagem. */
  contagemTexto: string | null
  concluida: boolean
  dividida: boolean
  podeSubir: boolean
  podeDescer: boolean
  mostraRevisorFinaliza: boolean
  revisorFinaliza: boolean
  mostraRevisaoParalela: boolean
  revisaoParalela: boolean
  /** FIN cujo executor é o da REV anterior (caixa "O revisor também finaliza"): não se escolhe na tela. */
  executorTravadoPeloRevisor: boolean
  /** Etapa sem divisão: uma parte só, com rótulo vazio. */
  partes: LinhaDaParte[]
}

function rotuloDaParteNaLinha(
  dividida: boolean,
  parte: ParteDaAlocacao,
  arquivos: readonly ArquivoParaDivisao[],
): string {
  if (!dividida) return ''
  const r = rotuloDaParte(parte, arquivos)
  if (!r) return `Parte ${parte.numero}`
  return parte.parcialNumero !== null ? r : `Doc. ${r}`
}

function contagemDaPreparacao(etapa: EtapaDaAlocacao, concluida: boolean): string | null {
  if (!etapa.exigePalavras || !concluida) return null
  const palavras = etapa.partes.reduce((s, p) => s + (p.palavrasContadas ?? 0), 0)
  if (palavras <= 0) return null
  const arquivos = etapa.partes.reduce((s, p) => s + p.arquivosContados, 0)
  return `${milhar(palavras)} palavras${arquivos > 1 ? ` · ${arquivos} arq.` : ''}`
}

/** Uma linha por etapa viva, na ordem atual, com o que a tela mostra e o que pode ser mexido. */
export function linhasDaAlocacao(estado: EstadoDaAlocacao): LinhaDaAlocacao[] {
  const vista = etapasDoEstado(estado)
  const travadas = finsDoRevisor(vista)
  return vista.map((e, i) => {
    const item = estado.base.itens.find((x) => x.id === e.itemId)
    const concluida = etapaConcluida(e)
    const dividida = etapaDividida(e)
    const movivel = !concluida && !dividida
    const ehRev = e.etapaCod === ETAPA_REVISAO
    const mostraDestino = e.destinoId !== null && (item?.destinos.length ?? 0) >= 2
    const palavras = e.partes[0]?.palavras ?? null
    return {
      id: e.id,
      etapaCod: e.etapaCod,
      itemId: e.itemId,
      destinoId: e.destinoId,
      rotuloRodada: textoDaRodada(e.rodada, e.correcao),
      mostraDestino,
      destinoIdioma: mostraDestino ? (item?.destinos.find((d) => d.id === e.destinoId)?.idioma ?? null) : null,
      palavrasTexto:
        !e.exigePalavras && !dividida && palavras !== null && palavras > 0 ? `${milhar(palavras)} pal.` : null,
      contagemTexto: contagemDaPreparacao(e, concluida),
      concluida,
      dividida,
      podeSubir: movivel && vizinhaDoItem(vista, i, -1) !== null,
      podeDescer: movivel && vizinhaDoItem(vista, i, 1) !== null,
      mostraRevisorFinaliza: ehRev && movivel && finalizacaoSeguinte(vista, e) !== null,
      revisorFinaliza: e.revisorFinaliza,
      mostraRevisaoParalela: ehRev && !concluida && etapaAnteriorDoCodigo(vista, e, ETAPA_TRADUCAO) !== null,
      revisaoParalela: e.revisaoParalela,
      executorTravadoPeloRevisor: travadas.has(e.id),
      partes: e.partes.map((p) => ({
        id: p.id,
        numero: p.numero,
        rotulo: rotuloDaParteNaLinha(dividida, p, item?.arquivos ?? []),
        executorId: p.executorId,
        prazo: p.prazo,
        hora: p.hora,
        situacao: p.concluida ? 'concluida' : situacaoDaParte(p),
      })),
    }
  })
}

// ---------------------------------------------------------------------------
// Lista de executores (R8)

/**
 * O que `listaExecutores` (executores.ts) precisa para uma parte da etapa (`parProc`, `jurProc`, `extProc`, l. 911-914):
 * - par = origem do item → idioma do destino da etapa; na preparação (sem destino), o primeiro destino do item;
 * - juramentada = serviço do item;
 * - externo no processo = fornecedor cotado no destino da etapa (na preparação, em algum destino do item) ou alguma
 *   parte da etapa já com executor externo (valores da tela);
 * - atual = o executor escolhido naquela parte.
 */
export function consultaDoExecutor(
  etapa: { etapaCod: string; destinoId: string | null; partes: readonly { executorId: string | null }[] },
  item: Pick<ItemDaAlocacao, 'idiomaOrigem' | 'juramentada' | 'destinos'> | undefined,
  pessoasPorId: ReadonlyMap<string, { tipo: TipoPessoa }>,
  atualId: string | null,
): ConsultaExecutores {
  const destinos = item?.destinos ?? []
  const destino = etapa.destinoId === null ? destinos[0] : destinos.find((d) => d.id === etapa.destinoId)
  const origem = item?.idiomaOrigem ?? null
  const par = origem && destino?.idioma ? { origem, destino: destino.idioma } : null
  const cotado =
    etapa.destinoId === null
      ? destinos.some((d) => d.fornecedorId !== null)
      : destinos.some((d) => d.id === etapa.destinoId && d.fornecedorId !== null)
  const comExterno = etapa.partes.some((p) => p.executorId !== null && pessoasPorId.get(p.executorId)?.tipo === 'EXT')
  return {
    etapaCod: etapa.etapaCod,
    par,
    juramentada: item?.juramentada ?? false,
    externoNoProcesso: cotado || comExterno,
    atualId,
  }
}

// ---------------------------------------------------------------------------
// Edição (R10, R11, R12, R13)

function comEtapas(estado: EstadoDaAlocacao, etapas: readonly EtapaEditavel[]): EstadoDaAlocacao {
  return { base: estado.base, etapas }
}

/**
 * `syncQ` (l. 1576): REV com "O revisor também finaliza" passa o seu executor principal (`executorPrincipal`) para a
 * FIN seguinte do mesmo grupo, se ela está aberta e não dividida. REV sem executor não mexe na FIN (como o protótipo).
 */
export function aplicarRevisorFinaliza(estado: EstadoDaAlocacao): EstadoDaAlocacao {
  const vista = etapasDoEstado(estado)
  const novos = new Map<string, string>()
  for (const [finId, rev] of finsDoRevisor(vista)) {
    const executor = executorPrincipal(rev.partes)
    if (executor !== null) novos.set(finId, executor)
  }
  if (novos.size === 0) return estado
  return comEtapas(
    estado,
    estado.etapas.map((e) => {
      const executor = novos.get(e.id)
      if (executor === undefined || e.partes.every((p) => p.executorId === executor)) return e
      return { ...e, partes: e.partes.map((p) => ({ ...p, executorId: executor })) }
    }),
  )
}

/**
 * REV aberta marcada "em paralelo" que ficou sem TRD antes no mesmo grupo perde a marca: a caixa some (R12) e a
 * marca soltaria a revisão antes de existir tradução (`fluxoLibera`, andamento.ts). Revisão do PR #62, item 1.
 */
function soltarParalelaSemTraducao(estado: EstadoDaAlocacao): EstadoDaAlocacao {
  const vista = etapasDoEstado(estado)
  const soltar = new Set(
    vista
      .filter(
        (e) =>
          e.etapaCod === ETAPA_REVISAO &&
          e.revisaoParalela &&
          !etapaConcluida(e) &&
          etapaAnteriorDoCodigo(vista, e, ETAPA_TRADUCAO) === null,
      )
      .map((e) => e.id),
  )
  if (soltar.size === 0) return estado
  return comEtapas(
    estado,
    estado.etapas.map((e) => (soltar.has(e.id) ? { ...e, revisaoParalela: false } : e)),
  )
}

/**
 * `qmv` (l. 1658), restrito ao item: troca a `ordem` com a vizinha viva do mesmo item. Sem vizinha, etapa concluída
 * ou dividida: devolve o mesmo estado. A REV em paralelo que fica sem TRD antes perde a marca.
 */
export function moverEtapa(estado: EstadoDaAlocacao, etapaId: string, direcao: -1 | 1): EstadoDaAlocacao {
  const vista = etapasDoEstado(estado)
  const i = vista.findIndex((e) => e.id === etapaId)
  if (i < 0 || !editavel(vista[i])) return estado
  const j = vizinhaDoItem(vista, i, direcao)
  if (j === null) return estado
  const a = estado.etapas[i]
  const b = estado.etapas[j]
  const trocadas = estado.etapas.map((e) =>
    e.id === a.id ? { ...e, ordem: b.ordem } : e.id === b.id ? { ...e, ordem: a.ordem } : e,
  )
  return aplicarRevisorFinaliza(soltarParalelaSemTraducao(comEtapas(estado, porOrdem(trocadas))))
}

function mudarParte(
  estado: EstadoDaAlocacao,
  parteId: string,
  mudar: (p: ParteEditavel) => ParteEditavel,
): EstadoDaAlocacao {
  let achou = false
  const etapas = estado.etapas.map((e) => {
    if (!e.partes.some((p) => p.id === parteId)) return e
    achou = true
    return { ...e, partes: e.partes.map((p) => (p.id === parteId ? mudar(p) : p)) }
  })
  return achou ? aplicarRevisorFinaliza(comEtapas(estado, etapas)) : estado
}

/** Escolhe o executor da parte. A FIN travada pelo revisor não aceita escolha (fica com o da REV). */
export function definirExecutor(
  estado: EstadoDaAlocacao,
  parteId: string,
  executorId: string | null,
): EstadoDaAlocacao {
  const travadas = finsDoRevisor(etapasDoEstado(estado))
  const etapa = estado.etapas.find((e) => e.partes.some((p) => p.id === parteId))
  if (etapa && travadas.has(etapa.id)) return estado
  return mudarParte(estado, parteId, (p) => ({ ...p, executorId: vazioParaNulo(executorId) }))
}

/** Prazo da parte ('AAAA-MM-DD'; vazio = sem prazo). Sábado, domingo ou feriado são aceitos (pergunta 5). */
export function definirPrazo(estado: EstadoDaAlocacao, parteId: string, prazo: string | null): EstadoDaAlocacao {
  return mudarParte(estado, parteId, (p) => ({ ...p, prazo: vazioParaNulo(prazo) }))
}

/** Hora da parte ('HH:MM'; vazio = sem hora). Hora sem prazo é recusada em `validarAlocacao`. */
export function definirHora(estado: EstadoDaAlocacao, parteId: string, hora: string | null): EstadoDaAlocacao {
  return mudarParte(estado, parteId, (p) => ({ ...p, hora: vazioParaNulo(hora) }))
}

function marcar(
  estado: EstadoDaAlocacao,
  etapaId: string,
  pode: (linha: LinhaDaAlocacao) => boolean,
  mudar: (e: EtapaEditavel) => EtapaEditavel,
): EstadoDaAlocacao {
  const linha = linhasDaAlocacao(estado).find((l) => l.id === etapaId)
  if (!linha || !pode(linha)) return estado
  return aplicarRevisorFinaliza(
    comEtapas(
      estado,
      estado.etapas.map((e) => (e.id === etapaId ? mudar(e) : e)),
    ),
  )
}

/** Caixa "O revisor também finaliza (FIN)" (R11): só onde a linha mostra a caixa. Desmarcar destrava sem apagar. */
export function marcarRevisorFinaliza(estado: EstadoDaAlocacao, etapaId: string, valor: boolean): EstadoDaAlocacao {
  return marcar(
    estado,
    etapaId,
    (l) => l.mostraRevisorFinaliza,
    (e) => ({ ...e, revisorFinaliza: valor }),
  )
}

/** Caixa "Revisão em paralelo com a tradução (TRD/REV)" (R12): só onde a linha mostra a caixa. */
export function marcarRevisaoParalela(estado: EstadoDaAlocacao, etapaId: string, valor: boolean): EstadoDaAlocacao {
  return marcar(
    estado,
    etapaId,
    (l) => l.mostraRevisaoParalela,
    (e) => ({ ...e, revisaoParalela: valor }),
  )
}

// ---------------------------------------------------------------------------
// Aviso e validação (R9, R13)

/** `procsHtml` (l. 926): a mesma pessoa numa TRD e numa REV do job inteiro, com os valores da tela. */
export function avisoMesmaPessoa(estado: EstadoDaAlocacao): string | null {
  const partes = etapasDoEstado(estado).flatMap((e) =>
    e.partes.map((p) => ({ etapaCod: e.etapaCod, executorId: p.executorId })),
  )
  return mesmaPessoaTrdRev(partes).length > 0 ? MSG_MESMA_PESSOA_TRD_REV : null
}

export interface ErroDaAlocacao {
  etapaId: string
  parteId: string
  mensagem: string
}

/** Antes de salvar: hora sem prazo. Vazio = pode salvar (o banco confere de novo). */
export function validarAlocacao(estado: EstadoDaAlocacao): ErroDaAlocacao[] {
  const erros: ErroDaAlocacao[] = []
  for (const e of estado.etapas) {
    for (const p of e.partes) {
      if (p.hora && !p.prazo) erros.push({ etapaId: e.id, parteId: p.id, mensagem: MSG_HORA_SEM_PRAZO })
    }
  }
  return erros
}

// ---------------------------------------------------------------------------
// O que vai para o banco (D3)

/** Linha de `p_etapas` de `salvar_alocacao`: o valor final completo e a versão lida. */
export interface MudancaDeEtapa {
  id: string
  atualizado_em: string
  ordem: number
  revisor_finaliza: boolean
  revisao_paralela: boolean
}

/** Linha de `p_partes` de `salvar_alocacao`. */
export interface MudancaDeParte {
  id: string
  atualizado_em: string
  executor_id: string | null
  prazo: string | null
  prazo_hora: string | null
}

export interface MudancasDaAlocacao {
  etapas: MudancaDeEtapa[]
  partes: MudancaDeParte[]
}

/** Só as linhas que mudaram em relação ao que foi lido; voltar ao valor original não conta. */
export function mudancasDaAlocacao(inicial: EstadoDaAlocacao, atual: EstadoDaAlocacao): MudancasDaAlocacao {
  const etapasLidas = new Map(inicial.etapas.map((e) => [e.id, e]))
  const partesLidas = new Map(inicial.etapas.flatMap((e) => e.partes.map((p) => [p.id, p] as const)))
  const etapas: MudancaDeEtapa[] = []
  const partes: MudancaDeParte[] = []
  for (const e of atual.etapas) {
    const lida = etapasLidas.get(e.id)
    if (
      !lida ||
      lida.ordem !== e.ordem ||
      lida.revisorFinaliza !== e.revisorFinaliza ||
      lida.revisaoParalela !== e.revisaoParalela
    ) {
      etapas.push({
        id: e.id,
        atualizado_em: lida?.atualizadoEm ?? e.atualizadoEm,
        ordem: e.ordem,
        revisor_finaliza: e.revisorFinaliza,
        revisao_paralela: e.revisaoParalela,
      })
    }
    for (const p of e.partes) {
      const lp = partesLidas.get(p.id)
      if (lp && lp.executorId === p.executorId && lp.prazo === p.prazo && lp.hora === p.hora) continue
      partes.push({
        id: p.id,
        atualizado_em: lp?.atualizadoEm ?? p.atualizadoEm,
        executor_id: p.executorId,
        prazo: p.prazo,
        prazo_hora: p.hora,
      })
    }
  }
  return { etapas, partes }
}

export function semMudancas(m: MudancasDaAlocacao): boolean {
  return m.etapas.length === 0 && m.partes.length === 0
}
