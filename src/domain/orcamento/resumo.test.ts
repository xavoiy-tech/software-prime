import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import { EXTRAS_VAZIOS } from './item'
import { resumoDoOrcamento } from './resumo'

const cat = catalogoDeTeste()

describe('resumo para a lista (R36)', () => {
  it('versão dupla aparece uma vez, "via português"', () => {
    const itens = [
      item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, palavras: 1000 }),
      item('simples', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 }, palavras: 1000 }),
    ]
    const r = resumoDoOrcamento(itens, false, cat)
    expect(r.servico).toBe('Versão dupla Simples (via português)')
    expect(r.de).toBe('Japonês/Português')
    expect(r.para).toBe('Português/Inglês')
    expect(r.palavras).toBe(2000)
  })
  it('legendagem acrescenta " com legendagem"; serviços unidos por " + "', () => {
    const itens = [item('video', 'en', ['pt'], { legenda: true }), item('revisao', 'pt')]
    expect(resumoDoOrcamento(itens, false, cat).servico).toBe('Tradução de Áudio/Vídeo com legendagem + Revisão')
  })
  it('com opções o serviço vem unido por " ou "', () => {
    const itens = [item('simples', 'en', ['pt']), item('juramentada', 'en', ['pt'])]
    expect(resumoDoOrcamento(itens, true, cat).servico).toBe('Tradução Simples ou Tradução Juramentada')
  })
  it('com opções, os serviços da mesma opção vêm com " + " e a versão dupla uma vez (T-196)', () => {
    const principal = item('simples', 'en', ['pt'])
    const itens = [
      item('juramentada', 'it', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }),
      item('juramentada', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }),
      principal,
      item('simples', 'es', ['pt'], { origemExtraDe: principal.id }),
    ]
    expect(resumoDoOrcamento(itens, true, cat).servico).toBe(
      'Versão dupla Juramentada (via português) ou Tradução Simples + Tradução Simples',
    )
    expect(resumoDoOrcamento(itens, true, cat, true).servico).toBe(
      'Versão dupla Juramentada (via português) ou Tradução Simples ou Tradução Simples',
    )
  })
  it('idiomas sem repetição; palavras e arquivos somados', () => {
    const itens = [
      item('simples', 'en', ['pt', 'es'], { palavras: 100, quantidadeArquivos: 2 }),
      item('juramentada', 'en', ['pt'], { palavras: 50, quantidadeArquivos: null }),
    ]
    const r = resumoDoOrcamento(itens, false, cat)
    expect(r.de).toBe('Inglês')
    expect(r.para).toBe('Português/Espanhol')
    expect(r.palavras).toBe(150)
    expect(r.arquivos).toBe(2)
  })
  it('só Revisão: o "para" é o próprio idioma', () => {
    expect(resumoDoOrcamento([item('revisao', 'en')], false, cat).para).toBe('Inglês')
  })
  it('primeira formatação diferente de "Não aplicável" e entrega da primeira juramentada', () => {
    const itens = [
      item('simples', 'en', ['pt'], { formatacao: 'nao_aplicavel' }),
      item('certificada', 'en', ['pt'], { formatacao: 'editoracao' }),
      item('juramentada', 'en', ['pt'], {
        entrega: 'fisico',
        extras: { ...EXTRAS_VAZIOS, apostila: { valorUnitario: null } },
      }),
    ]
    const r = resumoDoOrcamento(itens, false, cat)
    expect(r.formatacao).toBe('Editoração')
    expect(r.entrega).toBe('Físico+Apostilamento')
  })
  it('sem nada: valores vazios', () => {
    const r = resumoDoOrcamento([item('simples')], false, cat)
    expect(r).toEqual({
      servico: 'Tradução Simples',
      de: '',
      para: '',
      palavras: null,
      arquivos: null,
      formatacao: 'Não aplicável',
      entrega: null,
    })
  })
})
