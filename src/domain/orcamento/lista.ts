/**
 * Lista da aba Orçamentos (T-53, N-21). docs/04 "Listas da aba Orçamentos"; docs/09; T-32 D-09 e D-11;
 * protótipo `vOrc` l. 684–692 (filtros `F0`, colunas, marcas) e `semResp` l. 677.
 *
 * Funções puras: monta a linha de cada orçamento, calcula o status que a lista mostra, separa nas abas, conta
 * e ordena. Sem indicadores do dia (D-09: só na N-66) e sem botões de enviar, arquivar ou reabrir (N-26).
 *
 * O status vem de `statusDoOrcamento` (N-04). A lista não tem os subtotais por item (o banco só grava o total de
 * cada opção, docs/14 §5 D3); por isso os valores que a regra pede são aproximados pelos totais gravados:
 * item sem valor só é percebido quando o total da opção (ou do orçamento) é zero. A tela do formulário
 * (N-22/N-24) calcula tudo e grava o total; se ela gravar total zerado ou vazio, a lista mostra "A completar".
 */

import { type DataISO, dataDeInstante } from '../diasUteis'
import type { Centavos, Moeda } from '../dinheiro'
import { disponivelNoResumo, type JobResumidoParaLiberar } from '../job/liberacao'
import { aguardandoDocumentoFinal } from '../job/resumo'
import { identificacaoPedido } from '../numeracao'
import { normalizarBusca } from '../sugestoes'
import {
  aplicarHeranca,
  type CatalogoIdiomas,
  gruposDasOpcoes,
  type ItemLigado,
  type ItemOrcamento,
  opcaoDoItem,
  opcoesAtivas,
  valorDaEquipe,
} from './item'
import { resumoDoOrcamento } from './resumo'
import {
  diasSemResposta,
  fraseDaPendencia,
  pendenciaDoOrcamento,
  type StatusCalculado,
  statusDoOrcamento,
  temCotacaoEstimada,
} from './status'
import { podeDigitarTotal } from './total'
import type { OrcamentoParaValidar, PadroesDoCartorio, PrazoTipo, ValoresCalculados } from './validacao'

export type AbaDoOrcamento = 'pendentes' | 'aguardando' | 'aprovados' | 'disponiveis' | 'liberados'

/** Abas na ordem da tela. "A faturar" entra na Fase 5 (docs/04). */
export const ABAS_DO_ORCAMENTO: readonly { aba: AbaDoOrcamento; rotulo: string }[] = [
  { aba: 'pendentes', rotulo: 'Pendentes' },
  { aba: 'aguardando', rotulo: 'Aguardando aprovação' },
  { aba: 'aprovados', rotulo: 'Aprovados' },
  { aba: 'disponiveis', rotulo: 'Disponível para liberar' },
  { aba: 'liberados', rotulo: 'Liberados' },
]

/** O job do orçamento aprovado, como a lista precisa dele (T-84). */
export interface JobDoOrcamentoNaLista {
  id: string
  /** `jobs.pronto_em` preenchido: a coordenação clicou "Disponível para liberar". */
  prontoMarcado: boolean
  /** Instante ISO de `jobs.liberado_em`. */
  liberadoEm: string | null
  cancelado: boolean
  /** Início do stand by aberto; nulo = o job não está parado. */
  standByDesde: DataISO | null
  motivoStandBy: string | null
  /**
   * Valor do job (`jobs.orcamento_aprovado ->> 'valor'`, T-162 M8): o orçamento aprovado mostra este, e não o total
   * gravado do pedido, que cai na hora ao tirar um arquivo e só vale para o job depois do "Cliente aprovou".
   * Ausente ou nulo = leitura que ainda não traz a cópia (mostra o total gravado, como antes).
   */
  valor?: Centavos | null
  /** Número da opção do job (`orcamento_aprovado ->> 'opcao_numero'`) quando o pedido tinha opções. */
  opcaoNumero?: number | null
  /** Há mudança no pedido aguardando o cliente (`job_mudancas` aguardando, T-162 C2). Ausente = não. */
  mudancaAguardando?: boolean
  /** "Valor do fornecedor a confirmar" (T-196, `avisosPorJob`). Ausente ou nulo = nada a confirmar. */
  valorAConfirmar?: string | null
}

