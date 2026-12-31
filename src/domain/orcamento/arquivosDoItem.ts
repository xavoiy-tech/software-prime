/**
 * Arquivos de cada bloco do orçamento (T-55, R1 a R21). Regras puras sobre o estado do formulário (T-54);
 * a leitura em si (no navegador) fica em `src/lib/leitura-arquivos` e a tela em `formulario/SecaoArquivos`.
 *
 * Protótipo: `lerArqs` l. 1373–1374, `arqBoxHtml` l. 1379–1385, `fmtAvisoHtml` l. 1350, `splitArq`/`splitGo`
 * l. 1729–1738, `rmArq` l. 1740, `edArq` l. 1741, `pgParc` l. 1742, `_ps_`/`_fp_` l. 1849, `valArq` l. 1876.
 *
 * Nenhuma regra daqui lê conteúdo de arquivo: recebem só o que a leitura já devolveu (nome, páginas, duração...).
 * O preenchimento "só quando algo mudou" (páginas da formatação, minutos a legendar) fica em
 * `preenchimentoDosArquivos.ts`, chamado por `normalizar`.
 */

import {
  type ArquivoDoItem,
  aplicarLeitura,
  colarNomes,
  type ItemParaLeitura,
  type LeituraArquivo,
  nomesDeArquivos,
  paginasConsideradas,
  paginasSelecionadas,
  palavrasEstimadas,
  type ResumoLeitura,
  type RiscoDeFormatacao,
} from '../arquivos'
import {
  type ContextoDoFormulario,
  definirNomesDosArquivos,
  type EstadoDoFormulario,
  filhosDoBloco,
  type ResultadoDaAcao,
} from './formulario'
import {
  type ArquivoGravavel,
  type ItemGravavel,
  itemDoDominio,
  novoItemGravavel,
  type OrcamentoGravavel,
} from './gravacao'
import { cobrancaDaFormatacao, NOME_DA_FORMATACAO, numeroDoBloco, opcoesAtivas, usaArquivosDoAnterior } from './item'
import { itemTemValorPorArquivo } from './valorPorArquivo'

type ContextoDeIds = Pick<ContextoDoFormulario, 'novoId'>

// ---------------------------------------------------------------------------
// Auxiliares

const resultado = (estado: EstadoDoFormulario, aviso: string | null = null): ResultadoDaAcao => ({ estado, aviso })

const formatar = (n: number) => n.toLocaleString('pt-BR')

function trocarItem(estado: EstadoDoFormulario, n: number, f: (it: ItemGravavel) => ItemGravavel): EstadoDoFormulario {
  const it = estado.orc.itens[n]
  if (!it) return estado
  const novo = f(it)
  if (novo === it) return estado
  return { ...estado, orc: { ...estado.orc, itens: estado.orc.itens.map((x, i) => (i === n ? novo : x)) } }
}

const nomesDoItem = (it: Pick<ItemGravavel, 'arquivos'>) => it.arquivos.map((a) => a.nome)

const mesmaLista = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/** Soma das palavras por arquivo: só os preenchidos entram (vazio conta 0); tudo vazio = vazio. */
export function somaDasPalavrasPorArquivo(arquivos: readonly Pick<ArquivoGravavel, 'palavras'>[]): number | null {
  const preenchidos = arquivos.map((a) => a.palavras).filter((p): p is number => typeof p === 'number')
  return preenchidos.length ? preenchidos.reduce((s, p) => s + p, 0) : null
}

/** O bloco guarda as palavras por arquivo e o campo "Palavras" dele é só a soma (R17, `porArq` l. 1338). */
export function palavrasDoBlocoPorArquivo(
  orc: Pick<OrcamentoGravavel, 'valorPorArquivo' | 'itens'>,
  n: number,
): boolean {
  const it = orc.itens[n]
  if (!it) return false
  return itemTemValorPorArquivo({
    valorPorArquivo: orc.valorPorArquivo,
    servico: it.servico,
    usaArquivosDoAnterior: usaArquivosDoAnterior(orc.itens.map(itemDoDominio), n),
    arquivos: it.arquivos.length,
  })
}

