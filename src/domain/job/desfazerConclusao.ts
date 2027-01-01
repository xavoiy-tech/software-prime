/**
 * Desfazer a conclusão por engano (T-181; rodada 5, resposta 26 da Fernanda). docs/05 "Desfazer a conclusão", docs/12 §5
 * item 3 (o protótipo, ao desmarcar, zerava o pago: não se reproduz); protótipo `syncQ` l. 1576.
 *
 * Quem desfaz (R1, R2): o executor, só a conclusão que ele mesmo fez e só nos segundos logo depois (a duração fica no
 * banco, em Configurações); a coordenação, a qualquer momento. Em nenhum dos dois casos se desfaz quando já houve efeito
 * (R3): pagamento ao tradutor registrado depois da conclusão (o adiantado, T-198, não impede), etapa seguinte iniciada ou concluída, job liberado, cancelado ou com nota, etapa
 * concluída "com erros". O banco (`desfazer_conclusao`, migração 20261217100100_desfazer_conclusao.sql) confere os mesmos
 * fatos e é a fonte da verdade; a tela só segue, para desligar o botão e dizer o motivo antes do clique. Espelho (mudar um
 * exige mudar o outro):
 *   quemPodeDesfazer      ↔ o passo 4 de desfazer_conclusao (dono da conclusão e duração)
 *   bloqueiosDoDesfazer   ↔ os passos 2, 3 e 5 (estado do job, com erros, pagamento, etapa seguinte, nota, aprovação)
 *   etapasSeguintesComecadas ↔ parte_seguinte_ja_comecou; finsJuntasComAParte ↔ partes_fin_juntas
 *   MSG_DESFAZER          ↔ as frases do banco
 *
 * O que a parte volta a ser (R4): sem conclusão, sem total de palavras, sem pausa; se já tinha sido iniciada continua
 * iniciada. As palavras já passadas às etapas seguintes não voltam (R6).
 *
 * Puro: sem banco, sem tela e sem relógio (o instante de agora vem de quem chama). Nenhum valor em dinheiro entra ou sai.
 * Stand by não impede desfazer (R9): não há prazo novo.
 */

import type { Perfil } from '../equipe'
import type { JobParaFila } from '../fila'

// ---------------------------------------------------------------------------
// Frases (as mesmas do banco)

export const MSG_DESFAZER = {
  semPermissao: 'Você não tem permissão para desfazer esta conclusão.',
  naoFoiVoce: 'Esta conclusão não foi feita por você. Peça à coordenação.',
  tempoAcabou: 'O tempo para desfazer acabou. Peça à coordenação.',
  jobDesfeito: 'Este job não está mais ativo.',
  jobCancelado: 'Este job foi cancelado.',
  jobLiberado: 'Este job já foi liberado ao cliente.',
  nota: 'Este job já tem nota emitida: não dá para desfazer a conclusão.',
  comErros: 'Esta etapa foi concluída com erros por um pedido de correção. Use "Desfazer correção" na janela do job.',
  pago: 'O pagamento desta parte já foi feito. Estorne o pagamento antes de desfazer a conclusão.',
  aprovacao: 'O consultor já marcou que o cliente aprovou este serviço. Peça à coordenação.',
} as const

/** "A etapa seguinte (REV) já foi iniciada ou concluída. Não dá para desfazer esta conclusão." */
export function msgEtapaSeguinte(sigla: string): string {
  return `A etapa seguinte (${sigla}) já foi iniciada ou concluída. Não dá para desfazer esta conclusão.`
}

// ---------------------------------------------------------------------------
// Janela do executor (R2): contada da hora gravada da conclusão, não do relógio da tela

/** A tela esconde o botão estes segundos antes do fim, para o relógio dela não prometer o que o banco recusa. */
export const MARGEM_DA_TELA_S = 3

const MS = 1000

function instante(valor: string | number | Date): number {
  const ms = valor instanceof Date ? valor.getTime() : typeof valor === 'number' ? valor : Date.parse(valor)
  if (Number.isNaN(ms)) throw new Error('Data e hora inválidas.')
  return ms
}

