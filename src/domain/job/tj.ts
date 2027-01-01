/**
 * TJ, o número do termo da tradução juramentada (T-75, N-43, PR A). docs/05 "TJ (termo da juramentada)" e "Aba Jobs";
 * docs/12 §2 e §4. Protótipo (prototipo/index.html): tjQtd l. 900, tjPad l. 901, tjTxt l. 902, tjProx l. 903,
 * tjUltLivro l. 904, tjMsg l. 905, tjHtml l. 906-907, tjEstr l. 908, tjReq l. 909, tjAgora l. 910, qsalva l. 1681.
 *
 * Funções puras, sem banco e sem tela. Cada registro é um número de TJ; o conjunto de números de um item e idioma de
 * destino é um "bloco". Quais idiomas exigem TJ (e quais só na assinatura) vem da marca do idioma, nunca do nome.
 *
 * Os registros recebidos são sempre os ativos: TJ retirado (exclusão lógica) não conta como usado.
 *
 * Diferenças deliberadas em relação ao protótipo:
 * - Um bloco por idioma de destino (o protótipo tinha um por item).
 * - Folha inicial e final por número de TJ: fora da tela desde 29/12/2026 (T-192). Não se digitam nem se sugerem; as
 *   que já estão gravadas vão junto quando o TJ é salvo de novo.
 * - As sugestões não misturam livros de juramentados diferentes (salvo no mesmo idioma, para o próximo número).
 * - Número repetido no mesmo idioma e livro não é aceito (T-198, resposta 13 de 30/12); o banco é quem garante
 *   (`salvar_tj`). TJ de trabalho cancelado fica livre.
 */

import { type EtapaParaAndamento, etapaConcluida, etapasAtuais } from '../andamento'
import type { Perfil } from '../equipe'
import { aplicarHeranca, ehOrigemExtra, type ItemOrcamento, PORTUGUES, usaArquivosDoAnterior } from '../orcamento/item'
import { normalizarBusca } from '../sugestoes'

// ---------------------------------------------------------------------------
// Tipos

/** As marcas do idioma que o TJ lê (`idiomas.exige_tj` e `idiomas.tj_so_na_assinatura`). */
export interface IdiomaDoTj {
  exigeTj: boolean
  soNaAssinatura: boolean
}

/** Por código do idioma. Código desconhecido não exige TJ. */
export type CatalogoDoTj = ReadonlyMap<string, IdiomaDoTj>

export interface ItemDoTj {
  /** Item da opção aprovada. A lista vem na ordem do orçamento (a herança de arquivos depende dela). */
  item: ItemOrcamento
  /** Destinos gravados do item, na ordem: o TJ é guardado pelo id do destino. */
  destinos: readonly { id: string; idioma: string | null }[]
}

export interface BlocoDeTj {
  itemId: string
  destinoId: string
  /** Código do idioma estrangeiro: decide a exigência e vai no título. */
  idioma: string
  /** Um TJ por arquivo. */
  quantidade: number
  /** Nomes dos arquivos, na ordem; pode ter menos nomes que a quantidade (ou nenhum). */
  arquivos: string[]
}

export interface RegistroDeTj {
  id: string
  /** Nulos quando o item ou o destino deixou de existir: o número continua contando como usado. */
  itemId: string | null
  destinoId: string | null
  /** Posição do arquivo no bloco, a partir de 1. */
  ordem: number
  numero: number
  livro: string | null
  juramentadoId: string | null
  folhaInicial: number | null
  folhaFinal: number | null
  /** Instantes ISO. */
  gravadoEm: string
  atualizadoEm: string
}

/** Registro de qualquer job, para as sugestões e o aviso de número repetido. */
export interface TjUsado extends Pick<RegistroDeTj, 'destinoId' | 'numero' | 'livro' | 'juramentadoId' | 'gravadoEm'> {
  jobNumero: number | null
  /** Código do idioma estrangeiro. Nulo = desconhecido (o serviço saiu do orçamento): só avisa, não impede. */
  idioma: string | null
  /** Trabalho cancelado: o número fica livre (T-198). Não conta na recusa, no aviso nem nas sugestões. */
  jobCancelado: boolean
}

export interface FolhasDigitadas {
  inicial: string
  final: string
}

/** O que está nos campos de um bloco. `folhas[i]` são as folhas gravadas do i-ésimo número (sem campo na tela). */
export interface RascunhoDeTj {
  de: string
  ate: string
  livro: string
  folhas: FolhasDigitadas[]
}

// ---------------------------------------------------------------------------
// R1, R2: quando existe TJ e quantos

/** `tjEstr` (l. 908): o destino quando a origem é português; senão, a origem. */
export function idiomaEstrangeiro(origem: string | null, destino: string | null): string | null {
  if (!origem) return null
  return origem === PORTUGUES ? destino : origem
}

const inteiroPositivo = (n: number | null | undefined): number | null =>
  n !== null && n !== undefined && Math.floor(n) >= 1 ? Math.floor(n) : null