/** Com "valor por arquivo", as palavras do bloco são a soma das palavras dos arquivos. */
function acertarPalavras(estado: EstadoDoFormulario, n: number): EstadoDoFormulario {
  if (!palavrasDoBlocoPorArquivo(estado.orc, n)) return estado
  const soma = somaDasPalavrasPorArquivo(estado.orc.itens[n].arquivos)
  return trocarItem(estado, n, (it) => (it.palavras === soma ? it : { ...it, palavras: soma }))
}

/** Diagramação/Editoração: as páginas do bloco recebem o total considerado, quando ele é maior que zero (R9). */
function comPaginasConsideradas(it: ItemGravavel): ItemGravavel {
  if (cobrancaDaFormatacao(it) !== 'pagina') return it
  const total = paginasConsideradas(it.arquivos, nomesDoItem(it))
  return total > 0 && it.paginas !== total ? { ...it, paginas: total } : it
}

// ---------------------------------------------------------------------------
// Ler os arquivos escolhidos (R3, R13–R15, R20)

/**
 * Aplica ao bloco o que foi lido dos arquivos escolhidos (selecionar ou arrastar substitui a lista). Adapta o
 * bloco a `aplicarLeitura` (T-38) e devolve o resultado ao formato da tela: o que já era lido do mesmo nome, a
 * seleção de páginas e as palavras digitadas ficam; nome novo ganha id. Nos vídeos, a duração acompanha o nome.
 * `palavrasPorArquivo`: o bloco soma as palavras dos arquivos (R17); então a soma refaz as palavras do bloco.
 */
export function aplicarLeituraAoItem(
  item: ItemGravavel,
  leituras: readonly LeituraArquivo[],
  novoId: () => string,
  { palavrasPorArquivo = false }: { palavrasPorArquivo?: boolean } = {},
): { item: ItemGravavel; resumo: ResumoLeitura } {
  const video = item.servico === 'video'
  const nomesAntes = nomesDoItem(item)
  const entrada: ItemParaLeitura = {
    servico: video ? 'video' : 'outro',
    formatacao: item.formatacao ? NOME_DA_FORMATACAO[item.formatacao] : null,
    palavras: item.palavras,
    paginasFormatacao: item.paginas,
    arquivos: item.arquivos,
    palavrasPorArquivo: item.arquivos.map((a) => ({ nome: a.nome, palavras: a.palavras })),
    videos: item.videos.map((v, k) => ({
      nome: nomesAntes[k] ?? '',
      min: v.duracaoSeg === null ? null : Math.floor(v.duracaoSeg / 60),
      seg: v.duracaoSeg === null ? null : v.duracaoSeg % 60,
    })),
    formatacaoConferida: item.formatacaoConferida,
  }
  const lido = aplicarLeitura(entrada, leituras)
  if (lido.item === entrada) return { item, resumo: lido.resumo }

  const arquivos: ArquivoGravavel[] = lido.item.arquivos.map((a) => ({
    ...a,
    id: item.arquivos.find((x) => x.nome === a.nome)?.id ?? novoId(),
    palavras: lido.item.palavrasPorArquivo.find((p) => p.nome === a.nome)?.palavras ?? null,
  }))
  const videos = video
    ? lido.item.videos.map((v) => ({
        duracaoSeg: v.min === null && v.seg === null ? null : (v.min ?? 0) * 60 + (v.seg ?? 0),
      }))
    : item.videos
  const novo: ItemGravavel = {
    ...item,
    arquivos,
    videos,
    palavras: palavrasPorArquivo ? somaDasPalavrasPorArquivo(arquivos) : lido.item.palavras,
    paginas: lido.item.paginasFormatacao,
    formatacaoConferida: false,
  }
  return { item: novo, resumo: lido.resumo }
}

export interface ResultadoDaLeitura extends ResultadoDaAcao {
  /** Frases do que foi preenchido sozinho (R14, R15); vazio quando nada mudou. */
  mensagens: string[]
}

/**
 * R20: aplica a leitura ao bloco **pelo id**, sobre o estado de depois da leitura. Bloco que já não existe ou que
 * não tem arquivos próprios: descarta.
 */
