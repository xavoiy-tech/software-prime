import { describe, expect, it } from 'vitest'
import { item } from '@/testes/orcamento'
import {
  aplicarSugestao,
  type PrecoDoCliente,
  precoSugerido,
  precoSugeridoFormatacao,
  servicoDoPreco,
} from './precoSugerido'

const linha = (p: Partial<PrecoDoCliente>): PrecoDoCliente => ({
  servico: 'simples',
  direcao: 'traducao',
  idiomaOrigem: null,
  idiomaDestino: null,
  unidade: 'palavra',
  valor: 2500,
  moeda: 'BRL',
  ativo: true,
  ...p,
})

describe('serviço da tabela (R19)', () => {
  it('Certificada e Vídeo usam simples; Transcrição, Interpretação e Apostilamento nenhum', () => {
    expect(servicoDoPreco('certificada')).toBe('simples')
    expect(servicoDoPreco('video')).toBe('simples')
    expect(servicoDoPreco('revisao')).toBe('revisao')
    expect(servicoDoPreco('juramentada')).toBe('juramentada')
    expect(servicoDoPreco('transcricao')).toBeNull()
    expect(servicoDoPreco('interpretacao')).toBeNull()
    expect(servicoDoPreco('apostilamento')).toBeNull()
  })
})

describe('preço sugerido (R19, R20, R23)', () => {
  const tabela = [
    linha({ direcao: 'traducao', valor: 2500 }),
    linha({ servico: 'juramentada', direcao: 'versao', valor: 9000, unidade: 'lauda' }),
    linha({ servico: 'juramentada', direcao: 'traducao', valor: 8000, unidade: 'lauda' }),
    linha({ servico: 'revisao', direcao: null, valor: 1200 }),
  ]
  it('versão sem preço de versão usa o de tradução', () => {
    expect(precoSugerido(item('simples', 'pt', ['en']), tabela, 'BRL')).toEqual({ valor: 2500, unidade: 'palavra' })
  })
  it('juramentada respeita a direção', () => {
    expect(precoSugerido(item('juramentada', 'pt', ['en']), tabela, 'BRL')?.valor).toBe(9000)
    expect(precoSugerido(item('juramentada', 'en', ['pt']), tabela, 'BRL')).toEqual({ valor: 8000, unidade: 'lauda' })
  })
  it('Certificada usa o preço da simples', () => {
    expect(precoSugerido(item('certificada', 'en', ['pt']), tabela, 'BRL')?.valor).toBe(2500)
  })
  it('Revisão usa o preço de revisão', () => {
    expect(precoSugerido(item('revisao', 'en'), tabela, 'BRL')?.valor).toBe(1200)
  })
  it('Transcrição não tem sugestão', () => {
    expect(precoSugerido(item('transcricao', 'en'), tabela, 'BRL')).toBeNull()
  })
  it('preço por par prevalece sobre o geral, por alvo', () => {
    const t = [...tabela, linha({ idiomaOrigem: 'en', idiomaDestino: 'es', valor: 3100 })]
    const it = item('simples', 'en', ['pt', 'es'])
    expect(precoSugerido(it, t, 'BRL', 0)?.valor).toBe(2500)
    expect(precoSugerido(it, t, 'BRL', 1)?.valor).toBe(3100)
  })
  it('linha inativa ou sem valor não conta', () => {
    const t = [linha({ valor: null }), linha({ direcao: 'versao', valor: 4000, ativo: false })]
    expect(precoSugerido(item('simples', 'en', ['pt']), t, 'BRL')).toBeNull()
  })
  it('cliente em R$ e orçamento em US$ = sem sugestão', () => {
    expect(precoSugerido(item('simples', 'en', ['pt']), tabela, 'USD')).toBeNull()
  })
  it('preço zero é sugestão válida', () => {
    expect(precoSugerido(item('simples', 'en', ['pt']), [linha({ valor: 0 })], 'BRL')).toEqual({
      valor: 0,
      unidade: 'palavra',
    })
  })
})

describe('preço da formatação (R21)', () => {
  const t = [
    linha({ servico: 'diagramacao_pagina', direcao: null, unidade: 'pagina', valor: 1500 }),
    linha({ servico: 'imagem', direcao: null, unidade: 'imagem', valor: 800 }),
  ]
  it('Diagramação e Editoração = por página; Imagens diagramadas = por imagem', () => {
    expect(precoSugeridoFormatacao({ servico: 'simples', formatacao: 'diagramacao' }, t, 'BRL')?.valor).toBe(1500)
    expect(precoSugeridoFormatacao({ servico: 'simples', formatacao: 'editoracao' }, t, 'BRL')?.valor).toBe(1500)
    expect(precoSugeridoFormatacao({ servico: 'certificada', formatacao: 'imagens_diagramadas' }, t, 'BRL')).toEqual({
      valor: 800,
      unidade: 'imagem',
    })
  })
  it('texto corrido, juramentada ou outra moeda: sem sugestão', () => {
    expect(precoSugeridoFormatacao({ servico: 'simples', formatacao: 'texto_corrido' }, t, 'BRL')).toBeNull()
    expect(precoSugeridoFormatacao({ servico: 'juramentada', formatacao: 'diagramacao' }, t, 'BRL')).toBeNull()
    expect(precoSugeridoFormatacao({ servico: 'simples', formatacao: 'diagramacao' }, t, 'USD')).toBeNull()
  })
})

describe('aplicar a sugestão (R22)', () => {
  it('preço vazio recebe a sugestão', () => {
    expect(aplicarSugestao(null, null, 2500)).toEqual({ preco: 2500, sugestao: 2500 })
  })
  it('preço igual à sugestão anterior é trocado', () => {
    expect(aplicarSugestao(2500, 2500, 3000)).toEqual({ preco: 3000, sugestao: 3000 })
  })
  it('preço alterado à mão não é trocado', () => {
    expect(aplicarSugestao(2800, 2500, 3000)).toEqual({ preco: 2800, sugestao: 2500 })
  })
  it('sem sugestão nova nada muda', () => {
    expect(aplicarSugestao(2500, 2500, null)).toEqual({ preco: 2500, sugestao: 2500 })
  })
})
