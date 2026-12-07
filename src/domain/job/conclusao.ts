/**
 * Concluir e desmarcar etapas pela janela do job, com as palavras obrigatórias (T-72, N-40, PRs A e B). docs/05 "Processo"
 * (palavras obrigatórias), "Avanço" e "Janela do job"; docs/03; docs/12 §2 e §5 item 3. Spec gestao/tarefas/T-72.md
 * (R1 a R13, D1 a D5). Protótipo (prototipo/index.html): PREPW l. 564, pwBlock l. 565, podeMarcar l. 571, okTit
 * l. 572, faltaPal l. 573, renderQuick l. 1569-1570, qPartes l. 1573-1574, syncQ l. 1576, qsalva l. 1681.
 *
 * Funções puras, sem banco, sem tela e sem relógio. O que a tela marca e digita fica FORA do estado da alocação
 * (alocacao.ts): `Marcas` (por id da parte) e `PalavrasDigitadas` (por campo), para sobreviver à releitura. Nada vai
 * ao banco antes do "Salvar" (R5); ao salvar, `acoesDeConclusao` diz o que mandar a `salvar_conclusoes`.
 *
 * Em todas as funções, `inicial` é o estado lido do banco (situação das partes e versões) e `atual` é o da tela
 * (executor escolhido, ordem, "o revisor também finaliza").
 *
 * Quem pode (D5): o banco aceita a coordenação em qualquer parte com executor; o limite "externos e as minhas" (R2)
 * é daqui. Sem dinheiro (nada de valor entra nem sai) e sem conta de prazo.
 */

import { finalizacaoSeguinte, type JobParaAndamento } from '../andamento'
import { FUSO_PRIME } from '../diasUteis'
import type { Perfil, TipoPessoa } from '../equipe'
import { ETAPA_REVISAO } from '../executores'
import { arquivosParaContar, conferirPalavrasDaConclusao, etapaDividida, type PalavrasDoArquivo } from '../trabalho'
import {
  type EstadoDaAlocacao,
  type EtapaDaAlocacao,
  type EtapaEditavel,
  estadoInicial,
  estadoParaAndamento,
  type JobDaAlocacao,
  NOTA_REVISOR_FINALIZA,
  type ParteDaAlocacao,
  type ParteEditavel,
  podeEditarAlocacao,
} from './alocacao'
import { type CampoDePalavra, lerPalavras, type PalavrasDigitadas, textoDoCampo } from './meusServicos'

// ---------------------------------------------------------------------------
// Textos

/** R4: texto abaixo das etapas. */
export const TEXTO_DAS_CAIXAS =
  'As caixas são marcadas pelo próprio executor ao concluir em Meus serviços. Você só marca as suas tarefas e as de executores externos.'
export const ROTULO_DA_CAIXA_DA_ETAPA = 'Concluído (todas as partes)'
export const MSG_SALVE_A_DIVISAO = 'Salve a divisão antes de concluir'
export const MSG_PARADO_NAO_CONCLUI = 'Job em stand by: não dá para concluir.'

/** R6: a etapa sem divisão fala em arquivos; a dividida, no número da parte. */
export function mensagemDePalavras(etapaCod: string, parte: number | null): string {
  return parte === null
    ? `Informe as palavras de cada arquivo após ${etapaCod} (obrigatório ao concluir)`
    : `Informe as palavras da parte ${parte} de ${etapaCod} (obrigatório ao concluir)`
}

// ---------------------------------------------------------------------------
// Entradas

export interface ContextoDaConclusao {
  /** Perfil de quem está com a janela aberta. */
  perfil: Perfil | null
  /** Pessoa do login. */
  pessoaId: string | null
  /** Nome e tipo de cada pessoa citada como executor. */
  pessoas: ReadonlyMap<string, { nome: string; tipo: TipoPessoa }>
  /** O job vai continuar parado na hora de concluir: ver `continuaParado`. */
  parado: boolean
  /** job_etapa_partes.concluida_em, por id da parte. */
  concluidasEm: ReadonlyMap<string, string>
}

/**
 * R11: só não se conclui com o job que está em stand by e continua nele. Sair do stand by no mesmo "Salvar" libera;
 * entrar em stand by não impede, porque as conclusões são gravadas antes.
 */