interface ArquivosDoBloco {
  quantidade: number
  nomes: string[]
}

/** `itens` já com a herança dos "+ idioma" de origem aplicada. */
function arquivosDoItemTj(it: ItemOrcamento): ArquivosDoBloco {
  const informada = inteiroPositivo(it.quantidadeArquivos)
  if (informada !== null) return { quantidade: informada, nomes: [...it.nomesArquivos] }
  if (it.nomesArquivos.length > 0) return { quantidade: it.nomesArquivos.length, nomes: [...it.nomesArquivos] }
  return { quantidade: 1, nomes: [] }
}

/** De onde o item tira os arquivos quando não tem os seus: o principal ("+ idioma") ou o bloco anterior. */
function itemDeOndeHerda(itens: readonly ItemOrcamento[], n: number): number | null {
  const it = itens[n]!
  if (inteiroPositivo(it.quantidadeArquivos) !== null || it.nomesArquivos.length > 0) return null
  if (ehOrigemExtra(itens, n)) {
    const principal = itens.findIndex((x) => x.id === it.origemExtraDe)
    return principal >= 0 && principal < n ? principal : n - 1
  }
  return usaArquivosDoAnterior(itens, n) ? n - 1 : null
}

function arquivosDosItens(entrada: readonly ItemDoTj[]): ArquivosDoBloco[] {
  const itens = aplicarHeranca(entrada.map((e) => e.item))
  const saida: ArquivosDoBloco[] = []
  itens.forEach((it, n) => {
    const fonte = itemDeOndeHerda(itens, n)
    saida.push(fonte === null ? arquivosDoItemTj(it) : saida[fonte]!)
  })
  return saida
}

/** R2 (`tjQtd` l. 900): quantidade de TJs do item `n`, um por arquivo; no mínimo 1. */
export function quantidadeDeTjs(itens: readonly ItemDoTj[], n: number): number {
  return arquivosDosItens(itens)[n]?.quantidade ?? 1
}

/** R1 e R2 (`tjReq` l. 909): um bloco por item juramentado e destino cujo idioma estrangeiro exige TJ. */
export function blocosDeTj(entrada: readonly ItemDoTj[], idiomas: CatalogoDoTj): BlocoDeTj[] {
  const itens = aplicarHeranca(entrada.map((e) => e.item))
  const arquivos = arquivosDosItens(entrada)
  return entrada.flatMap((e, n) => {
    const item = itens[n]!
    if (item.servico !== 'juramentada') return []
    return e.destinos.flatMap((d) => {
      const idioma = idiomaEstrangeiro(item.idiomaOrigem, d.idioma)
      if (!idioma || !idiomas.get(idioma)?.exigeTj) return []
      const { quantidade, nomes } = arquivos[n]!
      return [{ itemId: item.id, destinoId: d.id, idioma, quantidade, arquivos: [...nomes] }]
    })
  })
}

/** Os registros de um bloco, na ordem dos arquivos. O vínculo é pelo destino (vale após refazer a aprovação). */
export function registrosDoBloco<R extends Pick<RegistroDeTj, 'destinoId' | 'ordem'>>(
  bloco: Pick<BlocoDeTj, 'destinoId'>,
  registros: readonly R[],
): R[] {
  return registros.filter((r) => r.destinoId === bloco.destinoId).sort((a, b) => a.ordem - b.ordem)
}

// ---------------------------------------------------------------------------
// R5, R7: número, livro e texto

/** `tjPad` (l. 901): no mínimo 4 dígitos. */
export function formatarNumeroTj(numero: number): string {
  return String(numero).padStart(4, '0')
}

/** Tira o "Liv" digitado no começo do campo (o texto já o escreve) e os espaços sobrando. */
export function limparLivro(livro: string | null | undefined): string {
  return (livro ?? '')
    .trim()
    .replace(/^liv(ro)?(?!\p{L})\.?/iu, '')
    .trim()
    .replace(/\s+/g, ' ')
}

/** Mesmo livro: sem diferença de maiúsculas, acentos, espaços ou "Liv". Vazio = sem livro. */
export function chaveDoLivro(livro: string | null | undefined): string {
  return normalizarBusca(limparLivro(livro)).replace(/ /g, '')
}

/** `tjTxt` (l. 902): "0609 Liv B-2026" ou "0609-0611 Liv B-2026"; sem livro, só o número. Vazio sem registro. */
export function textoDoTj(registros: readonly Pick<RegistroDeTj, 'numero' | 'livro' | 'ordem'>[]): string {
  if (registros.length === 0) return ''
  const emOrdem = [...registros].sort((a, b) => a.ordem - b.ordem)
  const numeros = emOrdem.map((r) => r.numero)
  const de = Math.min(...numeros)
  const ate = Math.max(...numeros)
  const faixa = de === ate ? formatarNumeroTj(de) : `${formatarNumeroTj(de)}-${formatarNumeroTj(ate)}`
  const livro = limparLivro(emOrdem[0]!.livro)
  return livro ? `${faixa} Liv ${livro}` : faixa
}

