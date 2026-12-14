import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  acompanharSugestao,
  alertaPrazoAntesDaSugestao,
  avisoFeriados,
  datasDoPrazo,
  decomposicaoSugestao,
  diasDoPrazo,
  diasPrazoLegado,
  ehSoInterpretacao,
  faltaNoPrazo,
  horaAoDefinirHorario,
  type ItemParaPrazo,
  infoFornecedor,
  mensagemFaltaNoPrazo,
  type ParametrosPrazo,
  prazoNaAprovacao,
  prazoSoInterpretacao,
  prazosDasOpcoes,
  rotuloDiasUteis,
  type SugestaoPrazo,
  sugerirPrazo,
  textoInfoFornecedor,
  textoPrazoCliente,
  textoSugestao,
  validarParametros,
} from './prazo-orcamento'

// Padrões de docs/14 §4.13 (só no teste: em produção vêm de configuracao_empresa).
const P: ParametrosPrazo = {
  laudasPorDia: 20,
  paginasPorDia: 30,
  minutosPorDia: 5,
  folgaPrazoClienteDu: 1,
  horaPadrao: '18:00',
}
const cal = criarCalendario()
const SABADO = '2026-12-05'
const SEXTA = '2026-12-04'

const interno = { externo: false, fornecedorPrazoDu: null }
const externo = { externo: true, fornecedorPrazoDu: 5 }

function item(parcial: Partial<ItemParaPrazo> = {}): ItemParaPrazo {
  return {
    servico: 'simples',
    palavras: null,
    formatacao: null,
    paginas: null,
    segundosVideo: 0,
    destinos: [interno],
    extras: [],
    ...parcial,
  }
}

function calculada(s: SugestaoPrazo) {
  if (s.tipo !== 'calculada') throw new Error(`esperava calculada, veio ${s.tipo}`)
  return s
}

const sugerir = (itens: ItemParaPrazo[], hoje = SEXTA) => sugerirPrazo(itens, P, hoje, cal)

describe('parâmetros e rótulos', () => {
  it('rótulo de dias úteis no singular e no plural', () => {
    expect(rotuloDiasUteis(1)).toBe('1 dia útil')
    expect(rotuloDiasUteis(2)).toBe('2 dias úteis')
  })

  it('recusa parâmetros inválidos', () => {
    expect(() => validarParametros({ ...P, laudasPorDia: 0 })).toThrow(RangeError)
    expect(() => validarParametros({ ...P, paginasPorDia: 1.5 })).toThrow(RangeError)
    expect(() => validarParametros({ ...P, folgaPrazoClienteDu: -1 })).toThrow(RangeError)
    expect(() => validarParametros({ ...P, horaPadrao: '25:00' })).toThrow(RangeError)
    expect(validarParametros(P)).toBe(P)
  })
})

describe('base de contagem e feriados', () => {
  it('hoje sábado: conta a partir de segunda; 2 d.u. → quarta', () => {
    expect(datasDoPrazo({ tipo: 'fatal', dias: 2, data: null, hora: null }, P, SABADO, cal).prazo).toBe('2026-12-09')
  })

  it('Sexta-feira Santa não conta no prazo', () => {
    expect(datasDoPrazo({ tipo: 'fatal', dias: 2, data: null, hora: null }, P, '2026-04-02', cal).prazo).toBe(
      '2026-04-07',
    )
  })

  it('aviso de um feriado no período', () => {
    expect(avisoFeriados('2026-04-02', '2026-04-07', cal)).toBe(
      '⚠ Feriado no período: Sexta-feira Santa (03/04/2026, sexta) — esse dia não conta no prazo.',
    )
  })

  it('aviso de dois feriados no período, no plural', () => {
    expect(avisoFeriados('2026-10-30', '2026-12-28', cal)).toBe(
      '⚠ Feriados no período: Finados (02/11/2026, segunda), Natal (25/12/2026, sexta) — esses dias não contam no prazo.',
    )
  })

  it('aviso do Carnaval lista os dois dias no plural (T-154)', () => {
    expect(avisoFeriados('2027-02-05', '2027-02-10', cal)).toBe(
      '⚠ Feriados no período: Carnaval (08/02/2027, segunda), Carnaval (09/02/2027, terça) — esses dias não contam no prazo.',
    )
  })

  it('feriado extra cadastrado aparece no aviso e não conta no prazo', () => {
    const comExtra = criarCalendario([{ data: '2026-12-08', nome: 'Feriado municipal' }])
    expect(avisoFeriados(SABADO, '2026-12-10', comExtra)).toBe(
      '⚠ Feriado no período: Feriado municipal (08/12/2026, terça) — esse dia não conta no prazo.',
    )
    expect(datasDoPrazo({ tipo: 'fatal', dias: 2, data: null, hora: null }, P, SABADO, comExtra).prazo).toBe(
      '2026-12-10',
    )
  })

  it('feriado em fim de semana não aparece; sem prazo ou sem feriado → nulo', () => {
    expect(avisoFeriados('2027-04-29', '2027-05-04', cal)).toBeNull()
    expect(avisoFeriados(SABADO, null, cal)).toBeNull()
    expect(avisoFeriados(SABADO, SABADO, cal)).toBeNull()
  })
})

