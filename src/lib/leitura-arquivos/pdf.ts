/**
 * Leitura de PDF por texto (spec T-38, R9 e R13; T-106). Recebe o conteúdo do arquivo decodificado
 * byte a byte (latin1). PDFs modernos (1.5 em diante) guardam a árvore de páginas e as fontes dentro
 * de "fluxos de objetos" compactados (/ObjStm, FlateDecode): esses fluxos são abertos aqui, no
 * navegador, e o texto aberto entra nas mesmas buscas. Só /ObjStm é aberto; páginas, imagens e fontes
 * não. O que não abrir (criptografado, outro filtro, corrompido, grande demais) fica desconhecido.
 *
 * Proteção contra arquivo malicioso ("bomba"): a descompressão é feita em fluxo, em pedaços
 * pequenos, e aborta assim que o limite do fluxo é passado; o que foi gasto conta no limite total.
 * Todas as buscas são lineares no tamanho do texto (sem regex com retrocesso).
 */
import { Unzlib } from 'fflate'

/** Máximo de texto aberto por fluxo e no total (bytes). Objetos compactados reais têm poucas centenas de KB. */
export const LIMITE_POR_FLUXO = 2 * 1024 * 1024
export const LIMITE_TOTAL = 8 * 1024 * 1024
/** Máximo de fluxos de objetos abertos por arquivo. */
export const MAX_FLUXOS = 2000
/** Entrada entregue ao descompactador de cada vez: a saída de cada pedaço fica em ~1 MB (deflate expande até ~1032:1). */
const PEDACO = 1024
/** Quanto olhar para trás (início do objeto) e para frente (palavra stream) a partir de /ObjStm. */
const JANELA = 2048

const FLUXO = /(?<!end)stream(?:\r\n|\n|\r)/
const PAGES = /\/Type\s*\/Pages/
const COUNT = /\/Count\s+(\d+)/g
const PAGINA = /\/Type\s*\/Page(?![s\w])/g
const LENGTH_DIRETO = /\/Length\s+(\d+)(?!\d|\s+\d+\s+R)/
const CRIPTOGRAFADO = /\/Encrypt(?:\s+\d+\s+\d+\s+R|\s*<<)/

interface Contagem {
  /** Maior /Count de um nó /Type /Pages; 0 = nenhum. */
  maiorCount: number
  /** Quantidade de /Type /Page. */
  paginas: number
}

/** Cada dicionário termina em ">": só olha /Count dentro do mesmo trecho de um /Type /Pages. Linear. */
function contar(texto: string): Contagem {
  let maiorCount = 0
  let inicio = 0
  while (inicio < texto.length) {
    let fim = texto.indexOf('>', inicio)
    if (fim < 0) fim = texto.length
    const trecho = texto.slice(inicio, fim)
    if (PAGES.test(trecho)) for (const m of trecho.matchAll(COUNT)) maiorCount = Math.max(maiorCount, Number(m[1]))
    inicio = fim + 1
  }
  return { maiorCount, paginas: texto.match(PAGINA)?.length ?? 0 }
}

/**
 * Maior /Count de um nó /Type /Pages; se não houver, quantidade de /Type /Page; zero = desconhecido.
 * Aceita vários textos (o original e o aberto dos fluxos compactados) sem juntá-los.
 */
export function paginasDoPdf(...textos: string[]): number | null {
  let maior = 0
  let n = 0
  for (const t of textos) {
    const c = contar(t)
    maior = Math.max(maior, c.maiorCount)
    n += c.paginas
  }
  if (maior > 0) return maior
  return n > 0 ? n : null
}

