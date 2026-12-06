import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, contexto, itemCompleto, orcamento } from '@/testes/orcamento'
import { EXTRAS_VAZIOS, type ItemOrcamento } from './item'
import {
  acoesDaLista,
  aguardaFornecedor,
  diasSemResposta,
  podeMarcarEnviado,
  type StatusCalculado,
  statusDoOrcamento,
  temCotacaoEstimada,
} from './status'
import type { OrcamentoParaValidar } from './validacao'

const cat = catalogoDeTeste()
const status = (o: OrcamentoParaValidar, ajuste: Parameters<typeof contexto>[1] = {}) =>
  statusDoOrcamento(o, contexto(o, ajuste))
const pronto = () => orcamento([itemCompleto('simples', 'en', ['pt'])])
const comCotacao = (fornecedorValor: number | null, estimada = false): ItemOrcamento => {
  const it = itemCompleto('simples', 'en', ['ja'])
  it.destinos[0].cotacao = { fornecedorValor, estimada }
  return it
}
const jurFisico = (valor: number | null) =>
  itemCompleto('juramentada', 'en', ['pt'], {
    entrega: 'fisico',
    extras: { ...EXTRAS_VAZIOS, envio: { meio: 'correios', valor } },
  })

describe('aguardando fornecedor (R10)', () => {
  it('cotação sem valor do fornecedor', () => {
    expect(aguardaFornecedor([comCotacao(null)], cat)).toBe(true)
    expect(aguardaFornecedor([comCotacao(500)], cat)).toBe(false)
  })
  it('juramentada com envio sem o valor do envio', () => {
    expect(aguardaFornecedor([jurFisico(null)], cat)).toBe(true)
    expect(aguardaFornecedor([jurFisico(2500)], cat)).toBe(false)
  })
  it('sem cotação e sem envio não aguarda', () => {
    expect(aguardaFornecedor([itemCompleto('simples', 'en', ['pt'])], cat)).toBe(false)
  })
})

describe('status (R29–R32)', () => {
  it('completo e sem bloqueio = Pronto para envio', () => {
    expect(status(pronto())).toBe('Pronto para envio')
  })
  it('sem condição de pagamento = A completar (lista e formulário iguais)', () => {
    expect(status({ ...pronto(), condicaoPagamento: null })).toBe('A completar')
  })
  it('total zero = A completar', () => {
    expect(status(pronto(), { total: 0 })).toBe('A completar')
  })
  it('incompleto (sem consultor ou com falta no item) = A completar', () => {
    expect(status({ ...pronto(), consultorId: null })).toBe('A completar')
    expect(status(orcamento([itemCompleto('simples', 'en', ['pt'], { palavras: null })]))).toBe('A completar')
  })
  it('falta só o valor do envio = Aguardando informação do fornecedor', () => {
    expect(status(orcamento([jurFisico(null)]))).toBe('Aguardando informação do fornecedor')
    expect(status(orcamento([jurFisico(2500)]))).toBe('Pronto para envio')
  })
  it('cotação em moeda diferente sem valor ao cliente fica bloqueada', () => {
    const o = orcamento([comCotacao(500)])
    expect(status(o)).toBe('Pronto para envio')
    expect(status(o, { valorAoClienteDaCotacao: () => null })).toBe('A completar')
  })
  it('enviado = Aguardando aprovação, mesmo com fornecedor pendente', () => {
    expect(status(orcamento([comCotacao(null)], { enviadoEm: '2026-12-01' }))).toBe('Aguardando aprovação')
  })
  it('com job = Aprovado; arquivado vence tudo', () => {
    expect(status({ ...pronto(), enviadoEm: '2026-12-01', temJob: true })).toBe('Aprovado')
    expect(status({ ...pronto(), enviadoEm: '2026-12-01', temJob: true, arquivadoEm: '2026-12-02' })).toBe('Arquivado')
  })
  it('"Pronto para envio" nunca com falta, e nunca "Aguardando informação do cliente"', () => {
    const casos: OrcamentoParaValidar[] = [
      pronto(),
      { ...pronto(), condicaoPagamento: '' },
      { ...pronto(), prazo: { tipo: null, data: null, dataCliente: null } },
      orcamento([comCotacao(null)]),
      orcamento([jurFisico(null)]),
      { ...pronto(), enviadoEm: '2026-12-01' },
    ]
    for (const o of casos) {
      const s = status(o)
      expect(s).not.toBe('Aguardando informação do cliente')
      if (s === 'Pronto para envio') expect(podeMarcarEnviado(o, contexto(o))).toBe(true)
    }
  })
})

