import { describe, expect, it } from 'vitest'
import {
  dadosDoJobCriado,
  nomeDaPasta,
  nomeOrg,
  observacaoParaEnviar,
  podeAlocarAgora,
  podeConfirmar,
  podeUsarAJanelaJobCriado,
} from './jobCriado'

const arq = (...n: string[]) => ({ arquivos: n.map((nome) => ({ nome })) })
const orc = (itens: ReturnType<typeof arq>[], comOpcoes = false) => ({
  numero: 34395,
  numeroLegado: null,
  obs: 'Urgente',
  obsFaturamento: null,
  comOpcoes,
  itens,
})

describe('nomeDaPasta e nomeOrg', () => {
  it('monta job_orçamento - cliente', () => {
    expect(nomeDaPasta(21465, 34395, 'Ana Souza')).toBe('21465_34395 - Ana Souza')
    expect(nomeDaPasta(21465, '1234U', '  ')).toBe('21465_1234U')
  })
  it('numera o ORG com dois dígitos', () => {
    expect(nomeOrg(21465, 0, 'a.pdf')).toBe('ORG_01_21465_a.pdf')
    expect(nomeOrg(21465, 11, 'b.pdf')).toBe('ORG_12_21465_b.pdf')
  })
})

describe('dadosDoJobCriado', () => {
  it('junta os arquivos dos itens sem repetir e preenche as observações', () => {
    const d = dadosDoJobCriado(21465, orc([arq('a.pdf', 'b.pdf'), arq('b.pdf')]), 'Ana', null)
    expect(d.nomesOrg).toEqual(['ORG_01_21465_a.pdf', 'ORG_02_21465_b.pdf'])
    expect(d.pasta).toBe('21465_34395 - Ana')
    expect(d.obs).toBe('Urgente')
    expect(d.obsFaturamento).toBe('')
  })
  it('com opções, só os arquivos da opção aprovada', () => {
    const d = dadosDoJobCriado(1, orc([arq('a.pdf'), arq('x.pdf')], true), null, 1)
    expect(d.nomesOrg).toEqual(['ORG_01_1_x.pdf'])
  })
})

describe('regras da janela', () => {
  it('só fecha com os dois Sim', () => {
    expect(podeConfirmar('sim', 'sim')).toBe(true)
    expect(podeConfirmar('sim', 'nao')).toBe(false)
    expect(podeConfirmar(null, 'sim')).toBe(false)
  })
  it('observação em branco vira nula', () => {
    expect(observacaoParaEnviar('  \n ')).toBeNull()
    expect(observacaoParaEnviar(' texto ')).toBe('texto')
  })
  it('perfis', () => {
    expect(podeUsarAJanelaJobCriado('comercial')).toBe(true)
    expect(podeUsarAJanelaJobCriado('financeiro')).toBe(false)
    expect(podeUsarAJanelaJobCriado(null)).toBe(false)
    expect(podeAlocarAgora('coordenacao')).toBe(true)
    expect(podeAlocarAgora('comercial')).toBe(false)
  })
})
