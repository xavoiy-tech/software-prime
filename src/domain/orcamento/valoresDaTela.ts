/**
 * O que a seção "Valores" do formulário mostra (T-56, N-24): frases, linhas de preço, cotação, extras, ajustes do
 * total, tabela por arquivo e listas. Funções puras: a tela só lê daqui e do cálculo (`calcularOrcamento`); nenhuma
 * conta de valor acontece em componente e nenhum subtotal é recalculado (a linha vem do cálculo, T-43 e T-44).
 *
 * Protótipo: `cobrTxt` l. 188, `cotHtml` l. 237–243, `cotMsg` l. 247, `cotPz` l. 249, `valHtml` l. 252–255,
 * `fmtRow` l. 256, `minRowHtml` l. 259, `xRows` l. 437–444, `apoHtml` l. 450–453, `opcsHtml` l. 510, `tInfo` l. 519,
 * `bvInfo` l. 521, `dscInfo` l. 522, `fvValsHtml` l. 1344.
 */

import { type ClienteCadastro, type CondicaoPagamento, resumoTabelaPrecos } from '../clientes'
import type { Calendario, DataISO } from '../diasUteis'
import { type Centavos, type Dezmilesimos, formatarDecimalBR, type Moeda } from '../dinheiro'
import type { CategoriaExterno, Par } from '../externos'
import { formatarDinheiro } from '../formato'
import { infoFornecedor, textoInfoFornecedor } from '../prazo-orcamento'
import type { Opcao } from '../sugestoes'
import { normalizarBusca } from '../sugestoes'
import type { CalculoDoOrcamento, ParametrosDeCalculo } from './calculo'
import { nossoValorEmCima } from './cotacao'
import type { EstadoDoFormulario } from './formulario'
import { quantidadeDeBlocos } from './formulario'
import { valorDoFornecedor } from './formularioValores'
import { type CotacaoGravavel, complementoDoItem, type ItemGravavel, temFornecedor } from './gravacao'
import {
  alvosDoItem,
  type CatalogoIdiomas,
  cobrancaDaFormatacao,
  ehOrigemExtra,
  gruposDasOpcoes,
  type ItemOrcamento,
  NOME_DA_FORMATACAO,
  nomeDoIdioma,
  numeroDeAlvos,
  numeroDoBloco,
  opcaoDoItem,
  opcoesAtivas,
  PORTUGUES,
  podeSerDaEquipe,
  precisaEnvio,
  rotuloDaOpcao,
  rotuloDoServico,
  temExtraDeCartorio,
  temPar,
  usaArquivosDoAnterior,
  usaSoOrigem,
  vaiParaCotacao,
} from './item'
import {
  arquivosEfetivos,
  centesimosDeDecimal,
  centesimosDeLaudas,
  centesimosDeMinutos,
  quantidadeDoServico,
  segundosDosVideos,
} from './quantidade'
import { type ParametrosDeValor, partesDoCartorio, type TipoDeLinha, taxaDoPar } from './subtotais'
import type { DescontoOuBV } from './total'
import { equivalenteDoDesconto } from './total'
import { chaveDeNome, deveOferecerSalvarPadrao } from './transicoes'
import type { NomeDoCampo } from './validacao'
import {
  itemTemValorPorArquivo,
  type ResultadoPorArquivo,
  valorDaFormatacao,
  valorDoServicoDoPrimeiroDestino,
  valorPorArquivo,
} from './valorPorArquivo'

type ClienteDaTela = Pick<ClienteCadastro, 'nome' | 'moeda' | 'precos' | 'valorMinimo'>

const dinheiro = (centavos: Centavos, moeda: Moeda) => formatarDinheiro(centavos, moeda)

/** 1550 → "15,5"; 10000 → "100" (percentual em escala 2, sem zeros à direita). */
export function textoDoPercentual(pct: number): string {
  return formatarDecimalBR(pct, 2, { minimoCasas: 0 })
}

/** Percentual com uma casa (escala 1): 124 → "12,4". */
function textoDoPercentualUmaCasa(p: number): string {
  const inteiro = Math.trunc(p / 10)
  const casa = Math.abs(p % 10)
  return `${String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${casa}`
}

// ---------------------------------------------------------------------------
// Frase de cobrança (V2)

/** Os idiomas que a empresa orça na hora (sem o português), do catálogo: "inglês, espanhol e francês". */
function nomesDosIdiomasInternos(catalogo: CatalogoIdiomas): string {
  const nomes = [...catalogo.entries()]
    .filter(([codigo, info]) => info.orcaInterno && codigo !== PORTUGUES)
    .map(([, info]) => info.nome.toLowerCase())
  if (nomes.length < 2) return nomes.join('')
  return `${nomes.slice(0, -1).join(', ')} e ${nomes[nomes.length - 1]}`
}

/**
 * Quantos destinos (alvos) vão para cotação e quantos não, em todo o orçamento. Apostilamento e Interpretação não
 * contam (`updCobr` l. 187): não têm "idioma raro", o valor deles não vem da tabela do cliente.
 */
function contarAlvos(calculo: Pick<CalculoDoOrcamento, 'itens'>, catalogo: CatalogoIdiomas) {
  let cotacao = 0
  let preco = 0
  /** Os pares (ou idiomas, na revisão) que a equipe também pode fazer com o valor digitado (T-167), sem repetir. */
  const daEquipe = new Set<string>()
  for (const it of calculo.itens) {
    if (it.servico === 'apostilamento' || it.servico === 'interpretacao') continue
    for (const { indice } of alvosDoItem(it)) {
      if (podeSerDaEquipe(it, indice, catalogo)) daEquipe.add(parDoAlvo(it, indice, catalogo))
      else if (vaiParaCotacao(it, indice, catalogo)) cotacao++
      else preco++
    }
  }
  return { cotacao, preco, daEquipe: [...daEquipe] }
}

