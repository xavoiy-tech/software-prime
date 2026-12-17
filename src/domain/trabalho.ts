/**
 * Trabalho de cada parte (T-78, N-46): quem pode iniciar, pausar, retomar, passar na frente, tirar prioridade e
 * concluir; quais arquivos pedem palavras ao concluir; o que acontece depois da conclusão (partes que faltam, FIN
 * do revisor, próximas etapas) e a divisão "um por arquivo" ao iniciar um documento.
 *
 * Fontes: docs/05 "Processo", "Avanço das etapas", "Palavras obrigatórias" e "Aba Executores"; docs/03 (o executor
 * só marca as próprias tarefas); docs/14 §3.2 e §3.3; spec gestao/tarefas/T-78.md (R1 a R17, D4 a D6). Protótipo:
 * `iniciar` l. 1801, `uSet` l. 1786-1789, `doConcluir` l. 559-563, `concluir`/`concluirW` l. 1802-1803, `PREPW`
 * l. 564, `palArqsDe` l. 570, `propagaPal` l. 574, `lrow` l. 737, `dis` l. 529.
 *
 * Regras espelhadas no banco (D6; mudar uma exige mudar a outra, migração 20261207100000_trabalho_executor.sql):
 * - `acoesDaParte`              ↔ as conferências de iniciar_parte, pausar_parte, retomar_parte, priorizar_parte,
 *                                  tirar_prioridade e concluir_parte;
 * - `arquivosParaContar`        ↔ arquivos_para_contar;
 * - `conferirPalavrasDaConclusao` ↔ o passo 1 de concluir_parte;
 * - `proximasDepoisDeConcluir`  ↔ os passos 4 e 5 de concluir_parte (fin_do_revisor e "faltam"/"pronto").
 *
 * Diferenças deliberadas em relação ao protótipo (R17): o banco autoriza cada ação (o protótipo só escondia o
 * botão, bug 9); pausa só em parte iniciada; ao dividir para iniciar, todas as partes novas mantêm a prioridade.
 * T-119: o executor também pausa a própria parte (no protótipo só a coordenação pausava; migração
 * 20261207200000_executor_pausa_a_propria_parte.sql).
 *
 * Puro: sem Supabase, sem relógio. Nenhum valor em dinheiro entra ou sai. Nada da entrada é alterado. As siglas
 * REV, TRD e FIN são as mesmas que `finalizacaoSeguinte` (andamento.ts) já lê; nenhuma outra sigla é fixa aqui.
 */

import { etapaConcluida, etapasAtuais, finalizacaoSeguinte } from './andamento'
import type { Perfil } from './equipe'
import { correcaoSemPalavras, type EtapaDaFila, type ItemDaFila, type JobParaFila, type ParteDaFila } from './fila'
import { dividirUmPorArquivo, type ParteDaEtapa, type Resultado } from './partes'

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor })
const erro = (mensagem: string): Resultado<never> => ({ ok: false, erro: mensagem })

// ---------------------------------------------------------------------------
// Quem pode: o executor inicia, pausa, retoma e conclui a própria parte (docs/03; T-35, 1ª rodada, item 19);
// prioridade, desmarcar, salvar conclusões e pedir ou desfazer correção são só da coordenação. Devolver a
// conferência da editoração para a EDT é da coordenação e do executor dono (T-81).

/** As funções do banco desta tarefa, com o nome que têm lá. */
export const FUNCOES_DO_TRABALHO = [
  'iniciar_parte',
  'pausar_parte',
  'retomar_parte',
  'priorizar_parte',
  'tirar_prioridade',
  'concluir_parte',
  'reabrir_parte',
  'desfazer_conclusao',
  'salvar_conclusoes',
  'pedir_correcao_ao_tradutor',
  'desfazer_correcao',
  'devolver_para_edt',
  'minhas_tarefas',
  'meu_historico',
] as const

export type FuncaoDoTrabalho = (typeof FUNCOES_DO_TRABALHO)[number]

const COORDENACAO_E_EXECUTOR: readonly Perfil[] = ['coordenacao', 'executor']
const SO_COORDENACAO: readonly Perfil[] = ['coordenacao']
const TODOS: readonly Perfil[] = ['coordenacao', 'comercial', 'financeiro', 'executor']

/**
 * Quem passa da conferência de perfil em cada função (Plano §5). Depois dela o banco ainda confere se a parte é da
 * pessoa (executor) e o estado. O teste de permissão contra o banco (scripts/rls/casos/funcoes.mjs) lê esta tabela.
 */
