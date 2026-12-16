/**
 * Desenho do PDF do orçamento (T-67, Plano 3.3): a partir do conteúdo do Word (`montarConteudoDoWord`, o mesmo do
 * .docx) e do que se lê do modelo do consultor (`lerModeloDoPdf`), monta a definição do pdfmake. É dado puro: os
 * testes conferem o texto sem gerar o arquivo.
 *
 * Mesma ordem e mesmos textos do Word preenchido (`src/lib/word/preencherModelo.ts`), nos dois layouts; tamanhos,
 * negritos e linhas cinza copiados dos modelos atuais. Cabeçalho, faixas decorativas, cidade da data e textos fixos
 * do fim vêm do modelo enviado em Configurações (AGENTS.md regra 10). Nenhuma regra de negócio aqui.
 */
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces'
import type { ConteudoDoWord, LinhaDeValor, ServicoDoWord } from '@/domain/orcamento/conteudoWord'
import { textoParaOPdf } from '@/domain/orcamento/textoDoPdf'
import { ANCORA_ASSINATURA } from '../word/ancoras'
import type {
  BlocoDoModelo,
  DecoracaoDoModelo,
  EstiloDoTrecho,
  LeituraDoModelo,
  ParagrafoDoModelo,
  TrechoDoModelo,
} from './cabecalhoDoModelo'

// ---------------------------------------------------------------------------
// Letras e estilos

/** Famílias embutidas (licença livre): Liberation Sans no lugar de Arial, Liberation Sans Narrow no de Arial Narrow. */
export const FAMILIAS = { normal: 'LiberationSans', estreita: 'LiberationSansNarrow' } as const

/** Arquivos de cada família (em `src/lib/pdf/fontes/`). A Liberation Sans não tem negrito itálico: vale o negrito. */
export const ARQUIVOS_DAS_FONTES = {
  [FAMILIAS.normal]: {
    normal: 'LiberationSans-Regular.ttf',
    bold: 'LiberationSans-Bold.ttf',
    italics: 'LiberationSans-Italic.ttf',
    bolditalics: 'LiberationSans-Bold.ttf',
  },
  [FAMILIAS.estreita]: {
    normal: 'LiberationSansNarrow-Regular.ttf',
    bold: 'LiberationSansNarrow-Bold.ttf',
    italics: 'LiberationSansNarrow-Italic.ttf',
    bolditalics: 'LiberationSansNarrow-BoldItalic.ttf',
  },
} as const

/** Linhas cinza dos modelos (`w:color="BFBFBF"`). */
const CINZA = '#BFBFBF'
/** Prévia (`poePrevia` do Word): itálico, 9,5 pt, azul. */
const COR_DA_PREVIA = '#075985'
/** Letra especial do nome (a manuscrita da coordenação) sai na letra normal, até este tamanho (T-67, pergunta 3). */
const MAXIMO_DA_LETRA_ESPECIAL = 14

interface Estilo {
  negrito?: boolean
  italico?: boolean
  sublinhado?: boolean
  riscado?: boolean
  /** Em pontos; 11 se não vier. */
  tamanho?: number
  /** Arial Narrow (o padrão do corpo dos dois modelos). */
  estreita?: boolean
  /** "1F3864"; nulo = preto. */
  cor?: string | null
}

type Trecho = { text: string } & Record<string, unknown>

function trecho(texto: string, e: Estilo = {}): Trecho {
  const t: Trecho = {
    text: textoParaOPdf(texto),
    font: e.estreita === false ? FAMILIAS.normal : FAMILIAS.estreita,
    fontSize: e.tamanho ?? 11,
  }
  if (e.negrito) t.bold = true
  if (e.italico) t.italics = true
  if (e.cor) t.color = `#${e.cor}`
  const decoracao = e.riscado ? 'lineThrough' : e.sublinhado ? 'underline' : null
  if (decoracao) t.decoration = decoracao
  return t
}