/** V2: a frase sob o título "Valores" (e, quando útil, o resumo da tabela do cliente). */
export function frasesDeCobranca(
  calculo: Pick<CalculoDoOrcamento, 'itens'>,
  cliente: ClienteDaTela | null,
  catalogo: CatalogoIdiomas,
): string[] {
  const { cotacao, preco, daEquipe } = contarAlvos(calculo, catalogo)
  const todosEmCotacao = cotacao + daEquipe.length > 0 && preco === 0
  const outros = 'Os outros idiomas dependem da consulta ao fornecedor.'
  const semPrecoAutomatico = daEquipe.length
    ? [`Sem preço automático em ${daEquipe.join(' e ')}: digite o valor final ou escolha o fornecedor para cotar fora.`]
    : []
  if (!cliente) return ['Sem cliente cadastrado: digite o valor de cada linha.']
  if (todosEmCotacao) {
    if (semPrecoAutomatico.length) return cotacao > 0 ? [...semPrecoAutomatico, outros] : semPrecoAutomatico
    return [
      `Idioma fora de ${nomesDosIdiomasInternos(catalogo)}: o valor vem da consulta ao fornecedor (preço do cadastro do cliente não se aplica).`,
    ]
  }
  const temTabela = cliente.precos.some((p) => p.valor !== null)
  const frases: string[] = []
  if (!temTabela) {
    frases.push(`${cliente.nome} não tem preço no cadastro: digite o valor de cada linha.`)
  } else {
    frases.push(
      `Tabela de ${cliente.nome}: já preenchido abaixo conforme o serviço (simples, juramentada, revisão) e a direção (tradução ou versão); pode ser alterado.`,
    )
    const resumo = resumoTabelaPrecos(cliente.precos, cliente.moeda)
    if (resumo.length && resumo[0] !== '—') frases.push(resumo.join(' · '))
  }
  frases.push(...semPrecoAutomatico)
  if (cotacao > 0) frases.push(outros)
  return frases
}

// ---------------------------------------------------------------------------
// Fornecedores e intérpretes da lista (V8, V12, V13)

/** O que a lista de fornecedores precisa saber de cada externo. */
export interface ExternoParaLista {
  id: string
  nome: string
  categorias: readonly CategoriaExterno[]
  pares: readonly Par[]
  ativo: boolean
}

/** A categoria do externo que cota o serviço: juramentada = juramentado, interpretação = intérprete, senão tradutor. */
export function categoriaDoServico(servico: ItemGravavel['servico']): CategoriaExterno {
  if (servico === 'juramentada') return 'juramentada'
  if (servico === 'interpretacao') return 'interpretacao'
  return 'simples'
}

/**
 * V8 e F3: os externos que a lista do campo Fornecedor mostra para o destino `k`: só os ativos da categoria e do
 * par; sem ninguém no par, qualquer um da categoria. Revisão (um idioma só) mostra os que atendem aquele idioma em
 * qualquer par; Interpretação, os intérpretes. O fornecedor já escolhido aparece sempre (mesmo desativado).
 */
export function fornecedoresDoAlvo(
  externos: readonly ExternoParaLista[],
  item: Pick<ItemGravavel, 'servico' | 'idiomaOrigem' | 'destinos'>,
  k: number,
  escolhidoId: string | null = null,
): Opcao[] {
  const categoria = categoriaDoServico(item.servico)
  const daCategoria = externos.filter((e) => e.ativo && e.categorias.includes(categoria))
  const origem = item.idiomaOrigem
  const destino = item.destinos[k]?.idioma ?? null
  let lista = daCategoria
  if (item.servico !== 'interpretacao' && origem) {
    if (usaSoOrigem(item.servico) || !destino) {
      const doIdioma = daCategoria.filter((e) => e.pares.some((p) => p.origem === origem || p.destino === origem))
      if (doIdioma.length) lista = doIdioma
    } else {
      const doPar = daCategoria.filter((e) => e.pares.some((p) => p.origem === origem && p.destino === destino))
      if (doPar.length) lista = doPar
    }
  }
  const escolhido = escolhidoId ? externos.find((e) => e.id === escolhidoId) : undefined
  const todos = escolhido && !lista.includes(escolhido) ? [...lista, escolhido] : lista
  return todos.map((e) => ({ valor: e.id, rotulo: e.ativo ? e.nome : `${e.nome} (desativado)` }))
}

export type NomeDigitado =
  | { tipo: 'vazio' }
  | { tipo: 'cadastrado'; id: string }
  | { tipo: 'desativado'; nome: string }
  | { tipo: 'equipe'; nome: string }
  | { tipo: 'novo'; nome: string }

/**
 * O que o texto digitado no campo de fornecedor ou de intérprete é: um cadastro ativo (mesmo nome, sem diferença de
 * maiúscula e espaços), um cadastro desativado (o banco recusa), alguém da equipe interna (usa o cadastro dele) ou
 * um nome novo (vira externo pendente ao salvar).
 */
