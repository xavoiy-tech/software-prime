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
 * Partes e parciais (T-71, N-39, PR A; spec gestao/tarefas/T-71.md R1 a R12, D2, D3): dividir, desfazer, remover,
 * mover, arquivos e palavras da parte, parciais com replicação e a divisão automática ao escolher o executor. As regras
 * de cada passo são as de partes.ts (`dividirUmPorArquivo`, `desfazerDivisao`, `removerParte`, `moverParte`,
 * `criarParciais`, `validarPartes`); aqui elas viram estado da janela. Nada vai ao banco antes do "Salvar" (R10): a
 * etapa cuja estrutura mudou vai inteira em `divisoes`, com a versão de todas as partes lidas (D2). Parte nova tem id
 * provisório ("nova:1"), que sai nulo no envio; parcial nova tem chave provisória do mesmo jeito.
 * - Desfazer uma divisão ainda não salva volta às palavras lidas da etapa (como o protótipo, que não mexia nelas); a
 *   divisão já gravada soma as palavras das partes (T-46 R5).
 * - A divisão automática (R2) só acontece com `definirExecutor(…, { dividir: true })`, como a janela do job chama
 *   (T-71 C); sem a opção, escolher o executor nunca divide.
 * - Parte com histórico (`temHistorico`; ex.: concluída e depois desmarcada) não sai: × desligado, "Desfazer divisão"
 *   a mantém, e dividir ou criar parciais reaproveita o id dela primeiro.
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
import { correcaoSemPalavras, type SituacaoDaParte, situacaoDaParte, textoDaRodada } from '../fila'
import {
  type ArquivoParaDivisao,
  arquivoIdsDoRotulo,
  criarParciais,
  desfazerDivisao,
  deveDividirAoEscolherExecutor,
  dividirUmPorArquivo,
  type EtapaParaReplicar,
  executorPrincipal,
  type IntervaloDaParcial,
  type MotivoPulada,
  moverParte,
  type ParteDaEtapa,
  type Resultado,
  removerParte,
  rotuloDaParte,
  validarPartes,
} from '../partes'
import { palavrasDaPreparacao } from '../trabalho'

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
  /** job_etapa_partes.parcial_id; nulo fora de parcial. */
  parcialId: string | null
  /** Arquivo e páginas da parcial desta parte (T-71 R11); nulo fora de parcial. */
  parcial: IntervaloDaParcial | null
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
  /** Palavras informadas ao concluir, por arquivo (para dividir com as palavras da preparação, R1). */
  palavrasPorArquivo?: ReadonlyMap<string, number>
  /**
   * A parte já tem histórico (início, conclusão, evento de trabalho, palavras contadas ou prazo registrado), mesmo que
   * hoje não esteja iniciada nem concluída (ex.: concluída pela coordenação e depois desmarcada). O banco não deixa
   * apagá-la (T-71 D4; revisão do PR #79): o × fica desligado e "Desfazer divisão" a mantém. O stand by não grava
   * histórico nas partes.
   */
  temHistorico?: boolean
}

export interface EtapaDaAlocacao extends EtapaParaAndamento {
  /** job_etapas.atualizado_em: a versão que a tela leu. */
  atualizadoEm: string
  revisorFinaliza: boolean
  /** 1 = primeira. */
  rodada: number
  /** origem = 'correcao'. */
  correcao: boolean
  /** job_etapas.correcao_de_id: a etapa que pediu a correção (T-76). */
  correcaoDeId?: string | null
  /** job_etapas.com_erros (T-76). */
  comErros?: boolean
  /** tipos_etapa.exige_palavras (etapas de preparação). */
  exigePalavras: boolean
  /** tipos_etapa.replica_parcial: recebe as parciais criadas numa etapa anterior (R8). */
  replicaParcial: boolean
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
  /** Clique "Disponível para liberar" ou "Realizado" já gravado (T-84). */
  prontoMarcado: boolean
  /** `removida` = removida ou desfeita (como em leitura.ts). */
  etapas: readonly EtapaDaAlocacao[]
  itens: readonly ItemDaAlocacao[]
}

// ---------------------------------------------------------------------------
// Estado editável

/** Texto digitado que não pôde ser lido: fica no campo, com o erro, e impede salvar (`validarAlocacao`). */
export interface CampoInvalido {
  texto: string
  erro: string
}

export interface ParteEditavel {
  /** Parte nova: id provisório "nova:1", que vai nulo ao banco. */
  id: string
  /** Parte nova: vazio. */
  atualizadoEm: string
  executorId: string | null
  prazo: string | null
  hora: string | null
  /** Vazio = sem divisão por arquivos. */
  arquivoIds: readonly string[]
  /** Parcial já gravada (job_parciais.id). */
  parcialId: string | null
  /** Parcial nova (`EstadoDaAlocacao.parciaisNovas`). */
  parcialChave: string | null
  /** PC1, PC2…; nulo fora de parcial. */
  parcialNumero: number | null
  parcial: IntervaloDaParcial | null
  palavras: number | null
  /** Criada nesta janela (ainda não existe no banco). */
  nova: boolean
  arquivosInvalidos: CampoInvalido | null
  palavrasInvalidas: CampoInvalido | null
}

/** Parcial criada nesta janela (ainda não existe em job_parciais). */
export interface ParcialNova {
  /** "nova:1"; várias etapas apontam a mesma chave quando a parcial é replicada. */
  chave: string
  itemId: string
  arquivoId: string
  numero: number
  paginaDe: number
  paginaAte: number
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
  /** Parciais criadas nesta janela (R7); as que nenhuma parte usa não vão ao banco. */
  parciaisNovas: readonly ParcialNova[]
}

// ---------------------------------------------------------------------------
// Textos

export const NOTA_REVISOR_FINALIZA = 'O revisor também finaliza.'
export const MSG_HORA_SEM_PRAZO = 'Informe o prazo antes da hora.'
export const MSG_ALOCACAO_SALVA = 'Alocação salva.'
export const MSG_ALOCACAO_ALTERADA = 'A alocação deste job foi alterada por outra pessoa. Feche e abra de novo.'
export const MSG_PALAVRAS_INVALIDAS = 'Palavras inválidas: use um número inteiro, 0 ou mais.'
export const MSG_ARQUIVO_INEXISTENTE = 'Esta parte aponta para um arquivo que não existe neste serviço.'
/** T-176 R3: o tradutor de um serviço que já começou ou terminou não se troca (o banco recusa com as mesmas frases). */
export const MSG_EXECUTOR_JA_COMECOU = 'Este serviço já foi começado: o tradutor não pode ser trocado.'
export const MSG_EXECUTOR_JA_CONCLUIDO = 'Este serviço já foi concluído: o tradutor não pode ser trocado.'

