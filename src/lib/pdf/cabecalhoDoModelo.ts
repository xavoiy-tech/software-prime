/**
 * O que o PDF do orçamento lê do modelo de Word do consultor (T-67, Plano 2): tamanho e margens da página, o
 * cabeçalho (logotipo, endereço, CNPJ, contatos), as faixas decorativas ancoradas, a cidade antes da data e os
 * textos fixos do fim (avisos, contato e "Atenciosamente,"). Nada disso fica no código (AGENTS.md regra 10): trocar
 * o modelo em Configurações troca o PDF.
 *
 * Não é um conversor de Word para PDF (docs/12 §5, bug 18): o corpo do orçamento é desenhado pelo sistema
 * (`definicaoDoPdf.ts`) a partir do conteúdo do Word; daqui sai só o que é do modelo e não muda por orçamento.
 */
import type { Element } from '@xmldom/xmldom'
import type { ModeloWord } from '@/domain/configuracao'
import { ANCORA_ASSINATURA } from '../word/ancoras'
import { acima, filhos, lerXml, textoDe, todos, W } from '../word/dom'
import { dimensoesDaImagem } from '../word/imagem'
import { type PartesDoPacote, textoDaParte } from '../word/pacote'

const DOCUMENTO = 'word/document.xml'
const NS_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const NS_WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing'
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** Pontos (a unidade do PDF) por twip (1/20 de ponto) e por EMU (1/12700 de ponto). */
const twip = (v: number) => v / 20
const emu = (v: number) => v / 12700

// ---------------------------------------------------------------------------
// Tipos

export type Alinhamento = 'left' | 'center' | 'right' | 'justify'

export interface TrechoDoModelo {
  texto: string
  negrito: boolean
  italico: boolean
  sublinhado: boolean
  /** Em pontos. */
  tamanho: number
  /** Arial Narrow no modelo (vira Liberation Sans Narrow no PDF). */
  estreita: boolean
  /**
   * Letra que não é Arial nem Calibri (a manuscrita do nome no modelo da coordenação): não pode ser embutida sem
   * licença e sai na letra normal (T-67, pergunta 3, provisório).
   */
  especial: boolean
  /** "1F3864" ou nulo (preto). */
  cor: string | null
}

export type EstiloDoTrecho = Omit<TrechoDoModelo, 'texto'>

export interface ImagemDoModelo {
  /** `data:image/png;base64,...` (o PDF não busca nada fora). */
  dataUrl: string
  /** Em pontos. */
  largura: number
  altura: number
}

export interface ParagrafoDoModelo {
  tipo: 'paragrafo'
  alinhamento: Alinhamento
  trechos: TrechoDoModelo[]
  imagens: ImagemDoModelo[]
  /** Tamanho da letra da marca do parágrafo (a altura de uma linha vazia). */
  tamanho: number
}

export interface CelulaDoModelo {
  /** Em pontos. */
  largura: number
  /** Conteúdo centrado na altura da linha (`w:vAlign="center"`). */
  centrada: boolean
  blocos: BlocoDoModelo[]
}

export interface TabelaDoModelo {
  tipo: 'tabela'
  /** Recuo da tabela em relação à margem esquerda, em pontos (pode ser negativo). */
  recuo: number
  linhas: CelulaDoModelo[][]
}

export type BlocoDoModelo = ParagrafoDoModelo | TabelaDoModelo

/** Imagem ancorada (faixa decorativa): posição do centro na página, tamanho antes de girar e giro em graus. */
export interface DecoracaoDoModelo extends ImagemDoModelo {
  centroX: number
  centroY: number
  rotacao: number
  /** Do cabeçalho (todas as páginas) ou do corpo (só a primeira). */
  todasAsPaginas: boolean
}

export interface PaginaDoModelo {
  largura: number
  altura: number
  margens: { topo: number; direita: number; base: number; esquerda: number; cabecalho: number }
}

export interface CabecalhoDoModelo {
  blocos: BlocoDoModelo[]
}

