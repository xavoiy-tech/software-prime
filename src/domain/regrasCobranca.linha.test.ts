import { describe, expect, it } from 'vitest'
import { type Faixas, lerFaixas } from './faixas'
import {
  type LinhaRegra,
  linhaParaRegra,
  linhasParaRegras,
  novaLinhaRegra,
  type RegraCobranca,
  regraParaLinha,
} from './regrasCobranca'

function faixas(texto: string): Faixas {
  const r = lerFaixas(texto)
  if ('erro' in r) throw new Error(r.erro)
  return r.faixas
}

function regra(sobre: Partial<RegraCobranca> = {}): RegraCobranca {
  return {
    etapa: 'TRD',
    direcao: null,
    unidade: 'lauda',
    valor: 180000,
    moeda: 'BRL',
    palavrasPorLauda: 180,
    faixasDigital: null,
    faixasFisico: null,
    vigenteDesde: null,
    vigenteAte: null,
    ativo: true,
    ...sobre,
  }
}

const linha = (sobre: Partial<LinhaRegra> = {}): LinhaRegra => ({ ...novaLinhaRegra(), ...sobre })

describe('linha do formulário', () => {
  it('cada unidade é salva e reaberta sem mudar (bug 14)', () => {
    const regras: RegraCobranca[] = [
      regra({ unidade: 'palavra', valor: 850 }),
      regra({ etapa: 'REV', unidade: 'fixo', valor: 1235000 }),
      regra({ etapa: 'ASS', unidade: 'manual', valor: null }),
      regra({ etapa: 'REV', direcao: 'versao', unidade: 'lauda', valor: 180000, palavrasPorLauda: 250 }),
      regra({
        etapa: null,
        unidade: 'pagina',
        valor: null,
        faixasDigital: faixas('1:12 | 3:15 | +3 até 10 | +2'),
        faixasFisico: faixas('1:20'),
      }),
      regra({ etapa: 'EDT', unidade: 'pagina', valor: 50000, moeda: 'USD', vigenteDesde: '2025-01-01' }),
    ]
    for (const original of regras) {
      expect(linhaParaRegra(regraParaLinha(original))).toEqual({ regra: original })
    }
  })

  it('valor digitado: vírgula decimal e 4 casas', () => {
    expect(linhaParaRegra(linha({ unidade: 'palavra', valor: '0,0850' }))).toMatchObject({ regra: { valor: 850 } })
    expect(linhaParaRegra(linha({ valor: '1.234,5' }))).toMatchObject({ regra: { valor: 12345000 } })
  })

  it('valor inválido, faixa inválida e valor faltando viram mensagens com o nome do serviço', () => {
    expect(linhaParaRegra(linha({ valor: 'abc' }))).toEqual({ erros: ['Tradução ou versão: Valor inválido'] })
    expect(linhaParaRegra(linha({ valor: '' }))).toEqual({ erros: ['Tradução ou versão: informe o valor'] })
    expect(linhaParaRegra(linha({ unidade: 'pagina', faixas: '1:12 | abc' }))).toMatchObject({
      erros: [expect.stringContaining('Tradução ou versão: Faixa não entendida')],
    })
    expect(linhaParaRegra(linha({ unidade: 'pagina', faixas: '' }))).toMatchObject({ erros: expect.any(Array) })
  })

  it('manual ignora valor e faixas digitados antes; fora de "por página" as faixas somem', () => {
    expect(linhaParaRegra(linha({ unidade: 'manual', valor: '10', faixas: '1:12' }))).toMatchObject({
      regra: { unidade: 'manual', valor: null, faixasDigital: null },
    })
    expect(linhaParaRegra(linha({ unidade: 'lauda', valor: '18', faixas: '1:12' }))).toMatchObject({
      regra: { unidade: 'lauda', valor: 180000, faixasDigital: null },
    })
  })

  it('várias linhas: junta as mensagens e recusa o mesmo serviço duas vezes', () => {
    const ok = linhasParaRegras([linha({ valor: '18' }), linha({ etapa: 'REV', valor: '0,05', unidade: 'palavra' })])
    expect('regras' in ok && ok.regras).toHaveLength(2)
    expect(linhasParaRegras([linha({ valor: '18' }), linha({ valor: '20' })])).toEqual({
      erros: ['Há mais de um valor para Tradução ou versão'],
    })
    expect(linhasParaRegras([linha({ valor: 'x' }), linha({ etapa: 'REV', valor: '' })])).toMatchObject({
      erros: expect.arrayContaining([
        expect.stringContaining('Tradução ou versão'),
        expect.stringContaining('Revisão'),
      ]),
    })
  })
})

describe('euro e dólar canadense', () => {
  it.each(['EUR', 'CAD'] as const)('valor em %s é salvo e reaberto na mesma moeda', (moeda) => {
    const original = regra({ unidade: 'palavra', valor: 800, moeda })
    expect(regraParaLinha(original).moeda).toBe(moeda)
    expect(linhaParaRegra(regraParaLinha(original))).toEqual({ regra: original })
  })

  it('a linha nova nasce em real e aceita valor zero em euro', () => {
    expect(novaLinhaRegra().moeda).toBe('BRL')
    expect(linhaParaRegra(linha({ valor: '0', moeda: 'EUR' }))).toMatchObject({ regra: { valor: 0, moeda: 'EUR' } })
  })
})
