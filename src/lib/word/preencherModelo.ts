/**
 * Preenche o modelo de Word do orçamento (T-66, Plano 3.2) com o conteúdo já pronto (`montarConteudoDoWord`):
 * troca textos, clona as linhas de serviço e tira as linhas que não se aplicam. Nenhuma regra de negócio aqui.
 *
 * Um caminho por layout, seguindo o protótipo: padrão = `orcDocXml` l. 1107-1162; coordenação = `orcDocXmlF`
 * l. 1168-1199; valores por opção = `opcDocRows` l. 1163-1167; acabamento = `orcFix`/`orcFixF`; prévia = `prevXml`.
 * As âncoras são as de `ancoras.ts` (as mesmas que o envio do modelo confere).
 */
import type { Document, Element } from '@xmldom/xmldom'
import { strFromU8, strToU8 } from 'fflate'
import type { ConteudoDoWord, LinhaDeValor, ServicoDoWord } from '@/domain/orcamento/conteudoWord'
import { ajustarLinhas, ajustarLinhasCoordenacao } from './ajustes'
import { type ImagemDaAssinatura, preencherAssinatura } from './assinatura'
import {
  achaTexto,
  acima,
  clona,
  contadorDeIds,
  escreverXml,
  filhos,
  insereDepois,
  lerXml,
  marca,
  poe,
  risca,
  textoDe,
  textos,
  tira,
  tiraRisco,
  tiraTrechos,
  todos,
  W,
} from './dom'
import { fecharPacote, type PartesDoPacote } from './pacote'

const DOCUMENTO = 'word/document.xml'

type Teste = string | ((texto: string) => boolean)

/** Linha (`w:tr`) do primeiro `w:t` que satisfaz o teste. */
const linhaDe = (raiz: Document | Element, teste: Teste) => acima(achaTexto(raiz, teste), 'tr')

/** Os `w:t` da linha com um destes textos exatos (sobras do modelo: ", se aplicável", "]", "2"). */
const sobras = (raiz: Element, ...lixo: string[]) => textos(raiz).filter((t) => lixo.includes(t.textContent ?? ''))

/** Arquivos: um parágrafo "• texto" por arquivo, a partir do parágrafo do modelo. Devolve o último. */
function poeNomes(paragrafo: Element, nomes: readonly string[]): Element {
  const molde = paragrafo.cloneNode(true) as Element
  let anterior = paragrafo
  nomes.forEach((nome, k) => {
    const p = k === 0 ? paragrafo : (molde.cloneNode(true) as Element)
    const [primeiro, ...resto] = textos(p)
    poe(primeiro, `• ${nome}`)
    tiraTrechos(resto)
    if (k > 0) insereDepois(p, anterior)
    anterior = p
  })
  return anterior
}

/**
 * "Forma de entrega:" e "Valor:" do serviço (T-121) e, depois deles, uma linha para cada extra (T-175), nesta ordem,
 * logo depois de `depoisDe`. Cada um copia o parágrafo da quantidade já preenchido: rótulo em negrito (o primeiro
 * `w:t`) e texto (o último).
 */
function poeDetalhes(molde: Element | null, depoisDe: Element | null, s: ServicoDoWord): void {
  if (!molde || !depoisDe) return
  let anterior = depoisDe
  for (const [rotulo, texto] of [
    ['Forma de entrega:', s.formaDeEntrega],
    ['Valor:', s.valorDoServico],
    ...s.extras.map((x) => [`${x.rotulo}:`, x.valor] as const),
  ] as const) {
    if (texto === null) continue
    const p = molde.cloneNode(true) as Element
    const [primeiro, ...resto] = textos(p)
    const ultimo = resto.pop()
    poe(primeiro, rotulo)
    poe(ultimo ?? null, ` ${texto}`)
    tiraTrechos(resto)
    insereDepois(p, anterior)
    anterior = p
  }
}