export interface LeituraDoModelo {
  pagina: PaginaDoModelo
  /** Nulo = o cabeçalho não pôde ser lido (o PDF sai sem ele e a tela avisa). */
  cabecalho: CabecalhoDoModelo | null
  decoracao: DecoracaoDoModelo[]
  /** O que vem antes da data no modelo ("São Paulo, "). */
  antesDaData: string
  /** Parágrafos entre a tabela das condições e "Atenciosamente," (inclusive), na ordem. */
  textosFixos: ParagrafoDoModelo[]
  /** Linhas do bloco da assinatura depois do nome e do cargo ("Prime Translations"). */
  depoisDoCargo: ParagrafoDoModelo[]
  /**
   * Letra do nome e do cargo de quem assina, e a largura do bloco da assinatura (a da célula, quando o modelo põe a
   * assinatura numa tabela; nula = a largura da página). Nulos se o modelo não tem nome e cargo.
   */
  assinatura: { nome: EstiloDoTrecho; cargo: EstiloDoTrecho; largura: number | null } | null
}

// ---------------------------------------------------------------------------
// Pacote: relações e imagens

/** Caminho da parte apontada por `alvo`, relativo à pasta da parte de origem ("media/x.png" → "word/media/x.png"). */
function resolver(origem: string, alvo: string): string {
  const pasta = origem.split('/').slice(0, -1)
  for (const pedaco of alvo.split('/')) {
    if (pedaco === '..') pasta.pop()
    else if (pedaco !== '.') pasta.push(pedaco)
  }
  return pasta.join('/')
}

/** Relações da parte (id → caminho da parte alvo). Relações externas (endereços) ficam de fora. */
function relacoes(partes: PartesDoPacote, parte: string): Map<string, string> {
  const nome = parte.split('/').pop() ?? ''
  const xml = textoDaParte(partes, resolver(parte, `_rels/${nome}.rels`))
  const mapa = new Map<string, string>()
  if (!xml) return mapa
  for (const r of todos(lerXml(xml), 'Relationship', NS_RELS)) {
    if (r.getAttribute('TargetMode') === 'External') continue
    const id = r.getAttribute('Id')
    const alvo = r.getAttribute('Target')
    if (id && alvo) mapa.set(id, resolver(parte, alvo))
  }
  return mapa
}

/** Bytes em base64, em pedaços (imagens grandes estouram `String.fromCharCode(...bytes)`). */
export function paraBase64(bytes: Uint8Array): string {
  let binario = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binario)
}

/** Imagem PNG ou JPEG como data URL; outro formato (EMF, GIF) ou ilegível: nulo. */
export function dataUrlDaImagem(bytes: Uint8Array): string | null {
  const d = dimensoesDaImagem(bytes)
  return d ? `data:image/${d.tipo};base64,${paraBase64(bytes)}` : null
}

interface Contexto {
  partes: PartesDoPacote
  rels: Map<string, string>
}

/** A imagem de um `w:drawing` (o `a:blip` aponta a parte pela relação). */
function imagemDoDesenho(desenho: Element, ctx: Contexto): ImagemDoModelo | null {
  const blip = todos(desenho, 'blip', NS_A)[0]
  const extensao = todos(desenho, 'extent', NS_WP)[0]
  const caminho = ctx.rels.get(blip?.getAttributeNS(NS_R, 'embed') ?? '')
  const bytes = caminho ? ctx.partes[caminho] : undefined
  const dataUrl = bytes ? dataUrlDaImagem(bytes) : null
  if (!dataUrl || !extensao) return null
  const largura = emu(Number(extensao.getAttribute('cx')))
  const altura = emu(Number(extensao.getAttribute('cy')))
  if (!(largura > 0 && altura > 0)) return null
  return { dataUrl, largura, altura }
}

// ---------------------------------------------------------------------------
// Texto e formatação

const numero = (e: Element | undefined, atributo = 'val'): number | null => {
  const v = e ? Number(e.getAttributeNS(W, atributo)) : Number.NaN
  return Number.isFinite(v) ? v : null
}

