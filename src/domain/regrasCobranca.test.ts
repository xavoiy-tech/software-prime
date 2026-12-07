import { describe, expect, it } from 'vitest'
import { type Faixas, lerFaixas } from './faixas'
import {
  chaveServico,
  custoPorRegra,
  direcaoDoPar,
  escolherRegra,
  type RegraCobranca,
  rotuloServico,
  TEXTO_SEM_VALORES,
  textoRegra,
  textoValores,
  validarRegra,
  validarRegras,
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
    valor: 180000, // R$ 18,0000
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

const base = { palavras: 0, documentos: [] as number[], fisico: false }

describe('custoPorRegra', () => {
  it('lauda: 180 palavras × R$ 18 = R$ 18,00', () => {
    expect(custoPorRegra(regra(), { ...base, palavras: 180 })).toEqual({ tipo: 'valor', centavos: 1800, moeda: 'BRL' })
  })

  it('lauda com resto: 100 palavras = R$ 10,00 e 1 palavra = R$ 0,10', () => {
    expect(custoPorRegra(regra(), { ...base, palavras: 100 })).toMatchObject({ centavos: 1000 })
    expect(custoPorRegra(regra(), { ...base, palavras: 1 })).toMatchObject({ centavos: 10 })
  })

  it('palavras por lauda diferente de 180', () => {
    expect(custoPorRegra(regra({ palavrasPorLauda: 250 }), { ...base, palavras: 500 })).toMatchObject({
      centavos: 3600,
    })
  })

  it('palavra com 4 casas: 1.234 × R$ 0,0850 = R$ 104,89', () => {
    expect(custoPorRegra(regra({ unidade: 'palavra', valor: 850 }), { ...base, palavras: 1234 })).toMatchObject({
      centavos: 10489,
    })
  })

  it('fixo: o valor, qualquer que seja a quantidade', () => {
    expect(custoPorRegra(regra({ unidade: 'fixo', valor: 1235000 }), { ...base, palavras: 5 })).toMatchObject({
      centavos: 12350,
    })
  })

  it('valor zero custa zero, não é "sem dados"; 0 palavra também', () => {
    expect(custoPorRegra(regra({ unidade: 'palavra', valor: 0 }), { ...base, palavras: 100 })).toEqual({
      tipo: 'valor',
      centavos: 0,
      moeda: 'BRL',
    })
    expect(custoPorRegra(regra(), { ...base, palavras: 0 })).toMatchObject({ tipo: 'valor', centavos: 0 })
  })

  it('arredonda meio para cima só no total: R$ 0,005 → R$ 0,01', () => {
    // 1 palavra × R$ 0,0050 = R$ 0,005
    expect(custoPorRegra(regra({ unidade: 'palavra', valor: 50 }), { ...base, palavras: 1 })).toMatchObject({
      centavos: 1,
    })
    expect(custoPorRegra(regra({ unidade: 'palavra', valor: 49 }), { ...base, palavras: 1 })).toMatchObject({
      centavos: 0,
    })
  })

  it('página sem faixas: documentos de 2 e 3 páginas × R$ 5 = R$ 25,00', () => {
    const r = regra({ unidade: 'pagina', valor: 50000 })
    expect(custoPorRegra(r, { ...base, documentos: [2, 3] })).toMatchObject({ centavos: 2500 })
  })

  it('página com faixas: soma os documentos, cada um pela sua faixa', () => {
    const r = regra({ unidade: 'pagina', valor: null, faixasDigital: faixas('1:12 | 3:15 | +3 até 10 | +2') })
    // 1 página = 12,00; 4 páginas = 18,00
    expect(custoPorRegra(r, { ...base, documentos: [1, 4] })).toMatchObject({ centavos: 3000 })
  })

  it('físico usa as faixas de físico e, sem elas, as digitais', () => {
    const digital = faixas('1:12')
    const fisico = faixas('1:20')
    const comFisico = regra({ unidade: 'pagina', valor: null, faixasDigital: digital, faixasFisico: fisico })
    expect(custoPorRegra(comFisico, { ...base, documentos: [1], fisico: true })).toMatchObject({ centavos: 2000 })
    expect(custoPorRegra(comFisico, { ...base, documentos: [1], fisico: false })).toMatchObject({ centavos: 1200 })
    const semFisico = regra({ unidade: 'pagina', valor: null, faixasDigital: digital })
    expect(custoPorRegra(semFisico, { ...base, documentos: [1], fisico: true })).toMatchObject({ centavos: 1200 })
  })

  it('página sem documentos não tem dados', () => {
    expect(custoPorRegra(regra({ unidade: 'pagina', valor: 50000 }), base)).toEqual({ tipo: 'sem_dados' })
  })

  it('manual não tem valor', () => {
    expect(custoPorRegra(regra({ unidade: 'manual', valor: null }), { ...base, palavras: 100 })).toEqual({
      tipo: 'manual',
    })
  })

  it('sem valor cadastrado (lauda, palavra, fixo) não tem dados', () => {
    expect(custoPorRegra(regra({ valor: null }), { ...base, palavras: 100 })).toEqual({ tipo: 'sem_dados' })
  })

  it('USD devolve USD, sem converter', () => {
    expect(custoPorRegra(regra({ moeda: 'USD' }), { ...base, palavras: 180 })).toEqual({
      tipo: 'valor',
      centavos: 1800,
      moeda: 'USD',
    })
  })

  it('palavras inválidas são erro', () => {
    expect(() => custoPorRegra(regra(), { ...base, palavras: -1 })).toThrow(RangeError)
    expect(() => custoPorRegra(regra(), { ...base, palavras: 1.5 })).toThrow(RangeError)
  })
})

describe('escolherRegra', () => {
  const data = '2026-12-10'

  it('específica vence genérica: direção e etapa', () => {
    const qualquer = regra({ id: 'a', etapa: null })
    const trd = regra({ id: 'b', etapa: 'TRD' })
    const trdDir = regra({ id: 'c', etapa: 'TRD', direcao: 'versao' })
    expect(escolherRegra([qualquer, trd, trdDir], 'TRD', 'versao', data)?.id).toBe('c')
    expect(escolherRegra([qualquer, trdDir, trd], 'TRD', 'traducao', data)?.id).toBe('b')
    expect(escolherRegra([trdDir, qualquer, trd], 'TRD', 'traducao', data)?.id).toBe('b')
  })

  it('etapa igual com direção vazia vence "qualquer etapa" com a direção', () => {
    const qualquerDir = regra({ id: 'a', etapa: null, direcao: 'versao' })
    const trd = regra({ id: 'b', etapa: 'TRD' })
    expect(escolherRegra([qualquerDir, trd], 'TRD', 'versao', data)?.id).toBe('b')
  })

  it('"qualquer etapa" serve de reserva; outra etapa e outra direção não servem', () => {
    const qualquer = regra({ id: 'a', etapa: null })
    expect(escolherRegra([qualquer], 'REV', 'traducao', data)?.id).toBe('a')
    expect(escolherRegra([regra({ etapa: 'REV' })], 'TRD', 'traducao', data)).toBeNull()
    expect(escolherRegra([regra({ direcao: 'versao' })], 'TRD', 'traducao', data)).toBeNull()
  })

  it('regra desativada e regra fora da vigência são ignoradas', () => {
    expect(escolherRegra([regra({ ativo: false })], 'TRD', 'traducao', data)).toBeNull()
    expect(escolherRegra([regra({ vigenteDesde: '2027-01-01' })], 'TRD', 'traducao', data)).toBeNull()
    expect(escolherRegra([regra({ vigenteAte: '2026-12-09' })], 'TRD', 'traducao', data)).toBeNull()
    expect(escolherRegra([regra({ vigenteAte: '2026-12-10' })], 'TRD', 'traducao', data)).not.toBeNull()
  })

  it('duas vigências: vale a da data de conclusão', () => {
    const antiga = regra({ id: 'antiga', vigenteAte: '2024-12-31' })
    const nova = regra({ id: 'nova', vigenteDesde: '2025-01-01' })
    expect(escolherRegra([antiga, nova], 'TRD', 'traducao', '2024-12-31')?.id).toBe('antiga')
    expect(escolherRegra([nova, antiga], 'TRD', 'traducao', '2025-01-01')?.id).toBe('nova')
  })

  it('empate: não depende da ordem da lista', () => {
    const a = regra({ id: 'a', vigenteDesde: '2020-01-01' })
    const b = regra({ id: 'b', vigenteDesde: '2025-01-01' })
    expect(escolherRegra([a, b], 'TRD', 'traducao', data)?.id).toBe('b')
    expect(escolherRegra([b, a], 'TRD', 'traducao', data)?.id).toBe('b')
  })

  it('sem regras, nenhuma', () => {
    expect(escolherRegra([], 'TRD', 'traducao', data)).toBeNull()
  })
})

describe('direcaoDoPar', () => {
  it('PT → EN é versão; EN → PT é tradução; EN → ES é tradução', () => {
    expect(direcaoDoPar('pt', 'en', 'pt')).toBe('versao')
    expect(direcaoDoPar('en', 'pt', 'pt')).toBe('traducao')
    expect(direcaoDoPar('en', 'es', 'pt')).toBe('traducao')
  })
})

describe('serviço', () => {
  it('chave e rótulo seguem o formulário do protótipo', () => {
    expect(chaveServico({ etapa: 'TRD', direcao: 'versao' })).toBe('TRD:versao')
    expect(chaveServico({ etapa: null, direcao: null })).toBe('*:')
    expect(rotuloServico({ etapa: 'REV', direcao: null })).toBe('Revisão')
    expect(rotuloServico({ etapa: 'TRD', direcao: null })).toBe('Tradução ou versão')
  })

  it('regra de outra etapa mostra o nome da etapa; sem nome, a sigla; sem etapa, "Qualquer etapa"', () => {
    expect(rotuloServico({ etapa: 'EDT', direcao: null }, { EDT: 'Editoração' })).toBe('Editoração')
    expect(rotuloServico({ etapa: 'EDT', direcao: null })).toBe('EDT')
    expect(rotuloServico({ etapa: null, direcao: null })).toBe('Qualquer etapa')
  })
})

describe('validarRegra e validarRegras', () => {
  it('lauda, palavra e fixo exigem valor; manual não', () => {
    expect(validarRegra(regra({ valor: null }))).toHaveLength(1)
    expect(validarRegra(regra({ unidade: 'palavra', valor: null }))).toHaveLength(1)
    expect(validarRegra(regra({ unidade: 'fixo', valor: null }))).toHaveLength(1)
    expect(validarRegra(regra({ unidade: 'manual', valor: null }))).toEqual([])
    expect(validarRegra(regra({ valor: 0 }))).toEqual([])
  })

  it('página precisa de valor ou de faixas', () => {
    expect(validarRegra(regra({ unidade: 'pagina', valor: null }))).toHaveLength(1)
    expect(validarRegra(regra({ unidade: 'pagina', valor: null, faixasDigital: faixas('1:12') }))).toEqual([])
    expect(validarRegra(regra({ unidade: 'pagina', valor: 50000 }))).toEqual([])
  })

  it('faixas só em página e faixas de físico exigem as digitais', () => {
    expect(validarRegra(regra({ faixasDigital: faixas('1:12') }))).toHaveLength(1)
    expect(validarRegra(regra({ unidade: 'pagina', valor: 50000, faixasFisico: faixas('1:12') }))).toHaveLength(1)
  })

  it('palavras por lauda e vigência', () => {
    expect(validarRegra(regra({ palavrasPorLauda: 0 }))).toHaveLength(1)
    expect(validarRegra(regra({ vigenteDesde: '2026-02-01', vigenteAte: '2026-01-01' }))).toHaveLength(1)
  })

  it('recusa dois valores abertos para o mesmo serviço, mas aceita vigências encerradas e desativadas', () => {
    expect(validarRegras([regra(), regra()])).toEqual(['Há mais de um valor para Tradução ou versão'])
    expect(validarRegras([regra(), regra({ direcao: 'versao' })])).toEqual([])
    expect(validarRegras([regra({ vigenteAte: '2024-12-31' }), regra({ vigenteDesde: '2025-01-01' })])).toEqual([])
    expect(validarRegras([regra(), regra({ ativo: false })])).toEqual([])
  })
})

describe('textoRegra e textoValores', () => {
  it('descreve cada unidade (valor com 2 casas e 4 só quando existem)', () => {
    expect(textoRegra(regra())).toBe('R$ 18,00 a lauda')
    expect(textoRegra(regra({ unidade: 'palavra', valor: 850 }))).toBe('R$ 0,085 por palavra')
    expect(textoRegra(regra({ unidade: 'fixo', valor: 1235000 }))).toBe('R$ 123,50 fixo')
    expect(textoRegra(regra({ unidade: 'manual', valor: null }))).toBe('informado pelo tradutor')
    expect(textoRegra(regra({ unidade: 'pagina', valor: 50000 }))).toBe('R$ 5,00 por página')
    expect(textoRegra(regra({ moeda: 'USD' }))).toBe('US$ 18,00 a lauda')
  })

  it('página com faixas mostra as faixas e o físico', () => {
    const r = regra({
      unidade: 'pagina',
      valor: null,
      faixasDigital: faixas('1:12 | +2'),
      faixasFisico: faixas('1:20'),
    })
    expect(textoRegra(r)).toBe('faixas: 1:12 | +2 (físico: 1:20)')
  })

  it('lista só as regras ativas com valor; sem nenhuma, "Define o valor a cada job"', () => {
    expect(textoValores([])).toEqual([TEXTO_SEM_VALORES])
    expect(textoValores([regra({ unidade: 'manual', valor: null })])).toEqual([TEXTO_SEM_VALORES])
    expect(textoValores([regra({ ativo: false })])).toEqual([TEXTO_SEM_VALORES])
    expect(textoValores([regra({ etapa: 'ASS' }), regra({ etapa: 'TRD', direcao: 'versao' })])).toEqual([
      'Assinatura: R$ 18,00 a lauda',
      'Versão: R$ 18,00 a lauda',
    ])
  })
})

describe('euro e dólar canadense', () => {
  it.each(['EUR', 'CAD'] as const)('o custo sai na moeda da regra (%s), inclusive zero', (moeda) => {
    expect(custoPorRegra(regra({ moeda }), { ...base, palavras: 180 })).toEqual({
      tipo: 'valor',
      centavos: 1800,
      moeda,
    })
    expect(custoPorRegra(regra({ moeda, valor: 0 }), { ...base, palavras: 180 })).toEqual({
      tipo: 'valor',
      centavos: 0,
      moeda,
    })
  })

  it('o resumo mostra o símbolo, também nas faixas', () => {
    expect(textoRegra(regra({ unidade: 'palavra', valor: 800, moeda: 'EUR' }))).toBe('€\u00a00,08 por palavra')
    expect(textoRegra(regra({ unidade: 'fixo', valor: 2000000, moeda: 'CAD' }))).toBe('CA$\u00a0200,00 fixo')
    const porPagina = { unidade: 'pagina', valor: null, faixasDigital: faixas('1:12') } as const
    expect(textoRegra(regra({ ...porPagina, moeda: 'EUR' }))).toMatch(/^faixas em €: /)
    expect(textoRegra(regra(porPagina))).toMatch(/^faixas: /)
  })
})
