/**
 * Quantidade da linha de serviço do orçamento (T-43, R1 a R3).
 * docs/04 "Cálculo de valores"; protótipo `autoQtd` l. 426, `palPrev` l. 417, `arqEf` l. 457,
 * `arqPrev` l. 465, `durSeg` l. 182.
 *
 * Quantidade é um inteiro em CENTÉSIMOS (1.234 palavras = 123400; 12,45 laudas = 1245) para
 * nunca usar `float` na conta do valor. Linha = quantidade (centésimos) × preço (escala 4) ÷ 10.000,
 * arredondada em centavos uma vez só (`dividirArredondando`, meio para cima). Com quantidade
 * inteira o resultado é o mesmo de `multiplicarPreco`.
 */

import { type Centavos, type Dezmilesimos, dividirArredondando } from '../dinheiro'
import { laudas } from '../laudas'
import { ehOrigemExtra, type ItemOrcamento, usaArquivosDoAnterior } from './item'
import type { Unidade } from './precoSugerido'

/** Quantidade em centésimos: 1.234 palavras = 123400; 8,87 laudas = 887. */
export type Centesimos = number

function exigirNaoNegativo(x: number, nome: string): void {
  if (!Number.isSafeInteger(x)) throw new Error(`${nome} precisa ser inteiro: ${x}`)
  if (x < 0) throw new Error(`${nome} não pode ser negativo: ${x}`)
}

/**
 * Quantidade (centésimos) × preço unitário (escala 4) → centavos, arredondando só no fim.
 * 123400 × 850 (R$ 0,0850) → 10489 (R$ 104,89). Entrada negativa ou conta fora do inteiro
 * seguro lança erro (nunca devolve um resultado errado).
 */
export function multiplicarQuantidade(quantidade: Centesimos, preco: Dezmilesimos): Centavos {
  exigirNaoNegativo(quantidade, 'quantidade')
  exigirNaoNegativo(preco, 'preço')
  const produto = quantidade * preco
  if (!Number.isSafeInteger(produto)) throw new Error(`resultado fora do limite seguro: ${produto}`)
  return dividirArredondando(produto, 10_000)
}

/** Laudas das palavras (`laudas.ts`, a regra única) em centésimos: 1.234 palavras → 887. */
export function centesimosDeLaudas(palavras: number): Centesimos {
  if (!Number.isFinite(palavras) || palavras < 0) throw new Error(`palavras inválidas: ${palavras}`)
  return Math.round(laudas(palavras) * 100)
}

/** Duração em segundos → minutos com 2 casas, em centésimos (`Math.round(seg/60*100)` do protótipo). */
export function centesimosDeMinutos(segundos: number): Centesimos {
  exigirNaoNegativo(segundos, 'segundos')
  return dividirArredondando(segundos * 100, 60)
}

/** Número digitado com até 2 casas (ex.: 12,45 minutos) → centésimos (1245). Só para entrada de quantidade. */
export function centesimosDeDecimal(x: number): Centesimos {
  if (!Number.isFinite(x) || x < 0) throw new Error(`quantidade inválida: ${x}`)
  return Math.round(x * 100)
}

/** O que a quantidade lê além do próprio item (a tela guarda no item do orçamento). */
export interface EntradaDeQuantidade {
  /** Unidade de cobrança do serviço. */
  unidade: Unidade
  /** Palavras das páginas previstas da prévia (`palPrev`); entram no valor. */
  palavrasPrevistas: number
  /** Quantidade digitada, em centésimos; vale quando não há automática (ex.: horas). */
  quantidadeManual: Centesimos | null
  /** Páginas de cada documento (unidade página). */
  paginasDosDocumentos: readonly number[]
}

/** Soma dos segundos dos vídeos do item (`durSeg`). */
export function segundosDosVideos(item: Pick<ItemOrcamento, 'videos'>): number {
  let total = 0
  for (const v of item.videos) {
    const s = v.duracaoSeg ?? 0
    exigirNaoNegativo(s, 'duração do vídeo')
    total += s
  }
  return total
}

/**
 * R1 (`autoQtd` l. 426): quantidade da linha de serviço, em centésimos.
 * Palavra = palavras + previstas (nula se não há nenhuma); lauda = laudas dessa soma; documento =
 * arquivos efetivos; página = soma das páginas dos documentos; minuto = duração dos vídeos (só no
 * serviço Vídeo). Sem automática vale a digitada; sem nada, zero.
 */
export function quantidadeDoServico(
  item: Pick<ItemOrcamento, 'servico' | 'palavras' | 'videos'>,
  entrada: EntradaDeQuantidade,
  arquivos: number,
): Centesimos {
  const { palavrasPrevistas: previstas } = entrada
  exigirNaoNegativo(previstas, 'palavras previstas')
  if (item.palavras !== null) exigirNaoNegativo(item.palavras, 'palavras')
  if (entrada.quantidadeManual !== null) exigirNaoNegativo(entrada.quantidadeManual, 'quantidade digitada')
  const palavras = item.palavras === null && previstas === 0 ? null : (item.palavras ?? 0) + previstas
  let automatica: Centesimos | null = null
  switch (entrada.unidade) {
    case 'palavra':
      automatica = palavras === null ? null : palavras * 100
      break
    case 'lauda':
      automatica = palavras === null ? null : centesimosDeLaudas(palavras)
      break
    case 'documento':
      automatica = arquivos > 0 ? arquivos * 100 : null
      break
    case 'pagina': {
      for (const p of entrada.paginasDosDocumentos) exigirNaoNegativo(p, 'páginas')
      automatica = entrada.paginasDosDocumentos.length
        ? entrada.paginasDosDocumentos.reduce((a, b) => a + b, 0) * 100
        : null
      break
    }
    case 'minuto':
      automatica = item.servico === 'video' ? centesimosDeMinutos(segundosDosVideos(item)) : null
      break
    default:
      automatica = null
  }
  return automatica ?? entrada.quantidadeManual ?? 0
}

/**
 * R3 (`arqEf` l. 457, `arqPrev` l. 465): arquivos efetivos de cada item. Os do próprio item; ou,
 * se está vazio e usa os arquivos do bloco anterior ("mesmo arquivo", em cadeia), os do anterior;
 * ou 0. O item "+ idioma" de origem usa os do item principal. `itens` já com a herança aplicada.
 */
export function arquivosEfetivos(itens: readonly ItemOrcamento[]): number[] {
  const saida: number[] = []
  itens.forEach((it, n) => {
    if (ehOrigemExtra(itens, n)) {
      const i = itens.findIndex((x) => x.id === it.origemExtraDe)
      const principal = i >= 0 && i < n ? i : n - 1
      saida.push(saida[principal] ?? 0)
      return
    }
    if (it.quantidadeArquivos !== null) {
      exigirNaoNegativo(it.quantidadeArquivos, 'quantidade de arquivos')
      saida.push(it.quantidadeArquivos)
      return
    }
    saida.push(usaArquivosDoAnterior(itens, n) ? (saida[n - 1] ?? 0) : 0)
  })
  return saida
}
