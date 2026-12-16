import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import type { ItemOrcamento } from './item'
import { corrigirVersaoDupla, dividirVersaoDupla, fazerDireto, precisaDividir } from './versaoDupla'

const cat = catalogoDeTeste()
const ids = () => {
  let n = 0
  return () => `id-${++n}`
}
const cot = (v: number | null) => ({ fornecedorValor: v, estimada: false })

describe('dividir (R12, R15)', () => {
  it('JA → EN vira etapa 1 (JA → PT) e etapa 2 (PT → EN), mesmo grupo, cotações limpas', () => {
    const original = item('simples', 'ja', ['en'], {
      nomesArquivos: ['a.docx'],
      destinos: [
        {
          idioma: 'en',
          preco: 50,
          precoVideo: null,
          precoLegendaMinuto: null,
          sujeitoAoMinimo: false,
          cotacao: cot(900),
        },
      ],
    })
    const { itens, mudou } = dividirVersaoDupla([original], cat, ids())
    expect(mudou).toBe(true)
    const [a, b] = itens
    expect(a.dupla).toEqual({ grupo: 'id-1', etapa: 1 })
    expect(b.dupla).toEqual({ grupo: 'id-1', etapa: 2 })
    expect(b.id).toBe('id-2')
    expect(a.idiomaOrigem).toBe('ja')
    expect(a.destinos).toEqual([
      { idioma: 'pt', preco: null, precoVideo: null, precoLegendaMinuto: null, sujeitoAoMinimo: false, cotacao: null },
    ])
    expect(b.idiomaOrigem).toBe('pt')
    expect(b.destinos.map((d) => d.idioma)).toEqual(['en'])
    expect(b.destinos[0].cotacao).toBeNull()
    expect(b.nomesArquivos).toEqual([])
    expect(a.nomesArquivos).toEqual(['a.docx'])
    expect(original.dupla).toBeNull()
  })
  it('EN → ES e FR → EN não dividem (contradição #5)', () => {
    expect(precisaDividir(item('simples', 'en', ['es']), cat)).toBe(false)
    expect(precisaDividir(item('juramentada', 'fr', ['en']), cat)).toBe(false)
  })
  it('IT → EN divide (italiano não interno)', () => {
    expect(precisaDividir(item('simples', 'it', ['en']), cat)).toBe(true)
  })
  it('item "direto" não divide', () => {
    expect(precisaDividir(item('simples', 'ja', ['en'], { duplaDireta: true }), cat)).toBe(false)
  })
  it('Revisão e Vídeo não dividem', () => {
    expect(precisaDividir(item('revisao', 'ja', ['en']), cat)).toBe(false)
    expect(precisaDividir(item('video', 'ja', ['en']), cat)).toBe(false)
  })
  it('com português no par não divide', () => {
    expect(precisaDividir(item('simples', 'ja', ['en', 'pt']), cat)).toBe(false)
    expect(precisaDividir(item('simples', 'pt', ['ja']), cat)).toBe(false)
  })
  it('nada a dividir devolve mudou = false', () => {
    expect(dividirVersaoDupla([item('simples', 'en', ['pt'])], cat, ids()).mudou).toBe(false)
  })
})

describe('corrigir (R13)', () => {
  const grupo = (): ItemOrcamento[] => [
    item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }),
    item('simples', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }),
  ]
  it('grupo correto fica como está', () => {
    const r = corrigirVersaoDupla(grupo())
    expect(r.map((x) => x.dupla?.etapa)).toEqual([1, 2])
  })
  it('trocar o destino da etapa 1 para inglês desfaz', () => {
    const [a, b] = grupo()
    const r = corrigirVersaoDupla([{ ...a, destinos: [{ ...a.destinos[0], idioma: 'en' }] }, b])
    expect(r).toHaveLength(1)
    expect(r[0].dupla).toBeNull()
    expect(r[0].duplaDireta).toBe(false)
  })
  it('destinos da etapa 2 todos português desfaz', () => {
    const [a, b] = grupo()
    const r = corrigirVersaoDupla([a, { ...b, destinos: [{ ...b.destinos[0], idioma: 'pt' }] }])
    expect(r).toHaveLength(1)
    expect(r[0].id).toBe(a.id)
    expect(r[0].dupla).toBeNull()
    expect(r[0].duplaDireta).toBe(false)
  })
  it('etapa 2 sem destino escolhido fica', () => {
    const [a, b] = grupo()
    expect(corrigirVersaoDupla([a, { ...b, destinos: [{ ...b.destinos[0], idioma: null }] }])).toHaveLength(2)
  })
  it('grupo órfão vira "direto"', () => {
    const [a] = grupo()
    const r = corrigirVersaoDupla([a])
    expect(r[0].dupla).toBeNull()
    expect(r[0].duplaDireta).toBe(true)
  })
})

describe('fazer direto (R14)', () => {
  it('junta destinos e cotações da etapa 2 na etapa 1 e remove a etapa 2', () => {
    const a = item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 } })
    const b = item('simples', 'pt', ['en', 'es'], { dupla: { grupo: 'g', etapa: 2 } })
    b.destinos[0] = { ...b.destinos[0], cotacao: cot(300) }
    const outro = item('revisao', 'en')
    const r = fazerDireto([a, b, outro], 0)
    expect(r).toHaveLength(2)
    expect(r[0].id).toBe(a.id)
    expect(r[0].idiomaOrigem).toBe('ja')
    expect(r[0].destinos.map((d) => d.idioma)).toEqual(['en', 'es'])
    expect(r[0].destinos[0].cotacao).toEqual(cot(300))
    expect(r[0].dupla).toBeNull()
    expect(r[0].duplaDireta).toBe(true)
    expect(r[1].id).toBe(outro.id)
  })
  it('na etapa 2 ou sem par não faz nada', () => {
    const a = item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 } })
    const b = item('simples', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } })
    expect(fazerDireto([a, b], 1)).toEqual([a, b])
    expect(fazerDireto([a], 0)).toEqual([a])
  })
})