/** Um parágrafo: um nó de texto (os testes leem um nó = um parágrafo do Word). */
function paragrafo(trechos: Trecho[], resto: Record<string, unknown> = {}): Content {
  return { text: trechos, ...resto } as Content
}

/** Linha cinza na largura toda (as bordas de célula dos modelos). */
function linhaCinza(largura: number, margem: [number, number, number, number] = [0, 2, 0, 2]): Content {
  return {
    canvas: [{ type: 'line', x1: 0, y1: 0, x2: largura, y2: 0, lineWidth: 0.5, lineColor: CINZA }],
    margin: margem,
  }
}

/** Caixa de seleção desenhada (as letras embutidas não têm "☒" nem "☐"): marcada = com um X. */
export function caixa(marcada: boolean): Content {
  const lado = 8
  const x = [
    { type: 'line', x1: 1.8, y1: 1.8, x2: lado - 1.8, y2: lado - 1.8, lineWidth: 0.9 },
    { type: 'line', x1: lado - 1.8, y1: 1.8, x2: 1.8, y2: lado - 1.8, lineWidth: 0.9 },
  ]
  return {
    canvas: [{ type: 'rect', x: 0, y: 0, w: lado, h: lado, lineWidth: 0.6 }, ...(marcada ? x : [])],
    margin: [2, 1, 0, 0],
  } as Content
}

/** Colunas de larguras proporcionais (como a grade do Word), na largura dada. */
function colunas(grade: readonly number[], largura: number, celulas: Content[], gap = 0): Content {
  const total = grade.reduce((a, b) => a + b, 0)
  return {
    columns: celulas.map((c, i) => ({ width: (grade[i] / total) * largura - gap, stack: [c] })),
    columnGap: gap,
  } as Content
}

// ---------------------------------------------------------------------------
// O que vem do modelo (cabeçalho, textos fixos), lido por `cabecalhoDoModelo.ts`

function estiloDoModelo(e: EstiloDoTrecho): Estilo {
  return {
    negrito: e.negrito,
    italico: e.italico,
    sublinhado: e.sublinhado,
    tamanho: e.especial ? Math.min(e.tamanho, MAXIMO_DA_LETRA_ESPECIAL) : e.tamanho,
    estreita: e.estreita,
    cor: e.cor,
  }
}

function trechoDoModelo(t: TrechoDoModelo): Trecho {
  return trecho(t.texto, estiloDoModelo(t))
}

/**
 * Junta os trechos seguidos de mesmo estilo (o Word parte o texto em pedaços por motivos invisíveis, como em
 * "55 11 " + "98565 6813"): assim o telefone fica inteiro e não se parte no fim da linha.
 */
function juntarTrechos(trechos: readonly TrechoDoModelo[]): TrechoDoModelo[] {
  const juntos: TrechoDoModelo[] = []
  for (const t of trechos) {
    const anterior = juntos[juntos.length - 1]
    const { texto: _a, ...estiloAnterior } = anterior ?? { texto: '' }
    const { texto: _b, ...estilo } = t
    if (anterior && JSON.stringify(estiloAnterior) === JSON.stringify(estilo))
      juntos[juntos.length - 1] = { ...anterior, texto: anterior.texto + t.texto }
    else juntos.push(t)
  }
  return juntos
}

/** Parágrafo do modelo: imagens em linha (no tamanho do modelo, cabendo na largura) e o texto. */
function paragrafoDoModelo(p: ParagrafoDoModelo, largura: number): Content {
  const imagens: Content[] = p.imagens.map((img) => {
    const escala = Math.min(1, largura / img.largura)
    return { image: img.dataUrl, width: img.largura * escala, height: img.altura * escala, alignment: p.alinhamento }
  })
  const texto = p.trechos.length
    ? paragrafo(juntarTrechos(p.trechos).map(trechoDoModelo), { alignment: p.alinhamento, lineHeight: 1.05 })
    : imagens.length
      ? null
      : // Parágrafo vazio: a altura de uma linha na letra da marca do parágrafo.
        paragrafo([trecho(' ', { tamanho: p.tamanho, estreita: false })], { lineHeight: 1.05 })
  const partes = [...imagens, ...(texto ? [texto] : [])]
  return partes.length === 1 ? partes[0] : { stack: partes }
}

