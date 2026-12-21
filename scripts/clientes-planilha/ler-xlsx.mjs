// Leitor da planilha de clientes (T-126, parte 2): .xlsx → linhas de células, sem pacote novo (fflate + xmldom).
// Lê só a aba pedida: strings compartilhadas, células numéricas e de texto, títulos das linhas 1 e 2 (com células
// mescladas). Nenhuma função daqui imprime nem devolve em erro o texto de uma célula (dado real, AGENTS.md regra 6):
// as mensagens de erro dizem só a coluna ou a parte do arquivo.

import { DOMParser } from '@xmldom/xmldom'
import { strFromU8, unzipSync } from 'fflate'

/** Títulos esperados, coluna a coluna (A a R). Comparação sem acento, maiúscula, pontuação nem espaço repetido. */
export const COLUNAS = [
  { campo: 'empresa', titulos: ['empresa'] },
  { campo: 'follow', titulos: ['follow', 'follow up', 'followup'] },
  { campo: 'ramo', titulos: ['ramo'] },
  { campo: 'clienteDesde', titulos: ['cliente desde'] },
  { campo: 'contato', titulos: ['contato'] },
  { campo: 'endereco', titulos: ['endereco'] },
  { campo: 'particularidades', titulos: ['particularidades'] },
  { campo: 'email', titulos: ['email', 'e mail'] },
  { campo: 'telefone', titulos: ['telefone'] },
  { campo: 'prazo', titulos: ['prazo pagto', 'prazo pagamento', 'prazo de pagamento'] },
  { campo: 'banco', titulos: ['banco'] },
  { campo: 'forma', titulos: ['forma pagto', 'forma pagamento', 'forma de pagamento'] },
  { campo: 'simplesVersao', titulos: ['simples versao', 'simples v'] },
  { campo: 'simplesTraducao', titulos: ['simples traducao', 'simples t'] },
  { campo: 'juramentadaVersao', titulos: ['juramentada versao', 'juramentada v'] },
  { campo: 'juramentadaTraducao', titulos: ['juramentada traducao', 'juramentada t'] },
  { campo: 'revisao', titulos: ['revisao'] },
  { campo: 'obs', titulos: ['obs', 'observacoes', 'observacao'] },
]

/** Erro do leitor: a mensagem nunca leva texto da planilha. */
export class ErroPlanilha extends Error {
  constructor(mensagem) {
    super(mensagem)
    this.name = 'ErroPlanilha'
  }
}

const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships'

function xml(texto) {
  // Erros do parser trazem o trecho do XML: trocados por uma mensagem fixa.
  const erro = (nivel) => {
    if (nivel !== 'warning') throw new ErroPlanilha('arquivo da planilha com XML inválido')
  }
  return new DOMParser({ onError: erro }).parseFromString(texto, 'text/xml')
}

function filhos(no, nome) {
  const r = []
  for (let n = no.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && n.localName === nome) r.push(n)
  return r
}

function descendentes(no, nome) {
  return Array.from(no.getElementsByTagNameNS('*', nome))
}

/** Texto de um <si> ou <is>: os <t> diretos e os de cada <r> (sem a leitura fonética, <rPh>). */
function textoRico(no) {
  let s = ''
  for (const t of filhos(no, 't')) s += t.textContent ?? ''
  for (const r of filhos(no, 'r')) for (const t of filhos(r, 't')) s += t.textContent ?? ''
  return s
}

