/**
 * Subtotais de cada item do orçamento (T-43, R4 a R13; R6 soma as linhas).
 * docs/04 "Cálculo de valores"; protótipo `itemSub` l. 465, `itemSub0` l. 466, `valHtml` l. 252,
 * `vidSubK` l. 415, `legSubK` l. 181, `fmtSub` l. 315, `taxaSubK` l. 460, `xSub` l. 434,
 * `apoSub` l. 449.
 *
 * Tudo em inteiros: centavos (total e linhas), escala 4 (preço unitário) e centésimos (quantidade).
 * Cada linha é arredondada em centavos uma vez (`dividirArredondando`, meio para cima) e o total
 * do item é a soma das linhas, para que a conta da tela feche sempre (pergunta 1 da T-43: o
 * protótipo somava exatos e arredondava no fim, o que pode dar 1 centavo de diferença).
 *
 * Nada fixo no código: moeda, catálogo de idiomas, padrões do cartório, acréscimos padrão e a
 * tabela de taxa por arquivo entram por parâmetro.
 */

import {
  aplicarPercentual,
  type Centavos,
  dividirArredondando,
  type Moeda,
  multiplicarPreco,
  somarValores,
} from '../dinheiro'
import { type CotacaoDeValor, exigirPercentual, totalDosInterpretes, valorAoCliente } from './cotacao'
import {
  alvosDoItem,
  aplicarHeranca,
  type CatalogoIdiomas,
  cobrancaDaFormatacao,
  destinoDoAlvo,
  ehOrigemExtra,
  type ItemOrcamento,
  legendaPossivel,
  numeroDeAlvos,
  PORTUGUES,
  precisaEnvio,
  temExtraDeCartorio,
  temPar,
  vaiParaCotacao,
  valorDaEquipe,
} from './item'
import {
  arquivosEfetivos,
  centesimosDeDecimal,
  centesimosDeLaudas,
  centesimosDeMinutos,
  type EntradaDeQuantidade,
  multiplicarQuantidade,
  quantidadeDoServico,
  segundosDosVideos,
} from './quantidade'

/** Tipos de linha do subtotal (a tela de valores mostra cada uma sem recalcular). */
export type TipoDeLinha =
  | 'servico'
  | 'cotacao'
  | 'video'
  | 'legenda'
  | 'formatacao'
  | 'taxa_arquivo'
  | 'cdt'
  | 'apostila'
  | 'reconhecimento'
  | 'taxa_servico'
  | 'envio'
  | 'apostilamento'

export interface LinhaDeValor {
  tipo: TipoDeLinha
  /** Posição do destino (item com par); nulo = linha do item inteiro ou serviço sem par. */
  destino: number | null
  centavos: Centavos
}

export interface SubtotalDoItem {
  moeda: Moeda
  /** Soma das linhas. */
  total: Centavos
  linhas: LinhaDeValor[]
}

/**
 * O que a conta lê além do `ItemOrcamento` (T-36), que não guarda esses campos.
 * `cotacoes` e os preços seguem a posição de `item.destinos`.
 */
export interface ComplementoDeValor extends EntradaDeQuantidade {
  /** Unidade da tradução do vídeo (`vUn`). */
  unidadeVideo: 'lauda' | 'palavra'
  /** "× Tirar taxa mínima por arquivo" (do serviço inteiro; provisório F-6). */
  semTaxaArquivo: boolean
  /** Duração, em segundos, dos arquivos de áudio/vídeo do item (legendagem da Tradução Simples). */
  segundosAudioVideo: number
  /**
   * Cotação de cada destino em cotação externa. Obrigatória quando há valor do fornecedor: sem ela o
   * cálculo recusa.
   */
  cotacoes: readonly (CotacaoDeValor | null)[]
  /** Acréscimo da apostila, do reconhecimento e do apostilamento avulso (escala 2); nulo = padrão. */
  acrescimoApostilaPct: number | null
  acrescimoReconhecimentoPct: number | null
  acrescimoApostilamentoPct: number | null
}

