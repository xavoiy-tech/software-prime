/**
 * Texto que vai para o PDF do orçamento (T-67): as letras embutidas no PDF (Liberation Sans e Liberation Sans
 * Narrow) desenham o português inteiro, "€", "ª", "º", travessões, aspas curvas e a seta "→", mas não as setas
 * tracejadas do modelo de Word. Essas viram "→", e nada vira "?" (docs/12 §5, bug 18: o protótipo trocava por "?").
 */

/** Setas sem desenho nas letras do PDF, trocadas pela seta simples. */
const SETAS = /[⇢⇨➔➝➞➙⟶⭢]/g

/** Espaço entre dois algarismos ("55 11 97323 2246"). */
const ESPACO_ENTRE_ALGARISMOS = /(?<=\d) (?=\d)/g

/**
 * Texto pronto para o PDF: setas tracejadas viram "→", acentos escritos como letra + sinal (comuns em nomes de
 * arquivo vindos do Mac) viram a letra acentuada e o espaço entre algarismos vira inseparável (um telefone nunca
 * se parte no fim da linha).
 */
export function textoParaOPdf(texto: string): string {
  return texto.normalize('NFC').replace(SETAS, '→').replace(ESPACO_ENTRE_ALGARISMOS, ' ')
}
