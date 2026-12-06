/**
 * Valor por arquivo (T-44, R12 a R16).
 * Protótipo `fileVal` l. 1341, `fileVals` l. 1343, `fileTotals` l. 1346 a 1348, `porArq` l. 1338,
 * `orcBloq` l. 309.
 *
 * Em inteiros: quantidade em centésimos (`multiplicarQuantidade`), preço em escala 4, valores em
 * centavos. Cada arquivo é arredondado em centavos; a diferença para o total do serviço (menor que
 * R$ 1,00) e a da formatação vão para o último arquivo. Só o primeiro idioma de destino entra
 * (pergunta 4 da T-44).
 */

import { type ArquivoDoItem, paginasUsadas } from '../arquivos'
import { type Centavos, type Dezmilesimos, dividirArredondando, type Moeda } from '../dinheiro'
import type { Servico } from './item'
import { centesimosDeLaudas, multiplicarQuantidade } from './quantidade'
import type { LinhaDeValor } from './subtotais'

/** A diferença para o serviço só é ajustada abaixo de R$ 1,00 (`Math.abs(d)<1` do protótipo). */
const LIMITE_DO_AJUSTE: Centavos = 100

/** Serviços que nunca têm tabela por arquivo. */
const SEM_TABELA: readonly Servico[] = ['apostilamento', 'interpretacao', 'video']

export interface ArquivoParaValor extends Partial<Pick<ArquivoDoItem, 'paginas' | 'selecaoPaginas'>> {
  nome: string
  /** Palavras do arquivo; nulo = ainda não informadas (sem tabela). */
  palavras: number | null
}

export interface EntradaValorPorArquivo {
  /** Moeda do orçamento: os valores saem sempre com ela (AGENTS.md regra 3). */
  moeda: Moeda
  arquivos: readonly ArquivoParaValor[]
  unidade: 'palavra' | 'lauda'
  /** Preço do primeiro destino, escala 4; nulo = sem tabela. */
  preco: Dezmilesimos | null
  /** Taxa por arquivo da juramentada, inteira em cada arquivo (R11 da T-43); zero nos demais. */
  taxaPorArquivo: Centavos
  /** Linhas `servico` e `taxa_arquivo` do primeiro destino (`valorDoServicoDoPrimeiroDestino`). */
  valorDoServico: Centavos
  /** Linha `formatacao` (`valorDaFormatacao`). */
  valorDaFormatacao: Centavos
  /** O primeiro destino vai para cotação externa: sem tabela. */
  externo: boolean
}

export interface ValorDoArquivo {
  nome: string
  moeda: Moeda
  palavras: number
  traducao: Centavos
  formatacao: Centavos
  /** R16: tradução + formatação. */
  total: Centavos
}

export interface ResultadoPorArquivo {
  moeda: Moeda
  arquivos: ValorDoArquivo[]
  /** Soma da coluna "Valor do arquivo". */
  totalDoServico: Centavos
  /**
   * Valor do serviço − soma dos arquivos, depois do ajuste. Zero = a tabela fecha com o serviço;
   * diferente de zero (R$ 1,00 ou mais) a tela avisa.
   */
  diferencaDoServico: Centavos
  /** O último arquivo recebeu o ajuste de menos de R$ 1,00 (R14). */
  ajustado: boolean
}

function exigirNaoNegativo(x: number, nome: string): void {
  if (!Number.isSafeInteger(x)) throw new Error(`${nome} precisa ser inteiro: ${x}`)
  if (x < 0) throw new Error(`${nome} não pode ser negativo: ${x}`)
}

function somar(valores: readonly number[]): number {
  let s = 0
  for (const v of valores) {
    s += v
    if (!Number.isSafeInteger(s)) throw new Error(`resultado fora do limite seguro: ${s}`)
  }
  return s
}

/**
 * R12: o item tem tabela por arquivo (antes de olhar preço e palavras): o orçamento marcou "valor
 * por arquivo", o serviço não é Apostilamento, Interpretação nem Vídeo, o item não usa os arquivos
 * do bloco anterior (`usaArquivosDoAnterior`) e há arquivos na lista.
 */
export function itemTemValorPorArquivo(i: {
  valorPorArquivo: boolean
  servico: Servico
  usaArquivosDoAnterior: boolean
  arquivos: number
}): boolean {
  return i.valorPorArquivo && !SEM_TABELA.includes(i.servico) && !i.usaArquivosDoAnterior && i.arquivos > 0
}