// ---------------------------------------------------------------------------
// R3, R4, R6: campos e conferência

/** Maior número que a coluna `integer` do banco guarda. */
const MAIOR_INTEIRO = 2_147_483_647

/** Vazio = nulo; qualquer coisa que não seja um inteiro maior que zero = `NaN`. */
function lerInteiro(texto: string): number | null {
  const limpo = texto.trim()
  if (!limpo) return null
  const n = /^\d+$/.test(limpo) ? Number(limpo) : Number.NaN
  return n >= 1 && n <= MAIOR_INTEIRO ? n : Number.NaN
}

const FOLHA_VAZIA: FolhasDigitadas = { inicial: '', final: '' }

const comoTexto = (n: number | null): string => (n === null ? '' : String(n))

/** Campos do bloco a partir do que está gravado. Bloco sem registro vem só com o livro sugerido (R7). */
export function rascunhoDosRegistros(
  registrosDoBloco: readonly RegistroDeTj[],
  quantidade: number,
  livroSugerido = '',
): RascunhoDeTj {
  const folhas = Array.from({ length: Math.max(quantidade, registrosDoBloco.length) }, () => ({ ...FOLHA_VAZIA }))
  if (registrosDoBloco.length === 0) return { de: '', ate: '', livro: livroSugerido, folhas }

  const emOrdem = [...registrosDoBloco].sort((a, b) => a.ordem - b.ordem)
  emOrdem.forEach((r, i) => {
    folhas[i] = { inicial: comoTexto(r.folhaInicial), final: comoTexto(r.folhaFinal) }
  })
  const numeros = emOrdem.map((r) => r.numero)
  return {
    de: formatarNumeroTj(Math.min(...numeros)),
    ate: formatarNumeroTj(Math.max(...numeros)),
    livro: emOrdem[0]!.livro ?? '',
    folhas,
  }
}

/** R3 (l. 1849): ao digitar o "de", o "até" vira de + quantidade − 1; sem número no "de", o "até" se apaga. */
export function preencherAte(rascunho: RascunhoDeTj, quantidade: number): RascunhoDeTj {
  const de = lerInteiro(rascunho.de)
  const ate = de === null || Number.isNaN(de) ? '' : formatarNumeroTj(de + quantidade - 1)
  return { ...rascunho, ate }
}

/** Primeiro e último número digitados. "Até" vazio vale o "de". Nulo = bloco vazio; `NaN` = não é número. */
function faixaDigitada(r: Pick<RascunhoDeTj, 'de' | 'ate'>): { de: number; ate: number } | null {
  const de = lerInteiro(r.de)
  if (de === null) return null
  return { de, ate: lerInteiro(r.ate) ?? de }
}

const plural = (n: number, um: string): string => `${n} ${um}${n === 1 ? '' : 's'}`

export interface ConferenciaDoTj {
  situacao: 'vazio' | 'certo' | 'errado'
  texto: string
}

/** R4 (`tjMsg` l. 905): a linha que acompanha os campos. Número ilegível conta como bloco ainda vazio. */
export function conferenciaDoBloco(rascunho: RascunhoDeTj, quantidade: number): ConferenciaDoTj {
  const arquivos = plural(quantidade, 'arquivo')
  const faixa = faixaDigitada(rascunho)
  if (!faixa || Number.isNaN(faixa.de) || Number.isNaN(faixa.ate))
    return { situacao: 'vazio', texto: `${arquivos} = ${plural(quantidade, 'TJ')}` }
  const total = Math.max(0, faixa.ate - faixa.de + 1)
  const tjs = plural(total, 'TJ')
  if (total === quantidade) return { situacao: 'certo', texto: `✓ ${tjs} para ${arquivos}` }
  return { situacao: 'errado', texto: `${tjs} para ${arquivos}: deve ser 1 TJ por arquivo` }
}

/**
 * R4 e R6: o motivo que impede o Salvar, ou nulo. Bloco sem o "de" é aceito (nada se grava sem o número).
 */
export function validarBloco(rascunho: RascunhoDeTj, quantidade: number): string | null {
  const faixa = faixaDigitada(rascunho)
  if (!faixa) return null
  if (Number.isNaN(faixa.de) || Number.isNaN(faixa.ate))
    return 'O número do TJ precisa ser um número inteiro maior que zero.'
  if (faixa.ate < faixa.de) return 'O último número do TJ não pode ser menor que o primeiro.'
  const total = faixa.ate - faixa.de + 1
  if (total !== quantidade) return `O número de TJs precisa ser igual à quantidade de arquivos (${quantidade}).`

  for (let i = 0; i < total; i++) {
    const folha = rascunho.folhas[i] ?? FOLHA_VAZIA
    const inicial = lerInteiro(folha.inicial)
    const final = lerInteiro(folha.final)
    const numero = formatarNumeroTj(faixa.de + i)
    if (Number.isNaN(inicial) || Number.isNaN(final))
      return `No TJ ${numero}, a folha precisa ser um número inteiro maior que zero.`
    if (inicial !== null && final !== null && final < inicial)
      return `No TJ ${numero}, a folha final não pode ser menor que a inicial.`
  }
  return null
}

