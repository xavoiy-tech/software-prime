/**
 * Arquivos do cliente num item do orçamento (docs/04 "Estrutura"; spec T-38).
 * Regras puras: lista de nomes, tipo pela extensão, seleção de páginas, aviso de
 * formatação e aplicação do que foi lido nos arquivos ao item.
 * A leitura em si (no navegador) fica em src/lib/leitura-arquivos/.
 */
import { palavrasDeVideo } from './laudas'

export type TipoArquivo = 'PDF' | 'Word' | 'PPT' | 'Excel' | 'Imagem' | 'Vídeo' | 'Áudio' | (string & {})

export interface InfoTipo {
  rotulo: TipoArquivo
  /** true = editável; false = não editável (PDF, imagem); null = indefinido. */
  editavel: boolean | null
  audioOuVideo: boolean
}

/** O que a leitura de um arquivo devolve. `null` = desconhecido. */
export interface LeituraArquivo {
  nome: string
  paginas: number | null
  imagens: number | null
  digitalizado: boolean | null
  palavrasWord: number | null
  duracaoSegundos: number | null
}

/** Arquivo do item: o que foi lido + a seleção de páginas digitada pela pessoa. */
export interface ArquivoDoItem extends LeituraArquivo {
  selecaoPaginas: string
}

/** Palavras por arquivo (contadas no Word, estimadas de áudio/vídeo ou digitadas). */
export interface PalavrasDoArquivo {
  nome: string
  palavras: number | null
}

// ---------------------------------------------------------------- nomes (R4–R6)

const IGNORADOS = /^(desktop\.ini|thumbs\.db|\.ds_store)$/i
const aceito = (x: string) => !!x && !IGNORADOS.test(x) && !x.startsWith('~$')

function limparNome(bruto: string): string {
  const semAspas = bruto.trim().replace(/^"+|"+$/g, '')
  const partes = semAspas.split(/[\\/]/)
  return (partes[partes.length - 1] ?? '').trim()
}

/**
 * Lista de nomes a partir de TEXTO colado ou digitado (separado por linha ou ";"), sem repetidos.
 * Para nomes de arquivos selecionados ou arrastados use `nomeDeArquivoValido`: um nome real
 * pode conter ";" (ex.: "Certidão; João.pdf"). A lista do item é guardada como lista, nunca
 * como texto juntado com "; ".
 */
export function nomesDeArquivos(texto: string): string[] {
  const nomes = String(texto ?? '')
    .split(/\r?\n|;/)
    .map(limparNome)
    .filter(aceito)
  return [...new Set(nomes)]
}

/**
 * Nome de um arquivo selecionado ou arrastado (vindo do navegador): só tira os espaços das pontas.
 * `null` = arquivo de sistema ou temporário do Office, que é ignorado.
 */
export function nomeDeArquivoValido(nome: string): string | null {
  const x = String(nome ?? '').trim()
  return aceito(x) ? x : null
}

/** Colar acrescenta ao fim da lista atual, sem repetir (os nomes já na lista ficam como estão). */
export function colarNomes(atual: readonly string[], colado: string): string[] {
  return [...new Set([...atual, ...nomesDeArquivos(colado)])]
}

// ---------------------------------------------------------------- tipo (R7)

const extensao = (nome: string) =>
  (String(nome)
    .toLowerCase()
    .match(/\.([a-z0-9]+)$/) ?? [])[1] ?? ''

export function tipoDeArquivo(nome: string): InfoTipo {
  const e = extensao(nome)
  const t = (rotulo: TipoArquivo, editavel: boolean | null, audioOuVideo = false): InfoTipo => ({
    rotulo,
    editavel,
    audioOuVideo,
  })
  if (e === 'pdf') return t('PDF', false)
  if (/^(docx?|odt|rtf)$/.test(e)) return t('Word', true)
  if (/^(pptx?|odp)$/.test(e)) return t('PPT', true)
  if (/^(xlsx?|ods|csv)$/.test(e)) return t('Excel', true)
  if (/^(jpe?g|png|gif|bmp|webp|tiff?|heic)$/.test(e)) return t('Imagem', false)
  if (/^(mp4|mov|avi|mkv|wmv|m4v|webm|mpe?g)$/.test(e)) return t('Vídeo', null, true)
  if (/^(mp3|wav|m4a|aac|ogg|wma)$/.test(e)) return t('Áudio', null, true)
  if (/^(txt|srt|html?|xml|idml|indd)$/.test(e)) return t(e.toUpperCase(), true)
  return t(e ? e.toUpperCase() : '?', null)
}