describe('sugestão: laudas', () => {
  it('100 palavras → 1 dia (mínimo)', () => {
    expect(calculada(sugerir([item({ palavras: 100 })])).dias.traducao).toBe(1)
  })

  it('2.782 palavras = 20,00 laudas → 1 dia (sem erro de arredondamento)', () => {
    const s = calculada(sugerir([item({ palavras: 2782 })]))
    expect(s.laudasCentesimos).toBe(2000)
    expect(s.dias.traducao).toBe(1)
  })

  it('2.800 palavras (pouco mais de 20 laudas) → 2 dias', () => {
    expect(calculada(sugerir([item({ palavras: 2800 })])).dias.traducao).toBe(2)
  })

  it('laudas somam uma vez por destino: 3.000 palavras × 2 destinos = 43,12 laudas → 3 dias', () => {
    const s = calculada(sugerir([item({ palavras: 3000, destinos: [interno, interno] })]))
    expect(s.laudasCentesimos).toBe(4312)
    expect(s.dias.traducao).toBe(3)
  })

  it('destino com fornecedor externo não entra na conta: o prazo passa a ser manual', () => {
    expect(sugerir([item({ palavras: 3000, destinos: [interno, externo] })])).toEqual({ tipo: 'manual_fornecedor' })
  })

  it('soma laudas de itens diferentes; juramentada e revisão também contam laudas', () => {
    const s = calculada(
      sugerir([item({ servico: 'juramentada', palavras: 2782 }), item({ servico: 'revisao', palavras: 2782 })]),
    )
    expect(s.laudasCentesimos).toBe(4000)
    expect(s.dias.traducao).toBe(2)
  })
})

describe('sugestão: formatação', () => {
  it('diagramação 31 páginas com 2 destinos → 2 dias (não multiplica)', () => {
    const s = calculada(sugerir([item({ formatacao: 'diagramacao', paginas: 31, destinos: [interno, interno] })]))
    expect(s.paginas).toBe(31)
    expect(s.dias.formatacao).toBe(2)
  })

  it('editoração 20 páginas com 2 destinos = 40 páginas → 2 dias', () => {
    const s = calculada(sugerir([item({ formatacao: 'editoracao', paginas: 20, destinos: [interno, interno] })]))
    expect(s.paginas).toBe(40)
    expect(s.dias.formatacao).toBe(2)
  })

  it('certificada conta formatação', () => {
    expect(calculada(sugerir([item({ servico: 'certificada', formatacao: 'diagramacao', paginas: 10 })])).paginas).toBe(
      10,
    )
  })

  it('formatação em juramentada ou revisão não conta; imagens diagramadas não conta', () => {
    expect(sugerir([item({ servico: 'juramentada', formatacao: 'diagramacao', paginas: 40 })])).toEqual({
      tipo: 'sem_dados',
    })
    expect(sugerir([item({ servico: 'revisao', formatacao: 'editoracao', paginas: 40 })])).toEqual({
      tipo: 'sem_dados',
    })
    expect(sugerir([item({ formatacao: 'imagens_diagramadas', paginas: 40 })])).toEqual({ tipo: 'sem_dados' })
  })
})