// ---------------------------------------------------------------------------
// R6 a R8: sugestões e repetidos

/** Quem assina o destino: o executor da etapa ASS. Nulo se não há, ou se há mais de um. */
export function juramentadoDoBloco(
  bloco: Pick<BlocoDeTj, 'itemId' | 'destinoId'>,
  etapas: readonly EtapaParaAndamento[],
): string | null {
  const executores = new Set(
    etapas
      .filter((e) => !e.removida && e.etapaCod === 'ASS')
      .filter((e) => e.itemId === bloco.itemId && e.destinoId === bloco.destinoId)
      .flatMap((e) => e.partes.map((p) => p.executorId))
      .filter((id): id is string => id !== null),
  )
  return executores.size === 1 ? [...executores][0]! : null
}

/** Não mistura juramentados diferentes; quando um dos lados não é conhecido, vale só o nome do livro. */
function mesmoJuramentado(registro: string | null, bloco: string | null): boolean {
  return registro === null || bloco === null || registro === bloco
}

/** Os TJs em vigor de um livro (o de trabalho cancelado não conta). Sem livro, nenhum. */
function usadosNoLivro(usados: readonly TjUsado[], livro: string): TjUsado[] {
  const chave = chaveDoLivro(livro)
  if (!chave) return []
  return usados.filter((u) => !u.jobCancelado && chaveDoLivro(u.livro) === chave)
}

/**
 * `tjProx` (l. 903): maior número do livro + 1, olhando o livro do mesmo juramentado OU do mesmo idioma (assim nunca se
 * sugere um número que seria recusado). Nulo sem livro ou sem histórico nele.
 */
export function proximoNumero(
  usados: readonly TjUsado[],
  livro: string,
  juramentadoId: string | null,
  idioma: string | null = null,
): number | null {
  const numeros = usadosNoLivro(usados, livro)
    .filter((u) => mesmoJuramentado(u.juramentadoId, juramentadoId) || (idioma !== null && u.idioma === idioma))
    .map((u) => u.numero)
  return numeros.length ? Math.max(...numeros) + 1 : null
}

/** `tjUltLivro` (l. 904): o livro do TJ gravado por último; vazio sem histórico. */
export function ultimoLivro(usados: readonly TjUsado[], juramentadoId: string | null): string {
  let ultimo: TjUsado | null = null
  for (const u of usados) {
    if (u.jobCancelado || !chaveDoLivro(u.livro) || !mesmoJuramentado(u.juramentadoId, juramentadoId)) continue
    if (!ultimo || Date.parse(u.gravadoEm) >= Date.parse(ultimo.gravadoEm)) ultimo = u
  }
  return limparLivro(ultimo?.livro)
}

export interface TjRepetido {
  numero: number
  jobNumero: number | null
  texto: string
}

/** R8: o aviso. O que já está gravado no próprio bloco não conta; sem livro não há aviso. */
export function numerosRepetidos(
  bloco: Pick<BlocoDeTj, 'destinoId'>,
  rascunho: RascunhoDeTj,
  usados: readonly TjUsado[],
  juramentadoId: string | null,
): TjRepetido[] {
  const faixa = faixaDigitada(rascunho)
  if (!faixa || Number.isNaN(faixa.de) || Number.isNaN(faixa.ate)) return []
  const porNumero = new Map<number, number | null>()
  for (const u of usadosNoLivro(usados, rascunho.livro)) {
    if (!mesmoJuramentado(u.juramentadoId, juramentadoId)) continue
    if (u.destinoId === bloco.destinoId || u.numero < faixa.de || u.numero > faixa.ate) continue
    if (!porNumero.has(u.numero)) porNumero.set(u.numero, u.jobNumero)
  }
  return [...porNumero]
    .sort(([a], [b]) => a - b)
    .map(([numero, jobNumero]) => ({
      numero,
      jobNumero,
      texto: `O número ${formatarNumeroTj(numero)} já está ${jobNumero === null ? 'em outro serviço' : `no job ${jobNumero}`}`,
    }))
}

/**
 * T-198: os números que impedem o Salvar (o banco recusa igual, em `salvar_tj`). Só o que ENTRA agora (número e livro
 * que o bloco ainda não tinha) e já existe em outro serviço do mesmo idioma e livro, sem olhar quem assina. Repetido
 * antigo que não mudou continua aceito. `gravados` são os registros lidos (os deste bloco são achados pelo destino).
 */