export const COMPLEMENTO_VAZIO: ComplementoDeValor = {
  unidade: 'palavra',
  palavrasPrevistas: 0,
  quantidadeManual: null,
  paginasDosDocumentos: [],
  unidadeVideo: 'lauda',
  semTaxaArquivo: false,
  segundosAudioVideo: 0,
  cotacoes: [],
  acrescimoApostilaPct: null,
  acrescimoReconhecimentoPct: null,
  acrescimoApostilamentoPct: null,
}

export interface ParametrosDeValor {
  moeda: Moeda
  catalogo: CatalogoIdiomas
  /** `configuracao_empresa.preco_apostila` / `preco_reconhecimento_firma`. */
  padraoApostila: Centavos | null
  padraoReconhecimento: Centavos | null
  /** `configuracao_empresa.acrescimo_cartorio_pct` (escala 2). */
  acrescimoCartorioPct: number
  /** `configuracao_empresa.acrescimo_cotacao_pct` (escala 2). */
  acrescimoCotacaoPct: number
  /**
   * `taxas_arquivo`: código do idioma que não é português → taxa por arquivo (em reais).
   */
  taxasPorArquivo: ReadonlyMap<string, Centavos>
}

/** O que `linhasDoItem` precisa saber do lugar do item na lista. */
export interface ContextoDoItem {
  /** Arquivos efetivos (R3). */
  arquivos: number
  /** Item "+ idioma" de origem: não cobra formatação nem nenhum extra. */
  origemExtra: boolean
}

function exigirNaoNegativo(x: number, nome: string): void {
  if (!Number.isSafeInteger(x)) throw new Error(`${nome} precisa ser inteiro: ${x}`)
  if (x < 0) throw new Error(`${nome} não pode ser negativo: ${x}`)
}

const ou0 = (x: number | null | undefined, nome: string): number => {
  const v = x ?? 0
  exigirNaoNegativo(v, nome)
  return v
}

/** Produto de dois inteiros seguros; estourar o limite lança erro. */
function vezes(a: number, b: number): number {
  const p = a * b
  if (!Number.isSafeInteger(p)) throw new Error(`resultado fora do limite seguro: ${p}`)
  return p
}

/**
 * R11: taxa por arquivo do par. Vem do idioma que não é português (PT↔EN, PT↔ES);
 * par sem português (ES→EN) ou sem taxa cadastrada = nulo (sem taxa).
 */
export function taxaDoPar(
  origem: string | null,
  destino: string | null,
  taxas: ReadonlyMap<string, Centavos>,
): Centavos | null {
  if (!origem || !destino) return null
  const outro = origem === PORTUGUES ? destino : destino === PORTUGUES ? origem : null
  if (!outro || outro === PORTUGUES) return null
  return taxas.get(outro) ?? null
}

/** Valor digitado do extra por arquivo × arquivos, mais o acréscimo (uma só vez no total). */
function valorDeCartorio(arquivos: number, unitario: Centavos, pct: number): Centavos {
  return partesDoCartorio(arquivos, unitario, pct).comAcrescimo
}

/** O valor do cartório antes e depois do acréscimo (a tela mostra os dois; a conta é a mesma do cálculo). */
export function partesDoCartorio(
  arquivos: number,
  unitario: Centavos,
  pct: number,
): { base: Centavos; comAcrescimo: Centavos } {
  exigirPercentual(pct)
  const base = vezes(arquivos, unitario)
  return { base, comAcrescimo: base + aplicarPercentual(base, pct) }
}

function linhasDeApostilamento(
  item: ItemOrcamento,
  c: ComplementoDeValor,
  ctx: ContextoDoItem,
  p: ParametrosDeValor,
): LinhaDeValor[] {
  const a = item.apostilamento
  const quantidade = ou0(a?.quantidade ?? ctx.arquivos, 'quantidade de apostilas')
  const cartorio = ou0(a?.valorCartorio ?? p.padraoApostila, 'valor do cartório')
  const pct = c.acrescimoApostilamentoPct ?? p.acrescimoCartorioPct
  const taxa = ou0(a?.taxaServico, 'taxa de serviço')
  return [{ tipo: 'apostilamento', destino: null, centavos: valorDeCartorio(quantidade, cartorio, pct) + taxa }]
}

