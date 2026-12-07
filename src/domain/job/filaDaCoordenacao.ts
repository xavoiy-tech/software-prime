/**
 * Botões da coordenação na lista de serviços de outra pessoa (T-82, N-50): Pausar, Passar na frente e Tirar
 * prioridade. Protótipo: `lrow` l. 737 e `uSet` l. 1786-1789. docs/03 (só a coordenação gerencia).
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
import { acoesDaParte } from '../trabalho'
import { chaveDaLinha, localizarLinha, MSG_SAIU_DA_LISTA_DE_OUTRA } from './meusServicos'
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
 * Botões por linha (`chaveDaLinha`) da fila de `pessoaVistaId`. Vazio na própria lista e para quem não é
 * coordenação.
 */
export function botoesDaCoordenacao(
  r: RespostaMinhasTarefas,
  pessoaVistaId: string,
  quem: QuemOlha,
): ReadonlyMap<string, BotaoDaCoordenacao[]> {
  const saida = new Map<string, BotaoDaCoordenacao[]>()
  if (quem.perfil !== 'coordenacao' || quem.id === pessoaVistaId) return saida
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
    if (acoes.tirarPrioridade) botoes.push(botao('tirar_prioridade'))
    else if (acoes.priorizar) botoes.push(botao('priorizar'))
    saida.set(chaveDaLinha(linha), botoes)
  }
  return saida
}

export interface ArgumentosDaCoordenacao {
  p_parte_id: string
  p_atualizado_em: string
}

/** Sempre com a versão lida: o banco recusa se a parte mudou. */
export function argumentosDaCoordenacao(
  r: RespostaMinhasTarefas,
  pessoaVistaId: string,
  chave: string,
): Resultado<ArgumentosDaCoordenacao> {
  const x = localizarLinha(r, pessoaVistaId, chave)
  if (!x) return { ok: false, erro: MSG_SAIU_DA_LISTA_DE_OUTRA }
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