/** `w:b`, `w:i`... ligado: presente e sem `w:val` de "desligado". */
function ligado(pai: Element | undefined, nome: string): boolean {
  const e = pai ? filhos(pai, nome)[0] : undefined
  if (!e) return false
  const v = e.getAttributeNS(W, 'val')
  return !['0', 'false', 'none'].includes(v ?? '')
}

/** Letras do modelo que o PDF imita com as Liberation (as do tema, sem nome, também). */
const LETRAS_COMUNS = /^\s*$|arial|calibri|helvetica|liberation|arimo|carlito|cambria|ms gothic|segoe/i

function estiloDoTrecho(rPr: Element | undefined, tamanhoPadrao: number): EstiloDoTrecho {
  const fontes = rPr ? filhos(rPr, 'rFonts')[0] : undefined
  const fonte = fontes?.getAttributeNS(W, 'ascii') || fontes?.getAttributeNS(W, 'hAnsi') || ''
  const sz = numero(rPr ? filhos(rPr, 'sz')[0] : undefined)
  const cor = rPr ? filhos(rPr, 'color')[0]?.getAttributeNS(W, 'val') : null
  return {
    negrito: ligado(rPr, 'b'),
    italico: ligado(rPr, 'i'),
    sublinhado: ligado(rPr, 'u'),
    tamanho: sz ? sz / 2 : tamanhoPadrao,
    estreita: /narrow/i.test(fonte),
    especial: !LETRAS_COMUNS.test(fonte),
    cor: cor && /^[0-9a-f]{6}$/i.test(cor) ? cor.toUpperCase() : null,
  }
}

const ALINHAMENTOS: Record<string, Alinhamento> = {
  left: 'left',
  start: 'left',
  right: 'right',
  end: 'right',
  center: 'center',
  both: 'justify',
  distribute: 'justify',
}

/** Tamanho padrão do texto do documento (docDefaults), 11 pt se não houver. */
function tamanhoPadrao(partes: PartesDoPacote): number {
  const xml = textoDaParte(partes, 'word/styles.xml')
  if (!xml) return 11
  const padrao = todos(lerXml(xml), 'rPrDefault')[0]
  const sz = numero(padrao ? todos(padrao, 'sz')[0] : undefined)
  return sz ? sz / 2 : 11
}

/** Parágrafo com os trechos (texto e formatação) e as imagens em linha; as ancoradas ficam de fora. */
function lerParagrafo(p: Element, ctx: Contexto, padrao: number): ParagrafoDoModelo {
  const pPr = filhos(p, 'pPr')[0]
  const marca = pPr ? filhos(pPr, 'rPr')[0] : undefined
  const jc = pPr ? filhos(pPr, 'jc')[0]?.getAttributeNS(W, 'val') : null
  const trechos: TrechoDoModelo[] = []
  const imagens: ImagemDoModelo[] = []
  // Só os trechos deste parágrafo (não os de caixas de texto dentro dele).
  for (const r of todos(p, 'r').filter((r) => acima(r, 'p') === p)) {
    const rPr = filhos(r, 'rPr')[0]
    let texto = ''
    for (const filho of filhos(r)) {
      if (filho.localName === 't') texto += filho.textContent ?? ''
      else if (filho.localName === 'tab') texto += ' '
      else if (filho.localName === 'br') texto += '\n'
      else if (filho.localName === 'drawing' && todos(filho, 'inline', NS_WP).length) {
        const imagem = imagemDoDesenho(filho, ctx)
        if (imagem) imagens.push(imagem)
      }
    }
    if (texto) trechos.push({ texto, ...estiloDoTrecho(rPr, padrao) })
  }
  return {
    tipo: 'paragrafo',
    alinhamento: ALINHAMENTOS[jc ?? ''] ?? 'left',
    trechos,
    imagens,
    tamanho: estiloDoTrecho(marca, padrao).tamanho,
  }
}

/** Filhos de bloco, sem os invólucros de controle de conteúdo (`w:sdt`). */
function blocosDe(pai: Element): Element[] {
  return filhos(pai).flatMap((e) => {
    if (e.localName === 'sdt') {
      const conteudo = filhos(e, 'sdtContent')[0]
      return conteudo ? blocosDe(conteudo) : []
    }
    return e.localName === 'p' || e.localName === 'tbl' ? [e] : []
  })
}

