import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, contexto, item, itemCompleto, orcamento } from '@/testes/orcamento'
import { aplicarHeranca, EXTRAS_VAZIOS, type ItemOrcamento } from './item'
import {
  acoesDaLista,
  aguardaFornecedor,
  diasSemResposta,
  pendenciaDoOrcamento,
  podeMarcarEnviado,
  type StatusCalculado,
  statusDoOrcamento,
  temCotacaoEstimada,
} from './status'
import { faltaAoSalvar, faltaDeValores, faltaParaEnvio, type OrcamentoParaValidar } from './validacao'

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
  it('falta só o valor do envio = A completar; com 0 (sem cobrança) = Pronto para envio', () => {
    expect(status(orcamento([jurFisico(null)]))).toBe('A completar')
    expect(status(orcamento([jurFisico(0)]))).toBe('Pronto para envio')
    expect(status(orcamento([jurFisico(2500)]))).toBe('Pronto para envio')
  })
  it('cotação em branco continua Aguardando, com ou sem o envio em branco', () => {
    expect(status(orcamento([comCotacao(null), jurFisico(2500)]))).toBe('Aguardando informação do fornecedor')
    expect(status(orcamento([jurFisico(null), comCotacao(null)]))).toBe('Aguardando informação do fornecedor')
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
      if (s === 'Pronto para envio') {
        expect(podeMarcarEnviado(o, contexto(o))).toBe(true)
        expect(faltaAoSalvar(o, contexto(o))).toBeNull()
      }
    }
  })
})

