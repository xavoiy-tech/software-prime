import { describe, expect, it } from 'vitest'
import { item } from '@/testes/orcamento'
import { multiplicarPreco } from '../dinheiro'
import { laudas } from '../laudas'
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

const entrada = (resto: Partial<EntradaDeQuantidade> = {}): EntradaDeQuantidade => ({
  unidade: 'palavra',
  palavrasPrevistas: 0,
  quantidadeManual: null,
  paginasDosDocumentos: [],
  ...resto,
})

describe('centésimos de laudas (R2)', () => {
  it('1.234 palavras = 8,87 laudas = 887 centésimos', () => {
    expect(centesimosDeLaudas(1234)).toBe(887)
  })
  it('igual ao laudas() em valores de borda e em 1.000 valores seguidos', () => {
    for (const p of [0, 1, 99, 100, 1234, 10_000]) expect(centesimosDeLaudas(p)).toBe(Math.round(laudas(p) * 100))
    for (let p = 0; p < 1000; p++) expect(centesimosDeLaudas(p)).toBe(Math.round(laudas(p) * 100))
  })
  it('é sempre inteiro', () => {
    for (let p = 0; p < 1000; p++) expect(Number.isInteger(centesimosDeLaudas(p))).toBe(true)
  })
  it('palavras negativas ou inválidas dão erro', () => {
    expect(() => centesimosDeLaudas(-1)).toThrow()
    expect(() => centesimosDeLaudas(Number.NaN)).toThrow()
  })
})

describe('centésimos de minutos', () => {
  it('90 segundos = 1,50 minuto', () => expect(centesimosDeMinutos(90)).toBe(150))
  it('61 segundos = 1,02 minuto (arredonda a 2 casas)', () => expect(centesimosDeMinutos(61)).toBe(102))
  it('zero e recusa de negativo ou quebrado', () => {
    expect(centesimosDeMinutos(0)).toBe(0)
    expect(() => centesimosDeMinutos(-1)).toThrow()
    expect(() => centesimosDeMinutos(1.5)).toThrow()
  })
  it('número digitado com 2 casas vira centésimos sem erro de float', () => {
    expect(centesimosDeDecimal(12.45)).toBe(1245)
    expect(centesimosDeDecimal(1.15)).toBe(115)
    expect(() => centesimosDeDecimal(-1)).toThrow()
  })
})

describe('quantidade × preço (R2)', () => {
  it('1.234 palavras × R$ 0,0850 = R$ 104,89, igual a multiplicarPreco', () => {
    expect(multiplicarQuantidade(123_400, 850)).toBe(10_489)
    expect(multiplicarPreco(1234, 850)).toBe(10_489)
  })
  it('equivale a multiplicarPreco quando a quantidade é inteira', () => {
    for (const q of [0, 1, 7, 99, 1234, 50_000])
      for (const preco of [0, 850, 1234, 351_000, 99_999])
        expect(multiplicarQuantidade(q * 100, preco)).toBe(multiplicarPreco(q, preco))
  })
  it('8,87 laudas × R$ 35,10 = R$ 311,34', () => {
    expect(multiplicarQuantidade(887, 351_000)).toBe(31_134)
  })
  it('meio centavo arredonda para cima (1 palavra × R$ 0,085 = R$ 0,09)', () => {
    expect(multiplicarQuantidade(100, 850)).toBe(9)
  })
  it('quantidade enorme que estouraria o inteiro seguro dá erro, não resultado errado', () => {
    expect(() => multiplicarQuantidade(2 ** 50, 1_000_000)).toThrow()
  })
  it('negativo é recusado', () => {
    expect(() => multiplicarQuantidade(-1, 850)).toThrow()
    expect(() => multiplicarQuantidade(100, -850)).toThrow()
    expect(() => multiplicarQuantidade(1.5, 850)).toThrow()
  })
})

