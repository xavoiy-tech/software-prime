import { describe, expect, it } from 'vitest'
import {
  type ContextoDoCusto,
  type Custo,
  type CustoGravado,
  custoDaParte,
  custoDoRealizado,
  faltaPagar,
  lerCustoManual,
  type ParteParaCusto,
  PERFIS_DO_CUSTO,
  podeInformarCusto,
  situacaoDoCusto,
  textoDoAdiantado,
} from './custos'
import type { RegraCobranca } from './regrasCobranca'

const HOJE = '2026-12-08'

function parte(mudancas: Partial<ParteParaCusto> = {}): ParteParaCusto {
  return {
    parteId: 'p1',
    etapaCod: 'TRD',
    itemId: 'item1',
    servico: 'simples',
    destinoId: 'dest1',
    origemEtapa: 'gerada',
    executorId: 'ext1',
    executorExterno: true,
    concluidaEm: '2026-12-04',
    palavrasContadas: 1800,
    palavrasPrevistas: 1500,
    documentos: [],
    fisico: false,
    par: { origem: 'en', destino: 'pt' },
    ...mudancas,
  }
}

/** R$ 30,00 a lauda de 180 palavras, qualquer etapa e direção. */
function regra(mudancas: Partial<RegraCobranca> = {}): RegraCobranca {
  return {
    id: 'r1',
    etapa: null,
    direcao: null,
    unidade: 'lauda',
    valor: 300000,
    moeda: 'BRL',
    palavrasPorLauda: 180,
    faixasDigital: null,
    faixasFisico: null,
    vigenteDesde: null,
    vigenteAte: null,
    ativo: true,
    ...mudancas,
  }
}

function ctx(mudancas: Partial<ContextoDoCusto> = {}): ContextoDoCusto {
  return {
    regrasDoFornecedor: [regra()],
    cotacao: null,
    partesDaEtapa: [{ parteId: 'p1' }],
    partesDoJob: [],
    gravado: null,
    hoje: HOJE,
    ...mudancas,
  }
}

const cotacao = { destinoId: 'dest1', fornecedorId: 'ext1', valor: { centavos: 15000, moeda: 'BRL' as const } }

function gravado(mudancas: Partial<CustoGravado> = {}): CustoGravado {
  return {
    fornecedorId: 'ext1',
    valorManual: { centavos: 12000, moeda: 'BRL' },
    pago: false,
    valorFinal: { centavos: 12000, moeda: 'BRL' },
    ...mudancas,
  }
}

const peloValor = (centavos: number, origem: string, moeda = 'BRL') => ({
  tipo: 'valor',
  valor: { centavos, moeda },
  origem,
})

