/**
 * Botões embaixo da situação (T-82, N-50; T-119). Na lista de outra pessoa, só para a coordenação: Pausar, Passar
 * na frente e Tirar prioridade. Na própria lista: só Pausar. Protótipo: `lrow` l. 737 e `uSet` l. 1786-1789 (lá o
 * Pausar só existia para a coordenação). docs/03 (o executor pausa as suas; a prioridade é da coordenação).
 *
 * Quem pode vem de `acoesDaParte` (trabalho.ts) e o banco confere de novo (`pausar_parte`, `priorizar_parte`,
 * `tirar_prioridade`, T-78). Retomar não está aqui: é o mesmo botão da coluna de ação, uma vez só.
 *
 * A prioridade vale para a parte inteira: na linha por arquivo (etapa ainda não dividida) todos os documentos
 * daquele serviço passam na frente juntos (T-82 parte A; priorizar um só documento exige banco).
 *
 * Puro: sem Supabase e sem relógio.
 */

import type { Perfil } from '../equipe'
import { filaDoExecutor, type LinhaDaFila } from '../fila'
import type { Resultado } from '../partes'
import { acoesDaParte, proximasDepoisDeConcluir } from '../trabalho'
import { segundosComBotao, textoDaJanela } from './desfazerConclusao'
import {
  type CampoDePalavra,
  chaveDaLinha,
  type LinhaDaTela,
  lerPalavras,
  localizarLinha,
  MSG_SAIU_DA_LISTA,
  type PalavrasDigitadas,
  textoDoCampo,
} from './meusServicos'
import { jobsDasMinhasTarefas, type RespostaMinhasTarefas } from './minhasTarefas'

export type AcaoDaCoordenacao = 'pausar' | 'priorizar' | 'tirar_prioridade'

export interface BotaoDaCoordenacao {
  acao: AcaoDaCoordenacao
  rotulo: string
  dica: string | null
}

export const DICA_SERVICO_INTEIRO = 'Vale para todos os documentos deste serviço'

export interface QuemOlha {
  id: string
  perfil: Perfil | null
}

const ROTULOS: Readonly<Record<AcaoDaCoordenacao, string>> = {
  pausar: 'Pausar',
  priorizar: 'Passar na frente',
  tirar_prioridade: 'Tirar prioridade',
}

/**
 * Botões por linha (`chaveDaLinha`) da fila de `pessoaVistaId`; linha sem botão não entra no mapa. Na própria lista
 * só há "Pausar" (linha em andamento); a de outra pessoa só tem botões para a coordenação.
 */
export function botoesDaSituacao(
  r: RespostaMinhasTarefas,
  pessoaVistaId: string,
  quem: QuemOlha,
): ReadonlyMap<string, BotaoDaCoordenacao[]> {
  const saida = new Map<string, BotaoDaCoordenacao[]>()
  const propria = quem.id === pessoaVistaId
  if (!propria && quem.perfil !== 'coordenacao') return saida
  const jobs = jobsDasMinhasTarefas(r)
  const porId = new Map(jobs.map((j) => [j.id, j]))

  for (const linha of filaDoExecutor(jobs, pessoaVistaId)) {
    const job = porId.get(linha.jobId)
    const etapa = job?.etapas.find((e) => e.id === linha.etapaId)
    const parte = etapa?.partes.find((p) => p.id === linha.parteId)
    if (!job || !etapa || !parte) continue
    const acoes = acoesDaParte(parte, {
      pessoaId: quem.id,
      perfil: quem.perfil,
      jobLiberado: job.liberado,
      jobCancelado: job.cancelado,
      emStandBy: job.emStandBy,
      etapaRemovida: etapa.removida ?? false,
    })
    const botao = (acao: AcaoDaCoordenacao): BotaoDaCoordenacao => ({
      acao,
      rotulo: ROTULOS[acao],
      dica: acao !== 'pausar' && linha.linhaPorArquivo ? DICA_SERVICO_INTEIRO : null,
    })
    const botoes: BotaoDaCoordenacao[] = []
    if (linha.situacao === 'em_andamento' && acoes.pausar) botoes.push(botao('pausar'))
    if (!propria && acoes.tirarPrioridade) botoes.push(botao('tirar_prioridade'))
    else if (!propria && acoes.priorizar) botoes.push(botao('priorizar'))
    if (botoes.length > 0) saida.set(chaveDaLinha(linha), botoes)
  }
  return saida
}

export interface ArgumentosDaCoordenacao {
  p_parte_id: string
  p_atualizado_em: string
}

/** Sempre com a versão lida: o banco recusa se a parte mudou. A tela ajusta a frase (`mensagemParaQuemOlha`). */
export function argumentosDaCoordenacao(
  r: RespostaMinhasTarefas,
  pessoaVistaId: string,
  chave: string,
): Resultado<ArgumentosDaCoordenacao> {
  const x = localizarLinha(r, pessoaVistaId, chave)
  if (!x) return { ok: false, erro: MSG_SAIU_DA_LISTA }
  return { ok: true, valor: { p_parte_id: x.linha.parteId, p_atualizado_em: x.versao } }
}

/** Na linha por arquivo a ação vale para o serviço inteiro: a mensagem não cita o documento. */
const documentoNaMensagem = (linha: LinhaDaFila): string =>
  linha.rotulo && !linha.linhaPorArquivo ? ` · ${linha.rotulo}` : ''

