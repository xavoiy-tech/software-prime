/**
 * Bloco da assinatura do Word (T-66, R4): nome e cargo são os dois primeiros parágrafos com texto depois de
 * "Atenciosamente," (âncora por posição, nos dois modelos). A imagem que vier no modelo dentro do bloco sai sempre;
 * a do consultor, se houver, entra num parágrafo logo acima do nome.
 */

import type { Document, Element } from '@xmldom/xmldom'
import { strFromU8, strToU8 } from 'fflate'
import { ANCORA_ASSINATURA } from './ancoras'
import { acima, escreverXml, filhos, lerXml, poe, textoDe, textos, tira, tiraTrechos, todos, W } from './dom'
import { type DimensoesDaImagem, tamanhoDaAssinatura } from './imagem'
import type { PartesDoPacote } from './pacote'

const RELS = 'word/_rels/document.xml.rels'
const TIPOS = '[Content_Types].xml'
const REL_IMAGEM = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const NS_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const NS_TIPOS = 'http://schemas.openxmlformats.org/package/2006/content-types'

export interface ImagemDaAssinatura {
  bytes: Uint8Array
  dimensoes: DimensoesDaImagem
}

/** Os blocos (parágrafos e tabelas do corpo) que vêm depois de "Atenciosamente,". */
function blocoDaAssinatura(doc: Document): Element[] {
  const corpo = todos(doc, 'body')[0]
  if (!corpo) return []
  const blocos = filhos(corpo).filter((e) => e.localName !== 'sectPr')
  const i = blocos.findIndex((b) => b.localName === 'p' && textoDe(b).trim() === ANCORA_ASSINATURA)
  return i < 0 ? [] : blocos.slice(i + 1)
}

/** Primeiros parágrafos com texto do bloco (dentro de tabelas também), em ordem. */
function paragrafosComTexto(bloco: readonly Element[]): Element[] {
  return bloco.flatMap((b) => (b.localName === 'p' ? [b] : todos(b, 'p'))).filter((p) => textoDe(p).trim() !== '')
}

/** Troca o texto do parágrafo inteiro pelo novo (no primeiro `w:t`; os outros trechos saem). */
function trocaTexto(p: Element, texto: string): void {
  const [primeiro, ...resto] = textos(p)
  poe(primeiro, texto)
  tiraTrechos(resto)
}

/** Maior `wp:docPr id` de todas as partes XML (o id da imagem nova não pode repetir). */
function proximoDocPr(partes: PartesDoPacote): number {
  let maior = 0
  for (const [nome, bytes] of Object.entries(partes)) {
    if (!nome.endsWith('.xml')) continue
    for (const m of strFromU8(bytes).matchAll(/<wp:docPr [^>]*\bid="(\d+)"/g)) maior = Math.max(maior, Number(m[1]))
  }
  return maior + 1
}

/** Relação nova para a imagem em `document.xml.rels`; devolve o id. */
function relacionaImagem(partes: PartesDoPacote, alvo: string): string {
  const rels = lerXml(strFromU8(partes[RELS]))
  const existentes = new Set(todos(rels, 'Relationship', NS_RELS).map((r) => r.getAttribute('Id')))
  let n = 1
  while (existentes.has(`rIdAssinatura${n}`)) n++
  const id = `rIdAssinatura${n}`
  const rel = rels.createElementNS(NS_RELS, 'Relationship')
  rel.setAttribute('Id', id)
  rel.setAttribute('Type', REL_IMAGEM)
  rel.setAttribute('Target', alvo)
  rels.documentElement?.appendChild(rel)
  partes[RELS] = strToU8(escreverXml(rels))
  return id
}

/** `Default` do tipo da imagem em `[Content_Types].xml`, se faltar. */
function registraTipo(partes: PartesDoPacote, extensao: string, mime: string): void {
  const tipos = lerXml(strFromU8(partes[TIPOS]))
  const tem = todos(tipos, 'Default', NS_TIPOS).some((d) => d.getAttribute('Extension')?.toLowerCase() === extensao)
  if (tem) return
  const d = tipos.createElementNS(NS_TIPOS, 'Default')
  d.setAttribute('Extension', extensao)
  d.setAttribute('ContentType', mime)
  tipos.documentElement?.insertBefore(d, tipos.documentElement.firstChild)
  partes[TIPOS] = strToU8(escreverXml(tipos))
}

function paragrafoDaImagem(
  doc: Document,
  alinhamento: string | null,
  relId: string,
  docPr: number,
  cx: number,
  cy: number,
): Element {
  const jc = alinhamento ? `<w:jc w:val="${alinhamento}"/>` : ''
  const xml = `<w:p xmlns:w="${W}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:pPr><w:spacing w:after="0"/>${jc}</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${docPr}" name="Assinatura"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPr}" name="Assinatura"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  const p = lerXml(xml).documentElement
  if (!p) throw new Error('parágrafo da imagem')
  return doc.importNode(p, true) as Element
}

/**
 * Preenche o bloco da assinatura no documento (já aberto) e, com imagem, acrescenta a parte, a relação e o tipo ao
 * pacote. Sem "Atenciosamente," seguido de nome e cargo, nada muda (o envio do modelo já recusa esse arquivo).
 */
export function preencherAssinatura(
  doc: Document,
  partes: PartesDoPacote,
  assinatura: { nome: string; cargo: string | null },
  imagem: ImagemDaAssinatura | null,
): void {
  const bloco = blocoDaAssinatura(doc)
  for (const b of bloco) for (const d of todos(b, 'drawing')) tira(acima(d, 'r') ?? d)

  const [nome, cargo] = paragrafosComTexto(bloco)
  if (!nome || !cargo) return
  trocaTexto(nome, assinatura.nome)
  if (assinatura.cargo) trocaTexto(cargo, assinatura.cargo)
  else tira(cargo)

  if (!imagem) return
  const extensao = imagem.dimensoes.tipo === 'png' ? 'png' : 'jpeg'
  const caminho = `word/media/assinatura.${extensao}`
  partes[caminho] = imagem.bytes
  registraTipo(partes, extensao, `image/${extensao}`)
  const relId = relacionaImagem(partes, `media/assinatura.${extensao}`)
  const { cx, cy } = tamanhoDaAssinatura(imagem.dimensoes)
  // A imagem fica alinhada como o nome (centralizada nos dois modelos atuais).
  const jc = filhos(filhos(nome, 'pPr')[0] ?? nome, 'jc')[0]?.getAttributeNS(W, 'val') ?? null
  nome.parentNode?.insertBefore(paragrafoDaImagem(doc, jc, relId, proximoDocPr(partes), cx, cy), nome)
}