describe('custoDaParte pela regra de cobrança', () => {
  it('1.800 palavras a R$ 30,00 a lauda de 180 dão R$ 300,00', () => {
    expect(custoDaParte(parte(), ctx())).toEqual({ ...peloValor(30000, 'regra'), regraId: 'r1' })
  })

  it('sem palavras contadas, usa as previstas', () => {
    expect(custoDaParte(parte({ palavrasContadas: null }), ctx())).toMatchObject(peloValor(25000, 'regra'))
  })

  it('a regra mais específica vence a genérica, e a direção vem do par da etapa', () => {
    const regras = [
      regra(),
      regra({ id: 'trad', etapa: 'TRD', direcao: 'traducao', valor: 400000 }),
      regra({ id: 'vers', etapa: 'TRD', direcao: 'versao', valor: 500000 }),
    ]
    const c = ctx({ regrasDoFornecedor: regras })
    expect(custoDaParte(parte(), c)).toMatchObject({ ...peloValor(40000, 'regra'), regraId: 'trad' })
    expect(custoDaParte(parte({ par: { origem: 'pt', destino: 'en' } }), c)).toMatchObject({ regraId: 'vers' })
    expect(custoDaParte(parte({ par: null }), c)).toMatchObject({ regraId: 'trad' })
  })

  it('vale a regra vigente no dia da conclusão', () => {
    const regras = [
      regra({ id: 'antiga', vigenteAte: '2026-12-03' }),
      regra({ id: 'nova', valor: 360000, vigenteDesde: '2026-12-04' }),
    ]
    const c = ctx({ regrasDoFornecedor: regras })
    expect(custoDaParte(parte({ concluidaEm: '2026-12-04' }), c)).toMatchObject({ regraId: 'nova' })
    expect(custoDaParte(parte({ concluidaEm: '2026-12-03' }), c)).toMatchObject({ regraId: 'antiga' })
  })

  it('parte não concluída é prevista pela regra de hoje', () => {
    const regras = [regra({ id: 'antiga', vigenteAte: '2026-12-07' }), regra({ id: 'nova', vigenteDesde: HOJE })]
    expect(custoDaParte(parte({ concluidaEm: null }), ctx({ regrasDoFornecedor: regras }))).toMatchObject({
      regraId: 'nova',
    })
  })

  it('por página com faixas, a entrega física usa as faixas de físico', () => {
    const porPagina = regra({
      unidade: 'pagina',
      valor: null,
      faixasDigital: {
        patamares: [{ ate: 1, valorCentavos: 5000 }],
        acrescimos: [{ porPaginaCentavos: 1000, ate: null }],
      },
      faixasFisico: {
        patamares: [{ ate: 1, valorCentavos: 8000 }],
        acrescimos: [{ porPaginaCentavos: 2000, ate: null }],
      },
    })
    const c = ctx({ regrasDoFornecedor: [porPagina] })
    expect(custoDaParte(parte({ documentos: [1, 3] }), c)).toMatchObject(peloValor(12000, 'regra'))
    expect(custoDaParte(parte({ documentos: [1, 3], fisico: true }), c)).toMatchObject(peloValor(20000, 'regra'))
  })

  it('mostra o motivo quando não há valor calculado', () => {
    const semValor = (motivo: string) => ({ tipo: 'sem_valor', motivo })
    const com = (r: RegraCobranca) => ctx({ regrasDoFornecedor: [r] })
    expect(custoDaParte(parte(), ctx({ regrasDoFornecedor: [] }))).toEqual(semValor('sem_regra'))
    expect(custoDaParte(parte(), com(regra({ unidade: 'manual', valor: null })))).toEqual(semValor('regra_manual'))
    expect(custoDaParte(parte(), com(regra({ unidade: 'pagina' })))).toEqual(semValor('sem_dados'))
    expect(custoDaParte(parte({ palavrasContadas: null, palavrasPrevistas: null }), ctx())).toEqual(
      semValor('sem_dados'),
    )
  })

  it('valor fixo não precisa de palavras', () => {
    const c = ctx({ regrasDoFornecedor: [regra({ unidade: 'fixo', valor: 800000, moeda: 'BRL' })] })
    expect(custoDaParte(parte({ palavrasContadas: null, palavrasPrevistas: null }), c)).toMatchObject(
      peloValor(8000, 'regra', 'BRL'),
    )
  })
})

describe('custoDaParte pela cotação', () => {
  it('o fornecedor cotado recebe o valor da cotação, em reais', () => {
    expect(custoDaParte(parte(), ctx({ cotacao }))).toEqual(peloValor(15000, 'cotacao', 'BRL'))
  })

  it('outro executor ou outro destino vão pela regra', () => {
    expect(custoDaParte(parte({ executorId: 'ext2' }), ctx({ cotacao }))).toMatchObject({ origem: 'regra' })
    expect(custoDaParte(parte({ destinoId: 'dest2' }), ctx({ cotacao }))).toMatchObject({ origem: 'regra' })
  })

  it('etapa dividida não usa a cotação', () => {
    const c = ctx({ cotacao, partesDaEtapa: [{ parteId: 'p1' }, { parteId: 'p2' }] })
    expect(custoDaParte(parte(), c)).toEqual({ tipo: 'sem_valor', motivo: 'cotacao_dividida' })
  })

  it('a cotação não é paga de novo na revisão de uma tradução', () => {
    expect(custoDaParte(parte({ etapaCod: 'REV' }), ctx({ cotacao }))).toMatchObject({ origem: 'regra' })
  })

  it('na revisão e na transcrição, a cotação vale para a REV', () => {
    for (const servico of ['revisao', 'transcricao'] as const) {
      expect(custoDaParte(parte({ etapaCod: 'REV', servico }), ctx({ cotacao }))).toMatchObject({ origem: 'cotacao' })
    }
  })
})

describe('custoDaParte informado à mão e pago', () => {
  it('o valor informado vence a cotação, a regra e a correção', () => {
    const c = ctx({ cotacao, gravado: gravado() })
    expect(custoDaParte(parte(), c)).toEqual(peloValor(12000, 'manual'))
    expect(custoDaParte(parte({ origemEtapa: 'correcao' }), c)).toEqual(peloValor(12000, 'manual'))
  })

  it('zero informado vale zero', () => {
    const c = ctx({ gravado: gravado({ valorManual: { centavos: 0, moeda: 'BRL' } }) })
    expect(custoDaParte(parte(), c)).toEqual(peloValor(0, 'manual'))
  })

  it('valor informado para outro fornecedor é ignorado', () => {
    const c = ctx({ gravado: gravado({ fornecedorId: 'ext9' }) })
    expect(custoDaParte(parte(), c)).toMatchObject(peloValor(30000, 'regra'))
  })

  it('linha gravada sem valor manual e sem pagamento é recalculada', () => {
    const c = ctx({ gravado: gravado({ valorManual: null }) })
    expect(custoDaParte(parte(), c)).toMatchObject(peloValor(30000, 'regra'))
  })

  it('pago não muda com regra nova nem com troca do executor', () => {
    const pago = gravado({ valorManual: null, pago: true, valorFinal: { centavos: 25000, moeda: 'BRL' } })
    const c = ctx({ gravado: pago, regrasDoFornecedor: [regra({ valor: 990000 })] })
    expect(custoDaParte(parte(), c)).toEqual(peloValor(25000, 'pago', 'BRL'))
    expect(custoDaParte(parte({ executorId: null }), c)).toEqual(peloValor(25000, 'pago', 'BRL'))
  })
})