/** Linha de valor clonada do modelo: rótulo, valor e risco (com opções; `opcDocRows`). */
function linhaDeValor(
  molde: Element,
  rotulo: (t: string) => boolean,
  valor: (t: string) => boolean,
  v: LinhaDeValor,
  proximoId: () => string,
  lixo: readonly string[] = [],
): Element {
  const x = clona(molde, proximoId)
  const tRotulo = achaTexto(x, rotulo)
  if (tRotulo) tRotulo.textContent = v.rotulo
  poe(achaTexto(x, valor), v.valor)
  tiraTrechos(sobras(x, ...lixo))
  if (v.riscado) risca(x)
  else tiraRisco(x)
  return x
}

/** Prévia (`prevXml`): parágrafo em itálico, 9,5 pt, azul, justificado, logo depois da tabela das condições. */
function poePrevia(doc: Document, texto: string): void {
  if (!texto) return
  const p = doc.createElementNS(W, 'w:p')
  const pPr = doc.createElementNS(W, 'w:pPr')
  const espaco = doc.createElementNS(W, 'w:spacing')
  espaco.setAttributeNS(W, 'w:before', '160')
  espaco.setAttributeNS(W, 'w:after', '80')
  const jc = doc.createElementNS(W, 'w:jc')
  jc.setAttributeNS(W, 'w:val', 'both')
  pPr.appendChild(espaco)
  pPr.appendChild(jc)
  const r = doc.createElementNS(W, 'w:r')
  const rPr = doc.createElementNS(W, 'w:rPr')
  rPr.appendChild(doc.createElementNS(W, 'w:i'))
  const cor = doc.createElementNS(W, 'w:color')
  cor.setAttributeNS(W, 'w:val', '075985')
  const sz = doc.createElementNS(W, 'w:sz')
  sz.setAttributeNS(W, 'w:val', '19')
  rPr.appendChild(cor)
  rPr.appendChild(sz)
  const t = doc.createElementNS(W, 'w:t')
  t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
  t.textContent = texto
  r.appendChild(rPr)
  r.appendChild(t)
  p.appendChild(pPr)
  p.appendChild(r)
  const tabela = acima(
    achaTexto(doc, (x) => x.startsWith('Condições de pagamento')),
    'tbl',
  )
  if (tabela) insereDepois(p, tabela)
  else {
    const corpo = todos(doc, 'body')[0]
    const secao = corpo ? filhos(corpo, 'sectPr')[0] : undefined
    corpo?.insertBefore(p, secao ?? null)
  }
}

// ---------------------------------------------------------------------------
// Layout padrão (`orcDocXml`)

/** Rótulo e valor das linhas "Valor total:" e "Valor total com desconto:" do modelo padrão. */
const ROTULO_DO_VALOR_PADRAO = (t: string) => t === 'Valor total:' || t.startsWith('Valor total com desconto')
const VALOR_PADRAO = (t: string) => t === '[informar valor'