export function fornecedorDigitado(
  texto: string,
  externos: readonly Pick<ExternoParaLista, 'id' | 'nome' | 'ativo'>[],
  equipe: readonly { nome: string; ativo: boolean }[] = [],
): NomeDigitado {
  const nome = texto.replace(/\s+/g, ' ').trim()
  const chave = chaveDeNome(nome)
  if (!chave) return { tipo: 'vazio' }
  const mesmo = (x: { nome: string }) => chaveDeNome(x.nome) === chave
  const ativoExterno = externos.find((e) => e.ativo && mesmo(e))
  if (ativoExterno) return { tipo: 'cadastrado', id: ativoExterno.id }
  if (equipe.some((p) => p.ativo && mesmo(p))) return { tipo: 'equipe', nome }
  if (externos.some(mesmo) || equipe.some(mesmo)) return { tipo: 'desativado', nome }
  return { tipo: 'novo', nome }
}

/** Pessoa da equipe interna não pode ser fornecedor nem intérprete da cotação (o banco recusa). */
export const frasePessoaDaEquipe = (nome: string) => `${nome} é da equipe interna: escolha um fornecedor externo.`

/** V9: a frase sobre o nome digitado; nenhuma para cadastro ativo ou campo vazio. */
export function avisoDoNome(d: NomeDigitado): string | null {
  if (d.tipo === 'novo')
    return `${d.nome} não está cadastrado: ele será criado como pendente (coordenação completa depois em Executores Externos).`
  if (d.tipo === 'desativado')
    return `${d.nome} está desativado em Executores Externos: peça à coordenação para reativar ou use outro nome.`
  if (d.tipo === 'equipe') return frasePessoaDaEquipe(d.nome)
  return null
}

/** Busca sem acento usada na lista (reexporta `normalizarBusca` para quem monta a lista de intérpretes). */
export const buscaDeNome = normalizarBusca

// ---------------------------------------------------------------------------
// Linhas de serviço (V4–V7)

export type CampoDePrecoDaLinha = 'preco' | 'precoVideo' | 'precoLegendaMinuto' | 'precoFormatacao'

export interface LinhaDaTela {
  chave: string
  tipo: TipoDeLinha
  /** Posição do destino (null = linha do item inteiro, como a formatação). */
  destino: number | null
  rotulo: string
  /** Campo de preço editável; nulo em linha só de leitura e na cotação. */
  campo: CampoDePrecoDaLinha | null
  /** Preço unitário, escala 4. */
  preco: Dezmilesimos | null
  /** Texto do preço de uma linha só de leitura (a taxa por arquivo). */
  precoTexto: string | null
  /** "por palavra", "por lauda", "por minuto", "por página/imagem". */
  unidade: string | null
  /** A unidade da linha pode ser trocada (só na primeira linha do serviço e na do vídeo). */
  unidadeAlternavel: 'item' | 'video' | null
  unidadeValor: 'palavra' | 'lauda' | null
  quantidade: string | null
  subtotal: Centavos
  moeda: Moeda
  /** Nome do campo e alvo da falta, para o foco ao salvar (`registrarCampo`). */
  falta: { nome: NomeDoCampo; alvo?: number } | null
  /** Taxa por arquivo: pode ser tirada do serviço inteiro com o "×". */
  podeTirarTaxa: boolean
}

export interface LinhasDoItem {
  linhas: LinhaDaTela[]
  /** A taxa por arquivo foi tirada do serviço e existe taxa cadastrada: "Sem taxa mínima por arquivo" com "Recolocar". */
  taxaRemovida: boolean
}

function parDoAlvo(
  item: Pick<ItemOrcamento, 'servico' | 'idiomaOrigem' | 'destinos'>,
  k: number,
  catalogo: CatalogoIdiomas,
): string {
  const nome = (c: string | null | undefined) => (c ? nomeDoIdioma(catalogo, c) : '')
  const de = nome(item.idiomaOrigem)
  if (usaSoOrigem(item.servico) || !temPar(item.servico)) return de
  const para = nome(item.destinos[k]?.idioma)
  return de && para ? `${de} → ${para}` : de || para
}

const unidadeEmTexto = (u: string): string =>
  u === 'lauda' ? 'por lauda' : u === 'pagina' ? 'por página' : u === 'imagem' ? 'por imagem' : 'por palavra'

const inteiroPtBr = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

function quantidadeEmTexto(centesimos: number, unidade: string): string {
  if (unidade === 'palavra' || unidade === 'documento' || unidade === 'pagina' || unidade === 'imagem') {
    return centesimos % 100 === 0 ? inteiroPtBr(centesimos / 100) : formatarDecimalBR(centesimos, 2)
  }
  return formatarDecimalBR(centesimos, 2)
}

/** O prefixo do rótulo da linha: o número do bloco só com mais de um (`nN` l. 435); "Opção N" com opções. */
function prefixoDoBloco(estado: EstadoDoFormulario, itens: CalculoDoOrcamento['itens'], n: number): string {
  const { orc } = estado
  if (ehOrigemExtra(itens, n) || quantidadeDeBlocos(orc.itens) < 2) return ''
  return opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)
    ? `Opção ${opcaoDoItem(orc.itens, n, orc.opcoesPorServico) + 1} · `
    : `${numeroDoBloco(itens, n)}. `
}

function acharLinha(
  calculo: Pick<CalculoDoOrcamento, 'subtotais'>,
  n: number,
  tipo: TipoDeLinha,
  destino: number | null,
) {
  return calculo.subtotais[n]?.linhas.find((l) => l.tipo === tipo && l.destino === destino)
}

/**
 * V4–V7: as linhas do item na ordem do cálculo: serviço (uma por destino, ou a marca da cotação), legendagem,
 * formatação e taxa por arquivo. O subtotal de cada linha é o do cálculo (nunca recalculado).
 */
