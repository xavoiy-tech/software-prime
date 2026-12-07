/**
 * Orçamento prévio e "Recebi o documento final" na tela (T-59, R1 a R12). docs/04 "Orçamento prévio";
 * protótipo `prevHtml` l. 423, `pvTot` l. 425, `pvAdd`/`pvRm` l. 1710–1711, `docFinal` l. 1712,
 * `salvaPed` l. 1821.
 *
 * Funções puras. Dinheiro em centavos (nunca float; a tolerância de 0,004 do protótipo vira "1 centavo").
 * As leituras usadas fora da tela (valor, texto, gravação) estão em `previa.ts`.
 */

import { type Centavos, type Moeda, paraNumericBanco } from '../dinheiro'
import type { Perfil } from '../equipe'
import { formatarDinheiro } from '../formato'
import type { CalculoDoOrcamento } from './calculo'
import type { EstadoDoFormulario, ResultadoDaAcao } from './formulario'
import { envioDoFormulario } from './formularioGravacao'
import type { DadosSalvarOrcamento, ItemGravavel, PaginaPrevista } from './gravacao'
import { itemAceitaPaginasPrevistas, palavrasPrevistasDoItem } from './previa'
import { centesimosDeLaudas } from './quantidade'
import { perfilPode } from './transicoes'

export { itemAceitaPaginasPrevistas, palavrasPrevistasDoItem }

const resultado = (estado: EstadoDoFormulario): ResultadoDaAcao => ({ estado, aviso: null })

function semPaginasPrevistas(itens: readonly ItemGravavel[]): ItemGravavel[] {
  return itens.map((it) => (it.paginasPrevistas.length ? { ...it, paginasPrevistas: [] } : it))
}

// ---------------------------------------------------------------------------
// A caixa "Orçamento prévio" (R1, R4)

/**
 * A caixa some entre o "Recebi o documento final" e a gravação e depois de registrado: o botão não voltaria e o
 * job não esperaria o documento (provisório; um segundo ciclo pede decisão e mudança no banco). Só continua para
 * desmarcar um orçamento que já venha gravado como prévio e com o documento registrado.
 */
export function mostraCaixaDaPrevia(estado: EstadoDoFormulario): boolean {
  if (estado.documentoFinal) return false
  return estado.orc.previa || !estado.orc.marcos.documentoFinalEm
}

/**
 * Marca ou desmarca a prévia. Desmarcar limpa as páginas previstas de todos os itens; marcar não cria linha (a
 * tela mostra uma em branco). Com o documento final em andamento ou registrado, não se marca de novo.
 */
export function marcarPrevia(estado: EstadoDoFormulario, marcada: boolean): ResultadoDaAcao {
  if (estado.documentoFinal || estado.orc.previa === marcada) return resultado(estado)
  if (marcada && estado.orc.marcos.documentoFinalEm) return resultado(estado)
  const itens = marcada ? estado.orc.itens : semPaginasPrevistas(estado.orc.itens)
  return resultado({ ...estado, orc: { ...estado.orc, previa: marcada, itens } })
}

// ---------------------------------------------------------------------------
// Linhas de páginas previstas (R2)

type NovoId = { novoId: () => string }
type MudancaDaPagina = Partial<Omit<PaginaPrevista, 'id'>>

const linhaVazia = (id: string): PaginaPrevista => ({ id, descricao: '', paginas: null, palavras: null })

/** As linhas que a tela mostra: as do item ou uma em branco (que só vira dado quando algo for digitado). */
export function linhasDePaginasPrevistas(item: Pick<ItemGravavel, 'paginasPrevistas'>): Omit<PaginaPrevista, 'id'>[] {
  return item.paginasPrevistas.length ? item.paginasPrevistas : [{ descricao: '', paginas: null, palavras: null }]
}

const quantidadeValida = (v: number | null | undefined): boolean =>
  v === undefined || v === null || (Number.isSafeInteger(v) && v >= 0)