export const PERFIS_DO_TRABALHO: Readonly<Record<FuncaoDoTrabalho, readonly Perfil[]>> = {
  iniciar_parte: COORDENACAO_E_EXECUTOR,
  retomar_parte: COORDENACAO_E_EXECUTOR,
  concluir_parte: COORDENACAO_E_EXECUTOR,
  pausar_parte: COORDENACAO_E_EXECUTOR,
  priorizar_parte: SO_COORDENACAO,
  tirar_prioridade: SO_COORDENACAO,
  // T-72: desmarcar e gravar as conclusões da janela do job (job/conclusao.ts).
  reabrir_parte: SO_COORDENACAO,
  // T-181: desfazer a conclusão por engano (job/desfazerConclusao.ts): o executor a própria, nos segundos de Configurações;
  // a coordenação, qualquer uma.
  desfazer_conclusao: COORDENACAO_E_EXECUTOR,
  salvar_conclusoes: SO_COORDENACAO,
  // T-76: pedir e desfazer correção na janela do job (job/correcao.ts).
  pedir_correcao_ao_tradutor: SO_COORDENACAO,
  desfazer_correcao: SO_COORDENACAO,
  // T-81: quem confere a editoração e encontra erros (job/correcao.ts, podeDevolverParaEdt).
  devolver_para_edt: COORDENACAO_E_EXECUTOR,
  minhas_tarefas: TODOS,
  meu_historico: TODOS,
}

export interface ContextoDaAcao {
  /** Pessoa do login (nulo = sem pessoa atual: login desativado ou visitante). */
  pessoaId: string | null
  /** Perfil do login (nulo = sem acesso). */
  perfil: Perfil | null
  jobLiberado: boolean
  jobCancelado: boolean
  emStandBy: boolean
  /** Etapa removida ou desfeita. */
  etapaRemovida: boolean
}

export interface AcoesDaParte {
  iniciar: boolean
  pausar: boolean
  retomar: boolean
  priorizar: boolean
  tirarPrioridade: boolean
  concluir: boolean
}

export type ParteParaAcoes = Pick<ParteDaFila, 'executorId' | 'iniciada' | 'pausada' | 'concluida' | 'priorizadaEm'>

const NENHUMA: AcoesDaParte = {
  iniciar: false,
  pausar: false,
  retomar: false,
  priorizar: false,
  tirarPrioridade: false,
  concluir: false,
}

/**
 * Botões que a tela mostra para a parte (espelho das recusas do banco, Plano §3.2 e §5). Ação repetida (já iniciada,
 * já pausada, já priorizada…) aparece como falsa: o banco a aceita sem gravar nada, mas a tela não oferece o botão.
 * - iniciar, retomar e concluir: o executor só na própria parte; a coordenação em qualquer parte com executor;
 *   nunca com o job em stand by. Iniciar: parte não iniciada. Retomar: parte pausada. Concluir: o executor só a
 *   parte iniciada e não pausada (a coordenação conclui direto, também a pausada).
 * - pausar (parte iniciada e não pausada): o executor só na própria parte e fora de stand by; a coordenação em
 *   qualquer parte, também com o job em stand by.
 * - passar na frente (parte com executor, sem prioridade) e tirar prioridade: só a coordenação, também com o job
 *   em stand by.
 * - nada em parte concluída, de etapa removida, de job liberado ou cancelado, nem sem pessoa atual.
 */
export function acoesDaParte(parte: ParteParaAcoes, contexto: ContextoDaAcao): AcoesDaParte {
  const coordenacao = contexto.perfil === 'coordenacao'
  const executor = contexto.perfil === 'executor'
  if (
    contexto.pessoaId === null ||
    (!coordenacao && !executor) ||
    contexto.jobLiberado ||
    contexto.jobCancelado ||
    contexto.etapaRemovida ||
    parte.concluida
  ) {
    return { ...NENHUMA }
  }
  const comExecutor = parte.executorId !== null
  const dono = executor && comExecutor && parte.executorId === contexto.pessoaId
  const quem = coordenacao ? comExecutor : dono
  const andando = !contexto.emStandBy
  return {
    iniciar: quem && andando && !parte.iniciada,
    pausar: (coordenacao || (dono && andando)) && parte.iniciada && !parte.pausada,
    retomar: quem && andando && parte.iniciada && parte.pausada,
    priorizar: coordenacao && comExecutor && parte.priorizadaEm === null,
    tirarPrioridade: coordenacao && parte.priorizadaEm !== null,
    concluir: quem && andando && (coordenacao || (parte.iniciada && !parte.pausada)),
  }
}