/** Um orçamento como a lista precisa dele (a tela monta a partir das consultas). */
export interface EntradaDaLista {
  id: string
  numero: number | null
  /** Número antigo com "U" (texto), quando não há número novo. */
  numeroLegado: string | null
  validar: OrcamentoParaValidar
  consultorNome: string | null
  moeda: Moeda
  recebidoEm: DataISO | null
  /** Instante ISO de `enviado_em`. */
  enviadoEm: string | null
  /** Entrega: o prazo ao cliente, ou o prazo interno na falta dele. */
  entrega: { data: DataISO | null; hora: string | null; tipo: PrazoTipo | null }
  /** `orcamento_opcoes.total_sistema` na ordem das opções; nulo = sem total gravado. */
  totaisPorOpcao: readonly (Centavos | null)[]
  previa: boolean
  /** Instante ISO em que o documento final chegou, antes da aprovação. */
  documentoFinalEm: string | null
  /** Instante ISO em que o documento final foi confirmado no job; nulo ou sem job. */
  documentoFinalNoJobEm: string | null
  valorRevisto: boolean
  /** `orcamentos.consultor_id` (D1 da T-84). */
  consultorId: string | null
  /** `clientes.atendente_id` do cliente do orçamento (T-156). */
  atendenteDoClienteId: string | null
  /** O comercial dono do job está ausente (`comercialDoJobAusente`, T-156). */
  comercialDoJobAusente: boolean
  /** Nulo = o orçamento ainda não tem job. */
  job: JobDoOrcamentoNaLista | null
}

export interface ValorDaLista {
  /** Número da opção (1, 2, …) quando o cliente vai escolher; nulo no orçamento de valor único. */
  opcao: number | null
  /** Nulo = ainda sem valor. */
  valor: Centavos | null
}

export interface LinhaDaLista {
  id: string
  /** "34395"; o número antigo ("U123") quando é o caso. */
  numero: string
  numeroOrdem: number | null
  clienteNome: string
  consultorNome: string | null
  servico: string
  /** "Português → Inglês", ou vazio. */
  idiomas: string
  recebidoEm: DataISO | null
  entrega: EntradaDaLista['entrega']
  moeda: Moeda
  /** O que a linha mostra: no aprovado com job, o valor do job (T-162). */
  valores: ValorDaLista[]
  /**
   * Os valores pela conta do pedido, sem olhar o job: é o que o indicador "Valor orçado" soma, igual à Visão Geral e
   * ao Resumo do ano (decisão provisória do gerente, revisão C2 da T-162, 14/12/2026).
   */
  valoresDoPedido: ValorDaLista[]
  status: StatusCalculado
  /**
   * Texto da etiqueta: o orçamento aprovado mostra o que o consultor vê do job (D-11, T-84 R4): "Em andamento",
   * "Disponível para liberar" (só depois do clique da coordenação), "Stand by", "Liberado" ou "Cancelado" (T-77).
   */
  statusNaLista:
    | Exclude<StatusCalculado, 'Aprovado'>
    | 'Em andamento'
    | 'Disponível para liberar'
    | 'Stand by'
    | 'Liberado'
    | 'Cancelado'
  /** "Falta: ..." do orçamento que ainda não está pronto (T-193); nulo quando não falta nada. */
  falta: string | null
  /** A aba própria da linha. */
  aba: AbaDoOrcamento
  /** Todas as abas em que a linha aparece: o aprovado em andamento ou disponível está em "Aprovados" (protótipo `F0.apr`). */
  abas: AbaDoOrcamento[]
  /** Aprovado, com a coordenação já clicada e sem nada que impeça a liberação (R4, R6). */
  disponivelParaLiberar: boolean
  /** Para `podeLiberarNoResumo`: quem vê "Marcar como liberado" (R5) depende da pessoa, que só a tela conhece. */
  liberacao: JobResumidoParaLiberar | null
  /** Instante ISO de `jobs.liberado_em`; nulo = não liberado. */
  liberadoEm: string | null
  /** O job do orçamento aprovado, para as ações da linha. */
  jobId: string | null
  /** Início do stand by aberto do job (a liberação o encerra). */
  standByDesde: DataISO | null
  previa: boolean
  valorRevisto: boolean
  aguardandoDocumentoFinal: boolean
  valorEstimado: boolean
  /** Job ativo com mudança no pedido aguardando o cliente: marca discreta "aguardando cliente" (T-162 C2). */
  aguardandoCliente: boolean
  /** Job não cancelado com valor do fornecedor provisório (T-196): segue também no liberado. Nulo = não. */
  valorAConfirmar: string | null
  /** "sem resposta há X dias"; 0 = não aparece. */
  semRespostaDias: number
}