function validarJanela(janelaSegundos: number): void {
  // O banco só aceita de 10 a 600 (configuracao_empresa); zero ou negativo não existe.
  if (!Number.isInteger(janelaSegundos) || janelaSegundos <= 0) throw new Error('Tempo para desfazer inválido.')
}

/**
 * Segundos que faltam (inteiro, para cima) até a janela do executor acabar; 0 quando acabou. Relógio da tela atrasado
 * (agora antes da conclusão) não promete mais que a janela inteira.
 */
export function segundosRestantes(
  concluidaEm: string | number | Date,
  agora: string | number | Date,
  janelaSegundos: number,
): number {
  validarJanela(janelaSegundos)
  const decorrido = Math.max(0, instante(agora) - instante(concluidaEm))
  return Math.max(0, Math.ceil((janelaSegundos * MS - decorrido) / MS))
}

/** A janela ainda vale no banco: até o instante exato (`concluida_em` + duração), inclusive. */
export function dentroDaJanela(
  concluidaEm: string | number | Date,
  agora: string | number | Date,
  janelaSegundos: number,
): boolean {
  validarJanela(janelaSegundos)
  return instante(agora) <= instante(concluidaEm) + janelaSegundos * MS
}

/**
 * Instante (milissegundos) em que a tela deve tirar o botão "Desfazer": a janela menos a margem. Janela menor que a
 * margem esconde na hora (nunca antes da conclusão).
 */
export function instanteDeEncerrar(concluidaEm: string | number | Date, janelaSegundos: number): number {
  validarJanela(janelaSegundos)
  const base = instante(concluidaEm)
  return base + segundosComBotao(janelaSegundos) * MS
}

/**
 * Segundos que o botão "Desfazer" fica de fato na tela: a janela menos a margem. É o número que os textos citam, para não
 * prometer 1 minuto quando o botão some aos 57 segundos.
 */
export function segundosComBotao(janelaSegundos: number): number {
  validarJanela(janelaSegundos)
  return Math.max(0, janelaSegundos - MARGEM_DA_TELA_S)
}

/** A tela ainda oferece o botão ao executor (antes de `instanteDeEncerrar`). */
export function aindaOferece(
  concluidaEm: string | number | Date,
  agora: string | number | Date,
  janelaSegundos: number,
): boolean {
  return instante(agora) < instanteDeEncerrar(concluidaEm, janelaSegundos)
}

/** "1 minuto", "30 segundos", "1 minuto e 30 segundos": a duração escrita para a tela. */
export function textoDaJanela(segundos: number): string {
  if (!Number.isInteger(segundos) || segundos <= 0) throw new Error('Tempo para desfazer inválido.')
  const min = Math.floor(segundos / 60)
  const seg = segundos % 60
  const m = min === 0 ? '' : `${min} ${min === 1 ? 'minuto' : 'minutos'}`
  const s = seg === 0 ? '' : `${seg} ${seg === 1 ? 'segundo' : 'segundos'}`
  return [m, s].filter(Boolean).join(' e ')
}

// ---------------------------------------------------------------------------
// Quem pode (R1, R2)

export type PodeDesfazer = { pode: true } | { pode: false; motivo: string }

export interface EntradaQuemPode {
  perfil: Perfil | null
  /** Pessoa do login (nulo = sem pessoa atual). */
  pessoaId: string | null
  /** `concluida_por` da parte. */
  concluidaPor: string | null
  /** `concluida_em` da parte (instante ISO). */
  concluidaEm: string
  agora: string | number | Date
  janelaSegundos: number
}

/**
 * Coordenação: sempre (os efeitos já acontecidos vêm de `bloqueiosDoDesfazer`). Executor: só a conclusão que ele fez e
 * dentro da duração. Comercial, financeiro, visitante e login desativado: nunca.
 */