/** Blocos do modelo (parágrafos e tabelas sem borda, como no cabeçalho), na largura dada. */
function blocosDoModelo(blocos: readonly BlocoDoModelo[], largura: number): Content[] {
  return blocos.map((b) => {
    if (b.tipo === 'paragrafo') return paragrafoDoModelo(b, largura)
    return {
      stack: b.linhas.map((celulas) => {
        const grade = celulas.map((c) => c.largura || 1)
        const total = grade.reduce((a, x) => a + x, 0)
        return {
          columns: celulas.map((c, i) => {
            const w = (grade[i] / total) * largura
            return { width: w, stack: blocosDoModelo(c.blocos, w) }
          }),
          columnGap: 0,
        }
      }),
    } as Content
  })
}

/**
 * Faixa decorativa do modelo (imagem ancorada, girada): desenhada como SVG do tamanho da página, com a imagem
 * centrada na posição lida e girada como no Word.
 */
function decoracaoEmSvg(d: DecoracaoDoModelo, pagina: { largura: number; altura: number }): Content {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${pagina.largura}" height="${pagina.altura}" viewBox="0 0 ${pagina.largura} ${pagina.altura}">` +
    `<image x="${-d.largura / 2}" y="${-d.altura / 2}" width="${d.largura}" height="${d.altura}" ` +
    `preserveAspectRatio="none" transform="translate(${d.centroX} ${d.centroY}) rotate(${d.rotacao})" ` +
    `xlink:href="${d.dataUrl}"/></svg>`
  return { svg, width: pagina.largura, height: pagina.altura, absolutePosition: { x: 0, y: 0 } }
}

// ---------------------------------------------------------------------------
// O corpo, nos dois layouts

/** Larguras das colunas da linha do serviço (caixa, serviço, idioma 1, seta, idioma 2), da grade de cada modelo. */
const GRADE_DO_SERVICO = { padrao: [727, 3952, 2126, 709, 2835], coordenacao: [585, 2959, 1843, 992, 3686] }
/** Rótulo e valor das linhas de valor, prazo e condição. */
const GRADE_DOS_VALORES = { padrao: [5528, 4821], coordenacao: [5032, 5033] }
/** Caixa e texto das linhas de formatação e de vídeo (só no padrão). */
const GRADE_DAS_CAIXAS = [727, 9622]

interface Medidas {
  /** Largura útil da página (entre as margens). */
  largura: number
  layout: ConteudoDoWord['layout']
}

/** Rótulo à direita e valor à esquerda, nas duas colunas dos valores. */
function linhaDeRotulo(m: Medidas, rotulo: Trecho, valor: Trecho): Content {
  return colunas(
    GRADE_DOS_VALORES[m.layout],
    m.largura,
    [paragrafo([rotulo], { alignment: 'right' }), paragrafo([valor])],
    6,
  )
}

/** "Valor:" (riscado ou não) de um valor geral ou de uma opção. */
function linhaDoValor(m: Medidas, v: LinhaDeValor, tamanhoDoValor: number): Content {
  const negritoNoValor = m.layout === 'coordenacao'
  return linhaDeRotulo(
    m,
    trecho(v.rotulo, { negrito: true, tamanho: 12, riscado: v.riscado }),
    trecho(v.valor, { negrito: negritoNoValor, tamanho: tamanhoDoValor, riscado: v.riscado }),
  )
}

/** "Prazo:" / "Prazo de entrega:" (no padrão o rótulo é negrito; na coordenação, não). */
function linhaDoPrazo(m: Medidas, rotulo: string, prazo: string): Content {
  return linhaDeRotulo(m, trecho(rotulo, { negrito: m.layout === 'padrao' }), trecho(prazo))
}