function comPaginas(
  estado: EstadoDoFormulario,
  n: number,
  f: (paginas: PaginaPrevista[]) => PaginaPrevista[],
): ResultadoDaAcao {
  const it = estado.orc.itens[n]
  if (!estado.orc.previa || !it || !itemAceitaPaginasPrevistas(it.servico)) return resultado(estado)
  const paginasPrevistas = f(it.paginasPrevistas)
  const itens = estado.orc.itens.map((x, i) => (i === n ? { ...x, paginasPrevistas } : x))
  return resultado({ ...estado, orc: { ...estado.orc, itens } })
}

/** "+ página prevista": mais uma linha (a linha em branco que estava na tela continua). */
export function acrescentarPaginaPrevista(estado: EstadoDoFormulario, n: number, ctx: NovoId): ResultadoDaAcao {
  return comPaginas(estado, n, (paginas) => [
    ...(paginas.length ? paginas : [linhaVazia(ctx.novoId())]),
    linhaVazia(ctx.novoId()),
  ])
}

/** Muda a linha `j`. Páginas e palavras são inteiros não negativos ou vazio; outro número é recusado. */
export function alterarPaginaPrevista(
  estado: EstadoDoFormulario,
  n: number,
  j: number,
  mudanca: MudancaDaPagina,
  ctx: NovoId,
): ResultadoDaAcao {
  if (!quantidadeValida(mudanca.paginas) || !quantidadeValida(mudanca.palavras)) return resultado(estado)
  return comPaginas(estado, n, (paginas) => {
    const linhas = paginas.length ? paginas : [linhaVazia(ctx.novoId())]
    return linhas.map((p, i) => (i === j ? { ...p, ...mudanca } : p))
  })
}

/** "×". */
export function removerPaginaPrevista(estado: EstadoDoFormulario, n: number, j: number): ResultadoDaAcao {
  if (!estado.orc.itens[n]?.paginasPrevistas[j]) return resultado(estado)
  return comPaginas(estado, n, (paginas) => paginas.filter((_, i) => i !== j))
}

const inteiro = (n: number) => n.toLocaleString('pt-BR')

/** `pvTot` (l. 425): "Previstas: 2 pág. · 500 palavras · total com o documento: 1.500 palavras"; vazio sem nada. */
export function resumoDasPrevistas(item: Pick<ItemGravavel, 'paginasPrevistas' | 'palavras'>): string {
  const paginas = item.paginasPrevistas.reduce((soma, p) => soma + (p.paginas ?? 0), 0)
  const palavras = palavrasPrevistasDoItem(item, true)
  if (!paginas && !palavras) return ''
  const partes = [paginas ? `${inteiro(paginas)} pág.` : '', palavras ? `${inteiro(palavras)} palavras` : '']
  const total =
    item.palavras !== null && palavras ? ` · total com o documento: ${inteiro(item.palavras + palavras)} palavras` : ''
  return `Previstas: ${partes.filter(Boolean).join(' · ')}${total}`
}

export const TITULO_DAS_LAUDAS = 'Calculado automaticamente: (palavras + 15%) ÷ 160'

/** "Laudas (cliente)": as palavras do item mais as previstas do orçamento prévio (R3). */
export function laudasDoCliente(
  item: Pick<ItemGravavel, 'paginasPrevistas' | 'palavras'>,
  previa: boolean,
): { centesimos: number | null; titulo: string } {
  const previstas = palavrasPrevistasDoItem(item, previa)
  const palavras = (item.palavras ?? 0) + previstas
  return {
    centesimos: palavras ? centesimosDeLaudas(palavras) : null,
    titulo: previstas ? `${TITULO_DAS_LAUDAS} · inclui as palavras das páginas previstas` : TITULO_DAS_LAUDAS,
  }
}

// ---------------------------------------------------------------------------
// "Recebi o documento final" (R6, R7, R9)

export interface SituacaoParaDocumentoFinal {
  /** O orçamento já está gravado. */
  salvo: boolean
  previa: boolean
  documentoFinalEm: string | null
  arquivado: boolean
  temJob: boolean
  emEdicao: boolean
  perfil: Perfil | null
}

