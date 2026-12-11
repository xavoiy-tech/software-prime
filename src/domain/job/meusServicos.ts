/**
 * "Meus serviços" (T-79, N-47): o que a tela do executor mostra, montado a partir de `minhas_tarefas` e
 * `meu_historico`. docs/05 "Avanço das etapas", "Palavras obrigatórias" e "Aba Executores"; docs/11 (stand by não
 * mostra atraso). Protótipo: `vExec` l. 721-741, `execHist` l. 712-719, `jobResumo`/`resumoForm` l. 929-938,
 * `iniciar`/`concluir` l. 1801-1803, `doConcluir` l. 559-563, `prazoTxt` l. 612, `parX` l. 280.
 *
 * Nenhuma regra é recalculada aqui: fila, carga e histórico vêm de fila.ts; botões, palavras e divisão de
 * trabalho.ts; status do job de andamento.ts; blocos do resumo de resumo.ts. Este arquivo só escreve os textos e
 * monta os argumentos das funções do banco. Nenhum valor em dinheiro nem moeda entra ou sai.
 *
 * Puro: sem Supabase e sem relógio (a data de hoje vem por parâmetro).
 */

import { paginasUsadas } from '../arquivos'
import type { DataISO } from '../diasUteis'
import { dataDeInstante } from '../diasUteis'
import type { Perfil } from '../equipe'
import {
  agruparHistorico,
  cargaDoExecutor,
  type FaixaDeCarga,
  filaDoExecutor,
  historicoDoExecutor,
  horaCurta,
  type JobParaFila,
  type LinhaDaFila,
  rotuloDoDia,
  type SituacaoDaLinha,
  textoDaRodada,
  textoDoMotivo,
} from '../fila'
import { formatarData } from '../formato'
import { identificacaoPedido } from '../numeracao'
import {
  type CatalogoIdiomas,
  type Formatacao,
  NOME_DA_FORMATACAO,
  nomeDoIdioma,
  rotuloBaseDoServico,
  type Servico,
  usaSoOrigem,
} from '../orcamento/item'
import type { Resultado } from '../partes'
import { diasAte } from '../prazo-rotulo'
import {
  acoesDaParte,
  arquivosParaContar,
  conferirPalavrasDaConclusao,
  divisaoParaIniciar,
  MSG_TOTAL_OBRIGATORIO,
  palavrasDaPreparacao,
  proximasDepoisDeConcluir,
} from '../trabalho'
import {
  BOTAO_DEVOLVER_PARA_EDT,
  CONFIRMAR_DEVOLVER_PARA_EDT,
  DICA_DEVOLVER_PARA_EDT,
  mensagemDeDevolvido,
  PRAZO_PARA_CONFIRMAR_MS,
  podeDevolverParaEdt,
} from './correcao'
import {
  arquivosDaPessoaNoItem,
  type ItemDaResposta,
  itemDeOndeVemOsArquivos,
  itensDaPessoa,
  type JobDaResposta,
  jobsDasMinhasTarefas,
  palavrasPorParte,
  type RespostaHistorico,
  type RespostaMinhasTarefas,
  type TipoEtapaDaResposta,
} from './minhasTarefas'
import { type BlocoDoResumo, blocosDoResumo, type ItemDoResumo, mostraFaixaDoDocumentoFinal } from './resumo'

const ok = <T>(valor: T): Resultado<T> => ({ ok: true, valor })
const erro = (mensagem: string): Resultado<never> => ({ ok: false, erro: mensagem })

// ---------------------------------------------------------------------------
// Quem tem a tela (R1) e textos fixos

export const TITULO_MEUS_SERVICOS = 'Meus serviços'

/** Único lugar que decide quem tem a tela (hoje só o perfil executor; tradutor de fora é a pergunta 2 da T-35). */
export function temMeusServicos(pessoa: { perfil: Perfil } | null | undefined): boolean {
  return pessoa?.perfil === 'executor'
}

/** Avisos que levam à lista (`avAbre` l. 1674): disponível, prioridade e pausa, só para quem tem a tela. */
export function avisoLevaAosServicos(tipo: string, pessoa: { perfil: Perfil } | null | undefined): boolean {
  return temMeusServicos(pessoa) && ['disp', 'prio', 'pausa'].includes(tipo)
}

export const ROTULO_DA_SITUACAO: Readonly<Record<Exclude<SituacaoDaLinha, 'aguardando'>, string>> = {
  em_andamento: 'Em andamento',
  disponivel: 'Disponível',
  pausado: 'Pausado',
}

export const MSG_SAIU_DA_LISTA = 'Este serviço não está mais na sua lista.'
export const MSG_SERVICO_MUDOU = 'Este serviço mudou. Feche e confira a lista.'
/** A mesma de `MSG_SAIU_DA_LISTA`, para a coordenação olhando a lista de outra pessoa (T-82). */
export const MSG_SAIU_DA_LISTA_DE_OUTRA = 'Este serviço não está mais na lista.'