/** Rótulo em negrito e texto no mesmo parágrafo ("Quantidade de arquivos: 2"). */
function rotuloETexto(rotulo: string, texto: string): Content {
  return paragrafo([trecho(rotulo, { negrito: true }), trecho(` ${texto}`)], { margin: [0, 1, 0, 0] })
}

/** Um serviço: título e idiomas, quantidade, arquivos, entrega e valor; com opções, o valor e o prazo da opção. */
function servico(m: Medidas, s: ServicoDoWord): Content[] {
  const linha = colunas(GRADE_DO_SERVICO[m.layout], m.largura, [
    caixa(true),
    paragrafo([trecho(s.titulo)]),
    paragrafo([trecho(s.origem)], { alignment: 'right' }),
    paragrafo([trecho(s.destino ? '→' : '', { tamanho: 14, estreita: false })], {
      alignment: 'center',
      margin: [0, -4, 0, 0],
    }),
    paragrafo([trecho(s.destino)]),
  ])
  const quantidade: Content[] = [
    rotuloETexto(s.rotuloQuantidade, s.quantidade),
    ...s.arquivos.map((a) => paragrafo([trecho(`• ${a}`)])),
    ...(s.formaDeEntrega === null ? [] : [rotuloETexto('Forma de entrega:', s.formaDeEntrega)]),
    ...(s.valorDoServico === null ? [] : [rotuloETexto('Valor:', s.valorDoServico)]),
    ...s.extras.map((x) => rotuloETexto(`${x.rotulo}:`, x.valor)),
  ]
  const opcao: Content[] = s.opcao
    ? [
        ...s.opcao.valores.map((v) => linhaDoValor(m, v, 12)),
        ...(s.opcao.prazo === null ? [] : [linhaDoPrazo(m, 'Prazo:', s.opcao.prazo)]),
      ]
    : []
  // As linhas cinza ficam onde os modelos as põem: no padrão, debaixo da quantidade; na coordenação, do título.
  return m.layout === 'padrao'
    ? [linha, ...quantidade, linhaCinza(m.largura), ...opcao]
    : [linha, linhaCinza(m.largura, [0, 1, 0, 1]), ...quantidade, ...opcao]
}

/** Linha com caixa (formatação e vídeo, só no padrão). */
function linhaComCaixa(m: Medidas, marcada: boolean, texto: string): Content {
  return colunas(GRADE_DAS_CAIXAS, m.largura, [caixa(marcada), paragrafo([trecho(texto)])])
}

function formatacaoEVideo(m: Medidas, c: ConteudoDoWord): Content[] {
  const blocos: Content[] = []
  if (c.formatacao) {
    const editoracao = c.formatacao.editoracao
    blocos.push({
      unbreakable: true,
      stack: [
        paragrafo([trecho('Se tradução/versão simples em PDF ou imagem não editável:', { negrito: true })]),
        linhaComCaixa(m, !!editoracao, editoracao ?? 'Editoração'),
        linhaComCaixa(m, !editoracao, 'Não aplicável'),
      ],
    })
  }
  if (c.video) {
    const { srt, embutida } = c.video
    blocos.push({
      unbreakable: true,
      stack: [
        paragrafo([trecho('Se vídeo:', { negrito: true })]),
        linhaComCaixa(m, false, 'Transcrição de vídeo'),
        linhaComCaixa(m, false, 'Revisão de transcrição de vídeo'),
        linhaComCaixa(m, srt, 'SRT'),
        linhaComCaixa(m, embutida, 'Legenda embutida'),
        linhaComCaixa(m, !srt && !embutida, 'Não aplicável'),
      ],
    })
  }
  return blocos
}

