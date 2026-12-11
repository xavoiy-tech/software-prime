import { describe, expect, it } from 'vitest'
import {
  baseDeContagem,
  criarCalendario,
  dataDeInstante,
  dataEhValida,
  diaDaSemana,
  diasCorridosEntre,
  diasUteisEntre,
  ehDiaUtil,
  feriadosDaPrime,
  feriadosNacionais,
  feriadosNoPeriodo,
  hoje,
  pascoa,
  proximoDiaUtil,
  somarDias,
  somarDiasUteis,
  validarData,
} from './diasUteis'

const cal = criarCalendario()

describe('validação e auxiliares de calendário', () => {
  it('aceita só datas reais no formato YYYY-MM-DD', () => {
    expect(dataEhValida('2026-12-05')).toBe(true)
    expect(dataEhValida('2028-02-29')).toBe(true)
    expect(dataEhValida('2027-02-29')).toBe(false)
    expect(dataEhValida('2026-02-30')).toBe(false)
    expect(dataEhValida('2026-13-01')).toBe(false)
    expect(dataEhValida('2026-12-5')).toBe(false)
    expect(dataEhValida('')).toBe(false)
    expect(dataEhValida(null)).toBe(false)
    expect(() => validarData('2026-02-31')).toThrow(RangeError)
  })

  it('soma dias corridos, inclusive negativos, atravessando mês e ano', () => {
    expect(somarDias('2026-12-30', 3)).toBe('2027-01-02')
    expect(somarDias('2026-03-01', -1)).toBe('2026-02-28')
    expect(somarDias('2028-03-01', -1)).toBe('2028-02-29')
    expect(somarDias('2026-12-05', 0)).toBe('2026-12-05')
  })

  it('dá o dia da semana (0 = domingo)', () => {
    expect(diaDaSemana('2026-12-02')).toBe(3)
    expect(diaDaSemana('2026-12-05')).toBe(6)
    expect(diaDaSemana('2026-12-06')).toBe(0)
    expect(diaDaSemana('2027-01-01')).toBe(5)
  })
})

describe('hoje / dataDeInstante (fuso de São Paulo)', () => {
  it('usa a data de Brasília, não a do UTC', () => {
    expect(dataDeInstante('2026-12-05T01:30:00Z')).toBe('2026-12-04')
    expect(dataDeInstante('2026-12-05T12:00:00Z')).toBe('2026-12-05')
    expect(hoje(new Date('2026-12-05T01:30:00Z'))).toBe('2026-12-04')
    expect(hoje(new Date('2026-12-05T03:00:00Z'))).toBe('2026-12-05')
  })

  it('rejeita instante inválido', () => {
    expect(() => dataDeInstante('ontem')).toThrow(RangeError)
  })
})

describe('pascoa e Sexta-feira Santa', () => {
  it.each([
    [2008, '2008-03-23'],
    [2011, '2011-04-24'],
    [2019, '2019-04-21'],
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
    [2028, '2028-04-16'],
    [2029, '2029-04-01'],
    [2030, '2030-04-21'],
    [2038, '2038-04-25'],
  ])('Páscoa de %i é %s', (ano, data) => {
    expect(pascoa(ano)).toBe(data)
  })

  it.each([
    [2024, '2024-03-29'],
    [2025, '2025-04-18'],
    [2026, '2026-04-03'],
    [2027, '2027-03-26'],
  ])('Sexta-feira Santa de %i é %s', (ano, data) => {
    expect(feriadosNacionais(ano).get(data)).toBe('Sexta-feira Santa')
  })
})

describe('feriadosNacionais', () => {
  it('gera exatamente 9 feriados nacionais por ano, com os nomes do protótipo', () => {
    for (let ano = 2024; ano <= 2030; ano++) expect(feriadosNacionais(ano).size).toBe(9)
    expect(feriadosNacionais(2026)).toEqual(
      new Map([
        ['2026-01-01', 'Confraternização Universal'],
        ['2026-04-21', 'Tiradentes'],
        ['2026-05-01', 'Dia do Trabalho'],
        ['2026-09-07', 'Independência'],
        ['2026-10-12', 'Nossa Senhora Aparecida'],
        ['2026-11-02', 'Finados'],
        ['2026-11-15', 'Proclamação da República'],
        ['2026-12-25', 'Natal'],
        ['2026-04-03', 'Sexta-feira Santa'],
      ]),
    )
  })

  it('Carnaval e Corpus Christi ficam em feriadosDaPrime, não nos nacionais', () => {
    for (const d of ['2026-02-16', '2026-02-17', '2026-06-04', '2026-01-25', '2026-07-09', '2026-11-20']) {
      expect(feriadosNacionais(2026).has(d)).toBe(false)
    }
  })
})

