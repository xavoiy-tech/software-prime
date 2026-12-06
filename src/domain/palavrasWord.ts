/**
 * Contagem de palavras de um .docx (docs/04 "Estrutura": inclui caixas de texto, notas de rodapé e de fim).
 * Recebe os textos XML já extraídos do arquivo. Varre as marcas sem DOMParser (roda no navegador e no Node).
 *
 * Regras (spec T-38, R14–R19):
 * - partes: word/document.xml, word/footnotes.xml e word/endnotes.xml (cabeçalho, rodapé e comentários não entram);
 * - blocos mc:Fallback são ignorados (cópia antiga da caixa de texto);
 * - texto de um parágrafo = concatenação dos w:t; w:tab e w:br valem espaço; palavras = sequências sem espaço;
 * - cada w:t conta no parágrafo mais próximo que o contém (caixa de texto e parágrafo-âncora contam uma vez cada);
 * - notas "separator" e "continuationSeparator" não contam;
 * - entidades do XML são decodificadas.
 */

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const PREFIXOS_PADRAO: Record<string, string> = { w: NS_W, mc: NS_MC }

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodificarEntidades(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (todo, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10)
      return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : todo
    }
    return ENTIDADES[e] ?? todo
  })
}

// Comentário | CDATA | instrução/declaração | marca (abre, fecha ou vazia) | texto
const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][\s\S]*?>|<(\/?)([A-Za-z_][\w.:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g
const XMLNS = /\sxmlns(?::([\w.-]+))?\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const ATRIB_TYPE = /\s(?:[\w.-]+:)?type\s*=\s*(?:"([^"]*)"|'([^']*)')/

const contar = (texto: string) => (texto.match(/\S+/g) ?? []).length

/** Conta as palavras de uma parte. `notas` = só dentro de w:footnote/w:endnote que não sejam separadores. */
function contarParte(
  xml: string | null | undefined,
  notas: 'footnote' | 'endnote' | null,
): { palavras: number; paragrafos: number } {
  if (!xml) return { palavras: 0, paragrafos: 0 }
  const prefixos: Record<string, string> = { ...PREFIXOS_PADRAO }
  const ns = (prefixo: string) => prefixos[prefixo]
  let total = 0
  let reconhecidos = 0 // parágrafos do Word encontrados
  let ignorando = 0 // profundidade dentro de mc:Fallback
  let emTexto = 0 // dentro de w:t
  const paragrafos: { texto: string; conta: boolean }[] = []
  const notasAbertas: boolean[] = []
  const contaAqui = () => (notas === null ? true : (notasAbertas[notasAbertas.length - 1] ?? false))
  const acrescentar = (s: string) => {
    const p = paragrafos[paragrafos.length - 1]
    if (p) p.texto += s
  }

  for (const m of xml.matchAll(TOKEN)) {
    const [, cdata, fecha, nome, atributos, vazia, texto] = m
    if (nome === undefined) {
      if (ignorando || !emTexto) continue
      if (texto !== undefined) acrescentar(decodificarEntidades(texto))
      else if (cdata !== undefined) acrescentar(cdata)
      continue
    }
    if (!fecha && atributos) for (const x of atributos.matchAll(XMLNS)) prefixos[x[1] ?? ''] = x[2] ?? x[3] ?? ''
    const i = nome.indexOf(':')
    const local = i < 0 ? nome : nome.slice(i + 1)
    const espaco = ns(i < 0 ? '' : nome.slice(0, i))

    if (espaco === NS_MC && local === 'Fallback') {
      if (vazia) continue
      ignorando += fecha ? -1 : 1
      if (ignorando < 0) ignorando = 0
      continue
    }
    if (ignorando || espaco !== NS_W) continue

    if (local === 'p') {
      if (!fecha) reconhecidos++
      if (vazia) continue
      if (!fecha) paragrafos.push({ texto: '', conta: contaAqui() })
      else {
        const p = paragrafos.pop()
        if (p?.conta) total += contar(p.texto)
        // Fim de uma caixa de texto: separa o texto do parágrafo-âncora antes e depois dela.
        acrescentar(' ')
      }
    } else if (local === 't') {
      if (vazia) continue
      emTexto = fecha ? Math.max(0, emTexto - 1) : emTexto + 1
    } else if (local === 'tab' || local === 'br') {
      if (!fecha) acrescentar(' ')
    } else if (notas !== null && local === notas) {
      if (vazia) continue
      if (fecha) notasAbertas.pop()
      else {
        const tipo = atributos?.match(ATRIB_TYPE)
        notasAbertas.push(!/separator/i.test(tipo?.[1] ?? tipo?.[2] ?? ''))
      }
    }
  }
  // XML truncado: conta o que ficou aberto
  for (const p of paragrafos) if (p.conta) total += contar(p.texto)
  return { palavras: total, paragrafos: reconhecidos }
}

export function contarPalavrasWord({
  documento,
  notasRodape,
  notasFim,
}: {
  documento: string | null
  notasRodape?: string | null
  notasFim?: string | null
}): number {
  return (
    contarParte(documento, null).palavras +
    contarParte(notasRodape, 'footnote').palavras +
    contarParte(notasFim, 'endnote').palavras
  )
}

/**
 * Como contarPalavrasWord, mas devolve null quando o corpo não tem nenhum parágrafo reconhecido
 * (ex.: formato Strict Open XML, com outro namespace): a tela mostra "?" em vez de "0 palavras".
 */
export function palavrasDoWord({
  documento,
  notasRodape,
  notasFim,
}: {
  documento: string | null
  notasRodape?: string | null
  notasFim?: string | null
}): number | null {
  const corpo = contarParte(documento, null)
  if (corpo.paragrafos === 0) return null
  return corpo.palavras + contarParte(notasRodape, 'footnote').palavras + contarParte(notasFim, 'endnote').palavras
}
