/**
 * Texto do orçamento prévio (T-50, R5). docs/04 "Orçamento prévio"; protótipo `prevTxt` l. 420.
 * Fica em arquivo próprio porque o e-mail, o Word e o PDF repetem o mesmo texto.
 *
 * T-59: aqui ficam também as leituras simples das páginas previstas (quem aceita, quanto entra no valor, o que
 * vai para o texto e o que vai para a gravação). As ações da tela estão em `formularioPrevia.ts`.
 */

import type { ItemGravavel, OrcamentoGravavel, PaginaPrevista } from './gravacao'
import type { Servico } from './item'

export interface DadosDaPrevia {
  /** Soma das páginas previstas de todas as linhas da prévia; nulo ou zero = sem número. */
  paginasPrevistas: number | null
  /** Descrição de cada linha da prévia (pode ter repetidas, vazias ou com maiúsculas). */
  descricoes: readonly string[]
}

/** Descrições únicas, em minúsculas e sem espaços sobrando, na ordem em que aparecem. */
export function descricoesDaPrevia(descricoes: readonly string[]): string[] {
  const vistas = new Set<string>()
  for (const d of descricoes) {
    const limpa = d.trim().toLowerCase()
    if (limpa) vistas.add(limpa)
  }
  return [...vistas]
}

/** Vazio se o orçamento não é prévio (`previa` nulo); senão a frase completa. */
export function textoOrcamentoPrevio(previa: DadosDaPrevia | null): string {
  if (!previa) return ''
  const paginas = previa.paginasPrevistas && previa.paginasPrevistas > 0 ? previa.paginasPrevistas : 0
  const descricoes = descricoesDaPrevia(previa.descricoes)
  let considerando = ''
  if (paginas || descricoes.length) {
    const quanto = paginas
      ? `${paginas} ${paginas === 1 ? 'página prevista' : 'páginas previstas'}`
      : 'as páginas previstas'
    considerando = `, considerando ${quanto}${descricoes.length ? ` (${descricoes.join(', ')})` : ''}`
  }
  return `Orçamento prévio: elaborado com base em versão preliminar do documento${considerando}. O valor será confirmado após o recebimento do documento final.`
}

// ---------------------------------------------------------------------------
// Páginas previstas (T-59, R2 a R5)

/** Serviços sem páginas previstas (protótipo `prevHtml` l. 423; Transcrição junto com o vídeo, provisório). */
const SEM_PAGINAS_PREVISTAS: ReadonlySet<Servico> = new Set(['interpretacao', 'apostilamento', 'video', 'transcricao'])

export function itemAceitaPaginasPrevistas(servico: Servico): boolean {
  return !SEM_PAGINAS_PREVISTAS.has(servico)
}

/** Palavras previstas que entram no valor do item (`palPrev` l. 417): só com o orçamento marcado como prévio. */
export function palavrasPrevistasDoItem(item: Pick<ItemGravavel, 'paginasPrevistas'>, previa: boolean): number {
  if (!previa) return 0
  return item.paginasPrevistas.reduce((soma, p) => soma + (p.palavras ?? 0), 0)
}

/** R5: o que o texto do orçamento prévio precisa, para o e-mail, o Word e o PDF. Nulo = não é prévio. */
export function dadosDaPrevia(
  orc: Pick<OrcamentoGravavel, 'previa'> & { itens: readonly Pick<ItemGravavel, 'paginasPrevistas'>[] },
): DadosDaPrevia | null {
  if (!orc.previa) return null
  const linhas = orc.itens.flatMap((it) => it.paginasPrevistas)
  return {
    paginasPrevistas: linhas.reduce((soma, p) => soma + (p.paginas ?? 0), 0),
    descricoes: linhas.map((p) => p.descricao),
  }
}

/** Linha sem descrição, sem páginas e sem palavras (a linha em branco que a tela oferece). */
export function paginaPrevistaVazia(p: Omit<PaginaPrevista, 'id'>): boolean {
  return !p.descricao.trim() && p.paginas === null && p.palavras === null
}

/**
 * R4, na gravação: orçamento que não é prévio não leva páginas previstas (`salvaPed` l. 1821); no prévio, a linha
 * totalmente vazia é descartada.
 */
export function limparPaginasPrevistasVazias(orc: OrcamentoGravavel): OrcamentoGravavel {
  return {
    ...orc,
    itens: orc.itens.map((it) => ({
      ...it,
      paginasPrevistas: orc.previa ? it.paginasPrevistas.filter((p) => !paginaPrevistaVazia(p)) : [],
    })),
  }
}