/** Valores gerais, prazo, condição e pagamento (Pix ou forma de pagamento). */
function valoresECondicoes(m: Medidas, c: ConteudoDoWord): Content[] {
  const [valor, comDesconto] = c.valores
  const linhas: Content[] = [linhaCinza(m.largura, [0, 6, 0, 3])]
  for (const ajuste of c.ajustes) linhas.push(linhaDoValor(m, ajuste, 12))
  if (valor) linhas.push(linhaDoValor(m, valor, 12))
  if (comDesconto) linhas.push(linhaDoValor(m, comDesconto, m.layout === 'padrao' ? 11 : 12))
  if (c.prazo !== null) linhas.push(linhaDoPrazo(m, 'Prazo de entrega:', c.prazo))
  if (m.layout === 'coordenacao' && c.comOpcoes)
    linhas.push(paragrafo([trecho(`Condições de pagamento: ${c.condicao}`)], { alignment: 'center' }))
  else
    linhas.push(
      linhaDeRotulo(m, trecho('Condições de pagamento:', { negrito: m.layout === 'padrao' }), trecho(c.condicao)),
    )
  if (m.layout === 'padrao') {
    if (c.pagamento)
      linhas.push(linhaDeRotulo(m, trecho(c.pagamento.rotulo, { negrito: true }), trecho(c.pagamento.valor)))
    linhas.push(linhaCinza(m.largura))
  } else {
    linhas.push(linhaCinza(m.largura))
    if (c.pagamento) {
      linhas.push(paragrafo([trecho(`${c.pagamento.rotulo} ${c.pagamento.valor}`)], { alignment: 'center' }))
      linhas.push(linhaCinza(m.largura))
    }
  }
  return [{ unbreakable: true, stack: linhas }]
}

/** Imagem da assinatura do consultor, já medida (altura 2,4 cm, largura proporcional até 6,3 cm; T-66 R4). */
export interface ImagemDaAssinaturaNoPdf {
  dataUrl: string
  /** Em pontos. */
  largura: number
  altura: number
}

/** "Atenciosamente," (último texto fixo), imagem, nome, cargo e o que o modelo põe depois (sem quebrar a página). */
function assinatura(
  m: Medidas,
  c: ConteudoDoWord,
  leitura: LeituraDoModelo,
  atenciosamente: ParagrafoDoModelo | null,
  imagem: ImagemDaAssinaturaNoPdf | null,
): Content {
  const estilos = leitura.assinatura
  const nome = estilos ? estiloDoModelo(estilos.nome) : { negrito: true, tamanho: 10, estreita: false }
  const cargo = estilos ? estiloDoModelo(estilos.cargo) : { tamanho: 10, estreita: false }
  const largura = Math.min(estilos?.largura ?? m.largura, m.largura)
  const bloco: Content[] = [
    ...(imagem
      ? [{ image: imagem.dataUrl, width: imagem.largura, height: imagem.altura, alignment: 'center' } as Content]
      : [paragrafo([trecho(' ', { tamanho: 10, estreita: false })])]),
    paragrafo([trecho(c.assinatura.nome, nome)], { alignment: 'center' }),
    ...(c.assinatura.cargo ? [paragrafo([trecho(c.assinatura.cargo, cargo)], { alignment: 'center' })] : []),
    ...leitura.depoisDoCargo.map((p) => paragrafoDoModelo(p, largura)),
  ]
  const lateral = (m.largura - largura) / 2
  return {
    unbreakable: true,
    stack: [
      ...(atenciosamente ? [paragrafoDoModelo(atenciosamente, m.largura)] : []),
      { stack: bloco, margin: [lateral, 4, lateral, 0] },
    ],
  }
}

/** Número, data e cliente (os rótulos do Word são o próprio texto a trocar: só os valores aparecem). */
function topo(c: ConteudoDoWord, leitura: LeituraDoModelo): Content[] {
  const tamanhoDoCliente = c.layout === 'padrao' ? 14 : 12
  const cliente =
    c.layout === 'padrao'
      ? [c.cliente.solicitante, ...(c.cliente.empresa === null ? [] : [c.cliente.empresa])]
      : [c.cliente.nomeDoCliente]
  return [
    paragrafo(
      [trecho('Orçamento: ', { negrito: true, tamanho: 12 }), trecho(c.numero, { negrito: true, tamanho: 12 })],
      {
        alignment: 'right',
      },
    ),
    paragrafo([trecho(`${leitura.antesDaData}${c.data.extenso}`, { tamanho: 12 })], { alignment: 'right' }),
    paragrafo([trecho(' ', { tamanho: 11 })]),
    ...cliente.map((nome) => paragrafo([trecho(nome, { negrito: true, tamanho: tamanhoDoCliente })])),
  ]
}