describe('custoDaParte sem custo', () => {
  it('equipe interna e parte sem executor não têm custo de fornecedor', () => {
    expect(custoDaParte(parte({ executorExterno: false }), ctx())).toEqual({ tipo: 'nao_se_aplica' })
    expect(custoDaParte(parte({ executorId: null }), ctx())).toEqual({ tipo: 'nao_se_aplica' })
  })

  it('correção ao tradutor custa zero, mesmo com cotação', () => {
    for (const origemEtapa of ['correcao', 'rodada'] as const) {
      expect(custoDaParte(parte({ origemEtapa }), ctx({ cotacao }))).toEqual(peloValor(0, 'correcao'))
    }
  })

  const assinatura = parte({ parteId: 'ass', etapaCod: 'ASS', servico: 'juramentada' })
  const trd = { parteId: 'p1', etapaCod: 'TRD', itemId: 'item1', executorId: 'ext1' }

  it('assinatura de quem traduziu o mesmo item é gratuita, mesmo sem regra', () => {
    const c = ctx({ partesDoJob: [trd], regrasDoFornecedor: [] })
    expect(custoDaParte(assinatura, c)).toEqual(peloValor(0, 'assinatura'))
  })

  it('tradução de outro item ou de outra pessoa não isenta a assinatura', () => {
    const outroItem = ctx({ partesDoJob: [{ ...trd, itemId: 'item2' }] })
    const outraPessoa = ctx({ partesDoJob: [{ ...trd, executorId: 'ext2' }] })
    expect(custoDaParte(assinatura, outroItem)).toMatchObject({ origem: 'regra' })
    expect(custoDaParte(assinatura, outraPessoa)).toMatchObject({ origem: 'regra' })
  })
})

describe('custoDoRealizado (interpretação e apostilamento)', () => {
  const realizado = {
    prontoMarcado: true,
    valor: { centavos: 90000, moeda: 'BRL' as const },
    fornecedorId: 'ext1',
    gravado: null,
  }

  it('antes do "Realizado" não há custo', () => {
    expect(custoDoRealizado({ ...realizado, prontoMarcado: false })).toEqual({ tipo: 'nao_se_aplica' })
  })

  it('depois, vale o valor do orçamento, em reais', () => {
    expect(custoDoRealizado(realizado)).toEqual(peloValor(90000, 'cotacao', 'BRL'))
  })

  it('sem fornecedor externo não há custo; sem valor no orçamento fica a informar', () => {
    expect(custoDoRealizado({ ...realizado, fornecedorId: null })).toEqual({ tipo: 'nao_se_aplica' })
    expect(custoDoRealizado({ ...realizado, valor: null })).toEqual({ tipo: 'sem_valor', motivo: 'sem_dados' })
  })

  it('o valor informado vence o do orçamento, e o pago não muda', () => {
    expect(custoDoRealizado({ ...realizado, gravado: gravado() })).toEqual(peloValor(12000, 'manual'))
    expect(custoDoRealizado({ ...realizado, gravado: gravado({ fornecedorId: 'ext9' }) })).toMatchObject({
      origem: 'cotacao',
    })
    expect(custoDoRealizado({ ...realizado, gravado: gravado({ pago: true }) })).toEqual(peloValor(12000, 'pago'))
  })
})