/** `propria` = quem olha é a dona da lista. As demais mensagens passam como vieram. */
export const mensagemParaQuemOlha = (mensagem: string, propria: boolean): string =>
  !propria && mensagem === MSG_SAIU_DA_LISTA ? MSG_SAIU_DA_LISTA_DE_OUTRA : mensagem

/** Etapa cujo botão de concluir tem texto próprio (`lrow` l. 737). */
const ETAPA_DE_CONFERENCIA = 'CONF EDT'

const numero = (n: number): string => n.toLocaleString('pt-BR')
const ou = (n: number | null): string => (n !== null && n > 0 ? numero(n) : '—')

// ---------------------------------------------------------------------------
// Indicadores (R2)

export interface Indicador {
  titulo: string
  valor: string
  nota: string | null
}

/**
 * Se os números de hoje, amanhã e da semana aparecem (`vExec` l. 738: Preparador não vê). A marca vem da função da
 * pessoa no banco (`funcoes.ve_indicadores_de_carga`). `undefined` = ainda não lida (esconde, para não aparecer e
 * sumir); `null` = pessoa sem função (vê).
 */
export function mostraIndicadores(marcaDaFuncao: boolean | null | undefined): boolean {
  return marcaDaFuncao === true || marcaDaFuncao === null
}

/** "1.200 palavras"; só tarefas: "2 tarefa(s)"; com os dois, as tarefas vão embaixo (`vExec` l. 730). */
export function textoDaFaixa(faixa: FaixaDeCarga): { valor: string; nota: string | null } {
  const { palavras, tarefas } = faixa
  return {
    valor: palavras > 0 || tarefas === 0 ? `${numero(palavras)} palavras` : `${numero(tarefas)} tarefa(s)`,
    nota: palavras > 0 && tarefas > 0 ? `+ ${numero(tarefas)} tarefa(s) sem palavras` : null,
  }
}

// ---------------------------------------------------------------------------
// Prazo da linha (R5)

export interface PrazoDoExecutor {
  /** "05/12/2026 18:00" ou "sem prazo definido". */
  data: string
  /** "hoje", "amanhã", "em 5d", "2d atrasado", "stand by" ou vazio. */
  complemento: string
  atrasado: boolean
  standBy: boolean
}

/** `prazoTxt` (l. 612), em dias corridos. Job em stand by nunca mostra atraso (docs/11). */
export function textoDoPrazoDoExecutor(
  prazo: DataISO | null,
  hora: string | null,
  hoje: DataISO,
  standBy: boolean,
): PrazoDoExecutor {
  const dias = prazo ? diasAte(prazo, hoje) : null
  if (!prazo || dias === null) return { data: 'sem prazo definido', complemento: '', atrasado: false, standBy: false }
  const data = `${formatarData(prazo)}${hora ? ` ${hora}` : ''}`
  if (standBy) return { data, complemento: 'stand by', atrasado: false, standBy: true }
  const complemento = dias < 0 ? `${-dias}d atrasado` : dias === 0 ? 'hoje' : dias === 1 ? 'amanhã' : `em ${dias}d`
  return { data, complemento, atrasado: dias < 0, standBy: false }
}

// ---------------------------------------------------------------------------
// Serviço, par de idiomas e nomes

function servicoParaRotulo(item: ItemDaResposta) {
  return {
    servico: item.servico as Servico,
    idiomaOrigem: item.idioma_origem,
    destinos: item.destinos.map((d) => ({ idioma: d.idioma_destino })),
  } as unknown as Parameters<typeof rotuloBaseDoServico>[0]
}

/** `parX` (l. 280): destino da etapa; sem destino, o primeiro do item; revisão e transcrição, só a origem. */
export function parDaLinha(
  item: ItemDaResposta | undefined,
  destinoId: string | null,
  catalogo: CatalogoIdiomas,
): string {
  if (!item?.idioma_origem || item.servico === 'apostilamento' || item.servico === 'interpretacao') return ''
  const origem = nomeDoIdioma(catalogo, item.idioma_origem)
  if (usaSoOrigem(item.servico as Servico)) return origem
  const destinos = [...item.destinos].sort((a, b) => a.ordem - b.ordem)
  const destino = destinos.find((d) => d.id === destinoId) ?? destinos[0]
  return destino?.idioma_destino ? `${origem} → ${nomeDoIdioma(catalogo, destino.idioma_destino)}` : origem
}

const numeroDoPedido = (j: JobDaResposta): string =>
  identificacaoPedido(j.orcamento_numero ?? j.orcamento_numero_legado ?? '', j.numero)

/** O que se consulta várias vezes numa resposta. */
function contexto(r: RespostaMinhasTarefas) {
  const filas = jobsDasMinhasTarefas(r)
  return {
    filas,
    fila: new Map(filas.map((j) => [j.id, j])),
    jobs: new Map(r.jobs.map((j) => [j.id, j])),
    tipos: new Map<string, TipoEtapaDaResposta>(r.tipos_etapa.map((t) => [t.codigo, t])),
  }
}