/** Valor ao cliente da cotação do destino `k` (R5, R14 a R17) ou o valor da equipe (T-167); nulo = sem valor. */
function valorDaCotacao(item: ItemOrcamento, k: number, c: ComplementoDeValor, p: ParametrosDeValor): Centavos | null {
  // Valor digitado para a equipe: é o do serviço, sem acréscimo.
  const equipe = valorDaEquipe(item, k, p.catalogo)
  if (equipe !== null) {
    exigirNaoNegativo(equipe, 'valor ao cliente')
    return equipe
  }
  const cot = c.cotacoes[k] ?? null
  const destino = destinoDoAlvo(item, k)
  const fornecedor =
    cot?.interpretes?.length && item.servico === 'interpretacao'
      ? totalDosInterpretes(cot.interpretes)
      : (destino.cotacao?.fornecedorValor ?? null)
  // Valor do fornecedor sem a cotação do destino é dado incompleto; sem valor do fornecedor, a linha só conta zero.
  if (!cot) {
    if (fornecedor !== null)
      throw new Error(`destino ${k + 1} em cotação com valor do fornecedor, mas sem a cotação do destino`)
    return null
  }
  return valorAoCliente(fornecedor, cot, p.acrescimoCotacaoPct)
}

/**
 * Linhas do subtotal do item (R4 a R13), na ordem em que a tela de valores as mostra: serviço (uma
 * por destino), legendagem, formatação, taxa por arquivo, extras da juramentada. Linha que não se
 * aplica ao item não existe; linha que se aplica sem valor existe com zero.
 */
export function linhasDoItem(
  item: ItemOrcamento,
  complemento: ComplementoDeValor,
  ctx: ContextoDoItem,
  p: ParametrosDeValor,
): LinhaDeValor[] {
  exigirNaoNegativo(ctx.arquivos, 'arquivos')
  if (item.servico === 'apostilamento') return linhasDeApostilamento(item, complemento, ctx, p)

  const linhas: LinhaDeValor[] = []
  const alvos = alvosDoItem(item)
  const com = temPar(item.servico)
  const lugar = (k: number): number | null => (com ? k : null)
  const quantidade = quantidadeDoServico(item, complemento, ctx.arquivos)
  const video = item.servico === 'video'
  const segundosDeVideo = video ? segundosDosVideos(item) : 0
  const legendaDoVideo = video && item.legenda
  const legendaSimples = !video && item.legenda && legendaPossivel(item)
  const externo = (k: number) => vaiParaCotacao(item, k, p.catalogo)

  // Serviço por destino (R4, R5, R7)
  for (const { indice: k } of alvos) {
    const d = destinoDoAlvo(item, k)
    if (externo(k)) {
      linhas.push({ tipo: 'cotacao', destino: lugar(k), centavos: valorDaCotacao(item, k, complemento, p) ?? 0 })
    } else if (video) {
      const palavras = ou0(item.palavras, 'palavras')
      const q = complemento.unidadeVideo === 'palavra' ? vezes(palavras, 100) : centesimosDeLaudas(palavras)
      linhas.push({
        tipo: 'video',
        destino: lugar(k),
        centavos: multiplicarQuantidade(q, ou0(d.precoVideo, 'preço do vídeo')),
      })
    } else {
      linhas.push({
        tipo: 'servico',
        destino: lugar(k),
        centavos: multiplicarQuantidade(quantidade, ou0(d.preco, 'preço')),
      })
    }
  }

  // Legendagem (R7, R8): preço por minuto de cada destino
  if (legendaDoVideo || legendaSimples) {
    const minutos = legendaSimples
      ? item.minutosLegenda !== null
        ? centesimosDeDecimal(item.minutosLegenda)
        : centesimosDeMinutos(ou0(complemento.segundosAudioVideo, 'duração do áudio/vídeo'))
      : 0
    for (const { indice: k } of alvos) {
      const preco = ou0(destinoDoAlvo(item, k).precoLegendaMinuto, 'preço da legendagem')
      const centavos = legendaDoVideo
        ? dividirArredondando(vezes(segundosDeVideo, preco), 6000)
        : multiplicarQuantidade(minutos, preco)
      linhas.push({ tipo: 'legenda', destino: lugar(k), centavos })
    }
  }

  // Formatação (R9, R10)
  const cobranca = cobrancaDaFormatacao(item)
  if (cobranca && !ctx.origemExtra) {
    const q = ou0(cobranca === 'pagina' ? item.paginas : item.imagens, 'quantidade da formatação')
    const vezesPorDestino = item.formatacao === 'editoracao' ? numeroDeAlvos(item) : 1
    linhas.push({
      tipo: 'formatacao',
      destino: null,
      centavos: multiplicarPreco(vezes(q, vezesPorDestino), ou0(item.precoFormatacao, 'preço da formatação')),
    })
  }

  // Taxa por arquivo da juramentada (R11): continua no item "+ idioma" de origem
  if (item.servico === 'juramentada' && !complemento.semTaxaArquivo) {
    for (const { indice: k, idioma } of alvos) {
      if (externo(k)) continue
      const taxa = taxaDoPar(item.idiomaOrigem, idioma, p.taxasPorArquivo)
      if (taxa === null) continue
      exigirNaoNegativo(taxa, 'taxa por arquivo')
      linhas.push({ tipo: 'taxa_arquivo', destino: lugar(k), centavos: vezes(ctx.arquivos, taxa) })
    }
  }

  // Extras da juramentada (R12): o item "+ idioma" de origem não cobra nenhum
  if (item.servico === 'juramentada' && !ctx.origemExtra) {
    const x = item.extras
    if (x.cdt) linhas.push({ tipo: 'cdt', destino: null, centavos: ou0(x.cdt.valorTotal, 'valor do CDT') })
    if (x.apostila) {
      const unitario = ou0(x.apostila.valorUnitario ?? p.padraoApostila, 'valor da apostila')
      const pct = complemento.acrescimoApostilaPct ?? p.acrescimoCartorioPct
      linhas.push({ tipo: 'apostila', destino: null, centavos: valorDeCartorio(ctx.arquivos, unitario, pct) })
    }
    if (x.reconhecimento) {
      const unitario = ou0(x.reconhecimento.valorUnitario ?? p.padraoReconhecimento, 'valor do reconhecimento de firma')
      const pct = complemento.acrescimoReconhecimentoPct ?? p.acrescimoCartorioPct
      linhas.push({ tipo: 'reconhecimento', destino: null, centavos: valorDeCartorio(ctx.arquivos, unitario, pct) })
    }
    if (temExtraDeCartorio(item))
      linhas.push({ tipo: 'taxa_servico', destino: null, centavos: ou0(x.taxaServico, 'taxa de serviço') })
    if (precisaEnvio(item))
      linhas.push({ tipo: 'envio', destino: null, centavos: ou0(x.envio?.valor, 'valor do envio') })
  }

  return linhas
}