describe('sem resposta há X dias (R33)', () => {
  const aguardando: StatusCalculado = 'Aguardando aprovação'
  it('29 dias = 0; 30 dias = 30', () => {
    expect(diasSemResposta(aguardando, '2026-11-06', '2026-12-05', 30)).toBe(0)
    expect(diasSemResposta(aguardando, '2026-11-05', '2026-12-05', 30)).toBe(30)
  })
  it('limite 45 da configuração muda o corte', () => {
    expect(diasSemResposta(aguardando, '2026-11-05', '2026-12-05', 45)).toBe(0)
    expect(diasSemResposta(aguardando, '2026-10-21', '2026-12-05', 45)).toBe(45)
  })
  it('dias corridos, não úteis: sexta → segunda = 3, com ou sem feriado no meio', () => {
    expect(diasSemResposta(aguardando, '2026-12-04', '2026-12-07', 1)).toBe(3)
    expect(diasSemResposta(aguardando, '2026-12-24', '2026-12-28', 1)).toBe(4)
  })
  it('só em "Aguardando aprovação"', () => {
    expect(diasSemResposta('Pronto para envio', '2026-01-01', '2026-12-05', 30)).toBe(0)
    expect(diasSemResposta('Arquivado', '2026-01-01', '2026-12-05', 30)).toBe(0)
    expect(diasSemResposta(aguardando, null, '2026-12-05', 30)).toBe(0)
  })
})

describe('botões da lista (R34)', () => {
  it('Pronto = só "Enviado"; Aguardando aprovação = "Aprovado" e "Arquivar"', () => {
    expect(acoesDaLista('Pronto para envio')).toEqual(['enviado'])
    expect(acoesDaLista('Aguardando aprovação')).toEqual(['aprovado', 'arquivar'])
  })
  it('Aguardando fornecedor e A completar = nenhum', () => {
    expect(acoesDaLista('Aguardando informação do fornecedor')).toEqual([])
    expect(acoesDaLista('A completar')).toEqual([])
    expect(acoesDaLista('Arquivado')).toEqual([])
    expect(acoesDaLista('Aprovado')).toEqual([])
  })
  it('"Enviado" só sem bloqueio e sem fornecedor pendente', () => {
    const o = pronto()
    expect(podeMarcarEnviado(o, contexto(o))).toBe(true)
    const semCond = { ...o, condicaoPagamento: null }
    expect(podeMarcarEnviado(semCond, contexto(semCond))).toBe(false)
    const forn = orcamento([comCotacao(null)])
    expect(podeMarcarEnviado(forn, contexto(forn, { valorAoClienteDaCotacao: () => 600 }))).toBe(false)
    const enviado = { ...o, enviadoEm: '2026-12-01' }
    expect(podeMarcarEnviado(enviado, contexto(enviado))).toBe(false)
  })
})

describe('valor estimado (R35)', () => {
  it('alguma cotação marcada como estimada', () => {
    expect(temCotacaoEstimada([comCotacao(500, true)])).toBe(true)
    expect(temCotacaoEstimada([comCotacao(500), itemCompleto('simples', 'en', ['pt'])])).toBe(false)
  })
})