/**
 * O que mostrar no valor: um por opção; sem opções, o total digitado (se valer) ou o calculado. `porServico`:
 * orçamento no formato antigo (`opcoesPorServico`).
 */
export function valoresDaLista(
  itens: readonly ItemOrcamento[],
  comOpcoes: boolean,
  valorPorArquivo: boolean,
  totalManual: Centavos | null,
  totaisPorOpcao: readonly (Centavos | null)[],
  porServico = false,
): ValorDaLista[] {
  const ativas = opcoesAtivas(comOpcoes, itens, porServico)
  if (ativas) {
    return gruposDasOpcoes(itens, porServico).map((_, k) => ({ opcao: k + 1, valor: totaisPorOpcao[k] ?? null }))
  }
  const digitado = podeDigitarTotal(ativas, valorPorArquivo) ? totalManual : null
  return [{ opcao: null, valor: digitado ?? totaisPorOpcao[0] ?? null }]
}

/**
 * O que a linha do orçamento aprovado mostra no valor: o valor do job (a cópia congelada), quando a leitura o traz;
 * com opções, só o da opção do job. Sem job ou sem o valor, os valores do pedido (`valoresDaLista`).
 */
export function valoresComJob(
  valores: readonly ValorDaLista[],
  job: Pick<JobDoOrcamentoNaLista, 'valor' | 'opcaoNumero'> | null,
): ValorDaLista[] {
  if (job?.valor === undefined || job.valor === null) return [...valores]
  const comOpcoes = valores.some((v) => v.opcao !== null)
  return [{ opcao: comOpcoes ? (job.opcaoNumero ?? null) : null, valor: job.valor }]
}

/** Total do orçamento para os indicadores do dia: com opções, o menor das opções; opção sem valor conta zero. */
export function totalDaLinha(valores: readonly ValorDaLista[]): Centavos {
  return valores.length ? Math.min(...valores.map((v) => v.valor ?? 0)) : 0
}

/**
 * Valores que `statusDoOrcamento` pede, aproximados pelos totais gravados (ver o cabeçalho do arquivo).
 * Com opções, o total é o menor das opções e uma opção sem valor conta zero (`totalDoOrcamento`).
 */
export function valoresParaStatus(
  orc: OrcamentoParaValidar,
  valores: readonly ValorDaLista[],
  catalogo: CatalogoIdiomas,
): ValoresCalculados {
  const itens = aplicarHeranca(orc.itens)
  const total = Math.min(...valores.map((v) => v.valor ?? 0))
  const totalCalculado = valores.length ? total : 0
  const ativas = opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)
  return {
    subtotalDoItem: (indice) =>
      ativas ? (valores[opcaoDoItem(orc.itens, indice, orc.opcoesPorServico)]?.valor ?? 0) : totalCalculado,
    valorAoClienteDaCotacao: (indice, alvo) => {
      const it = itens[indice]
      if (!it) return null
      return valorDaEquipe(it, alvo, catalogo) ?? it.destinos[alvo]?.cotacao?.fornecedorValor ?? null
    },
    total: totalCalculado,
    totalCalculado,
  }
}

/**
 * Entrega mostrada na lista: o prazo ao cliente, ou o interno na falta dele. Com opções, cada uma tem o seu
 * prazo; a lista mostra o mais próximo.
 */
export function entregaDoOrcamento(o: {
  prazo: DataISO | null
  prazoCliente: DataISO | null
  prazoHora: string | null
  prazoTipo: PrazoTipo | null
  itens: readonly (ItemLigado & { prazoDaOpcao: { data: DataISO | null } })[]
  comOpcoes: boolean
  opcoesPorServico?: boolean
}): EntradaDaLista['entrega'] {
  const geral = o.prazoCliente ?? o.prazo
  if (geral) return { data: geral, hora: o.prazoHora, tipo: o.prazoTipo }
  if (opcoesAtivas(o.comOpcoes, o.itens, o.opcoesPorServico)) {
    const datas = o.itens.map((i) => i.prazoDaOpcao.data).filter((d): d is DataISO => !!d)
    if (datas.length) return { data: [...datas].sort()[0], hora: null, tipo: o.prazoTipo }
  }
  return { data: null, hora: null, tipo: null }
}

