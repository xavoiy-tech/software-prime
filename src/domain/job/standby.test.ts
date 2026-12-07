import { describe, expect, it } from 'vitest'
import { criarCalendario } from '../diasUteis'
import {
  acaoDoStandBy,
  contagemDoPeriodo,
  diasUteisPorExtenso,
  dicaDoStandBy,
  type EntradaDaSaida,
  erroDoStandBy,
  informacoesDoStandBy,
  type LinhaDoHistoricoDePrazo,
  mensagemDaSaida,
  type ParteParaStandBy,
  type PeriodoDeStandBy,
  planoDeSaida,
  podeMexerNoStandBy,
  prorrogacaoDisponivel,
  situacaoDoStandBy,
  textoDoHistoricoDePrazo,
} from './standby'

// Dezembro de 2026: 02 é quarta, 04 sexta, 05/06 fim de semana, 08 terça.
const cal = criarCalendario()

const parte = (id: string, extra: Partial<ParteParaStandBy> = {}): ParteParaStandBy => ({
  id,
  prazo: '2026-12-03',
  concluida: false,
  etapaRemovida: false,
  ...extra,
})

const periodo = (extra: Partial<PeriodoDeStandBy> = {}): PeriodoDeStandBy => ({
  id: 'p1',
  inicio: '2026-12-02',
  fim: null,
  motivo: 'aguardando minuta',
  diasUteisParados: null,
  diasUteisProrrogados: 0,
  ...extra,
})

const saida = (extra: Partial<EntradaDaSaida> = {}): EntradaDaSaida => ({
  inicio: '2026-12-02',
  prorrogados: 0,
  hoje: '2026-12-08',
  cal,
  prazo: '2026-12-02',
  prazoCliente: '2026-12-04',
  partes: [parte('a')],
  ...extra,
})

describe('contagemDoPeriodo', () => {
  const uteis = (de: string, ate: string, calendario = cal) => contagemDoPeriodo(de, ate, calendario).uteis

  it('não conta o dia em que parou e conta o dia em que voltou', () => {
    expect(contagemDoPeriodo('2026-12-02', '2026-12-02', cal)).toEqual({ uteis: 0, corridos: 0 })
    expect(contagemDoPeriodo('2026-12-04', '2026-12-07', cal)).toEqual({ uteis: 1, corridos: 3 })
  })

  it('exemplo oficial: 02/12 a 08/12 são 4 dias úteis', () => {
    expect(contagemDoPeriodo('2026-12-02', '2026-12-08', cal)).toEqual({ uteis: 4, corridos: 6 })
  })

  it('sábado a domingo não conta', () => {
    expect(uteis('2026-12-05', '2026-12-06')).toBe(0)
  })

  it('pula Sexta-feira Santa, 20/11 e os feriados da virada de ano', () => {
    expect(uteis('2026-04-01', '2026-04-06')).toBe(2)
    expect(uteis('2026-11-19', '2026-11-23')).toBe(1)
    expect(uteis('2026-12-24', '2027-01-04')).toBe(5)
  })

  it('pula feriado extra cadastrado', () => {
    const comExtra = criarCalendario([{ data: '2026-12-07', nome: 'Recesso' }])
    expect(uteis('2026-12-02', '2026-12-08', comExtra)).toBe(3)
  })

  it('relógio antes do início não dá número negativo', () => {
    expect(contagemDoPeriodo('2026-12-08', '2026-12-02', cal)).toEqual({ uteis: 0, corridos: 0 })
  })
})

describe('planoDeSaida', () => {
  it('adia prazo de entrega, prazo do cliente e partes abertas pelos dias parados', () => {
    expect(planoDeSaida(saida())).toEqual({
      diasUteis: 4,
      prazo: { de: '2026-12-02', para: '2026-12-08' },
      prazoCliente: { de: '2026-12-04', para: '2026-12-10' },
      partes: [{ id: 'a', de: '2026-12-03', para: '2026-12-09' }],
    })
  })

  it('devolve só datas: a hora não muda', () => {
    const plano = planoDeSaida(saida())
    expect(Object.keys(plano.prazo)).toEqual(['de', 'para'])
    expect(Object.keys(plano.partes[0])).toEqual(['id', 'de', 'para'])
  })

  it('deixa de fora parte concluída, de etapa removida ou desfeita e sem prazo', () => {
    const partes = [
      parte('aberta'),
      parte('concluida', { concluida: true }),
      parte('removida', { etapaRemovida: true }),
      parte('sem-prazo', { prazo: null }),
    ]
    expect(planoDeSaida(saida({ partes })).partes.map((p) => p.id)).toEqual(['aberta'])
  })

  it('data vazia continua vazia', () => {
    const plano = planoDeSaida(saida({ prazo: null, prazoCliente: null }))
    expect(plano.prazo).toEqual({ de: null, para: null })
    expect(plano.prazoCliente).toEqual({ de: null, para: null })
    expect(plano.partes).toHaveLength(1)
  })

  it('sem dia útil parado, nada muda', () => {
    expect(planoDeSaida(saida({ hoje: '2026-12-02' }))).toEqual({
      diasUteis: 0,
      prazo: { de: '2026-12-02', para: '2026-12-02' },
      prazoCliente: { de: '2026-12-04', para: '2026-12-04' },
      partes: [],
    })
  })

  it('prazo que cai em sábado anda a partir dele', () => {
    const plano = planoDeSaida(saida({ hoje: '2026-12-03', prazo: '2026-12-05' }))
    expect(plano.prazo).toEqual({ de: '2026-12-05', para: '2026-12-07' })
  })

  it('não altera a entrada', () => {
    const entrada = saida()
    const copia = structuredClone(entrada.partes)
    planoDeSaida(entrada)
    expect(entrada.partes).toEqual(copia)
  })
})