export function linhasDoItem(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'itens' | 'subtotais'>,
  n: number,
  catalogo: CatalogoIdiomas,
  taxasPorArquivo: ReadonlyMap<string, Centavos> = new Map(),
): LinhasDoItem {
  const it = estado.orc.itens[n]
  const dominio = calculo.itens[n]
  const subs = calculo.subtotais[n]
  if (!it || !dominio || !subs) return { linhas: [], taxaRemovida: false }
  const moeda = estado.orc.moeda
  const prefixo = prefixoDoBloco(estado, calculo.itens, n)
  const nomeDoServico = rotuloDoServico(dominio)
  const alvos = alvosDoItem(dominio)
  const varios = alvos.length > 1
  const faltaDoAlvo = (nome: NomeDoCampo, k: number) => ({ nome, ...(varios ? { alvo: k } : {}) })
  const rotuloDe = (k: number, meio = '') => {
    const par = parDoAlvo(it, k, catalogo)
    return `${prefixo}${nomeDoServico}${meio}${par ? ` · ${par}` : ''}`
  }
  const arquivos = arquivosEfetivos(calculo.itens)[n] ?? 0
  const base = {
    moeda,
    precoTexto: null,
    unidade: null,
    unidadeAlternavel: null,
    unidadeValor: null,
    quantidade: null,
    campo: null,
    preco: null,
    falta: null,
    podeTirarTaxa: false,
  } as const
  const linhas: LinhaDaTela[] = []
  let primeiroServico = true

  for (const l of subs.linhas) {
    const k = l.destino ?? 0
    const d = it.destinos[k]
    if (l.tipo === 'servico' && d) {
      let quantidade: string | null = null
      try {
        quantidade = quantidadeEmTexto(
          quantidadeDoServico(dominio, complementoDoItem(it, estado.orc.previa), arquivos),
          it.unidade,
        )
      } catch {
        quantidade = null
      }
      linhas.push({
        ...base,
        chave: `servico-${k}`,
        tipo: 'servico',
        destino: l.destino,
        rotulo: rotuloDe(k),
        campo: 'preco',
        preco: d.preco,
        unidade: unidadeEmTexto(it.unidade),
        unidadeAlternavel: primeiroServico && (it.unidade === 'palavra' || it.unidade === 'lauda') ? 'item' : null,
        unidadeValor: it.unidade === 'palavra' || it.unidade === 'lauda' ? it.unidade : null,
        quantidade,
        subtotal: l.centavos,
        falta: faltaDoAlvo('preco', k),
      })
      primeiroServico = false
    } else if (l.tipo === 'cotacao') {
      linhas.push({
        ...base,
        chave: `cotacao-${k}`,
        tipo: 'cotacao',
        destino: l.destino,
        rotulo: rotuloDe(k),
        subtotal: l.centavos,
      })
      primeiroServico = false
    } else if (l.tipo === 'video' && d) {
      const palavras = it.palavras ?? 0
      const lauda = it.unidadeVideo === 'lauda'
      linhas.push({
        ...base,
        chave: `video-${k}`,
        tipo: 'video',
        destino: l.destino,
        rotulo: rotuloDe(k, ' · tradução').replace(nomeDoServico, 'Vídeo'),
        campo: 'precoVideo',
        preco: d.precoVideo,
        unidade: unidadeEmTexto(it.unidadeVideo),
        unidadeAlternavel: primeiroServico ? 'video' : null,
        unidadeValor: it.unidadeVideo,
        quantidade: lauda ? formatarDecimalBR(centesimosDeLaudas(palavras), 2) : inteiroPtBr(palavras),
        subtotal: l.centavos,
        falta: faltaDoAlvo('precoVideo', k),
      })
      primeiroServico = false
    } else if (l.tipo === 'legenda' && d) {
      const video = it.servico === 'video'
      let minutos = 0
      try {
        minutos = video
          ? centesimosDeMinutos(segundosDosVideos(dominio))
          : it.minutosLegenda !== null
            ? centesimosDeDecimal(it.minutosLegenda)
            : centesimosDeMinutos(complementoDoItem(it).segundosAudioVideo)
      } catch {
        minutos = 0
      }
      linhas.push({
        ...base,
        chave: `legenda-${k}`,
        tipo: 'legenda',
        destino: l.destino,
        rotulo: video
          ? rotuloDe(k, ' · legendagem').replace(nomeDoServico, 'Vídeo')
          : `${prefixo}Legendagem${parDoAlvo(it, k, catalogo) ? ` · ${parDoAlvo(it, k, catalogo)}` : ''}`,
        campo: 'precoLegendaMinuto',
        preco: d.precoLegendaMinuto,
        unidade: 'por minuto',
        quantidade: formatarDecimalBR(minutos, 2),
        subtotal: l.centavos,
        falta: faltaDoAlvo('precoLegenda', k),
      })
    } else if (l.tipo === 'formatacao' && it.formatacao) {
      const porPagina = cobrancaDaFormatacao(dominio) === 'pagina'
      const idiomas = it.formatacao === 'editoracao' ? numeroDeAlvos(dominio) : 1
      linhas.push({
        ...base,
        chave: 'formatacao',
        tipo: 'formatacao',
        destino: null,
        rotulo: `${prefixo}${NOME_DA_FORMATACAO[it.formatacao]}${idiomas > 1 ? ` × ${idiomas} idiomas` : ''}`,
        campo: 'precoFormatacao',
        preco: it.precoFormatacao,
        unidade: porPagina ? 'por página' : 'por imagem',
        quantidade: inteiroPtBr((porPagina ? it.paginas : it.imagens) ?? 0),
        subtotal: l.centavos,
        falta: { nome: 'precoFormatacao' },
      })
    } else if (l.tipo === 'taxa_arquivo') {
      const alvo = alvos.find((a) => a.indice === k)
      const taxa = taxaDoPar(dominio.idiomaOrigem, alvo?.idioma ?? null, taxasPorArquivo)
      linhas.push({
        ...base,
        chave: `taxa-${k}`,
        tipo: 'taxa_arquivo',
        destino: l.destino,
        rotulo: `${prefixo}Taxa mínima por arquivo${parDoAlvo(it, k, catalogo) ? ` · ${parDoAlvo(it, k, catalogo)}` : ''}`,
        precoTexto: taxa === null ? null : dinheiro(taxa, moeda),
        unidade: 'por arquivo',
        quantidade: inteiroPtBr(arquivos),
        subtotal: l.centavos,
        podeTirarTaxa: true,
      })
    }
  }

  let taxaRemovida = false
  if (it.servico === 'juramentada' && it.semTaxaArquivo) {
    taxaRemovida = alvos.some(
      ({ indice, idioma }) =>
        !vaiParaCotacao(dominio, indice, catalogo) && taxaDoPar(dominio.idiomaOrigem, idioma, taxasPorArquivo) !== null,
    )
  }
  return { linhas, taxaRemovida }
}

