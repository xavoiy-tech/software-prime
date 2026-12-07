/**
 * Acabamento do documento já preenchido (T-66, Plano 3.2), igual ao protótipo `orcFix` l. 1086-1095 e
 * `orcFixF` l. 1098-1105: borda entre as opções, linha vazia compacta antes de "Condições de pagamento" e
 * espaçamentos das linhas de pagamento. Trabalha no texto do XML, linha a linha da tabela (os modelos não têm
 * tabela dentro de tabela).
 */

const BORDA = 'w:val="single" w:sz="4" w:space="0" w:color="BFBFBF" w:themeColor="background1" w:themeShade="BF"/>'
const TOPO = `<w:top ${BORDA}`
const BASE = `<w:bottom ${BORDA}`

const LINHA = /(<w:tr[ >][\s\S]*?<\/w:tr>)/

/** Texto de uma linha da tabela (os `w:t` juntos, sem espaço nas pontas). */
function textoDaLinha(tr: string): string {
  return (tr.match(/<w:t(?: [^>]*)?>[^<]*/g) ?? [])
    .map((t) => t.replace(/^<w:t[^>]*>/, ''))
    .join('')
    .trim()
}

/** Percorre as linhas da tabela; `ajusta` recebe o texto da linha, o da anterior e o da seguinte. */
function porLinha(xml: string, ajusta: (tr: string, texto: string, anterior: string, seguinte: string) => string) {
  const partes = xml.split(LINHA)
  const linhas: number[] = []
  for (let i = 1; i < partes.length; i += 2) linhas.push(i)
  const textosDasLinhas = linhas.map((i) => textoDaLinha(partes[i]))
  linhas.forEach((i, k) => {
    partes[i] = ajusta(partes[i], textosDasLinhas[k], textosDasLinhas[k - 1] ?? '', textosDasLinhas[k + 1] ?? '')
  })
  return partes.join('')
}

/** Elementos de `w:tcPr` que vêm depois de `w:tcBorders` (ordem do esquema do Word). */
const DEPOIS_DAS_BORDAS = /<w:(shd|noWrap|tcMar|textDirection|tcFitText|vAlign|hideMark)[\s/>]/

/** Põe `w:tcBorders` no lugar certo de um `w:tcPr` que não tem. */
function comBordas(dentro: string, bordas: string): string {
  const i = dentro.search(DEPOIS_DAS_BORDAS)
  const el = `<w:tcBorders>${bordas}</w:tcBorders>`
  return `<w:tcPr>${i < 0 ? dentro + el : dentro.slice(0, i) + el + dentro.slice(i)}</w:tcPr>`
}

/** Borda de cima em cada célula (se a célula ainda não tem). */
function comBordaDeCima(tr: string): string {
  return tr.replace(/<w:tcPr>([\s\S]*?)<\/w:tcPr>/g, (m, dentro: string) => {
    if (/<w:tcBorders>/.test(dentro))
      return /<w:top /.test(dentro) ? m : m.replace('<w:tcBorders>', `<w:tcBorders>${TOPO}`)
    return comBordas(dentro, TOPO)
  })
}

/** Borda de cima e, se pedida, de baixo, no lugar das que a célula tinha (ordem: top, left, bottom, right). */
function trocaBordas(tr: string, comBase: boolean): string {
  return tr.replace(/<w:tcPr>([\s\S]*?)<\/w:tcPr>/g, (m, dentro: string) => {
    const atual = /<w:tcBorders>([\s\S]*?)<\/w:tcBorders>/.exec(dentro)
    if (!atual) return comBordas(dentro, TOPO + (comBase ? BASE : ''))
    let bordas = TOPO + atual[1].replace(/<w:(top|bottom) [^>]*\/>/g, '')
    if (comBase) {
      const i = bordas.search(/<w:(right|end|insideH|insideV|tl2br|tr2bl) /)
      bordas = i < 0 ? bordas + BASE : bordas.slice(0, i) + BASE + bordas.slice(i)
    }
    return m.replace(atual[0], `<w:tcBorders>${bordas}</w:tcBorders>`)
  })
}