function preencherPadrao(doc: Document, c: ConteudoDoWord): void {
  const proximoId = contadorDeIds(doc)
  // Todas as âncoras antes de mexer: o texto preenchido nunca é confundido com o do modelo.
  const tNumero = achaTexto(doc, 'Número do Orçamento')
  const tData = achaTexto(doc, (t) => /^\d{1,2} de [a-zç]+ de \d{4}$/.test(t))
  const tSolicitante = achaTexto(doc, 'Nome do Solicitante ')
  const tDica = achaTexto(doc, (t) => t.startsWith('[Se for pessoa física'))
  const tEmpresa = achaTexto(doc, 'Nome da Empresa')
  const linhaServico = linhaDe(doc, (t) => t.startsWith('Especificar se é'))
  const linhaQuantidade = linhaDe(doc, 'Quantidade de arquivos:')
  const linhaValor = linhaDe(doc, 'Valor total:')
  const linhaDesconto = linhaDe(doc, 'Valor total com desconto: ')
  const linhaPrazo = linhaDe(doc, 'Prazo de entrega:')
  const linhaCondicao = linhaDe(doc, 'Condições de pagamento:')
  const linhaPagamento = linhaDe(doc, 'Forma de pagamento:')
  const linhaEdicao = linhaDe(doc, 'Se tradução/versão simples em PDF ou imagem não editável:')
  const linhaEditoracao = linhaDe(doc, 'Editoração')
  const naoAplicaveis = textos(doc)
    .filter((t) => t.textContent === 'Não aplicável')
    .map((t) => acima(t, 'tr'))
  const linhasVideo = [
    'Se vídeo:',
    'Transcrição de vídeo',
    'Revisão de transcrição de vídeo',
    'SRT',
    'Legenda embutida',
  ].map((t) => linhaDe(doc, t))
  if (!linhaServico || !linhaQuantidade || !linhaValor || !linhaDesconto || !linhaPrazo)
    throw new Error('modelo padrão sem as linhas de serviço e valores')

  // Cabeçalho
  poe(tNumero, c.numero)
  poe(tData, c.data.extenso)
  todos(doc, 'date')[0]?.setAttributeNS(W, 'w:fullDate', `${c.data.iso}T00:00:00Z`)
  tiraTrechos(tDica ? [tDica] : [])
  poe(tSolicitante, c.cliente.solicitante)
  if (c.cliente.empresa === null) tira(acima(tEmpresa, 'tr'))
  else poe(tEmpresa, c.cliente.empresa)

  // Serviços
  for (const s of c.servicos) {
    const r1 = clona(linhaServico, proximoId)
    const r2 = clona(linhaQuantidade, proximoId)
    poe(
      achaTexto(r1, (t) => t.startsWith('Especificar')),
      s.titulo,
    )
    tiraTrechos(sobras(r1, 'etc', '2', ']'))
    poe(achaTexto(r1, '[informar idioma 1]'), s.origem)
    poe(achaTexto(r1, '[informar idioma '), s.destino)
    if (!s.destino) tiraTrechos(sobras(r1, '⇢'))
    const tRotulo = achaTexto(r2, 'Quantidade de arquivos:')
    if (tRotulo) tRotulo.textContent = s.rotuloQuantidade
    const tQuantidade = achaTexto(r2, '[informar quantidade de arquivos]')
    const pQuantidade = acima(tQuantidade, 'p')
    poe(tQuantidade, s.quantidade)
    const pNomes = acima(achaTexto(r2, '[colocar os nomes dos arquivos'), 'p')
    let fim = pQuantidade
    if (pNomes) {
      if (s.arquivos.length) fim = poeNomes(pNomes, s.arquivos)
      else tira(pNomes)
    }
    poeDetalhes(pQuantidade, fim, s)
    linhaServico.parentNode?.insertBefore(r1, linhaServico)
    linhaServico.parentNode?.insertBefore(r2, linhaServico)
    for (const x of linhasDaOpcaoPadrao(s, linhaValor, linhaDesconto, linhaPrazo, proximoId))
      linhaServico.parentNode?.insertBefore(x, linhaServico)
  }
  tira(linhaServico)
  tira(linhaQuantidade)

  // Formatação e vídeo (R8)
  const [naoAplicavelFormatacao, naoAplicavelVideo] = naoAplicaveis
  if (!c.formatacao) for (const l of [linhaEdicao, linhaEditoracao, naoAplicavelFormatacao]) tira(l)
  else {
    const editoracao = c.formatacao.editoracao
    marca(linhaEditoracao, !!editoracao)
    marca(naoAplicavelFormatacao ?? null, !editoracao)
    const t = linhaEditoracao && achaTexto(linhaEditoracao, 'Editoração')
    if (t && editoracao) t.textContent = editoracao
  }
  const [, transcricao, revisao, srt, embutida] = linhasVideo
  if (!c.video) for (const l of [...linhasVideo, naoAplicavelVideo]) tira(l ?? null)
  else {
    marca(transcricao, false)
    marca(revisao, false)
    marca(srt, c.video.srt)
    marca(embutida, c.video.embutida)
    marca(naoAplicavelVideo ?? null, !c.video.srt && !c.video.embutida)
  }

  // Valores (R9)
  const [valor, comDesconto] = c.valores
  // A linha vazia de cima do modelo (vem riscada, protótipo l. 1155), antes de entrar qualquer linha de ajuste.
  const linhaDeCima = linhaValor.previousSibling
  // Linhas antes do "Valor total" (a taxa de urgência, T-175): clonadas do modelo antes de ele ser preenchido.
  for (const ajuste of c.ajustes)
    linhaValor.parentNode?.insertBefore(
      linhaDeValor(linhaDesconto, ROTULO_DO_VALOR_PADRAO, VALOR_PADRAO, ajuste, proximoId, [', se aplicável', ']']),
      linhaValor,
    )
  if (!valor) {
    tira(linhaValor)
    tira(linhaDesconto)
  } else {
    poe(achaTexto(linhaValor, '[informar valor'), valor.valor)
    tiraTrechos(sobras(linhaValor, ', se aplicável', ']'))
    if (valor.riscado) risca(linhaValor)
    else {
      tiraRisco(linhaValor)
      if (linhaDeCima?.nodeType === 1) tiraRisco(linhaDeCima as Element)
    }
    if (comDesconto) {
      const tRotulo = achaTexto(linhaDesconto, 'Valor total com desconto: ')
      if (tRotulo) tRotulo.textContent = comDesconto.rotulo
      poe(achaTexto(linhaDesconto, '[informar valor'), comDesconto.valor)
      tiraTrechos(sobras(linhaDesconto, ', se aplicável', ']'))
      tiraRisco(linhaDesconto)
    } else tira(linhaDesconto)
  }

  // Prazo (R10), condição (R11) e pagamento (R12)
  if (c.prazo === null) tira(linhaPrazo)
  else poe(achaTexto(linhaPrazo, '[informar prazo]'), c.prazo)
  if (linhaCondicao) poe(achaTexto(linhaCondicao, '[informar]'), c.condicao)
  if (linhaPagamento) {
    if (!c.pagamento) tira(linhaPagamento)
    else {
      const tRotulo = achaTexto(linhaPagamento, 'Forma de pagamento:')
      if (tRotulo) tRotulo.textContent = c.pagamento.rotulo
      poe(achaTexto(linhaPagamento, '[informar]'), c.pagamento.valor)
    }
  }
}