export function quemPodeDesfazer(e: EntradaQuemPode): PodeDesfazer {
  if (e.pessoaId === null || e.perfil === null) return { pode: false, motivo: MSG_DESFAZER.semPermissao }
  if (e.perfil === 'coordenacao') return { pode: true }
  if (e.perfil !== 'executor') return { pode: false, motivo: MSG_DESFAZER.semPermissao }
  if (e.concluidaPor !== e.pessoaId) return { pode: false, motivo: MSG_DESFAZER.naoFoiVoce }
  if (!dentroDaJanela(e.concluidaEm, e.agora, e.janelaSegundos))
    return { pode: false, motivo: MSG_DESFAZER.tempoAcabou }
  return { pode: true }
}

// ---------------------------------------------------------------------------
// Etapa seguinte já começou (R3) e FIN concluída junto (R5)

export interface ParteParaDesfazer {
  id: string
  numero: number
  /** `iniciada_em` preenchido. */
  iniciada: boolean
  /** `concluida_em` e `concluida_por` (instante ISO e pessoa); nulos = aberta. */
  concluidaEm: string | null
  concluidaPor: string | null
  /** Arquivos que a parte cobre (`parte_arquivos`); vazio = serviço inteiro. */
  arquivoIds: readonly string[]
}

export interface EtapaParaDesfazer {
  id: string
  etapaCod: string
  itemId: string
  /** Nulo na preparação. */
  destinoId: string | null
  cadeia: number
  ordem: number
  removida?: boolean
  revisorFinaliza: boolean
  comErros?: boolean
  partes: readonly ParteParaDesfazer[]
}

const concluida = (p: ParteParaDesfazer): boolean => p.concluidaEm !== null

function vivasPorOrdem(etapas: readonly EtapaParaDesfazer[]): EtapaParaDesfazer[] {
  return etapas
    .filter((e) => !e.removida)
    .map((e, pos) => ({ e, pos }))
    .sort((a, b) => a.e.ordem - b.e.ordem || a.pos - b.pos)
    .map((x) => x.e)
}

function localizar(etapas: readonly EtapaParaDesfazer[], parteId: string) {
  const etapa = etapas.find((e) => e.partes.some((p) => p.id === parteId))
  const parte = etapa?.partes.find((p) => p.id === parteId)
  if (!etapa || !parte) throw new Error('Parte não encontrada.')
  return { etapa, parte }
}

/**
 * Ids das partes da FIN concluídas junto com esta parte (R5; `partes_fin_juntas`): a parte é de uma REV "o revisor também
 * finaliza", concluída, e as partes da FIN seguinte do mesmo item e destino (`fin_do_revisor`: a primeira FIN, parando
 * se antes vier REV ou TRD) têm o mesmo instante e a mesma pessoa de conclusão (a pessoa clicou uma vez). Vazio = nenhuma.
 */
export function finsJuntasComAParte(etapas: readonly EtapaParaDesfazer[], parteId: string): string[] {
  const { etapa, parte } = localizar(etapas, parteId)
  if (!concluida(parte) || etapa.etapaCod !== 'REV' || !etapa.revisorFinaliza) return []
  for (const y of vivasPorOrdem(etapas)) {
    if (y.ordem <= etapa.ordem || y.itemId !== etapa.itemId || y.destinoId !== etapa.destinoId) continue
    if (y.etapaCod === 'FIN') {
      return y.partes
        .filter((p) => p.concluidaEm === parte.concluidaEm && p.concluidaPor === parte.concluidaPor)
        .map((p) => p.id)
    }
    if (y.etapaCod === 'REV' || y.etapaCod === 'TRD') return []
  }
  return []
}

/**
 * Siglas das etapas seguintes que já têm parte iniciada ou concluída, na ordem das etapas (`parte_seguinte_ja_comecou`,
 * R3). Seguinte = etapa viva da mesma cadeia e de ordem maior; no mesmo serviço, com o mesmo destino (a preparação, sem
 * destino, vale para todos). Parte com arquivos: só conta a parte seguinte que cobre algum dos mesmos arquivos (ou que
 * não tem arquivos e cobre o serviço todo), porque o trabalho flui por documento. A FIN concluída junto não conta (R5).
 * Vazio = nada começou depois.
 */