export function continuaParado(gravado: boolean, marcadoNaTela: boolean): boolean {
  return gravado && marcadoNaTela
}

/** O que a pessoa marcou ou desmarcou e ainda não salvou, por id da parte. */
export type Marcas = ReadonlyMap<string, boolean>

// ---------------------------------------------------------------------------
// Quem a coordenação marca (R2) e dica da caixa (R3)

function podeMarcarExecutor(executorId: string | null, contexto: ContextoDaConclusao): boolean {
  if (executorId === null) return false
  return contexto.pessoas.get(executorId)?.tipo === 'EXT' || executorId === contexto.pessoaId
}

const nomeDe = (contexto: ContextoDaConclusao, id: string): string => contexto.pessoas.get(id)?.nome ?? '—'

/** "05/12" no fuso de São Paulo; vazio sem data. */
function diaEMes(instante: string | undefined): string {
  if (!instante) return ''
  const d = new Date(instante)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_PRIME, day: '2-digit', month: '2-digit' }).format(d)
}

function textoDeConcluido(alvo: Alvo, contexto: ContextoDaConclusao): string {
  const executor = alvo.lida?.executorId ?? null
  const dia = diaEMes(contexto.concluidasEm.get(alvo.parte.id))
  return `Concluído${executor ? ` por ${nomeDe(contexto, executor)}` : ''}${dia ? ` em ${dia}` : ''}`
}

function textoDeAberto(executorId: string | null, contexto: ContextoDaConclusao): string {
  if (executorId === null) return 'Sem executor'
  if (contexto.pessoas.get(executorId)?.tipo === 'EXT') return 'Executor externo: marque quando ele entregar'
  if (executorId === contexto.pessoaId) return 'Marque quando você concluir'
  return `Será marcado quando ${nomeDe(contexto, executorId)} concluir em Meus serviços`
}

// ---------------------------------------------------------------------------
// Onde está cada parte

interface Alvo {
  /** Nulo = parte criada nesta janela. */
  lida: ParteDaAlocacao | null
  etapaLida: EtapaDaAlocacao
  etapa: EtapaEditavel
  parte: ParteEditavel
  /** Posição na etapa (1, 2…), como ficará gravada. */
  numero: number
  /** A divisão da etapa mudou na tela e ainda não foi salva (T-71). */
  divisaoPendente: boolean
}

const mesmosArquivos = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x))

/** Partes a mais, a menos, novas ou com outros arquivos ou parcial. Ordem e palavras previstas não contam. */
function mudouADivisao(antes: EtapaEditavel | undefined, depois: EtapaEditavel): boolean {
  if (!antes || antes.partes.length !== depois.partes.length) return true
  return depois.partes.some((p) => {
    const a = antes.partes.find((x) => x.id === p.id)
    return (
      !a ||
      p.nova ||
      p.parcialChave !== null ||
      p.parcialNumero !== a.parcialNumero ||
      !mesmosArquivos(p.arquivoIds, a.arquivoIds)
    )
  })
}

/** Todas as partes da tela, na ordem das etapas e das partes. */
function alvos(inicial: EstadoDaAlocacao, atual: EstadoDaAlocacao): Alvo[] {
  return atual.etapas.flatMap((etapa) => {
    const etapaLida = inicial.base.etapas.find((e) => e.id === etapa.id)
    if (!etapaLida) return []
    const pendente = mudouADivisao(
      inicial.etapas.find((e) => e.id === etapa.id),
      etapa,
    )
    return etapa.partes.map((parte, k) => ({
      lida: parte.nova ? null : (etapaLida.partes.find((p) => p.id === parte.id) ?? null),
      etapaLida,
      etapa,
      parte,
      numero: k + 1,
      divisaoPendente: pendente,
    }))
  })
}

// ---------------------------------------------------------------------------
// Caixa "concluído" (R1 a R3, R9, R11, R12)

export interface CaixaDeConclusao {
  marcada: boolean
  habilitada: boolean
  dica: string
}