describe('sugestão: vídeo', () => {
  it('4 min 30 s × 2 destinos = 9 min → 2 dias; vídeo não soma laudas', () => {
    const s = calculada(
      sugerir([item({ servico: 'video', palavras: 5000, segundosVideo: 270, destinos: [interno, interno] })]),
    )
    expect(s.segundosVideo).toBe(540)
    expect(s.dias.video).toBe(2)
    expect(s.laudasCentesimos).toBe(0)
    expect(s.dias.traducao).toBe(0)
  })

  it('exatamente 5 min → 1 dia', () => {
    expect(calculada(sugerir([item({ servico: 'video', segundosVideo: 300 })])).dias.video).toBe(1)
  })
})

describe('sugestão: extras', () => {
  const cdt = (diasUteis: number | null) => ({ tipo: 'cdt' as const, diasUteis })

  it('CDT 2 num item e 3 noutro → vale o maior (3)', () => {
    const s = calculada(sugerir([item({ palavras: 100, extras: [cdt(2)] }), item({ palavras: 100, extras: [cdt(3)] })]))
    expect(s.dias.cdt).toBe(3)
    expect(s.total).toBe(1 + 3)
  })

  it('CDT 2 + apostilamento 1 → +3 (tipos se somam)', () => {
    const s = calculada(sugerir([item({ palavras: 100, extras: [cdt(2), { tipo: 'apostila', diasUteis: 1 }] })]))
    expect(s.total).toBe(1 + 3)
  })

  it('CDT marcado sem dias em todos os itens → falta (mesmo sem palavras)', () => {
    expect(sugerir([item({ extras: [cdt(null)] }), item({ extras: [cdt(null)] })])).toEqual({
      tipo: 'falta_dias_extra',
      faltam: ['cdt'],
    })
  })

  it('CDT com dias num item e vazio noutro → usa o que tem', () => {
    expect(
      calculada(sugerir([item({ palavras: 100, extras: [cdt(2)] }), item({ extras: [cdt(null)] })])).dias.cdt,
    ).toBe(2)
  })

  it('envio por Motoboy sem dias não bloqueia; Correios ou Sedex sem dias bloqueia', () => {
    const motoboy = { tipo: 'envio' as const, diasUteis: null, descricao: 'Motoboy' }
    expect(sugerir([item({ palavras: 100, extras: [motoboy] })]).tipo).toBe('calculada')
    const correios = { tipo: 'envio' as const, diasUteis: null, descricao: 'Correios' }
    expect(sugerir([item({ palavras: 100, extras: [correios] })])).toEqual({
      tipo: 'falta_dias_extra',
      faltam: ['correios'],
    })
    const sedex = { tipo: 'envio' as const, diasUteis: 2, descricao: 'Sedex' }
    expect(calculada(sugerir([item({ palavras: 100, extras: [sedex] })])).dias.correios).toBe(2)
  })

  it('etiqueta e taxa de serviço não contam', () => {
    const s = calculada(
      sugerir([
        item({
          palavras: 100,
          extras: [
            { tipo: 'etiqueta', diasUteis: null },
            { tipo: 'taxa_servico', diasUteis: 4 },
          ],
        }),
      ]),
    )
    expect(s.total).toBe(1)
  })

  it('dias negativos do extra são recusados', () => {
    expect(() => sugerir([item({ palavras: 100, extras: [cdt(-1)] })])).toThrow(RangeError)
  })
})