/** PDF linearizado: /Linearized 1 ... /N <páginas> no começo do arquivo. Só inteiro maior que zero. */
export function paginasPelaLinearizacao(texto: string): number | null {
  const cabeca = texto.slice(0, 4096)
  const i = cabeca.search(/\/Linearized\s+\d/)
  if (i < 0) return null
  const fim = cabeca.indexOf('>', i)
  const n = Number(cabeca.slice(i, fim < 0 ? cabeca.length : fim).match(/\/N\s+(\d+)(?!\d)/)?.[1] ?? 0)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/**
 * true = provavelmente digitalizado; null = não informado (nunca afirma que não é).
 * `aberto` é o texto dos fluxos de objetos compactados, se foram abertos. PDF protegido por senha: null.
 */
export function pdfDigitalizado(texto: string, aberto = ''): boolean | null {
  if (CRIPTOGRAFADO.test(texto)) return null
  if (/\/Font\b|\/ToUnicode\b/.test(texto) || /\/Font\b|\/ToUnicode\b/.test(aberto)) return null
  if (!/\/ObjStm\b/.test(texto)) return true
  return /\/Subtype\s*\/Image\b/.test(texto) ? true : null
}

interface Aberto {
  bytes: Uint8Array | null
  /** Bytes produzidos, mesmo quando o fluxo foi descartado. */
  gasto: number
  /** true = parou por ter passado do limite (diferente de fluxo corrompido). */
  estourou: boolean
}

/** Abre um fluxo zlib em pedaços pequenos; aborta ao passar do limite (descarta o fluxo, mas informa o gasto). */
function descompactar(dados: Uint8Array, limite: number): Aberto {
  const partes: Uint8Array[] = []
  let gasto = 0
  let estourou = false
  const z = new Unzlib((parte) => {
    gasto += parte.length
    if (gasto > limite) {
      estourou = true
      throw new Error('limite')
    }
    partes.push(parte)
  })
  try {
    for (let i = 0; i < dados.length; i += PEDACO) z.push(dados.subarray(i, i + PEDACO), i + PEDACO >= dados.length)
  } catch {
    return { bytes: null, gasto, estourou }
  }
  const saida = new Uint8Array(gasto)
  let pos = 0
  for (const p of partes) {
    saida.set(p, pos)
    pos += p.length
  }
  return { bytes: saida, gasto, estourou }
}

/** Onde termina o fluxo: pelo /Length direto, se logo depois vier endstream; senão, o próximo endstream. */
function fimDoFluxo(texto: string, inicio: number, dicionario: string): number {
  const len = Number(dicionario.match(LENGTH_DIRETO)?.[1] ?? Number.NaN)
  if (Number.isSafeInteger(len) && len >= 0 && /^\s{0,2}endstream/.test(texto.slice(inicio + len, inicio + len + 16)))
    return inicio + len
  return texto.indexOf('endstream', inicio)
}

/**
 * Texto (latin1) dos fluxos de objetos (/Type /ObjStm) compactados com FlateDecode, separados por
 * quebra de linha. Fluxo que não abrir é ignorado. Vazio se não houver nenhum ou se o PDF for
 * protegido por senha. `cortado` = a leitura parou por limite (de um fluxo, do total ou da
 * quantidade de fluxos): o texto é parcial e NÃO pode servir para afirmar um número de páginas.
 */
export function abrirObjetosCompactadosComAviso(
  bytes: Uint8Array,
  texto: string = textoDoPdf(bytes),
): { texto: string; cortado: boolean } {
  if (CRIPTOGRAFADO.test(texto)) return { texto: '', cortado: false }
  const decodificador = new TextDecoder('latin1')
  const saida: string[] = []
  const vistos = new Set<number>()
  let restante = LIMITE_TOTAL
  let pos = 0
  let cortado = false
  let examinados = 0
  for (; examinados < MAX_FLUXOS && restante > 0; examinados++) {
    const i = texto.indexOf('/ObjStm', pos)
    if (i < 0) break
    pos = i + 7
    const m = FLUXO.exec(texto.slice(i, i + JANELA))
    if (!m) continue
    const inicio = i + m.index + m[0].length
    if (vistos.has(inicio)) continue
    vistos.add(inicio)
    // Dicionário do objeto: do "obj" mais próximo antes de /ObjStm até a palavra stream.
    const de = Math.max(0, i - JANELA)
    const antes = texto.slice(de, i)
    const dicionario = texto.slice(de + Math.max(antes.lastIndexOf('obj'), 0), i + m.index)
    if (!/\/Type\s*\/ObjStm\b/.test(dicionario) || !/\/FlateDecode\b/.test(dicionario)) continue
    const fim = fimDoFluxo(texto, inicio, dicionario)
    if (fim < 0) break // sem endstream daqui para frente: nada mais a abrir
    const r = descompactar(bytes.subarray(inicio, fim), Math.min(LIMITE_POR_FLUXO, restante))
    restante -= r.gasto
    if (r.estourou) cortado = true
    if (r.bytes) saida.push(decodificador.decode(r.bytes))
    pos = Math.max(pos, fim)
  }
  // Parou por limite com fluxos ainda por abrir: o que falta pode trazer o total de páginas.
  if ((restante <= 0 || examinados >= MAX_FLUXOS) && texto.indexOf('/ObjStm', pos) >= 0) cortado = true
  return { texto: saida.join('\n'), cortado }
}

/** Só o texto aberto (veja abrirObjetosCompactadosComAviso). */
export const abrirObjetosCompactados = (bytes: Uint8Array, texto?: string): string =>
  abrirObjetosCompactadosComAviso(bytes, texto).texto

/** Lê um PDF inteiro: páginas e se parece digitalizado. Nunca lança erro. */
export function lerPdf(bytes: Uint8Array): { paginas: number | null; digitalizado: boolean | null } {
  try {
    const texto = textoDoPdf(bytes)
    const { texto: aberto, cortado } = abrirObjetosCompactadosComAviso(bytes, texto)
    // Leitura cortada por limite: o que foi lido é parcial. Nunca devolve número parcial (alimenta o preço).
    if (cortado) return { paginas: null, digitalizado: null }
    return {
      paginas: paginasDoPdf(texto, aberto) ?? paginasPelaLinearizacao(texto),
      digitalizado: pdfDigitalizado(texto, aberto),
    }
  } catch {
    return { paginas: null, digitalizado: null }
  }
}

/** Decodifica os bytes do PDF um a um, para as buscas acima. */
export function textoDoPdf(bytes: Uint8Array): string {
  return new TextDecoder('latin1').decode(bytes)
}
