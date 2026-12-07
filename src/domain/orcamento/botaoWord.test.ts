import { describe, expect, it } from 'vitest'
import { contexto, itemCompleto, orcamento } from '@/testes/orcamento'
import { type EntradaDoBotaoWord, estadoDoBotaoWord } from './botaoWord'
import type { OrcamentoParaValidar } from './validacao'

function entrada(orc: OrcamentoParaValidar, resto: Partial<EntradaDoBotaoWord> = {}, valores = {}): EntradaDoBotaoWord {
  return {
    perfil: 'comercial',
    temJob: false,
    orcamento: orc,
    contexto: contexto(orc, valores),
    modelo: 'padrao',
    ...resto,
  }
}

const completo = () => orcamento([itemCompleto('simples', 'en', ['pt'])])

describe('estadoDoBotaoWord (R14)', () => {
  it('orçamento completo, de coordenação ou comercial: pode gerar', () => {
    expect(estadoDoBotaoWord(entrada(completo()))).toEqual({ tipo: 'pode-gerar' })
    expect(estadoDoBotaoWord(entrada(completo(), { perfil: 'coordenacao' }))).toEqual({ tipo: 'pode-gerar' })
  })

  it('financeiro, executor e sem login: oculto', () => {
    for (const perfil of ['financeiro', 'executor', null] as const)
      expect(estadoDoBotaoWord(entrada(completo(), { perfil }))).toEqual({ tipo: 'oculto' })
  })

  it('aprovado (com job): oculto; arquivado e enviado: visível', () => {
    expect(estadoDoBotaoWord(entrada(completo(), { temJob: true }))).toEqual({ tipo: 'oculto' })
    expect(estadoDoBotaoWord(entrada(orcamento(completo().itens, { temJob: true })))).toEqual({ tipo: 'oculto' })
    expect(estadoDoBotaoWord(entrada(orcamento(completo().itens, { arquivadoEm: '2026-12-01' })))).toEqual({
      tipo: 'pode-gerar',
    })
    expect(estadoDoBotaoWord(entrada(orcamento(completo().itens, { enviadoEm: '2026-12-01' })))).toEqual({
      tipo: 'pode-gerar',
    })
  })

  it('incompleto (sem consultor): oculto', () => {
    expect(estadoDoBotaoWord(entrada(orcamento(completo().itens, { consultorId: null })))).toEqual({ tipo: 'oculto' })
  })

  it('aguardando o fornecedor: oculto', () => {
    const cotacao = itemCompleto('simples', 'ja', ['pt'], {
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          unidade: null,
          cotacao: { fornecedor: 'f1', fornecedorValor: null, estimada: false },
        } as never,
      ],
    })
    expect(estadoDoBotaoWord(entrada(orcamento([cotacao])))).toEqual({ tipo: 'oculto' })
  })

  it('valor zero: mostra o que falta', () => {
    const orc = completo()
    expect(estadoDoBotaoWord(entrada(orc, {}, { subtotais: [0] }))).toMatchObject({
      tipo: 'falta',
      falta: { mensagem: expect.stringContaining('sem valor') },
    })
    expect(estadoDoBotaoWord(entrada(orc, {}, { total: 0, totalCalculado: 0 }))).toMatchObject({
      tipo: 'falta',
      falta: { mensagem: 'Valores: o valor total está zerado' },
    })
  })

  it('empresa sem forma de pagamento: falta no modelo padrão; pode gerar no da coordenação e para pessoa física', () => {
    const semForma = orcamento(completo().itens, { formaPagamento: null })
    expect(estadoDoBotaoWord(entrada(semForma))).toMatchObject({
      tipo: 'falta',
      falta: { campo: { nome: 'formaPagamento' } },
    })
    expect(estadoDoBotaoWord(entrada(semForma, { modelo: 'coordenacao' }))).toEqual({ tipo: 'pode-gerar' })
    const pf = orcamento(completo().itens, { formaPagamento: null, cliente: { id: 'c2', nome: 'João', tipo: 'pf' } })
    expect(estadoDoBotaoWord(entrada(pf))).toEqual({ tipo: 'pode-gerar' })
  })
})