/** A caixa da parte sem olhar "o revisor também finaliza". */
function caixaSemRevisor(
  inicial: EstadoDaAlocacao,
  alvo: Alvo,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
): CaixaDeConclusao {
  const concluida = alvo.lida?.concluida ?? false
  if (!alvo.lida || alvo.divisaoPendente) {
    return {
      marcada: concluida,
      habilitada: false,
      dica: concluida ? textoDeConcluido(alvo, contexto) : MSG_SALVE_A_DIVISAO,
    }
  }
  const dele = podeEditarAlocacao(contexto.perfil, inicial.base) && podeMarcarExecutor(alvo.parte.executorId, contexto)
  const parada = contexto.parado && !concluida
  const habilitada = dele && !parada
  const marcada = habilitada ? (marcas.get(alvo.parte.id) ?? concluida) : concluida
  let dica = textoDeAberto(alvo.parte.executorId, contexto)
  if (concluida && marcada) dica = textoDeConcluido(alvo, contexto)
  else if (dele && parada) dica = MSG_PARADO_NAO_CONCLUI
  return { marcada, habilitada, dica }
}

/**
 * R9: partes de FIN que o banco concluirá junto porque, neste "Salvar", uma REV com "o revisor também finaliza" fica
 * com todas as partes concluídas (`concluir_parte`, `finalizacaoSeguinte`). A FIN que já estava concluída e continua
 * marcada fica como está.
 */
function finsPeloRevisor(
  inicial: EstadoDaAlocacao,
  atual: EstadoDaAlocacao,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
): Set<string> {
  const todos = alvos(inicial, atual)
  const marcada = new Map(todos.map((a) => [a.parte.id, caixaSemRevisor(inicial, a, marcas, contexto).marcada]))
  const vista = estadoParaAndamento(atual).etapas
  const fins = new Set<string>()
  for (const rev of atual.etapas) {
    const naVista = vista.find((e) => e.id === rev.id)
    if (!rev.revisorFinaliza || naVista?.etapaCod !== ETAPA_REVISAO) continue
    const daRev = todos.filter((a) => a.etapa.id === rev.id)
    if (!daRev.every((a) => marcada.get(a.parte.id))) continue
    if (!daRev.some((a) => !a.lida?.concluida)) continue
    const fin = finalizacaoSeguinte(vista, naVista)
    if (!fin) continue
    for (const a of todos.filter((x) => x.etapa.id === fin.id)) {
      if (!(a.lida?.concluida && marcada.get(a.parte.id))) fins.add(a.parte.id)
    }
  }
  return fins
}

function caixaDoAlvo(
  inicial: EstadoDaAlocacao,
  alvo: Alvo,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
  fins: ReadonlySet<string>,
): CaixaDeConclusao {
  if (fins.has(alvo.parte.id)) return { marcada: true, habilitada: false, dica: NOTA_REVISOR_FINALIZA }
  return caixaSemRevisor(inicial, alvo, marcas, contexto)
}

/** A caixa de uma parte (na etapa sem divisão, é a caixa da etapa). Nulo se a parte não está na tela. */
export function caixaDaParte(
  inicial: EstadoDaAlocacao,
  atual: EstadoDaAlocacao,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
  parteId: string,
): CaixaDeConclusao | null {
  const alvo = alvos(inicial, atual).find((a) => a.parte.id === parteId)
  if (!alvo) return null
  return caixaDoAlvo(inicial, alvo, marcas, contexto, finsPeloRevisor(inicial, atual, marcas, contexto))
}

/** R1: a caixa da etapa dividida nunca se clica e fica marcada quando todas as partes estão feitas. */
export function caixaDaEtapaDividida(
  inicial: EstadoDaAlocacao,
  atual: EstadoDaAlocacao,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
  etapaId: string,
): CaixaDeConclusao {
  const fins = finsPeloRevisor(inicial, atual, marcas, contexto)
  const partes = alvos(inicial, atual).filter((a) => a.etapa.id === etapaId)
  return {
    marcada: partes.length > 0 && partes.every((a) => caixaDoAlvo(inicial, a, marcas, contexto, fins).marcada),
    habilitada: false,
    dica: ROTULO_DA_CAIXA_DA_ETAPA,
  }
}

