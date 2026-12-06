import { describe, expect, it } from 'vitest'
import { descricoesDaPrevia, textoOrcamentoPrevio } from './previa'

const BASE = 'Orçamento prévio: elaborado com base em versão preliminar do documento'
const FIM = 'O valor será confirmado após o recebimento do documento final.'

describe('textoOrcamentoPrevio (R5)', () => {
  it('sem prévia = vazio', () => {
    expect(textoOrcamentoPrevio(null)).toBe('')
  })
  it('uma página prevista (singular)', () => {
    expect(textoOrcamentoPrevio({ paginasPrevistas: 1, descricoes: [] })).toBe(
      `${BASE}, considerando 1 página prevista. ${FIM}`,
    )
  })
  it('várias páginas previstas (plural)', () => {
    expect(textoOrcamentoPrevio({ paginasPrevistas: 12, descricoes: [] })).toBe(
      `${BASE}, considerando 12 páginas previstas. ${FIM}`,
    )
  })
  it('sem páginas e sem descrição = só a frase base', () => {
    expect(textoOrcamentoPrevio({ paginasPrevistas: null, descricoes: ['  ', ''] })).toBe(`${BASE}. ${FIM}`)
    expect(textoOrcamentoPrevio({ paginasPrevistas: 0, descricoes: [] })).toBe(`${BASE}. ${FIM}`)
  })
  it('só descrição = "as páginas previstas (…)"', () => {
    expect(textoOrcamentoPrevio({ paginasPrevistas: null, descricoes: ['Contrato social'] })).toBe(
      `${BASE}, considerando as páginas previstas (contrato social). ${FIM}`,
    )
  })
  it('páginas e descrições juntas; repetidas com maiúsculas diferentes aparecem uma vez', () => {
    expect(
      textoOrcamentoPrevio({
        paginasPrevistas: 30,
        descricoes: ['Contrato', ' contrato ', 'CONTRATO', 'Procuração'],
      }),
    ).toBe(`${BASE}, considerando 30 páginas previstas (contrato, procuração). ${FIM}`)
  })
})

describe('descricoesDaPrevia', () => {
  it('mantém a ordem da primeira aparição', () => {
    expect(descricoesDaPrevia(['B', 'a', 'b', 'A'])).toEqual(['b', 'a'])
  })
})