// ---------------------------------------------------------------------------
// Cotação (V8–V12)

export interface ContextoDaCotacao {
  hoje: DataISO
  calendario: Calendario
}

export interface TextoDaCotacao {
  /** "Nosso valor em cima: R$ x". */
  nossoValor: string | null
  /** "N intérpretes · total dos intérpretes: R$ x". */
  totalDosInterpretes: string | null
  /** O aviso quando o prazo do orçamento não é posterior à entrega do fornecedor. */
  avisoDoPrazo: string | null
  /** O valor ao cliente (centavos, na moeda do orçamento) para o campo. */
  valorAoCliente: Centavos | null
  /** O acréscimo que vale (digitado ou o padrão). */
  acrescimoEfetivo: number
}

/**
 * V9–V12: as frases e os valores da cotação do destino `k`. O valor ao cliente vem do cálculo; "nosso valor em
 * cima" é o valor ao cliente menos o do fornecedor. O aviso do prazo usa dias úteis (T-37).
 */
export function textoDaCotacao(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'valores'>,
  n: number,
  k: number,
  parametros: Pick<ParametrosDeCalculo, 'acrescimoCotacaoPct'>,
  ctx: ContextoDaCotacao,
): TextoDaCotacao | null {
  const it = estado.orc.itens[n]
  if (!it) return null
  const moeda = estado.orc.moeda
  const c: CotacaoGravavel | null = it.destinos[k]?.cotacao ?? null
  const interpretacao = it.servico === 'interpretacao'
  const fornecedor = c ? valorDoFornecedor(c, it) : null
  const aoCliente = calculo.valores.valorAoClienteDaCotacao(n, k)
  const emCima = nossoValorEmCima(fornecedor, aoCliente)
  // Com o valor da equipe (T-167) não há o que conferir com fornecedor.
  const daEquipe = !!c && c.valorClienteManual !== null && !temFornecedor(c) && fornecedor === null
  const info =
    interpretacao || !c || daEquipe
      ? null
      : infoFornecedor(c.fornecedorPrazoDu, estado.orc.prazo, ctx.hoje, ctx.calendario)
  return {
    nossoValor: emCima === null ? null : `Nosso valor em cima: ${dinheiro(emCima, moeda)}`,
    totalDosInterpretes:
      interpretacao && c
        ? `${c.interpretes.length} intérprete${c.interpretes.length === 1 ? '' : 's'} · total dos intérpretes: ${fornecedor === null ? '—' : dinheiro(fornecedor, moeda)}`
        : null,
    avisoDoPrazo: info ? textoInfoFornecedor(info).aviso : null,
    valorAoCliente: aoCliente,
    acrescimoEfetivo: c?.acrescimoPct ?? parametros.acrescimoCotacaoPct,
  }
}

// ---------------------------------------------------------------------------
// Extras da juramentada e apostilamento avulso (V14–V16)

export interface PadroesDoCartorio {
  apostila: Centavos | null
  reconhecimento: Centavos | null
  /** Escala 2. */
  acrescimoPct: number
}

/**
 * "Salvar como padrão": o padrão do cartório vale para todo orçamento (tudo é em R$, T-140).
 */
function podeSalvarPadrao(valor: Centavos | null, padrao: Centavos | null): boolean {
  return deveOferecerSalvarPadrao(valor, padrao)
}

/** Os padrões do cartório (configuração da empresa) no formato que a tela lê. */
export function padroesDoCartorio(
  p: Pick<ParametrosDeCalculo, 'padraoApostila' | 'padraoReconhecimento' | 'acrescimoCartorioPct'>,
): PadroesDoCartorio {
  return { apostila: p.padraoApostila, reconhecimento: p.padraoReconhecimento, acrescimoPct: p.acrescimoCartorioPct }
}

export interface ExtraDaTela {
  tipo: 'cdt' | 'apostila' | 'reconhecimento' | 'taxa_servico' | 'envio'
  rotulo: string
  /** Valor digitado (CDT, taxa, envio ou valor por arquivo). */
  valor: Centavos | null
  /** Padrão do cartório que vale quando o valor está vazio. */
  padrao: Centavos | null
  /** Só apostila e reconhecimento: acréscimo digitado e o que vale. */
  acrescimo: number | null
  acrescimoEfetivo: number | null
  subtotal: Centavos
  /** "Salvar como padrão": o valor digitado que pode virar o padrão do cartório. */
  salvarComoPadrao: Centavos | null
  falta: NomeDoCampo | null
}

