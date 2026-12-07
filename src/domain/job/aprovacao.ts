/**
 * Aprovação do orçamento vira job (T-63, N-31): o que a tela monta e manda para `aprovar_orcamento`, e as regras
 * que a janela "Job criado" usa (quem pode desfazer, nome dos arquivos ORG).
 *
 * Fontes: docs/04 "Numeração", "Prazo" e "Fluxo e botões" (itens 3 a 5); docs/05 "Do orçamento ao job";
 * docs/14 §6 e §12; protótipo `aprova` l. 885, `cotProcs` l. 886, `cotPzD` l. 248, `aprovaOpc` l. 1779,
 * `paCancel` l. 1765, `desaprova` l. 1706, `orgNovo` l. 1579.
 *
 * O banco (D1 da spec) confere fatos e grava; quem calcula etapas, prazo, executor da cotação e valor aprovado é
 * esta camada (AGENTS.md regra 2). Tudo puro: sem Supabase, sem relógio (a data da aprovação entra por argumento).
 */

import { tipoDeArquivo } from '../arquivos'
import { baseDeContagem, type Calendario, type DataISO, somarDiasUteis } from '../diasUteis'
import { type Centavos, paraNumericBanco } from '../dinheiro'
import type { Perfil } from '../equipe'
import {
  type EtapaGerada,
  gerarEtapas,
  type IdiomaParaEtapas,
  type ItemParaEtapas,
  type TipoEtapaParaGeracao,
} from '../etapas'
import type { ItemGravavel, NumericTexto, OrcamentoGravavel } from '../orcamento/gravacao'
import { type CatalogoIdiomas, opcoesAtivas, vaiParaCotacao } from '../orcamento/item'
import type { TotalDoOrcamento } from '../orcamento/opcoes'
import { ehSoInterpretacao, type ParametrosPrazo, prazoNaAprovacao, prazoSoInterpretacao } from '../prazo-orcamento'

// ---------------------------------------------------------------------------
// Quem pode (provisório até a rodada N-03; docs/03)

/** As quatro funções do banco desta tarefa, com o nome que têm lá. */
export const FUNCOES_DA_APROVACAO = [
  'aprovar_orcamento',
  'desfazer_aprovacao',
  'confirmar_job_criado',
  'marcar_documento_final_recebido',
] as const

export type FuncaoDaAprovacao = (typeof FUNCOES_DA_APROVACAO)[number]

const COORDENACAO_E_COMERCIAL: readonly Perfil[] = ['coordenacao', 'comercial']

/**
 * Quem passa da conferência de perfil em cada função (o banco ainda confere estado e, no comercial, se foi ele
 * quem aprovou). O teste de permissão contra o banco lê esta mesma tabela.
 */
export const PERFIS_DA_APROVACAO: Readonly<Record<FuncaoDaAprovacao, readonly Perfil[]>> = {
  aprovar_orcamento: COORDENACAO_E_COMERCIAL,
  desfazer_aprovacao: COORDENACAO_E_COMERCIAL,
  confirmar_job_criado: COORDENACAO_E_COMERCIAL,
  marcar_documento_final_recebido: COORDENACAO_E_COMERCIAL,
}

// ---------------------------------------------------------------------------
// Itens que vão para o job (R5)

/**
 * Pergunta 1 à Fernanda (T-63): quando o cliente escolhe a opção de um "+ idioma" de origem ou de uma etapa da
 * versão dupla, o job leva também o serviço ligado? Provisório = protótipo (`aprovaOpc`): não, só o da opção.
 * O banco já aceita os ligados; a resposta "sim" é só trocar esta constante.
 */
export const LEVAR_ITENS_LIGADOS = false

export interface ItemParaAprovacao {
  id: string
  opcaoId: string
  /** "+ idioma" de origem: id do item principal. */
  itemOrigemDeId: string | null
  /** Versão dupla: as duas etapas têm o mesmo grupo. */
  duplaGrupo: string | null
}

/**
 * Ids dos itens que vão para o job, na ordem da lista: os da opção escolhida (sem opções, a opção única tem
 * todos). Com `levarLigados`, também os itens ligados a eles pelo "+ idioma" (nos dois sentidos) ou pela versão
 * dupla.
 */