type Contexto = ReturnType<typeof contexto>

const nomeDaEtapa = (c: Contexto, codigo: string): string => c.tipos.get(codigo)?.nome ?? codigo

// ---------------------------------------------------------------------------
// Palavras ao concluir (R9)

export interface CampoDePalavra {
  /** Estável por parte e arquivo: o que foi digitado sobrevive à releitura. */
  chave: string
  /** Nulo = um total só. */
  arquivoId: string | null
  /** "02"; nulo no total. */
  posicao: string | null
  /** "Doc. 02" ou "Palavras *". */
  rotulo: string
  /** Texto que o campo mostra enquanto ninguém digita. */
  sugerido: string
}

export type CamposDePalavras =
  | { modo: 'nenhum' }
  | { modo: 'linha'; campo: CampoDePalavra }
  | { modo: 'janela'; campos: CampoDePalavra[] }

const dois = (n: number): string => String(n).padStart(2, '0')
const sugestao = (n: number | null | undefined): string => (n != null && n > 0 ? String(n) : '')

function camposDaLinha(c: Contexto, linha: LinhaDaFila): CamposDePalavras {
  if (!c.tipos.get(linha.etapaCod)?.exige_palavras) return { modo: 'nenhum' }
  const job = c.fila.get(linha.jobId)
  const etapa = job?.etapas.find((e) => e.id === linha.etapaId)
  const parte = etapa?.partes.find((p) => p.id === linha.parteId)
  if (!job || !etapa || !parte) return { modo: 'nenhum' }
  const item = job.itens.find((i) => i.id === etapa.itemId) ?? { id: etapa.itemId, arquivos: [] }
  const arquivos = arquivosParaContar(etapa, parte, item)

  const doArquivo = (id: string, sugerido: number | null): CampoDePalavra => {
    const posicao = dois(item.arquivos.findIndex((a) => a.id === id) + 1)
    return {
      chave: `${parte.id}:${id}`,
      arquivoId: id,
      posicao,
      rotulo: `Doc. ${posicao}`,
      sugerido: sugestao(sugerido),
    }
  }
  if (arquivos.length === 1) return { modo: 'linha', campo: doArquivo(arquivos[0], linha.palavrasSugeridas) }
  if (arquivos.length > 1) {
    return {
      modo: 'janela',
      campos: arquivos.map((id) => doArquivo(id, item.arquivos.find((a) => a.id === id)?.palavras ?? null)),
    }
  }
  return {
    modo: 'janela',
    campos: [
      {
        chave: `${parte.id}:total`,
        arquivoId: null,
        posicao: null,
        rotulo: 'Palavras *',
        sugerido: sugestao(linha.palavrasSugeridas),
      },
    ],
  }
}

/** Inteiro maior que zero, só algarismos (decimal, negativo, texto ou vazio: nulo). */
export function lerPalavras(texto: string): number | null {
  const t = texto.trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n > 0 && n <= 2_147_483_647 ? n : null
}

/** Texto com ponto, vírgula, sinal ou letra ("1.200"): não é campo vazio, e a mensagem precisa dizer isso. */
const temOutroCaractere = (texto: string): boolean => !/^\d*$/.test(texto.trim())

/** O que foi digitado, por `CampoDePalavra.chave`; campo sem entrada mostra o sugerido. */
export type PalavrasDigitadas = Readonly<Record<string, string>>

export const textoDoCampo = (campo: CampoDePalavra, digitado: PalavrasDigitadas): string =>
  digitado[campo.chave] ?? campo.sugerido

/** Soma do que já é um número válido nos campos (o total mostrado na janela). */
export function totalDigitado(campos: readonly CampoDePalavra[], digitado: PalavrasDigitadas): string {
  const total = campos.reduce((s, c) => s + (lerPalavras(textoDoCampo(c, digitado)) ?? 0), 0)
  return `Total: ${numero(total)} palavras`
}

// ---------------------------------------------------------------------------
// A lista (R3, R4, R6, R7)

export type AcaoDaLinha = 'iniciar' | 'retomar' | 'concluir'

export interface BotaoDaLinha {
  acao: AcaoDaLinha
  rotulo: string
  dica: string | null
}

/** "Correções a fazer → devolver para EDT" (T-81): segundo botão da linha, com dois cliques. */
export interface BotaoDeDevolver {
  rotulo: string
  /** Texto do botão depois do primeiro clique. */
  rotuloDeConfirmar: string
  dica: string
  /** Sem o segundo clique neste prazo, o botão volta ao texto normal. */
  prazoParaConfirmarMs: number
}

const BOTAO_DE_DEVOLVER: BotaoDeDevolver = {
  rotulo: BOTAO_DEVOLVER_PARA_EDT,
  rotuloDeConfirmar: CONFIRMAR_DEVOLVER_PARA_EDT,
  dica: DICA_DEVOLVER_PARA_EDT,
  prazoParaConfirmarMs: PRAZO_PARA_CONFIRMAR_MS,
}