export function aplicarLeituraAoBloco(
  estado: EstadoDoFormulario,
  idDoBloco: string,
  leituras: readonly LeituraArquivo[],
  ctx: ContextoDeIds,
): ResultadoDaLeitura {
  const n = estado.orc.itens.findIndex((x) => x.id === idDoBloco)
  const it = estado.orc.itens[n]
  const semArquivos =
    !it ||
    it.origemExtraDe ||
    it.servico === 'apostilamento' ||
    it.servico === 'interpretacao' ||
    usaArquivosDoAnterior(estado.orc.itens.map(itemDoDominio), n)
  if (semArquivos) return { ...resultado(estado), mensagens: [] }
  const lido = aplicarLeituraAoItem(it, leituras, ctx.novoId)
  if (lido.item === it) return { ...resultado(estado), mensagens: [] }
  // "Valor por arquivo" vale sobre o bloco já com a lista nova (a primeira leitura de um bloco sem lista também).
  const novo = acertarPalavras(
    trocarItem(estado, n, () => lido.item),
    n,
  )
  return { ...resultado(novo), mensagens: mensagensDaLeitura(lido.resumo) }
}

// ---------------------------------------------------------------------------
// Lista de nomes (R2, R10, R11)

/** Duração dos vídeos acompanha o nome do vídeo, não a posição (R11). */
function videosPorNome(antes: ItemGravavel, depois: ItemGravavel): ItemGravavel['videos'] {
  const nomesAntes = nomesDoItem(antes)
  return depois.arquivos.map((a, k) => {
    const j = nomesAntes.indexOf(a.nome)
    if (j >= 0) return antes.videos[j] ?? { duracaoSeg: null }
    return k >= nomesAntes.length ? (antes.videos[k] ?? { duracaoSeg: null }) : { duracaoSeg: null }
  })
}

/**
 * "Editar lista" / "Pronto" (R11): a lista passa a ser `nomes`. Nome igual mantém id, leitura, seleção e palavras;
 * nome novo entra sem leitura; quem saiu leva a leitura e a seleção embora. Vídeo: a duração acompanha o nome.
 */
export function trocarListaDeNomes(
  estado: EstadoDoFormulario,
  n: number,
  nomes: readonly string[],
  ctx: ContextoDeIds,
): ResultadoDaAcao {
  const it = estado.orc.itens[n]
  if (!it) return resultado(estado)
  let novo = definirNomesDosArquivos(it, nomes, ctx.novoId)
  if (mesmaLista(nomesDoItem(it), nomesDoItem(novo))) return resultado(estado)
  if (it.servico === 'video') novo = { ...novo, videos: videosPorNome(it, novo) }
  if (!novo.arquivos.length) novo = { ...novo, quantidadeArquivos: null }
  // Nome novo na lista: o "Conferi" da formatação volta a ser pedido (R16).
  const antes = new Set(nomesDoItem(it))
  if (novo.arquivos.some((a) => !antes.has(a.nome))) novo = { ...novo, formatacaoConferida: false }
  return resultado(
    acertarPalavras(
      trocarItem(estado, n, () => novo),
      n,
    ),
  )
}

/**
 * Nomes do texto de "Editar lista" (um por linha). Linha igual a um nome que já está na lista fica inteira (um nome
 * real pode ter ";"); as outras passam pela limpeza de texto colado (aspas, caminho, ";").
 */
export function nomesDoTextoEditado(texto: string, atuais: readonly string[]): string[] {
  return String(texto ?? '')
    .split(/\r?\n/)
    .flatMap((linha) => (atuais.includes(linha.trim()) ? [linha.trim()] : nomesDeArquivos(linha)))
}

/** Colar acrescenta ao fim da lista, sem repetir e ignorando arquivos de sistema (R2). */
export function colarNomesNaLista(
  estado: EstadoDoFormulario,
  n: number,
  texto: string,
  ctx: ContextoDeIds,
): ResultadoDaAcao {
  const it = estado.orc.itens[n]
  if (!it) return resultado(estado)
  const atual = nomesDoItem(it)
  const lista = colarNomes(atual, texto)
  return lista.length === atual.length ? resultado(estado) : trocarListaDeNomes(estado, n, lista, ctx)
}

/** "×" de um arquivo: sai da lista com a leitura, a seleção e as palavras dele (R10). */
export function removerArquivo(estado: EstadoDoFormulario, n: number, k: number): ResultadoDaAcao {
  const it = estado.orc.itens[n]
  if (!it?.arquivos[k]) return resultado(estado)
  const arquivos = it.arquivos.filter((_, j) => j !== k)
  const novo: ItemGravavel = {
    ...it,
    arquivos,
    videos: it.servico === 'video' ? it.videos.filter((_, j) => j !== k) : it.videos,
    quantidadeArquivos: arquivos.length ? it.quantidadeArquivos : null,
  }
  return resultado(
    acertarPalavras(
      trocarItem(estado, n, () => novo),
      n,
    ),
  )
}

