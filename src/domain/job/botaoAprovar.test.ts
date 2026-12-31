import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, itemCompleto } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { itemComLinhas } from '@/testes/subtotal'
import { criarCalendario } from '../diasUteis'
import type { ItemOrcamento } from '../orcamento/item'
import { type ParametrosDoTotal, totalDoOrcamento } from '../orcamento/opcoes'
import type { StatusCalculado } from '../orcamento/status'
import {
  aceitaHoraNoPrazo,
  bloqueioDaAprovacao,
  MSG_FORMATO_ANTIGO,
  opcoesParaEscolher,
  podeAprovar,
  prazoDaAprovacao,
} from './botaoAprovar'

const cal = criarCalendario()
const catalogo = catalogoDeTeste()
// Sexta 2026-12-04 é dia útil; sábado 2026-12-05 não.
const HOJE = '2026-12-04'

const comCotacao = (valor: number | null): ItemOrcamento => {
  const it = itemCompleto('simples', 'en', ['ja'])
  it.destinos[0].cotacao = { fornecedorValor: valor, estimada: false }
  return it
}
const simples = () => itemCompleto('simples', 'en', ['pt'])

describe('podeAprovar', () => {
  it('só enviado e só coordenação ou comercial', () => {
    expect(podeAprovar('Aguardando aprovação', 'coordenacao')).toBe(true)
    expect(podeAprovar('Aguardando aprovação', 'comercial')).toBe(true)
    expect(podeAprovar('Aguardando aprovação', 'financeiro')).toBe(false)
    expect(podeAprovar('Aguardando aprovação', 'executor')).toBe(false)
    expect(podeAprovar('Aguardando aprovação', null)).toBe(false)
  })
  it('nos outros status não aparece', () => {
    const outros: StatusCalculado[] = ['A completar', 'Pronto para envio', 'Arquivado', 'Aprovado']
    for (const s of outros) expect(podeAprovar(s, 'coordenacao')).toBe(false)
  })
})

describe('bloqueioDaAprovacao', () => {
  const base = { consultorId: 'c1', comOpcoes: false, indiceDaOpcao: null, catalogo }
  it('sem consultor', () => {
    expect(bloqueioDaAprovacao({ ...base, consultorId: null, itens: [simples()] })).toMatch(/consultor/)
  })
  it('sem serviço', () => {
    expect(bloqueioDaAprovacao({ ...base, itens: [] })).toMatch(/serviço/)
  })
  it('falta o valor do fornecedor', () => {
    expect(bloqueioDaAprovacao({ ...base, itens: [comCotacao(null)] })).toMatch(/Faltam informações de valor/)
    expect(bloqueioDaAprovacao({ ...base, itens: [comCotacao(500)] })).toBeNull()
  })
  it('com opções, só a escolhida conta', () => {
    const itens = [comCotacao(null), simples()]
    const e = { ...base, itens, comOpcoes: true }
    expect(bloqueioDaAprovacao({ ...e, indiceDaOpcao: 1 })).toBeNull()
    expect(bloqueioDaAprovacao({ ...e, indiceDaOpcao: 0 })).toMatch(/Faltam informações/)
  })
  it('a opção com duas etapas é conferida inteira (T-196)', () => {
    const etapa = (n: 1 | 2, it: ItemOrcamento) => ({ ...it, dupla: { grupo: 'g', etapa: n } })
    const itens = [etapa(1, simples()), etapa(2, comCotacao(null)), simples()]
    const e = { ...base, itens, comOpcoes: true }
    expect(bloqueioDaAprovacao({ ...e, indiceDaOpcao: 0 })).toMatch(/Faltam informações/)
    expect(bloqueioDaAprovacao({ ...e, indiceDaOpcao: 1 })).toBeNull()
    expect(bloqueioDaAprovacao({ ...e, indiceDaOpcao: 2 })).toMatch(/Escolha a opção/)
  })
  it('orçamento do formato antigo é recusado antes de escolher a opção (T-196)', () => {
    const e = { ...base, itens: [simples(), simples()], comOpcoes: true, opcoesPorServico: true }
    for (const indiceDaOpcao of [null, 0, 1])
      expect(bloqueioDaAprovacao({ ...e, indiceDaOpcao })).toBe(MSG_FORMATO_ANTIGO)
  })
  it('sem opções, as etapas e os idiomas vão todos juntos e nada impede', () => {
    const a = simples()
    const itens = [a, itemCompleto('simples', 'es', ['pt'], { origemExtraDe: a.id })]
    expect(bloqueioDaAprovacao({ ...base, itens })).toBeNull()
  })
  it('tudo certo', () => {
    expect(bloqueioDaAprovacao({ ...base, itens: [simples()] })).toBeNull()
  })
})