export interface LinhaDaTela {
  /** Estável por parte (e por arquivo, na linha por arquivo). */
  chave: string
  jobId: string
  parteId: string
  /** Posição na lista, a partir de 1. */
  ordem: number
  sigla: string
  /** "Tradução" ou "Revisão + finalização". */
  etapa: string
  /** " · correção · 2ª" ou vazio. */
  rodada: string
  par: string
  imagens: { texto: string; titulo: string } | null
  /** '', 'Doc. 02', 'PC1', 'Doc. 01-03', 'Parte 2'. */
  rotulo: string
  detalhe: string | null
  paginas: string
  palavras: string
  prazo: PrazoDoExecutor
  situacao: SituacaoDaLinha
  /** Só em 'aguardando'. */
  espera: string | null
  prioridade: boolean
  botao: BotaoDaLinha | null
  /** Só na conferência da editoração em andamento (T-81): fica abaixo de "Conferência concluída". */
  devolver: BotaoDeDevolver | null
  /** O que o botão Concluir pede (só em linha com esse botão). */
  campos: CamposDePalavras
}

export interface GrupoDaFila {
  /** Chave da primeira linha do grupo (o mesmo job pode aparecer mais de uma vez). */
  chave: string
  jobId: string
  numero: string
  cliente: string
  servicos: string
  linhas: LinhaDaTela[]
}

export interface TelaDaFila {
  indicadores: Indicador[]
  total: number
  grupos: GrupoDaFila[]
}

export const chaveDaLinha = (l: Pick<LinhaDaFila, 'parteId' | 'linhaPorArquivo' | 'arquivoId'>): string =>
  l.linhaPorArquivo && l.arquivoId ? `${l.parteId}:${l.arquivoId}` : l.parteId

function botaoDaLinha(c: Contexto, linha: LinhaDaFila, pessoaId: string, perfil: Perfil | null): BotaoDaLinha | null {
  const job = c.fila.get(linha.jobId)
  const etapa = job?.etapas.find((e) => e.id === linha.etapaId)
  const parte = etapa?.partes.find((p) => p.id === linha.parteId)
  if (!job || !etapa || !parte) return null
  const acoes = acoesDaParte(parte, {
    pessoaId,
    perfil,
    jobLiberado: job.liberado,
    jobCancelado: job.cancelado,
    emStandBy: job.emStandBy,
    etapaRemovida: etapa.removida ?? false,
  })
  if (linha.situacao === 'disponivel' && acoes.iniciar) {
    return { acao: 'iniciar', rotulo: 'Iniciar', dica: 'Clique quando começar a trabalhar neste documento' }
  }
  if (linha.situacao === 'pausado' && acoes.retomar) return { acao: 'retomar', rotulo: 'Retomar', dica: null }
  if (linha.situacao === 'em_andamento' && acoes.concluir) {
    const rotulo = linha.etapaCod === ETAPA_DE_CONFERENCIA ? 'Conferência concluída' : 'Concluir'
    return { acao: 'concluir', rotulo, dica: null }
  }
  return null
}

/** T-81 R1 e R2: a regra é `podeDevolverParaEdt`; aqui só se acha a etapa e a parte da linha. */
function podeDevolverLinha(c: Contexto, linha: LinhaDaFila, pessoaId: string, perfil: Perfil | null): boolean {
  const job = c.fila.get(linha.jobId)
  const etapa = job?.etapas.find((e) => e.id === linha.etapaId)
  const parte = etapa?.partes.find((p) => p.id === linha.parteId)
  if (!job || !etapa || !parte) return false
  return podeDevolverParaEdt(etapa, parte, linha, {
    pessoaId,
    perfil,
    jobLiberado: job.liberado,
    jobCancelado: job.cancelado,
    emStandBy: job.emStandBy,
  })
}

function linhaDaTela(
  c: Contexto,
  linha: LinhaDaFila,
  ordem: number,
  pessoaId: string,
  perfil: Perfil | null,
  hoje: DataISO,
  catalogo: CatalogoIdiomas,
  quemOlhaId: string,
): LinhaDaTela {
  const job = c.jobs.get(linha.jobId)
  const item = job?.itens.find((i) => i.id === linha.itemId)
  const formatacao = item?.formatacao ? NOME_DA_FORMATACAO[item.formatacao as Formatacao] : undefined
  const pc = linha.intervaloDePaginas
  const botao = botaoDaLinha(c, linha, pessoaId, perfil)
  // Nome de outra pessoa nunca aparece (T-124 R2); só quem olha vira "você".
  const ehVoce = (id: string) => id === quemOlhaId

  return {
    chave: chaveDaLinha(linha),
    jobId: linha.jobId,
    parteId: linha.parteId,
    ordem,
    sigla: linha.etapaCod,
    etapa: linha.revisaoComFinalizacao ? 'Revisão + finalização' : nomeDaEtapa(c, linha.etapaCod),
    rodada: textoDaRodada(linha.rodada, linha.correcao),
    par: parDaLinha(item, linha.destinoId, catalogo),
    imagens:
      linha.imagens === null
        ? null
        : {
            texto: `${numero(linha.imagens)} ${linha.imagens === 1 ? 'imagem' : 'imagens'}`,
            titulo: `Formatação: ${formatacao ?? '—'}`,
          },
    rotulo: linha.rotulo,
    detalhe: pc
      ? `págs. ${pc.de}-${pc.ate}${linha.arquivoNome ? ` · ${linha.arquivoNome}` : ''}`
      : linha.arquivoNome || null,
    paginas: ou(linha.paginas),
    palavras: ou(linha.palavras),
    prazo: textoDoPrazoDoExecutor(linha.prazo, linha.hora, hoje, c.fila.get(linha.jobId)?.emStandBy ?? false),
    situacao: linha.situacao,
    espera: linha.motivo ? textoDoMotivo(linha.motivo, { nomeDaEtapa: (cod) => nomeDaEtapa(c, cod), ehVoce }) : null,
    prioridade: linha.prioridade && linha.situacao !== 'aguardando',
    botao,
    devolver: podeDevolverLinha(c, linha, pessoaId, perfil) ? BOTAO_DE_DEVOLVER : null,
    campos: botao?.acao === 'concluir' ? camposDaLinha(c, linha) : { modo: 'nenhum' },
  }
}