describe('quantidade da linha de serviço (R1)', () => {
  const simples = item('simples', 'en', ['pt'], { palavras: 1234 })

  it('palavra: as palavras do item', () => {
    expect(quantidadeDoServico(simples, entrada(), 0)).toBe(123_400)
  })
  it('palavra: soma as palavras previstas da prévia', () => {
    const it = item('simples', 'en', ['pt'], { palavras: 1000 })
    expect(quantidadeDoServico(it, entrada({ palavrasPrevistas: 234 }), 0)).toBe(123_400)
  })
  it('só previstas, sem palavras no item', () => {
    const it = item('simples', 'en', ['pt'], { palavras: null })
    expect(quantidadeDoServico(it, entrada({ palavrasPrevistas: 500 }), 0)).toBe(50_000)
  })
  it('sem palavras e sem previstas: usa a quantidade digitada, ou zero', () => {
    const it = item('simples', 'en', ['pt'], { palavras: null })
    expect(quantidadeDoServico(it, entrada(), 0)).toBe(0)
    expect(quantidadeDoServico(it, entrada({ quantidadeManual: 250 }), 0)).toBe(250)
  })
  it('lauda: laudas das palavras + previstas', () => {
    expect(quantidadeDoServico(simples, entrada({ unidade: 'lauda' }), 0)).toBe(887)
  })
  it('documento: quantidade de arquivos efetivos; sem arquivos vale a digitada', () => {
    expect(quantidadeDoServico(simples, entrada({ unidade: 'documento' }), 3)).toBe(300)
    expect(quantidadeDoServico(simples, entrada({ unidade: 'documento', quantidadeManual: 100 }), 0)).toBe(100)
  })
  it('página: soma das páginas listadas', () => {
    expect(quantidadeDoServico(simples, entrada({ unidade: 'pagina', paginasDosDocumentos: [2, 3, 5] }), 0)).toBe(1000)
    expect(quantidadeDoServico(simples, entrada({ unidade: 'pagina' }), 0)).toBe(0)
  })
  it('minuto: duração dos vídeos ÷ 60, só no serviço Vídeo', () => {
    const video = item('video', 'en', ['pt'], { videos: [{ duracaoSeg: 90 }, { duracaoSeg: 31 }] })
    expect(quantidadeDoServico(video, entrada({ unidade: 'minuto' }), 0)).toBe(202)
    expect(quantidadeDoServico(simples, entrada({ unidade: 'minuto', quantidadeManual: 700 }), 0)).toBe(700)
  })
  it('hora: usa a quantidade digitada', () => {
    expect(quantidadeDoServico(simples, entrada({ unidade: 'hora', quantidadeManual: 250 }), 0)).toBe(250)
  })
  it('entrada negativa dá erro', () => {
    expect(() => quantidadeDoServico(item('simples', 'en', ['pt'], { palavras: -1 }), entrada(), 0)).toThrow()
    expect(() => quantidadeDoServico(simples, entrada({ quantidadeManual: -5 }), 0)).toThrow()
    expect(() => quantidadeDoServico(simples, entrada({ palavrasPrevistas: -5 }), 0)).toThrow()
  })
  it('soma os segundos dos vídeos', () => {
    expect(segundosDosVideos(item('video', 'en', ['pt'], { videos: [{ duracaoSeg: 90 }, { duracaoSeg: null }] }))).toBe(
      90,
    )
  })
})

describe('arquivos efetivos, "mesmo arquivo" em cadeia (R3)', () => {
  it('item 2 e item 3 herdam os arquivos do item 1', () => {
    const itens = [
      item('simples', 'en', ['pt'], { quantidadeArquivos: 3 }),
      item('revisao', 'en', [], { mesmoArquivoAnterior: true }),
      item('simples', 'en', ['pt'], { mesmoArquivoAnterior: true }),
    ]
    expect(arquivosEfetivos(itens)).toEqual([3, 3, 3])
  })
  it('item com arquivos próprios não herda', () => {
    const itens = [
      item('simples', 'en', ['pt'], { quantidadeArquivos: 3 }),
      item('revisao', 'en', [], { mesmoArquivoAnterior: true, quantidadeArquivos: 5 }),
    ]
    expect(arquivosEfetivos(itens)).toEqual([3, 5])
  })
  it('primeiro item "mesmo arquivo" = 0', () => {
    expect(arquivosEfetivos([item('revisao', 'en', [], { mesmoArquivoAnterior: true })])).toEqual([0])
  })
  it('sem "mesmo arquivo" e sem arquivos = 0', () => {
    expect(
      arquivosEfetivos([item('simples', 'en', ['pt']), item('simples', 'en', ['pt'], { quantidadeArquivos: 2 })]),
    ).toEqual([0, 2])
  })
  it('o "+ idioma" de origem usa os arquivos do principal', () => {
    const principal = item('juramentada', 'en', ['pt'], { quantidadeArquivos: 4 })
    const filho = item('juramentada', 'es', ['pt'], { origemExtraDe: principal.id })
    expect(arquivosEfetivos([principal, filho])).toEqual([4, 4])
  })
  it('quantidade de arquivos negativa dá erro', () => {
    expect(() => arquivosEfetivos([item('simples', 'en', ['pt'], { quantidadeArquivos: -1 })])).toThrow()
  })
})