function celulasDe(tr: Element): Element[] {
  return filhos(tr).flatMap((e) => {
    if (e.localName === 'sdt') {
      const conteudo = filhos(e, 'sdtContent')[0]
      return conteudo ? celulasDe(conteudo) : []
    }
    return e.localName === 'tc' ? [e] : []
  })
}

function lerTabela(tbl: Element, ctx: Contexto, padrao: number): TabelaDoModelo {
  const tblPr = filhos(tbl, 'tblPr')[0]
  const recuo = numero(tblPr ? filhos(tblPr, 'tblInd')[0] : undefined, 'w') ?? 0
  const grade = todos(filhos(tbl, 'tblGrid')[0] ?? tbl, 'gridCol').map((g) => twip(numero(g, 'w') ?? 0))
  const linhas = filhos(tbl, 'tr').map((tr) => {
    let coluna = 0
    return celulasDe(tr).map((tc) => {
      const tcPr = filhos(tc, 'tcPr')[0]
      const span = numero(tcPr ? filhos(tcPr, 'gridSpan')[0] : undefined) ?? 1
      const daGrade = grade.slice(coluna, coluna + span).reduce((a, b) => a + b, 0)
      coluna += span
      const largura = daGrade || twip(numero(tcPr ? filhos(tcPr, 'tcW')[0] : undefined, 'w') ?? 0)
      const centrada = (tcPr && filhos(tcPr, 'vAlign')[0]?.getAttributeNS(W, 'val')) === 'center'
      return { largura, centrada, blocos: lerBlocos(tc, ctx, padrao) }
    })
  })
  return { tipo: 'tabela', recuo: twip(recuo), linhas }
}

function lerBlocos(pai: Element, ctx: Contexto, padrao: number): BlocoDoModelo[] {
  return blocosDe(pai).map((b) => (b.localName === 'p' ? lerParagrafo(b, ctx, padrao) : lerTabela(b, ctx, padrao)))
}

// ---------------------------------------------------------------------------
// Página, cabeçalho e decoração

const A4: PaginaDoModelo = {
  largura: 595.3,
  altura: 841.9,
  margens: { topo: 72, direita: 54, base: 72, esquerda: 54, cabecalho: 35.4 },
}

function secaoDoDocumento(partes: PartesDoPacote): Element | null {
  const xml = textoDaParte(partes, DOCUMENTO)
  if (!xml) return null
  const corpo = todos(lerXml(xml), 'body')[0]
  const secoes = corpo ? filhos(corpo, 'sectPr') : []
  return secoes[secoes.length - 1] ?? null
}

function paginaDe(secao: Element | null): PaginaDoModelo {
  const tamanho = secao ? filhos(secao, 'pgSz')[0] : undefined
  const margem = secao ? filhos(secao, 'pgMar')[0] : undefined
  const m = (atributo: string, padrao: number) => {
    const v = numero(margem, atributo)
    return v === null ? padrao : twip(Math.abs(v))
  }
  return {
    largura: twip(numero(tamanho, 'w') ?? 0) || A4.largura,
    altura: twip(numero(tamanho, 'h') ?? 0) || A4.altura,
    margens: {
      topo: m('top', A4.margens.topo),
      direita: m('right', A4.margens.direita),
      base: m('bottom', A4.margens.base),
      esquerda: m('left', A4.margens.esquerda),
      cabecalho: m('header', A4.margens.cabecalho),
    },
  }
}

/** Caminho da parte do cabeçalho padrão (`w:headerReference w:type="default"` da última seção). */
function parteDoCabecalho(partes: PartesDoPacote, secao: Element | null): string | null {
  const ref = secao
    ? filhos(secao, 'headerReference').find((r) => r.getAttributeNS(W, 'type') === 'default')
    : undefined
  const id = ref?.getAttributeNS(NS_R, 'id')
  return id ? (relacoes(partes, DOCUMENTO).get(id) ?? null) : null
}