export function itensDaAprovacao(
  itens: readonly ItemParaAprovacao[],
  opcaoId: string,
  levarLigados: boolean = LEVAR_ITENS_LIGADOS,
): string[] {
  const escolhidos = itens.filter((i) => i.opcaoId === opcaoId)
  if (!levarLigados) return escolhidos.map((i) => i.id)
  const ids = new Set(escolhidos.map((i) => i.id))
  const origens = new Set(escolhidos.map((i) => i.itemOrigemDeId).filter((x): x is string => !!x))
  const grupos = new Set(escolhidos.map((i) => i.duplaGrupo).filter((x): x is string => !!x))
  return itens
    .filter(
      (i) =>
        ids.has(i.id) ||
        origens.has(i.id) ||
        (i.itemOrigemDeId !== null && ids.has(i.itemOrigemDeId)) ||
        (i.duplaGrupo !== null && grupos.has(i.duplaGrupo)),
    )
    .map((i) => i.id)
}

// ---------------------------------------------------------------------------
// Item da tela → item da geração de etapas

/** O item do formulário no formato de `gerarEtapas` (tipo de cada arquivo pelo nome; extras de entrega). */
export function itemParaEtapas(item: ItemGravavel): ItemParaEtapas {
  return {
    id: item.id,
    servico: item.servico,
    idiomaOrigem: item.idiomaOrigem,
    destinos: item.destinos.map((d) => ({ id: d.id })),
    formatacao: item.formatacao,
    arquivos: item.arquivos.map((a) => ({ audioVideo: tipoDeArquivo(a.nome).audioOuVideo })),
    legendagem: item.legenda,
    legendaAntes: item.legendaAntes,
    mesmoArquivoAnterior: item.mesmoArquivoAnterior,
    duplaGrupo: item.dupla?.grupo ?? null,
    entrega: {
      reconhecimentoFirma: item.extras.reconhecimento !== null,
      apostilamento: item.extras.apostila !== null,
      cdt: item.extras.cdt !== null,
    },
  }
}

// ---------------------------------------------------------------------------
// Executor e prazo da cotação (R7)

export interface EtapaParaAprovar extends EtapaGerada {
  /** O fornecedor da cotação do destino da etapa (por id, nunca por nome: bug 10). */
  executorId: string | null
  /** Dia da aprovação + prazo do fornecedor em dias úteis (sem a folga do orçamento). */
  prazo: DataISO | null
}

/** Serviços sem par em que a revisão é o trabalho do fornecedor (protótipo `MONO` l. 152). */
const SERVICOS_SEM_TRADUCAO: ReadonlySet<ItemGravavel['servico']> = new Set(['revisao', 'transcricao'])

/**
 * Preenche executor e prazo da parte a partir da cotação (protótipo `cotProcs`): só na TRD, e na REV quando o
 * serviço é Revisão ou Transcrição; só se o destino da etapa vai para cotação (`vaiParaCotacao`) e a cotação tem
 * fornecedor. O executor entra só se o fornecedor está ativo; o prazo (só com prazo do fornecedor maior que zero)
 * entra mesmo com o fornecedor desativado, como no protótipo, e a coordenação realoca. Custo da cotação não entra
 * (D-07). A moeda da cotação não importa aqui.
 */
export function preencherPelaCotacao(
  etapas: readonly EtapaGerada[],
  itens: readonly ItemGravavel[],
  catalogo: CatalogoIdiomas,
  fornecedoresAtivos: ReadonlySet<string>,
  dataAprovacao: DataISO,
  cal: Calendario,
): EtapaParaAprovar[] {
  const porId = new Map(itens.map((i) => [i.id, i]))
  const base = baseDeContagem(dataAprovacao, cal)
  return etapas.map((etapa) => {
    const vazio: EtapaParaAprovar = { ...etapa, executorId: null, prazo: null }
    const item = porId.get(etapa.itemId)
    if (!item || etapa.destinoId === null) return vazio
    const recebe = etapa.etapaCod === 'TRD' || (etapa.etapaCod === 'REV' && SERVICOS_SEM_TRADUCAO.has(item.servico))
    if (!recebe) return vazio
    const alvo = item.destinos.findIndex((d) => d.id === etapa.destinoId)
    if (alvo < 0 || !vaiParaCotacao(item, alvo, catalogo)) return vazio
    const cotacao = item.destinos[alvo]?.cotacao
    if (!cotacao?.fornecedorId) return vazio
    const dias = cotacao.fornecedorPrazoDu
    return {
      ...etapa,
      executorId: fornecedoresAtivos.has(cotacao.fornecedorId) ? cotacao.fornecedorId : null,
      prazo: dias !== null && Number.isSafeInteger(dias) && dias > 0 ? somarDiasUteis(base, dias, cal) : null,
    }
  })
}