/** Valor e prazo da opção, logo depois das linhas do serviço (padrão). */
function linhasDaOpcaoPadrao(
  s: ServicoDoWord,
  linhaValor: Element,
  linhaDesconto: Element,
  linhaPrazo: Element,
  proximoId: () => string,
): Element[] {
  if (!s.opcao) return []
  const linhas = s.opcao.valores.map((v, k) =>
    linhaDeValor(k === 0 ? linhaValor : linhaDesconto, ROTULO_DO_VALOR_PADRAO, VALOR_PADRAO, v, proximoId, [
      ', se aplicável',
      ']',
    ]),
  )
  if (s.opcao.prazo !== null)
    linhas.push(
      linhaDeValor(
        linhaPrazo,
        (t) => t === 'Prazo de entrega:',
        (t) => t.startsWith('[informar'),
        { rotulo: 'Prazo:', valor: s.opcao.prazo, riscado: false },
        proximoId,
      ),
    )
  return linhas
}

// ---------------------------------------------------------------------------
// Layout da coordenação (`orcDocXmlF`)

function preencherCoordenacao(doc: Document, c: ConteudoDoWord): void {
  const proximoId = contadorDeIds(doc)
  const tNumero = achaTexto(doc, 'Número do orçamento')
  const tData = achaTexto(doc, '[Data atualizada]')
  const tCliente = achaTexto(doc, 'Nome do Cliente')
  const linhaServico = linhaDe(doc, 'SERVIÇO')
  const linhaQuantidade = linhaDe(doc, 'Quantidade de arquivos:')
  const linhaNomes = linhaDe(doc, '[NOMES DOS ARQUIVO ORÇADOS EM LISTA]')
  const linhaValor = linhaDe(doc, (t) => /^\s*Valor:\s*$/.test(t))
  const linhaPrazo = linhaDe(doc, (t) => t.startsWith('Prazo de entrega:'))
  const linhaCondicao = linhaDe(doc, 'Condições de pagamento:')
  const tPix = achaTexto(doc, (t) => /^Chave PIX/i.test(t))
  if (!linhaServico || !linhaQuantidade || !linhaNomes || !linhaValor || !linhaPrazo)
    throw new Error('modelo da coordenação sem as linhas de serviço e valores')

  poe(tNumero, c.numero)
  poe(tData, c.data.extenso)
  poe(tCliente, c.cliente.nomeDoCliente)

  const valorDe = (t: string) => t === '[INFORMAR]'
  for (const s of c.servicos) {
    const r1 = clona(linhaServico, proximoId)
    const r2 = clona(linhaQuantidade, proximoId)
    const r3 = clona(linhaNomes, proximoId)
    poe(achaTexto(r1, 'SERVIÇO'), s.titulo)
    poe(achaTexto(r1, 'IDIOMA 1'), s.origem)
    poe(achaTexto(r1, 'IDIOMA '), s.destino)
    tiraTrechos(sobras(r1, '2'))
    if (!s.destino) tiraTrechos(sobras(r1, '⇢'))
    const tRotulo = achaTexto(r2, 'Quantidade de arquivos:')
    if (tRotulo) tRotulo.textContent = s.rotuloQuantidade
    const tQuantidade = achaTexto(r2, '[NÚMERO DE ARQUIVOS]')
    const pQuantidade = acima(tQuantidade, 'p')
    poe(tQuantidade, s.quantidade)
    const pNomes = acima(achaTexto(r3, '[NOMES DOS ARQUIVO ORÇADOS EM LISTA]'), 'p')
    const fim = pNomes && s.arquivos.length ? poeNomes(pNomes, s.arquivos) : pQuantidade
    poeDetalhes(pQuantidade, fim, s)
    const antes = (x: Element) => linhaServico.parentNode?.insertBefore(x, linhaServico)
    antes(r1)
    antes(r2)
    if (s.arquivos.length) antes(r3)
    if (s.opcao) {
      for (const v of s.opcao.valores)
        antes(linhaDeValor(linhaValor, (t) => /Valor:\s*$/.test(t), valorDe, v, proximoId))
      if (s.opcao.prazo !== null)
        antes(
          linhaDeValor(
            linhaPrazo,
            (t) => t.startsWith('Prazo de entrega:'),
            valorDe,
            { rotulo: 'Prazo:', valor: s.opcao.prazo, riscado: false },
            proximoId,
          ),
        )
    }
  }
  tira(linhaServico)
  tira(linhaQuantidade)
  tira(linhaNomes)

  // Valores (R9): "Valor:" riscado e linha clonada "Valor com desconto:".
  const [valor, comDesconto] = c.valores
  // Linhas antes do "Valor:" (a taxa de urgência, T-175): clonadas do modelo antes de ele ser preenchido.
  for (const ajuste of c.ajustes)
    linhaValor.parentNode?.insertBefore(
      linhaDeValor(linhaValor, (t) => /Valor:\s*$/.test(t), valorDe, ajuste, proximoId),
      linhaValor,
    )
  if (!valor) tira(linhaValor)
  else {
    if (comDesconto) {
      const r2 = clona(linhaValor, proximoId)
      insereDepois(r2, linhaValor)
      const tRotulo = achaTexto(r2, (t) => /Valor:\s*$/.test(t))
      if (tRotulo) tRotulo.textContent = (tRotulo.textContent ?? '').replace('Valor:', comDesconto.rotulo)
      poe(achaTexto(r2, '[INFORMAR]'), comDesconto.valor)
      tiraRisco(r2)
    }
    poe(achaTexto(linhaValor, '[INFORMAR]'), valor.valor)
    if (valor.riscado) risca(linhaValor)
    else tiraRisco(linhaValor)
  }

  if (c.prazo === null) tira(linhaPrazo)
  else poe(achaTexto(linhaPrazo, '[INFORMAR]'), c.prazo)

  if (linhaCondicao) {
    poe(achaTexto(linhaCondicao, '[INFORMAR]'), c.condicao)
    if (c.comOpcoes) condicaoNumaCelula(doc, linhaCondicao, c.condicao)
  }

  // Pix (R12): a linha do modelo é trocada pela do Pix configurado (a chave do modelo nunca aparece) ou sai.
  if (tPix) {
    if (!c.pagamento) tira(acima(tPix, 'tr') ?? acima(tPix, 'p'))
    else {
      const p = acima(tPix, 'p')
      poe(tPix, `${c.pagamento.rotulo} ${c.pagamento.valor}`)
      if (p) tiraTrechos(textos(p).filter((t) => t !== tPix))
    }
  }
}