/** V14: os extras marcados na entrega, com o subtotal do cálculo. O "+ idioma" de origem não tem extras. */
export function extrasDoItem(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'itens' | 'subtotais'>,
  n: number,
  padroes: PadroesDoCartorio,
): ExtraDaTela[] {
  const it = estado.orc.itens[n]
  const dominio = calculo.itens[n]
  if (!it || !dominio || it.servico !== 'juramentada' || ehOrigemExtra(calculo.itens, n)) return []
  const sub = (tipo: TipoDeLinha) => acharLinha(calculo, n, tipo, null)?.centavos ?? 0
  const x = it.extras
  const lista: ExtraDaTela[] = []
  const vazio = { padrao: null, acrescimo: null, acrescimoEfetivo: null, salvarComoPadrao: null }
  if (x.cdt)
    lista.push({
      ...vazio,
      tipo: 'cdt',
      rotulo: 'CDT (valor total)',
      valor: x.cdt.valorTotal,
      subtotal: sub('cdt'),
      falta: 'cdt',
    })
  const cartorio = (tipo: 'apostila' | 'reconhecimento', rotulo: string, padrao: Centavos | null) => {
    const e = x[tipo]
    if (!e) return
    lista.push({
      tipo,
      rotulo,
      valor: e.valorUnitario,
      padrao,
      acrescimo: e.acrescimoPct,
      acrescimoEfetivo: e.acrescimoPct ?? padroes.acrescimoPct,
      subtotal: sub(tipo),
      salvarComoPadrao: podeSalvarPadrao(e.valorUnitario, padrao) ? e.valorUnitario : null,
      falta: tipo,
    })
  }
  cartorio('apostila', 'Apostilamento (por arquivo)', padroes.apostila)
  cartorio('reconhecimento', 'Reconhecimento de firma (por arquivo)', padroes.reconhecimento)
  if (temExtraDeCartorio(dominio))
    lista.push({
      ...vazio,
      tipo: 'taxa_servico',
      rotulo: 'Taxa de serviço (deslocamento ao cartório/CDT)',
      valor: x.taxaServico,
      subtotal: sub('taxa_servico'),
      falta: 'taxaServico',
    })
  if (precisaEnvio(dominio))
    lista.push({
      ...vazio,
      tipo: 'envio',
      rotulo: `Envio ao cliente${x.envio?.meio === 'correios' ? ' (Correios)' : x.envio?.meio === 'motoboy' ? ' (Motoboy)' : ''} *`,
      valor: x.envio?.valor ?? null,
      subtotal: sub('envio'),
      falta: 'envioValor',
    })
  return lista
}

export interface ApostilamentoDaTela {
  quantidade: number | null
  valorCartorio: Centavos | null
  padrao: Centavos | null
  acrescimo: number | null
  acrescimoEfetivo: number
  taxaServico: Centavos | null
  subtotal: Centavos
  /** "Cartório: N × R$ x = R$ y · com acréscimo: R$ z · + taxa de serviço R$ t". */
  frase: string
  salvarComoPadrao: Centavos | null
}

/** V16: o apostilamento avulso com a frase do cartório. Os totais da frase seguem a mesma conta do cálculo. */
export function apostilamentoDoItem(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'itens' | 'subtotais'>,
  n: number,
  padroes: PadroesDoCartorio,
): ApostilamentoDaTela | null {
  const it = estado.orc.itens[n]
  if (it?.servico !== 'apostilamento') return null
  const a = it.apostilamento
  const moeda = estado.orc.moeda
  const quantidade = a?.quantidade ?? it.quantidadeArquivos
  const unitario = a?.valorCartorio ?? padroes.apostila ?? 0
  const pct = a?.acrescimoPct ?? padroes.acrescimoPct
  const taxa = a?.taxaServico ?? 0
  const subtotal = acharLinha(calculo, n, 'apostilamento', null)?.centavos ?? 0
  let frase = ''
  try {
    const { base, comAcrescimo } = partesDoCartorio(quantidade ?? 0, unitario, pct)
    frase = `Cartório: ${quantidade ?? 0} × ${dinheiro(unitario, moeda)} = ${dinheiro(base, moeda)} · com acréscimo: ${dinheiro(comAcrescimo, moeda)} · + taxa de serviço ${dinheiro(taxa, moeda)}`
  } catch {
    frase = ''
  }
  return {
    quantidade,
    valorCartorio: a?.valorCartorio ?? null,
    padrao: padroes.apostila,
    acrescimo: a?.acrescimoPct ?? null,
    acrescimoEfetivo: pct,
    taxaServico: a?.taxaServico ?? null,
    subtotal,
    frase,
    salvarComoPadrao: podeSalvarPadrao(a?.valorCartorio ?? null, padroes.apostila) ? (a?.valorCartorio ?? null) : null,
  }
}

// ---------------------------------------------------------------------------
// Ajustes do total e total (V17–V21, V25)

export interface AjustesDaTela {
  /** V17: a frase do mínimo e a caixa "Não aplicar o mínimo". */
  minimo: { frase: string; mostrarCaixa: boolean; dispensado: boolean } | null
  /** V18: a taxa de urgência existe para este orçamento (não só Interpretação e Apostilamento). */
  urgenciaVisivel: boolean
  /** V19: o desconto existe (escondido em orçamento só de Apostilamento) e o equivalente. */
  descontoVisivel: boolean
  descontoEquivalente: string | null
  /** V20: "= R$ x · líquido para a empresa: R$ y". */
  bv: string | null
  /** V21: o valor final pode ser digitado e a frase do ajuste. */
  podeAjustarOValorFinal: boolean
  ajuste: string | null
  /** O total calculado pelo sistema (o que o "Arredondar" usa). */
  calculado: Centavos
}