/** "AB" → 27 (base 1). */
export function indiceDaColuna(letras) {
  let n = 0
  for (const ch of letras.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

/** "M12" → { coluna: 13, linha: 12 }. */
export function separarReferencia(ref) {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref ?? '')
  if (!m) throw new ErroPlanilha('referência de célula inválida no arquivo')
  return { coluna: indiceDaColuna(m[1]), linha: Number(m[2]) }
}

/** Título normalizado: sem acento, minúsculo, sem pontuação, espaços únicos. */
export function normalizarTitulo(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function parte(arquivos, nome) {
  const b = arquivos[nome]
  if (!b) throw new ErroPlanilha(`parte ausente no arquivo da planilha (${nome})`)
  return strFromU8(b)
}

function caminhoDaAba(arquivos, aba) {
  const livro = xml(parte(arquivos, 'xl/workbook.xml'))
  const folha = descendentes(livro, 'sheet').find((s) => s.getAttribute('name') === aba)
  if (!folha) throw new ErroPlanilha(`aba "${aba}" não encontrada`)
  const rid =
    folha.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
    folha.getAttribute('r:id')
  const rels = xml(parte(arquivos, 'xl/_rels/workbook.xml.rels'))
  const rel = Array.from(rels.getElementsByTagNameNS(NS_PKG_REL, 'Relationship')).find(
    (r) => r.getAttribute('Id') === rid,
  )
  if (!rel) throw new ErroPlanilha(`aba "${aba}" sem ligação no arquivo`)
  const alvo = rel.getAttribute('Target') ?? ''
  return alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, '')}`
}

function lerCompartilhadas(arquivos) {
  if (!arquivos['xl/sharedStrings.xml']) return []
  return descendentes(xml(parte(arquivos, 'xl/sharedStrings.xml')), 'si').map(textoRico)
}

/**
 * Célula → { tipo: 'numero' | 'texto', valor } (valor = o texto exato gravado; número como "0.10000000000000001").
 * Vazia → null. Fórmula, erro e verdadeiro/falso são recusados (a planilha de clientes não tem).
 */
function lerCelula(c, compartilhadas) {
  const t = c.getAttribute('t') || 'n'
  if (filhos(c, 'f').length) throw new ErroPlanilha('célula com fórmula (não esperada)')
  const v = filhos(c, 'v')[0]?.textContent ?? null
  if (t === 's') {
    const i = Number(v)
    if (!Number.isInteger(i) || i < 0 || i >= compartilhadas.length)
      throw new ErroPlanilha('texto compartilhado ausente')
    const s = compartilhadas[i]
    return s === '' ? null : { tipo: 'texto', valor: s }
  }
  if (t === 'inlineStr') {
    const is = filhos(c, 'is')[0]
    const s = is ? textoRico(is) : ''
    return s === '' ? null : { tipo: 'texto', valor: s }
  }
  if (t === 'str') return v === null || v === '' ? null : { tipo: 'texto', valor: v }
  if (t === 'n') return v === null || v.trim() === '' ? null : { tipo: 'numero', valor: v.trim() }
  throw new ErroPlanilha(`célula de tipo não esperado (${t})`)
}

/** Faixas mescladas da aba: [{ de: {coluna, linha}, ate: {coluna, linha} }]. */
function lerMescladas(folha) {
  return descendentes(folha, 'mergeCell').map((m) => {
    const [de, ate] = (m.getAttribute('ref') ?? '').split(':')
    return { de: separarReferencia(de), ate: separarReferencia(ate ?? de) }
  })
}

/**
 * Lê a aba e devolve { linhas: Map<número da linha, Array<célula | null>> (índice 1 = coluna A), mescladas }.
 * Recusa linha ou coluna oculta? Não: a leitura do plano já conferiu que não há; o carregador lê tudo.
 */
export function lerAba(bytes, aba) {
  let arquivos
  try {
    arquivos = unzipSync(bytes)
  } catch {
    throw new ErroPlanilha('o arquivo não é uma planilha .xlsx (não abriu como pacote)')
  }
  const compartilhadas = lerCompartilhadas(arquivos)
  const folha = xml(parte(arquivos, caminhoDaAba(arquivos, aba)))
  const linhas = new Map()
  for (const row of descendentes(folha, 'row')) {
    let numero = Number(row.getAttribute('r'))
    for (const c of filhos(row, 'c')) {
      const ref = c.getAttribute('r')
      const { coluna, linha } = ref ? separarReferencia(ref) : { coluna: null, linha: numero }
      if (!Number.isInteger(numero) || numero < 1) numero = linha
      const celula = lerCelula(c, compartilhadas)
      if (!celula) continue
      if (coluna === null) throw new ErroPlanilha('célula sem referência no arquivo')
      if (!linhas.has(linha)) linhas.set(linha, [])
      linhas.get(linha)[coluna] = celula
    }
  }
  return { linhas, mescladas: lerMescladas(folha) }
}

/** Texto da célula de título, olhando a âncora da faixa mesclada quando a célula está dentro de uma. */
function tituloEm(linhas, mescladas, coluna, linha) {
  const faixa = mescladas.find(
    (m) => m.de.coluna <= coluna && coluna <= m.ate.coluna && m.de.linha <= linha && linha <= m.ate.linha,
  )
  const [c, l] = faixa ? [faixa.de.coluna, faixa.de.linha] : [coluna, linha]
  return linhas.get(l)?.[c]?.valor ?? ''
}

/**
 * Confere os 18 títulos (linhas 1 e 2 juntas: "Simples" + "Versão"). Devolve a lista de colunas diferentes
 * (número da coluna, base 1), sem o texto lido. Vazia = confere.
 */
export function conferirTitulos(linhas, mescladas) {
  const diferentes = []
  COLUNAS.forEach((col, i) => {
    const coluna = i + 1
    const partes = [tituloEm(linhas, mescladas, coluna, 1), tituloEm(linhas, mescladas, coluna, 2)]
      .map(normalizarTitulo)
      .filter(Boolean)
    // Título que ocupa as duas linhas (mesclado na vertical) aparece repetido: conta uma vez.
    const unicas = partes.filter((p, k) => partes.indexOf(p) === k)
    // O grupo pode estar em cima ou embaixo (na planilha recebida: "Versão" na linha 1, "Simples" na 2).
    const juntos = [unicas.join(' '), [...unicas].reverse().join(' ')]
    if (!juntos.some((t) => col.titulos.includes(t))) diferentes.push(coluna)
  })
  // Coluna a mais com título também é diferença (a planilha mudou).
  for (const l of [1, 2])
    for (let c = COLUNAS.length + 1; c < (linhas.get(l)?.length ?? 0); c++) if (linhas.get(l)?.[c]) diferentes.push(c)
  return [...new Set(diferentes)].sort((a, b) => a - b)
}

/**
 * Planilha de clientes → { linhas: [{ numero, celulas: { empresa, follow, … } }] } a partir da linha 3.
 * Para com ErroPlanilha se algum título não confere ("título diferente na coluna N") ou se há dado além da coluna R.
 */
export function lerPlanilhaDeClientes(bytes, { aba = 'Clientes' } = {}) {
  const { linhas, mescladas } = lerAba(bytes, aba)
  const diferentes = conferirTitulos(linhas, mescladas)
  if (diferentes.length) throw new ErroPlanilha(`título diferente na coluna ${diferentes.join(', ')}`)
  const dados = []
  for (const numero of [...linhas.keys()].sort((a, b) => a - b)) {
    if (numero <= 2) continue
    const celulas = linhas.get(numero)
    if (celulas.length > COLUNAS.length + 1) throw new ErroPlanilha(`linha ${numero} com dado além da coluna R`)
    const registro = {}
    COLUNAS.forEach((col, i) => {
      registro[col.campo] = celulas[i + 1] ?? null
    })
    if (Object.values(registro).some(Boolean)) dados.push({ numero, celulas: registro })
  }
  return { linhas: dados }
}