/**
 * Indicadores, grupos e linhas da fila de `pessoaId`, na ordem de `filaDoExecutor`. `perfil` e `quemOlhaId` são de
 * quem está na tela: a própria pessoa em "Meus serviços" ou a coordenação vendo o trabalho de outra (T-82).
 */
export function telaDaFila(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  perfil: Perfil | null,
  hoje: DataISO,
  catalogo: CatalogoIdiomas,
  quemOlhaId: string = pessoaId,
): TelaDaFila {
  const c = contexto(r)
  const fila = filaDoExecutor(c.filas, pessoaId)
  const carga = cargaDoExecutor(c.filas, pessoaId, hoje)

  const grupos: GrupoDaFila[] = []
  fila.forEach((linha, i) => {
    const daTela = linhaDaTela(c, linha, i + 1, pessoaId, perfil, hoje, catalogo, quemOlhaId)
    const atual = grupos[grupos.length - 1]
    if (atual && atual.jobId === linha.jobId) {
      atual.linhas.push(daTela)
      return
    }
    const job = c.jobs.get(linha.jobId) as JobDaResposta
    // Só os serviços em que a pessoa tem parte (T-124): o resto do job não é dela.
    const dela = itensDaPessoa(job, pessoaId)
    grupos.push({
      chave: daTela.chave,
      jobId: linha.jobId,
      numero: numeroDoPedido(job),
      cliente: job.cliente_nome ?? '',
      servicos: [
        ...new Set(
          job.itens
            .filter((it) => dela.has(it.id) && it.servico)
            .map((it) => rotuloBaseDoServico(servicoParaRotulo(it))),
        ),
      ].join(' + '),
      linhas: [daTela],
    })
  })

  return {
    indicadores: [
      { titulo: 'Hoje', ...textoDaFaixa(carga.hoje) },
      { titulo: 'Amanhã', ...textoDaFaixa(carga.amanha) },
      { titulo: 'Esta semana', ...textoDaFaixa(carga.semana) },
    ],
    total: fila.length,
    grupos,
  }
}

/** Janela de palavras aberta sem o que pedir: o serviço saiu da lista, ou continua nela sem poder concluir. */
export const avisoDaJanelaSemCampos = (linha: LinhaDaTela | null, propria = true): string =>
  linha ? MSG_SERVICO_MUDOU : mensagemParaQuemOlha(MSG_SAIU_DA_LISTA, propria)

// ---------------------------------------------------------------------------
// Argumentos das funções do banco (R8, R9, R11)

export interface ArgumentosDeIniciar {
  p_parte_id: string
  p_atualizado_em: string
  p_arquivo_id?: string
  p_divisao?: { arquivo_id: string; palavras: number | null }[]
}

export interface ArgumentosDeRetomar {
  p_parte_id: string
  p_atualizado_em: string
}

export interface ArgumentosDeConcluir {
  p_parte_id: string
  p_atualizado_em: string
  p_proximas: string[]
  p_palavras?: number
  p_palavras_arquivos?: { arquivo_id: string; palavras: number }[]
}

/** A linha da fila pela chave, com o job e a versão da parte; nulo = saiu da lista. */
export function localizarLinha(r: RespostaMinhasTarefas, pessoaId: string, chave: string) {
  const c = contexto(r)
  const linha = filaDoExecutor(c.filas, pessoaId).find((l) => chaveDaLinha(l) === chave)
  if (!linha) return null
  const job = c.fila.get(linha.jobId) as JobParaFila
  const versao = c.jobs.get(linha.jobId)?.partes.find((p) => p.id === linha.parteId)?.atualizado_em
  return versao ? { c, linha, job, versao } : null
}

