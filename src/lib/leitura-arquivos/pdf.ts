/**
 * Leitura de PDF por texto (spec T-38, R9 e R13). Recebe o conteúdo do arquivo decodificado
 * byte a byte (latin1), sem descompactar nada: PDFs com a árvore de páginas compactada
 * ficam com páginas desconhecidas (a pessoa digita).
 */

const ARVORE = /\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages/g
const PAGINA = /\/Type\s*\/Page(?![s\w])/g

/** Maior /Count de um nó /Type /Pages; se não houver, quantidade de /Type /Page; zero = desconhecido. */
export function paginasDoPdf(texto: string): number | null {
  let maior = 0
  for (const m of texto.matchAll(ARVORE)) maior = Math.max(maior, Number(m[1] ?? m[2]))
  if (maior > 0) return maior
  const n = texto.match(PAGINA)?.length ?? 0
  return n > 0 ? n : null
}

/** true = provavelmente digitalizado; null = não informado (nunca afirma que não é). */
export function pdfDigitalizado(texto: string): boolean | null {
  if (/\/Font\b|\/ToUnicode\b/.test(texto)) return null
  if (!/\/ObjStm\b/.test(texto)) return true
  return /\/Subtype\s*\/Image\b/.test(texto) ? true : null
}

/** Decodifica os bytes do PDF um a um, para as buscas acima. */
export function textoDoPdf(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes)
}