/** Deslocamento de um eixo da âncora (`wp:positionH`/`wp:positionV`): referência e distância em pontos. */
function eixo(ancora: Element, nome: string): { referencia: string; deslocamento: number; alinhamento: string | null } {
  const e = filhos(ancora, nome)[0]
  const deslocamento = e ? Number(filhos(e, 'posOffset')[0]?.textContent) : Number.NaN
  return {
    referencia: e?.getAttribute('relativeFrom') ?? 'page',
    deslocamento: Number.isFinite(deslocamento) ? emu(deslocamento) : 0,
    alinhamento: (e && filhos(e, 'align')[0]?.textContent) || null,
  }
}

/**
 * Imagens ancoradas (faixas decorativas) da parte, com a posição na página. Como o protótipo (`docxPdf`
 * l. 1300-1306): posição em relação à página ou à margem; faixa girada em pé que ocupa quase a altura da página fica
 * centrada na altura.
 */
function decoracaoDe(
  partes: PartesDoPacote,
  parte: string,
  pagina: PaginaDoModelo,
  todasAsPaginas: boolean,
): DecoracaoDoModelo[] {
  const xml = textoDaParte(partes, parte)
  if (!xml) return []
  const ctx = { partes, rels: relacoes(partes, parte) }
  const { margens } = pagina
  return todos(lerXml(xml), 'anchor', NS_WP).flatMap((ancora) => {
    const imagem = imagemDoDesenho(ancora, ctx)
    if (!imagem) return []
    const graus = Number(todos(ancora, 'xfrm', NS_A)[0]?.getAttribute('rot') ?? 0) / 60000 || 0
    const h = eixo(ancora, 'positionH')
    const v = eixo(ancora, 'positionV')
    const larguraUtil = pagina.largura - margens.esquerda - margens.direita
    let x = (h.referencia === 'page' ? 0 : margens.esquerda) + h.deslocamento
    if (h.alinhamento) {
      const [inicio, largura] = h.referencia === 'page' ? [0, pagina.largura] : [margens.esquerda, larguraUtil]
      x =
        h.alinhamento === 'right'
          ? inicio + largura - imagem.largura
          : h.alinhamento === 'center'
            ? inicio + (largura - imagem.largura) / 2
            : inicio
    }
    const baseY = v.referencia === 'page' ? 0 : todasAsPaginas ? margens.cabecalho : margens.topo
    const emPe = Math.abs(Math.sin((graus * Math.PI) / 180)) > 0.99
    const centroY =
      emPe && imagem.largura >= pagina.altura * 0.9 ? pagina.altura / 2 : baseY + v.deslocamento + imagem.altura / 2
    return [{ ...imagem, centroX: x + imagem.largura / 2, centroY, rotacao: graus, todasAsPaginas }]
  })
}

// ---------------------------------------------------------------------------
// Corpo: textos fixos

/** O que vem antes da data, no parágrafo da data ("São Paulo, "). */
function antesDaDataDe(corpo: Element, layout: ModeloWord): string {
  const ehData =
    layout === 'padrao'
      ? (t: string) => /^\d{1,2} de [a-zç]+ de \d{4}$/.test(t)
      : (t: string) => t === '[Data atualizada]'
  const t = todos(corpo, 't').find((x) => ehData(x.textContent ?? ''))
  const p = acima(t ?? null, 'p')
  if (!t || !p) return ''
  let texto = ''
  for (const x of todos(p, 't')) {
    if (x === t) break
    texto += x.textContent ?? ''
  }
  return texto
}

/** Parágrafos de um bloco do corpo (os de dentro das tabelas também), em ordem. */
function paragrafosDe(bloco: Element): Element[] {
  return bloco.localName === 'p' ? [bloco] : todos(bloco, 'p')
}

