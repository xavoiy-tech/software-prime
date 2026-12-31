import { describe, expect, it } from 'vitest'
import { contexto, itemCompleto, orcamento } from '@/testes/orcamento'
import { avisoDoQueFalta, type EntradaDoBotaoWord, estadoDoBotaoWord, saidasDoOrcamento } from './botaoWord'
import { statusDoOrcamento } from './status'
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

describe('orçamento no formato antigo (T-196)', () => {
  const antigo = (resto: Partial<OrcamentoParaValidar> = {}) => {
    const principal = itemCompleto('simples', 'en', ['pt'])
    const outro = itemCompleto('simples', 'es', ['pt'], { origemExtraDe: principal.id })
    return orcamento([principal, outro, itemCompleto('certificada', 'en', ['pt'])], {
      comOpcoes: true,
      opcoesPorServico: true,
      ...resto,
    })
  }
  it('sem e-mail, Word, PDF nem "Enviado", com a explicação', () => {
    const e = entrada(antigo())
    expect(saidasDoOrcamento(e)).toEqual({ word: false, pdf: false, email: false })
    expect(statusDoOrcamento(e.orcamento, e.contexto)).toBe('A completar')
    expect(avisoDoQueFalta(e, true)?.texto).toContain('Falta: clicar em "Editar orçamento", conferir o valor')
    expect(statusDoOrcamento({ ...e.orcamento, opcoesPorServico: false }, e.contexto)).toBe('Pronto para envio')
  })
  it('já enviado ou arquivado: os documentos não saem e a tela explica; o status não muda', () => {
    for (const marco of [{ enviadoEm: '2026-12-01' }, { arquivadoEm: '2026-12-01' }]) {
      const e = entrada(antigo(marco))
      expect(saidasDoOrcamento(e)).toEqual({ word: false, pdf: false, email: false })
      expect(avisoDoQueFalta(e, true)?.texto).toContain('Para gerar e-mail, Word e PDF, falta: clicar em')
      expect(avisoDoQueFalta(entrada(orcamento(completo().itens, marco)), true)).toBeNull()
    }
    const enviado = entrada(antigo({ enviadoEm: '2026-12-01' }))
    expect(statusDoOrcamento(enviado.orcamento, enviado.contexto)).toBe('Aguardando aprovação')
  })
  it('já aprovado (com job): nada a avisar', () => {
    const e = entrada(antigo({ temJob: true, enviadoEm: '2026-12-01' }), { temJob: true })
    expect(avisoDoQueFalta(e, true)).toBeNull()
    expect(statusDoOrcamento(e.orcamento, e.contexto)).toBe('Aprovado')
  })
})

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