describe('prorrogacaoDisponivel', () => {
  const base = { inicio: '2026-12-02', prorrogados: 0, hoje: '2026-12-04', cal, prazo: '2026-12-10' }

  it('oferece os dias parados até hoje, só no prazo de entrega', () => {
    expect(prorrogacaoDisponivel(base)).toEqual({ dias: 2, de: '2026-12-10', para: '2026-12-14' })
  })

  it('depois de prorrogar, a saída completa o que falta e o resultado é igual ao de sem o botão', () => {
    const comBotao = planoDeSaida(saida({ prorrogados: 2, prazo: '2026-12-14' }))
    const semBotao = planoDeSaida(saida({ prorrogados: 0, prazo: '2026-12-10' }))
    expect(comBotao.prazo.para).toBe('2026-12-16')
    expect(semBotao.prazo.para).toBe('2026-12-16')
    // Prazo do cliente e partes andam o total, com ou sem o botão.
    expect(comBotao.prazoCliente).toEqual(semBotao.prazoCliente)
    expect(comBotao.partes).toEqual(semBotao.partes)
  })

  it('some depois de prorrogar, até passar outro dia útil', () => {
    const depois = { ...base, prorrogados: 2, prazo: '2026-12-14' }
    expect(prorrogacaoDisponivel(depois)).toBeNull()
    expect(prorrogacaoDisponivel({ ...depois, hoje: '2026-12-06' })).toBeNull()
    expect(prorrogacaoDisponivel({ ...depois, hoje: '2026-12-07' })).toEqual({
      dias: 1,
      de: '2026-12-14',
      para: '2026-12-15',
    })
  })

  it('com tudo já prorrogado (ou mais), a saída não anda o prazo de entrega', () => {
    for (const prorrogados of [4, 5]) {
      const plano = planoDeSaida(saida({ prorrogados, prazo: '2026-12-16' }))
      expect(plano.prazo).toEqual({ de: '2026-12-16', para: '2026-12-16' })
      expect(plano.prazoCliente.para).toBe('2026-12-10')
    }
  })

  it('sem prazo ou sem dia útil parado, não há botão', () => {
    expect(prorrogacaoDisponivel({ ...base, prazo: null })).toBeNull()
    expect(prorrogacaoDisponivel({ ...base, hoje: '2026-12-02' })).toBeNull()
  })
})

describe('situacaoDoStandBy e informacoesDoStandBy', () => {
  const anterior = periodo({ id: 'p0', inicio: '2026-11-19', fim: '2026-11-23', diasUteisParados: 1 })

  it('nunca parado: sem situação e sem linhas', () => {
    expect(situacaoDoStandBy([])).toEqual({ emStandBy: false, motivoStandBy: null, desde: null, periodoId: null })
    expect(informacoesDoStandBy([], '2026-12-08', cal)).toEqual([])
  })

  it('só períodos encerrados: não está parado, mas o registro aparece', () => {
    expect(situacaoDoStandBy([anterior]).emStandBy).toBe(false)
    expect(informacoesDoStandBy([anterior], '2026-12-08', cal)).toEqual(['Períodos anteriores: 19/11 a 23/11 (1 d.u.)'])
  })

  it('o período aberto vale, mesmo com outros no mesmo job', () => {
    expect(situacaoDoStandBy([anterior, periodo()])).toEqual({
      emStandBy: true,
      motivoStandBy: 'aguardando minuta',
      desde: '2026-12-02',
      periodoId: 'p1',
    })
  })

  it('mostra o período aberto, os anteriores em ordem e o que já foi compensado', () => {
    const maisAntigo = periodo({ id: 'p-1', inicio: '2026-04-01', fim: '2026-04-06', diasUteisParados: 2 })
    const linhas = informacoesDoStandBy([periodo({ diasUteisProrrogados: 2 }), anterior, maisAntigo], '2026-12-08', cal)
    expect(linhas).toEqual([
      'Em stand by desde 02/12/2026 · 4 dia(s) útil(eis) (6 corrido(s))',
      'Períodos anteriores: 01/04 a 06/04 (2 d.u.); 19/11 a 23/11 (1 d.u.)',
      'Já compensado no prazo: 2 d.u.',
    ])
  })

  it('usa os dias gravados na saída; sem eles, conta pelo calendário', () => {
    expect(informacoesDoStandBy([{ ...anterior, diasUteisParados: 2 }], '2026-12-08', cal)[0]).toContain('(2 d.u.)')
    expect(informacoesDoStandBy([{ ...anterior, diasUteisParados: null }], '2026-12-08', cal)[0]).toContain('(1 d.u.)')
  })
})