describe('sugestão: ordem das saídas', () => {
  it('destino externo + extra sem dias → manual (vem antes da falta)', () => {
    expect(sugerir([item({ palavras: 100, destinos: [externo], extras: [{ tipo: 'cdt', diasUteis: null }] })])).toEqual(
      { tipo: 'manual_fornecedor' },
    )
  })

  it('interpretação com destino externo não torna o prazo manual', () => {
    expect(sugerir([item({ servico: 'interpretacao', destinos: [externo] }), item({ palavras: 100 })]).tipo).toBe(
      'calculada',
    )
  })

  it('sem palavras, páginas e vídeo → sem dados; só apostilamento → sem dados', () => {
    expect(sugerir([item()])).toEqual({ tipo: 'sem_dados' })
    expect(sugerir([])).toEqual({ tipo: 'sem_dados' })
    expect(
      sugerir([item({ servico: 'apostilamento', palavras: 500, extras: [{ tipo: 'apostila', diasUteis: 2 }] })]),
    ).toEqual({ tipo: 'sem_dados' })
  })

  it('total e data: tradução + formatação + vídeo + extras, a partir da base', () => {
    const s = calculada(
      sugerir(
        [
          item({ palavras: 2782, formatacao: 'diagramacao', paginas: 10, extras: [{ tipo: 'cdt', diasUteis: 2 }] }),
          item({ servico: 'video', segundosVideo: 60 }),
        ],
        SABADO,
      ),
    )
    expect(s.dias).toEqual({
      traducao: 1,
      formatacao: 1,
      video: 1,
      cdt: 2,
      apostila: 0,
      reconhecimento: 0,
      correios: 0,
    })
    expect(s.total).toBe(5)
    expect(s.data).toBe('2026-12-14')
  })

  it('a entrada não tem moeda nem valor: campos a mais não mudam a sugestão', () => {
    const base = item({ palavras: 3000 })
    const comMoeda = { ...base, moeda: 'USD', valorCentavos: 0 } as ItemParaPrazo
    expect(sugerir([comMoeda])).toEqual(sugerir([base]))
  })
})

describe('textos da sugestão', () => {
  it('decomposição na ordem do protótipo', () => {
    const s = calculada(
      sugerir([
        item({
          palavras: 3000,
          destinos: [interno, interno],
          formatacao: 'diagramacao',
          paginas: 10,
          extras: [
            { tipo: 'cdt', diasUteis: 2 },
            { tipo: 'reconhecimento_firma', diasUteis: 1 },
            { tipo: 'envio', diasUteis: 3, descricao: 'Correios' },
          ],
        }),
        item({ servico: 'video', segundosVideo: 60 }),
      ]),
    )
    expect(decomposicaoSugestao(s)).toBe(
      'Tradução e revisão: 3 dias úteis · Vídeo: 1 dia útil · Diagramação/editoração: 1 dia útil · CDT: 2 dias úteis · Reconhecimento de firma: 1 dia útil · Envio pelos Correios: 3 dias úteis',
    )
    expect(textoSugestao(s)).toBe('Sugestão do sistema: 11 dias úteis')
    expect(decomposicaoSugestao({ tipo: 'sem_dados' })).toBe('')
  })

  it('mensagens de falta e sem dados; com tradutor externo a tela não diz nada', () => {
    expect(textoSugestao({ tipo: 'manual_fornecedor' })).toBeNull()
    expect(textoSugestao({ tipo: 'falta_dias_extra', faltam: ['cdt'] })).toBe(
      'Sugestão de prazo: informe quantos dias úteis a mais CDT acrescenta (campo "+ dias úteis" na entrega).',
    )
    expect(textoSugestao({ tipo: 'falta_dias_extra', faltam: ['cdt', 'correios'] })).toBe(
      'Sugestão de prazo: informe quantos dias úteis a mais CDT e o envio pelos Correios acrescentam (campo "+ dias úteis" na entrega).',
    )
    expect(textoSugestao({ tipo: 'falta_dias_extra', faltam: ['cdt', 'apostila', 'reconhecimento_firma'] })).toBe(
      'Sugestão de prazo: informe quantos dias úteis a mais CDT, Apostilamento e Reconhecimento de firma acrescentam (campo "+ dias úteis" na entrega).',
    )
    expect(textoSugestao({ tipo: 'sem_dados' })).toBe(
      'Sugestão de prazo: informe as palavras (ou a duração dos vídeos) dos serviços.',
    )
  })
})