export function etapasSeguintesComecadas(etapas: readonly EtapaParaDesfazer[], parteId: string): string[] {
  const { etapa, parte } = localizar(etapas, parteId)
  const juntas = new Set(finsJuntasComAParte(etapas, parteId))
  const arquivos = new Set(parte.arquivoIds)
  const siglas: string[] = []
  for (const e of vivasPorOrdem(etapas)) {
    if (e.cadeia !== etapa.cadeia || e.ordem <= etapa.ordem) continue
    if (
      e.itemId === etapa.itemId &&
      etapa.destinoId !== null &&
      e.destinoId !== null &&
      e.destinoId !== etapa.destinoId
    ) {
      continue
    }
    const comecou = e.partes.some((q) => {
      if (juntas.has(q.id) || !(q.iniciada || concluida(q))) return false
      if (arquivos.size === 0 || q.arquivoIds.length === 0) return true
      return q.arquivoIds.some((a) => arquivos.has(a))
    })
    if (comecou && !siglas.includes(e.etapaCod)) siglas.push(e.etapaCod)
  }
  return siglas
}

// ---------------------------------------------------------------------------
// O que impede (R3): as mesmas conferências e frases do banco, na mesma ordem

export interface EntradaDosBloqueios {
  perfil: Perfil | null
  /** Aprovação do job desfeita, job cancelado e liberado ao cliente. */
  jobDesfeito: boolean
  jobCancelado: boolean
  jobLiberado: boolean
  /** Há nota emitida em vigor (não estornada) para o job. */
  notaEmVigor: boolean
  /** `job_etapas.com_erros` da etapa da parte. */
  etapaComErros: boolean
  /**
   * A parte, ou a FIN concluída junto, tem custo com pagamento em vigor (não estornado) registrado depois da conclusão
   * (`partesComPagamentoQueImpede`).
   */
  pagamentoEmVigor: boolean
  /** Saída de `etapasSeguintesComecadas`. */
  etapasSeguintes: readonly string[]
  /** A linha de `parte_aprovacoes_pagamento` da parte está marcada ("Cliente aprovou"). */
  aprovacaoMarcada: boolean
}

/**
 * Todos os motivos que hoje impedem desfazer, na ordem em que o banco os confere (o banco responde só o primeiro).
 * Lista vazia = nada impede. A coordenação não "força" nenhum deles; a aprovação marcada só impede o executor (a
 * coordenação desfaz e a marcação é zerada junto). O stand by não impede (R9).
 */
export function bloqueiosDoDesfazer(e: EntradaDosBloqueios): string[] {
  const motivos: string[] = []
  if (e.jobDesfeito) motivos.push(MSG_DESFAZER.jobDesfeito)
  if (e.jobCancelado) motivos.push(MSG_DESFAZER.jobCancelado)
  if (e.jobLiberado) motivos.push(MSG_DESFAZER.jobLiberado)
  if (e.notaEmVigor) motivos.push(MSG_DESFAZER.nota)
  if (e.etapaComErros) motivos.push(MSG_DESFAZER.comErros)
  if (e.pagamentoEmVigor) motivos.push(MSG_DESFAZER.pago)
  if (e.etapasSeguintes.length > 0) motivos.push(msgEtapaSeguinte(e.etapasSeguintes[0]))
  if (e.aprovacaoMarcada && e.perfil !== 'coordenacao') motivos.push(MSG_DESFAZER.aprovacao)
  return motivos
}

// ---------------------------------------------------------------------------
// Confirmação da coordenação (o que muda)

export interface EntradaDaConfirmacao {
  /** Sigla da etapa e rótulo da parte ("doc. 01-03"), se a etapa é dividida. */
  etapaCod: string
  rotuloDaParte?: string | null
  /** Nome de quem concluiu / de quem faz a parte. */
  nomeDoExecutor: string
  /** A parte já tinha sido iniciada (volta a "em andamento") ou foi concluída direto (volta a "não iniciada"). */
  jaIniciada: boolean
  /** A FIN concluída junto também volta (R5). */
  finJunto: boolean
  /** O job estava "disponível para liberar" (deixa de estar). */
  jobPronto: boolean
  /** A parte tem "Cliente aprovou" marcado (a marcação é zerada junto). */
  aprovacaoMarcada: boolean
  /** A parte tem total de palavras contado, e as seguintes podem já ter recebido esse número (R6). */
  palavrasPassadasAdiante: boolean
  /** O executor da parte recebe aviso (equipe com login) quando foi a coordenação que desfez. */
  avisaExecutor: boolean
}