// ---------------------------------------------------------------------------
// Páginas (R8, R9)

function trocarArquivo(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  f: (a: ArquivoGravavel) => ArquivoGravavel,
): EstadoDoFormulario {
  return trocarItem(estado, n, (it) =>
    it.arquivos[k] ? { ...it, arquivos: it.arquivos.map((a, j) => (j === k ? f(a) : a)) } : it,
  )
}

/** "Págs." digitada num arquivo cujo total o sistema não descobriu (R8). */
export function mudarPaginasDoArquivo(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  paginas: number | null,
): ResultadoDaAcao {
  const e = trocarArquivo(estado, n, k, (a) => ({ ...a, paginas }))
  // Só preenche as páginas do bloco se estavam vazias (R13): o que a pessoa digitou lá não é sobrescrito.
  return resultado(trocarItem(e, n, (it) => (it.paginas ? it : comPaginasConsideradas(it))))
}

/** "Páginas a considerar" de um arquivo, como "1-3, 6" (R9). */
export function mudarSelecaoDePaginas(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  selecao: string,
): ResultadoDaAcao {
  const e = trocarArquivo(estado, n, k, (a) => ({ ...a, selecaoPaginas: selecao }))
  return resultado(trocarItem(e, n, comPaginasConsideradas))
}

/** Caixa "Só parte das páginas": desligar apaga as seleções (R9). */
export function alternarPaginasParciais(estado: EstadoDoFormulario, n: number, ligado: boolean): ResultadoDaAcao {
  return resultado(
    trocarItem(estado, n, (it) =>
      comPaginasConsideradas({
        ...it,
        paginasParciais: ligado,
        arquivos: ligado ? it.arquivos : it.arquivos.map((a) => (a.selecaoPaginas ? { ...a, selecaoPaginas: '' } : a)),
      }),
    ),
  )
}

// ---------------------------------------------------------------------------
// Palavras por arquivo (R17)

/** Palavras digitadas num arquivo; com "valor por arquivo", o bloco recalcula a soma. */
export function mudarPalavrasDoArquivo(
  estado: EstadoDoFormulario,
  n: number,
  k: number,
  palavras: number | null,
): ResultadoDaAcao {
  return resultado(
    acertarPalavras(
      trocarArquivo(estado, n, k, (a) => ({ ...a, palavras })),
      n,
    ),
  )
}

/**
 * Caixa "Valor por arquivo" (vale para o orçamento todo). Ligada, o campo Palavras de cada bloco com lista vira a
 * soma. Desligada, as palavras por arquivo continuam guardadas e o campo do bloco mantém o último valor.
 */
export function ligarValorPorArquivo(estado: EstadoDoFormulario, ligado: boolean): ResultadoDaAcao {
  let e: EstadoDoFormulario = { ...estado, orc: { ...estado.orc, valorPorArquivo: ligado } }
  if (ligado) for (let n = 0; n < e.orc.itens.length; n++) e = acertarPalavras(e, n)
  return resultado(e)
}

// ---------------------------------------------------------------------------
// Separar arquivos (R12)

export const AVISO_MARQUE_OS_ARQUIVOS = 'Marque os arquivos que vão para o novo bloco'
export const AVISO_DEIXE_UM_ARQUIVO = 'Deixe pelo menos um arquivo neste bloco'

/**
 * "Separar arquivos": só com a resposta "Não" à pergunta do mesmo serviço e par de idiomas, sem opções e fora
 * da versão dupla, num bloco com pelo menos dois arquivos próprios. (O protótipo só tinha o botão no "modo
 * avançado", que é código morto: aqui vale como "Não"; decisão provisória do planejador, pergunta F2 da spec.)
 */