describe('feriadosDaPrime (T-154)', () => {
  it.each([
    [2026, '2026-04-05', ['2026-01-25', '2026-02-16', '2026-02-17', '2026-06-04', '2026-07-09']],
    [2027, '2027-03-28', ['2027-01-25', '2027-02-08', '2027-02-09', '2027-05-27', '2027-07-09']],
    [2028, '2028-04-16', ['2028-01-25', '2028-02-28', '2028-02-29', '2028-06-15', '2028-07-09']],
  ])('em %i (Páscoa %s) são %j', (ano, pascoaIso, datas) => {
    expect(pascoa(ano)).toBe(pascoaIso)
    expect([...feriadosDaPrime(ano).keys()].sort()).toEqual(datas)
  })

  it('tem os nomes próprios', () => {
    expect(feriadosDaPrime(2027)).toEqual(
      new Map([
        ['2027-01-25', 'Aniversário da cidade de São Paulo'],
        ['2027-07-09', 'Revolução de 1932'],
        ['2027-02-08', 'Carnaval'],
        ['2027-02-09', 'Carnaval'],
        ['2027-05-27', 'Corpus Christi'],
      ]),
    )
  })

  it('criarCalendario sem extras já devolve os cinco', () => {
    expect(cal.nomeDoFeriado('2027-01-25')).toBe('Aniversário da cidade de São Paulo')
    expect(cal.nomeDoFeriado('2027-02-08')).toBe('Carnaval')
    expect(cal.nomeDoFeriado('2027-02-09')).toBe('Carnaval')
    expect(cal.nomeDoFeriado('2027-05-27')).toBe('Corpus Christi')
    expect(cal.nomeDoFeriado('2027-07-09')).toBe('Revolução de 1932')
  })

  it('Carnaval e Corpus Christi não são úteis; Quarta-feira de Cinzas e a sexta seguinte são', () => {
    expect(ehDiaUtil('2027-02-08', cal)).toBe(false)
    expect(ehDiaUtil('2027-02-09', cal)).toBe(false)
    expect(ehDiaUtil('2027-02-10', cal)).toBe(true)
    expect(ehDiaUtil('2027-05-27', cal)).toBe(false)
    expect(ehDiaUtil('2027-05-28', cal)).toBe(true)
  })

  it('exemplo da Fernanda: sexta 05/02/2027 + 1 dia útil cai na quarta 10/02/2027', () => {
    expect(somarDiasUteis('2027-02-05', 1, cal)).toBe('2027-02-10')
    expect(somarDiasUteis('2027-02-05', 2, cal)).toBe('2027-02-11')
  })

  it('25/01 e 09/07 não contam em dia de semana; em fim de semana não contam duas vezes', () => {
    expect(somarDiasUteis('2027-01-22', 1, cal)).toBe('2027-01-26')
    expect(somarDiasUteis('2027-07-08', 1, cal)).toBe('2027-07-12')
    expect(diasUteisEntre('2028-07-07', '2028-07-10', cal)).toBe(1)
    expect(feriadosNoPeriodo('2028-07-07', '2028-07-10', cal)).toEqual([])
    expect(diasUteisEntre('2026-01-23', '2026-01-26', cal)).toBe(1)
    expect(feriadosNoPeriodo('2026-01-23', '2026-01-26', cal)).toEqual([])
    expect(feriadosNoPeriodo('2027-01-22', '2027-01-26', cal)).toEqual([
      ['2027-01-25', 'Aniversário da cidade de São Paulo'],
    ])
  })

  it('stand by atravessando o Carnaval de 2027 (05/02 a 11/02) tem 2 dias úteis', () => {
    expect(diasUteisEntre('2027-02-05', '2027-02-11', cal)).toBe(2)
  })

  it('baseDeContagem numa terça de Carnaval é a quarta', () => {
    expect(baseDeContagem('2027-02-09', cal)).toBe('2027-02-10')
  })

  it('extra na mesma data de um feriado da Prime mantém o nome da Prime; outro extra vale', () => {
    const c = criarCalendario([
      { data: '2027-01-25', nome: 'Outro nome' },
      { data: '2027-02-09', nome: 'Ponte' },
      { data: '2027-03-01', nome: 'Recesso' },
    ])
    expect(c.nomeDoFeriado('2027-01-25')).toBe('Aniversário da cidade de São Paulo')
    expect(c.nomeDoFeriado('2027-02-09')).toBe('Carnaval')
    expect(c.nomeDoFeriado('2027-03-01')).toBe('Recesso')
  })
})