/** Com opções, a linha das condições vira uma célula só, centralizada (protótipo l. 1198). */
function condicaoNumaCelula(doc: Document, linha: Element, condicao: string): void {
  const tRotulo = achaTexto(linha, (t) => t.startsWith('Condições de pagamento:'))
  const celula = acima(tRotulo, 'tc')
  if (!tRotulo || !celula) return
  const celulas = filhos(linha, 'tc')
  const soma = (nome: string, atributo: string, padrao: number) =>
    celulas.reduce((a, tc) => {
      const e = todos(tc, nome)[0]
      return a + (e ? Number(e.getAttributeNS(W, atributo)) || padrao : padrao)
    }, 0)
  const span = soma('gridSpan', 'val', 1)
  const largura = soma('tcW', 'w', 0)
  const tcPr = filhos(celula, 'tcPr')[0]
  if (tcPr) {
    let gs = filhos(tcPr, 'gridSpan')[0]
    if (!gs) {
      gs = doc.createElementNS(W, 'w:gridSpan')
      const largura0 = filhos(tcPr, 'tcW')[0]
      if (largura0) insereDepois(gs, largura0)
      else tcPr.insertBefore(gs, tcPr.firstChild)
    }
    gs.setAttributeNS(W, 'w:val', String(span))
    const tw = filhos(tcPr, 'tcW')[0]
    if (tw && largura) tw.setAttributeNS(W, 'w:w', String(largura))
  }
  for (const jc of todos(celula, 'jc')) jc.setAttributeNS(W, 'w:val', 'center')
  const run = acima(tRotulo, 'r')
  if (run) for (const b of todos(run, 'b')) tira(b)
  poe(tRotulo, `Condições de pagamento: ${condicao}`)
  for (const tc of celulas) if (tc !== celula) tira(tc)
}

