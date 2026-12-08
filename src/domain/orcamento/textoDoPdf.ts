/**
 * Texto que vai para o PDF do orçamento (T-67): as letras embutidas no PDF (Liberation Sans e Liberation Sans
 * Narrow) desenham o português inteiro, "€", "ª", "º", travessões, aspas curvas e a seta "→", mas não as setas
 * tracejadas do modelo de Word. Essas viram "→", e nada vira "?" (docs/12 §5, bug 18: o protótipo trocava por "?").
 */

/** Setas sem desenho nas letras do PDF, trocadas pela seta simples. */
const SETAS = /[⇢⇨➔➝➞➙⟶⭢]/g

/**
 * Texto pronto para o PDF: setas tracejadas viram "→" e acentos escritos como letra + sinal (comuns em nomes de
 * arquivo vindos do Mac) viram a letra acentuada.
 */
export function textoParaOPdf(texto: string): string {
  return texto.normalize('NFC').replace(SETAS, '→')
}