/**
 * T-176 R3 (P-176-01): o executor desta parte (como foi lido do banco) não se troca, nem para outra pessoa nem para
 * "sem executor", quando ela tem executor e já foi iniciada ou concluída (mesmo reaberta depois). Preencher parte sem
 * executor continua valendo. Um ponto só para a regra; o banco tem o mesmo gatilho.
 */
export function executorTravadoPeloAndamento(
  parte: Pick<ParteDaAlocacao, 'executorId' | 'iniciada' | 'concluida'>,
): boolean {
  return parte.executorId !== null && (parte.iniciada || parte.concluida)
}

/** A frase de `executorTravadoPeloAndamento`: "concluído" quando já foi concluída, senão "começado". */
export function motivoDoExecutorTravado(parte: Pick<ParteDaAlocacao, 'concluida'>): string {
  return parte.concluida ? MSG_EXECUTOR_JA_CONCLUIDO : MSG_EXECUTOR_JA_COMECOU
}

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

/** Parte que ainda não existe no banco: nada começou, nada contado. */
function parteSemHistorico(id: string): ParteDaAlocacao {
  return {
    id,
    numero: 0,
    atualizadoEm: '',
    executorId: null,
    executorExterno: false,
    iniciada: false,
    pausada: false,
    concluida: false,
    arquivoIds: [],
    parcialNumero: null,
    parcialId: null,
    parcial: null,
    prazo: null,
    hora: null,
    palavras: null,
    palavrasContadas: null,
    arquivosContados: 0,
  }
}