export interface ConfirmacaoDeDesfazer {
  titulo: string
  /** As linhas de "o que muda". */
  linhas: string[]
  botao: string
}

/** A janela de confirmação do "Desfazer conclusão" da coordenação: diz o que muda antes de gravar. */
export function confirmacaoDeDesfazer(e: EntradaDaConfirmacao): ConfirmacaoDeDesfazer {
  const parte = e.rotuloDaParte ? ` (${e.rotuloDaParte})` : ''
  const linhas = [
    e.jaIniciada
      ? `${e.etapaCod}${parte} volta para a lista de ${e.nomeDoExecutor}, em andamento.`
      : `${e.etapaCod}${parte} volta para a lista de ${e.nomeDoExecutor}, ainda não iniciada.`,
    'A data da conclusão e o total de palavras contado são apagados.',
  ]
  if (e.finJunto) linhas.push('A finalização, concluída junto com a revisão, também volta.')
  if (e.jobPronto) linhas.push('O job deixa de estar disponível para liberar ao cliente.')
  if (e.aprovacaoMarcada) linhas.push('A marcação "Cliente aprovou" deste serviço é zerada.')
  if (e.palavrasPassadasAdiante) {
    linhas.push(
      'As palavras já passadas para as etapas seguintes não mudam. Se for concluído de novo com outro número, corrija na janela do job.',
    )
  }
  if (e.avisaExecutor) linhas.push(`${e.nomeDoExecutor} recebe um aviso.`)
  return { titulo: 'Desfazer a conclusão?', linhas, botao: 'Desfazer conclusão' }
}

// ---------------------------------------------------------------------------
// Botão "Desfazer conclusão" da janela do job (coordenação)

/**
 * As etapas do job como `etapasSeguintesComecadas` as lê: a fila do job e quem concluiu cada parte (`concluida_por`, que a
 * fila não traz). Parte sem data de início e sem conclusão fica como aberta.
 */
export function etapasParaDesfazer(
  fila: Pick<JobParaFila, 'etapas'>,
  concluidasPor: ReadonlyMap<string, string>,
): EtapaParaDesfazer[] {
  return fila.etapas.map((e) => ({
    id: e.id,
    etapaCod: e.etapaCod,
    itemId: e.itemId,
    destinoId: e.destinoId,
    cadeia: e.cadeia,
    ordem: e.ordem,
    removida: e.removida,
    revisorFinaliza: e.revisorFinaliza,
    comErros: e.comErros,
    partes: e.partes.map((p) => ({
      id: p.id,
      numero: p.numero,
      iniciada: p.iniciada || p.iniciadaEm !== null,
      concluidaEm: p.concluidaEm,
      concluidaPor: concluidasPor.get(p.id) ?? null,
      arquivoIds: p.arquivoIds,
    })),
  }))
}

/**
 * T-198. Das partes com pagamento em vigor (id → instante em que o pagamento foi registrado), as que impedem desfazer: a
 * concluída cujo pagamento foi registrado depois da conclusão (no mesmo instante também). O pagamento adiantado, registrado
 * antes de concluir, não dependia dela. Mesma conta de `custo_da_parte_pago_depois_de_concluir` no banco.
 */
export function partesComPagamentoQueImpede(
  fila: Pick<JobParaFila, 'etapas'>,
  registradosEm: ReadonlyMap<string, string>,
): Set<string> {
  return new Set(
    fila.etapas.flatMap((e) =>
      e.partes.flatMap((p) => {
        const registradoEm = registradosEm.get(p.id)
        if (registradoEm === undefined || p.concluidaEm === null) return []
        return instante(registradoEm) >= instante(p.concluidaEm) ? [p.id] : []
      }),
    ),
  )
}

