import { describe, expect, it } from 'vitest'
import {
  agruparPorDia,
  dicaDoItem,
  type EstadoCalendario,
  estadoInicial,
  filtrarItens,
  type HistoricoCalendarioEntrada,
  horaCurta,
  type ItemCalendario,
  intervaloDaGradeDoMes,
  intervaloDoEstado,
  type JobCalendarioEntrada,
  jobsParaCalendario,
  type LinhaJobDoCalendario,
  mesDe,
  montarDia,
  montarItens,
  navegar,
  nomeDoMes,
  ordenarPorHora,
  podeVerCalendario,
  resumir,
  rotuloItem,
  segundaDaSemana,
  somarMeses,
  tituloMes,
  tituloSemana,
  trocarModo,
  ultimoDiaDoMes,
  verSemana,
  visaoDaSemana,
  visaoDoMes,
} from './calendario'
import { criarCalendario } from './diasUteis'

const cal = criarCalendario()
const calExtra = criarCalendario([{ data: '2027-03-19', nome: 'Feriado extra de teste' }])
const HOJE = '2026-12-05'

let seq = 0
function item(data: string, palavras: number, extra: Partial<ItemCalendario> = {}): ItemCalendario {
  seq++
  return {
    chave: `i${seq}`,
    origem: 'sistema',
    rotulo: `R${seq}`,
    cliente: 'Cliente',
    palavras,
    data,
    hora: '',
    tipoPrazo: null,
    liberado: false,
    standBy: false,
    ...extra,
  }
}

function job(extra: Partial<JobCalendarioEntrada> = {}): JobCalendarioEntrada {
  seq++
  return {
    id: `j${seq}`,
    jobNumero: 1000 + seq,
    orcamentoNumero: 500,
    cliente: 'ACME',
    palavras: 100,
    prazo: '2026-12-07',
    hora: null,
    tipoPrazo: null,
    liberado: false,
    cancelado: false,
    standBy: false,
    ...extra,
  }
}

function hist(extra: Partial<HistoricoCalendarioEntrada> = {}): HistoricoCalendarioEntrada {
  seq++
  return {
    id: `h${seq}`,
    identificador: `JOB-${seq}`,
    jobNumero: 2000 + seq,
    orcamentoNumero: 700,
    cliente: 'Antigo',
    palavras: 200,
    prazo: '2026-12-08',
    hora: null,
    situacao: null,
    tipoPrazo: null,
    ...extra,
  }
}

describe('semana de segunda a domingo (R1)', () => {
  it('acha a segunda de cada dia', () => {
    expect(segundaDaSemana('2026-11-30')).toBe('2026-11-30') // segunda
    expect(segundaDaSemana('2026-12-02')).toBe('2026-11-30') // quarta
    expect(segundaDaSemana('2026-12-05')).toBe('2026-11-30') // sábado
    expect(segundaDaSemana('2026-12-06')).toBe('2026-11-30') // domingo
    expect(segundaDaSemana('2027-01-01')).toBe('2026-12-28') // sexta, virada de ano
  })
})

describe('auxiliares de mês', () => {
  it('mês de uma data, soma de meses e último dia', () => {
    expect(mesDe('2026-12-05')).toBe('2026-12')
    expect(somarMeses('2026-12', 1)).toBe('2027-01')
    expect(somarMeses('2027-01', -1)).toBe('2026-12')
    expect(somarMeses('2026-05', 14)).toBe('2027-07')
    expect(ultimoDiaDoMes('2028-02')).toBe('2028-02-29')
    expect(ultimoDiaDoMes('2027-02')).toBe('2027-02-28')
    expect(ultimoDiaDoMes('2026-12')).toBe('2026-12-31')
    expect(() => somarMeses('2026-13', 1)).toThrow(RangeError)
  })
})