/** Linha por arquivo: divide "um por arquivo" e inicia só aquele documento (decide só por `linhaPorArquivo`). */
export function argumentosDeIniciar(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  chave: string,
): Resultado<ArgumentosDeIniciar> {
  const x = localizarLinha(r, pessoaId, chave)
  if (!x) return erro(MSG_SAIU_DA_LISTA)
  const base: ArgumentosDeIniciar = { p_parte_id: x.linha.parteId, p_atualizado_em: x.versao }
  if (!x.linha.linhaPorArquivo) return ok(base)

  const item = x.job.itens.find((i) => i.id === x.linha.itemId)
  const arquivoId = x.linha.arquivoId
  if (!item || !arquivoId) return erro(MSG_SAIU_DA_LISTA)
  const preparacao = palavrasDaPreparacao(
    x.job,
    palavrasPorParte(r),
    x.linha.etapaId,
    (cod) => x.c.tipos.get(cod)?.exige_palavras ?? false,
  )
  const divisao = divisaoParaIniciar(x.job, item, x.linha.parteId, arquivoId, preparacao)
  if (!divisao.ok) return divisao
  return ok({
    ...base,
    p_arquivo_id: arquivoId,
    p_divisao: divisao.valor.map((d) => ({ arquivo_id: d.arquivoId, palavras: d.palavras })),
  })
}

export function argumentosDeRetomar(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  chave: string,
): Resultado<ArgumentosDeRetomar> {
  const x = localizarLinha(r, pessoaId, chave)
  if (!x) return erro(MSG_SAIU_DA_LISTA)
  return ok({ p_parte_id: x.linha.parteId, p_atualizado_em: x.versao })
}

export interface ArgumentosDeDevolver {
  p_parte_id: string
  p_atualizado_em: string
}

/** T-81: a linha tem de continuar podendo devolver (a lista pode ter mudado depois de desenhada). */
export function argumentosDeDevolver(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  chave: string,
  perfil: Perfil | null,
): Resultado<ArgumentosDeDevolver> {
  const x = localizarLinha(r, pessoaId, chave)
  if (!x) return erro(MSG_SAIU_DA_LISTA)
  if (!podeDevolverLinha(x.c, x.linha, pessoaId, perfil)) return erro(MSG_SERVICO_MUDOU)
  return ok({ p_parte_id: x.linha.parteId, p_atualizado_em: x.versao })
}

/** "1234_567: devolvido para EDT (2ª rodada)". Calculada com a lista de ANTES da ação, como a de concluir. */
export function mensagemDepoisDeDevolver(r: RespostaMinhasTarefas, pessoaId: string, chave: string): string {
  const x = localizarLinha(r, pessoaId, chave)
  if (!x) return ''
  return mensagemDeDevolvido(numeroDoPedido(x.c.jobs.get(x.linha.jobId) as JobDaResposta), x.linha.rodada + 1)
}

export function argumentosDeConcluir(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  chave: string,
  digitado: PalavrasDigitadas,
): Resultado<ArgumentosDeConcluir> {
  const x = localizarLinha(r, pessoaId, chave)
  if (!x) return erro(MSG_SAIU_DA_LISTA)
  const campos = camposDaLinha(x.c, x.linha)
  const lista = campos.modo === 'nenhum' ? [] : campos.modo === 'linha' ? [campos.campo] : campos.campos

  const lidos: { campo: CampoDePalavra; palavras: number }[] = []
  for (const campo of lista) {
    const texto = textoDoCampo(campo, digitado)
    const palavras = lerPalavras(texto)
    if (palavras === null) {
      if (temOutroCaractere(texto)) {
        const onde = campo.posicao === null ? '' : ` do doc. ${campo.posicao}`
        return erro(`Use só números, sem ponto, nas palavras${onde}`)
      }
      if (campo.posicao === null) return erro(MSG_TOTAL_OBRIGATORIO)
      const antes = campos.modo === 'linha' ? ' antes de concluir' : ''
      return erro(`Informe as palavras do doc. ${campo.posicao}${antes}`)
    }
    lidos.push({ campo, palavras })
  }

  const porArquivo = lidos.flatMap(({ campo, palavras }) =>
    campo.arquivoId ? [{ arquivoId: campo.arquivoId, palavras }] : [],
  )
  const conferidas = conferirPalavrasDaConclusao({
    exigePalavras: campos.modo !== 'nenhum',
    arquivos: porArquivo.map((p) => p.arquivoId),
    palavras: lidos.find((l) => l.campo.arquivoId === null)?.palavras ?? null,
    porArquivo: porArquivo.length > 0 ? porArquivo : null,
  })
  if (!conferidas.ok) return conferidas

  const { palavras, porArquivo: finais } = conferidas.valor
  return ok({
    p_parte_id: x.linha.parteId,
    p_atualizado_em: x.versao,
    p_proximas: proximasDepoisDeConcluir(x.job, x.linha.parteId).proximas,
    ...(palavras !== null ? { p_palavras: palavras } : {}),
    ...(finais ? { p_palavras_arquivos: finais.map((p) => ({ arquivo_id: p.arquivoId, palavras: p.palavras })) } : {}),
  })
}