/** "TRD · Doc. 02 pausado" (`uSet` l. 1788). Calculada com a lista de ANTES da ação. */
export function mensagemDaCoordenacao(
  r: RespostaMinhasTarefas,
  pessoaVistaId: string,
  chave: string,
  acao: AcaoDaCoordenacao,
): string {
  const x = localizarLinha(r, pessoaVistaId, chave)
  if (!x) return ''
  const servico = `${x.linha.etapaCod}${documentoNaMensagem(x.linha)}`
  if (acao === 'pausar') return `${servico} pausado`
  if (acao === 'priorizar') return `${servico} passou na frente`
  return `Prioridade retirada de ${servico}`
}

// ---------------------------------------------------------------------------
// Textos da lista de outra pessoa

/** Na lista alheia nada é "seu" nem "você": quem lê não é a dona do serviço. */
export function textosDaLista(propria: boolean): { tituloDoPrazo: string } {
  return { tituloDoPrazo: propria ? 'Seu prazo' : 'Prazo' }
}

// ---------------------------------------------------------------------------
// Confirmação antes de concluir o serviço de outra pessoa (revisão do PR #76)

export interface ConfirmacaoDaConclusao {
  avisos: string[]
  /** "Doc. 01: 750 palavras (sugestão)": o que será gravado do campo que fica na própria linha. */
  contagens: string[]
  botao: string
}

/** O campo ainda mostra o número que o sistema sugeriu. */
const ehSugestao = (campo: CampoDePalavra, digitado: PalavrasDigitadas): boolean =>
  campo.sugerido !== '' && textoDoCampo(campo, digitado) === campo.sugerido

function contagemDoCampo(campo: CampoDePalavra, digitado: PalavrasDigitadas): string {
  const palavras = lerPalavras(textoDoCampo(campo, digitado))
  const onde = campo.posicao === null ? 'Total' : `Doc. ${campo.posicao}`
  const sugestao = ehSugestao(campo, digitado) ? ' (sugestão)' : ''
  return `${onde}: ${palavras === null ? '—' : palavras.toLocaleString('pt-BR')} palavras${sugestao}`
}

/**
 * A coordenação não desmarca, nem pela janela do job, o que concluir por alguém da equipe (a janela só desmarca
 * externos e o que é dela, T-72 R2): por isso a tela pede confirmação antes de gravar.
 * Nulo = não precisa (é a própria lista, como em "Meus serviços") ou o serviço saiu da lista.
 */
export function confirmacaoDaConclusao(
  r: RespostaMinhasTarefas,
  pessoaVistaId: string,
  quemOlhaId: string,
  linha: LinhaDaTela,
  digitado: PalavrasDigitadas,
): ConfirmacaoDaConclusao | null {
  if (pessoaVistaId === quemOlhaId) return null
  const x = localizarLinha(r, pessoaVistaId, linha.chave)
  if (!x) return null
  const nome = r.pessoas.find((p) => p.id === pessoaVistaId)?.nome ?? 'outra pessoa'

  return {
    avisos: [
      `Este serviço é de ${nome}. Se precisar, desfaça a conclusão na janela do job.`,
      ...avisosDaContagem(x, linha, digitado),
    ],
    contagens: linha.campos.modo === 'linha' ? [contagemDoCampo(linha.campos.campo, digitado)] : [],
    botao: `Confirmar: concluir por ${nome}`,
  }
}

/** Avisos que valem para quem conclui, seja a dona do serviço ou a coordenação. */
function avisosDaContagem(
  x: NonNullable<ReturnType<typeof localizarLinha>>,
  linha: LinhaDaTela,
  digitado: PalavrasDigitadas,
): string[] {
  const campos =
    linha.campos.modo === 'nenhum' ? [] : linha.campos.modo === 'linha' ? [linha.campos.campo] : linha.campos.campos
  const avisos: string[] = []
  if (proximasDepoisDeConcluir(x.job, x.linha.parteId).finConcluida) {
    avisos.push('A finalização também será concluída.')
  }
  if (campos.some((c) => ehSugestao(c, digitado))) {
    avisos.push('A contagem sugerida será gravada como a contagem real. Confira antes de confirmar.')
  } else if (campos.length > 0) {
    avisos.push('A contagem informada será gravada como a contagem real.')
  }
  return avisos
}

/**
 * Confirmação antes de a própria pessoa concluir o seu serviço (T-148, auditoria D-02): um toque errado em "Concluir",
 * ou um Enter a mais na caixa de palavras, não grava na hora. O aviso depois de concluir traz o "Desfazer" pelos segundos
 * de Configurações (T-181), e o texto diz quanto tempo é; sem o número (ainda não lido) diz só que dá para desfazer.
 * Nulo = o serviço saiu da lista.
 */
export function confirmacaoDoProprioServico(
  r: RespostaMinhasTarefas,
  pessoaId: string,
  linha: LinhaDaTela,
  digitado: PalavrasDigitadas,
  /** Segundos que o executor tem para desfazer (lidos do banco); omitido = ainda não lido. */
  janelaDeDesfazerSegundos?: number,
): ConfirmacaoDaConclusao | null {
  const x = localizarLinha(r, pessoaId, linha.chave)
  if (!x) return null
  return {
    avisos: [
      `O serviço sai da sua lista. ${
        janelaDeDesfazerSegundos
          ? `Você tem ${textoDaJanela(segundosComBotao(janelaDeDesfazerSegundos))} para desfazer.`
          : 'Logo depois de concluir, dá para desfazer pelo aviso.'
      }`,
      ...avisosDaContagem(x, linha, digitado),
    ],
    contagens: linha.campos.modo === 'linha' ? [contagemDoCampo(linha.campos.campo, digitado)] : [],
    botao: `Concluir ${linha.sigla}`,
  }
}