/**
 * Contrato com a T-71 C (spec T-72 §6): etapa com alguma parte marcada ou desmarcada e ainda não salva não oferece
 * "Dividir" nem "Parciais" (a divisão trocaria as partes da marca). As outras informações da linha ficam iguais.
 */
export function linhasComMarcas<L extends { id: string; podeDividir: boolean; podeParciais: boolean }>(
  linhas: readonly L[],
  atual: EstadoDaAlocacao,
  marcas: Marcas,
): L[] {
  const pendentes = new Set(atual.etapas.filter((e) => e.partes.some((p) => marcas.has(p.id))).map((e) => e.id))
  return linhas.map((l) => (pendentes.has(l.id) ? { ...l, podeDividir: false, podeParciais: false } : l))
}

/** Trocar o executor de uma parte (ou ela sair da tela) descarta a marca que ainda não foi salva. */
export function marcasDepoisDaEdicao(marcas: Marcas, antes: EstadoDaAlocacao, depois: EstadoDaAlocacao): Marcas {
  const executores = (e: EstadoDaAlocacao) =>
    new Map(e.etapas.flatMap((x) => x.partes.map((p) => [p.id, p.executorId] as const)))
  const de = executores(antes)
  const para = executores(depois)
  return new Map([...marcas].filter(([id]) => para.has(id) && para.get(id) === de.get(id)))
}

/**
 * R5: o job como ficará depois do "Salvar", para o status e a caixa da etapa mudarem na hora. Desmarcar deixa a parte
 * como o banco deixará: sem pausa e, se tem contagem por arquivo, iniciada (D3).
 */
export function andamentoComMarcas(
  inicial: EstadoDaAlocacao,
  atual: EstadoDaAlocacao,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
): JobParaAndamento {
  const fins = finsPeloRevisor(inicial, atual, marcas, contexto)
  const feitas = new Map(
    alvos(inicial, atual).map((a) => [a.parte.id, { alvo: a, caixa: caixaDoAlvo(inicial, a, marcas, contexto, fins) }]),
  )
  const job = estadoParaAndamento(atual)
  return {
    ...job,
    etapas: job.etapas.map((e) => ({
      ...e,
      partes: e.partes.map((p) => {
        const x = feitas.get(p.id)
        if (!x || x.caixa.marcada === p.concluida) return p
        if (x.caixa.marcada) return { ...p, concluida: true, pausada: false }
        const contada = (x.alvo.lida?.arquivosContados ?? 0) > 0
        return { ...p, concluida: false, pausada: false, iniciada: p.iniciada || contada }
      }),
    })),
  }
}

// ---------------------------------------------------------------------------
// Palavras (R6, R7, R8, R13)

const positivo = (n: number | null | undefined): string => (n != null && n > 0 ? String(n) : '')

function camposDoAlvo(inicial: EstadoDaAlocacao, alvo: Alvo, caixa: CaixaDeConclusao): CampoDePalavra[] {
  const lida = alvo.lida
  if (!lida || !alvo.etapaLida.exigePalavras || !caixa.habilitada || !caixa.marcada) return []
  const item = inicial.base.itens.find((i) => i.id === alvo.etapaLida.itemId) ?? { arquivos: [] }
  const arquivos = arquivosParaContar(alvo.etapa, alvo.parte, item)
  if (arquivos.length > 0) {
    return arquivos.map((arquivoId) => {
      const posicao = String(item.arquivos.findIndex((a) => a.id === arquivoId) + 1).padStart(2, '0')
      return {
        chave: `${lida.id}:${arquivoId}`,
        arquivoId,
        posicao,
        rotulo: `Doc. ${posicao}`,
        sugerido: positivo(lida.palavrasPorArquivo?.get(arquivoId)),
      }
    })
  }
  // Um total só. Parte dividida ainda aberta sugere as palavras previstas; a concluída mostra só o que foi gravado.
  const prevista = !lida.concluida && etapaDividida(alvo.etapa) ? positivo(alvo.parte.palavras) : ''
  return [
    {
      chave: `${lida.id}:total`,
      arquivoId: null,
      posicao: null,
      rotulo: 'Palavras *',
      sugerido: positivo(lida.palavrasContadas) || prevista,
    },
  ]
}