/** Linha vazia de altura mínima (antes de "Condições de pagamento"). */
function linhaCompacta(tr: string): string {
  let r = tr
    .replace(/<w:sz w:val="\d+"\/>/g, '<w:sz w:val="4"/>')
    .replace(/<w:szCs w:val="\d+"\/>/g, '<w:szCs w:val="4"/>')
  const altura = '<w:trHeight w:val="60" w:hRule="exact"/>'
  r = /<w:trPr>/.test(r)
    ? r.replace(/<w:trHeight[^>]*\/>/, '').replace('<w:trPr>', `<w:trPr>${altura}`)
    : r.replace(/^(<w:tr[^>]*>(?:<w:tblPrEx>[\s\S]*?<\/w:tblPrEx>)?)/, `$1<w:trPr>${altura}</w:trPr>`)
  return r
}

/** Elementos de `w:pPr` que vêm depois de `w:spacing` (ordem do esquema do Word). */
const DEPOIS_DO_ESPACAMENTO =
  /<w:(ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)[\s/>]/

/**
 * Espaçamento de 3 pt antes ou depois em cada parágrafo da linha. Já com espaçamento: `sobrescreve` troca o lado
 * pedido; senão fica como está. O `w:spacing` do `w:rPr` (espaço entre letras) não conta.
 */
function comEspaco(tr: string, lado: 'before' | 'after', sobrescreve: boolean): string {
  return tr.replace(/<w:pPr>([\s\S]*?)<\/w:pPr>/g, (m, dentro: string) => {
    const fimDoParagrafo = dentro.indexOf('<w:rPr>')
    const proprio = fimDoParagrafo < 0 ? dentro : dentro.slice(0, fimDoParagrafo)
    const atual = /<w:spacing [^>]*\/>/.exec(proprio)
    if (atual) {
      if (!sobrescreve) return m
      const novo = atual[0].includes(`w:${lado}=`)
        ? atual[0].replace(new RegExp(`w:${lado}="[^"]*"`), `w:${lado}="60"`)
        : atual[0].replace('<w:spacing ', `<w:spacing w:${lado}="60" `)
      return m.replace(atual[0], novo)
    }
    const i = dentro.search(DEPOIS_DO_ESPACAMENTO)
    const el = `<w:spacing w:${lado}="60"/>`
    return `<w:pPr>${i < 0 ? dentro + el : dentro.slice(0, i) + el + dentro.slice(i)}</w:pPr>`
  })
}

/** `orcFix`: os dois modelos. */
export function ajustarLinhas(xml: string): string {
  return porLinha(xml, (tr, texto, _anterior, seguinte) => {
    let r = tr
    if (/^[☒☐]?\s*Opção ([2-9]|\d\d)/.test(texto) || /^Se tradução\/versão simples/.test(texto)) r = comBordaDeCima(r)
    if (!texto && /^Condições de pagamento/.test(seguinte)) r = linhaCompacta(r)
    if (/^(Forma de pagamento|Chave pix)/.test(texto)) r = comEspaco(r, 'after', false)
    return r
  })
}

/** `orcFixF`: o modelo da coordenação (bordas da linha das condições e da linha do Pix). */
export function ajustarLinhasCoordenacao(xml: string): string {
  return porLinha(ajustarLinhas(xml), (tr, texto, anterior, seguinte) => {
    let r = tr
    if (/^Condições de pagamento/.test(texto))
      r = comEspaco(trocaBordas(r, !/^(Chave pix|Forma de pagamento)/.test(seguinte)), 'before', true)
    if (/^(Chave pix|Forma de pagamento)/.test(texto) && /^Condições/.test(anterior))
      r = comEspaco(r.replace(/<w:top w:val="single"[^>]*\/>/g, ''), 'after', true)
    return r
  })
}