/** As etapas vivas com os valores da tela (ainda não salvos), na ordem atual. Partes numeradas pela posição. */
function etapasDoEstado(estado: EstadoDaAlocacao): EtapaDaAlocacao[] {
  return estado.etapas.map((ed) => {
    const b = baseDaEtapa(estado, ed.id)
    const partes = ed.partes.map((pe, k): ParteDaAlocacao => {
      const p = pe.nova ? undefined : b.partes.find((x) => x.id === pe.id)
      if (!pe.nova && !p) throw new Error('Parte não encontrada neste job.')
      const lida = p ?? parteSemHistorico(pe.id)
      return {
        ...lida,
        numero: k + 1,
        executorId: pe.executorId,
        // Executor trocado na tela: o tipo só vem do cadastro; aqui não muda o status (só a coluna do executor).
        executorExterno: pe.executorId === lida.executorId ? lida.executorExterno : false,
        prazo: pe.prazo,
        hora: pe.hora,
        arquivoIds: [...pe.arquivoIds],
        parcialId: pe.parcialId,
        parcialNumero: pe.parcialNumero,
        parcial: pe.parcial,
        palavras: pe.palavras,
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

const comAndamento = (e: { partes: readonly Pick<ParteDaAlocacao, 'iniciada' | 'concluida'>[] }): boolean =>
  e.partes.some((p) => p.iniciada || p.concluida)

function arquivosDoItem(estado: EstadoDaAlocacao, itemId: string): readonly ArquivoParaDivisao[] {
  return estado.base.itens.find((i) => i.id === itemId)?.arquivos ?? []
}

/** R1, R9: etapa aberta, sem divisão, nada começou, item com 2 ou mais arquivos. */
function podeDividirEtapa(e: EtapaDaAlocacao, arquivos: readonly ArquivoParaDivisao[]): boolean {
  return !etapaConcluida(e) && !etapaDividida(e) && !comAndamento(e) && arquivos.length >= 2
}

/** R7, R9: etapa aberta, sem divisão, nada começou, item com pelo menos 1 arquivo. */
function podeParciaisNaEtapa(e: EtapaDaAlocacao, arquivos: readonly ArquivoParaDivisao[]): boolean {
  return !etapaConcluida(e) && !etapaDividida(e) && !comAndamento(e) && arquivos.length >= 1
}

/** O banco não apaga esta parte (D4): ela tem andamento ou histórico. */
const comHistorico = (p: Pick<ParteDaAlocacao, 'iniciada' | 'concluida' | 'temHistorico'>): boolean =>
  p.iniciada || p.concluida || p.temHistorico === true

/**
 * R6, R9: etapa dividida, aberta e sem nada começado. Desfazer deixa uma parte só: com duas ou mais partes com
 * histórico (que o banco não apaga), não dá.
 */
function podeDesfazerEtapa(e: EtapaDaAlocacao): boolean {
  return etapaDividida(e) && !etapaConcluida(e) && !comAndamento(e) && e.partes.filter(comHistorico).length <= 1
}

/** Parte de etapa dividida, sem parcial e sem andamento (R3, R9). */
function podeTrocarArquivosDa(e: EtapaDaAlocacao, p: ParteDaAlocacao): boolean {
  return etapaDividida(e) && !etapaConcluida(e) && p.parcialNumero === null && !p.iniciada && !p.concluida
}

/** Parte de etapa dividida ainda não concluída (R3). */
function podeTrocarPalavrasDa(e: EtapaDaAlocacao, p: ParteDaAlocacao): boolean {
  return etapaDividida(e) && !etapaConcluida(e) && !p.concluida
}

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
        .map(
          (p): ParteEditavel => ({
            id: p.id,
            atualizadoEm: p.atualizadoEm,
            executorId: p.executorId,
            prazo: p.prazo,
            hora: p.hora,
            arquivoIds: [...p.arquivoIds],
            parcialId: p.parcialId,
            parcialChave: null,
            parcialNumero: p.parcialNumero,
            parcial: p.parcial,
            palavras: p.palavras,
            nova: false,
            arquivosInvalidos: null,
            palavrasInvalidas: null,
          }),
        ),
    })),
    parciaisNovas: [],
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
    prontoMarcado: estado.base.prontoMarcado,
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
  /** Criada nesta janela. */
  nova: boolean
  /** Campo "Arquivos" (R3): "01-03", ou o texto digitado que não foi lido; vazio na parcial e fora da divisão. */
  arquivosTexto: string
  erroArquivos: string | null
  /** Parcial: PC1, PC2…; nulo fora de parcial. */
  parcialNumero: number | null
  /** Parcial: "págs. 1-69"; nulo fora de parcial. */
  paginasTexto: string | null
  /** Palavras previstas da parte. */
  palavras: number | null
  /** T-176 R3: parte com executor que já começou ou terminou; o campo "Executor" fica desligado. */
  executorTravado: boolean
  /** Por que o executor não troca (`executorTravado`); nulo quando troca. */
  tituloDoExecutorTravado: string | null
  /** Campo "Palavras": o número, ou o texto digitado que não foi lido. */
  palavrasDoCampo: string
  erroPalavras: string | null
  /** ↑ ↓ (R5): troca com a vizinha; etapa concluída não mexe. */
  podeSubir: boolean
  podeDescer: boolean
  /** × (R5, R9): mais de 1 parte e esta não começou nem tem histórico. */
  podeRemover: boolean
  /** Título do ×: o que ele faz ou, desligado, por quê. Etapa concluída não mostra os botões (R9). */
  tituloDoRemover: string
  /** Campo "Arquivos" editável (R3, R9). */
  podeTrocarArquivos: boolean
  /** Campo "Palavras" editável (R3). */
  podeTrocarPalavras: boolean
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
  /** Botão "Dividir" (R1). */
  podeDividir: boolean
  /** Botão "Parciais" (R7). */
  podeParciais: boolean
  /** "Desfazer divisão" (R6). */
  podeDesfazer: boolean
  /** "Dividido em 3 partes · 600 palavras no total · conclui quando todas as partes estiverem feitas"; nulo sem divisão. */
  textoDaDivisao: string | null
  /** Avisos da divisão (R4): arquivo repetido ou sem parte, parciais sobrepostas ou além do total. Não impedem salvar. */
  avisos: string[]
  /** Etapa sem divisão: uma parte só, com rótulo vazio. */
  partes: LinhaDaParte[]
  /** Por que a divisão não muda (`linhasComPagamento`); ausente quando muda. */
  notaDoPagamento?: string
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

/** `qPartes` (l. 1573): "Dividido em N partes · X palavras no total · conclui quando todas as partes estiverem feitas". */
function textoDaDivisaoDa(etapa: EtapaDaAlocacao): string {
  const n = etapa.partes.length
  const comPalavras = etapa.partes.filter((p) => p.palavras !== null)
  const total = comPalavras.reduce((s, p) => s + (p.palavras ?? 0), 0)
  const palavras = comPalavras.length > 0 ? ` · ${milhar(total)} palavras no total` : ''
  return `Dividido em ${n} parte${n === 1 ? '' : 's'}${palavras} · conclui quando todas as partes estiverem feitas`
}

function tituloDoRemover(partes: number, p: ParteDaAlocacao): string {
  if (comHistorico(p)) return 'Esta parte já foi trabalhada e não pode ser removida'
  if (partes <= 1) return 'A etapa precisa de pelo menos uma parte'
  return 'Remover esta parte'
}

function paginasDoTexto(parcial: IntervaloDaParcial | null): string | null {
  return parcial ? `págs. ${parcial.paginaDe}-${parcial.paginaAte}` : null
}

function arquivosDoCampo(pe: ParteEditavel | undefined, p: ParteDaAlocacao, arquivos: readonly ArquivoParaDivisao[]) {
  if (pe?.arquivosInvalidos) return pe.arquivosInvalidos.texto
  if (p.parcialNumero !== null) return ''
  return rotuloDaParte(p, arquivos)
}

function paraParteDaEtapa(p: ParteDaAlocacao): ParteDaEtapa {
  return {
    id: p.id,
    arquivoIds: [...p.arquivoIds],
    parcialNumero: p.parcialNumero,
    parcial: p.parcial,
    executorId: p.executorId,
    prazo: p.prazo,
    hora: p.hora,
    palavras: p.palavras,
    iniciada: p.iniciada,
    pausada: p.pausada,
    concluida: p.concluida,
  }
}

function contagemDaPreparacao(etapa: EtapaDaAlocacao, concluida: boolean): string | null {
  if (!etapa.exigePalavras || !concluida) return null
  const palavras = etapa.partes.reduce((s, p) => s + (p.palavrasContadas ?? 0), 0)
  if (palavras <= 0) return null
  const arquivos = etapa.partes.reduce((s, p) => s + p.arquivosContados, 0)
  return `${milhar(palavras)} palavras${arquivos > 1 ? ` · ${arquivos} arq.` : ''}`
}

/** A parte como foi lida do banco (nada da edição), ou nada quando é parte nova. */
function parteLida(estado: EstadoDaAlocacao, parteId: string): ParteDaAlocacao | undefined {
  for (const e of estado.base.etapas) {
    const p = e.partes.find((x) => x.id === parteId)
    if (p) return p
  }
  return undefined
}

/** T-176 R3: confere o executor lido, não o da tela (que ninguém troca enquanto a parte estiver travada). */
function travadaPeloAndamento(estado: EstadoDaAlocacao, parteId: string): boolean {
  const lida = parteLida(estado, parteId)
  return lida !== undefined && executorTravadoPeloAndamento(lida)
}

function tituloDoExecutorTravado(estado: EstadoDaAlocacao, parteId: string): string | null {
  const lida = parteLida(estado, parteId)
  return lida !== undefined && executorTravadoPeloAndamento(lida) ? motivoDoExecutorTravado(lida) : null
}

/** Uma linha por etapa viva, na ordem atual, com o que a tela mostra e o que pode ser mexido. */
export function linhasDaAlocacao(estado: EstadoDaAlocacao): LinhaDaAlocacao[] {
  const vista = etapasDoEstado(estado)
  const travadas = finsDoRevisor(vista)
  return vista.map((e, i) => {
    const item = estado.base.itens.find((x) => x.id === e.itemId)
    const arquivos = item?.arquivos ?? []
    const editaveis = estado.etapas[i].partes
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
      podeDividir: podeDividirEtapa(e, arquivos),
      podeParciais: podeParciaisNaEtapa(e, arquivos),
      podeDesfazer: podeDesfazerEtapa(e),
      textoDaDivisao: dividida ? textoDaDivisaoDa(e) : null,
      avisos: dividida ? validarPartes(e.partes.map(paraParteDaEtapa), arquivos, []).avisos : [],
      partes: e.partes.map((p, k) => {
        const pe = editaveis[k]
        return {
          id: p.id,
          numero: p.numero,
          rotulo: rotuloDaParteNaLinha(dividida, p, arquivos),
          executorId: p.executorId,
          prazo: p.prazo,
          hora: p.hora,
          situacao: p.concluida ? 'concluida' : situacaoDaParte(p),
          nova: pe?.nova ?? false,
          arquivosTexto: dividida ? arquivosDoCampo(pe, p, arquivos) : '',
          erroArquivos: pe?.arquivosInvalidos?.erro ?? null,
          parcialNumero: p.parcialNumero,
          paginasTexto: paginasDoTexto(p.parcial),
          palavras: p.palavras,
          executorTravado: travadaPeloAndamento(estado, p.id),
          tituloDoExecutorTravado: tituloDoExecutorTravado(estado, p.id),
          palavrasDoCampo: pe?.palavrasInvalidas?.texto ?? (p.palavras === null ? '' : String(p.palavras)),
          erroPalavras: pe?.palavrasInvalidas?.erro ?? null,
          podeSubir: !concluida && k > 0,
          podeDescer: !concluida && k < e.partes.length - 1,
          podeRemover: !concluida && e.partes.length > 1 && !comHistorico(p),
          tituloDoRemover: tituloDoRemover(e.partes.length, p),
          podeTrocarArquivos: podeTrocarArquivosDa(e, p),
          podeTrocarPalavras: podeTrocarPalavrasDa(e, p),
        }
      }),
    }
  })
}

// ---------------------------------------------------------------------------
// Serviço já pago antes de concluir (T-198)

/** As frases do banco: `salvar_alocacao` e o gatilho da troca de executor. */
export const MSG_DIVISAO_COM_PAGAMENTO =
  'Esta etapa tem parte já paga ao fornecedor. Estorne o pagamento antes de mudar a divisão.'
export const MSG_PARTE_PAGA = 'Esta parte já foi paga ao fornecedor.'

/** `pagas`: partes com pagamento ao tradutor em vigor (só quem lê os custos sabe). */
const temPagaAberta = (partes: readonly { id: string; concluida: boolean }[], pagas: ReadonlySet<string>): boolean =>
  partes.some((p) => !p.concluida && pagas.has(p.id))

/**
 * Etapa com parte aberta já paga não muda de divisão: a parte nova voltaria a "a pagar" e o tradutor receberia duas
 * vezes (o banco recusa em `salvar_alocacao`). As linhas saem sem "Dividir", "Parciais", "Desfazer divisão" e sem
 * mexer nas partes (ordem, ×, arquivos, palavras), e a parte paga não troca de executor. Estornado, tudo volta.
 */
export function linhasComPagamento(linhas: readonly LinhaDaAlocacao[], pagas: ReadonlySet<string>): LinhaDaAlocacao[] {
  return linhas.map((l) => {
    const aberta = (p: LinhaDaParte) => p.situacao !== 'concluida' && pagas.has(p.id)
    if (!l.partes.some(aberta)) return l
    return {
      ...l,
      podeDividir: false,
      podeParciais: false,
      podeDesfazer: false,
      notaDoPagamento: MSG_DIVISAO_COM_PAGAMENTO,
      partes: l.partes.map((p) => ({
        ...p,
        podeSubir: false,
        podeDescer: false,
        podeRemover: false,
        tituloDoRemover: MSG_DIVISAO_COM_PAGAMENTO,
        podeTrocarArquivos: false,
        podeTrocarPalavras: false,
        executorTravado: p.executorTravado || aberta(p),
        tituloDoExecutorTravado: aberta(p) ? MSG_PARTE_PAGA : p.tituloDoExecutorTravado,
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
  return { base: estado.base, etapas, parciaisNovas: estado.parciaisNovas }
}

/**
 * `syncQ` (l. 1576): REV com "O revisor também finaliza" passa o seu executor principal (`executorPrincipal`) para a
 * FIN seguinte do mesmo grupo, se ela está aberta e não dividida. REV sem executor não mexe na FIN (como o protótipo).
 */
export function aplicarRevisorFinaliza(estado: EstadoDaAlocacao): EstadoDaAlocacao {
  const vista = etapasDoEstado(estado)
  const novos = new Map<string, string>()
  for (const [finId, rev] of finsDoRevisor(vista)) {
    // T-176 R3: FIN que já começou com executor não troca de pessoa (o banco recusaria).
    if (vista.find((e) => e.id === finId)?.partes.some((p) => travadaPeloAndamento(estado, p.id))) continue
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

/**
 * Escolhe o executor da parte. A FIN travada pelo revisor não aceita escolha (fica com o da REV).
 * Com `dividir` (R2, l. 1327; docs/12 §2): escolher alguém (não vazio) numa etapa aberta, sem divisão e sem
 * andamento, de item com 2 ou mais arquivos, divide "um por arquivo" com essa pessoa (`dividirEtapa`).
 */
export function definirExecutor(
  estado: EstadoDaAlocacao,
  parteId: string,
  executorId: string | null,
  opcoes: { dividir?: boolean } = {},
): EstadoDaAlocacao {
  const travadas = finsDoRevisor(etapasDoEstado(estado))
  const etapa = estado.etapas.find((e) => e.partes.some((p) => p.id === parteId))
  if (etapa && travadas.has(etapa.id)) return estado
  // T-176 R3: parte com executor que já começou ou terminou não troca de pessoa (nem fica sem executor).
  if (travadaPeloAndamento(estado, parteId)) return estado
  const novo = mudarParte(estado, parteId, (p) => ({ ...p, executorId: vazioParaNulo(executorId) }))
  if (!opcoes.dividir || !etapa || vazioParaNulo(executorId) === null) return novo
  const vista = etapasDoEstado(novo).find((e) => e.id === etapa.id)
  if (!vista || etapaDividida(vista)) return novo
  const arquivos = arquivosDoItem(novo, vista.itemId)
  if (!deveDividirAoEscolherExecutor(vista.partes.map(paraParteDaEtapa), arquivos)) return novo
  return dividirEtapa(novo, etapa.id)
}

/** Prazo da parte ('AAAA-MM-DD'; vazio = sem prazo). Sábado, domingo ou feriado são aceitos (pergunta 5). */
export function definirPrazo(estado: EstadoDaAlocacao, parteId: string, prazo: string | null): EstadoDaAlocacao {
  return mudarParte(estado, parteId, (p) => ({ ...p, prazo: vazioParaNulo(prazo) }))
}

/** Hora da parte ('HH:MM'; vazio = sem hora). Hora sem prazo é recusada em `validarAlocacao`. */
export function definirHora(estado: EstadoDaAlocacao, parteId: string, hora: string | null): EstadoDaAlocacao {
  return mudarParte(estado, parteId, (p) => ({ ...p, hora: vazioParaNulo(hora) }))
}

// ---------------------------------------------------------------------------
// Divisão e parciais (T-71 R1 a R9)

/** Ids provisórios "nova:N" que não repetem os já usados no estado (partes e parciais novas). */
function geradorDeIds(estado: EstadoDaAlocacao): () => string {
  let n = 0
  const ver = (id: string) => {
    const m = /^nova:(\d+)$/.exec(id)
    if (m) n = Math.max(n, Number(m[1]))
  }
  for (const e of estado.etapas) for (const p of e.partes) ver(p.id)
  for (const pc of estado.parciaisNovas) ver(pc.chave)
  return () => `nova:${++n}`
}

/** Ids das partes lidas que o banco não apaga (D4): com andamento ou histórico. */
function idsComHistorico(estado: EstadoDaAlocacao): Set<string> {
  return new Set(estado.base.etapas.flatMap((e) => e.partes.filter(comHistorico).map((p) => p.id)))
}

/**
 * D3: as partes calculadas reaproveitam, pela posição, os ids das partes atuais (nenhuma começou: quem chama confere);
 * as que sobram são novas. As partes com histórico (`guardar`) vêm primeiro, para não ficarem de fora. `chaveDe` dá a
 * chave da parcial nova de cada parte.
 */
function reaproveitar(
  atuais: readonly ParteEditavel[],
  calculadas: readonly ParteDaEtapa[],
  gerar: () => string,
  chaveDe: (p: ParteDaEtapa) => string | null = () => null,
  guardar: ReadonlySet<string> = new Set(),
): ParteEditavel[] {
  const ordem = [...atuais.filter((p) => guardar.has(p.id)), ...atuais.filter((p) => !guardar.has(p.id))]
  return calculadas.map((c, k) => {
    const velha = ordem[k]
    return {
      id: velha?.id ?? gerar(),
      atualizadoEm: velha?.atualizadoEm ?? '',
      nova: velha?.nova ?? true,
      executorId: c.executorId,
      prazo: c.prazo,
      hora: c.hora,
      arquivoIds: [...c.arquivoIds],
      parcialId: null,
      parcialChave: chaveDe(c),
      parcialNumero: c.parcialNumero,
      parcial: c.parcial ?? null,
      palavras: c.palavras,
      arquivosInvalidos: null,
      palavrasInvalidas: null,
    }
  })
}

/** Troca as partes das etapas indicadas e reaplica "o revisor também finaliza". */
function trocarPartes(
  estado: EstadoDaAlocacao,
  novas: ReadonlyMap<string, readonly ParteEditavel[]>,
  parciaisNovas: readonly ParcialNova[] = estado.parciaisNovas,
): EstadoDaAlocacao {
  return aplicarRevisorFinaliza({
    base: estado.base,
    etapas: estado.etapas.map((e) => {
      const partes = novas.get(e.id)
      return partes ? { ...e, partes } : e
    }),
    parciaisNovas,
  })
}

/** A etapa (com os valores da tela) e a posição da parte nela. */
function ondeEstaAParte(estado: EstadoDaAlocacao, parteId: string) {
  const i = estado.etapas.findIndex((e) => e.partes.some((p) => p.id === parteId))
  if (i < 0) return null
  const etapa = etapasDoEstado(estado)[i]
  return { editavel: estado.etapas[i], etapa, k: estado.etapas[i].partes.findIndex((p) => p.id === parteId) }
}

/** Palavras informadas por arquivo em cada parte lida (para `palavrasDaPreparacao`). */
function palavrasPorParteLida(base: JobDaAlocacao): Map<string, ReadonlyMap<string, number>> {
  const m = new Map<string, ReadonlyMap<string, number>>()
  for (const e of base.etapas) {
    for (const p of e.partes)
      if (p.palavrasPorArquivo && p.palavrasPorArquivo.size > 0) m.set(p.id, p.palavrasPorArquivo)
  }
  return m
}

/**
 * Botão "Dividir" (R1; `qdiv` l. 1670-1671, `dividir` l. 556-558): uma parte por arquivo do item, com o executor, o
 * prazo e a hora da etapa e as palavras da preparação anterior (`palavrasDaPreparacao`) ou do arquivo
 * (`dividirUmPorArquivo`). A primeira parte fica com o id da parte atual (D3). Onde a linha não mostra o botão,
 * devolve o mesmo estado.
 */
export function dividirEtapa(estado: EstadoDaAlocacao, etapaId: string): EstadoDaAlocacao {
  const vista = etapasDoEstado(estado)
  const i = vista.findIndex((e) => e.id === etapaId)
  if (i < 0) return estado
  const e = vista[i]
  const arquivos = arquivosDoItem(estado, e.itemId)
  if (!podeDividirEtapa(e, arquivos)) return estado
  const exigem = new Set(estado.base.etapas.filter((x) => x.exigePalavras).map((x) => x.etapaCod))
  const preparacao = palavrasDaPreparacao({ etapas: vista }, palavrasPorParteLida(estado.base), e.id, (c) =>
    exigem.has(c),
  )
  const r = dividirUmPorArquivo(e.partes.map(paraParteDaEtapa), arquivos, preparacao)
  if (!r.ok) return estado
  // T-76 R6: correção (ou rodada 2 em diante) com 0 palavras continua em 0 em cada parte, sem trazer as do documento.
  const zerada = e.partes.length === 1 && correcaoSemPalavras(e, e.partes[0])
  const partes = zerada ? r.valor.map((p) => ({ ...p, palavras: 0 })) : r.valor
  return trocarPartes(estado, new Map([[etapaId, reaproveitar(estado.etapas[i].partes, partes, geradorDeIds(estado))]]))
}

/**
 * "Desfazer divisão" (R6; `qjunta` l. 1670-1671, `desfazerDivisao`): 1 parte sem arquivos e sem parcial, com o primeiro
 * executor, o maior prazo e a soma das palavras. Divisão ainda não salva volta às palavras lidas e ao id da parte
 * lida, para que dividir e desfazer antes de salvar não mande nada ao banco. Mantém o id da parte com histórico (o banco
 * não a apaga; com duas ou mais não há botão) ou, sem ela, o da primeira parte (D3).
 */
export function desfazerDivisaoDaEtapa(estado: EstadoDaAlocacao, etapaId: string): EstadoDaAlocacao {
  const vista = etapasDoEstado(estado)
  const i = vista.findIndex((e) => e.id === etapaId)
  if (i < 0 || !podeDesfazerEtapa(vista[i])) return estado
  const r = desfazerDivisao(vista[i].partes.map(paraParteDaEtapa))
  if (!r.ok || r.valor.length === 0) return estado
  const lida = baseDaEtapa(estado, etapaId)
  const lidaSemDivisao = etapaDividida(lida) ? null : (lida.partes[0] ?? null)
  const unica: ParteDaEtapa = {
    ...r.valor[0],
    arquivoIds: [],
    parcialNumero: null,
    parcial: null,
    palavras: lidaSemDivisao ? lidaSemDivisao.palavras : r.valor[0].palavras,
  }
  const atuais = estado.etapas[i].partes
  const historico = idsComHistorico(estado)
  const primeira =
    atuais.find((p) => historico.has(p.id)) ?? atuais.find((p) => p.id === lidaSemDivisao?.id) ?? atuais[0]
  return trocarPartes(estado, new Map([[etapaId, reaproveitar([primeira], [unica], geradorDeIds(estado))]]))
}

/**
 * × (R5, R9; `qrmParte` l. 1672): não deixa menos de 1 parte nem remove parte iniciada, concluída ou com histórico
 * (o banco recusaria: "Esta parte já tem histórico e não pode ser removida.").
 */
export function removerParteDaEtapa(estado: EstadoDaAlocacao, parteId: string): EstadoDaAlocacao {
  const onde = ondeEstaAParte(estado, parteId)
  if (!onde || etapaConcluida(onde.etapa) || comHistorico(onde.etapa.partes[onde.k])) return estado
  const r = removerParte(onde.etapa.partes.map(paraParteDaEtapa), onde.k)
  if (!r.ok) return estado
  return trocarPartes(estado, new Map([[onde.editavel.id, onde.editavel.partes.filter((_, k) => k !== onde.k)]]))
}

/** ↑ ↓ (R5, R9; `qmvParte` l. 1664): troca com a vizinha, mesmo com parte começada. Etapa concluída não mexe. */
export function moverParteDaEtapa(estado: EstadoDaAlocacao, parteId: string, direcao: -1 | 1): EstadoDaAlocacao {
  const onde = ondeEstaAParte(estado, parteId)
  if (!onde || etapaConcluida(onde.etapa)) return estado
  const destino = onde.k + direcao
  if (destino < 0 || destino >= onde.editavel.partes.length) return estado
  const porId = new Map(onde.editavel.partes.map((p) => [p.id, p]))
  const ordem = moverParte(onde.etapa.partes.map(paraParteDaEtapa), onde.k, direcao)
  const partes = ordem.map((p) => porId.get(p.id ?? '')).filter((p): p is ParteEditavel => p !== undefined)
  return trocarPartes(estado, new Map([[onde.editavel.id, partes]]))
}

function mudarParteSePuder(
  estado: EstadoDaAlocacao,
  parteId: string,
  pode: (e: EtapaDaAlocacao, p: ParteDaAlocacao) => boolean,
  mudar: (p: ParteEditavel) => ParteEditavel,
): EstadoDaAlocacao {
  const onde = ondeEstaAParte(estado, parteId)
  if (!onde || !pode(onde.etapa, onde.etapa.partes[onde.k])) return estado
  return mudarParte(estado, parteId, mudar)
}

/**
 * Campo "Arquivos" da parte (R3, R4): "01-03", "1, 3", "1 a 3" (`arquivoIdsDoRotulo`). Texto que não dá para ler
 * fica no campo com o erro e impede salvar (`validarAlocacao`). Parte de parcial, iniciada ou concluída não muda (R9).
 */
export function definirArquivosDaParte(estado: EstadoDaAlocacao, parteId: string, texto: string): EstadoDaAlocacao {
  const onde = ondeEstaAParte(estado, parteId)
  if (!onde) return estado
  const r = arquivoIdsDoRotulo(texto, arquivosDoItem(estado, onde.etapa.itemId))
  return mudarParteSePuder(estado, parteId, podeTrocarArquivosDa, (p) =>
    r.ok
      ? { ...p, arquivoIds: r.valor, arquivosInvalidos: null }
      : { ...p, arquivosInvalidos: { texto, erro: r.erro } },
  )
}

/** Palavras digitadas: inteiro ≥ 0 ("1200" ou "1.200"); vazio = sem palavras (R4). */
export function lerPalavras(texto: string): Resultado<number | null> {
  const t = String(texto ?? '').trim()
  if (t === '') return { ok: true, valor: null }
  if (/^\d+$/.test(t)) return { ok: true, valor: Number(t) }
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return { ok: true, valor: Number(t.replace(/\./g, '')) }
  return { ok: false, erro: MSG_PALAVRAS_INVALIDAS }
}

/** Campo "Palavras" da parte (R3, R4). Texto inválido fica no campo com o erro e impede salvar. */
export function definirPalavrasDaParte(estado: EstadoDaAlocacao, parteId: string, texto: string): EstadoDaAlocacao {
  const r = lerPalavras(texto)
  return mudarParteSePuder(estado, parteId, podeTrocarPalavrasDa, (p) =>
    r.ok ? { ...p, palavras: r.valor, palavrasInvalidas: null } : { ...p, palavrasInvalidas: { texto, erro: r.erro } },
  )
}

export interface ResultadoDasParciais {
  estado: EstadoDaAlocacao
  /** "2 parciais criadas." */
  mensagem: string
  /** Sobreposição, página além do total do arquivo e etapas seguintes que ficaram de fora. */
  avisos: string[]
  /** Só o aviso das etapas seguintes que ficaram de fora (os outros a linha já mostra); nulo sem nenhuma. */
  avisoDeFora: string | null
  /** Etapas seguintes do mesmo grupo que não receberam as parciais, e por quê. */
  puladas: { etapaId: string; motivo: MotivoDeFora }[]
}

/**
 * Além dos motivos de `replicarParciais`: `com_historico` (mais partes já trabalhadas do que parciais),
 * `marca_pendente` ("concluído" marcado e ainda não salvo, que a troca das partes apagaria) e `paga` (T-198: etapa com
 * parte aberta já paga ao fornecedor não muda de divisão).
 */
export type MotivoDeFora = MotivoPulada | 'com_historico' | 'marca_pendente' | 'paga'

/** Fim do aviso de cada motivo: [uma etapa, várias]. */
const TEXTO_DE_FORA: Record<Exclude<MotivoDeFora, 'nao_replica'>, readonly [string, string]> = {
  concluida: ['essa etapa já foi concluída', 'essas etapas já foram concluídas'],
  ja_comecou: ['essa etapa já começou', 'essas etapas já começaram'],
  com_historico: ['essa etapa tem partes já trabalhadas', 'essas etapas têm partes já trabalhadas'],
  marca_pendente: ['essa etapa tem conclusão não salva', 'essas etapas têm conclusão não salva'],
  paga: ['essa etapa tem parte já paga ao fornecedor', 'essas etapas têm parte já paga ao fornecedor'],
}

/** Uma frase por motivo, com as etapas dele; nulo sem nenhuma. Etapa que não replica parcial não é avisada. */
function avisoDasEtapasDeFora(
  puladas: ResultadoDasParciais['puladas'],
  siglaDe: (etapaId: string) => string,
): string | null {
  const frases = Object.entries(TEXTO_DE_FORA).flatMap(([motivo, [uma, varias]]) => {
    const siglas = puladas.filter((p) => p.motivo === motivo).map((p) => siglaDe(p.etapaId))
    if (siglas.length === 0) return []
    return [`As parciais não foram usadas em ${siglas.join(', ')}: ${siglas.length === 1 ? uma : varias}.`]
  })
  return frases.length > 0 ? frases.join(' ') : null
}

/**
 * Painel "Parciais" (R7, R8; `pcPanel` l. 1546, `qpcGo` l. 1666-1669, `criarParciais`): um trecho seguido de páginas por
 * linha, pelo menos 2; troca as partes da etapa por PC1, PC2… e, com `replicar`, também as das etapas seguintes (na
 * ordem da tela) do mesmo item e destino cujo tipo replica parcial e que não começaram. Item com no máximo 1 destino:
 * preparação e destino contam como o mesmo grupo. As parciais ficam no estado até o "Salvar". `marcadas` são as partes
 * com "concluído" marcado ou desmarcado e não salvo: a etapa seguinte que tem uma delas fica de fora. `pagas` são as
 * partes com pagamento em vigor (T-198): etapa com uma delas aberta não muda de divisão.
 */
export function criarParciaisDaEtapa(
  estado: EstadoDaAlocacao,
  etapaId: string,
  arquivoId: string,
  linhas: readonly string[],
  replicar: boolean,
  marcadas: Pick<ReadonlySet<string>, 'has'> = new Set<string>(),
  pagas: ReadonlySet<string> = new Set<string>(),
): Resultado<ResultadoDasParciais> {
  const vista = etapasDoEstado(estado)
  const e = vista.find((x) => x.id === etapaId)
  if (!e) return { ok: false, erro: 'Etapa não encontrada neste job.' }
  const arquivos = arquivosDoItem(estado, e.itemId)
  if (etapaConcluida(e)) return { ok: false, erro: 'Esta etapa já foi concluída.' }
  if (temPagaAberta(e.partes, pagas)) return { ok: false, erro: MSG_DIVISAO_COM_PAGAMENTO }
  if (etapaDividida(e)) return { ok: false, erro: 'Desfaça a divisão antes de criar parciais.' }
  if (arquivos.length === 0) return { ok: false, erro: 'Cadastre o arquivo do serviço antes de criar parciais.' }
  const item = estado.base.itens.find((x) => x.id === e.itemId)
  const r = criarParciais({
    origem: e,
    partes: e.partes.map(paraParteDaEtapa),
    arquivoId,
    linhas,
    arquivos,
    etapasSeguintes: vista.map(
      (x): EtapaParaReplicar => ({
        id: x.id,
        itemId: x.itemId,
        destinoId: x.destinoId,
        ordem: x.ordem,
        replicaParcial: x.replicaParcial,
        partes: x.partes.map(paraParteDaEtapa),
      }),
    ),
    replicar,
    destinoUnico: (item?.destinos.length ?? 0) <= 1,
  })
  if (!r.ok) return r

  const gerar = geradorDeIds(estado)
  const novas: ParcialNova[] = r.valor.parciais.map((pc) => ({
    chave: gerar(),
    itemId: e.itemId,
    arquivoId: pc.arquivoId,
    numero: pc.numero,
    paginaDe: pc.paginaDe,
    paginaAte: pc.paginaAte,
  }))
  const chaveDe = (p: ParteDaEtapa) => novas.find((n) => n.numero === p.parcialNumero)?.chave ?? null
  const editaveis = new Map(estado.etapas.map((x) => [x.id, x.partes]))
  const historico = idsComHistorico(estado)
  const trocas = new Map<string, ParteEditavel[]>()
  trocas.set(e.id, reaproveitar(editaveis.get(e.id) ?? [], r.valor.partesDaEtapa, gerar, chaveDe, historico))
  const puladas: ResultadoDasParciais['puladas'] = [...r.valor.puladas]
  for (const rep of r.valor.replicadas) {
    const atuais = editaveis.get(rep.etapaId) ?? []
    if (atuais.some((p) => marcadas.has(p.id))) {
      puladas.push({ etapaId: rep.etapaId, motivo: 'marca_pendente' })
      continue
    }
    const viva = vista.find((x) => x.id === rep.etapaId)
    if (viva && temPagaAberta(viva.partes, pagas)) {
      puladas.push({ etapaId: rep.etapaId, motivo: 'paga' })
      continue
    }
    // Mais partes com histórico do que parciais: alguma sairia, e o banco não a apaga (D4).
    if (atuais.filter((p) => historico.has(p.id)).length > rep.partes.length) {
      puladas.push({ etapaId: rep.etapaId, motivo: 'com_historico' })
      continue
    }
    trocas.set(rep.etapaId, reaproveitar(atuais, rep.partes, gerar, chaveDe, historico))
  }

  const avisoDeFora = avisoDasEtapasDeFora(puladas, (id) => vista.find((x) => x.id === id)?.etapaCod ?? '')
  const avisos = [...r.valor.avisos, ...(avisoDeFora ? [avisoDeFora] : [])]
  return {
    ok: true,
    valor: {
      estado: trocarPartes(estado, trocas, [...estado.parciaisNovas, ...novas]),
      mensagem: `${novas.length} parciais criadas.`,
      avisos,
      avisoDeFora,
      puladas,
    },
  }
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

/**
 * Antes de salvar: hora sem prazo, arquivos ou palavras digitados que não foram lidos, arquivo que não existe no
 * serviço e executor trocado em parte que já começou (T-176). Vazio = pode salvar (o banco confere de novo). Arquivo repetido ou sem parte só avisa (R4).
 */
export function validarAlocacao(estado: EstadoDaAlocacao): ErroDaAlocacao[] {
  const erros: ErroDaAlocacao[] = []
  for (const e of estado.etapas) {
    const ids = new Set(arquivosDoItem(estado, baseDaEtapa(estado, e.id).itemId).map((a) => a.id))
    for (const p of e.partes) {
      const erro = (mensagem: string) => erros.push({ etapaId: e.id, parteId: p.id, mensagem })
      if (p.hora && !p.prazo) erro(MSG_HORA_SEM_PRAZO)
      if (p.arquivosInvalidos) erro(p.arquivosInvalidos.erro)
      else if (p.arquivoIds.some((id) => !ids.has(id))) erro(MSG_ARQUIVO_INEXISTENTE)
      if (p.palavrasInvalidas) erro(p.palavrasInvalidas.erro)
      // T-176 R3: defesa; a tela já não deixa trocar, e o banco recusa.
      const lida = p.nova ? undefined : parteLida(estado, p.id)
      if (lida && executorTravadoPeloAndamento(lida) && lida.executorId !== p.executorId)
        erro(motivoDoExecutorTravado(lida))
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

/** Parcial nova de `p_divisoes.parciais` (T-71 Plano §3). */
export interface ParcialNovaDoEnvio {
  chave: string
  item_id: string
  arquivo_id: string
  numero: number
  pagina_de: number
  pagina_ate: number
}

/** Parte da lista final de uma etapa em `p_divisoes.etapas`; a posição na lista é o número da parte. */
export interface ParteDaDivisao {
  /** Nulo = parte nova. */
  id: string | null
  executor_id: string | null
  prazo: string | null
  prazo_hora: string | null
  palavras: number | null
  arquivo_ids: string[]
  parcial_id: string | null
  parcial_chave: string | null
}

/** Etapa cuja estrutura mudou: vai inteira, com a versão de todas as partes lidas (D2). */
export interface DivisaoDaEtapa {
  etapa_id: string
  lidas: { id: string; atualizado_em: string }[]
  partes: ParteDaDivisao[]
}

export interface DivisoesDaAlocacao {
  parciais: ParcialNovaDoEnvio[]
  etapas: DivisaoDaEtapa[]
}

export interface MudancasDaAlocacao {
  etapas: MudancaDeEtapa[]
  /** Partes das etapas sem mudança de estrutura (as outras vão em `divisoes`). */
  partes: MudancaDeParte[]
  divisoes: DivisoesDaAlocacao
}

const mesmoConjunto = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x)) && b.every((x) => a.includes(x))

/** As mesmas partes, na mesma ordem, com os mesmos arquivos, parcial e palavras (executor, prazo e hora não contam). */
function mesmaEstrutura(lidas: readonly ParteEditavel[], atuais: readonly ParteEditavel[]): boolean {
  return (
    lidas.length === atuais.length &&
    lidas.every((l, k) => {
      const a = atuais[k]
      return (
        !a.nova &&
        a.id === l.id &&
        a.parcialChave === null &&
        a.parcialId === l.parcialId &&
        a.parcialNumero === l.parcialNumero &&
        a.palavras === l.palavras &&
        mesmoConjunto(a.arquivoIds, l.arquivoIds)
      )
    })
  )
}

/**
 * Só as linhas que mudaram em relação ao que foi lido; voltar ao valor original não conta. Etapa com a estrutura
 * mudada (dividir, desfazer, remover, mover, arquivos, palavras, parciais) vai em `divisoes`, e as suas partes não vão
 * em `partes`; voltar à estrutura lida não manda nada. Só vão as parciais novas que alguma parte usa.
 */
export function mudancasDaAlocacao(inicial: EstadoDaAlocacao, atual: EstadoDaAlocacao): MudancasDaAlocacao {
  const etapasLidas = new Map(inicial.etapas.map((e) => [e.id, e]))
  const partesLidas = new Map(inicial.etapas.flatMap((e) => e.partes.map((p) => [p.id, p] as const)))
  const etapas: MudancaDeEtapa[] = []
  const partes: MudancaDeParte[] = []
  const divisoes: DivisaoDaEtapa[] = []
  const chavesUsadas = new Set<string>()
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
    const lidas = etapasLidas.get(e.id)?.partes ?? []
    if (!mesmaEstrutura(lidas, e.partes)) {
      divisoes.push({
        etapa_id: e.id,
        lidas: lidas.map((p) => ({ id: p.id, atualizado_em: p.atualizadoEm })),
        partes: e.partes.map((p) => ({
          id: p.nova ? null : p.id,
          executor_id: p.executorId,
          prazo: p.prazo,
          prazo_hora: p.hora,
          palavras: p.palavras,
          arquivo_ids: [...p.arquivoIds],
          parcial_id: p.parcialChave === null ? p.parcialId : null,
          parcial_chave: p.parcialChave,
        })),
      })
      for (const p of e.partes) if (p.parcialChave !== null) chavesUsadas.add(p.parcialChave)
      continue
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
  const parciais = atual.parciaisNovas
    .filter((pc) => chavesUsadas.has(pc.chave))
    .map((pc) => ({
      chave: pc.chave,
      item_id: pc.itemId,
      arquivo_id: pc.arquivoId,
      numero: pc.numero,
      pagina_de: pc.paginaDe,
      pagina_ate: pc.paginaAte,
    }))
  return { etapas, partes, divisoes: { parciais, etapas: divisoes } }
}

export function semMudancas(m: MudancasDaAlocacao): boolean {
  return m.etapas.length === 0 && m.partes.length === 0 && m.divisoes.etapas.length === 0
}