/** Linhas do primeiro destino que formam o valor do serviço (`servico` e `taxa_arquivo`, R14). */
export function valorDoServicoDoPrimeiroDestino(linhas: readonly LinhaDeValor[]): Centavos {
  return somar(
    linhas
      .filter((l) => (l.tipo === 'servico' || l.tipo === 'taxa_arquivo') && (l.destino === null || l.destino === 0))
      .map((l) => l.centavos),
  )
}

/** Linha de formatação (Diagramação/Editoração) do item. */
export function valorDaFormatacao(linhas: readonly LinhaDeValor[]): Centavos {
  return somar(linhas.filter((l) => l.tipo === 'formatacao').map((l) => l.centavos))
}

/**
 * R15: rateio da formatação. Por páginas usadas se todos os arquivos têm páginas; senão por palavras;
 * se todos os pesos são zero, igual. Cada parte é arredondada e o último arquivo fica com a diferença
 * inteira (sem o limite de R$ 1,00).
 */
function ratearFormatacao(
  total: Centavos,
  arquivos: readonly ArquivoParaValor[],
  palavras: readonly number[],
): Centavos[] {
  const paginas = arquivos.map((a) =>
    paginasUsadas({ paginas: a.paginas ?? null, selecaoPaginas: a.selecaoPaginas ?? '' }),
  )
  const porPaginas = paginas.every((p) => p > 0)
  let pesos = porPaginas ? paginas : [...palavras]
  let soma = somar(pesos)
  if (soma === 0) {
    pesos = arquivos.map(() => 1)
    soma = arquivos.length
  }
  const partes = pesos.map((peso) => {
    const x = total * peso
    if (!Number.isSafeInteger(x)) throw new Error(`resultado fora do limite seguro: ${x}`)
    return dividirArredondando(x, soma)
  })
  const ultimo = partes.length - 1
  partes[ultimo] = total - somar(partes.slice(0, ultimo))
  return partes
}

/**
 * R13 a R16: valor de cada arquivo (tradução + formatação). Devolve nulo quando não há tabela: destino
 * em cotação, preço vazio, lista vazia ou algum arquivo sem palavras informadas (zero é valor válido).
 */
export function valorPorArquivo(e: EntradaValorPorArquivo): ResultadoPorArquivo | null {
  if (e.externo || e.preco === null || e.arquivos.length === 0) return null
  if (e.arquivos.some((a) => a.palavras === null)) return null
  exigirNaoNegativo(e.preco, 'preço')
  exigirNaoNegativo(e.taxaPorArquivo, 'taxa por arquivo')
  exigirNaoNegativo(e.valorDoServico, 'valor do serviço')
  exigirNaoNegativo(e.valorDaFormatacao, 'valor da formatação')
  const palavras = e.arquivos.map((a) => a.palavras ?? 0)
  for (const p of palavras) exigirNaoNegativo(p, 'palavras do arquivo')
  const preco = e.preco

  // R13: quantidade × preço do primeiro destino + a taxa inteira em cada arquivo
  const traducao = palavras.map((p) => {
    const quantidade = e.unidade === 'lauda' ? centesimosDeLaudas(p) : p * 100
    return multiplicarQuantidade(quantidade, preco) + e.taxaPorArquivo
  })

  // R14: ajuste no último arquivo só quando a diferença é menor que R$ 1,00
  const diferenca = e.valorDoServico - somar(traducao)
  const ultimo = traducao.length - 1
  const ajustavel = diferenca !== 0 && Math.abs(diferenca) < LIMITE_DO_AJUSTE && traducao[ultimo] + diferenca >= 0
  if (ajustavel) traducao[ultimo] += diferenca

  const formatacao = ratearFormatacao(e.valorDaFormatacao, e.arquivos, palavras)
  const arquivos = e.arquivos.map((a, k) => ({
    nome: a.nome,
    moeda: e.moeda,
    palavras: palavras[k],
    traducao: traducao[k],
    formatacao: formatacao[k],
    total: traducao[k] + formatacao[k],
  }))
  return {
    moeda: e.moeda,
    arquivos,
    totalDoServico: somar(arquivos.map((a) => a.total)),
    diferencaDoServico: e.valorDoServico - somar(traducao),
    ajustado: ajustavel,
  }
}