describe('grade do mês (R2)', () => {
  it('mês que começa no domingo', () => {
    expect(intervaloDaGradeDoMes('2027-08')).toEqual({ inicio: '2027-08-01', fim: '2027-09-04' })
  })

  it('mês que começa no sábado tem 6 linhas', () => {
    expect(intervaloDaGradeDoMes('2027-05')).toEqual({ inicio: '2027-04-25', fim: '2027-06-05' })
    expect(visaoDoMes([], '2027-05', HOJE, cal).semanas).toHaveLength(6)
  })

  it('fevereiro de ano bissexto', () => {
    expect(intervaloDaGradeDoMes('2028-02')).toEqual({ inicio: '2028-01-30', fim: '2028-03-04' })
    const v = visaoDoMes([], '2028-02', HOJE, cal)
    expect(v.semanas).toHaveLength(5)
    const doMes = v.semanas.flatMap((s) => s.dias).filter((d) => !d.foraDoMes)
    expect(doMes).toHaveLength(29)
  })

  it('mês de 5 linhas marca os dias de fora', () => {
    const v = visaoDoMes([], '2026-12', HOJE, cal)
    expect(v.semanas).toHaveLength(5)
    const dias = v.semanas.flatMap((s) => s.dias)
    expect(dias[0]).toMatchObject({ data: '2026-11-29', foraDoMes: true, diaDaSemana: 0 })
    expect(dias[2]).toMatchObject({ data: '2026-12-01', foraDoMes: false })
    expect(dias.at(-1)).toMatchObject({ data: '2027-01-02', foraDoMes: true, diaDaSemana: 6 })
    expect(v.titulo).toBe('dezembro de 2026')
  })
})

describe('resumo da linha do mês (R3, R4)', () => {
  it('dia de fora entra na linha mas não no mês', () => {
    const itens = [item('2026-11-30', 500), item('2026-12-01', 300)]
    const v = visaoDoMes(itens, '2026-12', HOJE, cal)
    expect(v.semanas[0]).toMatchObject({ palavras: 800, jobs: 2, segunda: '2026-11-30' })
    expect(v.resumo.palavras).toBe(300)
    expect(v.resumo.jobs).toBe(1)
    expect(v.semanas[1].segunda).toBe('2026-12-07')
  })
})

describe('média por dia útil (R8, R9)', () => {
  it('semana com Sexta-feira Santa tem 4 dias úteis', () => {
    const v = visaoDaSemana([item('2027-03-22', 1000)], '2027-03-22', HOJE, cal)
    expect(v.resumo.diasUteis).toBe(4)
    expect(v.resumo.mediaPorDiaUtil).toBe(250)
  })

  it('semana com 20/11 tem 5 dias úteis (Consciência Negra conta, T-165)', () => {
    expect(visaoDaSemana([], '2026-11-16', HOJE, cal).resumo.diasUteis).toBe(5)
  })

  it('feriado extra cadastrado desconta', () => {
    expect(visaoDaSemana([], '2027-03-15', HOJE, cal).resumo.diasUteis).toBe(5)
    expect(visaoDaSemana([], '2027-03-15', HOJE, calExtra).resumo.diasUteis).toBe(4)
  })

  it('mês inteiro: dezembro/2026 tem 22 dias úteis (Natal)', () => {
    const v = visaoDoMes([item('2026-12-10', 2200)], '2026-12', HOJE, cal)
    expect(v.resumo.diasUteis).toBe(22)
    expect(v.resumo.mediaPorDiaUtil).toBe(100)
  })

  it('arredonda 0,5 para cima e total 0 dá 0', () => {
    expect(visaoDaSemana([item('2027-03-22', 10)], '2027-03-22', HOJE, cal).resumo.mediaPorDiaUtil).toBe(3)
    expect(visaoDaSemana([], '2027-03-22', HOJE, cal).resumo.mediaPorDiaUtil).toBe(0)
  })

  it('sem dia útil não divide por zero', () => {
    const dias = [montarDia('2026-12-05', [item('2026-12-05', 70)], { hoje: HOJE, cal })]
    const r = resumir(dias, cal)
    expect(r.diasUteis).toBe(0)
    expect(r.mediaPorDiaUtil).toBe(70)
  })
})