const SEM_NADA: ParametrosDoTotal = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
  bv: null,
  totalManual: null,
  comOpcoes: true,
  valorPorArquivo: false,
}

describe('opcoesParaEscolher', () => {
  const itens = [simples(), simples()]
  const total = totalDoOrcamento(
    [itemComLinhas('simples', [['servico', 10_000]]), itemComLinhas('simples', [['servico', 25_050]])],
    SEM_NADA,
  )
  it('uma por item, com o valor de cada uma', () => {
    const o = opcoesParaEscolher(itens, true, total)
    expect(o.map((x) => x.valor)).toEqual([10_000, 25_050])
    expect(o[0].rotulo).toMatch(/^Opção 1 · /)
    expect(o[1].rotulo).toMatch(/^Opção 2 · /)
  })
  it('as etapas da versão dupla são uma opção só, com a soma e o nome do par inteiro (T-196)', () => {
    const dupla = [
      itemCompleto('juramentada', 'it', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }),
      itemCompleto('juramentada', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }),
      simples(),
    ]
    const t = totalDoOrcamento(
      [60_000, 40_000, 50_000].map((c) => itemComLinhas('simples', [['servico', c]])),
      { ...SEM_NADA, grupos: [[0, 1], [2]] },
    )
    const o = opcoesParaEscolher(dupla, true, t)
    expect(o.map((x) => [x.indice, x.valor])).toEqual([
      [0, 100_000],
      [1, 50_000],
    ])
    expect(o[0].rotulo).toBe('Opção 1 · Versão dupla Juramentada')
    expect(o[1].rotulo).toMatch(/^Opção 2 · /)
  })
  it('sem opções ativas, nenhuma', () => {
    expect(opcoesParaEscolher(itens, false, total)).toEqual([])
    expect(opcoesParaEscolher([itens[0]], true, total)).toEqual([])
  })
})

describe('prazoDaAprovacao', () => {
  const p = (tipo: Parameters<typeof prazoDaAprovacao>[0], data: string, hora = '') =>
    prazoDaAprovacao(tipo, { data, hora }, HOJE, PARAMETROS_DE_PRAZO, cal)
  it('ideal: o cliente vê um dia útil depois', () => {
    expect(p('ideal', '2026-12-10')).toEqual({
      ok: true,
      prazo: { prazo: '2026-12-10', prazoHora: null, prazoCliente: '2026-12-11' },
    })
  })
  it('ideal que cai na sexta: o cliente vê a segunda', () => {
    const r = p('ideal', '2026-12-11')
    expect(r.ok && r.prazo.prazoCliente).toBe('2026-12-14')
  })
  it('ideal na véspera de feriado e de fim de semana: um dia útil depois', () => {
    // 24/12 (quinta): 25/12 é Natal e 26-27 é fim de semana, então o cliente vê segunda 28/12.
    const natal = p('ideal', '2026-12-24')
    expect(natal.ok && natal.prazo.prazoCliente).toBe('2026-12-28')
    // Prazo num sábado conta a partir da segunda (mesma base dos outros prazos): o cliente vê terça.
    const sabado = p('ideal', '2026-12-12')
    expect(sabado.ok && sabado.prazo.prazoCliente).toBe('2026-12-15')
  })
  it('data que não existe (30/02)', () => {
    expect(p('fatal', '2026-02-30').ok).toBe(false)
  })
  it('fatal com horário', () => {
    expect(p('fatal', '2026-12-10', '14:30')).toEqual({
      ok: true,
      prazo: { prazo: '2026-12-10', prazoHora: '14:30', prazoCliente: '2026-12-10' },
    })
  })
  it('horário no prazo ideal ou sem tipo é recusado', () => {
    expect(p('ideal', '2026-12-10', '14:30').ok).toBe(false)
    expect(p(null, '2026-12-10', '14:30').ok).toBe(false)
    expect(aceitaHoraNoPrazo('data')).toBe(true)
    expect(aceitaHoraNoPrazo('ideal')).toBe(false)
  })
  it('data vazia, inválida ou passada', () => {
    expect(p('fatal', '')).toEqual({ ok: false, mensagem: 'Informe o prazo do job.' })
    expect(p('fatal', '2026-13-40').ok).toBe(false)
    expect(p('fatal', '2026-12-03').ok).toBe(false)
    expect(p('fatal', HOJE).ok).toBe(true)
  })
  it('horário mal escrito', () => {
    expect(p('fatal', '2026-12-10', '25:00').ok).toBe(false)
    expect(p('fatal', '2026-12-10', '9:00').ok).toBe(false)
  })
})