function descontoDe(orc: EstadoDoFormulario['orc']): DescontoOuBV | null {
  if (orc.descontoTipo === 'pct')
    return orc.descontoPct !== null && orc.descontoPct > 0 ? { tipo: 'pct', pct: orc.descontoPct } : null
  return orc.descontoValor !== null && orc.descontoValor > 0 ? { tipo: 'valor', valor: orc.descontoValor } : null
}

/** V17–V21: as frases e o que aparece nos ajustes do total. Sem total calculado (erro de conta), nada aparece. */
export function ajustesDoTotal(estado: EstadoDoFormulario, calculo: Pick<CalculoDoOrcamento, 'total'>): AjustesDaTela {
  const total = calculo.total
  const orc = estado.orc
  const moeda = orc.moeda
  if (!total)
    return {
      minimo: null,
      urgenciaVisivel: true,
      descontoVisivel: true,
      descontoEquivalente: null,
      bv: null,
      podeAjustarOValorFinal: false,
      ajuste: null,
      calculado: 0,
    }
  // O mínimo: o primeiro bloco em que vale (com opções cada uma é calculada à parte).
  const bloco = total.blocos.find((b) => b.minimoAplicavel) ?? total.blocos[0]
  let minimo: AjustesDaTela['minimo'] = null
  if (bloco?.minimoAplicavel) {
    // T-174: dois mínimos independentes, cada um com a sua frase. O da tabela padrão vale só sobre o serviço dos
    // destinos que a tabela marcou (o resto soma por fora); o do cliente, sobre o orçamento inteiro.
    const frases: string[] = []
    if (bloco.elevacaoDoPadrao > 0) {
      // "O resto do orçamento" só aparece quando há mais alguma coisa além do serviço que sobe.
      const resto = bloco.brutoSemMinimo > bloco.baseDoMinimoDoPadrao ? '; o resto do orçamento soma por fora' : ''
      frases.push(
        `Valor mínimo deste serviço (tabela de preços padrão): ${dinheiro(bloco.minimoDoPadrao, moeda)} · este serviço soma ${dinheiro(bloco.baseDoMinimoDoPadrao, moeda)}, então ele sai pelo mínimo${resto}.`,
      )
    }
    const aposPadrao = bloco.brutoSemMinimo + bloco.elevacaoDoPadrao
    if (bloco.minimoDoCliente > aposPadrao)
      frases.push(
        `Valor mínimo de cobrança deste cliente: ${dinheiro(bloco.minimoDoCliente, moeda)} · os serviços somam ${dinheiro(aposPadrao, moeda)}, então o orçamento sai pelo mínimo.`,
      )
    minimo = { frase: frases.join(' '), mostrarCaixa: true, dispensado: orc.dispensaMinimo }
  }
  const primeiro = total.blocos[0]
  const permitido = primeiro?.descontoPermitido ?? true
  const desconto = descontoDe(orc)
  let descontoEquivalente: string | null = null
  if (desconto && permitido && primeiro) {
    const eq = equivalenteDoDesconto(desconto, primeiro.bruto, permitido)
    descontoEquivalente =
      desconto.tipo === 'pct'
        ? `= ${dinheiro(eq.valor, moeda)}`
        : eq.pctUmaCasa === null
          ? null
          : `≈ ${textoDoPercentualUmaCasa(eq.pctUmaCasa)}% de desconto`
  }
  let bv: string | null = null
  const temBv = orc.bvValor !== null && orc.bvValor > 0
  if (temBv) {
    const liquido = `líquido para a empresa: ${dinheiro(total.bv.liquido, moeda)}`
    bv =
      orc.bvTipo === 'pct'
        ? `= ${dinheiro(total.bv.valor, moeda)} · ${liquido}`
        : `${total.bv.pctUmaCasa === null ? '' : `≈ ${textoDoPercentualUmaCasa(total.bv.pctUmaCasa)}% · `}${liquido}`
  }
  let ajuste: string | null = null
  if (total.ajusteManual) {
    const a = total.ajusteManual
    const sinal = a.diferenca >= 0 ? '+' : '-'
    const valor = dinheiro(Math.abs(a.diferenca), moeda).replace(/^(R\$|US\$)(\s)/, `${sinal}$1$2`)
    const pct = a.pctUmaCasa === null ? '' : `, ${sinal}${textoDoPercentualUmaCasa(Math.abs(a.pctUmaCasa))}%`
    ajuste = `Calculado pelo sistema: ${dinheiro(total.totalCalculado, moeda)} · ajustado manualmente (${valor}${pct})`
  }
  return {
    minimo,
    urgenciaVisivel: total.blocos.some((b) => b.urgenciaAplicavel),
    descontoVisivel: permitido,
    descontoEquivalente,
    bv,
    podeAjustarOValorFinal: total.podeDigitarTotal,
    ajuste,
    calculado: total.totalCalculado,
  }
}

export interface TotalDaTela {
  total: Centavos
  moeda: Moeda
  /** "Valor por opção": uma linha por opção. */
  opcoes: { rotulo: string; valor: Centavos; deBruto: Centavos | null }[]
}

