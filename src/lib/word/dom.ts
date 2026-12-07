/**
 * Ajudantes de XML do Word (T-66, R1): @xmldom/xmldom, o mesmo código no navegador e nos testes (Node).
 * Âncoras procuradas por texto exato de `w:t`, como o protótipo (`orcDocXml` l. 1107-1115).
 */
import { DOMParser, type Document, type Element, type Node, XMLSerializer } from '@xmldom/xmldom'

export const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
export const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml'
const XML = 'http://www.w3.org/XML/1998/namespace'
const DECLARACAO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'

/** Lê o XML; qualquer erro de leitura vira exceção (modelo corrompido não gera documento). */
export function lerXml(xml: string): Document {
  return new DOMParser({
    onError: (nivel, mensagem) => {
      if (nivel !== 'warning') throw new Error(`XML inválido: ${mensagem}`)
    },
  }).parseFromString(xml, 'text/xml')
}

/** Escreve o XML, com a declaração que o Word espera. */
export function escreverXml(doc: Document): string {
  const texto = new XMLSerializer().serializeToString(doc)
  return texto.startsWith('<?xml') ? texto : DECLARACAO + texto
}

const lista = <T>(nos: ArrayLike<T>): T[] => Array.from(nos)

/** Todos os elementos `w:<nome>` dentro de `raiz` (em ordem). */
export function todos(raiz: Node, nome: string, ns: string = W): Element[] {
  const r = raiz as Element | Document
  return lista(r.getElementsByTagNameNS(ns, nome))
}

/** Filhos elementos diretos com o nome local dado. */
export function filhos(no: Node, nome?: string): Element[] {
  return lista(no.childNodes).filter(
    (c): c is Element => c.nodeType === 1 && (!nome || (c as Element).localName === nome),
  )
}

/** Os `w:t` de `raiz`. */
export const textos = (raiz: Node): Element[] => todos(raiz, 't')

/** Primeiro `w:t` de `raiz` que satisfaz o teste. */
export function achaTexto(raiz: Node, teste: string | ((texto: string) => boolean)): Element | null {
  const f = typeof teste === 'string' ? (t: string) => t === teste : teste
  return textos(raiz).find((t) => f(t.textContent ?? '')) ?? null
}

/** Ancestral mais próximo `w:<nome>` (ou o próprio nó). */
export function acima(no: Node | null, nome: string): Element | null {
  let n: Node | null = no
  while (n && !(n.nodeType === 1 && n.namespaceURI === W && (n as Element).localName === nome)) n = n.parentNode
  return n as Element | null
}

/** Tira o nó do documento (nulo: nada). */
export function tira(no: Node | null): void {
  no?.parentNode?.removeChild(no)
}

/** Texto do parágrafo (ou de qualquer nó): os `w:t` juntos. */
export function textoDe(no: Node): string {
  return textos(no)
    .map((t) => t.textContent ?? '')
    .join('')
}

/** Tira o realce (`w:highlight`) do parágrafo inteiro: marca de parágrafo e trechos. */
export function tiraRealce(no: Node | null): void {
  const p = acima(no, 'p')
  if (p) for (const h of todos(p, 'highlight')) tira(h)
}

/** Escreve o texto num `w:t`, preserva os espaços e tira o realce amarelo do parágrafo. */
export function poe(t: Element | null, valor: string): void {
  if (!t) return
  t.textContent = valor
  t.setAttributeNS(XML, 'xml:space', 'preserve')
  tiraRealce(t)
}

/** Tira o trecho (`w:r`) de cada `w:t` dado. */
export function tiraTrechos(ts: readonly Element[]): void {
  for (const t of ts) tira(acima(t, 'r') ?? t)
}

/** Marca ou desmarca a caixa de seleção da linha (`w14:checked` e o símbolo ☒/☐). */
export function marca(linha: Element | null, ligada: boolean): void {
  if (!linha) return
  for (const c of todos(linha, 'checked', W14)) c.setAttributeNS(W14, 'w14:val', ligada ? '1' : '0')
  for (const t of textos(linha)) if (/^[☐☒]$/.test(t.textContent ?? '')) t.textContent = ligada ? '☒' : '☐'
}

/** Põe `w:strike` em todos os trechos (valor riscado). */
export function risca(raiz: Element): void {
  const doc = raiz.ownerDocument
  if (!doc) return
  for (const r of todos(raiz, 'r')) {
    let rPr = filhos(r, 'rPr')[0]
    if (!rPr) {
      rPr = doc.createElementNS(W, 'w:rPr')
      r.insertBefore(rPr, r.firstChild)
    }
    if (!filhos(rPr, 'strike').length) rPr.appendChild(doc.createElementNS(W, 'w:strike'))
  }
}

/** Tira todo `w:strike` (valor sem risco). */
export function tiraRisco(raiz: Element | null): void {
  if (raiz) for (const s of todos(raiz, 'strike')) tira(s)
}

/**
 * Números de `w:id` sem repetir e sem `Math.random` (docs/12 §5, bug 15): 1, 2, 3... pulando os que o modelo já
 * usa (ficam pequenos, dentro do inteiro de 32 bits que o Word espera).
 */
export function contadorDeIds(doc: Document): () => string {
  const usados = new Set(todos(doc, 'id').map((e) => e.getAttributeNS(W, 'val')))
  let n = 0
  return () => {
    do n++
    while (usados.has(String(n)))
    return String(n)
  }
}

/** Linha clonada: sem `w14:paraId`/`w14:textId` (o Word recria) e com `w:id` novos. */
export function clona(no: Element, proximoId: () => string): Element {
  const c = no.cloneNode(true) as Element
  for (const e of [c, ...todos(c, '*', '*')]) {
    e.removeAttributeNS(W14, 'paraId')
    e.removeAttributeNS(W14, 'textId')
  }
  for (const e of todos(c, 'id')) e.setAttributeNS(W, 'w:val', proximoId())
  return c
}

/** Insere `novo` logo depois de `ref`. */
export function insereDepois(novo: Node, ref: Node): void {
  ref.parentNode?.insertBefore(novo, ref.nextSibling)
}