export function podeSepararArquivos(
  orc: Pick<OrcamentoGravavel, 'mesmoServicoEPar' | 'comOpcoes' | 'opcoesPorServico' | 'itens'>,
  n: number,
): boolean {
  const it = orc.itens[n]
  return (
    orc.mesmoServicoEPar === false &&
    !!it &&
    !opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico) &&
    !it.dupla &&
    !it.origemExtraDe &&
    it.servico !== 'apostilamento' &&
    it.servico !== 'interpretacao' &&
    !usaArquivosDoAnterior(orc.itens.map(itemDoDominio), n) &&
    it.arquivos.length > 1
  )
}

/** Soma das palavras só se todos os arquivos têm; senão vazio. */
const palavrasSeTodosTem = (arquivos: readonly ArquivoGravavel[]): number | null =>
  arquivos.length && arquivos.every((a) => typeof a.palavras === 'number')
    ? arquivos.reduce((s, a) => s + (a.palavras ?? 0), 0)
    : null

/**
 * "Mover para um novo bloco" (`splitGo` l. 1730): os arquivos marcados (`marcados` = posições na lista) vão para
 * um bloco novo logo abaixo (depois dos "+ idioma"), com o mesmo serviço, idioma de origem, formatação, "em todos
 * os arquivos" e entrega, sem idioma de destino. Levam a leitura e as palavras, com ids novos. Palavras de cada
 * bloco = soma das palavras por arquivo se todos têm; senão vazio. Com Diagramação/Editoração, as páginas de cada
 * bloco são as páginas consideradas dos seus arquivos (ou vazio).
 */
export function separarArquivos(
  estado: EstadoDoFormulario,
  n: number,
  marcados: readonly number[],
  ctx: ContextoDeIds,
): ResultadoDaAcao {
  const itens = estado.orc.itens
  const it = itens[n]
  if (!it || !podeSepararArquivos(estado.orc, n)) return resultado(estado)
  const sel = new Set(marcados.filter((k) => Number.isInteger(k) && k >= 0 && k < it.arquivos.length))
  if (!sel.size) return resultado(estado, AVISO_MARQUE_OS_ARQUIVOS)
  if (sel.size >= it.arquivos.length) return resultado(estado, AVISO_DEIXE_UM_ARQUIVO)

  const video = it.servico === 'video'
  const base = novoItemGravavel(ctx.novoId(), it.servico, ctx.novoId())
  const movidos = it.arquivos.filter((_, k) => sel.has(k)).map((a) => ({ ...a, id: ctx.novoId() }))
  const ficam = it.arquivos.filter((_, k) => !sel.has(k))
  const ajustar = (bloco: ItemGravavel): ItemGravavel => {
    let b = bloco
    if (!video) b = { ...b, palavras: palavrasSeTodosTem(b.arquivos) }
    if (cobrancaDaFormatacao(b) === 'pagina') {
      const total = paginasConsideradas(b.arquivos, nomesDoItem(b))
      b = { ...b, paginas: total > 0 ? total : null }
    }
    return b
  }
  const novo = ajustar({
    ...base,
    idiomaOrigem: it.idiomaOrigem,
    formatacao: it.formatacao,
    formatacaoTodosArquivos: it.formatacaoTodosArquivos,
    entrega: it.entrega,
    paginasParciais: it.paginasParciais,
    arquivos: movidos,
    videos: video ? it.videos.filter((_, k) => sel.has(k)) : [],
    quantidadeArquivos: movidos.length,
  })
  const fica = ajustar({
    ...it,
    arquivos: ficam,
    videos: video ? it.videos.filter((_, k) => !sel.has(k)) : it.videos,
    quantidadeArquivos: ficam.length,
  })
  const faltamPalavras = !video && (novo.palavras === null || fica.palavras === null)
  const depois = Math.max(n, ...filhosDoBloco(itens, n))
  const novos = [...itens.slice(0, depois + 1), novo, ...itens.slice(depois + 1)].map((x) =>
    x.id === it.id ? fica : x,
  )
  const numero = numeroDoBloco(novos.map(itemDoDominio), depois + 1)
  const quantos = `${movidos.length} ${movidos.length === 1 ? 'arquivo movido' : 'arquivos movidos'}`
  return resultado(
    { ...estado, orc: { ...estado.orc, itens: novos } },
    `${quantos} para o bloco ${numero}: escolha o idioma${faltamPalavras ? ' e informe as palavras de cada bloco' : ''}`,
  )
}

// ---------------------------------------------------------------------------
// Textos da tela