describe('saidasDoOrcamento (T-136)', () => {
  const todas = { word: true, pdf: true, email: true }
  const nenhuma = { word: false, pdf: false, email: false }
  const prazoVazio = { tipo: null, data: null, dataCliente: null }

  it('orçamento completo, mesmo ainda não salvo: as três saídas aparecem para coordenação e comercial', () => {
    expect(saidasDoOrcamento(entrada(completo()))).toEqual(todas)
    expect(saidasDoOrcamento(entrada(completo(), { perfil: 'coordenacao' }))).toEqual(todas)
  })

  it('financeiro, executor e sem login: nenhuma', () => {
    for (const perfil of ['financeiro', 'executor', null] as const)
      expect(saidasDoOrcamento(entrada(completo(), { perfil }))).toEqual(nenhuma)
  })

  it('faltando um campo obrigatório: nenhuma; preenchido de novo, voltam', () => {
    const itens = completo().itens
    const semCliente = orcamento(itens, { cliente: { id: null, nome: '', tipo: null } })
    expect(saidasDoOrcamento(entrada(semCliente))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(itens, { consultorId: null })))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(itens, { solicitante: '' })))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento([])))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(itens, { prazo: prazoVazio })))).toEqual(nenhuma)
    const semTipo = { tipo: null, data: '2026-12-10', dataCliente: null }
    expect(saidasDoOrcamento(entrada(orcamento(itens, { prazo: semTipo })))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(itens, { condicaoPagamento: null })))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(itens)))).toEqual(todas)
  })

  it('valor zerado: nenhuma', () => {
    expect(saidasDoOrcamento(entrada(completo(), {}, { subtotais: [0] }))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(completo(), {}, { total: 0, totalCalculado: 0 }))).toEqual(nenhuma)
  })

  it('só Interpretação dispensa o prazo', () => {
    const evento = [{ data: '2026-12-07', inicio: '09:00', fim: '17:00' }]
    const destinos = [
      {
        idioma: 'pt',
        preco: null,
        unidade: null,
        cotacao: { fornecedor: 'f1', fornecedorValor: 10000, estimada: false },
      },
    ] as never
    const item = itemCompleto('interpretacao', 'en', ['pt'], { eventos: evento, destinos })
    const interpretacao = orcamento([item], { prazo: prazoVazio })
    expect(saidasDoOrcamento(entrada(interpretacao))).toEqual(todas)
  })

  it('empresa sem forma de pagamento: Word e PDF só no modelo da coordenação; o e-mail não depende dela', () => {
    const semForma = orcamento(completo().itens, { formaPagamento: null })
    expect(saidasDoOrcamento(entrada(semForma))).toEqual({ word: false, pdf: false, email: true })
    expect(saidasDoOrcamento(entrada(semForma, { modelo: 'coordenacao' }))).toEqual(todas)
    const pf = orcamento(completo().itens, { formaPagamento: null, cliente: { id: 'c2', nome: 'João', tipo: 'pf' } })
    expect(saidasDoOrcamento(entrada(pf))).toEqual(todas)
  })

  it('aprovado (com job): nenhuma; arquivado e enviado: as três', () => {
    expect(saidasDoOrcamento(entrada(completo(), { temJob: true }))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(completo().itens, { temJob: true })))).toEqual(nenhuma)
    expect(saidasDoOrcamento(entrada(orcamento(completo().itens, { arquivadoEm: '2026-12-01' })))).toEqual(todas)
    expect(saidasDoOrcamento(entrada(orcamento(completo().itens, { enviadoEm: '2026-12-01' })))).toEqual(todas)
  })

  it('aguardando o fornecedor: nenhuma', () => {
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
    expect(saidasDoOrcamento(entrada(orcamento([cotacao])))).toEqual(nenhuma)
  })
})

describe('linha "Falta: ..." (T-193)', () => {
  const semForma = () => orcamento(completo().itens, { formaPagamento: null })

  it('o que impede o "Pronto para envio" aparece para qualquer perfil', () => {
    const orc = orcamento(completo().itens, { condicaoPagamento: null })
    for (const perfil of ['comercial', 'financeiro'] as const)
      expect(avisoDoQueFalta(entrada(orc, { perfil }), true)).toEqual({
        texto: 'Falta: Valores: escolha a condição de pagamento',
        campo: { nome: 'condicaoPagamento' },
      })
  })

  it('pronto, mas sem a forma de pagamento no modelo padrão: diz o que falta para Word e PDF', () => {
    expect(avisoDoQueFalta(entrada(semForma()), true)).toEqual({
      texto: 'Para gerar Word e PDF, falta: Valores: selecione a forma de pagamento deste cliente',
      campo: { nome: 'formaPagamento' },
    })
  })

  it('nada a dizer: completo, modelo da coordenação, sem Word e PDF na tela, financeiro e enviado', () => {
    expect(avisoDoQueFalta(entrada(completo()), true)).toBeNull()
    expect(avisoDoQueFalta(entrada(semForma(), { modelo: 'coordenacao' }), true)).toBeNull()
    expect(avisoDoQueFalta(entrada(semForma()), false)).toBeNull()
    expect(avisoDoQueFalta(entrada(semForma(), { perfil: 'financeiro' }), true)).toBeNull()
    expect(avisoDoQueFalta(entrada(orcamento(semForma().itens, { enviadoEm: '2026-12-01' })), true)).toBeNull()
  })
})