// ---------------------------------------------------------------------------
// R7: palavras ao concluir

/** Só o que decide a divisão e os arquivos de uma parte (a fila e a janela do job passam as suas). */
type PartesDaEtapa = { partes: readonly ArquivosDaParte[] }
type ArquivosDaParte = { arquivoIds: readonly string[]; parcialNumero: ParteDaFila['parcialNumero'] }

/** Etapa dividida = qualquer coisa diferente de "1 parte, sem arquivos, sem parcial" (docs/14 §6, fila.ts). */
export function etapaDividida(etapa: PartesDaEtapa): boolean {
  return !(
    etapa.partes.length === 1 &&
    etapa.partes[0].arquivoIds.length === 0 &&
    etapa.partes[0].parcialNumero === null
  )
}

/**
 * Arquivos que pedem um valor de palavras ao concluir a parte (`concluir` l. 1802), na ordem do item:
 * - parte de parcial: nenhum (um total só), mesmo com `arquivoIds` vindo da parcial;
 * - parte com arquivos: esses arquivos;
 * - parte única da etapa sem divisão: todos os arquivos do item;
 * - parte sem arquivos de etapa dividida, ou item sem arquivos: nenhum (um total só; protótipo "parte N").
 * Espelho: arquivos_para_contar (banco).
 */
export function arquivosParaContar(
  etapa: PartesDaEtapa,
  parte: ArquivosDaParte,
  item: { arquivos: readonly { id: string }[] },
): string[] {
  if (parte.parcialNumero !== null) return []
  if (parte.arquivoIds.length > 0) {
    const da = new Set(parte.arquivoIds)
    return item.arquivos.filter((a) => da.has(a.id)).map((a) => a.id)
  }
  if (etapaDividida(etapa)) return []
  return item.arquivos.map((a) => a.id)
}

export interface PalavrasDoArquivo {
  arquivoId: string
  palavras: number
}

export interface EntradaPalavras {
  /** tipos_etapa.exige_palavras da etapa. */
  exigePalavras: boolean
  /** De `arquivosParaContar`. */
  arquivos: readonly string[]
  /** Total digitado (nulo = não informado). */
  palavras: number | null
  /** Um valor por arquivo (nulo ou vazio = não informado). */
  porArquivo: readonly PalavrasDoArquivo[] | null
}

export interface PalavrasDaConclusao {
  /** O que vai em `p_palavras`. */
  palavras: number | null
  /** O que vai em `p_palavras_arquivos` (na ordem do item). */
  porArquivo: PalavrasDoArquivo[] | null
}

export const MSG_PALAVRAS_POR_ARQUIVO = 'Informe as palavras de cada arquivo (maior que zero).'
export const MSG_ARQUIVOS_DA_PARTE = 'As palavras precisam ser de cada arquivo da parte, uma vez cada.'
export const MSG_TOTAL_DIFERENTE = 'O total de palavras não confere com a soma dos arquivos.'
export const MSG_SO_TOTAL = 'Esta parte recebe só o total de palavras.'
export const MSG_TOTAL_OBRIGATORIO = 'Informe as palavras (maior que zero).'
export const MSG_SEM_POR_ARQUIVO = 'Esta etapa não recebe palavras por arquivo.'
export const MSG_TOTAL_POSITIVO = 'As palavras precisam ser um número inteiro maior que zero.'

const inteiroPositivo = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0

/**
 * Confere as palavras antes de concluir (R7; `concluirW` l. 1803: cada valor inteiro e maior que zero) com as mesmas
 * recusas do banco, e devolve o que a tela manda. Etapa que exige palavras: com arquivos a contar, exatamente um
 * valor por arquivo (o total, se vier, precisa ser a soma); sem arquivos, o total. Etapa que não exige: só o total,
 * opcional. Espelho: o passo 1 de concluir_parte.
 */