// ---------------------------------------------------------------------------
// Entrada

/**
 * Definição do PDF do orçamento.
 * @param leitura o que se lê do modelo de Word do consultor (`lerModeloDoPdf`)
 * @param imagem imagem da assinatura (só quando `conteudo.assinatura.temImagem` e a imagem pôde ser lida)
 */
export function definicaoDoPdf(
  conteudo: ConteudoDoWord,
  leitura: LeituraDoModelo,
  imagem: ImagemDaAssinaturaNoPdf | null,
): TDocumentDefinitions {
  const { pagina } = leitura
  const { margens } = pagina
  const m: Medidas = { largura: pagina.largura - margens.esquerda - margens.direita, layout: conteudo.layout }

  const [primeiro, ...outros] = conteudo.servicos
  const titulo: Content[] = [
    linhaCinza(m.largura, [0, 8, 0, 1]),
    paragrafo([trecho('Informações do Projeto', { negrito: true })], { margin: [0, 0, 0, 2] }),
  ]
  // Cada serviço inteiro numa página (nunca cortado ao meio); o título vai junto com o primeiro.
  const servicos: Content[] = [
    { unbreakable: true, stack: [...titulo, ...(primeiro ? servico(m, primeiro) : [])] },
    ...outros.map((s) => ({ unbreakable: true, stack: servico(m, s), margin: [0, 3, 0, 0] }) as Content),
  ]

  const fixos = leitura.textosFixos
  const ultimo = fixos[fixos.length - 1]
  const temAtenciosamente =
    !!ultimo &&
    ultimo.trechos
      .map((t) => t.texto)
      .join('')
      .trim() === ANCORA_ASSINATURA
  const antesDaAssinatura = temAtenciosamente ? fixos.slice(0, -1) : fixos

  const previa: Content[] = conteudo.previa
    ? [
        paragrafo([trecho(conteudo.previa, { italico: true, tamanho: 9.5, cor: COR_DA_PREVIA.slice(1) })], {
          alignment: 'justify',
          margin: [0, 8, 0, 4],
        }),
      ]
    : []

  const cabecalho = leitura.cabecalho
  const larguraDoCabecalho = pagina.largura - margens.esquerda - margens.direita
  const decoracao = leitura.decoracao

  return {
    pageSize: { width: pagina.largura, height: pagina.altura },
    pageMargins: [margens.esquerda, margens.topo, margens.direita, margens.base],
    info: { title: `Orçamento ${conteudo.numero}` },
    language: 'pt-BR',
    defaultStyle: { font: FAMILIAS.estreita, fontSize: 11, lineHeight: 1.05 },
    // Cabeçalho do modelo em todas as páginas (R3).
    header: cabecalho
      ? () => ({
          stack: blocosDoModelo(cabecalho.blocos, larguraDoCabecalho),
          margin: [margens.esquerda, margens.cabecalho, margens.direita, 0],
        })
      : undefined,
    // Faixas decorativas: as do cabeçalho em todas as páginas; as do corpo só na primeira, como no Word.
    background: decoracao.length
      ? (paginaAtual: number) =>
          decoracao.filter((d) => d.todasAsPaginas || paginaAtual === 1).map((d) => decoracaoEmSvg(d, pagina))
      : undefined,
    content: [
      ...topo(conteudo, leitura),
      ...servicos,
      ...formatacaoEVideo(m, conteudo),
      ...valoresECondicoes(m, conteudo),
      ...previa,
      ...antesDaAssinatura.map((p) => paragrafoDoModelo(p, m.largura)),
      assinatura(m, conteudo, leitura, temAtenciosamente ? ultimo : null, imagem),
    ],
  }
}