/**
 * Campos de palavras da parte: só em etapa que exige palavras, com a caixa marcada e editável (R6; na já concluída,
 * R8). Um por arquivo de `arquivosParaContar`; parcial ou sem arquivo, um total.
 */
export function camposDaConclusao(
  inicial: EstadoDaAlocacao,
  atual: EstadoDaAlocacao,
  marcas: Marcas,
  contexto: ContextoDaConclusao,
  parteId: string,
): CampoDePalavra[] {
  const alvo = alvos(inicial, atual).find((a) => a.parte.id === parteId)
  if (!alvo) return []
  const fins = finsPeloRevisor(inicial, atual, marcas, contexto)
  return camposDoAlvo(inicial, alvo, caixaDoAlvo(inicial, alvo, marcas, contexto, fins))
}

// ---------------------------------------------------------------------------
// O que vai para o banco

export interface AcaoDeConclusao {
  parteId: string
  acao: 'concluir' | 'reabrir' | 'palavras'
  /** A versão da parte na última leitura. */
  atualizadoEm: string
  palavras: number | null
  palavrasArquivos: PalavrasDoArquivo[] | null
}

export type ResultadoDasAcoes =
  | { ok: true; valor: AcaoDeConclusao[] }
  /** `chave` é a do campo a focar. Com um erro, nada é salvo. */
  | { ok: false; erro: string; parteId: string; chave: string }

type PalavrasLidas =
  | { ok: true; palavras: number | null; porArquivo: PalavrasDoArquivo[] | null }
  | { ok: false; erro: string; chave: string }

/** Cada campo inteiro maior que zero; as mesmas conferências do banco (`conferirPalavrasDaConclusao`). */
function lerCampos(alvo: Alvo, campos: readonly CampoDePalavra[], digitado: PalavrasDigitadas): PalavrasLidas {
  const mensagem = mensagemDePalavras(alvo.etapaLida.etapaCod, etapaDividida(alvo.etapa) ? alvo.numero : null)
  const lidos: { campo: CampoDePalavra; palavras: number }[] = []
  for (const campo of campos) {
    const palavras = lerPalavras(textoDoCampo(campo, digitado))
    if (palavras === null) return { ok: false, erro: mensagem, chave: campo.chave }
    lidos.push({ campo, palavras })
  }
  const porArquivo = lidos.flatMap(({ campo, palavras }) =>
    campo.arquivoId ? [{ arquivoId: campo.arquivoId, palavras }] : [],
  )
  const conferidas = conferirPalavrasDaConclusao({
    exigePalavras: true,
    arquivos: porArquivo.map((x) => x.arquivoId),
    palavras: lidos.find((l) => l.campo.arquivoId === null)?.palavras ?? null,
    porArquivo: porArquivo.length > 0 ? porArquivo : null,
  })
  if (!conferidas.ok) return { ok: false, erro: conferidas.erro, chave: campos[0]?.chave ?? '' }
  return { ok: true, palavras: conferidas.valor.palavras, porArquivo: conferidas.valor.porArquivo }
}

/** A contagem lida dos campos é a que já está gravada? */
function igualAoGravado(
  lida: ParteDaAlocacao,
  palavras: number | null,
  porArquivo: readonly PalavrasDoArquivo[] | null,
): boolean {
  if (porArquivo) return porArquivo.every((x) => lida.palavrasPorArquivo?.get(x.arquivoId) === x.palavras)
  return lida.palavrasContadas === palavras
}

/**
 * O que o "Salvar" manda ao banco: o que mudou em relação ao lido. Marca igual à situação gravada, ou em caixa
 * desligada, não gera ação; a FIN que o revisor conclui junto também não (o banco a conclui).
 *
 * Ordem: reaberturas (da última etapa para a primeira), correções de palavras e conclusões (na ordem das etapas e das
 * partes). A correção vem antes da conclusão para que a soma passada às etapas seguintes já use o número corrigido.
 *
 * Conclusão antiga sem contagem, sem nada digitado, não é cobrada; correção pela metade é recusada (R13).
 */