function textosDoCorpo(
  partes: PartesDoPacote,
  layout: ModeloWord,
  padrao: number,
): Pick<LeituraDoModelo, 'antesDaData' | 'textosFixos' | 'depoisDoCargo' | 'assinatura'> {
  const xml = textoDaParte(partes, DOCUMENTO)
  const corpo = xml ? todos(lerXml(xml), 'body')[0] : undefined
  if (!corpo) return { antesDaData: '', textosFixos: [], depoisDoCargo: [], assinatura: null }
  const ctx = { partes, rels: relacoes(partes, DOCUMENTO) }
  const blocos = blocosDe(corpo)
  const ehAssinatura = (b: Element) => b.localName === 'p' && textoDe(b).trim() === ANCORA_ASSINATURA
  const fim = blocos.findIndex(ehAssinatura)
  const condicoes = blocos.findIndex(
    (b) =>
      b.localName === 'tbl' && todos(b, 't').some((t) => (t.textContent ?? '').startsWith('Condições de pagamento')),
  )
  const inicio = condicoes >= 0 && condicoes < fim ? condicoes + 1 : fim
  const textosFixos =
    fim < 0
      ? []
      : blocos.slice(inicio, fim + 1).flatMap((b) => paragrafosDe(b).map((p) => lerParagrafo(p, ctx, padrao)))
  // Nome e cargo são os dois primeiros parágrafos com texto depois de "Atenciosamente," (T-66, R4).
  const depois = fim < 0 ? [] : blocos.slice(fim + 1).flatMap(paragrafosDe)
  const comTexto = depois.filter((p) => textoDe(p).trim() !== '')
  const [nome, cargo] = comTexto.map((p) => lerParagrafo(p, ctx, padrao).trechos[0])
  const celula = acima(comTexto[0] ?? null, 'tc')
  const tcW = celula ? numero(todos(celula, 'tcW')[0], 'w') : null
  const estilo = (t: TrechoDoModelo): EstiloDoTrecho => {
    const { texto: _, ...resto } = t
    return resto
  }
  return {
    antesDaData: antesDaDataDe(corpo, layout),
    textosFixos,
    depoisDoCargo: comTexto.slice(2).map((p) => lerParagrafo(p, ctx, padrao)),
    assinatura: nome && cargo ? { nome: estilo(nome), cargo: estilo(cargo), largura: tcW ? twip(tcW) : null } : null,
  }
}

// ---------------------------------------------------------------------------
// Entrada

/**
 * O cabeçalho padrão do modelo (o de todas as páginas). Nulo se o modelo não tem cabeçalho ou se ele não pôde ser
 * lido; nesse caso o PDF sai sem cabeçalho e a tela avisa.
 */
export function cabecalhoDoModelo(partes: PartesDoPacote): CabecalhoDoModelo | null {
  try {
    const parte = parteDoCabecalho(partes, secaoDoDocumento(partes))
    const xml = parte ? textoDaParte(partes, parte) : null
    if (!parte || !xml) return null
    const raiz = lerXml(xml).documentElement
    if (!raiz) return null
    const blocos = lerBlocos(raiz, { partes, rels: relacoes(partes, parte) }, tamanhoPadrao(partes))
    const temConteudo = (b: BlocoDoModelo): boolean =>
      b.tipo === 'paragrafo'
        ? b.imagens.length > 0 || b.trechos.some((t) => t.texto.trim())
        : b.linhas.some((l) => l.some((c) => c.blocos.some(temConteudo)))
    return blocos.some(temConteudo) ? { blocos } : null
  } catch {
    return null
  }
}

/** Tudo o que o PDF lê do modelo de Word do consultor (já aberto com `abrirPacote`). */
export function lerModeloDoPdf(partes: PartesDoPacote, layout: ModeloWord): LeituraDoModelo {
  const secao = secaoDoDocumento(partes)
  const pagina = paginaDe(secao)
  const parte = parteDoCabecalho(partes, secao)
  const decoracao = [
    ...(parte ? decoracaoDe(partes, parte, pagina, true) : []),
    ...decoracaoDe(partes, DOCUMENTO, pagina, false),
  ]
  return {
    pagina,
    cabecalho: cabecalhoDoModelo(partes),
    decoracao,
    ...textosDoCorpo(partes, layout, tamanhoPadrao(partes)),
  }
}