/** V25: "Valor total" e, com opções, o valor de cada uma ("Opção N · serviço · de R$ x, com desconto"). */
export function totalDaTela(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'itens' | 'total'>,
): TotalDaTela {
  const moeda = estado.orc.moeda
  const t = calculo.total
  if (!t) return { total: 0, moeda, opcoes: [] }
  const { comOpcoes, itens, opcoesPorServico } = estado.orc
  const grupos = gruposDasOpcoes(itens, opcoesPorServico)
  return {
    total: t.total,
    moeda,
    opcoes: opcoesAtivas(comOpcoes, itens, opcoesPorServico)
      ? t.blocos.map((b, i) => ({
          rotulo: rotuloDaOpcao(calculo.itens, grupos[i], i),
          valor: b.calculado,
          deBruto: b.bruto > b.calculado ? b.bruto : null,
        }))
      : [],
  }
}

// ---------------------------------------------------------------------------
// Valor por arquivo (V26)

export interface TabelaPorArquivoDaTela {
  /** Posição do item. */
  n: number
  rotulo: string
  resultado: ResultadoPorArquivo
  /** A soma dos arquivos não fecha com o serviço (R$ 1,00 ou mais). */
  aviso: string | null
}

/** V26: a tabela Arquivo · Palavras · Tradução · Formatação · Valor do arquivo de cada serviço elegível. */
export function tabelasPorArquivo(
  estado: EstadoDoFormulario,
  calculo: Pick<CalculoDoOrcamento, 'itens' | 'subtotais' | 'erro'>,
  catalogo: CatalogoIdiomas,
  taxasPorArquivo: ReadonlyMap<string, Centavos>,
): TabelaPorArquivoDaTela[] {
  if (!estado.orc.valorPorArquivo || calculo.erro) return []
  const moeda = estado.orc.moeda
  const saida: TabelaPorArquivoDaTela[] = []
  estado.orc.itens.forEach((it, n) => {
    const dominio = calculo.itens[n]
    const subs = calculo.subtotais[n]
    if (!dominio || !subs) return
    if (
      !itemTemValorPorArquivo({
        valorPorArquivo: true,
        servico: it.servico,
        usaArquivosDoAnterior: usaArquivosDoAnterior(calculo.itens, n),
        arquivos: it.arquivos.length,
      })
    )
      return
    if (it.unidade !== 'palavra' && it.unidade !== 'lauda') return
    const externo = vaiParaCotacao(dominio, 0, catalogo)
    const idioma0 = alvosDoItem(dominio)[0]?.idioma ?? null
    const taxa =
      it.servico === 'juramentada' && !it.semTaxaArquivo && !externo
        ? taxaDoPar(dominio.idiomaOrigem, idioma0, taxasPorArquivo)
        : null
    const resultado = valorPorArquivo({
      moeda,
      arquivos: it.arquivos.map((a) => ({
        nome: a.nome,
        palavras: a.palavras,
        paginas: a.paginas,
        selecaoPaginas: it.paginasParciais ? a.selecaoPaginas : '',
      })),
      unidade: it.unidade,
      preco: it.destinos[0]?.preco ?? null,
      taxaPorArquivo: taxa ?? 0,
      valorDoServico: valorDoServicoDoPrimeiroDestino(subs.linhas),
      valorDaFormatacao: valorDaFormatacao(subs.linhas),
      externo,
    })
    if (!resultado) return
    const prefixo = prefixoDoBloco(estado, calculo.itens, n)
    saida.push({
      n,
      rotulo: `${prefixo}${rotuloDoServico(dominio)}`,
      resultado,
      aviso:
        resultado.diferencaDoServico === 0
          ? null
          : `A soma dos arquivos (${dinheiro(resultado.totalDoServico, moeda)}) não fecha com o valor do serviço (${dinheiro(resultado.totalDoServico + resultado.diferencaDoServico, moeda)}): confira as palavras de cada arquivo.`,
    })
  })
  return saida
}

/** O mapa de taxas por arquivo (como o cálculo monta). */
export function mapaDeTaxasPorArquivo(
  taxas: ParametrosDeCalculo['taxasArquivo'],
): ParametrosDeValor['taxasPorArquivo'] {
  return new Map(taxas.map((t) => [t.idioma, t.valor] as const))
}

// ---------------------------------------------------------------------------
// Pagamento (V23, V24)

/** As condições ativas mais a atual, mesmo desativada (V23). */
export function condicoesDaLista<T extends CondicaoPagamento & { ativo: boolean }>(
  condicoes: readonly T[],
  atual: string | null,
): T[] {
  return condicoes.filter((c) => c.ativo || c.codigo === atual)
}

/** As formas ativas mais a atual, mesmo desativada (V24). */
export function formasDaLista<T extends { codigo: string; ativo: boolean }>(
  formas: readonly T[],
  atual: string | null,
): T[] {
  return formas.filter((f) => f.ativo || f.codigo === atual)
}

/** O rótulo de uma condição na lista (a atual desativada ganha a marca). */
export function rotuloDaCondicao(c: CondicaoPagamento & { ativo?: boolean }): string {
  return c.ativo === false ? `${c.nome} (desativada)` : c.nome
}

/**
 * O campo que a condição escolhida pede ao lado (mesma regra de `normalizarCondicao`): "Outro prazo" pede o texto
 * ("Especificar"); faturamento mensal (ou condição sem dias fixos) pede os dias ("Prazo (dias)"); as demais, nada.
 */
export function campoExtraDaCondicao(
  codigo: string | null,
  condicoes: readonly CondicaoPagamento[],
): 'texto' | 'dias' | null {
  const c = condicoes.find((x) => x.codigo === codigo)
  if (!c) return null
  if (c.codigo === 'outro') return 'texto'
  return c.modo === 'mensal' || c.dias === null ? 'dias' : null
}