export function numerosImpedidos(
  bloco: Pick<BlocoDeTj, 'destinoId' | 'idioma' | 'quantidade'>,
  rascunho: RascunhoDeTj,
  gravados: readonly RegistroDeTj[],
  usados: readonly TjUsado[],
): TjRepetido[] {
  const faixa = faixaDigitada(rascunho)
  if (!faixa || Number.isNaN(faixa.de) || Number.isNaN(faixa.ate)) return []
  const doBloco = registrosDoBloco(bloco, gravados)
  if (!blocoAlterado(rascunhoDosRegistros(doBloco, bloco.quantidade), rascunho)) return []
  const chave = chaveDoLivro(rascunho.livro)
  const jaTinha = new Set(doBloco.filter((r) => chaveDoLivro(r.livro) === chave).map((r) => r.numero))
  const porNumero = new Map<number, number | null>()
  for (const u of usadosNoLivro(usados, rascunho.livro)) {
    if (u.idioma !== bloco.idioma || u.destinoId === bloco.destinoId) continue
    if (u.numero < faixa.de || u.numero > faixa.ate || jaTinha.has(u.numero)) continue
    if (!porNumero.has(u.numero)) porNumero.set(u.numero, u.jobNumero)
  }
  const livro = limparLivro(rascunho.livro)
  return [...porNumero]
    .sort(([a], [b]) => a - b)
    .map(([numero, jobNumero]) => ({
      numero,
      jobNumero,
      texto:
        `O TJ ${formatarNumeroTj(numero)} do livro ${livro} já está ` +
        `${jobNumero === null ? 'em outro serviço' : `no job ${jobNumero}`}. ` +
        'No mesmo idioma e livro o número não pode repetir.',
    }))
}

// ---------------------------------------------------------------------------
// R9: na hora ou depois

/**
 * `tjAgora` (l. 910): desde a criação do job, salvo nos idiomas marcados "só na assinatura", que esperam alguma etapa
 * atual do job ser ASS ou todas estarem feitas. Vale o job inteiro; stand by não muda.
 */
export function tjDevidoAgora(
  bloco: Pick<BlocoDeTj, 'idioma'>,
  idiomas: CatalogoDoTj,
  etapas: readonly EtapaParaAndamento[],
): boolean {
  if (!idiomas.get(bloco.idioma)?.soNaAssinatura) return true
  if (etapas.filter((e) => !e.removida).every(etapaConcluida)) return true
  return etapasAtuais(etapas).some((e) => e.etapaCod === 'ASS')
}

// ---------------------------------------------------------------------------
// R10: lista de Jobs

export interface CelulaDoTj {
  exige: boolean
  /** Textos dos blocos já preenchidos, separados por " | "; vazio se nenhum. */
  numeros: string
  /** O que falta: com destaque quando `pendente`. Nulo = nada falta. */
  falta: 'pendente' | 'na_assinatura' | null
  /** A célula inteira em texto: "—" quando não exige. */
  texto: string
}

const ROTULO_DA_FALTA = { pendente: 'pendente', na_assinatura: 'na assinatura' } as const

/** `blocos` são os da linha (um item) ou do job inteiro. */
export function celulaDoTj(
  blocos: readonly BlocoDeTj[],
  registros: readonly RegistroDeTj[],
  devidoAgora: (bloco: BlocoDeTj) => boolean,
): CelulaDoTj {
  if (blocos.length === 0) return { exige: false, numeros: '', falta: null, texto: '—' }
  const textos: string[] = []
  const vazios: BlocoDeTj[] = []
  for (const bloco of blocos) {
    const texto = textoDoTj(registrosDoBloco(bloco, registros))
    if (texto) textos.push(texto)
    else vazios.push(bloco)
  }
  const falta = vazios.length === 0 ? null : vazios.some(devidoAgora) ? 'pendente' : 'na_assinatura'
  const numeros = textos.join(' | ')
  const texto = [numeros, falta ? ROTULO_DA_FALTA[falta] : ''].filter(Boolean).join(' | ')
  return { exige: true, numeros, falta, texto }
}

/** R10: a busca acha qualquer número do TJ, inclusive os do meio da faixa. */
export function textoDeBuscaDoTj(blocos: readonly BlocoDeTj[], registros: readonly RegistroDeTj[]): string {
  return blocos
    .flatMap((bloco) => {
      const doBloco = registrosDoBloco(bloco, registros)
      return [textoDoTj(doBloco), ...doBloco.map((r) => formatarNumeroTj(r.numero))]
    })
    .filter(Boolean)
    .join(' ')
}

// ---------------------------------------------------------------------------
// R12: quem grava

/** Só a coordenação. Job liberado também aceita; cancelado ou com a aprovação desfeita, não. */
export function podeEditarTj(perfil: Perfil | null, job: { cancelado: boolean; aprovacaoDesfeita?: boolean }): boolean {
  return perfil === 'coordenacao' && !job.cancelado && !job.aprovacaoDesfeita
}