export function conferirPalavrasDaConclusao(e: EntradaPalavras): Resultado<PalavrasDaConclusao> {
  const porArquivo = e.porArquivo && e.porArquivo.length > 0 ? e.porArquivo : null
  if (!e.exigePalavras) {
    if (porArquivo) return erro(MSG_SEM_POR_ARQUIVO)
    if (e.palavras !== null && !inteiroPositivo(e.palavras)) return erro(MSG_TOTAL_POSITIVO)
    return ok({ palavras: e.palavras, porArquivo: null })
  }
  if (e.arquivos.length === 0) {
    if (porArquivo) return erro(MSG_SO_TOTAL)
    if (!inteiroPositivo(e.palavras)) return erro(MSG_TOTAL_OBRIGATORIO)
    return ok({ palavras: e.palavras, porArquivo: null })
  }
  if (!porArquivo) return erro(MSG_PALAVRAS_POR_ARQUIVO)
  if (porArquivo.some((x) => !inteiroPositivo(x.palavras))) return erro(MSG_PALAVRAS_POR_ARQUIVO)
  const ids = porArquivo.map((x) => x.arquivoId)
  const esperados = new Set(e.arquivos)
  if (new Set(ids).size !== ids.length || ids.length !== esperados.size || ids.some((id) => !esperados.has(id))) {
    return erro(MSG_ARQUIVOS_DA_PARTE)
  }
  const total = porArquivo.reduce((s, x) => s + x.palavras, 0)
  if (e.palavras !== null && e.palavras !== total) return erro(MSG_TOTAL_DIFERENTE)
  const porId = new Map(porArquivo.map((x) => [x.arquivoId, x.palavras]))
  return ok({
    palavras: total,
    porArquivo: e.arquivos.map((arquivoId) => ({ arquivoId, palavras: porId.get(arquivoId) as number })),
  })
}

// ---------------------------------------------------------------------------
// R9, R10: o que acontece depois de concluir

export interface DepoisDeConcluir {
  /** Partes ainda abertas na etapa da parte concluída. */
  faltamPartes: number
  /** A FIN seguinte foi concluída junto (revisor finaliza). */
  finConcluida: boolean
  /** Nenhuma parte aberta em etapa não removida do job. */
  pronto: boolean
  /** Ids das etapas atuais depois da conclusão (vazio se faltam partes ou se o job ficou pronto): `p_proximas`. */
  proximas: string[]
}

function etapasVivasOrdenadas<E extends Pick<EtapaDaFila, 'removida' | 'ordem'>>(job: { etapas: readonly E[] }): E[] {
  return job.etapas
    .filter((e) => !e.removida)
    .map((e, pos) => ({ e, pos }))
    .sort((a, b) => a.e.ordem - b.e.ordem || a.pos - b.pos)
    .map((x) => x.e)
}

const concluirPartes = (etapa: EtapaDaFila, ids: ReadonlySet<string> | null): EtapaDaFila => ({
  ...etapa,
  partes: etapa.partes.map((p) => (ids === null || ids.has(p.id) ? { ...p, concluida: true, pausada: false } : p)),
})

/**
 * Aplica a conclusão numa cópia (`doConcluir` l. 559-561): conclui a parte; se a etapa fica concluída e é uma REV
 * com `revisorFinaliza`, conclui também a FIN seguinte do mesmo item e destino (`finalizacaoSeguinte`). Devolve as
 * partes que faltam na etapa, se a FIN foi concluída, se o job ficou pronto e as etapas atuais (`etapasAtuais`),
 * que a tela manda ao banco em `p_proximas`. Etapa removida é ignorada. Parte inexistente: erro.
 */
export function proximasDepoisDeConcluir(job: Pick<JobParaFila, 'etapas'>, parteId: string): DepoisDeConcluir {
  const ordenadas = etapasVivasOrdenadas(job)
  const etapa = ordenadas.find((e) => e.partes.some((p) => p.id === parteId))
  if (!etapa) throw new Error('Parte não encontrada.')

  let depois = ordenadas.map((e) => (e.id === etapa.id ? concluirPartes(e, new Set([parteId])) : e))
  const etapaDepois = depois.find((e) => e.id === etapa.id) as EtapaDaFila
  let finConcluida = false
  if (etapaConcluida(etapaDepois) && etapaDepois.etapaCod === 'REV' && etapaDepois.revisorFinaliza) {
    const fin = finalizacaoSeguinte(depois, etapaDepois)
    if (fin?.partes.some((p) => !p.concluida)) {
      finConcluida = true
      depois = depois.map((e) => (e.id === fin.id ? concluirPartes(e, null) : e))
    }
  }
  const faltamPartes = etapaDepois.partes.filter((p) => !p.concluida).length
  const pronto = depois.every((e) => e.partes.every((p) => p.concluida))
  const proximas = faltamPartes > 0 || pronto ? [] : etapasAtuais(depois).map((e) => e.id)
  return { faltamPartes, finConcluida, pronto, proximas }
}