describe('o que falta (T-193)', () => {
  const falta = (o: OrcamentoParaValidar, ajuste: Parameters<typeof contexto>[1] = {}) =>
    pendenciaDoOrcamento(o, contexto(o, ajuste))

  it('envio em branco: a falta é o valor do envio; preenchido, vem a seguinte (condição de pagamento)', () => {
    const semOsDois = orcamento([jurFisico(null)], { condicaoPagamento: null })
    expect(status(semOsDois)).toBe('A completar')
    expect(falta(semOsDois)).toEqual({
      mensagem: 'Valores: informe o valor do envio ao cliente (0 se não for cobrar)',
      campo: { nome: 'envioValor', item: 0 },
    })
    const comEnvio = orcamento([jurFisico(0)], { condicaoPagamento: null })
    expect(falta(comEnvio)?.campo).toEqual({ nome: 'condicaoPagamento' })
  })

  it('o "Salvar" aceita o envio em branco', () => {
    const o = orcamento([jurFisico(null)])
    expect(faltaAoSalvar(o, contexto(o))).toBeNull()
  })

  it('juramentada em serviço separado pede o próprio envio', () => {
    const o = orcamento([jurFisico(2500), jurFisico(null)])
    expect(falta(o)?.campo).toEqual({ nome: 'envioValor', item: 1 })
  })

  const casos: [string, OrcamentoParaValidar, Parameters<typeof contexto>[1], string][] = [
    ['sem condição de pagamento', { ...pronto(), condicaoPagamento: null }, {}, 'condicaoPagamento'],
    ['cotação sem valor ao cliente', orcamento([comCotacao(500)]), { valorAoClienteDaCotacao: () => null }, 'cotacao'],
    ['serviço com subtotal zero', pronto(), { subtotais: [0] }, 'preco'],
    ['total zerado', pronto(), { total: 0 }, 'totalManual'],
    ['valor por arquivo arredondado', { ...pronto(), valorPorArquivo: true, totalManual: 9999 }, {}, 'totalManual'],
  ]
  for (const [nome, o, ajuste, campo] of casos)
    it(`${nome}: o salvar não barra, mas a falta aparece`, () => {
      expect(faltaAoSalvar(o, contexto(o, ajuste))).toBeNull()
      expect(status(o, ajuste)).toBe('A completar')
      expect(falta(o, ajuste)?.campo.nome).toBe(campo)
    })

  it('todo "A completar" e "Aguardando" tem falta; "Pronto para envio" não tem', () => {
    const lista = [
      pronto(),
      { ...pronto(), consultorId: null },
      { ...pronto(), cliente: { id: 'c1', nome: '', tipo: 'pj' as const } },
      { ...pronto(), prazo: { tipo: null, data: null, dataCliente: null } },
      orcamento([]),
      orcamento([comCotacao(null)]),
      orcamento([jurFisico(null)]),
    ]
    for (const o of lista) expect(falta(o) === null).toBe(status(o) === 'Pronto para envio')
  })

  it('nula no enviado, no aprovado e no arquivado', () => {
    const incompleto = { ...pronto(), condicaoPagamento: null }
    expect(falta({ ...incompleto, enviadoEm: '2026-12-01' })).toBeNull()
    expect(falta({ ...incompleto, temJob: true })).toBeNull()
    expect(falta({ ...incompleto, arquivadoEm: '2026-12-02' })).toBeNull()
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

describe('Pronto e "Enviado" exigem tudo o que o salvar exige (revisão, bloqueio 1)', () => {
  const casos: [string, OrcamentoParaValidar][] = [
    [
      'Diagramação sem páginas',
      orcamento([itemCompleto('simples', 'en', ['pt'], { formatacao: 'diagramacao', precoFormatacao: 1500 })]),
    ],
    ['De igual ao Para', orcamento([itemCompleto('simples', 'en', ['en'])])],
    ['empresa sem solicitante', { ...pronto(), solicitante: null }],
    ['agência sem solicitante', { ...pronto(), solicitante: ' ', cliente: { id: 'c', nome: 'Ag', tipo: 'agencia' } }],
    ['cliente novo sem tipo', { ...pronto(), cliente: { id: null, nome: 'Novo', tipo: null } }],
    ['sem consultor', { ...pronto(), consultorId: null }],
    ['sem prazo', { ...pronto(), prazo: { tipo: 'ideal', data: null, dataCliente: null } }],
    ['sem tipo de prazo', { ...pronto(), prazo: { tipo: null, data: '2026-12-10', dataCliente: null } }],
    ['sem prazo ao cliente', { ...pronto(), prazo: { tipo: 'fatal', data: '2026-12-10', dataCliente: null } }],
    [
      'imagens diagramadas sem "quantos arquivos"',
      orcamento([
        itemCompleto('simples', 'en', ['pt'], {
          formatacao: 'imagens_diagramadas',
          imagens: 3,
          precoFormatacao: 800,
          formatacaoTodosArquivos: false,
        }),
      ]),
    ],
  ]
  for (const [nome, o] of casos)
    it(`${nome}: A completar e sem "Enviado"`, () => {
      const ctx = contexto(o)
      expect(faltaAoSalvar(o, ctx)).not.toBeNull()
      expect(faltaParaEnvio(o, ctx)).not.toBeNull()
      expect(statusDoOrcamento(o, ctx)).toBe('A completar')
      expect(podeMarcarEnviado(o, ctx)).toBe(false)
    })
  it('a mensagem do "Enviado" é a primeira falta', () => {
    const o = { ...pronto(), solicitante: null }
    expect(faltaParaEnvio(o, contexto(o))?.campo.nome).toBe('solicitante')
  })
})

describe('juramentada com duas origens no mesmo documento (revisão, importante 1)', () => {
  const principal = itemCompleto('juramentada', 'en', ['pt'], {
    entrega: 'fisico',
    extras: {
      ...EXTRAS_VAZIOS,
      cdt: { valorTotal: 9000 },
      taxaServico: 2000,
      envio: { meio: 'correios', valor: 3500 },
    },
  })
  const filho = item('juramentada', 'fr', ['pt'], { origemExtraDe: principal.id, palavras: 300 })
  filho.destinos[0].preco = 400
  const o = orcamento([principal, filho])
  it('a linha do francês não pede CDT, taxa nem envio', () => {
    expect(faltaDeValores(aplicarHeranca([principal, filho]), 1, contexto(o))).toBeNull()
    expect(pendenciaDoOrcamento(o, contexto(o))).toBeNull()
    expect(aguardaFornecedor(o.itens, cat)).toBe(false)
    expect(statusDoOrcamento(o, contexto(o))).toBe('Pronto para envio')
  })
  it('sem o envio do principal: falta o envio uma vez só, e a aprovação segue barrada', () => {
    const semEnvio = {
      ...principal,
      extras: { ...principal.extras, envio: { meio: 'correios' as const, valor: null } },
    }
    expect(aguardaFornecedor([semEnvio, filho], cat)).toBe(true)
    const incompleto = orcamento([semEnvio, filho])
    expect(statusDoOrcamento(incompleto, contexto(incompleto))).toBe('A completar')
    expect(pendenciaDoOrcamento(incompleto, contexto(incompleto))?.campo).toEqual({ nome: 'envioValor', item: 0 })
  })
})