// ---------------------------------------------------------------------------
// Valor aprovado (R11)

/**
 * O valor que o cliente aprovou: com opções ativas, o calculado da opção escolhida (não o menor); sem opções, o
 * total final (o digitado à mão, se vale). Zero é válido. Em centavos, na moeda do orçamento (`total.moeda`).
 */
export function valorAprovado(total: TotalDoOrcamento, indiceDaOpcao: number | null): Centavos {
  if (indiceDaOpcao === null || total.blocos.length < 2) return total.total
  const bloco = total.blocos[indiceDaOpcao]
  if (!bloco) throw new RangeError(`Opção ${indiceDaOpcao + 1} não existe no orçamento.`)
  return bloco.calculado
}

// ---------------------------------------------------------------------------
// O envio de aprovar_orcamento

export interface EtapaEnvio {
  item_id: string
  destino_id: string | null
  cadeia: number
  ordem: number
  etapa_cod: string
  executor_id: string | null
  prazo: DataISO | null
}

export interface PrazoEnvio {
  prazo: DataISO | null
  /** "HH:MM". */
  prazo_hora: string | null
  prazo_cliente: DataISO | null
}

/** Argumentos de `aprovar_orcamento`, com os nomes do banco. */
export interface EnvioAprovacao {
  p_orcamento_id: string
  p_opcao_id: string
  p_etapas: EtapaEnvio[]
  p_prazo: PrazoEnvio
  /** Texto decimal exato, 2 casas ("0.00"). */
  p_valor: NumericTexto
  p_atualizado_em_esperado: string | null
}

export interface EntradaDaAprovacao {
  /** O orçamento como está gravado (id, ids das opções e `atualizadoEm` da última gravação). */
  orc: OrcamentoGravavel
  /** Posição do item escolhido, com opções ativas; sem opções, ignorado. */
  indiceDaOpcao: number | null
  catalogo: CatalogoIdiomas
  idiomas: readonly IdiomaParaEtapas[]
  tiposEtapa: readonly TipoEtapaParaGeracao[]
  /** Ids das pessoas ativas (o fornecedor desativado não vira executor). */
  fornecedoresAtivos: ReadonlySet<string>
  /** Dia da aprovação (São Paulo). */
  dataAprovacao: DataISO
  cal: Calendario
  parametros: ParametrosPrazo
  /** `totalDoOrcamento` dos itens do orçamento inteiro. */
  total: TotalDoOrcamento
  /** Prazo informado por quem aprova, quando a primeira chamada devolveu `falta: 'prazo'`. */
  prazoInformado?: { prazo: DataISO; prazoHora: string | null; prazoCliente: DataISO | null } | null
}

export type ResultadoDaAprovacao = { ok: true; envio: EnvioAprovacao } | { ok: false; falta: 'prazo' }

/**
 * Junta tudo o que `aprovar_orcamento` recebe: itens da opção, etapas geradas uma vez com executor e prazo da
 * cotação, prazo do job recontado do dia da aprovação (R8) e o valor aprovado. Quando o prazo do job fica vazio e
 * o job não é só de interpretação (ex.: opção escolhida sem prazo), devolve `falta: 'prazo'`: a tela pede o prazo
 * e chama de novo com `prazoInformado`. Erros de programação (orçamento sem id, opção inexistente) lançam.
 */