/** Frases do que a leitura preencheu (R14, R15; `lerArqs` l. 1373). */
export function mensagensDaLeitura(resumo: ResumoLeitura): string[] {
  const frases: string[] = []
  const w = resumo.palavrasWord
  if (w) {
    frases.push(
      w.todos
        ? `Palavras contadas nos arquivos Word: ${formatar(w.total)} (inclui caixas de texto e notas)`
        : `Palavras contadas em ${w.arquivos} ${w.arquivos === 1 ? 'arquivo Word' : 'arquivos Word'}: ${formatar(w.total)}; some as dos demais`,
    )
  }
  const av = resumo.estimativaAudioVideo
  if (av) {
    frases.push(
      `Áudio/vídeo: ≈ ${formatar(av.total)} palavras estimadas (160 por minuto)${av.todos ? '' : '; some as palavras dos demais arquivos'}`,
    )
  }
  const v = resumo.videos
  if (v) {
    const total = resumo.nomes.length
    if (!v.comDuracao) frases.push('Não deu para ler a duração: informe a de cada vídeo')
    else if (v.semDuracao.length)
      frases.push(
        `Duração lida em ${v.comDuracao} de ${total} ${total === 1 ? 'vídeo' : 'vídeos'}; informe a dos demais`,
      )
    else frases.push(total === 1 ? 'Duração do vídeo preenchida' : `Duração dos ${total} vídeos preenchida`)
  }
  return frases
}

const paginasPor = (n: number) => `${formatar(n)} ${n === 1 ? 'página' : 'páginas'}`

/** Título e total de páginas do cabeçalho da lista (R6). */
export function cabecalhoDaLista(item: Pick<ItemGravavel, 'servico' | 'arquivos' | 'paginasParciais'>): {
  titulo: string
  paginas: string | null
} {
  const titulo = `${item.servico === 'video' ? 'Vídeos' : 'Arquivos'} (${item.arquivos.length})`
  if (!item.arquivos.some((a) => (a.paginas ?? 0) > 0)) return { titulo, paginas: null }
  const total = item.arquivos.reduce((s, a) => s + (a.paginas ?? 0), 0)
  const parcial = item.paginasParciais || item.arquivos.some((a) => a.selecaoPaginas.trim())
  if (!parcial) return { titulo, paginas: paginasPor(total) }
  const consideradas = paginasConsideradas(item.arquivos, nomesDoItem(item))
  return { titulo, paginas: `${formatar(consideradas)} de ${paginasPor(total)} consideradas` }
}

/** "= N páginas" ou "Seleção inválida" ao lado da seleção digitada (R9). Sem seleção, nada. */
export function situacaoDaSelecao(a: Pick<ArquivoDoItem, 'paginas' | 'selecaoPaginas'>): {
  texto: string | null
  valida: boolean
} {
  if (!a.selecaoPaginas.trim()) return { texto: null, valida: true }
  const n = paginasSelecionadas(a.selecaoPaginas, a.paginas)
  if (n === null)
    return /^\s*tod/i.test(a.selecaoPaginas)
      ? { texto: null, valida: true }
      : { texto: 'Seleção inválida', valida: false }
  return { texto: `= ${paginasPor(n)}`, valida: true }
}

/** Linhas do aviso de formatação (R16): a parte em destaque e o resto, no singular ou no plural. */
export function textoDoAvisoDeFormatacao(risco: RiscoDeFormatacao): { destaque: string; resto: string }[] {
  const linhas: { destaque: string; resto: string }[] = []
  const ne = risco.naoEditaveis.length
  if (ne)
    linhas.push({
      destaque: ne === 1 ? '1 arquivo não editável' : `${ne} arquivos não editáveis`,
      resto: ` (PDF ou imagem): normalmente ${ne === 1 ? 'precisa' : 'precisam'} de diagramação ou editoração.`,
    })
  const ci = risco.comImagens.length
  if (ci)
    linhas.push({
      destaque: ci === 1 ? '1 arquivo Word/PPT/Excel com imagens' : `${ci} arquivos Word/PPT/Excel com imagens`,
      resto: ': confira se há texto dentro das imagens (não editável).',
    })
  return linhas
}

/** Estimativa de palavras de um vídeo na tabela (`vp_` l. 1384). */
export const palavrasDoVideo = (segundos: number | null): number | null =>
  segundos && segundos > 0 ? palavrasEstimadas(segundos) : null