describe('semana visível (R5, R6)', () => {
  const seg = '2026-11-30'

  it('sem job no fim de semana mostra 5 dias', () => {
    const v = visaoDaSemana([item('2026-12-01', 10)], seg, HOJE, cal)
    expect(v.dias.map((d) => d.data)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'])
  })

  it('job no sábado mostra 6 dias', () => {
    const v = visaoDaSemana([item('2026-12-05', 10)], seg, HOJE, cal)
    expect(v.dias).toHaveLength(6)
    expect(v.dias[5].data).toBe('2026-12-05')
  })

  it('job só no domingo mostra seg–sex + domingo', () => {
    const v = visaoDaSemana([item('2026-12-06', 10)], seg, HOJE, cal)
    expect(v.dias.map((d) => d.diaDaSemana)).toEqual([1, 2, 3, 4, 5, 0])
    expect(v.resumo.palavras).toBe(10)
    expect(v.resumo.jobs).toBe(1)
  })

  it('com "Em andamento", sábado só com liberado some; título vai até a sexta', () => {
    const itens = [item('2026-12-05', 10, { liberado: true }), item('2026-12-06', 5)]
    const todos = visaoDaSemana(filtrarItens(itens, 'todos'), seg, HOJE, cal)
    expect(todos.dias).toHaveLength(7)
    const abertos = visaoDaSemana(filtrarItens(itens, 'abertos'), seg, HOJE, cal)
    expect(abertos.dias.map((d) => d.data)).not.toContain('2026-12-05')
    expect(abertos.dias).toHaveLength(6)
    expect(todos.titulo).toBe('Semana de 30/11 a 04/12/2026')
    expect(tituloSemana('2026-12-28')).toBe('Semana de 28/12 a 01/01/2027')
  })

  it('título do mês em minúsculo', () => {
    expect(tituloMes('2027-03')).toBe('março de 2027')
  })
})

describe('dia mais carregado (R7)', () => {
  it('empate fica com o primeiro dia', () => {
    const v = visaoDaSemana(
      [item('2026-12-01', 50), item('2026-12-03', 50), item('2026-12-02', 10)],
      '2026-11-30',
      HOJE,
      cal,
    )
    expect(v.resumo.diaMaisCarregado).toEqual({ data: '2026-12-01', palavras: 50 })
  })

  it('todos com 0 palavras: nenhum', () => {
    const v = visaoDaSemana([item('2026-12-01', 0)], '2026-11-30', HOJE, cal)
    expect(v.resumo.diaMaisCarregado).toBeNull()
    expect(v.resumo.jobs).toBe(1)
  })

  it('no mês ignora dia de fora', () => {
    const v = visaoDoMes([item('2026-11-30', 9000), item('2026-12-15', 100)], '2026-12', HOJE, cal)
    expect(v.resumo.diaMaisCarregado).toEqual({ data: '2026-12-15', palavras: 100 })
  })
})

describe('itens (R10–R13)', () => {
  it('job sem palavras conta como job e soma 0', () => {
    const [x] = montarItens([job({ palavras: null })], [])
    expect(x.palavras).toBe(0)
    const v = visaoDaSemana([x], '2026-12-07', HOJE, cal)
    expect(v.resumo).toMatchObject({ palavras: 0, jobs: 1 })
  })

  it('palavras do histórico em texto e inválidas', () => {
    const itens = montarItens(
      [],
      [hist({ palavras: '1500' }), hist({ palavras: 'abc' }), hist({ palavras: -30 }), hist({ palavras: null })],
    )
    expect(itens.map((x) => x.palavras)).toEqual([1500, 0, 0, 0])
  })

  it('palavras em texto com separador de milhar', () => {
    const itens = montarItens(
      [],
      [
        hist({ palavras: '1.500' }),
        hist({ palavras: '12.345' }),
        hist({ palavras: ' 2 000 ' }),
        hist({ palavras: '' }),
      ],
    )
    expect(itens.map((x) => x.palavras)).toEqual([1500, 12345, 2000, 0])
  })

  it('hora com segundos ordena pela hora', () => {
    const tarde = item('2026-12-07', 1, { hora: '17:00:00' })
    const manha = item('2026-12-07', 1, { hora: '09:00:00' })
    const semHora = item('2026-12-07', 1, { hora: '' })
    const meio = item('2026-12-07', 1, { hora: '12:30' })
    expect(ordenarPorHora([semHora, tarde, meio, manha])).toEqual([manha, meio, tarde, semHora])
    expect(ordenarPorHora([tarde])[0].hora).toBe('17:00:00')
  })

  it('job sem nº de job nem de orçamento tem rótulo "sem número"', () => {
    const [x] = montarItens([job({ jobNumero: null, orcamentoNumero: null })], [])
    expect(x.rotulo).toBe('sem número')
  })

  it('situação e tipo de prazo do histórico sem diferença de maiúsculas', () => {
    const itens = montarItens([], [hist({ situacao: 'lib', tipoPrazo: 'FATAL' }), hist({ situacao: 'Stby ' })])
    expect(itens.map((x) => [x.liberado, x.standBy, x.tipoPrazo])).toEqual([
      [true, false, 'fatal'],
      [false, true, null],
    ])
  })

  it('ordena pela hora: "9:00" antes de "10:00", sem hora no fim, empate estável', () => {
    const a = item('2026-12-07', 1, { hora: '' })
    const b = item('2026-12-07', 1, { hora: '10:00' })
    const c = item('2026-12-07', 1, { hora: '9:00' })
    const d = item('2026-12-07', 1, { hora: '10:00' })
    const e = item('2026-12-07', 1, { hora: 'manhã' })
    expect(ordenarPorHora([a, b, c, d, e])).toEqual([c, b, d, a, e])
    expect(ordenarPorHora([a, b, c, d, e])[0].hora).toBe('9:00')
    const porDia = agruparPorDia([a, b, c, item('2026-12-20', 1)], '2026-12-07', '2026-12-13')
    expect(porDia.get('2026-12-07')).toEqual([c, b, a])
    expect(porDia.has('2026-12-20')).toBe(false)
  })

  it('histórico com o mesmo nº de um job do sistema aparece uma vez só', () => {
    const itens = montarItens([job({ jobNumero: 4321 })], [hist({ jobNumero: 4321 }), hist({ jobNumero: 4322 })])
    expect(itens).toHaveLength(2)
    expect(itens.filter((x) => x.rotulo.startsWith('4321'))).toHaveLength(1)
    expect(itens[0].origem).toBe('sistema')
  })

  it('job liberado também esconde o histórico de mesmo nº (mesmo com "Em andamento")', () => {
    const itens = montarItens([job({ jobNumero: 4321, liberado: true })], [hist({ jobNumero: 4321 })])
    expect(itens).toHaveLength(1)
    expect(filtrarItens(itens, 'abertos')).toHaveLength(0)
  })

  it('job cancelado não aparece, e o histórico de mesmo nº aparece', () => {
    const itens = montarItens([job({ jobNumero: 4321, cancelado: true })], [hist({ jobNumero: 4321 })])
    expect(itens).toHaveLength(1)
    expect(itens[0].origem).toBe('historico')
  })

  it('prazo com hora usa a data; prazo inválido ou vazio é ignorado', () => {
    const itens = montarItens(
      [job({ prazo: '2026-12-07T18:00' }), job({ prazo: '2026-02-30' }), job({ prazo: '' }), job({ prazo: null })],
      [hist({ prazo: '31/12/2026' }), hist({ prazo: null })],
    )
    expect(itens).toHaveLength(1)
    expect(itens[0].data).toBe('2026-12-07')
  })

  it('rótulos', () => {
    expect(rotuloItem(1234, 567, 'x')).toBe('1234_567')
    expect(rotuloItem(1234, null, 'JOB-A')).toBe('JOB-A')
    const [s, h] = montarItens(
      [job({ jobNumero: 1234, orcamentoNumero: 567 })],
      [hist({ jobNumero: 99, orcamentoNumero: null, identificador: 'J99 rev' })],
    )
    expect(s.rotulo).toBe('1234_567')
    expect(h.rotulo).toBe('J99 rev')
  })

  it('tipo de prazo e situação do histórico', () => {
    const itens = montarItens(
      [job({ tipoPrazo: 'fatal' }), job({ tipoPrazo: 'Ideal' })],
      [hist({ tipoPrazo: 'Fatal ', situacao: 'LIB' }), hist({ tipoPrazo: 'outro', situacao: 'STBY' })],
    )
    expect(itens.map((x) => x.tipoPrazo)).toEqual(['fatal', 'ideal', 'fatal', null])
    expect(itens.map((x) => x.liberado)).toEqual([false, false, true, false])
    expect(itens.map((x) => x.standBy)).toEqual([false, false, false, true])
  })
})

describe('stand by e filtro (R14)', () => {
  it('stand by aparece marcado, continua em "Em andamento" e soma palavras', () => {
    const itens = montarItens([job({ standBy: true, palavras: 300, prazo: '2026-12-07' })], [])
    const abertos = filtrarItens(itens, 'abertos')
    expect(abertos).toHaveLength(1)
    expect(abertos[0].standBy).toBe(true)
    expect(visaoDaSemana(abertos, '2026-12-07', HOJE, cal).resumo.palavras).toBe(300)
  })

  it('"Em andamento" tira liberado do sistema e LIB do histórico', () => {
    const itens = montarItens([job({ liberado: true }), job()], [hist({ situacao: 'LIB' }), hist({ situacao: null })])
    expect(filtrarItens(itens, 'todos')).toHaveLength(4)
    const abertos = filtrarItens(itens, 'abertos')
    expect(abertos).toHaveLength(2)
    expect(abertos.every((x) => !x.liberado)).toBe(true)
  })
})

describe('navegação (R15, R16)', () => {
  const inicial = estadoInicial(HOJE)

  it('estado inicial', () => {
    expect(inicial).toEqual({ modo: 'mes', mes: '2026-12', segunda: '2026-11-30' })
  })

  it('mês → semana: mês atual abre a semana de hoje; outro mês, a do dia 1', () => {
    expect(trocarModo(inicial, 'semana', HOJE)).toEqual({ modo: 'semana', mes: '2026-12', segunda: '2026-11-30' })
    const marco = { ...inicial, mes: '2027-03' }
    expect(trocarModo(marco, 'semana', HOJE).segunda).toBe('2027-03-01')
  })

  it('mês que começa no domingo abre a semana anterior', () => {
    const agosto = { ...inicial, mes: '2027-08' }
    const semana = trocarModo(agosto, 'semana', HOJE)
    expect(semana.segunda).toBe('2027-07-26')
    expect(trocarModo(semana, 'mes', HOJE).mes).toBe('2027-07')
  })

  it('semana → mês pela quinta-feira', () => {
    const s1: EstadoCalendario = { modo: 'semana', mes: '2027-01', segunda: '2026-12-28' }
    expect(trocarModo(s1, 'mes', HOJE).mes).toBe('2026-12')
    const s2: EstadoCalendario = { modo: 'semana', mes: '2027-03', segunda: '2027-03-29' }
    expect(trocarModo(s2, 'mes', HOJE).mes).toBe('2027-04')
  })

  it('escolher o modo já ativo não muda nada', () => {
    expect(trocarModo(inicial, 'mes', HOJE)).toBe(inicial)
  })

  it('mês: Anterior, Próximo (virando o ano) e Hoje', () => {
    const jan = { ...inicial, mes: '2027-01' }
    expect(navegar(jan, -1, HOJE).mes).toBe('2026-12')
    expect(navegar(inicial, 1, HOJE).mes).toBe('2027-01')
    expect(navegar({ ...inicial, mes: '2028-06' }, 0, HOJE).mes).toBe('2026-12')
    expect(navegar(inicial, 1, HOJE).segunda).toBe(inicial.segunda)
  })

  it('semana: ±7 dias atualiza o mês pela quinta; Hoje volta à semana de hoje', () => {
    const s: EstadoCalendario = { modo: 'semana', mes: '2026-12', segunda: '2026-12-21' }
    expect(navegar(s, 1, HOJE)).toEqual({ modo: 'semana', segunda: '2026-12-28', mes: '2026-12' })
    expect(navegar(navegar(s, 1, HOJE), 1, HOJE)).toEqual({ modo: 'semana', segunda: '2027-01-04', mes: '2027-01' })
    expect(navegar(s, -1, HOJE).segunda).toBe('2026-12-14')
    expect(navegar(s, 0, HOJE)).toEqual({ modo: 'semana', segunda: '2026-11-30', mes: '2026-12' })
  })

  it('"Ver semana" abre a segunda indicada', () => {
    expect(verSemana(inicial, '2026-12-14')).toEqual({ modo: 'semana', mes: '2026-12', segunda: '2026-12-14' })
    expect(() => verSemana(inicial, '2026-12-13')).toThrow(RangeError)
  })

  it('visão da semana exige segunda-feira', () => {
    expect(() => visaoDaSemana([], '2026-12-02', HOJE, cal)).toThrow(RangeError)
  })
})

describe('célula do dia (R17)', () => {
  it('marca hoje e fim de semana', () => {
    const sab = montarDia('2026-12-05', [], { hoje: HOJE, cal })
    expect(sab).toMatchObject({ ehHoje: true, fimDeSemana: true, diaDoMes: 5, diaDaSemana: 6, foraDoMes: false })
    const dom = montarDia('2026-12-06', [], { hoje: HOJE, cal })
    expect(dom).toMatchObject({ ehHoje: false, fimDeSemana: true })
    expect(montarDia('2026-12-07', [], { hoje: HOJE, cal }).fimDeSemana).toBe(false)
  })

  it('feriado nacional, extra, e nacional prevalece', () => {
    expect(montarDia('2026-12-25', [], { hoje: HOJE, cal }).feriado).toBe('Natal')
    expect(montarDia('2027-03-19', [], { hoje: HOJE, cal: calExtra }).feriado).toBe('Feriado extra de teste')
    const calNatal = criarCalendario([{ data: '2026-12-25', nome: 'Recesso' }])
    expect(montarDia('2026-12-25', [], { hoje: HOJE, cal: calNatal }).feriado).toBe('Natal')
    expect(montarDia('2026-12-24', [], { hoje: HOJE, cal }).feriado).toBeUndefined()
  })

  it('fora do mês e total do dia', () => {
    const d = montarDia('2026-11-30', [item('2026-11-30', 40), item('2026-11-30', 60)], {
      mes: '2026-12',
      hoje: HOJE,
      cal,
    })
    expect(d.foraDoMes).toBe(true)
    expect(d.totalPalavras).toBe(100)
  })
})

function linha(extra: Partial<LinhaJobDoCalendario> = {}): LinhaJobDoCalendario {
  return {
    id: 'l1',
    numero: 21465,
    opcaoId: 'o1',
    prazo: '2026-12-07',
    prazoHora: '18:00:00',
    prazoTipo: 'fatal',
    liberadoEm: null,
    canceladoEm: null,
    aprovacaoDesfeitaEm: null,
    orcamentoNumero: 37001,
    cliente: 'ACME',
    palavrasDosItens: [100],
    standBy: false,
    ...extra,
  }
}

const primeiro = (extra: Partial<LinhaJobDoCalendario>) => jobsParaCalendario([linha(extra)])[0]

describe('quem vê o Calendário (T-99 R1)', () => {
  it('só coordenação e comercial', () => {
    expect(podeVerCalendario('coordenacao')).toBe(true)
    expect(podeVerCalendario('comercial')).toBe(true)
    expect(podeVerCalendario('financeiro')).toBe(false)
    expect(podeVerCalendario('executor')).toBe(false)
    expect(podeVerCalendario(null)).toBe(false)
  })
})

describe('jobs do banco (T-99 R3, R4)', () => {
  it('soma as palavras dos itens, ignorando os sem palavras', () => {
    expect(primeiro({ palavrasDosItens: [1000, 500] })?.palavras).toBe(1500)
    expect(primeiro({ palavrasDosItens: [1000, null] })?.palavras).toBe(1000)
    expect(primeiro({ palavrasDosItens: [0] })?.palavras).toBe(0)
  })

  it('sem palavras em nenhum item fica nulo e o job aparece somando 0', () => {
    expect(primeiro({ palavrasDosItens: [null, null] })?.palavras).toBeNull()
    expect(primeiro({ palavrasDosItens: [] })?.palavras).toBeNull()
    expect(montarItens(jobsParaCalendario([linha({ palavrasDosItens: [null] })]), [])[0]?.palavras).toBe(0)
  })

  it('aprovação desfeita, sem número e sem opção ficam fora', () => {
    const fora = [{ aprovacaoDesfeitaEm: '2026-12-01T12:00:00Z' }, { numero: null }, { opcaoId: null }]
    expect(jobsParaCalendario(fora.map((x) => linha(x)))).toEqual([])
  })

  it('marca liberado e cancelado pelos instantes e repassa o stand by', () => {
    expect(primeiro({})).toMatchObject({ liberado: false, cancelado: false, standBy: false })
    expect(primeiro({ liberadoEm: '2026-12-01T12:00:00Z' })?.liberado).toBe(true)
    expect(primeiro({ canceladoEm: '2026-12-01T12:00:00Z' })?.cancelado).toBe(true)
    expect(primeiro({ standBy: true })?.standBy).toBe(true)
  })

  it('cliente ausente vira "—" e orçamento sem número deixa o rótulo só com o job', () => {
    expect(primeiro({ cliente: null })?.cliente).toBe('—')
    expect(montarItens(jobsParaCalendario([linha({ orcamentoNumero: null })]), [])[0]?.rotulo).toBe('21465')
    expect(montarItens(jobsParaCalendario([linha()]), [])[0]?.rotulo).toBe('21465_37001')
  })

  it('prazo do tipo "data" não gera F nem I', () => {
    expect(montarItens(jobsParaCalendario([linha({ prazoTipo: 'data' })]), [])[0]?.tipoPrazo).toBeNull()
  })

  it('cancelado e sem prazo não aparecem', () => {
    const linhas = [linha({ canceladoEm: '2026-12-01T12:00:00Z' }), linha({ prazo: null })]
    expect(montarItens(jobsParaCalendario(linhas), [])).toEqual([])
  })
})

describe('período a ler (T-99)', () => {
  it('no mês é a grade inteira, atravessando o ano', () => {
    expect(intervaloDoEstado({ modo: 'mes', mes: '2026-12', segunda: '2026-12-07' })).toEqual({
      inicio: '2026-11-29',
      fim: '2027-01-02',
    })
  })

  it('na semana é de segunda a domingo', () => {
    expect(intervaloDoEstado({ modo: 'semana', mes: '2026-12', segunda: '2026-12-28' })).toEqual({
      inicio: '2026-12-28',
      fim: '2027-01-03',
    })
  })
})

describe('textos da célula (T-99 R11, R12)', () => {
  it('hora sem segundos', () => {
    expect(horaCurta('18:00:00')).toBe('18:00')
    expect(horaCurta('09:00')).toBe('09:00')
    expect(horaCurta('')).toBe('')
    expect(horaCurta('a combinar')).toBe('a combinar')
  })

  it('dica com o texto inteiro, a hora, o tipo de prazo e a situação', () => {
    const base = { rotulo: '21465_37001', cliente: 'Cliente' }
    const dica = (extra: Partial<ItemCalendario>) => dicaDoItem(item('2026-12-07', 1, { ...base, ...extra }))
    expect(dica({})).toBe('21465_37001 – Cliente')
    expect(dica({ hora: '18:00:00', tipoPrazo: 'fatal', liberado: true })).toBe(
      '21465_37001 – Cliente · 18:00 · Prazo fatal · Liberado',
    )
    expect(dica({ tipoPrazo: 'ideal', standBy: true })).toBe('21465_37001 – Cliente · Prazo ideal · Stand by')
  })

  it('nome do mês', () => {
    expect(nomeDoMes('2027-01')).toBe('janeiro')
    expect(nomeDoMes('2026-12')).toBe('dezembro')
  })
})