// ---------------------------------------------------------------------------
// Mensagem depois da ação (R8, R10). Calculada com a lista de ANTES da ação.

/**
 * "TRD (doc. 02) concluído em 1234_567 · próximo: REV" (`doConcluir` l. 561-563). Sem nome de quem vem depois nem
 * "alocar": o executor não vê quem faz a próxima etapa (T-124 R2, pergunta 5).
 */
export function mensagemDepoisDaAcao(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  chave: string,
  acao: AcaoDaLinha,
): string {
  const x = localizarLinha(r, pessoaId, chave)
  if (!x) return ''
  const { linha, job, c } = x
  const sigla = linha.etapaCod
  const documento = linha.rotulo ? ` · ${linha.rotulo}` : ''
  if (acao === 'iniciar') return `${sigla}${documento} em andamento`
  if (acao === 'retomar') return `${sigla}${documento} retomado`

  const parte = linha.rotulo ? ` (${linha.rotulo.replace(/^Doc\./, 'doc.').replace(/^Parte/, 'parte')})` : ''
  const depois = proximasDepoisDeConcluir(job, linha.parteId)
  const proximas = [...new Set(depois.proximas.flatMap((id) => job.etapas.find((e) => e.id === id)?.etapaCod ?? []))]
  const proximo =
    depois.faltamPartes > 0
      ? `faltam ${depois.faltamPartes} parte(s) de ${sigla}`
      : depois.pronto
        ? 'pronto para liberar'
        : proximas.length
          ? `próximo: ${proximas.join(', ')}`
          : ''
  return `${sigla}${parte} concluído em ${numeroDoPedido(c.jobs.get(linha.jobId) as JobDaResposta)}${proximo ? ` · ${proximo}` : ''}`
}

// ---------------------------------------------------------------------------
// Histórico (R14)

const NOMES_DOS_MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

/** "2026-12" → "dezembro de 2026". */
export function nomeDoMes(mes: string): string {
  const [ano, m] = mes.split('-')
  return `${NOMES_DOS_MESES[Number(m) - 1] ?? m} de ${ano}`
}

export interface LinhaDoHistorico {
  chave: string
  numero: string
  cliente: string
  /** "Tradução · Inglês → Português · Doc. 02". */
  processo: string
  inicio: string
  conclusao: string
}

export interface DiaDoHistorico {
  dia: string
  titulo: string
  /** "2 tarefas · 1.200 palavras". */
  resumo: string
  linhas: LinhaDoHistorico[]
}

export interface HistoricoDaTela {
  meses: { valor: string; rotulo: string }[]
  mes: string | null
  dias: DiaDoHistorico[]
}

export function historicoDaTela(
  r: RespostaHistorico,
  pessoaId: string,
  hoje: DataISO,
  catalogo: CatalogoIdiomas,
): HistoricoDaTela {
  const c = contexto(r)
  const agrupado = r.mes ? agruparHistorico(historicoDoExecutor(c.filas, pessoaId), r.mes) : null
  const dias = agrupado && agrupado.mes === r.mes ? agrupado.dias : []
  return {
    meses: r.meses.map((m) => ({ valor: m, rotulo: nomeDoMes(m) })),
    mes: r.mes,
    dias: dias.map((d) => ({
      dia: d.dia,
      titulo: rotuloDoDia(d.dia, hoje),
      resumo: `${d.tarefas.length} ${d.tarefas.length === 1 ? 'tarefa' : 'tarefas'}${
        d.palavras > 0 ? ` · ${numero(d.palavras)} palavras` : ''
      }`,
      linhas: d.tarefas.map((t) => {
        const job = c.jobs.get(t.jobId) as JobDaResposta
        const etapa = job.etapas.find((e) => e.id === t.etapaId)
        const item = job.itens.find((i) => i.id === etapa?.item_id)
        const par = parDaLinha(item, etapa?.destino_id ?? null, catalogo)
        return {
          chave: t.parteId,
          numero: numeroDoPedido(job),
          cliente: job.cliente_nome ?? '',
          processo: [`${nomeDaEtapa(c, t.etapaCod)}${textoDaRodada(t.rodada, t.correcao)}`, par, t.rotulo]
            .filter(Boolean)
            .join(' · '),
          inicio: t.iniciadaEm ? horaCurta(t.iniciadaEm) : '—',
          conclusao: horaCurta(t.concluidaEm),
        }
      }),
    })),
  }
}

// ---------------------------------------------------------------------------
// Resumo do job (R13)

/**
 * O que o executor vê do job (T-124 D4, D5): só os serviços em que ele tem parte e, em cada um, só os arquivos dele.
 * Serviço que usa os arquivos de outro bloco (mesmo arquivo do anterior, etapa 2 da versão dupla, "+ idioma") mostra
 * os arquivos desse bloco que são dele, sem mostrar o bloco dos outros. Quando os arquivos dele são só uma parte,
 * as palavras e as páginas do serviço viram a soma dos arquivos dele. Funciona com o job inteiro (banco de hoje) e
 * com o job já cortado (parte B).
 */
