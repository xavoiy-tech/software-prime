/**
 * Resumo do job (T-69, N-37). docs/04 "Orçamento prévio"; docs/05 "Liberação" 4; protótipo `jobResumo` l. 929,
 * `orgLista`/`orgNovo` l. 1578 e `docFinalJob` l. 1713.
 *
 * Funções puras: quando aparecem as duas faixas (documento final e conferência "Job criado"), o prazo ao cliente
 * e o bloco de cada serviço aprovado. A entrada não tem valores, para o resumo do executor (N-47) reaproveitar.
 */

import { paginasUsadas } from '../arquivos'
import type { DataISO } from '../diasUteis'
import type { Perfil } from '../equipe'
import { laudas } from '../laudas'
import {
  type CatalogoIdiomas,
  type ItemOrcamento,
  NOME_DA_FORMATACAO,
  nomeDoIdioma,
  rotuloDoServico,
  usaSoOrigem,
} from '../orcamento/item'
import { PERFIS_DA_APROVACAO } from './aprovacao'
import { nomeOrg, nomesDosArquivos } from './jobCriado'

// ---------------------------------------------------------------------------
// Documento final do orçamento prévio (R8, R10)

export interface DocumentoFinal {
  previa: boolean
  /** `jobs.documento_final_recebido_em`: confirmado depois da aprovação. */
  recebidoNoJobEm: string | null
  /** `orcamentos.documento_final_em`: chegou antes da aprovação. */
  recebidoNoOrcamentoEm: string | null
}

export function aguardandoDocumentoFinal(d: DocumentoFinal): boolean {
  return d.previa && !d.recebidoNoJobEm && !d.recebidoNoOrcamentoEm
}

export interface SituacaoDoJob {
  liberado: boolean
  cancelado: boolean
}

export function mostraFaixaDoDocumentoFinal(d: DocumentoFinal & SituacaoDoJob): boolean {
  return aguardandoDocumentoFinal(d) && !d.liberado && !d.cancelado
}

export function podeConfirmarDocumentoFinal(perfil: Perfil | null): boolean {
  return perfil !== null && PERFIS_DA_APROVACAO.marcar_documento_final_recebido.includes(perfil)
}

// ---------------------------------------------------------------------------
// Conferência "Job criado" pela metade (R11)

export function faltaConferirJobCriado(
  j: SituacaoDoJob & { arquivosRenomeados: boolean; pastaTransferida: boolean },
): boolean {
  if (j.liberado || j.cancelado) return false
  return !j.arquivosRenomeados || !j.pastaTransferida
}

// ---------------------------------------------------------------------------
// Prazos (R4)

/** O prazo para o cliente só aparece quando existe e é diferente do prazo de entrega. */
export function prazoParaCliente(prazo: DataISO | null, prazoCliente: DataISO | null): DataISO | null {
  return prazoCliente && prazoCliente !== prazo ? prazoCliente : null
}

// ---------------------------------------------------------------------------
// Um bloco por item aprovado (R5, R6)

export interface ItemDoResumo
  extends Pick<
    ItemOrcamento,
    | 'id'
    | 'servico'
    | 'idiomaOrigem'
    | 'dupla'
    | 'palavras'
    | 'paginas'
    | 'formatacao'
    | 'imagens'
    | 'entrega'
    | 'legenda'
    | 'legendaTipo'
  > {
  destinos: readonly { idioma: string | null }[]
  /**
   * `chave`: identidade do nome só para numerar os arquivos ORG (executor: o nome dos arquivos de outros serviços não
   * chega, mas a chave diz quais são o mesmo arquivo). Sem chave vale o nome.
   */
  arquivos: readonly { nome: string; paginas: number | null; selecaoPaginas: string; chave?: string | null }[]
}

export interface BlocoDoResumo {
  id: string
  /** "Tradução Simples"; com 2 ou mais itens, "1. Tradução Simples". */
  titulo: string
  /** "Inglês → Português, Inglês → Espanhol"; revisão e transcrição, só a origem. Vazio = sem idioma. */
  idiomas: string
  /** Nulos = o campo não aparece. */
  arquivos: number | null
  paginas: number | null
  palavras: number | null
  laudas: number | null
  /** "—" quando não há. */
  formatacao: string
  entrega: string | null
  nomesOrg: string[]
}