export function acoesDeConclusao(
  inicial: EstadoDaAlocacao,
  atual: EstadoDaAlocacao,
  marcas: Marcas,
  digitado: PalavrasDigitadas,
  contexto: ContextoDaConclusao,
): ResultadoDasAcoes {
  const fins = finsPeloRevisor(inicial, atual, marcas, contexto)
  const reaberturas: AcaoDeConclusao[][] = []
  const correcoes: AcaoDeConclusao[] = []
  const conclusoes: AcaoDeConclusao[] = []
  let etapaDaReabertura: string | null = null

  for (const alvo of alvos(inicial, atual)) {
    const lida = alvo.lida
    if (!lida) continue
    const caixa = caixaDoAlvo(inicial, alvo, marcas, contexto, fins)
    if (!caixa.habilitada) continue
    const acao: AcaoDeConclusao = {
      parteId: lida.id,
      acao: 'reabrir',
      atualizadoEm: lida.atualizadoEm,
      palavras: null,
      palavrasArquivos: null,
    }

    if (!caixa.marcada) {
      if (!lida.concluida) continue
      if (etapaDaReabertura !== alvo.etapa.id) reaberturas.push([])
      etapaDaReabertura = alvo.etapa.id
      reaberturas[reaberturas.length - 1].push(acao)
      continue
    }

    const campos = camposDoAlvo(inicial, alvo, caixa)
    if (lida.concluida) {
      if (campos.every((c) => textoDoCampo(c, digitado).trim() === c.sugerido)) continue
    }
    let palavras: number | null = null
    let palavrasArquivos: PalavrasDoArquivo[] | null = null
    if (campos.length > 0) {
      const r = lerCampos(alvo, campos, digitado)
      if (!r.ok) return { ok: false, erro: r.erro, parteId: lida.id, chave: r.chave }
      palavras = r.palavras
      palavrasArquivos = r.porArquivo
    }
    if (!lida.concluida) conclusoes.push({ ...acao, acao: 'concluir', palavras, palavrasArquivos })
    else if (!igualAoGravado(lida, palavras, palavrasArquivos)) {
      correcoes.push({ ...acao, acao: 'palavras', palavras, palavrasArquivos })
    }
  }

  return { ok: true, valor: [...reaberturas.reverse().flat(), ...correcoes, ...conclusoes] }
}

/** Item de `p_acoes` de `salvar_conclusoes` (exatamente estas chaves). */
export interface AcaoDoEnvio {
  parte_id: string
  acao: AcaoDeConclusao['acao']
  atualizado_em: string
  palavras: number | null
  palavras_arquivos: { arquivo_id: string; palavras: number }[] | null
}

export function acoesParaOEnvio(acoes: readonly AcaoDeConclusao[]): AcaoDoEnvio[] {
  return acoes.map((a) => ({
    parte_id: a.parteId,
    acao: a.acao,
    atualizado_em: a.atualizadoEm,
    palavras: a.palavras,
    palavras_arquivos: a.palavrasArquivos?.map((x) => ({ arquivo_id: x.arquivoId, palavras: x.palavras })) ?? null,
  }))
}

// ---------------------------------------------------------------------------
// A tela entre a marca e a gravação (PR B)

/**
 * Marca ou desmarca a caixa. Voltar à situação gravada esquece a marca: depois de uma releitura, uma marca "igual"
 * guardada desfaria o que outra pessoa tenha feito nesse meio-tempo.
 */
export function comMarca(marcas: Marcas, inicial: EstadoDaAlocacao, parteId: string, valor: boolean): Marcas {
  const lida = parteDoJob(inicial.base, parteId)
  const novas = new Map(marcas)
  if (lida && lida.parte.concluida === valor) novas.delete(parteId)
  else novas.set(parteId, valor)
  return novas
}

/** Depois de reler: ficam só as marcas que ainda pedem alguma coisa. */
export function marcasDepoisDaLeitura(marcas: Marcas, inicial: EstadoDaAlocacao): Marcas {
  return new Map(
    [...marcas].filter(([id, valor]) => {
      const lida = parteDoJob(inicial.base, id)
      return lida !== null && lida.parte.concluida !== valor
    }),
  )
}

