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
import { aguardandoDocumentoFinal } from '../job/resumo'
import { identificacaoPedido } from '../numeracao'
import { type CatalogoIdiomas, type ItemOrcamento, opcoesAtivas } from './item'
import { resumoDoOrcamento } from './resumo'
import { diasSemResposta, type StatusCalculado, statusDoOrcamento, temCotacaoEstimada } from './status'
import { podeDigitarTotal } from './total'
import type { OrcamentoParaValidar, PadroesDoCartorio, PrazoTipo, ValoresCalculados } from './validacao'

export type AbaDoOrcamento = 'pendentes' | 'aguardando' | 'aprovados'

/** Abas na ordem da tela. Disponível para liberar, Liberados e A faturar entram nas Fases 3 e 5 (docs/04). */
export const ABAS_DO_ORCAMENTO: readonly { aba: AbaDoOrcamento; rotulo: string }[] = [
  { aba: 'pendentes', rotulo: 'Pendentes' },
  { aba: 'aguardando', rotulo: 'Aguardando aprovação' },
  { aba: 'aprovados', rotulo: 'Aprovados' },
]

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
  valores: ValorDaLista[]
  status: StatusCalculado
  /** Texto da etiqueta: o orçamento aprovado mostra "Em andamento" (D-11). */
  statusNaLista: Exclude<StatusCalculado, 'Aprovado'> | 'Em andamento'
  aba: AbaDoOrcamento
  previa: boolean
  valorRevisto: boolean
  aguardandoDocumentoFinal: boolean
  valorEstimado: boolean
  /** "sem resposta há X dias"; 0 = não aparece. */
  semRespostaDias: number
}

/** O que mostrar no valor: um por opção; sem opções, o total digitado (se valer) ou o calculado. */
export function valoresDaLista(
  itens: readonly ItemOrcamento[],
  comOpcoes: boolean,
  valorPorArquivo: boolean,
  totalManual: Centavos | null,
  totaisPorOpcao: readonly (Centavos | null)[],
): ValorDaLista[] {
  if (opcoesAtivas(comOpcoes, itens)) {
    return itens.map((_, k) => ({ opcao: k + 1, valor: totaisPorOpcao[k] ?? null }))
  }
  const digitado = podeDigitarTotal(comOpcoes, itens, valorPorArquivo) ? totalManual : null
  return [{ opcao: null, valor: digitado ?? totaisPorOpcao[0] ?? null }]
}

/** Total do orçamento para os indicadores do dia: com opções, o menor das opções; opção sem valor conta zero. */
export function totalDaLinha(valores: readonly ValorDaLista[]): Centavos {
  return valores.length ? Math.min(...valores.map((v) => v.valor ?? 0)) : 0
}

/**
 * Valores que `statusDoOrcamento` pede, aproximados pelos totais gravados (ver o cabeçalho do arquivo).
 * Com opções, o total é o menor das opções e uma opção sem valor conta zero (`totalDoOrcamento`).
 */
export function valoresParaStatus(orc: OrcamentoParaValidar, valores: readonly ValorDaLista[]): ValoresCalculados {
  const total = Math.min(...valores.map((v) => v.valor ?? 0))
  const totalCalculado = valores.length ? total : 0
  const ativas = opcoesAtivas(orc.comOpcoes, orc.itens)
  return {
    subtotalDoItem: (indice) => (ativas ? (valores[indice]?.valor ?? 0) : totalCalculado),
    valorAoClienteDaCotacao: (indice, alvo) => orc.itens[indice]?.destinos[alvo]?.cotacao?.fornecedorValor ?? null,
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
  itens: readonly { prazoDaOpcao: { data: DataISO | null } }[]
  comOpcoes: boolean
}): EntradaDaLista['entrega'] {
  const geral = o.prazoCliente ?? o.prazo
  if (geral) return { data: geral, hora: o.prazoHora, tipo: o.prazoTipo }
  if (opcoesAtivas(o.comOpcoes, o.itens)) {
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

/** Monta a linha; `null` quando o orçamento não aparece na lista (arquivado: vai para o Arquivo). */
export function linhaDaLista(e: EntradaDaLista, ctx: ContextoDaLista): LinhaDaLista | null {
  const orc = e.validar
  const valores = valoresDaLista(orc.itens, orc.comOpcoes, orc.valorPorArquivo, orc.totalManual, e.totaisPorOpcao)
  const status = statusDoOrcamento(orc, {
    catalogo: ctx.catalogo,
    padroesCartorio: ctx.padroesCartorio,
    valores: valoresParaStatus(orc, valores),
  })
  const aba = abaDoStatus(status)
  if (!aba) return null
  const resumo = resumoDoOrcamento(orc.itens, orc.comOpcoes, ctx.catalogo)
  const enviadoEm = e.enviadoEm ? dataDeInstante(e.enviadoEm) : null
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
    valores,
    status,
    statusNaLista: status === 'Aprovado' ? 'Em andamento' : status,
    aba,
    previa: e.previa,
    // A marca só vale enquanto é orçamento (protótipo l. 690).
    valorRevisto: e.valorRevisto && status !== 'Aprovado',
    aguardandoDocumentoFinal:
      status === 'Aprovado' &&
      aguardandoDocumentoFinal({
        previa: e.previa,
        recebidoNoJobEm: e.documentoFinalNoJobEm,
        recebidoNoOrcamentoEm: e.documentoFinalEm,
      }),
    valorEstimado: temCotacaoEstimada(orc.itens),
    semRespostaDias: diasSemResposta(status, enviadoEm, ctx.hoje, ctx.semRespostaDias),
  }
}

/** Número maior primeiro; orçamento só com número antigo ("U…") vai para o fim, também do maior para o menor. */
export function ordenarPorNumero(linhas: readonly LinhaDaLista[]): LinhaDaLista[] {
  return [...linhas].sort((a, b) => {
    if (a.numeroOrdem !== null && b.numeroOrdem !== null) return b.numeroOrdem - a.numeroOrdem
    if (a.numeroOrdem !== null) return -1
    if (b.numeroOrdem !== null) return 1
    return b.numero.localeCompare(a.numero, 'pt-BR', { numeric: true })
  })
}

export function contarPorAba(linhas: readonly LinhaDaLista[]): Record<AbaDoOrcamento, number> {
  const c: Record<AbaDoOrcamento, number> = { pendentes: 0, aguardando: 0, aprovados: 0 }
  for (const l of linhas) c[l.aba]++
  return c
}