function idiomasDoItem(item: ItemDoResumo, catalogo: CatalogoIdiomas): string {
  const origem = item.idiomaOrigem ? nomeDoIdioma(catalogo, item.idiomaOrigem) : ''
  const destinos = item.destinos.map((d) => d.idioma).filter((x): x is string => !!x)
  if (usaSoOrigem(item.servico) || destinos.length === 0) return origem
  return destinos.map((d) => `${origem || '—'} → ${nomeDoIdioma(catalogo, d)}`).join(', ')
}

function formatacaoDoItem(item: ItemDoResumo): string {
  const f = item.formatacao
  if (!f || f === 'nao_aplicavel') return '—'
  const nome = NOME_DA_FORMATACAO[f]
  const n = item.imagens ?? 0
  if ((f !== 'imagens_diagramadas' && f !== 'imagens_texto_corrido') || n <= 0) return nome
  return `${nome} · ${n.toLocaleString('pt-BR')} ${n === 1 ? 'imagem' : 'imagens'}`
}

function entregaDoItem(item: ItemDoResumo): string | null {
  const partes: string[] = []
  if (item.servico === 'juramentada' && item.entrega) partes.push(item.entrega === 'digital' ? 'Digital' : 'Físico')
  if (item.legenda) {
    const tipo = item.legendaTipo === 'srt' ? ' (SRT)' : item.legendaTipo === 'queimada' ? ' (queimada)' : ''
    partes.push(`com legendagem${tipo}`)
  }
  return partes.length ? partes.join(' · ') : null
}

const positivo = (n: number | null): number | null => (n !== null && n > 0 ? n : null)

/** Chave de cada arquivo com nome ou chave, na ordem dos itens, sem repetir (o repetido mantém o número). */
function chavesDosArquivos(itens: readonly ItemDoResumo[]): string[] {
  const chaves: string[] = []
  for (const it of itens) {
    for (const a of it.arquivos) {
      const chave = a.chave || a.nome
      if (chave && !chaves.includes(chave)) chaves.push(chave)
    }
  }
  return chaves
}

/**
 * `itens` = só os da opção aprovada, na ordem do orçamento. `itensParaNumerar`: os itens do job inteiro, quando
 * `itens` é só um recorte (o executor vê só os serviços dele, T-124) e a numeração ORG precisa ser a do job todo.
 */
export function blocosDoResumo(
  itens: readonly ItemDoResumo[],
  numeroDoJob: number,
  catalogo: CatalogoIdiomas,
  itensParaNumerar: readonly ItemDoResumo[] = itens,
): BlocoDoResumo[] {
  // Numeração ORG única sobre todos os itens: o arquivo repetido mantém o número (a mesma da janela "Job criado").
  const todos = chavesDosArquivos(itensParaNumerar)
  return itens.map((item, n) => {
    // O rótulo só lê o idioma de cada destino.
    const rotulo = rotuloDoServico(item as unknown as Parameters<typeof rotuloDoServico>[0])
    const nomes = nomesDosArquivos({ comOpcoes: false, itens: [item] }, null)
    const chaveDoNome = new Map(item.arquivos.map((a) => [a.nome, a.chave || a.nome] as const))
    const palavras = positivo(item.palavras)
    return {
      id: item.id,
      titulo: itens.length > 1 ? `${n + 1}. ${rotulo}` : rotulo,
      idiomas: idiomasDoItem(item, catalogo),
      arquivos: positivo(nomes.length),
      paginas: positivo(item.paginas) ?? positivo(item.arquivos.reduce((s, a) => s + paginasUsadas(a), 0)),
      palavras,
      laudas: palavras === null ? null : laudas(palavras),
      formatacao: formatacaoDoItem(item),
      entrega: entregaDoItem(item),
      nomesOrg: nomes.map((nome) => nomeOrg(numeroDoJob, todos.indexOf(chaveDoNome.get(nome) ?? nome), nome)),
    }
  })
}