export function itensDoResumoDoExecutor(job: JobDaResposta, pessoaId: string): ItemDaResposta[] {
  return [...job.itens]
    .sort((a, b) => a.ordem - b.ordem)
    .flatMap((item) => {
      const dela = arquivosDaPessoaNoItem(job, item.id, pessoaId)
      if (!dela.temParte || !item.servico) return []
      const fonte = job.itens.find((i) => i.id === itemDeOndeVemOsArquivos(job, item.id)) ?? item
      const arquivos = fonte.arquivos.filter((a) => dela.arquivoIds.includes(a.id))
      if (dela.todos) return [{ ...item, arquivos }]
      const palavras = arquivos.reduce((soma, a) => soma + (a.palavras ?? a.palavras_word ?? 0), 0)
      const paginas = arquivos.reduce(
        (soma, a) => soma + paginasUsadas({ paginas: a.paginas, selecaoPaginas: a.selecao_paginas ?? '' }),
        0,
      )
      return [{ ...item, arquivos, palavras: palavras > 0 ? palavras : null, paginas: paginas > 0 ? paginas : null }]
    })
}

/**
 * Arquivo sem nome (cortado ou nunca digitado) fica com nome vazio e não aparece. A chave do nome (a B entrega) só
 * serve para numerar os arquivos ORG do job inteiro sem saber o nome (revisão do PR 165).
 */
function itemDoResumo(i: ItemDaResposta): ItemDoResumo {
  return {
    id: i.id,
    servico: (i.servico ?? 'traducao') as ItemDoResumo['servico'],
    idiomaOrigem: i.idioma_origem,
    dupla:
      i.dupla_grupo && (i.dupla_etapa === 1 || i.dupla_etapa === 2)
        ? { grupo: i.dupla_grupo, etapa: i.dupla_etapa }
        : null,
    destinos: [...i.destinos].sort((a, b) => a.ordem - b.ordem).map((d) => ({ idioma: d.idioma_destino })),
    palavras: i.palavras,
    paginas: i.paginas,
    formatacao: i.formatacao as ItemDoResumo['formatacao'],
    imagens: i.imagens,
    entrega: i.entrega as ItemDoResumo['entrega'],
    legenda: i.legenda ?? false,
    legendaTipo: i.legendagem as ItemDoResumo['legendaTipo'],
    arquivos: [...i.arquivos]
      .sort((a, b) => a.ordem - b.ordem)
      .map((a) => ({
        nome: a.nome ?? '',
        paginas: a.paginas,
        selecaoPaginas: a.selecao_paginas ?? '',
        chave: a.nome_chave != null ? `\u0000${a.nome_chave}` : null,
      })),
  }
}

export interface ResumoDoExecutor {
  titulo: string
  cliente: string
  aprovadoEm: string
  prazo: DataISO | null
  prazoHora: string | null
  prazoTipo: 'fatal' | 'ideal' | null
  emStandBy: boolean
  motivoStandBy: string | null
  aguardandoDocumentoFinal: boolean
  blocos: BlocoDoResumo[]
  obs: string | null
}

/**
 * O resumo do job para o executor (R13; T-124 R3): sem prazo para o cliente, sem pedido de compra e sem a sigla das
 * etapas do job. Fica o stand by com o motivo (pergunta 3).
 */
export function resumoDoExecutor(
  r: RespostaMinhasTarefas,
  jobId: string,
  pessoaId: string,
  _hoje: DataISO,
  catalogo: CatalogoIdiomas,
): ResumoDoExecutor | null {
  const c = contexto(r)
  const job = c.jobs.get(jobId)
  const fila = c.fila.get(jobId)
  if (!job || !fila || job.numero === null) return null
  const todos = [...job.itens].sort((a, b) => a.ordem - b.ordem).map(itemDoResumo)
  return {
    titulo: numeroDoPedido(job),
    cliente: job.cliente_nome ?? '',
    aprovadoEm: formatarData(dataDeInstante(job.aprovado_em)),
    prazo: job.prazo,
    prazoHora: fila.prazoHora,
    prazoTipo: job.prazo_tipo === 'fatal' || job.prazo_tipo === 'ideal' ? job.prazo_tipo : null,
    emStandBy: job.em_standby,
    motivoStandBy: job.motivo_standby,
    aguardandoDocumentoFinal: mostraFaixaDoDocumentoFinal({
      previa: job.previa,
      recebidoNoJobEm: job.documento_final_recebido_em,
      // Documento recebido antes da aprovação já deixa `previa` falso (T-59).
      recebidoNoOrcamentoEm: null,
      liberado: fila.liberado,
      cancelado: fila.cancelado,
    }),
    blocos: blocosDoResumo(
      itensDoResumoDoExecutor(job, pessoaId).map((i) => itemDoResumo(i)),
      job.numero,
      catalogo,
      todos,
    ),
    obs: job.obs,
  }
}