describe('tipos de prazo e texto ao cliente', () => {
  const texto = (e: Partial<Parameters<typeof textoPrazoCliente>[0]>, p = P) =>
    textoPrazoCliente({ tipo: null, prazoDias: null, prazo: null, prazoHora: null, soInterpretacao: false, ...e }, p)

  it('ideal 2: prazo base+2, cliente base+3, "2-3 dias úteis após a aprovação"', () => {
    expect(datasDoPrazo({ tipo: 'ideal', dias: 2, data: null, hora: '10:00' }, P, SABADO, cal)).toEqual({
      prazo: '2026-12-09',
      prazoHora: null,
      prazoDias: 2,
      prazoCliente: '2026-12-10',
      prazoClienteDias: 3,
    })
    expect(texto({ tipo: 'ideal', prazoDias: 2 })).toBe('2-3 dias úteis após a aprovação')
  })

  it('fatal 1: cliente = prazo, "1 dia útil após a aprovação"; hora ignorada', () => {
    expect(datasDoPrazo({ tipo: 'fatal', dias: 1, data: null, hora: '10:00' }, P, SABADO, cal)).toEqual({
      prazo: '2026-12-08',
      prazoHora: null,
      prazoDias: 1,
      prazoCliente: '2026-12-08',
      prazoClienteDias: 1,
    })
    expect(texto({ tipo: 'fatal', prazoDias: 1 })).toBe('1 dia útil após a aprovação')
    expect(texto({ tipo: 'fatal', prazoDias: 4 })).toBe('4 dias úteis após a aprovação')
  })

  it('data com e sem hora; data vazia → "a combinar"', () => {
    expect(datasDoPrazo({ tipo: 'data', dias: 3, data: '2026-12-15', hora: '18:00' }, P, SABADO, cal)).toEqual({
      prazo: '2026-12-15',
      prazoHora: '18:00',
      prazoDias: null,
      prazoCliente: '2026-12-15',
      prazoClienteDias: null,
    })
    expect(texto({ tipo: 'data', prazo: '2026-12-15', prazoHora: '18:00' })).toBe('até 15/12/2026 às 18:00')
    expect(texto({ tipo: 'data', prazo: '2026-12-15' })).toBe('até 15/12/2026')
    expect(texto({ tipo: 'data' })).toBe('a combinar')
    expect(datasDoPrazo({ tipo: 'data', dias: null, data: null, hora: '18:00' }, P, SABADO, cal).prazo).toBeNull()
  })

  it('ideal ou fatal sem dias → prazos vazios; sem tipo → vazios', () => {
    expect(datasDoPrazo({ tipo: 'ideal', dias: null, data: null, hora: null }, P, SABADO, cal).prazo).toBeNull()
    expect(datasDoPrazo({ tipo: null, dias: 2, data: null, hora: null }, P, SABADO, cal).prazo).toBeNull()
  })

  it('folga 2 (parâmetro) muda o cliente para base+4 e o texto', () => {
    const p2 = { ...P, folgaPrazoClienteDu: 2 }
    expect(datasDoPrazo({ tipo: 'ideal', dias: 2, data: null, hora: null }, p2, SABADO, cal).prazoCliente).toBe(
      '2026-12-11',
    )
    expect(texto({ tipo: 'ideal', prazoDias: 2 }, p2)).toBe('3-4 dias úteis após a aprovação')
  })

  it('ideal com folga 0 e 1 dia → singular', () => {
    expect(texto({ tipo: 'ideal', prazoDias: 1 }, { ...P, folgaPrazoClienteDu: 0 })).toBe('1 dia útil após a aprovação')
  })

  it('só interpretação: sem texto', () => {
    expect(texto({ tipo: 'data', prazo: '2026-12-10', soInterpretacao: true })).toBeNull()
  })

  it('hora ao marcar horário: sugere a hora padrão', () => {
    expect(horaAoDefinirHorario(null, P)).toBe('18:00')
    expect(horaAoDefinirHorario('09:30', P)).toBe('09:30')
  })
})