describe('ehDiaUtil', () => {
  it('sábado, domingo e feriado não são úteis', () => {
    expect(ehDiaUtil('2026-12-05', cal)).toBe(false)
    expect(ehDiaUtil('2026-12-06', cal)).toBe(false)
    expect(ehDiaUtil('2026-12-25', cal)).toBe(false)
    expect(ehDiaUtil('2026-11-20', cal)).toBe(true) // Consciência Negra é dia útil (T-165)
    expect(ehDiaUtil('2026-12-24', cal)).toBe(true)
    expect(ehDiaUtil('2026-12-02', cal)).toBe(true)
  })

  it('feriado no domingo continua não útil e não muda contagens', () => {
    expect(ehDiaUtil('2026-11-15', cal)).toBe(false)
    expect(somarDiasUteis('2026-11-13', 1, cal)).toBe('2026-11-16')
    expect(diasUteisEntre('2026-11-13', '2026-11-16', cal)).toBe(1)
  })
})

describe('somarDiasUteis', () => {
  it('exemplo oficial de docs/05: 02/12 + 4 dias úteis = 08/12', () => {
    expect(somarDiasUteis('2026-12-02', 4, cal)).toBe('2026-12-08')
  })

  it('n = 0 devolve a mesma data, mesmo em sábado', () => {
    expect(somarDiasUteis('2026-12-05', 0, cal)).toBe('2026-12-05')
    expect(somarDiasUteis('2026-12-02', 0, cal)).toBe('2026-12-02')
  })

  it('pula fim de semana, feriados, virada de ano e Semana Santa', () => {
    expect(somarDiasUteis('2026-12-05', 1, cal)).toBe('2026-12-07')
    expect(somarDiasUteis('2026-12-04', 1, cal)).toBe('2026-12-07')
    expect(somarDiasUteis('2026-12-23', 3, cal)).toBe('2026-12-29')
    expect(somarDiasUteis('2026-12-30', 2, cal)).toBe('2027-01-04')
    expect(somarDiasUteis('2026-04-02', 1, cal)).toBe('2026-04-06')
  })

  it('trata fevereiro bissexto e não bissexto', () => {
    expect(somarDiasUteis('2024-02-28', 1, cal)).toBe('2024-02-29')
    expect(somarDiasUteis('2027-02-26', 1, cal)).toBe('2027-03-01')
  })

  it('prazo grande termina em dia útil', () => {
    const fim = somarDiasUteis('2026-12-02', 500, cal)
    expect(ehDiaUtil(fim, cal)).toBe(true)
    expect(diasUteisEntre('2026-12-02', fim, cal)).toBe(500)
  })

  it('rejeita n negativo, fracionário ou NaN', () => {
    expect(() => somarDiasUteis('2026-12-02', -1, cal)).toThrow(RangeError)
    expect(() => somarDiasUteis('2026-12-02', 1.5, cal)).toThrow(RangeError)
    expect(() => somarDiasUteis('2026-12-02', Number.NaN, cal)).toThrow(RangeError)
  })

  it('rejeita data inválida', () => {
    expect(() => somarDiasUteis('2026-02-30', 1, cal)).toThrow(RangeError)
    expect(() => somarDiasUteis('', 1, cal)).toThrow(RangeError)
    expect(() => somarDiasUteis('2026-12-5', 1, cal)).toThrow(RangeError)
    expect(() => somarDiasUteis('2026-02-30', 0, cal)).toThrow(RangeError)
  })
})

describe('diasUteisEntre: intervalo (de, ate]', () => {
  it('mesma data ou fim antes do início dá 0', () => {
    expect(diasUteisEntre('2026-12-07', '2026-12-07', cal)).toBe(0)
    expect(diasUteisEntre('2026-12-11', '2026-12-07', cal)).toBe(0)
  })

  it('exclui o dia inicial e inclui o final', () => {
    expect(diasUteisEntre('2026-12-04', '2026-12-07', cal)).toBe(1)
    expect(diasUteisEntre('2026-12-05', '2026-12-07', cal)).toBe(1)
    expect(diasUteisEntre('2026-12-07', '2026-12-11', cal)).toBe(4)
  })

  it('desconta feriados', () => {
    expect(diasUteisEntre('2026-12-23', '2026-12-29', cal)).toBe(3)
  })

  it('stand by de 02/12 a 08/12 = 4 dias úteis (docs/05)', () => {
    expect(diasUteisEntre('2026-12-02', '2026-12-08', cal)).toBe(4)
  })

  it('intervalo de 5 anos calcula sem teto', () => {
    const n = diasUteisEntre('2025-01-01', '2029-12-31', cal)
    expect(n).toBeGreaterThan(1200)
    expect(somarDiasUteis('2025-01-01', n, cal)).toBe('2029-12-31')
  })

  it('é o inverso de somarDiasUteis', () => {
    for (const d of ['2026-12-02', '2026-12-05', '2026-12-24', '2026-04-01', '2028-02-27']) {
      for (const n of [0, 1, 2, 5, 10, 23, 60]) {
        expect(diasUteisEntre(d, somarDiasUteis(d, n, cal), cal)).toBe(n)
      }
    }
  })
})