// ---------------------------------------------------------------------------
// O que vai para a gravação (formato de `p_blocos` de `salvar_tj`, PR B)

export interface TjParaGravar {
  numero: number
  livro: string | null
  folha_inicial: number | null
  folha_final: number | null
}

export interface BlocoParaGravar {
  item_id: string
  destino_id: string
  /** O que foi lido: o banco recusa se outra pessoa mudou. */
  esperado: { id: string; atualizado_em: string }[]
  /** Na ordem dos arquivos. Lista vazia retira o TJ do bloco. */
  tjs: TjParaGravar[]
}

/** O conteúdo que o rascunho gravaria, em forma comparável. Sem o "de", nada. */
function conteudo(r: RascunhoDeTj): string {
  const faixa = faixaDigitada(r)
  if (!faixa) return ''
  const total = Number.isNaN(faixa.de) || Number.isNaN(faixa.ate) ? 0 : Math.max(0, faixa.ate - faixa.de + 1)
  const folhas = r.folhas.slice(0, total).map((f) => [lerInteiro(f.inicial), lerInteiro(f.final)].map(String))
  while (folhas.length && folhas.at(-1)!.every((v) => v === 'null')) folhas.pop()
  const numeros = total > 0 ? [faixa.de, faixa.ate] : [r.de.trim(), r.ate.trim()]
  return JSON.stringify([numeros, limparLivro(r.livro), folhas])
}

/** Há algo a salvar no bloco? Mexer só no livro de um bloco sem número não conta. */
export function blocoAlterado(inicial: RascunhoDeTj, atual: RascunhoDeTj): boolean {
  return conteudo(inicial) !== conteudo(atual)
}

function tjsDoRascunho(r: RascunhoDeTj): TjParaGravar[] {
  const faixa = faixaDigitada(r)
  if (!faixa) return []
  const livro = limparLivro(r.livro) || null
  return Array.from({ length: faixa.ate - faixa.de + 1 }, (_, i) => ({
    numero: faixa.de + i,
    livro,
    folha_inicial: lerInteiro(r.folhas[i]?.inicial ?? ''),
    folha_final: lerInteiro(r.folhas[i]?.final ?? ''),
  }))
}

/**
 * Só os blocos que mudaram. `inicial` e `atual` são por id do destino; `registros`, os que foram lidos.
 * Chame depois de `validarBloco`: bloco alterado e inválido é erro de programação.
 *
 * `etapas` (o que a janela vai deixar gravado): bloco já gravado cujo juramentado não é o executor da ASS de agora
 * também vai, mesmo sem mudar nos campos. O banco só atualiza o juramentado nesse caso (revisão do PR #102): o TJ
 * digitado antes de escolher quem assina passa a contar no livro desse juramentado.
 */
export function mudancasDoTj(
  blocos: readonly BlocoDeTj[],
  registros: readonly RegistroDeTj[],
  inicial: ReadonlyMap<string, RascunhoDeTj>,
  atual: ReadonlyMap<string, RascunhoDeTj>,
  etapas: readonly EtapaParaAndamento[] = [],
): BlocoParaGravar[] {
  return blocos.flatMap((bloco) => {
    const antes = inicial.get(bloco.destinoId)
    const depois = atual.get(bloco.destinoId)
    if (!antes || !depois) return []
    const doBloco = registrosDoBloco(bloco, registros)
    const jurado = juramentadoDoBloco(bloco, etapas)
    const soOJuramentado = jurado !== null && doBloco.length > 0 && doBloco.some((r) => r.juramentadoId !== jurado)
    if (!blocoAlterado(antes, depois) && !soOJuramentado) return []
    const erro = validarBloco(depois, bloco.quantidade)
    if (erro) throw new Error(erro)
    return [
      {
        item_id: bloco.itemId,
        destino_id: bloco.destinoId,
        esperado: doBloco.map((r) => ({ id: r.id, atualizado_em: r.atualizadoEm })),
        tjs: tjsDoRascunho(depois),
      },
    ]
  })
}

// ---------------------------------------------------------------------------
// PR C: a janela do job (T-75, N-43)

export const NOTA_TJ_NA_ASSINATURA = 'Preenchido antes da assinatura (ASS).'
export const TJ_NAO_INFORMADO = 'ainda não informado'

/** Mais que isto num só bloco não é um bloco de verdade (digitação errada): fica fora das sugestões. */
const MAXIMO_DE_TJS_NO_BLOCO = 1000

/** R9: o que a janela mostra do bloco. Bloco já gravado continua com os campos, mesmo antes da hora. */
export function situacaoDoBlocoNaJanela(
  bloco: BlocoDeTj,
  registros: readonly RegistroDeTj[],
  idiomas: CatalogoDoTj,
  etapas: readonly EtapaParaAndamento[],
): 'campos' | 'na_assinatura' {
  if (registrosDoBloco(bloco, registros).length > 0) return 'campos'
  return tjDevidoAgora(bloco, idiomas, etapas) ? 'campos' : 'na_assinatura'
}