describe('Salvar da janela', () => {
  const parado = { emStandBy: true, motivoStandBy: 'aguardando minuta' }
  const andando = { emStandBy: false, motivoStandBy: null }

  it('decide entre entrar, mudar o motivo, sair e nada', () => {
    expect(acaoDoStandBy(andando, true, 'aguardando CDT')).toBe('entrar')
    expect(acaoDoStandBy(parado, true, 'aguardando CDT')).toBe('mudar_motivo')
    expect(acaoDoStandBy(parado, true, '  aguardando minuta ')).toBe('nada')
    expect(acaoDoStandBy(parado, false, 'aguardando minuta')).toBe('sair')
    expect(acaoDoStandBy(andando, false, '')).toBe('nada')
  })

  it('marcado exige motivo, mesmo que sejam só espaços', () => {
    expect(erroDoStandBy(true, '')).toBe('Informe o motivo do stand by.')
    expect(erroDoStandBy(true, '   ')).toBe('Informe o motivo do stand by.')
    expect(erroDoStandBy(true, 'aguardando CDT')).toBeNull()
    expect(erroDoStandBy(false, '')).toBeNull()
  })
})

describe('podeMexerNoStandBy', () => {
  const ativo = { liberado: false, cancelado: false }

  it('só a coordenação', () => {
    expect(podeMexerNoStandBy('coordenacao', ativo)).toBe(true)
    expect(podeMexerNoStandBy('comercial', ativo)).toBe(false)
    expect(podeMexerNoStandBy('financeiro', ativo)).toBe(false)
    expect(podeMexerNoStandBy('executor', ativo)).toBe(false)
    expect(podeMexerNoStandBy(null, ativo)).toBe(false)
  })

  it('job liberado ou cancelado, não', () => {
    expect(podeMexerNoStandBy('coordenacao', { liberado: true, cancelado: false })).toBe(false)
    expect(podeMexerNoStandBy('coordenacao', { liberado: false, cancelado: true })).toBe(false)
  })
})

describe('textos', () => {
  const linha: LinhaDoHistoricoDePrazo = {
    deData: '2026-12-02',
    deHora: null,
    paraData: '2026-12-08',
    paraHora: null,
    motivo: 'stand by de 4 dias úteis',
    situacao: 'aplicado',
    solicitadoEm: '2026-12-08T15:00:00Z',
  }

  it('frase do histórico, sem e com hora', () => {
    expect(textoDoHistoricoDePrazo(linha)).toBe(
      'Prazo alterado de 02/12 para 08/12 em 08/12 · stand by de 4 dias úteis',
    )
    expect(textoDoHistoricoDePrazo({ ...linha, deHora: '18:00:00', paraHora: '18:00' })).toBe(
      'Prazo alterado de 02/12 18:00 para 08/12 18:00 em 08/12 · stand by de 4 dias úteis',
    )
  })

  it('a data do registro é a de São Paulo, não o corte em UTC', () => {
    expect(textoDoHistoricoDePrazo({ ...linha, solicitadoEm: '2026-12-09T01:30:00Z' })).toContain('em 08/12 ·')
  })

  it('linhas não aplicadas ficam para a T-74', () => {
    for (const situacao of ['pendente', 'autorizado', 'recusado'] as const) {
      expect(textoDoHistoricoDePrazo({ ...linha, situacao })).toBeNull()
    }
  })

  it('singular e plural dos dias e da mensagem de saída', () => {
    expect(diasUteisPorExtenso(1)).toBe('1 dia útil')
    expect(diasUteisPorExtenso(4)).toBe('4 dias úteis')
    expect(mensagemDaSaida(0)).toBe('Stand by encerrado.')
    expect(mensagemDaSaida(1)).toBe('Stand by encerrado. Prazos adiados em 1 dia útil.')
    expect(mensagemDaSaida(4)).toBe('Stand by encerrado. Prazos adiados em 4 dias úteis.')
  })

  it('dica da lista com o motivo e a data', () => {
    expect(dicaDoStandBy('aguardando minuta', '2026-12-02')).toBe('aguardando minuta (desde 02/12)')
    expect(dicaDoStandBy('aguardando minuta', null)).toBe('aguardando minuta')
    expect(dicaDoStandBy(null, null)).toBe('')
  })
})