export function abaDoStatus(status: StatusCalculado): AbaDoOrcamento | null {
  if (status === 'Arquivado') return null
  if (status === 'Aprovado') return 'aprovados'
  if (status === 'Aguardando aprovação') return 'aguardando'
  return 'pendentes'
}

export interface ContextoDaLista {
  catalogo: CatalogoIdiomas
  padroesCartorio: PadroesDoCartorio
  /** Hoje, AAAA-MM-DD (fuso de São Paulo). */
  hoje: DataISO
  /** `configuracao_empresa.sem_resposta_dias`. */
  semRespostaDias: number
}

/** O que o consultor vê do job (`statusParaConsultor`): liberado, parado, disponível só depois do clique, ou em andamento. */
function statusDoJobNaLista(job: JobDoOrcamentoNaLista | null): LinhaDaLista['statusNaLista'] {
  if (!job) return 'Em andamento'
  if (job.liberadoEm !== null) return 'Liberado'
  if (job.cancelado) return 'Cancelado'
  if (job.standByDesde !== null) return 'Stand by'
  return job.prontoMarcado ? 'Disponível para liberar' : 'Em andamento'
}

/** Protótipo `vOrc` l. 685: "Aprovados" tem o que está em andamento ou disponível; "Liberados" só o liberado. */
function abasDaLinha(aba: AbaDoOrcamento, liberado: boolean, disponivel: boolean): AbaDoOrcamento[] {
  if (liberado) return ['liberados']
  if (aba !== 'aprovados') return [aba]
  return disponivel ? ['aprovados', 'disponiveis'] : ['aprovados']
}

/** Monta a linha; `null` quando o orçamento não aparece na lista (arquivado: vai para o Arquivo). */
export function linhaDaLista(e: EntradaDaLista, ctx: ContextoDaLista): LinhaDaLista | null {
  const orc = e.validar
  const valores = valoresDaLista(
    orc.itens,
    orc.comOpcoes,
    orc.valorPorArquivo,
    orc.totalManual,
    e.totaisPorOpcao,
    orc.opcoesPorServico,
  )
  const contexto = {
    catalogo: ctx.catalogo,
    padroesCartorio: ctx.padroesCartorio,
    valores: valoresParaStatus(orc, valores, ctx.catalogo),
  }
  const status = statusDoOrcamento(orc, contexto)
  const falta = pendenciaDoOrcamento(orc, contexto)
  const aba = abaDoStatus(status)
  if (!aba) return null
  const resumo = resumoDoOrcamento(orc.itens, orc.comOpcoes, ctx.catalogo, orc.opcoesPorServico)
  const enviadoEm = e.enviadoEm ? dataDeInstante(e.enviadoEm) : null
  const aprovado = status === 'Aprovado'
  const aguardandoDoc =
    aprovado &&
    aguardandoDocumentoFinal({
      previa: e.previa,
      recebidoNoJobEm: e.documentoFinalNoJobEm,
      recebidoNoOrcamentoEm: e.documentoFinalEm,
    })
  const job = aprovado ? e.job : null
  const liberacao: JobResumidoParaLiberar | null = job
    ? {
        prontoMarcado: job.prontoMarcado,
        liberado: job.liberadoEm !== null,
        cancelado: job.cancelado,
        aguardandoDocumentoFinal: aguardandoDoc,
        atendenteDoClienteId: e.atendenteDoClienteId,
        comercialDoJobAusente: e.comercialDoJobAusente,
      }
    : null
  const liberado = liberacao?.liberado === true
  const disponivel = liberacao !== null && disponivelNoResumo(liberacao)
  return {
    id: e.id,
    numero: e.numero !== null ? identificacaoPedido(e.numero, null) : (e.numeroLegado ?? ''),
    numeroOrdem: e.numero,
    clienteNome: orc.cliente.nome,
    consultorNome: e.consultorNome,
    servico: resumo.servico,
    idiomas: resumo.de && resumo.para ? `${resumo.de} → ${resumo.para}` : '',
    recebidoEm: e.recebidoEm,
    entrega: e.entrega,
    moeda: e.moeda,
    valores: valoresComJob(valores, job),
    valoresDoPedido: valores,
    status,
    statusNaLista: aprovado ? statusDoJobNaLista(job) : status,
    falta: falta && fraseDaPendencia(falta),
    aba: liberado ? 'liberados' : aba,
    abas: abasDaLinha(aba, liberado, disponivel),
    disponivelParaLiberar: disponivel,
    liberacao,
    liberadoEm: job?.liberadoEm ?? null,
    jobId: job?.id ?? null,
    standByDesde: job?.standByDesde ?? null,
    previa: e.previa,
    // A marca só vale enquanto é orçamento (protótipo l. 690).
    valorRevisto: e.valorRevisto && status !== 'Aprovado',
    aguardandoDocumentoFinal: aguardandoDoc,
    valorEstimado: temCotacaoEstimada(orc.itens),
    aguardandoCliente: job !== null && !liberado && !job.cancelado && job.mudancaAguardando === true,
    valorAConfirmar: job !== null && !job.cancelado ? (job.valorAConfirmar ?? null) : null,
    semRespostaDias: diasSemResposta(status, enviadoEm, ctx.hoje, ctx.semRespostaDias),
  }
}

