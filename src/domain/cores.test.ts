import { describe, expect, it } from 'vitest'
import { CORES_STATUS_CONSULTOR, CORES_STATUS_ORCAMENTO, corDaEtapa, corDoTipoDeArquivo, TOM_FINANCEIRO } from './cores'

describe('corDoTipoDeArquivo', () => {
  it('usa as cores do protótipo para os tipos conhecidos e cinza para os demais', () => {
    expect(corDoTipoDeArquivo('PDF')).toEqual({ fundo: '#FEE4E2', texto: '#B42318' })
    expect(corDoTipoDeArquivo('Áudio')).toEqual(corDoTipoDeArquivo('Vídeo'))
    expect(corDoTipoDeArquivo('SRT')).toEqual({ fundo: '#E2E8F0', texto: '#334155' })
  })
})

// Tabela "Cores por etapa" de docs/09.
const DOCS_09: [string[], string][] = [
  [['PR JUR', 'PR SIM', 'DGR', 'TRN', 'MM'], '#FF9999'],
  [['TRD', 'TRD/REV'], '#FCE4D6'],
  [['REV', 'REV ORG'], '#BDD7EE'],
  [['FIN', 'CONF EDT'], '#9BC2E6'],
  [['ASS'], '#3F89CD'],
  [['LEG', 'EDT'], '#B889DB'],
  [['CERT', 'ALC'], '#FFFF99'],
  [['RF', 'APOST', 'CDT'], '#D9EAD3'],
  [['LIB', 'PRONTO'], '#CCFFCC'],
  [['STBY'], '#D9D9D9'],
  [['ORÇ'], '#FFF2CC'],
]

describe('corDaEtapa', () => {
  it('tem todas as etapas de docs/09', () => {
    for (const [siglas, cor] of DOCS_09) for (const s of siglas) expect(corDaEtapa(s), s).toBe(cor)
  })

  it('sigla composta usa a primeira parte', () => {
    expect(corDaEtapa('REV/FIN')).toBe('#BDD7EE')
    expect(corDaEtapa('PR JUR/REV')).toBe('#FF9999')
  })

  it('ignora espaços extras e caixa', () => {
    expect(corDaEtapa('  pr   jur ')).toBe('#FF9999')
    expect(corDaEtapa('trd / rev')).toBe('#FCE4D6')
    expect(corDaEtapa('orç')).toBe('#FFF2CC')
  })

  it('desconhecida ou vazia → null', () => {
    expect(corDaEtapa('XYZ')).toBeNull()
    expect(corDaEtapa('')).toBeNull()
    expect(corDaEtapa(null)).toBeNull()
  })
})

describe('cores de status', () => {
  it('consultor vê só 4 status', () => {
    expect(Object.keys(CORES_STATUS_CONSULTOR)).toEqual([
      'Em andamento',
      'Disponível para liberar',
      'Stand by',
      'Liberado',
    ])
    expect(CORES_STATUS_CONSULTOR['Em andamento']).toEqual({ fundo: '#FEF3C7', texto: '#92400E' })
  })

  it('orçamento usa "Arquivado"', () => {
    expect(CORES_STATUS_ORCAMENTO.Arquivado.fundo).toBe('#F1F1F1')
    expect(Object.keys(CORES_STATUS_ORCAMENTO)).toHaveLength(6)
  })

  it('financeiro', () => {
    expect(TOM_FINANCEIRO.Vencido).toBe('atraso')
    expect(TOM_FINANCEIRO['A faturar']).toBe('alerta')
  })
})