describe('acompanhar a sugestão', () => {
  const sug = calculada(sugerirPrazo([item({ palavras: 3000 })], P, SABADO, cal))

  it('não digitado → dias da sugestão; digitado 5 → 5; digitado e apagado → sugestão', () => {
    expect(diasDoPrazo({ manual: false, diasInformados: 7 }, sug)).toBe(2)
    expect(diasDoPrazo({ manual: true, diasInformados: 5 }, sug)).toBe(5)
    expect(diasDoPrazo({ manual: true, diasInformados: null }, sug)).toBe(2)
  })

  it('sem sugestão calculada → o que foi informado, ou nulo', () => {
    expect(diasDoPrazo({ manual: false, diasInformados: 4 }, { tipo: 'manual_fornecedor' })).toBe(4)
    expect(diasDoPrazo({ manual: false, diasInformados: null }, { tipo: 'sem_dados' })).toBeNull()
    expect(diasDoPrazo({ manual: true, diasInformados: 0 }, null)).toBeNull()
  })

  it('tipo data: valor igual à última sugestão muda junto', () => {
    expect(acompanharSugestao('2026-12-09', '2026-12-09', '2026-12-11')).toEqual({
      data: '2026-12-11',
      ultimoAutomatico: '2026-12-11',
      atualizado: true,
      mensagem: 'Prazo atualizado para 11/12/2026 conforme a nova sugestão.',
    })
  })

  it('tipo data: valor digitado diferente não muda', () => {
    expect(acompanharSugestao('2026-12-20', '2026-12-09', '2026-12-11')).toEqual({
      data: '2026-12-20',
      ultimoAutomatico: '2026-12-09',
      atualizado: false,
      mensagem: null,
    })
    expect(acompanharSugestao('2026-12-09', '2026-12-09', '2026-12-09').atualizado).toBe(false)
    expect(acompanharSugestao('2026-12-09', '2026-12-09', null).atualizado).toBe(false)
  })
})

describe('só interpretação', () => {
  it('prazo = primeiro evento por data e início, tipo data', () => {
    expect(
      prazoSoInterpretacao([
        { data: '2026-12-12', inicio: '14:00' },
        { data: null, inicio: '08:00' },
        { data: '2026-12-10', inicio: '09:00' },
        { data: '2026-12-10', inicio: '13:00' },
      ]),
    ).toEqual({ tipo: 'data', prazo: '2026-12-10', prazoHora: '09:00' })
  })

  it('nenhum evento com data → nulo; evento sem início → sem hora', () => {
    expect(prazoSoInterpretacao([{ data: null, inicio: '10:00' }])).toBeNull()
    expect(prazoSoInterpretacao([])).toBeNull()
    expect(prazoSoInterpretacao([{ data: '2026-12-10', inicio: null }])?.prazoHora).toBeNull()
  })

  it('interpretação junto com tradução não é só interpretação', () => {
    expect(ehSoInterpretacao([{ servico: 'interpretacao' }, { servico: 'interpretacao' }])).toBe(true)
    expect(ehSoInterpretacao([{ servico: 'interpretacao' }, { servico: 'simples' }])).toBe(false)
    expect(ehSoInterpretacao([])).toBe(false)
  })
})

describe('fornecedor externo', () => {
  it('5 d.u. com hoje sábado → 14/12/2026', () => {
    const info = infoFornecedor(5, null, SABADO, cal)
    expect(info).toEqual({ dias: 5, data: '2026-12-14', prazoOrcamento: null, prazoNaoPosterior: false })
    expect(info && textoInfoFornecedor(info)).toEqual({
      texto:
        'Fornecedor entrega em 5 dias úteis (se aprovado hoje, 14/12/2026). Defina o prazo ao cliente com folga para revisão e possíveis atrasos.',
      aviso: null,
    })
  })

  it('prazo do orçamento igual à entrega → aviso; posterior → sem aviso', () => {
    const aviso = (prazo: string) => {
      const info = infoFornecedor(5, prazo, SABADO, cal)
      return info ? textoInfoFornecedor(info).aviso : undefined
    }
    expect(aviso('2026-12-14')).toBe('O prazo do orçamento (14/12/2026) não é posterior à entrega do fornecedor.')
    expect(aviso('2026-12-15')).toBeNull()
  })

  it('1 d.u. no singular; sem prazo do fornecedor não há informação', () => {
    const info = infoFornecedor(1, null, SABADO, cal)
    expect(info && textoInfoFornecedor(info).texto).toContain('Fornecedor entrega em 1 dia útil')
    expect(infoFornecedor(null, '2026-12-15', SABADO, cal)).toBeNull()
  })
})