/** Os números que iam ser gravados, no formato do que foi digitado: ficam nos campos mesmo sendo sugestão aceita. */
export function digitadoDasAcoes(acoes: readonly AcaoDeConclusao[]): PalavrasDigitadas {
  const digitado: Record<string, string> = {}
  for (const a of acoes) {
    if (a.palavrasArquivos) {
      for (const x of a.palavrasArquivos) digitado[`${a.parteId}:${x.arquivoId}`] = String(x.palavras)
    } else if (a.palavras !== null) digitado[`${a.parteId}:total`] = String(a.palavras)
  }
  return digitado
}

function parteDoJob(job: JobDaAlocacao, parteId: string) {
  for (const etapa of job.etapas) {
    const parte = etapa.partes.find((p) => p.id === parteId)
    if (parte) return { etapa, parte }
  }
  return null
}

// ---------------------------------------------------------------------------
// Outra pessoa mexeu no mesmo serviço (revisão do PR A: o número digitado não se perde em silêncio)

export const MSG_PARTE_ALTERADA =
  'Este serviço foi alterado por outra pessoa. A janela já foi atualizada: confira e salve de novo.'
const MSG_NAO_GRAVADAS = 'As marcações de "concluído" não foram gravadas. Confira e salve de novo.'
const MSG_RESTO_GRAVADO = 'O restante foi gravado.'

export interface QuemConcluiu {
  /** job_etapa_partes.concluida_por, por id da parte, na leitura nova. */
  concluidasPor: ReadonlyMap<string, string>
  /** Contexto da leitura nova (nomes das pessoas, quem sou eu). */
  contexto: ContextoDaConclusao
}

const milhar = (n: number) => n.toLocaleString('pt-BR')

/** "TRD" ou "TRD, parte 2". */
function nomeDoServico(job: JobDaAlocacao, parteId: string): string {
  const x = parteDoJob(job, parteId)
  if (!x) return 'Serviço'
  return etapaDividida(x.etapa) ? `${x.etapa.etapaCod}, parte ${x.parte.numero}` : x.etapa.etapaCod
}

function porQuem(quem: QuemConcluiu, parteId: string): string {
  const id = quem.concluidasPor.get(parteId)
  const nome = id && id !== quem.contexto.pessoaId ? quem.contexto.pessoas.get(id)?.nome : undefined
  return nome ?? 'outra pessoa'
}

/** O gravado difere do que ia ser gravado? */
function numeroDiferente(acao: AcaoDeConclusao, gravada: ParteDaAlocacao): boolean {
  if (acao.palavras === null) return false
  if (acao.palavrasArquivos) {
    return acao.palavrasArquivos.some((x) => gravada.palavrasPorArquivo?.get(x.arquivoId) !== x.palavras)
  }
  return gravada.palavrasContadas !== acao.palavras
}

/** O que a pessoa informou e onde isso ficou. Vazio quando não há número a perder. */
function destinoDoNumero(
  nova: JobDaAlocacao,
  acao: AcaoDeConclusao,
  gravada: ParteDaAlocacao,
  quem: QuemConcluiu,
): string {
  if (!numeroDiferente(acao, gravada)) return ''
  const inicial = estadoInicial(nova)
  const editavel = camposDaConclusao(inicial, inicial, new Map(), quem.contexto, acao.parteId).length > 0
  const informado = `Você informou ${milhar(acao.palavras ?? 0)} palavras`
  return editavel
    ? ` ${informado}: o seu número continua no campo. Salve de novo para trocar o gravado, ou feche a janela para mantê-lo.`
    : ` ${informado}, que não foram gravadas.`
}

function jaConcluida(nova: JobDaAlocacao, acao: AcaoDeConclusao, gravada: ParteDaAlocacao, quem: QuemConcluiu): string {
  const total = gravada.palavrasContadas
  const com = total !== null && total > 0 ? `, com ${milhar(total)} palavras` : ''
  const inicio = `${nomeDoServico(nova, acao.parteId)}: já foi concluído por ${porQuem(quem, acao.parteId)}${com}.`
  return `${inicio}${destinoDoNumero(nova, acao, gravada, quem)}`
}

function mesmaContagem(a: ParteDaAlocacao, b: ParteDaAlocacao): boolean {
  const x = a.palavrasPorArquivo ?? new Map<string, number>()
  const y = b.palavrasPorArquivo ?? new Map<string, number>()
  return a.palavrasContadas === b.palavrasContadas && x.size === y.size && [...x].every(([k, v]) => y.get(k) === v)
}

