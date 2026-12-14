import { describe, expect, it, vi } from 'vitest'
import type { LinhaDoJobDoAno } from './resumoFinanceiro'

vi.mock('./supabase', () => ({ supabase: {} }))

const { diaDaMeta, jobDoAnoDe, mensagemDeErroDaMeta } = await import('./resumoFinanceiro')

function linha(dados: Partial<LinhaDoJobDoAno> = {}): LinhaDoJobDoAno {
  return {
    id: 'j1',
    aprovado_em: '2026-11-10T15:00:00Z',
    aprovacao_desfeita_em: null,
    cancelado_em: null,
    documento_fiscal: 'nf',
    baixas_sem_nota: [],
    opcao_id: 'o2',
    valor: '1500.50',
    moeda: 'BRL',
    orcamentos: {
      moeda: 'BRL',
      total_manual: null,
      orcamento_opcoes: [
        { id: 'o1', total_sistema: '900.00' },
        { id: 'o2', total_sistema: '1200.00' },
      ],
    },
    ...dados,
  }
}

describe('diaDaMeta', () => {
  it('a meta do mês é gravada no dia 1', () => {
    expect(diaDaMeta('2026-11')).toBe('2026-11-01')
  })
})

describe('jobDoAnoDe', () => {
  it('usa o valor da cópia congelada na aprovação, em centavos', () => {
    expect(jobDoAnoDe(linha())).toMatchObject({ id: 'j1', valor: 150_050, moeda: 'BRL', documentoFiscal: 'nf' })
  })

  it('job importado, sem cópia: vale o total gravado da opção aprovada', () => {
    expect(jobDoAnoDe(linha({ valor: null, moeda: null })).valor).toBe(120_000)
  })

  it('job importado de orçamento sem opções: vale o total digitado, senão o da opção', () => {
    const uma = [{ id: 'o1', total_sistema: '900.00' }]
    const orc = { moeda: 'BRL', total_manual: '1000.00', orcamento_opcoes: uma }
    expect(jobDoAnoDe(linha({ valor: null, opcao_id: 'o1', orcamentos: orc })).valor).toBe(100_000)
    expect(jobDoAnoDe(linha({ valor: null, opcao_id: 'o1', orcamentos: { ...orc, total_manual: null } })).valor).toBe(
      90_000,
    )
  })

  it('sem nenhum valor gravado, zero', () => {
    const orc = { moeda: 'BRL', total_manual: null, orcamento_opcoes: [] }
    expect(jobDoAnoDe(linha({ valor: null, orcamentos: orc })).valor).toBe(0)
  })

  it('marca aprovação desfeita e cancelamento', () => {
    const j = jobDoAnoDe(linha({ aprovacao_desfeita_em: '2026-11-11T10:00:00Z', cancelado_em: 'x' }))
    expect(j).toMatchObject({ aprovacaoDesfeita: true, cancelado: true })
  })

  it('lê o documento fiscal da cópia (invoice não tem imposto); sem documento vale nota fiscal', () => {
    expect(jobDoAnoDe(linha({ documento_fiscal: 'invoice' })).documentoFiscal).toBe('invoice')
    expect(jobDoAnoDe(linha({ documento_fiscal: 'sem' })).documentoFiscal).toBe('sem')
    expect(jobDoAnoDe(linha({ documento_fiscal: null })).documentoFiscal).toBe('nf')
    expect(jobDoAnoDe(linha())).not.toHaveProperty('impostoPct')
  })

  it('baixa sem nota em vigor (T-168): só a não estornada conta', () => {
    expect(jobDoAnoDe(linha()).baixaSemNota).toBe(false)
    expect(jobDoAnoDe(linha({ baixas_sem_nota: [{ estornado_em: null }] })).baixaSemNota).toBe(true)
    expect(jobDoAnoDe(linha({ baixas_sem_nota: [{ estornado_em: '2026-12-10T12:00:00Z' }] })).baixaSemNota).toBe(false)
  })

  it('moeda fora do real é erro, nunca R$ em silêncio', () => {
    expect(() => jobDoAnoDe(linha({ moeda: 'USD' }))).toThrow()
  })
})

describe('mensagemDeErroDaMeta', () => {
  it('sem permissão e erro genérico', () => {
    expect(mensagemDeErroDaMeta({ code: '42501' })).toBe('Só a coordenação e o financeiro podem informar a meta.')
    expect(mensagemDeErroDaMeta(new Error('x'))).toBe('Não foi possível salvar a meta. Tente de novo.')
  })
})
