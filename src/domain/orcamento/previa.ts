/**
 * Texto do orçamento prévio (T-50, R5). docs/04 "Orçamento prévio"; protótipo `prevTxt` l. 420.
 * Fica em arquivo próprio porque o e-mail, o Word e o PDF repetem o mesmo texto.
 */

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