describe('situacaoDoCusto', () => {
  const comValor: Custo = { tipo: 'valor', valor: { centavos: 100, moeda: 'BRL' }, origem: 'regra' }
  const semValor: Custo = { tipo: 'sem_valor', motivo: 'sem_regra' }

  it('em produção, a informar, a pagar e pago', () => {
    expect(situacaoDoCusto({ concluida: false, pago: false, custo: comValor })).toBe('em produção')
    expect(situacaoDoCusto({ concluida: false, pago: false, custo: semValor })).toBe('em produção')
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: semValor })).toBe('a informar')
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: comValor })).toBe('a pagar')
    expect(situacaoDoCusto({ concluida: true, pago: true, custo: comValor })).toBe('pago')
  })

  it('sem custo de fornecedor ou com custo zero não há situação', () => {
    const zerado: Custo = { tipo: 'valor', valor: { centavos: 0, moeda: 'BRL' }, origem: 'correcao' }
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: { tipo: 'nao_se_aplica' } })).toBeNull()
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: zerado })).toBeNull()
  })

  it('adiantado (T-198): falta o resto = a pagar; cobriu tudo ou passou = pago; aberta continua em produção', () => {
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: comValor, adiantado: 60 })).toBe('a pagar')
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: comValor, adiantado: 100 })).toBe('pago')
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: comValor, adiantado: 130 })).toBe('pago')
    expect(situacaoDoCusto({ concluida: false, pago: false, custo: comValor, adiantado: 100 })).toBe('em produção')
    expect(situacaoDoCusto({ concluida: true, pago: false, custo: semValor, adiantado: 60 })).toBe('a informar')
  })
})

describe('lerCustoManual', () => {
  it('lê com vírgula e ponto de milhar; zero vale', () => {
    expect(lerCustoManual('1.234,56')).toEqual({ ok: true, centavos: 123456 })
    expect(lerCustoManual('0')).toEqual({ ok: true, centavos: 0 })
  })

  it('recusa vazio, negativo, texto e casas a mais', () => {
    const negativoOuVazio = { ok: false, mensagem: 'Informe um valor maior ou igual a zero.' }
    expect(lerCustoManual('-5')).toEqual(negativoOuVazio)
    expect(lerCustoManual('  ')).toEqual(negativoOuVazio)
    expect(lerCustoManual('abc')).toEqual({ ok: false, mensagem: 'Valor inválido' })
    expect(lerCustoManual('1,234')).toEqual({ ok: false, mensagem: 'Use no máximo 2 casas decimais' })
  })
})

describe('podeInformarCusto', () => {
  it('só coordenação e financeiro', () => {
    expect(PERFIS_DO_CUSTO).toEqual(['coordenacao', 'financeiro'])
    expect(podeInformarCusto('coordenacao')).toBe(true)
    expect(podeInformarCusto('financeiro')).toBe(true)
    expect(podeInformarCusto('comercial')).toBe(false)
    expect(podeInformarCusto('executor')).toBe(false)
    expect(podeInformarCusto(null)).toBe(false)
  })
})

describe('faltaPagar e textoDoAdiantado (T-198)', () => {
  const de = (centavos: number, origem: 'regra' | 'pago' = 'regra'): Custo => ({
    tipo: 'valor',
    valor: { centavos, moeda: 'BRL' },
    origem,
  })
  const semValor: Custo = { tipo: 'sem_valor', motivo: 'sem_regra' }
  const texto = (custo: Custo, adiantado: number) => textoDoAdiantado(custo, adiantado).replaceAll('\u00a0', ' ')

  it('falta o valor menos o adiantado, nunca negativo; o que passou é "a mais"', () => {
    expect(faltaPagar(de(100000))).toEqual({ falta: 100000, aMais: 0 })
    expect(faltaPagar(de(100000), 50000)).toEqual({ falta: 50000, aMais: 0 })
    expect(faltaPagar(de(100000), 100000)).toEqual({ falta: 0, aMais: 0 })
    expect(faltaPagar(de(40000), 50000)).toEqual({ falta: 0, aMais: 10000 })
    // Centavos: 333,33 + 333,33 + 333,34 fecham R$ 1.000,00 exatos.
    expect(faltaPagar(de(100000), 33333 + 33333)).toEqual({ falta: 33334, aMais: 0 })
    expect(faltaPagar(de(100000), 33333 + 33333 + 33334)).toEqual({ falta: 0, aMais: 0 })
  })

  it('pago não falta nada; sem valor não se sabe quanto falta', () => {
    expect(faltaPagar(de(100000, 'pago'), 50000)).toEqual({ falta: 0, aMais: 0 })
    expect(faltaPagar(semValor, 50000)).toEqual({ falta: null, aMais: 0 })
    expect(faltaPagar({ tipo: 'nao_se_aplica' })).toEqual({ falta: 0, aMais: 0 })
  })

  it('os textos da tela', () => {
    expect(texto(de(100000), 50000)).toBe('Adiantado R$ 500,00 · falta R$ 500,00')
    expect(texto(de(40000), 50000)).toBe('Adiantado a mais: R$ 100,00')
    expect(texto(semValor, 50000)).toBe('Adiantado R$ 500,00')
    expect(texto(de(100000), 0)).toBe('')
    expect(textoDoAdiantado(de(100000), 50000, true).replaceAll('\u00a0', ' ')).toBe('Adiantado R$ 500,00')
    expect(texto(de(100000, 'pago'), 50000)).toBe('')
  })
})