export interface EntradaDaParteDoJob {
  /** Há nota emitida em vigor para o job (a nota continua depois de o job ser reaberto); o banco recusa. */
  notaEmVigor: boolean
  /** O job como está gravado (não o que está na tela). */
  fila: Pick<JobParaFila, 'etapas' | 'liberado' | 'cancelado' | 'prontoMarcado'>
  concluidasPor: ReadonlyMap<string, string>
  parteId: string
  perfil: Perfil | null
  /** Quem está com a janela aberta. */
  quemDesfazId: string | null
  /** Partes cujo pagamento ao tradutor impede desfazer (`partesComPagamentoQueImpede`; só quem lê os custos sabe). */
  pagas: ReadonlySet<string>
  /** Partes com "Cliente aprovou" marcado. */
  aprovadas: ReadonlySet<string>
  /** Quem fazia a parte; `interno` = equipe da casa (recebe o aviso, se tem login). */
  executor: { id: string; nome: string; interno: boolean } | null
  /** "Doc. 01", "Parte 2"; vazio na etapa sem divisão. */
  rotuloDaParte: string | null
}

export type DesfazerDaParte =
  | { oferece: false }
  | { oferece: true /** "TRD · Doc. 01". */; servico: string; motivos: string[]; confirmacao: ConfirmacaoDeDesfazer }

/**
 * O que a janela do job mostra numa parte concluída: nada (só a coordenação desfaz, e só parte concluída de etapa viva) ou o
 * botão, com os motivos que o desligam (os mesmos que o banco daria) e o texto da confirmação. O job em stand by não
 * impede (R9). A nota emitida vem de quem chama: ela continua em vigor mesmo com o job reaberto depois da liberação.
 */
export function desfazerDaParte(e: EntradaDaParteDoJob): DesfazerDaParte {
  if (e.perfil !== 'coordenacao') return { oferece: false }
  const etapas = etapasParaDesfazer(e.fila, e.concluidasPor)
  const etapa = etapas.find((x) => x.partes.some((p) => p.id === e.parteId))
  const parte = etapa?.partes.find((p) => p.id === e.parteId)
  if (!etapa || !parte || etapa.removida || !concluida(parte)) return { oferece: false }

  const fins = finsJuntasComAParte(etapas, e.parteId)
  const seguintes = etapasSeguintesComecadas(etapas, e.parteId)
  const motivos = bloqueiosDoDesfazer({
    perfil: e.perfil,
    jobDesfeito: false,
    jobCancelado: e.fila.cancelado,
    jobLiberado: e.fila.liberado,
    notaEmVigor: e.notaEmVigor,
    etapaComErros: etapa.comErros === true,
    pagamentoEmVigor: e.pagas.has(e.parteId) || fins.some((id) => e.pagas.has(id)),
    etapasSeguintes: seguintes,
    aprovacaoMarcada: e.aprovadas.has(e.parteId),
  })
  const temEtapaSeguinte = vivasPorOrdem(etapas).some((x) => x.cadeia === etapa.cadeia && x.ordem > etapa.ordem)
  const confirmacao = confirmacaoDeDesfazer({
    etapaCod: etapa.etapaCod,
    rotuloDaParte: e.rotuloDaParte,
    nomeDoExecutor: e.executor?.nome ?? 'quem fazia',
    jaIniciada: parte.iniciada,
    finJunto: fins.length > 0,
    jobPronto: e.fila.prontoMarcado,
    aprovacaoMarcada: e.aprovadas.has(e.parteId),
    palavrasPassadasAdiante:
      temEtapaSeguinte &&
      e.fila.etapas.some((x) => x.partes.some((p) => p.id === e.parteId && p.palavrasContadas !== null)),
    avisaExecutor: e.executor?.interno === true && e.executor.id !== e.quemDesfazId,
  })
  const servico = `${etapa.etapaCod}${e.rotuloDaParte ? ` · ${e.rotuloDaParte}` : ''}`
  return { oferece: true, servico, motivos, confirmacao }
}
