/**
 * Leitura de PDF por texto (spec T-38, R9 e R13; T-106). Recebe o conteúdo do arquivo decodificado
 * byte a byte (latin1). PDFs modernos (1.5 em diante) guardam a árvore de páginas e as fontes dentro
 * de "fluxos de objetos" compactados (/ObjStm, FlateDecode): esses fluxos são descompactados aqui,
 * no navegador, e o texto resultante é anexado ao original antes das buscas. Só /ObjStm é aberto;
 * páginas, imagens e fontes não. O que não abrir (criptografado, filtro diferente) fica desconhecido.
 */
import { Unzlib } from 'fflate'

/** Limite do texto descompactado, no total, contra arquivos malformados ou maliciosos. */
export const LIMITE_DESCOMPACTADO = 64 * 1024 * 1024

const ARVORE = /\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages/g
const PAGINA = /\/Type\s*\/Page(?![s\w])/g
const INICIO_FLUXO = /(?<!end)stream(?:\r\n|\n|\r)/g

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

/** Descompacta um fluxo zlib (FlateDecode). Lança erro se estiver corrompido ou passar do limite. */
function descompactar(dados: Uint8Array, orcamento: number): Uint8Array {
  const partes: Uint8Array[] = []
  let total = 0
  const z = new Unzlib((parte) => {
    total += parte.length
    if (total > orcamento) throw new Error('descompactado grande demais')
    partes.push(parte)
  })
  z.push(dados, true)
  const saida = new Uint8Array(total)
  let pos = 0
  for (const p of partes) {
    saida.set(p, pos)
    pos += p.length
  }
  return saida
}

/**
 * Texto (latin1) de todos os fluxos de objetos (/Type /ObjStm) compactados com FlateDecode.
 * Fluxo que não abrir é ignorado. Vazio se não houver nenhum.
 */
export function objetosCompactados(bytes: Uint8Array, texto: string = textoDoPdf(bytes)): string {
  if (!/\/ObjStm\b/.test(texto)) return ''
  const decodificador = new TextDecoder('latin1')
  const saida: string[] = []
  let orcamento = LIMITE_DESCOMPACTADO
  for (const m of texto.matchAll(INICIO_FLUXO)) {
    const inicio = m.index + m[0].length
    // Dicionário do objeto: do último "obj" antes do fluxo até o próprio fluxo.
    const dicionario = texto.slice(Math.max(texto.lastIndexOf('obj', m.index), 0), m.index)
    if (!/\/Type\s*\/ObjStm\b/.test(dicionario) || !/\/FlateDecode\b/.test(dicionario)) continue
    const fim = texto.indexOf('endstream', inicio)
    if (fim < 0) continue
    try {
      const aberto = descompactar(bytes.subarray(inicio, fim), orcamento)
      orcamento -= aberto.length
      saida.push(decodificador.decode(aberto))
    } catch {
      // Fluxo corrompido, criptografado ou além do limite: segue sem ele.
    }
  }
  return saida.join('\n')
}

/** Texto do PDF com o conteúdo dos fluxos de objetos compactados anexado ao final. */
export function textoExpandidoDoPdf(bytes: Uint8Array): string {
  const texto = textoDoPdf(bytes)
  const extra = objetosCompactados(bytes, texto)
  return extra ? `${texto}\n${extra}` : texto
}

/** Decodifica os bytes do PDF um a um, para as buscas acima. */
export function textoDoPdf(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes)
}