describe('proximoDiaUtil e baseDeContagem', () => {
  it('próximo dia útil', () => {
    expect(proximoDiaUtil('2026-12-04', cal)).toBe('2026-12-07')
    expect(proximoDiaUtil('2026-12-24', cal)).toBe('2026-12-28')
  })

  it('base é hoje se útil; senão o próximo dia útil', () => {
    expect(baseDeContagem('2026-12-05', cal)).toBe('2026-12-07')
    expect(baseDeContagem('2026-12-02', cal)).toBe('2026-12-02')
    expect(baseDeContagem('2026-12-25', cal)).toBe('2026-12-28')
    const comRecesso = criarCalendario([{ data: '2026-12-24', nome: 'Recesso' }])
    expect(baseDeContagem('2026-12-24', comRecesso)).toBe('2026-12-28')
  })
})

describe('feriados extras', () => {
  it('extra torna o dia não útil', () => {
    const c = criarCalendario([{ data: '2026-12-24', nome: 'Recesso' }])
    expect(ehDiaUtil('2026-12-24', c)).toBe(false)
    expect(somarDiasUteis('2026-12-23', 1, c)).toBe('2026-12-28')
    expect(c.nomeDoFeriado('2026-12-24')).toBe('Recesso')
  })

  it('extra num sábado não altera nada', () => {
    const c = criarCalendario([{ data: '2026-12-05', nome: 'Evento' }])
    expect(somarDiasUteis('2026-12-04', 1, c)).toBe('2026-12-07')
    expect(diasUteisEntre('2026-12-04', '2026-12-07', c)).toBe(1)
    expect(feriadosNoPeriodo('2026-12-04', '2026-12-07', c)).toEqual([])
  })

  it('extra igual a um nacional não duplica e o nome do nacional prevalece', () => {
    const c = criarCalendario([{ data: '2026-12-25', nome: 'Outro nome' }])
    expect(c.nomeDoFeriado('2026-12-25')).toBe('Natal')
    expect(somarDiasUteis('2026-12-24', 1, c)).toBe('2026-12-28')
    expect(feriadosNoPeriodo('2026-12-24', '2026-12-28', c)).toEqual([['2026-12-25', 'Natal']])
  })

  it('rejeita extra com data inválida', () => {
    expect(() => criarCalendario([{ data: '2026-02-30', nome: 'X' }])).toThrow(RangeError)
  })
})

describe('feriadosNoPeriodo', () => {
  it('lista os feriados em dia de semana, em ordem, sem o dia inicial', () => {
    expect(feriadosNoPeriodo('2026-04-01', '2026-04-30', cal)).toEqual([
      ['2026-04-03', 'Sexta-feira Santa'],
      ['2026-04-21', 'Tiradentes'],
    ])
    expect(feriadosNoPeriodo('2026-04-03', '2026-04-21', cal)).toEqual([['2026-04-21', 'Tiradentes']])
  })

  it('ignora feriado no fim de semana', () => {
    // 15/11/2026 (Proclamação da República) cai num domingo; 20/11 é dia útil (T-165).
    expect(feriadosNoPeriodo('2026-11-10', '2026-11-30', cal)).toEqual([])
  })

  it('fim antes ou igual ao início devolve vazio', () => {
    expect(feriadosNoPeriodo('2026-04-30', '2026-04-01', cal)).toEqual([])
    expect(feriadosNoPeriodo('2026-04-03', '2026-04-03', cal)).toEqual([])
  })
})

describe('diasCorridosEntre', () => {
  it('mesmo dia = 0', () => {
    expect(diasCorridosEntre('2026-12-05', '2026-12-05')).toBe(0)
  })
  it('conta sábado, domingo e feriado', () => {
    expect(diasCorridosEntre('2026-12-04', '2026-12-07')).toBe(3)
    expect(diasCorridosEntre('2026-12-24', '2026-12-28')).toBe(4)
  })
  it('virada de ano', () => {
    expect(diasCorridosEntre('2026-12-30', '2027-01-02')).toBe(3)
  })
  it('ordem inversa é negativa', () => {
    expect(diasCorridosEntre('2026-12-07', '2026-12-04')).toBe(-3)
  })
  it('data inválida lança erro', () => {
    expect(() => diasCorridosEntre('2026-02-30', '2026-03-01')).toThrow(RangeError)
  })
})