// ---------------------------------------------------------------------------
// Entrada

/**
 * Preenche o modelo (pacote já aberto) e devolve o .docx pronto. As partes do modelo não são alteradas.
 * @param imagem imagem da assinatura do consultor (só quando `conteudo.assinatura.temImagem`)
 */
export function preencherModeloWord(
  modelo: PartesDoPacote,
  conteudo: ConteudoDoWord,
  imagem: ImagemDaAssinatura | null = null,
): Uint8Array {
  const partes: PartesDoPacote = { ...modelo }
  const original = partes[DOCUMENTO]
  if (!original) throw new Error('modelo sem word/document.xml')
  const doc = lerXml(strFromU8(original))
  if (conteudo.layout === 'padrao') preencherPadrao(doc, conteudo)
  else preencherCoordenacao(doc, conteudo)
  poePrevia(doc, conteudo.previa)
  preencherAssinatura(doc, partes, conteudo.assinatura, conteudo.assinatura.temImagem ? imagem : null)
  const xml = escreverXml(doc)
  partes[DOCUMENTO] = strToU8(conteudo.layout === 'padrao' ? ajustarLinhas(xml) : ajustarLinhasCoordenacao(xml))
  return fecharPacote(partes)
}

/** Texto de cada parágrafo do corpo (para conferência e testes). */
export function paragrafosDoDocumento(xml: string): string[] {
  return todos(lerXml(xml), 'p').map((p) => textoDe(p))
}