/** PDF e imagem: precisam normalmente de diagramação ou editoração. */
export const naoEditavel = (nome: string): boolean => tipoDeArquivo(nome).editavel === false

// ---------------------------------------------------------------- páginas (R24–R28)

/**
 * Quantidade de páginas distintas de uma seleção como "1-3, 6" ou "págs. 2 a 5".
 * Vazio ou "todas" = total do arquivo. `null` = seleção inválida, ou "todas" sem total conhecido.
 * Intervalos são somados por conta (sem enumerar), para "1-999999" não travar.
 */
export function paginasSelecionadas(texto: string, total: number | null): number | null {
  const t = String(texto ?? '')
    .trim()
    .toLowerCase()
  const max = total && total > 0 ? total : null
  if (!t || /^tod/.test(t)) return max
  const intervalos: [number, number][] = []
  const trechos = t
    .replace(/\s+e\s+/g, ',')
    .replace(/p[áa]ginas?|p[áa]gs?\.?/g, '')
    .split(/[,;]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  for (const trecho of trechos) {
    const m = trecho.match(/^(\d+)\s*(?:-|–|até|a)\s*(\d+)$/)
    if (m) {
      const a = Number(m[1])
      const b = Number(m[2])
      intervalos.push(a <= b ? [a, b] : [b, a])
    } else if (/^\d+$/.test(trecho)) {
      intervalos.push([Number(trecho), Number(trecho)])
    } else return null
  }
  const limite = max ?? Number.POSITIVE_INFINITY
  const validos = intervalos
    .map(([a, b]): [number, number] => [Math.max(a, 1), Math.min(b, limite)])
    .filter(([a, b]) => a <= b)
    .sort((x, y) => x[0] - y[0])
  let soma = 0
  let fimAnterior = 0
  for (const [a, b] of validos) {
    const inicio = Math.max(a, fimAnterior + 1)
    if (b >= inicio) soma += b - inicio + 1
    fimAnterior = Math.max(fimAnterior, b)
  }
  return soma
}

/** Páginas usadas de um arquivo: a seleção, se preenchida; senão o total (desconhecido = 0). */
export function paginasUsadas(a: Pick<ArquivoDoItem, 'paginas' | 'selecaoPaginas'>): number {
  if (a.selecaoPaginas?.trim()) return paginasSelecionadas(a.selecaoPaginas, a.paginas) ?? 0
  return a.paginas ?? 0
}

/** Soma das páginas usadas dos arquivos que estão na lista atual do item. */
export function paginasConsideradas(
  arquivos: readonly Pick<ArquivoDoItem, 'nome' | 'paginas' | 'selecaoPaginas'>[],
  nomesNaLista: readonly string[],
): number {
  const lista = new Set(nomesNaLista)
  return arquivos.filter((a) => lista.has(a.nome)).reduce((s, a) => s + paginasUsadas(a), 0)
}

// ---------------------------------------------------------------- aviso de formatação (R29, R30)

const NAO_APLICAVEL = 'Não aplicável'

/** Normaliza variantes ("Editoração ..." → "Editoração", "Bicolunado" → "Texto corrido"), como no protótipo. */
function formatacaoNormalizada(f: string | null | undefined): string {
  const s = String(f ?? '').trim()
  if (/^Editoração/.test(s)) return 'Editoração'
  if (s === 'Bicolunado') return 'Texto corrido'
  return s
}

export interface RiscoDeFormatacao {
  naoEditaveis: string[]
  comImagens: string[]
}

/**
 * Aviso de formatação: o serviço aceita formatação, ela está vazia ou "Não aplicável" e há
 * arquivos não editáveis ou arquivos editáveis com imagens. `arquivos` = lista atual do item.
 */
export function riscoDeFormatacao({
  servicoAceitaFormatacao,
  formatacao,
  arquivos,
}: {
  servicoAceitaFormatacao: boolean
  formatacao: string | null
  arquivos: readonly Pick<LeituraArquivo, 'nome' | 'imagens'>[]
}): RiscoDeFormatacao | null {
  if (!servicoAceitaFormatacao) return null
  const f = formatacaoNormalizada(formatacao)
  if (f && f !== NAO_APLICAVEL) return null
  const naoEditaveis = arquivos.filter((a) => naoEditavel(a.nome)).map((a) => a.nome)
  const comImagens = arquivos.filter((a) => !naoEditavel(a.nome) && (a.imagens ?? 0) > 0).map((a) => a.nome)
  return naoEditaveis.length || comImagens.length ? { naoEditaveis, comImagens } : null
}

// ---------------------------------------------------------------- duração (R22, R23)

export function duracaoEmMinSeg(segundos: number): { min: number; seg: number } {
  const t = Math.max(0, Math.round(segundos))
  return { min: Math.floor(t / 60), seg: t % 60 }
}

/** Palavras estimadas de um áudio/vídeo: 160 por minuto (docs/04). */
export const palavrasEstimadas = (segundos: number): number => palavrasDeVideo(segundos / 60)

// ---------------------------------------------------------------- aplicar a leitura ao item (R31–R35)

export interface VideoDoItem {
  nome: string
  min: number | null
  seg: number | null
}

/** Forma mínima do item para esta regra; a tela (T-55) adapta o formulário a ela. */
export interface ItemParaLeitura {
  servico: 'video' | 'outro'
  formatacao: string | null
  /** Palavras do item; null ou 0 = vazio. */
  palavras: number | null
  /** Páginas da formatação; null ou 0 = vazio. */
  paginasFormatacao: number | null
  arquivos: ArquivoDoItem[]
  palavrasPorArquivo: PalavrasDoArquivo[]
  videos: VideoDoItem[]
  formatacaoConferida: boolean
}

export interface ResumoLeitura {
  /** Nomes da lista resultante. */
  nomes: string[]
  /** Palavras contadas nos arquivos Word; `todos` = todos os arquivos tinham contagem. */
  palavrasWord: { total: number; arquivos: number; todos: boolean } | null
  /** Palavras estimadas de áudio/vídeo; `todos` = todos os arquivos eram áudio/vídeo com duração. */
  estimativaAudioVideo: { total: number; arquivos: number; todos: boolean } | null
  /** Só no serviço Tradução de Vídeo: vídeos com duração lida e os que ficaram sem. */
  videos: { comDuracao: number; semDuracao: string[] } | null
}

const positivo = (n: number | null | undefined): n is number => typeof n === 'number' && n > 0

/**
 * Aplica ao item o que foi lido dos arquivos escolhidos (selecionar/arrastar substitui a lista).
 * O lido vence; o que não foi lido fica como estava; a seleção de páginas digitada é mantida.
 */
export function aplicarLeitura(
  item: ItemParaLeitura,
  leituras: readonly LeituraArquivo[],
): { item: ItemParaLeitura; resumo: ResumoLeitura } {
  // Nomes vindos de arquivos: inteiros, mesmo com ";" (não passam pela divisão do texto colado).
  const lido = new Map<string, LeituraArquivo>()
  for (const l of leituras) {
    const nome = nomeDeArquivoValido(l.nome)
    if (nome) lido.set(nome, l)
  }
  const nomes = [...lido.keys()]
  const vazio: ResumoLeitura = {
    nomes: item.arquivos.map((a) => a.nome),
    palavrasWord: null,
    estimativaAudioVideo: null,
    videos: null,
  }
  if (!nomes.length) return { item, resumo: vazio }

  const anterior = (nome: string) => item.arquivos.find((a) => a.nome === nome)
  const resumo: ResumoLeitura = { nomes, palavrasWord: null, estimativaAudioVideo: null, videos: null }

  if (item.servico === 'video') {
    const videos = nomes.map((nome, k): VideoDoItem => {
      const semNome = item.videos[k] && !item.videos[k].nome ? item.videos[k] : null
      const o = item.videos.find((v) => v.nome === nome) ?? semNome
      return { nome, min: o?.min ?? null, seg: o?.seg ?? null }
    })
    const semDuracao: string[] = []
    const videosLidos = videos.map((v) => {
      const d = lido.get(v.nome)?.duracaoSegundos
      if (positivo(d)) return { ...v, ...duracaoEmMinSeg(d) }
      semDuracao.push(v.nome)
      return v
    })
    const arquivos = nomes.map((nome): ArquivoDoItem => {
      const o = anterior(nome)
      const d = lido.get(nome)?.duracaoSegundos
      return {
        nome,
        paginas: o?.paginas ?? null,
        imagens: o?.imagens ?? null,
        digitalizado: o?.digitalizado ?? null,
        palavrasWord: o?.palavrasWord ?? null,
        duracaoSegundos: positivo(d) ? Math.round(d) : (o?.duracaoSegundos ?? null),
        selecaoPaginas: o?.selecaoPaginas ?? '',
      }
    })
    resumo.videos = { comDuracao: nomes.length - semDuracao.length, semDuracao }
    return { item: { ...item, arquivos, videos: videosLidos }, resumo }
  }

  const arquivos = nomes.map((nome): ArquivoDoItem => {
    const o = anterior(nome)
    const l = lido.get(nome)
    const av = tipoDeArquivo(nome).audioOuVideo
    const d = l?.duracaoSegundos
    return {
      nome,
      paginas: av ? null : (l?.paginas ?? o?.paginas ?? null),
      imagens: l?.imagens ?? o?.imagens ?? null,
      digitalizado: l?.digitalizado ?? o?.digitalizado ?? null,
      palavrasWord: l?.palavrasWord ?? o?.palavrasWord ?? null,
      duracaoSegundos: positivo(d) ? Math.round(d) : (o?.duracaoSegundos ?? null),
      selecaoPaginas: o?.selecaoPaginas ?? '',
    }
  })
  let palavras = item.palavras
  let palavrasPorArquivo = item.palavrasPorArquivo

  const word = arquivos.filter((a) => positivo(a.palavrasWord))
  if (word.length) {
    const antes = palavrasPorArquivo
    palavrasPorArquivo = nomes.map((nome) => {
      const w = word.find((a) => a.nome === nome)
      return { nome, palavras: w ? w.palavrasWord : (antes.find((p) => p.nome === nome)?.palavras ?? null) }
    })
    const total = word.reduce((s, a) => s + (a.palavrasWord ?? 0), 0)
    const todos = word.length === nomes.length
    if (todos && !palavras) palavras = total
    resumo.palavrasWord = { total, arquivos: word.length, todos }
  }

  const av = arquivos.filter((a) => positivo(a.duracaoSegundos))
  if (av.length) {
    const antes = palavrasPorArquivo
    palavrasPorArquivo = nomes.map((nome) => {
      const a = av.find((x) => x.nome === nome)
      const digitada = antes.find((p) => p.nome === nome)?.palavras
      return { nome, palavras: digitada ?? (a ? palavrasEstimadas(a.duracaoSegundos ?? 0) : null) }
    })
    const total = av.reduce((s, a) => s + palavrasEstimadas(a.duracaoSegundos ?? 0), 0)
    if (!palavras) palavras = total
    resumo.estimativaAudioVideo = { total, arquivos: av.length, todos: av.length === nomes.length }
  }

  let paginasFormatacao = item.paginasFormatacao
  const consideradas = paginasConsideradas(arquivos, nomes)
  const f = formatacaoNormalizada(item.formatacao)
  if (consideradas > 0 && (f.startsWith('Diagramação') || f === 'Editoração') && !paginasFormatacao)
    paginasFormatacao = consideradas

  return {
    item: { ...item, arquivos, palavras, palavrasPorArquivo, paginasFormatacao, formatacaoConferida: false },
    resumo,
  }
}