describe('opções', () => {
  // 2.800 palavras → 2 d.u.; 6.000 palavras → 43,13 laudas → 3 d.u. + CDT 1 = 4 d.u.
  const op1 = { itens: [item({ palavras: 2800 })], manual: false, diasInformados: null }
  const op2 = {
    itens: [item({ palavras: 6000, extras: [{ tipo: 'cdt' as const, diasUteis: 1 }] })],
    manual: false,
    diasInformados: null,
  }

  it('cada opção com a sua sugestão; prazo geral = maior data', () => {
    const r = prazosDasOpcoes([op1, op2], 'ideal', P, SABADO, cal)
    expect(r.opcoes.map((o) => o.dias)).toEqual([2, 4])
    expect(r.opcoes.map((o) => o.prazo)).toEqual(['2026-12-09', '2026-12-11'])
    expect(r.opcoes.map((o) => o.clienteDias)).toEqual([3, 5])
    expect(r.prazoGeral).toBe('2026-12-11')
  })

  it('opção com dias digitados mantém; no fatal o cliente tem os mesmos dias', () => {
    const r = prazosDasOpcoes([{ ...op1, manual: true, diasInformados: 6 }, op2], 'fatal', P, SABADO, cal)
    expect(r.opcoes.map((o) => o.dias)).toEqual([6, 4])
    expect(r.opcoes.map((o) => o.clienteDias)).toEqual([6, 4])
    expect(r.prazoGeral).toBe('2026-12-15')
  })

  it('opção sem sugestão e sem dias → sem prazo; nenhuma → prazo geral nulo', () => {
    const r = prazosDasOpcoes([{ itens: [item()], manual: false, diasInformados: null }], 'ideal', P, SABADO, cal)
    expect(r.opcoes[0]).toMatchObject({ sugestao: { tipo: 'sem_dados' }, dias: null, prazo: null, clienteDias: null })
    expect(r.prazoGeral).toBeNull()
  })

  it('alerta de prazo antes da sugestão nunca aparece com opções', () => {
    expect(alertaPrazoAntesDaSugestao('2026-12-08', '2026-12-09', true)).toBeNull()
  })
})

describe('alerta de prazo antes da sugestão', () => {
  it('prazo anterior → alerta; igual ou posterior → nada', () => {
    expect(alertaPrazoAntesDaSugestao('2026-12-08', '2026-12-09', false)).toBe(
      '⚠ O prazo informado (08/12/2026) é anterior à sugestão (09/12/2026). Confira se está correto.',
    )
    expect(alertaPrazoAntesDaSugestao('2026-12-09', '2026-12-09', false)).toBeNull()
    expect(alertaPrazoAntesDaSugestao(null, '2026-12-09', false)).toBeNull()
    expect(alertaPrazoAntesDaSugestao('2026-12-08', null, false)).toBeNull()
  })
})

describe('orçamento antigo sem dias gravados', () => {
  const texto = (diasLegado: number | null) =>
    textoPrazoCliente(
      { tipo: 'ideal', prazoDias: null, prazo: '2026-12-04', prazoHora: null, soInterpretacao: false, diasLegado },
      P,
    )

  it('criado em 01/12/2026, prazo do cliente 04/12/2026 → "3 dias úteis após a aprovação"', () => {
    const n = diasPrazoLegado('2026-12-01', '2026-12-04', cal)
    expect(n).toBe(3)
    expect(texto(n)).toBe('3 dias úteis após a aprovação')
  })

  it('prazo igual ou anterior à criação, ou ausente → "a combinar"', () => {
    expect(diasPrazoLegado('2026-12-04', '2026-12-04', cal)).toBeNull()
    expect(diasPrazoLegado('2026-12-04', '2026-12-01', cal)).toBeNull()
    expect(diasPrazoLegado('2026-12-04', null, cal)).toBeNull()
    expect(texto(null)).toBe('a combinar')
  })
})