/** Número maior primeiro; orçamento só com número antigo ("U…") vai para o fim, também do maior para o menor. */
function maiorNumeroPrimeiro(a: LinhaDaLista, b: LinhaDaLista): number {
  if (a.numeroOrdem !== null && b.numeroOrdem !== null) return b.numeroOrdem - a.numeroOrdem
  if (a.numeroOrdem !== null) return -1
  if (b.numeroOrdem !== null) return 1
  return b.numero.localeCompare(a.numero, 'pt-BR', { numeric: true })
}

export function ordenarPorNumero(linhas: readonly LinhaDaLista[]): LinhaDaLista[] {
  return [...linhas].sort(maiorNumeroPrimeiro)
}

export function contarPorAba(linhas: readonly LinhaDaLista[]): Record<AbaDoOrcamento, number> {
  const c: Record<AbaDoOrcamento, number> = { pendentes: 0, aguardando: 0, aprovados: 0, disponiveis: 0, liberados: 0 }
  for (const l of linhas) for (const a of l.abas) c[a]++
  return c
}

export type OrdemDosOrcamentos = 'numero' | 'entrega' | 'cliente'

/** As ordens da lista, a primeira é a de abrir a tela (T-150, C-04; mesmo desenho da aba Jobs). */
export const ORDENS_DOS_ORCAMENTOS: readonly { ordem: OrdemDosOrcamentos; rotulo: string }[] = [
  { ordem: 'numero', rotulo: 'Nº do orçamento' },
  { ordem: 'entrega', rotulo: 'Entrega' },
  { ordem: 'cliente', rotulo: 'Cliente (A–Z)' },
]

/**
 * Busca (número, cliente, serviço e consultor; sem diferença de maiúscula ou acento) e ordem da lista. Em "Entrega",
 * a mais próxima primeiro e quem não tem data no fim; na aba "Liberados" (`maisRecentePrimeiro`), a mais recente
 * primeiro, como a aba Jobs. Empate pelo número maior.
 */
export function buscarEOrdenarOrcamentos(
  linhas: readonly LinhaDaLista[],
  busca: string,
  ordem: OrdemDosOrcamentos = 'numero',
  maisRecentePrimeiro = false,
): LinhaDaLista[] {
  const q = normalizarBusca(busca)
  const lista = q
    ? linhas.filter((l) =>
        normalizarBusca(`${l.numero} ${l.clienteNome} ${l.servico} ${l.consultorNome ?? ''}`).includes(q),
      )
    : [...linhas]
  if (ordem === 'numero') return lista.sort(maiorNumeroPrimeiro)
  if (ordem === 'cliente') {
    return lista.sort(
      (a, b) =>
        a.clienteNome.localeCompare(b.clienteNome, 'pt-BR', { sensitivity: 'base' }) || maiorNumeroPrimeiro(a, b),
    )
  }
  const chave = (l: LinhaDaLista) => `${l.entrega.data}T${l.entrega.hora ?? '00:00'}`
  return lista.sort((a, b) => {
    // Sem data de entrega sempre no fim, em qualquer sentido.
    if (a.entrega.data === null || b.entrega.data === null) {
      if (a.entrega.data === b.entrega.data) return maiorNumeroPrimeiro(a, b)
      return a.entrega.data === null ? 1 : -1
    }
    const c = chave(a).localeCompare(chave(b))
    return (maisRecentePrimeiro ? -c : c) || maiorNumeroPrimeiro(a, b)
  })
}