/** R6: total do item = soma das linhas (cada uma já arredondada em centavos). */
export function subtotalDoItem(
  item: ItemOrcamento,
  complemento: ComplementoDeValor,
  ctx: ContextoDoItem,
  p: ParametrosDeValor,
): SubtotalDoItem {
  const linhas = linhasDoItem(item, complemento, ctx, p)
  const { centavos } = somarValores(
    linhas.map((l) => ({ centavos: l.centavos, moeda: p.moeda })),
    p.moeda,
  )
  return { moeda: p.moeda, total: centavos, linhas }
}

/**
 * Subtotal de todos os itens do orçamento, na ordem. Aplica a herança do item "+ idioma" de
 * origem e resolve o "mesmo arquivo" em cadeia (R3). `complementos` segue a posição dos itens;
 * item sem complemento usa o vazio. A T-44 soma os `total` com `somarValores`.
 */
export function subtotaisDosItens(
  itens: readonly ItemOrcamento[],
  complementos: readonly (ComplementoDeValor | undefined)[],
  p: ParametrosDeValor,
): SubtotalDoItem[] {
  const herdados = aplicarHeranca(itens)
  const arquivos = arquivosEfetivos(herdados)
  return herdados.map((it, n) =>
    subtotalDoItem(
      it,
      complementos[n] ?? COMPLEMENTO_VAZIO,
      { arquivos: arquivos[n] ?? 0, origemExtra: ehOrigemExtra(herdados, n) },
      p,
    ),
  )
}