describe('prazo completo para salvar', () => {
  const base = {
    soInterpretacao: false,
    tipo: 'ideal' as const,
    prazo: '2026-12-09',
    prazoCliente: '2026-12-10',
    comOpcoes: false,
  }

  it('ordem: prazo → tipo → prazo do cliente', () => {
    expect(faltaNoPrazo({ ...base, prazo: null, tipo: null })).toBe('prazo')
    expect(faltaNoPrazo({ ...base, tipo: null })).toBe('tipo')
    expect(faltaNoPrazo({ ...base, prazoCliente: null })).toBe('prazo_cliente')
    expect(faltaNoPrazo(base)).toBeNull()
  })

  it('com opções ou tipo data não pede prazo do cliente; só interpretação → nada', () => {
    expect(faltaNoPrazo({ ...base, prazoCliente: null, comOpcoes: true })).toBeNull()
    expect(faltaNoPrazo({ ...base, tipo: 'data', prazoCliente: null })).toBeNull()
    expect(faltaNoPrazo({ ...base, soInterpretacao: true, prazo: null, tipo: null })).toBeNull()
  })

  it('mensagens', () => {
    expect(mensagemFaltaNoPrazo('prazo')).toBe('Informe o prazo')
    expect(mensagemFaltaNoPrazo('tipo')).toBe('Escolha o tipo de prazo')
    expect(mensagemFaltaNoPrazo('prazo_cliente')).toBe('Informe o prazo para o cliente')
  })
})

describe('aprovação', () => {
  // orçamento de 01/12/2026, ideal 2 → prazo 03/12, cliente 04/12
  const orcamento = {
    tipo: 'ideal' as const,
    prazoDias: 2,
    prazo: '2026-12-03',
    prazoHora: null,
    prazoCliente: '2026-12-04',
  }

  it('aprovado na sexta 04/12/2026 → prazo 08/12, cliente 09/12', () => {
    expect(prazoNaAprovacao(orcamento, SEXTA, P, cal)).toEqual({
      prazo: '2026-12-08',
      prazoHora: null,
      prazoDias: 2,
      prazoCliente: '2026-12-09',
    })
  })

  it('aprovado num sábado → conta a partir da segunda', () => {
    expect(prazoNaAprovacao(orcamento, SABADO, P, cal)).toMatchObject({
      prazo: '2026-12-09',
      prazoCliente: '2026-12-10',
    })
  })

  it('fatal 3 aprovado em 19/11/2026 → 24/11 (20/11 é dia útil, T-165), cliente igual', () => {
    expect(prazoNaAprovacao({ ...orcamento, tipo: 'fatal', prazoDias: 3 }, '2026-11-19', P, cal)).toMatchObject({
      prazo: '2026-11-24',
      prazoCliente: '2026-11-24',
    })
  })

  it('tipo data mantém data e hora', () => {
    const data = {
      tipo: 'data' as const,
      prazoDias: null,
      prazo: '2026-12-15',
      prazoHora: '18:00',
      prazoCliente: '2026-12-15',
    }
    expect(prazoNaAprovacao(data, SEXTA, P, cal)).toEqual({
      prazo: '2026-12-15',
      prazoHora: '18:00',
      prazoDias: null,
      prazoCliente: '2026-12-15',
    })
  })

  it('opção escolhida usa os dias dela', () => {
    expect(prazoNaAprovacao({ ...orcamento, opcao: { prazoDias: 4, prazo: '2026-12-07' } }, SEXTA, P, cal)).toEqual({
      prazo: '2026-12-10',
      prazoHora: null,
      prazoDias: 4,
      prazoCliente: '2026-12-11',
    })
  })

  it('opção sem dias e com data mantém a data da opção', () => {
    expect(
      prazoNaAprovacao({ ...orcamento, opcao: { prazoDias: null, prazo: '2026-12-07' } }, SEXTA, P, cal),
    ).toMatchObject({ prazo: '2026-12-07', prazoDias: null })
  })

  it('opção escolhida sem dias e sem data → tudo nulo (não herda o prazo geral nem o de outra opção)', () => {
    expect(prazoNaAprovacao({ ...orcamento, opcao: { prazoDias: null, prazo: null } }, SEXTA, P, cal)).toEqual({
      prazo: null,
      prazoHora: null,
      prazoDias: null,
      prazoCliente: null,
    })
  })

  it('sem dias e sem opção mantém o que havia', () => {
    expect(prazoNaAprovacao({ ...orcamento, prazoDias: null }, SEXTA, P, cal)).toMatchObject({
      prazo: '2026-12-03',
      prazoCliente: '2026-12-04',
    })
  })
})