/** A faixa com o botão (espelho do que `receber_documento_final` confere no banco). */
export function podeReceberDocumentoFinal(s: SituacaoParaDocumentoFinal): boolean {
  return (
    s.salvo &&
    s.previa &&
    !s.documentoFinalEm &&
    !s.arquivado &&
    !s.temJob &&
    !s.emEdicao &&
    perfilPode('receber_documento_final', s.perfil)
  )
}

/** O valor do orçamento gravado (menor das opções ou total digitado); com a conta em erro, nulo. */
export function valorAntesDoDocumentoFinal(calculo: Pick<CalculoDoOrcamento, 'erro' | 'valores'>): Centavos | null {
  return calculo.erro ? null : calculo.valores.total
}

/** `docFinal` (l. 1712): desmarca a prévia, tira as páginas previstas e guarda o valor de antes. */
export function iniciarDocumentoFinal(estado: EstadoDoFormulario, valorAntes: Centavos | null): EstadoDoFormulario {
  return {
    ...estado,
    orc: { ...estado.orc, previa: false, itens: semPaginasPrevistas(estado.orc.itens) },
    documentoFinal: { valorAntes },
  }
}

/**
 * Rascunho recuperado depois que o documento final já foi registrado (por outra pessoa): a prévia, as páginas
 * previstas e a marca antigas do rascunho não voltam. O estado já vem com os marcos atuais do orçamento.
 */
export function ajustarRascunhoRecuperado(estado: EstadoDoFormulario): EstadoDoFormulario {
  if (!estado.orc.marcos.documentoFinalEm) return estado
  return {
    ...estado,
    orc: { ...estado.orc, previa: false, itens: semPaginasPrevistas(estado.orc.itens) },
    documentoFinal: null,
  }
}

export function instrucaoDoDocumentoFinal(valorAntes: Centavos | null, moeda: Moeda): string {
  const base = 'substitua os arquivos pelos definitivos e atualize as palavras. As páginas previstas foram retiradas.'
  return valorAntes === null
    ? base
    : `${base} Ao salvar, o sistema compara com o valor anterior (${formatarDinheiro(valorAntes, moeda)}).`
}

export interface DesfechoDoDocumentoFinal {
  mudou: boolean
  /** O orçamento estava enviado e o valor mudou: precisa ser reenviado. */
  reenviar: boolean
  aviso: string
}

/** R7: qualquer diferença de centavo é mudança; sem valor de antes não há comparação. */
export function desfechoDoDocumentoFinal(d: {
  antes: Centavos | null
  depois: Centavos
  enviado: boolean
  moeda: Moeda
}): DesfechoDoDocumentoFinal {
  const { antes, depois, moeda } = d
  if (antes === null || antes === depois)
    return { mudou: false, reenviar: false, aviso: 'Documento final confirmado: o valor não mudou' }
  const frase = `Valor mudou de ${formatarDinheiro(antes, moeda)} para ${formatarDinheiro(depois, moeda)}`
  return { mudou: true, reenviar: d.enviado, aviso: d.enviado ? `${frase}: reenvie o orçamento ao cliente` : frase }
}

export interface EnvioDoDocumentoFinal {
  p_orcamento_id: string
  p_dados: DadosSalvarOrcamento
  /** Decimal exato com 2 casas ("1234.56"). */
  p_valor_antes: string | null
  p_valor_novo: string
  p_atualizado_em_esperado: string | null
}

/** O pedido de `receber_documento_final`: o mesmo envio do salvar, sem prévia e sem páginas previstas. */
export function montarEnvioDocumentoFinal(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'totaisPorOpcao' | 'valores'>,
): EnvioDoDocumentoFinal {
  const { orc, documentoFinal } = estado
  if (!orc.id || !documentoFinal) throw new Error('documento final sem orçamento salvo')
  const antes = documentoFinal.valorAntes
  return {
    p_orcamento_id: orc.id,
    p_dados: envioDoFormulario({ ...estado, orc: { ...orc, previa: false } }, calculo),
    p_valor_antes: antes === null ? null : paraNumericBanco(antes, 2),
    p_valor_novo: paraNumericBanco(calculo.valores.total, 2),
    p_atualizado_em_esperado: orc.atualizadoEm,
  }
}