/** O que mudou na parte desta ação entre o que a pessoa via e o que está gravado; nulo = nada que importe. */
function mudouPorOutra(
  naTela: EstadoDaAlocacao,
  nova: JobDaAlocacao,
  acao: AcaoDeConclusao,
  quem: QuemConcluiu,
): string | null {
  const antes = parteDoJob(naTela.base, acao.parteId)
  const depois = parteDoJob(nova, acao.parteId)
  const escolhida = naTela.etapas.flatMap((e) => e.partes).find((p) => p.id === acao.parteId)
  const servico = nomeDoServico(naTela.base, acao.parteId)
  if (!antes || !depois || depois.etapa.removida || !escolhida) {
    return `${servico}: outra pessoa mudou a divisão ou removeu a etapa.`
  }
  if (antes.parte.concluida !== depois.parte.concluida) {
    return depois.parte.concluida
      ? jaConcluida(nova, acao, depois.parte, quem)
      : `${servico}: já foi desmarcado por outra pessoa.`
  }
  if (!mesmaContagem(antes.parte, depois.parte)) {
    const total = depois.parte.palavrasContadas
    const agora = total !== null ? ` (agora ${milhar(total)})` : ''
    return `${servico}: outra pessoa alterou as palavras${agora}.${destinoDoNumero(nova, acao, depois.parte, quem)}`
  }
  if (depois.parte.executorId !== escolhida.executorId) return `${servico}: outra pessoa trocou o executor.`
  return null
}

export type ConferenciaDoEnvio = { ok: true; acoes: AcaoDeConclusao[] } | { ok: false; aviso: string }

/**
 * Antes de mandar um lote: se outra pessoa mexeu em alguma das partes, nada é mandado e a pessoa é avisada; se não, as
 * mesmas ações seguem com a versão lida agora (a própria janela pode tê-la mudado ao salvar a alocação ou o stand by).
 * `naTela` = o que estava na janela quando a pessoa clicou em Salvar.
 */
export function conferirAntesDeEnviar(
  naTela: EstadoDaAlocacao,
  nova: JobDaAlocacao,
  acoes: readonly AcaoDeConclusao[],
  quem: QuemConcluiu,
): ConferenciaDoEnvio {
  const avisos = acoes.map((a) => mudouPorOutra(naTela, nova, a, quem)).filter((x): x is string => x !== null)
  if (avisos.length > 0) return { ok: false, aviso: [...avisos, MSG_NAO_GRAVADAS].join(' ') }
  return {
    ok: true,
    acoes: acoes.map((a) => ({
      ...a,
      atualizadoEm: parteDoJob(nova, a.parteId)?.parte.atualizadoEm ?? a.atualizadoEm,
    })),
  }
}

/**
 * O banco ignora "concluir" em parte que outra pessoa acabou de concluir e grava o resto (`salvar_conclusoes`). Quando
 * a contagem devolvida é menor que a pedida, este é o aviso; nulo = tudo foi gravado.
 */
export function avisoDeJaConcluidas(
  acoes: readonly AcaoDeConclusao[],
  concluidas: number,
  nova: JobDaAlocacao,
  quem: QuemConcluiu,
): string | null {
  const pedidas = acoes.filter((a) => a.acao === 'concluir')
  if (concluidas >= pedidas.length) return null
  const avisos = pedidas.flatMap((a) => {
    const gravada = parteDoJob(nova, a.parteId)?.parte
    const por = quem.concluidasPor.get(a.parteId)
    if (!gravada || por === undefined) return []
    // As que este Salvar concluiu estão no meu nome e com o meu número; o resto veio de outro lugar.
    const deOutra = por !== quem.contexto.pessoaId || numeroDiferente(a, gravada)
    return deOutra ? [jaConcluida(nova, a, gravada, quem)] : []
  })
  const texto = avisos.length > 0 ? avisos : ['Um dos serviços já estava concluído. Confira antes de fechar.']
  return [...texto, MSG_RESTO_GRAVADO].join(' ')
}