// ---------------------------------------------------------------------------
// R2, D4: divisão "um por arquivo" ao iniciar um documento

/** Palavras informadas por arquivo, por parte (de `parte_arquivo_palavras`; ver `palavrasPorParte`). */
export type PalavrasPorParte = ReadonlyMap<string, ReadonlyMap<string, number>>

/** O que `palavrasDaPreparacao` lê de cada etapa (a fila e a janela do job, T-71, passam as suas). */
export type EtapaParaPreparacao = Pick<EtapaDaFila, 'id' | 'itemId' | 'etapaCod' | 'ordem' | 'removida'> & {
  partes: readonly { id: string }[]
}

/**
 * `palArqsDe` (l. 570): as palavras por arquivo da preparação anterior. Andando para trás a partir da etapa, a
 * primeira etapa do mesmo item que exige palavras e já tem contagem: a da parte única (etapa sem divisão) ou a de
 * todas as partes juntas, se todas têm. Etapa removida é ignorada. Sem contagem: mapa vazio.
 */
export function palavrasDaPreparacao(
  job: { etapas: readonly EtapaParaPreparacao[] },
  palavrasPorParte: PalavrasPorParte,
  etapaId: string,
  exigePalavras: (etapaCod: string) => boolean,
): Map<string, number> {
  const ordenadas = etapasVivasOrdenadas(job)
  const i = ordenadas.findIndex((e) => e.id === etapaId)
  if (i < 0) return new Map()
  const alvo = ordenadas[i]
  for (let k = i - 1; k >= 0; k--) {
    const y = ordenadas[k]
    if (y.itemId !== alvo.itemId || !exigePalavras(y.etapaCod)) continue
    const contagens = y.partes.map((p) => palavrasPorParte.get(p.id))
    if (contagens.length > 0 && contagens.every((c) => c !== undefined && c.size > 0)) {
      const m = new Map<string, number>()
      for (const c of contagens) for (const [arq, pal] of c as ReadonlyMap<string, number>) m.set(arq, pal)
      return m
    }
  }
  return new Map()
}

export interface ArquivoDaDivisao {
  arquivoId: string
  palavras: number | null
}

export const MSG_JA_DIVIDIDA = 'Esta etapa já foi dividida ou iniciada: atualize a lista.'

/**
 * O que a tela manda em `p_divisao` ao iniciar um documento de uma etapa ainda não dividida (`iniciar` l. 1801 com
 * `dividir(p,x,'um')`): uma entrada por arquivo, na ordem do item, com as palavras da preparação ou, sem ela, as do
 * arquivo (`dividirUmPorArquivo`, partes.ts). Recusa etapa já dividida, de parcial, iniciada ou concluída, item com
 * menos de 2 arquivos e arquivo fora da divisão.
 */
export function divisaoParaIniciar(
  job: Pick<JobParaFila, 'etapas'>,
  item: Pick<ItemDaFila, 'arquivos'>,
  parteId: string,
  arquivoId: string,
  palavrasDaPreparacaoDoItem: ReadonlyMap<string, number>,
): Resultado<ArquivoDaDivisao[]> {
  const etapa = job.etapas.find((e) => e.partes.some((p) => p.id === parteId))
  if (!etapa || etapa.removida) return erro('Parte não encontrada.')
  const parte = etapa.partes[0]
  if (etapaDividida(etapa) || parte.iniciada || parte.concluida) return erro(MSG_JA_DIVIDIDA)
  if (item.arquivos.length < 2) return erro('Este serviço não tem arquivos para dividir.')
  const base: ParteDaEtapa = {
    id: parte.id,
    arquivoIds: [],
    parcialNumero: null,
    executorId: parte.executorId,
    prazo: parte.prazo,
    hora: parte.hora,
    palavras: parte.palavras,
    iniciada: false,
    pausada: false,
    concluida: false,
  }
  const r = dividirUmPorArquivo([base], item.arquivos, palavrasDaPreparacaoDoItem)
  if (!r.ok) return r
  // T-76 R6: dividir uma correção sem palavras não traz as palavras dos documentos.
  const zerada = correcaoSemPalavras(etapa, parte)
  const lista = r.valor.map((p) => ({ arquivoId: p.arquivoIds[0], palavras: zerada ? 0 : p.palavras }))
  if (!lista.some((x) => x.arquivoId === arquivoId)) return erro('O arquivo escolhido não está na divisão.')
  return ok(lista)
}