export function montarAprovacao(e: EntradaDaAprovacao): ResultadoDaAprovacao {
  const { orc } = e
  if (!orc.id) throw new Error('Salve o orçamento antes de aprovar.')
  const ativas = opcoesAtivas(orc.comOpcoes, orc.itens)
  if (ativas && (e.indiceDaOpcao === null || !orc.itens[e.indiceDaOpcao])) {
    throw new RangeError('Escolha a opção que o cliente aprovou.')
  }
  const indice = ativas ? (e.indiceDaOpcao as number) : null
  const opcaoId = orc.idsDasOpcoes[indice ?? 0]
  if (!opcaoId) throw new Error('O orçamento precisa estar salvo com as opções antes de aprovar.')

  const linhas: ItemParaAprovacao[] = orc.itens.map((it, k) => ({
    id: it.id,
    opcaoId: (ativas ? orc.idsDasOpcoes[k] : orc.idsDasOpcoes[0]) ?? '',
    itemOrigemDeId: it.origemExtraDe,
    duplaGrupo: it.dupla?.grupo ?? null,
  }))
  const ids = new Set(itensDaAprovacao(linhas, opcaoId))
  const itens = orc.itens.filter((it) => ids.has(it.id))

  const geradas = gerarEtapas(itens.map(itemParaEtapas), e.idiomas, e.tiposEtapa)
  const etapas = preencherPelaCotacao(geradas, itens, e.catalogo, e.fornecedoresAtivos, e.dataAprovacao, e.cal)

  let prazo: PrazoEnvio
  if (ehSoInterpretacao(itens)) {
    const p = prazoSoInterpretacao(itens.flatMap((it) => it.eventos))
    prazo = { prazo: p?.prazo ?? null, prazo_hora: p?.prazoHora ?? null, prazo_cliente: null }
  } else if (e.prazoInformado) {
    prazo = {
      prazo: e.prazoInformado.prazo,
      prazo_hora: e.prazoInformado.prazoHora,
      prazo_cliente: e.prazoInformado.prazoCliente,
    }
  } else {
    const escolhido = indice === null ? null : orc.itens[indice]
    const p = prazoNaAprovacao(
      {
        tipo: orc.prazoTipo,
        prazoDias: orc.prazoDias,
        prazo: orc.prazo,
        prazoHora: orc.prazoHora,
        prazoCliente: orc.prazoCliente,
        opcao: escolhido ? { prazoDias: escolhido.prazoDaOpcao.dias, prazo: escolhido.prazoDaOpcao.data } : null,
      },
      e.dataAprovacao,
      e.parametros,
      e.cal,
    )
    if (!p.prazo) return { ok: false, falta: 'prazo' }
    prazo = { prazo: p.prazo, prazo_hora: p.prazoHora, prazo_cliente: p.prazoCliente }
  }

  return {
    ok: true,
    envio: {
      p_orcamento_id: orc.id,
      p_opcao_id: opcaoId,
      p_etapas: etapas.map((x) => ({
        item_id: x.itemId,
        destino_id: x.destinoId,
        cadeia: x.cadeia,
        ordem: x.ordem,
        etapa_cod: x.etapaCod,
        executor_id: x.executorId,
        prazo: x.prazo,
      })),
      p_prazo: prazo,
      p_valor: paraNumericBanco(valorAprovado(e.total, indice), 2),
      p_atualizado_em_esperado: orc.atualizadoEm,
    },
  }
}

// ---------------------------------------------------------------------------
// Desfazer a aprovação (R15, R16): espelho do banco para esconder o botão

export interface SituacaoParaDesfazer {
  perfil: Perfil | null
  /** O login atual é quem aprovou o job. */
  aprovadoPorMim: boolean
  /** A janela "Job criado" já foi fechada (arquivos renomeados e pasta transferida confirmados). */
  janelaConfirmada: boolean
  desfeita: boolean
  cancelado: boolean
  liberado: boolean
  /** Alguma parte de etapa não desfeita já foi concluída (iniciada e não concluída não impede). */
  temParteConcluida: boolean
}

/**
 * "Cancelar aprovação" / "Voltar para orçamento": a coordenação sempre; o comercial só o job que ele aprovou e
 * enquanto a janela "Job criado" não foi fechada. Nunca em job desfeito, cancelado, liberado ou com parte
 * concluída. Quem garante é o banco (`desfazer_aprovacao`).
 */
export function podeDesfazerAprovacao(s: SituacaoParaDesfazer): boolean {
  if (s.desfeita || s.cancelado || s.liberado || s.temParteConcluida) return false
  if (s.perfil === 'coordenacao') return true
  return s.perfil === 'comercial' && s.aprovadoPorMim && !s.janelaConfirmada
}

// ---------------------------------------------------------------------------
// Nome dos arquivos do cliente (R22; nunca gravado)

/** `ORG_01_<job>_<nome original>` (protótipo `orgNovo` l. 1579); `indice` começa em 0. */
export function nomeOrg(numeroJob: number | string, nomeOriginal: string, indice: number): string {
  return `ORG_${String(indice + 1).padStart(2, '0')}_${numeroJob}_${nomeOriginal}`
}
