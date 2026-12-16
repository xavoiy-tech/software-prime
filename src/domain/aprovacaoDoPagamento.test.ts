import { describe, expect, it } from 'vitest'
import {
  linhasDaAprovacao,
  type MarcacaoDaAprovacao,
  type ParteParaAprovacao,
  partesAguardando,
  perguntaDaAprovacao,
  podeMarcarAprovacao,
  textoDaAprovacao,
  veAprovacaoDoPagamento,
} from './aprovacaoDoPagamento'
import type { ModoPagamento } from './pagamentoFornecedor'

const NOMES = new Map([
  ['ext1', 'Ana'],
  ['ext2', 'Bruno'],
])

function parte(mudancas: Partial<ParteParaAprovacao> = {}): ParteParaAprovacao {
  return {
    parteId: 'p1',
    executorId: 'ext1',
    executorExterno: true,
    etapaCod: 'TRD',
    etapaRemovida: false,
    concluidaEm: '2026-12-04T15:00:00Z',
    ...mudancas,
  }
}

function linhas(
  partes: ParteParaAprovacao[],
  extra: {
    modos?: [string, ModoPagamento][]
    marcacoes?: [string, MarcacaoDaAprovacao][]
    pagas?: string[]
    cancelado?: boolean
  } = {},
) {
  return linhasDaAprovacao({
    partes,
    modoDoFornecedor: new Map(extra.modos ?? [['ext1', 'aprovacao']]),
    marcacoes: new Map(extra.marcacoes ?? []),
    pagas: new Set(extra.pagas ?? []),
    nomeDe: (id) => NOMES.get(id) ?? '—',
    jobCancelado: extra.cancelado ?? false,
  })
}

describe('linhasDaAprovacao', () => {
  it('parte concluída de tradutor "mediante aprovação" sem marcação aguarda a aprovação do cliente', () => {
    expect(linhas([parte()])).toEqual([
      {
        parteId: 'p1',
        fornecedorId: 'ext1',
        fornecedorNome: 'Ana',
        rotulo: 'TRD · Ana',
        estado: 'aguardando',
        aprovadaEm: null,
        aprovadaPor: null,
        podeDesfazer: false,
      },
    ])
  })

  it('depois da marcação mostra o dia (de São Paulo) e quem marcou, e deixa desfazer', () => {
    const [l] = linhas([parte()], {
      marcacoes: [['p1', { aprovadaEm: '2026-12-09T02:30:00Z', aprovadaPor: 'Leonardo' }]],
    })
    expect(l).toMatchObject({
      estado: 'aprovada',
      aprovadaEm: '2026-12-08',
      aprovadaPor: 'Leonardo',
      podeDesfazer: true,
    })
  })

  it('pagamento já feito: aprovada, mas sem "Desfazer" (só estornando o pagamento)', () => {
    const [l] = linhas([parte()], {
      marcacoes: [['p1', { aprovadaEm: '2026-12-08T13:00:00Z', aprovadaPor: 'Leonardo' }]],
      pagas: ['p1'],
    })
    expect(l).toMatchObject({ estado: 'aprovada', podeDesfazer: false })
  })

  it('marcação anterior à conclusão (conclusão refeita) volta a aguardar', () => {
    const [l] = linhas([parte()], {
      marcacoes: [['p1', { aprovadaEm: '2026-12-03T13:00:00Z', aprovadaPor: 'Leonardo' }]],
    })
    expect(l).toMatchObject({ estado: 'aguardando', aprovadaEm: null, aprovadaPor: null })
  })

  it('só entram as concluídas, de fora, "mediante aprovação" e de etapa que segue no job', () => {
    const lista = linhas(
      [
        parte({ parteId: 'a' }),
        parte({ parteId: 'aberta', concluidaEm: null }),
        parte({ parteId: 'interna', executorExterno: false }),
        parte({ parteId: 'sem-executor', executorId: null }),
        parte({ parteId: 'removida', etapaRemovida: true }),
        parte({ parteId: 'outra-forma', executorId: 'ext2' }),
      ],
      {
        modos: [
          ['ext1', 'aprovacao'],
          ['ext2', 'dias'],
        ],
      },
    )
    expect(lista.map((l) => l.parteId)).toEqual(['a'])
  })

  it('tradutor sem cadastro de pagamento lido (padrão de 30 dias) não aparece', () => {
    expect(linhas([parte()], { modos: [] })).toEqual([])
  })

  it('job cancelado não espera aprovação do cliente', () => {
    expect(linhas([parte()], { cancelado: true })).toEqual([])
  })

  it('"Cliente aprovou em todas" marca só as que ainda aguardam', () => {
    const lista = linhas([parte({ parteId: 'a' }), parte({ parteId: 'b' }), parte({ parteId: 'c' })], {
      marcacoes: [['b', { aprovadaEm: '2026-12-08T13:00:00Z', aprovadaPor: null }]],
    })
    expect(partesAguardando(lista)).toEqual(['a', 'c'])
  })
})

describe('quem vê e quem marca', () => {
  it('coordenação e comercial marcam; o financeiro só vê; o executor não vê nada', () => {
    expect(podeMarcarAprovacao('coordenacao')).toBe(true)
    expect(podeMarcarAprovacao('comercial')).toBe(true)
    expect(podeMarcarAprovacao('financeiro')).toBe(false)
    expect(podeMarcarAprovacao('executor')).toBe(false)
    expect(podeMarcarAprovacao(null)).toBe(false)
    expect(veAprovacaoDoPagamento('financeiro')).toBe(true)
    expect(veAprovacaoDoPagamento('executor')).toBe(false)
    expect(veAprovacaoDoPagamento(null)).toBe(false)
  })
})

describe('textos', () => {
  it('"Aprovado em dd/mm/aaaa por <nome>"', () => {
    expect(textoDaAprovacao('08/12/2026', 'Leonardo')).toBe('Aprovado em 08/12/2026 por Leonardo')
    expect(textoDaAprovacao('08/12/2026', null)).toBe('Aprovado em 08/12/2026')
  })

  it('a confirmação diz de quem é o trabalho e que o pagamento vence a partir de hoje', () => {
    expect(perguntaDaAprovacao([{ fornecedorNome: 'Ana' }])).toBe(
      'Marcar que o cliente aprovou o trabalho de Ana? O pagamento vence a partir de hoje.',
    )
    expect(
      perguntaDaAprovacao([{ fornecedorNome: 'Ana' }, { fornecedorNome: 'Bruno' }, { fornecedorNome: 'Ana' }]),
    ).toBe('Marcar que o cliente aprovou o trabalho de Ana, Bruno? O pagamento vence a partir de hoje.')
  })
})