/**
 * Tudo o que já conta como usado quando se sugere para o `bloco` (revisão do PR #96 e do PR #102): os registros
 * gravados de todos os jobs, menos os dos blocos deste job, que entram pelo que está digitado agora (os outros blocos
 * da janela, ainda não salvos, contam; o próprio bloco não). Os blocos deste job entram com o executor da ASS de agora,
 * então o TJ gravado antes de escolher quem assina já conta no livro de quem assina.
 */
export function usadosParaOBloco(
  bloco: Pick<BlocoDeTj, 'destinoId'>,
  blocos: readonly BlocoDeTj[],
  rascunhos: ReadonlyMap<string, RascunhoDeTj>,
  usados: readonly TjUsado[],
  etapas: readonly EtapaParaAndamento[],
  contexto: { jobNumero: number | null; agora: string },
): TjUsado[] {
  const destinosDoJob = new Set(blocos.map((b) => b.destinoId))
  const dosOutrosJobs = usados.filter((u) => u.destinoId === null || !destinosDoJob.has(u.destinoId))
  const digitados = blocos
    .filter((outro) => outro.destinoId !== bloco.destinoId)
    .flatMap((outro): TjUsado[] => {
      const r = rascunhos.get(outro.destinoId)
      const faixa = r ? faixaDigitada(r) : null
      if (!r || !faixa || Number.isNaN(faixa.de) || Number.isNaN(faixa.ate)) return []
      const total = faixa.ate - faixa.de + 1
      if (total < 1 || total > MAXIMO_DE_TJS_NO_BLOCO || !chaveDoLivro(r.livro)) return []
      const juramentadoId = juramentadoDoBloco(outro, etapas)
      return Array.from({ length: total }, (_, i) => ({
        destinoId: outro.destinoId,
        numero: faixa.de + i,
        livro: limparLivro(r.livro),
        juramentadoId,
        gravadoEm: contexto.agora,
        jobNumero: contexto.jobNumero,
        idioma: outro.idioma,
        jobCancelado: false,
      }))
    })
  return [...dosOutrosJobs, ...digitados]
}

/**
 * Os campos de cada bloco a partir do que está gravado. Bloco sem TJ vem só com o livro sugerido (R7): o último livro
 * do juramentado (ou, sem juramentado, o último de todos).
 */
export function rascunhosIniciais(
  blocos: readonly BlocoDeTj[],
  registros: readonly RegistroDeTj[],
  usados: readonly TjUsado[],
  etapas: readonly EtapaParaAndamento[],
  contexto: { jobNumero: number | null; agora: string },
): Map<string, RascunhoDeTj> {
  const gravados = new Map(
    blocos.map((b) => [b.destinoId, rascunhoDosRegistros(registrosDoBloco(b, registros), b.quantidade)] as const),
  )
  return new Map(
    blocos.map((b) => {
      const doBloco = gravados.get(b.destinoId)!
      if (registrosDoBloco(b, registros).length > 0) return [b.destinoId, doBloco] as const
      const outros = usadosParaOBloco(b, blocos, gravados, usados, etapas, contexto)
      const livro = ultimoLivro(outros, juramentadoDoBloco(b, etapas))
      return [b.destinoId, { ...doBloco, livro }] as const
    }),
  )
}

/**
 * Depois de reler o job no meio do Salvar: o bloco que a pessoa não mexeu passa a mostrar o que está gravado agora
 * (outra pessoa pode ter mudado); o que ela mexeu continua como digitou. Sem isso, um bloco intocado viraria "apagar o
 * TJ de outra pessoa".
 */
export function rascunhosDepoisDaLeitura(
  blocos: readonly BlocoDeTj[],
  antes: ReadonlyMap<string, RascunhoDeTj>,
  atual: ReadonlyMap<string, RascunhoDeTj>,
  depois: ReadonlyMap<string, RascunhoDeTj>,
): Map<string, RascunhoDeTj> {
  return new Map(
    blocos.flatMap((b) => {
      const novo = depois.get(b.destinoId)
      if (!novo) return []
      const digitado = atual.get(b.destinoId)
      const ant = antes.get(b.destinoId)
      const mexeu = !!digitado && !!ant && blocoAlterado(ant, digitado)
      const livroSoDigitado = !!digitado && digitado.de.trim() === '' && novo.de === ''
      return [[b.destinoId, mexeu || livroSoDigitado ? digitado! : novo] as const]
    }),
  )
}

/** O que as sugestões precisam saber do bloco: a quantidade, o que já foi usado, quem assina e o idioma. */
export interface ContextoDoBloco {
  quantidade: number
  usados: readonly TjUsado[]
  juramentadoId: string | null
  idioma: string
}

/** R3: ao digitar o "de", o "até" vira de + quantidade − 1. */
export function mudarDe(rascunho: RascunhoDeTj, de: string, contexto: ContextoDoBloco): RascunhoDeTj {
  return preencherAte({ ...rascunho, de }, contexto.quantidade)
}

