// Planilha .xlsx mínima e inventada, montada em memória para os testes do carregador (T-126). Nenhum dado real.

import { strToU8, zipSync } from 'fflate'

const TITULOS_LINHA_1 = [
  'Empresa',
  'Follow',
  'Ramo',
  'Cliente desde',
  'Contato',
  'Endereço',
  'Particularidades',
  'E-mail',
  'Telefone',
  'Prazo Pagto',
  'Banco',
  'Forma Pagto',
  'Versão',
  'Tradução',
  'Versão',
  'Tradução',
  'Revisão',
  'Obs',
]

function letra(n) {
  let s = ''
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s
}

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * linhas: array de linhas de dados (a partir da linha 3); cada uma é um array de 18 valores:
 * número JS ou { n: '0.10000000000000001' } = célula numérica; texto = texto compartilhado; null = vazia.
 * `titulos` troca os títulos da linha 1 (para o teste de título diferente).
 */
export function xlsxFicticio(linhas, { titulos = TITULOS_LINHA_1, aba = 'Clientes', inline = false } = {}) {
  const compartilhadas = []
  const indice = (t) => {
    let i = compartilhadas.indexOf(t)
    if (i < 0) i = compartilhadas.push(t) - 1
    return i
  }
  const celula = (valor, col, linha) => {
    const ref = `${letra(col)}${linha}`
    if (valor === null || valor === undefined) return ''
    if (typeof valor === 'number') return `<c r="${ref}"><v>${valor}</v></c>`
    if (typeof valor === 'object' && 'n' in valor) return `<c r="${ref}"><v>${valor.n}</v></c>`
    if (inline) return `<c r="${ref}" t="inlineStr"><is><t>${esc(valor)}</t></is></c>`
    return `<c r="${ref}" t="s"><v>${indice(valor)}</v></c>`
  }
  const linhaXml = (valores, n) => `<row r="${n}">${valores.map((v, i) => celula(v, i + 1, n)).join('')}</row>`
  const linha2 = Array(18).fill(null)
  linha2[12] = 'Simples'
  linha2[14] = 'Juramentada'
  const mescladas = [
    ...Array.from({ length: 12 }, (_, i) => `${letra(i + 1)}1:${letra(i + 1)}2`),
    'M2:N2',
    'O2:P2',
    'Q1:Q2',
    'R1:R2',
  ]
  const folha =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    linhaXml(titulos, 1) +
    linhaXml(linha2, 2) +
    linhas.map((l, i) => linhaXml(l, i + 3)).join('') +
    `</sheetData><mergeCells count="${mescladas.length}">${mescladas.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells></worksheet>`
  const shared =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${compartilhadas.length}">` +
    compartilhadas.map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('') +
    '</sst>'
  const livro =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${aba}" sheetId="1" r:id="rId1"/></sheets></workbook>`
  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>'
  return zipSync({
    'xl/workbook.xml': strToU8(livro),
    'xl/_rels/workbook.xml.rels': strToU8(rels),
    'xl/worksheets/sheet1.xml': strToU8(folha),
    'xl/sharedStrings.xml': strToU8(shared),
  })
}

/** Linha de 18 colunas com os campos pedidos (o resto vazio). */
export function linhaFicticia(campos) {
  const ordem = [
    'empresa',
    'follow',
    'ramo',
    'clienteDesde',
    'contato',
    'endereco',
    'particularidades',
    'email',
    'telefone',
    'prazo',
    'banco',
    'forma',
    'simplesVersao',
    'simplesTraducao',
    'juramentadaVersao',
    'juramentadaTraducao',
    'revisao',
    'obs',
  ]
  return ordem.map((k) => campos[k] ?? null)
}