/** O "até" é livre: a conferência acusa quando não bate com a quantidade de arquivos. */
export function mudarAte(rascunho: RascunhoDeTj, ate: string): RascunhoDeTj {
  return { ...rascunho, ate }
}

/** R7: trocar o livro só muda o livro; a sugestão do número e o aviso de repetido passam a olhar o novo. */
export function mudarLivro(rascunho: RascunhoDeTj, livro: string): RascunhoDeTj {
  return { ...rascunho, livro }
}

/** Os números do bloco, um por arquivo, quando a conferência fecha (a lista "TJ e arquivo" da janela). Vazio nos outros casos. */
export function numerosDoRascunho(rascunho: RascunhoDeTj, quantidade: number): number[] {
  const faixa = faixaDigitada(rascunho)
  if (!faixa || Number.isNaN(faixa.de) || Number.isNaN(faixa.ate)) return []
  if (faixa.ate - faixa.de + 1 !== quantidade) return []
  return Array.from({ length: quantidade }, (_, i) => faixa.de + i)
}

export interface SugestaoDeNumero {
  numero: number
  texto: string
}

/** R7: "Próximo número livre no livro B-2026: 0612", só enquanto o "de" está vazio. Em nota, nunca como texto de exemplo no campo (bug 13). */
export function sugestaoDeNumero(rascunho: RascunhoDeTj, contexto: ContextoDoBloco): SugestaoDeNumero | null {
  if (rascunho.de.trim() !== '') return null
  const numero = proximoNumero(contexto.usados, rascunho.livro, contexto.juramentadoId, contexto.idioma)
  if (numero === null) return null
  return {
    numero,
    texto: `Próximo número livre no livro ${limparLivro(rascunho.livro)}: ${formatarNumeroTj(numero)}`,
  }
}

/** Uma linha de `tjs` como a consulta dos usados a lê (com o orçamento e os jobs dele). */
export interface LinhaDoUsadoNoBanco {
  destino_id: string | null
  numero: number
  livro: string | null
  juramentado_id: string | null
  /** Quando o TJ foi gravado pela primeira vez. */
  criado_em: string
  orcamentos: {
    jobs: { numero: number | null; aprovacao_desfeita_em: string | null; cancelado_em: string | null }[]
  } | null
  /** Nulos quando o serviço saiu do orçamento: o idioma fica desconhecido. */
  orcamento_itens: { idioma_origem: string | null } | null
  orcamento_item_destinos: { idioma_destino: string | null } | null
}

/**
 * O TJ usado a partir da linha do banco. "Gravado em" é a data de CRIAÇÃO, não a de alteração: trocar quem assina um
 * job antigo atualiza o TJ dele e não pode torná-lo "o último livro" (revisão do PR #190).
 */
export function tjUsadoDeLinha(l: LinhaDoUsadoNoBanco): TjUsado {
  return {
    destinoId: l.destino_id,
    numero: l.numero,
    livro: l.livro,
    juramentadoId: l.juramentado_id,
    gravadoEm: l.criado_em,
    jobNumero: numeroDoJobDoTj(
      (l.orcamentos?.jobs ?? []).map((j) => ({ numero: j.numero, aprovacaoDesfeita: !!j.aprovacao_desfeita_em })),
    ),
    idioma: l.orcamento_item_destinos
      ? idiomaEstrangeiro(l.orcamento_itens?.idioma_origem ?? null, l.orcamento_item_destinos.idioma_destino)
      : null,
    // Aprovação desfeita não é cancelamento: só vale o job em vigor.
    jobCancelado: (l.orcamentos?.jobs ?? []).some((j) => !j.aprovacao_desfeita_em && !!j.cancelado_em),
  }
}

/** Número do job de um registro de TJ: o job em vigor do orçamento; sem ele, o mais recente que existiu. */
export function numeroDoJobDoTj(jobs: readonly { numero: number | null; aprovacaoDesfeita: boolean }[]): number | null {
  const numeros = (lista: typeof jobs) => lista.flatMap((j) => (j.numero === null ? [] : [j.numero]))
  const emVigor = numeros(jobs.filter((j) => !j.aprovacaoDesfeita))
  const todos = emVigor.length > 0 ? emVigor : numeros(jobs)
  return todos.length > 0 ? Math.max(...todos) : null
}

/**
 * R11: o texto do TJ do item para quem só lê (comercial e financeiro), sem etapas: o TJ de cada bloco, "ainda não
 * informado" no que falta, separados por " | ". Nulo = o item não pede TJ.
 */
export function textoDoTjNoResumo(blocos: readonly BlocoDeTj[], registros: readonly RegistroDeTj[]): string | null {
  if (blocos.length === 0) return null
  return blocos.map((b) => textoDoTj(registrosDoBloco(b, registros)) || TJ_NAO_INFORMADO).join(' | ')
}
