import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { criarCalendario, type DataISO, somarDiasUteis } from '../diasUteis'
import type { ParametrosPrazo } from '../prazo-orcamento'
import type { EstadoDoFormulario } from './formulario'
import {
  acompanharDataDaSugestao,
  alternarSemHorario,
  type ContextoDoPrazo,
  dataDigitadaCompleta,
  definirHoraDoPrazo,
  digitarDataDoPrazo,
  digitarDiasDaOpcao,
  digitarDiasDoPrazo,
  escolherTipoDePrazo,
  itensParaPrazo,
  prazoManualPorFornecedor,
  sincronizarPrazo,
  situacaoDoPrazo,
  textoDoCampoDeDias,
  usarSugestaoDoPrazo,
} from './formularioPrazo'
import { type CotacaoGravavel, type ItemGravavel, itemDoDominio, novoItemGravavel, novoOrcamento } from './gravacao'
import type { Servico } from './item'
import { aplicarHeranca } from './item'
import { etapasVisiveis, ORDEM_DOS_VALORES, ordemDoPrazo } from './revelacao'

// Padrões de docs/14 §4.13 (só no teste: em produção vêm de configuracao_empresa).
const P: ParametrosPrazo = {
  laudasPorDia: 20,
  paginasPorDia: 30,
  minutosPorDia: 5,
  folgaPrazoClienteDu: 1,
  horaPadrao: '18:00',
}
const SABADO = '2026-12-05'
const catalogo = catalogoDeTeste()

function contexto(hoje: DataISO = SABADO, extra: Partial<ContextoDoPrazo> = {}): ContextoDoPrazo {
  return { catalogo, parametros: P, hoje, calendario: criarCalendario(), ...extra }
}

function bloco(id: string, servico: Servico, extra: Partial<ItemGravavel> = {}): ItemGravavel {
  const base = novoItemGravavel(id, servico, `${id}-d`)
  return { ...base, ...extra }
}

/** Tradução simples de inglês para português com `palavras` (3.000 palavras = 22 laudas = 2 dias úteis). */
function traducao(id: string, palavras: number | null = 3000, extra: Partial<ItemGravavel> = {}): ItemGravavel {
  const base = novoItemGravavel(id, 'simples', `${id}-d`)
  return {
    ...base,
    idiomaOrigem: 'en',
    destinos: [{ ...base.destinos[0], idioma: 'pt' }],
    palavras,
    ...extra,
  }
}

function cotacaoComPrazo(prazo: number | null): CotacaoGravavel {
  return {
    fornecedorId: null,
    fornecedorValor: null,
    fornecedorMoeda: 'BRL',
    fornecedorPrazoDu: prazo,
    acrescimoPct: null,
    valorClienteManual: null,
    estimada: false,
    interpretes: [],
  }
}

/** Japonês para português: o destino vai para fornecedor externo, com o prazo dele na cotação. */
function japones(id: string, prazoDoFornecedor: number | null): ItemGravavel {
  const base = novoItemGravavel(id, 'simples', `${id}-d`)
  return {
    ...base,
    idiomaOrigem: 'ja',
    destinos: [{ ...base.destinos[0], idioma: 'pt', cotacao: cotacaoComPrazo(prazoDoFornecedor) }],
    palavras: 3000,
  }
}

function estado(itens: ItemGravavel[], orc: Partial<EstadoDoFormulario['orc']> = {}): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), itens, ...orc },
    clienteTexto: 'Acme',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  }
}

/** Com o tipo escolhido e a sincronização feita, como a tela deixa depois do primeiro clique. */
function comTipo(itens: ItemGravavel[], tipo: 'ideal' | 'fatal' | 'data', orc = {}, ctx = contexto()) {
  const e = estado(itens, orc)
  return escolherTipoDePrazo(e, tipo, ctx, null).estado
}

describe('base e feriado (R6, R14)', () => {
  it('sábado conta a partir de segunda: 2 dias úteis = quarta; o cliente (folga 1) = quinta', () => {
    const e = comTipo([traducao('a')], 'ideal')
    expect(e.orc).toMatchObject({
      prazoTipo: 'ideal',
      prazoDias: 2,
      prazo: '2026-12-09',
      prazoClienteDias: 3,
      prazoCliente: '2026-12-10',
      prazoManual: false,
      prazoHora: null,
    })
  })

  it('feriado no caminho não conta: hoje 30/10/2026, 2 dias úteis passam por 02/11 (Finados)', () => {
    const ctx = contexto('2026-10-30')
    const e = comTipo([traducao('a')], 'ideal', {}, ctx)
    expect(e.orc.prazo).toBe(somarDiasUteis('2026-10-30', 2, ctx.calendario))
    expect(e.orc.prazo).toBe('2026-11-04')
    const s = situacaoDoPrazo(e.orc, ctx)
    expect(s.avisoFeriado).toContain('⚠ Feriado no período:')
    expect(s.avisoFeriado).toContain('(02/11/2026, segunda)')
    expect(s.avisoFeriado).toContain('esse dia não conta no prazo.')
  })

  it('dois feriados vão no plural', () => {
    const ctx = contexto('2026-10-30')
    const e = estado([traducao('a')], { prazoTipo: 'data', prazo: '2026-12-28', prazoCliente: '2026-12-28' })
    const aviso = situacaoDoPrazo(e.orc, ctx).avisoFeriado
    expect(aviso).toContain('⚠ Feriados no período:')
    expect(aviso).toContain('esses dias não contam no prazo.')
  })

  it('feriado extra cadastrado entra no aviso e não conta nos dias', () => {
    const ctx = contexto('2026-12-07', {
      calendario: criarCalendario([{ data: '2026-12-08', nome: 'Aniversário da cidade' }]),
    })
    const e = comTipo([traducao('a')], 'ideal', {}, ctx)
    // 07/12 (segunda) é a base; 08/12 é feriado extra: 1º dia útil = 09/12, 2º = 10/12.
    expect(e.orc.prazo).toBe('2026-12-10')
    expect(situacaoDoPrazo(e.orc, ctx).avisoFeriado).toContain('Aniversário da cidade (08/12/2026, terça)')
  })

  it('feriado em fim de semana não aparece', () => {
    const ctx = contexto('2026-11-13')
    // 15/11/2026 (Proclamação da República) é domingo: não conta nem aparece.
    expect(ctx.calendario.nomeDoFeriado('2026-11-15')).toBeDefined()
    const e = estado([traducao('a')], { prazoTipo: 'data', prazo: '2026-11-16', prazoCliente: '2026-11-16' })
    expect(situacaoDoPrazo(e.orc, ctx).avisoFeriado).toBeNull()
  })
})

describe('acompanhar a sugestão (R2, R6)', () => {
  const ctx = contexto()

  it('sem digitar, mudar as palavras muda os dias', () => {
    const e = comTipo([traducao('a')], 'ideal')
    expect(e.orc.prazoDias).toBe(2)
    const mais = { ...e, orc: { ...e.orc, itens: [{ ...e.orc.itens[0], palavras: 6000 }] } }
    expect(sincronizarPrazo(mais, ctx).orc).toMatchObject({ prazoDias: 3, prazo: '2026-12-10', prazoManual: false })
  })

  it('digitar 5 fixa; mudar as palavras não muda; "Para o cliente" acompanha os 5', () => {
    const e = comTipo([traducao('a')], 'ideal')
    const digitado = digitarDiasDoPrazo(e, 5, ctx).estado
    expect(digitado.orc).toMatchObject({ prazoDias: 5, prazoManual: true, prazo: '2026-12-14', prazoClienteDias: 6 })
    const mais = { ...digitado, orc: { ...digitado.orc, itens: [{ ...digitado.orc.itens[0], palavras: 6000 }] } }
    expect(sincronizarPrazo(mais, ctx).orc).toMatchObject({ prazoDias: 5, prazoManual: true })
    expect(situacaoDoPrazo(digitado.orc, ctx).textoCliente).toBe('5-6 dias úteis após a aprovação')
  })

  it('apagar o campo (ou 0, negativo, fração) volta à sugestão', () => {
    const digitado = digitarDiasDoPrazo(comTipo([traducao('a')], 'ideal'), 5, ctx).estado
    for (const vazio of [null, 0, -1, 1.5]) {
      const r = digitarDiasDoPrazo(digitado, vazio, ctx).estado
      expect(r.orc).toMatchObject({ prazoDias: 2, prazoManual: false })
    }
  })

  it('trocar entre ideal e fatal volta a acompanhar', () => {
    const digitado = digitarDiasDoPrazo(comTipo([traducao('a')], 'ideal'), 5, ctx).estado
    const fatal = escolherTipoDePrazo(digitado, 'fatal', ctx, null).estado
    expect(fatal.orc).toMatchObject({ prazoTipo: 'fatal', prazoDias: 2, prazoManual: false })
    const ideal = escolherTipoDePrazo(fatal, 'ideal', ctx, null).estado
    expect(ideal.orc).toMatchObject({ prazoTipo: 'ideal', prazoDias: 2 })
  })

  it('a conta da sincronização repetida devolve o mesmo objeto', () => {
    const e = comTipo([traducao('a')], 'ideal')
    expect(sincronizarPrazo(e, ctx)).toBe(e)
    expect(sincronizarPrazo(sincronizarPrazo(e, ctx), ctx)).toBe(e)
  })

  it('sem tipo escolhido nada é calculado e o mesmo objeto volta', () => {
    const e = estado([traducao('a')])
    expect(sincronizarPrazo(e, ctx)).toBe(e)
  })

  it('só digitar dias no ideal ou no fatal sem opções vale', () => {
    const e = comTipo([traducao('a')], 'data')
    expect(digitarDiasDoPrazo(e, 5, ctx).estado).toBe(e)
  })
})

describe('campo de dias enquanto se edita (R6)', () => {
  const ctx = contexto()

  it('apagado, o campo fica vazio na edição e o prazo já segue a sugestão; ao sair mostra a sugestão', () => {
    const digitado = digitarDiasDoPrazo(comTipo([traducao('a')], 'ideal'), 5, ctx).estado
    expect(textoDoCampoDeDias('5', digitado.orc.prazoDias)).toBe('5')
    const apagado = digitarDiasDoPrazo(digitado, null, ctx).estado
    expect(apagado.orc).toMatchObject({ prazoDias: 2, prazoManual: false })
    expect(textoDoCampoDeDias('', apagado.orc.prazoDias)).toBe('')
    // depois de apagar, digitar 7 vale 7 (e não 27)
    const sete = digitarDiasDoPrazo(apagado, 7, ctx).estado
    expect(textoDoCampoDeDias('7', sete.orc.prazoDias)).toBe('7')
    expect(sete.orc.prazoDias).toBe(7)
    expect(textoDoCampoDeDias(null, apagado.orc.prazoDias)).toBe('2')
    expect(textoDoCampoDeDias(null, null)).toBe('')
  })
})

describe('tipos de prazo (R1, R7, R9)', () => {
  const ctx = contexto()

  it('ideal 2 dias: "2-3 dias úteis após a aprovação" e prazo interno', () => {
    const e = comTipo([traducao('a')], 'ideal')
    const s = situacaoDoPrazo(e.orc, ctx)
    expect(s.textoCliente).toBe('2-3 dias úteis após a aprovação')
    expect(s.dataInterna).toBe('2026-12-09')
  })

  it('fatal 1 dia: "1 dia útil após a aprovação" e cliente = prazo', () => {
    const e = comTipo([traducao('a', 1000)], 'fatal')
    expect(e.orc).toMatchObject({ prazoDias: 1, prazoClienteDias: 1 })
    expect(e.orc.prazoCliente).toBe(e.orc.prazo)
    expect(situacaoDoPrazo(e.orc, ctx).textoCliente).toBe('1 dia útil após a aprovação')
  })

  it('a folga vem do parâmetro: folga 2 muda a data do cliente', () => {
    const c = contexto(SABADO, { parametros: { ...P, folgaPrazoClienteDu: 2 } })
    const e = comTipo([traducao('a')], 'ideal', {}, c)
    expect(e.orc).toMatchObject({ prazoClienteDias: 4, prazoCliente: '2026-12-11' })
    expect(situacaoDoPrazo(e.orc, c).textoCliente).toBe('3-4 dias úteis após a aprovação')
  })

  it('data com horário: prazo e cliente iguais, "até 15/12/2026 às 18:00", sem dias', () => {
    let e = comTipo([traducao('a')], 'data')
    e = digitarDataDoPrazo(e, '2026-12-15', ctx).estado
    e = alternarSemHorario(e, false, P).estado
    expect(e.orc).toMatchObject({
      prazoTipo: 'data',
      prazo: '2026-12-15',
      prazoCliente: '2026-12-15',
      prazoHora: '18:00',
      prazoDias: null,
      prazoClienteDias: null,
    })
    expect(situacaoDoPrazo(e.orc, ctx).textoCliente).toBe('até 15/12/2026 às 18:00')
  })

  it('data sem horário: "até 15/12/2026"', () => {
    const e = digitarDataDoPrazo(comTipo([traducao('a')], 'data'), '2026-12-15', ctx).estado
    expect(situacaoDoPrazo(e.orc, ctx).textoCliente).toBe('até 15/12/2026')
    expect(e.orc.prazoHora).toBeNull()
  })

  it('de data para ideal, a hora e a data digitada somem', () => {
    let e = digitarDataDoPrazo(comTipo([traducao('a')], 'data'), '2026-12-15', ctx).estado
    e = alternarSemHorario(e, false, P).estado
    const ideal = escolherTipoDePrazo(e, 'ideal', ctx, null).estado
    expect(ideal.orc).toMatchObject({ prazoTipo: 'ideal', prazoHora: null, prazo: '2026-12-09', prazoDias: 2 })
  })

  it('"Sem horário definido" desmarcado com hora vazia usa o horário padrão da configuração', () => {
    const e = comTipo([traducao('a')], 'data')
    expect(alternarSemHorario(e, false, { ...P, horaPadrao: '17:30' }).estado.orc.prazoHora).toBe('17:30')
  })

  it('desmarcar com hora digitada mantém a hora; marcar tira a hora', () => {
    let e = comTipo([traducao('a')], 'data')
    e = definirHoraDoPrazo(e, '09:15').estado
    expect(alternarSemHorario(e, false, P).estado.orc.prazoHora).toBe('09:15')
    expect(alternarSemHorario(e, true, P).estado.orc.prazoHora).toBeNull()
    expect(definirHoraDoPrazo(e, 'abc').estado.orc.prazoHora).toBeNull()
  })

  it('hora só existe no tipo data', () => {
    const e = comTipo([traducao('a')], 'ideal')
    expect(definirHoraDoPrazo(e, '10:00').estado).toBe(e)
    expect(alternarSemHorario(e, false, P).estado).toBe(e)
  })

  it('escolher "Data" abre vazio ou com a última data digitada', () => {
    const e = estado([traducao('a')])
    expect(escolherTipoDePrazo(e, 'data', ctx, null).estado.orc).toMatchObject({ prazoTipo: 'data', prazo: null })
    expect(escolherTipoDePrazo(e, 'data', ctx, '2026-12-20').estado.orc).toMatchObject({
      prazo: '2026-12-20',
      prazoCliente: '2026-12-20',
    })
  })

  it('data inválida não entra', () => {
    const e = comTipo([traducao('a')], 'data')
    expect(digitarDataDoPrazo(e, '2026-13-45', ctx).estado.orc.prazo).toBeNull()
  })
})

describe('digitar a data pelo teclado (T-190)', () => {
  const ctx = contexto()

  it('o ano ainda pela metade (ou com 2 dígitos) não é data', () => {
    for (const parcial of ['0002-12-28', '0020-12-28', '0202-12-28', '0026-12-28', '1999-12-28', '20261-12-28'])
      expect(dataDigitadaCompleta(parcial)).toBeNull()
  })

  it('data completa vale, mesmo em sábado ou feriado (é a data exigida pelo cliente)', () => {
    expect(dataDigitadaCompleta('2026-12-28')).toBe('2026-12-28')
    expect(dataDigitadaCompleta('2026-12-05')).toBe('2026-12-05')
    expect(dataDigitadaCompleta('2026-12-25')).toBe('2026-12-25')
    expect(dataDigitadaCompleta('2000-01-01')).toBe('2000-01-01')
  })

  it('data que não existe ou campo vazio não é data', () => {
    expect(dataDigitadaCompleta('2026-02-30')).toBeNull()
    expect(dataDigitadaCompleta('')).toBeNull()
  })

  it('cada tecla do ano não vira prazo; o último dígito preenche prazo e prazo do cliente', () => {
    let e = comTipo([traducao('a')], 'data')
    for (const parcial of ['0002-12-28', '0020-12-28', '0202-12-28']) {
      e = digitarDataDoPrazo(e, parcial, ctx).estado
      expect(e.orc).toMatchObject({ prazo: null, prazoCliente: null })
    }
    e = digitarDataDoPrazo(e, '2026-12-28', ctx).estado
    expect(e.orc).toMatchObject({ prazo: '2026-12-28', prazoCliente: '2026-12-28' })
  })
})

describe('sugestão da tela (R3)', () => {
  const ctx = contexto()

  it('traz o número e a conta por parcela', () => {
    const s = situacaoDoPrazo(estado([traducao('a')]).orc, ctx)
    expect(s.textoSugestao).toBe('Sugestão do sistema: 2 dias úteis')
    expect(s.decomposicao).toBe('Tradução e revisão: 2 dias úteis')
    expect(s.dataSugerida).toBe('2026-12-09')
  })

  it('sem palavras: pede as palavras', () => {
    const s = situacaoDoPrazo(estado([traducao('a', null)]).orc, ctx)
    expect(s.textoSugestao).toContain('informe as palavras')
    expect(s.dataSugerida).toBeNull()
  })

  it('juramentada com CDT sem dias: pede os dias a mais', () => {
    const item = bloco('a', 'juramentada', {
      idiomaOrigem: 'en',
      destinos: [{ ...novoItemGravavel('x', 'juramentada', 'a-d').destinos[0], idioma: 'pt' }],
      palavras: 1000,
      extras: { ...novoItemGravavel('x', 'juramentada', 'a-d').extras, cdt: { valorTotal: null, diasUteis: null } },
    })
    expect(situacaoDoPrazo(estado([item]).orc, ctx).textoSugestao).toContain('informe quantos dias úteis a mais CDT')
  })

  it('com tradutor externo: a sugestão é manual e a tela não mostra frase', () => {
    const s = situacaoDoPrazo(estado([japones('a', null)]).orc, ctx)
    expect(s.sugestao.tipo).toBe('manual_fornecedor')
    expect(s.textoSugestao).toBeNull()
  })

  it('usa os mesmos itens da janela (um por item gravável)', () => {
    const e = estado([traducao('a'), traducao('b')])
    expect(itensParaPrazo(e.orc, catalogo)).toHaveLength(2)
  })
})

describe('botão "Usar" e acompanhar a data (R4, R10)', () => {
  const ctx = contexto()

  it('aparece só com valor diferente da sugestão; some quando igual', () => {
    const e = comTipo([traducao('a')], 'ideal')
    expect(situacaoDoPrazo(e.orc, ctx).botaoUsar).toBeNull()
    const digitado = digitarDiasDoPrazo(e, 5, ctx).estado
    expect(situacaoDoPrazo(digitado.orc, ctx).botaoUsar).toEqual({ rotulo: 'Usar 2 dias úteis', tipo: 'dias' })
    const usado = usarSugestaoDoPrazo(digitado, ctx)
    expect(usado.resultado.estado.orc).toMatchObject({ prazoDias: 2, prazoManual: false })
    expect(usado.dataAutomatica).toBeNull()
  })

  it('não aparece sem sugestão com número, sem tipo, nem com opções', () => {
    expect(situacaoDoPrazo(comTipo([traducao('a', null)], 'ideal').orc, ctx).botaoUsar).toBeNull()
    expect(situacaoDoPrazo(estado([traducao('a')]).orc, ctx).botaoUsar).toBeNull()
    const comOpcoes = comTipo([traducao('a'), traducao('b', 8000)], 'ideal', { comOpcoes: true })
    const digitada = digitarDiasDaOpcao(comOpcoes, 0, 9, ctx).estado
    expect(situacaoDoPrazo(digitada.orc, ctx).botaoUsar).toBeNull()
    expect(usarSugestaoDoPrazo(digitada, ctx).resultado.estado).toBe(digitada)
  })

  it('em data usa a data sugerida e devolve a data automática', () => {
    const e = digitarDataDoPrazo(comTipo([traducao('a')], 'data'), '2026-12-20', ctx).estado
    expect(situacaoDoPrazo(e.orc, ctx).botaoUsar).toEqual({ rotulo: 'Usar 09/12/2026', tipo: 'data' })
    const usado = usarSugestaoDoPrazo(e, ctx)
    expect(usado.resultado.estado.orc).toMatchObject({ prazo: '2026-12-09', prazoCliente: '2026-12-09' })
    expect(usado.dataAutomatica).toBe('2026-12-09')
    expect(situacaoDoPrazo(usado.resultado.estado.orc, ctx).botaoUsar).toBeNull()
  })

  it('depois de usar, a data acompanha a nova sugestão com o aviso', () => {
    const usado = usarSugestaoDoPrazo(
      digitarDataDoPrazo(comTipo([traducao('a')], 'data'), '2026-12-20', ctx).estado,
      ctx,
    )
    const e = usado.resultado.estado
    const mais = { ...e, orc: { ...e.orc, itens: [{ ...e.orc.itens[0], palavras: 6000 }] } }
    const r = acompanharDataDaSugestao(mais, usado.dataAutomatica, ctx)
    expect(r.estado.orc).toMatchObject({ prazo: '2026-12-10', prazoCliente: '2026-12-10' })
    expect(r.ultimaAutomatica).toBe('2026-12-10')
    expect(r.aviso).toBe('Prazo atualizado para 10/12/2026 conforme a nova sugestão.')
  })

  it('data digitada à mão não é mexida', () => {
    const usado = usarSugestaoDoPrazo(
      digitarDataDoPrazo(comTipo([traducao('a')], 'data'), '2026-12-20', ctx).estado,
      ctx,
    )
    const digitada = digitarDataDoPrazo(usado.resultado.estado, '2026-12-18', ctx).estado
    const mais = { ...digitada, orc: { ...digitada.orc, itens: [{ ...digitada.orc.itens[0], palavras: 6000 }] } }
    const r = acompanharDataDaSugestao(mais, usado.dataAutomatica, ctx)
    expect(r.estado).toBe(mais)
    expect(r.aviso).toBeNull()
  })

  it('sem data automática lembrada ou fora do tipo data, nada acompanha', () => {
    const e = digitarDataDoPrazo(comTipo([traducao('a')], 'data'), '2026-12-20', ctx).estado
    expect(acompanharDataDaSugestao(e, null, ctx).estado).toBe(e)
    const ideal = comTipo([traducao('a')], 'ideal')
    expect(acompanharDataDaSugestao(ideal, '2026-12-09', ctx).estado).toBe(ideal)
  })
})

describe('alerta de prazo menor que a sugestão (R15)', () => {
  const ctx = contexto()

  it('aparece quando o prazo é anterior; igual ou posterior não', () => {
    const e = comTipo([traducao('a')], 'data')
    const antes = digitarDataDoPrazo(e, '2026-12-08', ctx).estado
    expect(situacaoDoPrazo(antes.orc, ctx).alertaAntesDaSugestao).toBe(
      '⚠ O prazo informado (08/12/2026) é anterior à sugestão (09/12/2026). Confira se está correto.',
    )
    expect(situacaoDoPrazo(digitarDataDoPrazo(e, '2026-12-09', ctx).estado.orc, ctx).alertaAntesDaSugestao).toBeNull()
    expect(situacaoDoPrazo(digitarDataDoPrazo(e, '2026-12-10', ctx).estado.orc, ctx).alertaAntesDaSugestao).toBeNull()
  })

  it('em ideal, dias menores que a sugestão alertam', () => {
    const e = digitarDiasDoPrazo(comTipo([traducao('a')], 'ideal'), 1, ctx).estado
    expect(situacaoDoPrazo(e.orc, ctx).alertaAntesDaSugestao).toContain('é anterior à sugestão')
  })

  it('com opções nunca', () => {
    const e = digitarDiasDaOpcao(
      comTipo([traducao('a'), traducao('b')], 'ideal', { comOpcoes: true }),
      0,
      1,
      ctx,
    ).estado
    expect(situacaoDoPrazo(e.orc, ctx).alertaAntesDaSugestao).toBeNull()
  })
})

describe('opções (R11, R12)', () => {
  const ctx = contexto()
  // Opção 1: 2 dias úteis; opção 2: 4 dias úteis (11.000 palavras = 79 laudas).
  const itens = () => [traducao('a'), traducao('b', 11000)]

  it('cada opção segue a sugestão dela e o prazo geral é a maior data', () => {
    const e = comTipo(itens(), 'ideal', { comOpcoes: true })
    const [a, b] = e.orc.itens
    expect(a.prazoDaOpcao).toEqual({ dias: 2, data: '2026-12-09', clienteDias: 3, manual: false })
    expect(b.prazoDaOpcao).toEqual({ dias: 4, data: '2026-12-11', clienteDias: 5, manual: false })
    expect(e.orc).toMatchObject({
      prazo: '2026-12-11',
      prazoCliente: '2026-12-14',
      prazoDias: null,
      prazoClienteDias: null,
      prazoManual: false,
    })
  })

  it('a situação traz uma linha por opção com rótulo, sugestão e texto do cliente', () => {
    const s = situacaoDoPrazo(comTipo(itens(), 'ideal', { comOpcoes: true }).orc, ctx)
    expect(s.porOpcao).toHaveLength(2)
    expect(s.porOpcao[0]).toMatchObject({
      rotulo: 'Opção 1 · Tradução Simples',
      textoSugestao: 'sugestão: 2 dias úteis',
      decomposicao: 'Tradução e revisão: 2 dias úteis',
      textoCliente: '2-3 dias úteis após a aprovação',
    })
    expect(s.porOpcao[1].textoCliente).toBe('4-5 dias úteis após a aprovação')
    expect(s.textoCliente).toBeNull()
    expect(s.botaoUsar).toBeNull()
  })

  it('opção com dias digitados mantém; a outra segue a sugestão', () => {
    const e = digitarDiasDaOpcao(comTipo(itens(), 'ideal', { comOpcoes: true }), 0, 6, ctx).estado
    expect(e.orc.itens[0].prazoDaOpcao).toEqual({ dias: 6, data: '2026-12-15', clienteDias: 7, manual: true })
    const mais = { ...e, orc: { ...e.orc, itens: e.orc.itens.map((it) => ({ ...it, palavras: 1000 })) } }
    const r = sincronizarPrazo(mais, ctx)
    expect(r.orc.itens[0].prazoDaOpcao).toMatchObject({ dias: 6, manual: true })
    expect(r.orc.itens[1].prazoDaOpcao).toMatchObject({ dias: 1, manual: false })
    expect(r.orc.prazo).toBe('2026-12-15')
  })

  it('apagar os dias da opção volta a acompanhar', () => {
    const digitado = digitarDiasDaOpcao(comTipo(itens(), 'ideal', { comOpcoes: true }), 0, 6, ctx).estado
    const r = digitarDiasDaOpcao(digitado, 0, null, ctx).estado
    expect(r.orc.itens[0].prazoDaOpcao).toMatchObject({ dias: 2, manual: false })
  })

  it('no fatal os dias do cliente são os mesmos da opção', () => {
    const e = comTipo(itens(), 'fatal', { comOpcoes: true })
    expect(e.orc.itens[0].prazoDaOpcao.clienteDias).toBe(2)
    expect(e.orc.itens[1].prazoDaOpcao.clienteDias).toBe(4)
  })

  it('com tipo data e opções, uma data só e prazo das opções limpo', () => {
    const ideal = comTipo(itens(), 'ideal', { comOpcoes: true })
    const data = escolherTipoDePrazo(ideal, 'data', ctx, null).estado
    expect(data.orc).toMatchObject({ prazoTipo: 'data', prazo: null })
    expect(data.orc.itens.every((it) => it.prazoDaOpcao.dias === null && it.prazoDaOpcao.data === null)).toBe(true)
    const comData = digitarDataDoPrazo(data, '2026-12-18', ctx).estado
    expect(comData.orc).toMatchObject({ prazo: '2026-12-18', prazoCliente: '2026-12-18' })
    expect(situacaoDoPrazo(comData.orc, ctx).porOpcao).toEqual([])
  })

  it('desligar as opções não perde o prazo geral', () => {
    const e = comTipo(itens(), 'ideal', { comOpcoes: true })
    const semOpcoes = { ...e, orc: { ...e.orc, comOpcoes: false } }
    const r = sincronizarPrazo(semOpcoes, ctx)
    expect(r.orc.prazoTipo).toBe('ideal')
    expect(r.orc.prazo).not.toBeNull()
    expect(r.orc.prazoDias).not.toBeNull()
  })

  it('digitar dias de opção sem opções não faz nada', () => {
    const e = comTipo([traducao('a'), traducao('b')], 'ideal')
    expect(digitarDiasDaOpcao(e, 0, 5, ctx).estado).toBe(e)
  })

  it('a sincronização repetida devolve o mesmo objeto', () => {
    const e = comTipo(itens(), 'ideal', { comOpcoes: true })
    expect(sincronizarPrazo(e, ctx)).toBe(e)
  })
})

describe('opção com etapas ou idiomas ligados: um prazo só (T-196)', () => {
  const ctx = contexto()
  const etapa = (id: string, n: 1 | 2, palavras?: number): ItemGravavel => ({
    ...traducao(id, palavras),
    dupla: { grupo: 'g', etapa: n },
  })
  const itens = () => [etapa('e1', 1), etapa('e2', 2, 11000), traducao('s')]

  it('uma linha por opção, com a sugestão das partes juntas; todas guardam o mesmo prazo', () => {
    const e = comTipo(itens(), 'ideal', { comOpcoes: true })
    const s = situacaoDoPrazo(e.orc, ctx)
    expect(s.porOpcao.map((o) => [o.indice, o.rotulo])).toEqual([
      [0, 'Opção 1 · Tradução Simples'],
      [1, 'Opção 2 · Tradução Simples'],
    ])
    const [e1, e2, avulsa] = e.orc.itens.map((it) => it.prazoDaOpcao)
    expect(e2).toEqual(e1)
    const semOpcoes = situacaoDoPrazo(comTipo(itens().slice(0, 2), 'ideal').orc, ctx).sugestao
    expect(semOpcoes.tipo === 'calculada' && semOpcoes.total).toBe(e1.dias)
    expect(avulsa.dias).toBe(2)
    expect(e.orc.prazo).toBe(e1.data)
  })

  it('dias digitados valem para a opção inteira e pulam o fim de semana; a outra opção não muda', () => {
    const e = digitarDiasDaOpcao(comTipo(itens(), 'ideal', { comOpcoes: true }), 0, 6, ctx).estado
    const digitado = { dias: 6, data: '2026-12-15', clienteDias: 7, manual: true }
    expect(e.orc.itens.map((it) => it.prazoDaOpcao.manual)).toEqual([true, true, false])
    expect(e.orc.itens[0].prazoDaOpcao).toEqual(digitado)
    expect(e.orc.itens[1].prazoDaOpcao).toEqual(digitado)
    const outra = digitarDiasDaOpcao(e, 1, 4, ctx).estado
    expect(outra.orc.itens.map((it) => it.prazoDaOpcao.dias)).toEqual([6, 6, 4])
    expect(digitarDiasDaOpcao(e, 2, 4, ctx).estado).toBe(e)
  })

  it('formato antigo: cada etapa continua com o prazo dela', () => {
    const e = comTipo(itens(), 'ideal', { comOpcoes: true, opcoesPorServico: true })
    expect(situacaoDoPrazo(e.orc, ctx).porOpcao).toHaveLength(3)
    const d = digitarDiasDaOpcao(e, 1, 9, ctx).estado
    expect(d.orc.itens.map((it) => it.prazoDaOpcao.dias)).toEqual([2, 9, 2])
  })
})

describe('fornecedor externo (R8, R13)', () => {
  const ctx = contexto()

  it('com o prazo do fornecedor: entrega e aviso quando o prazo do orçamento não é posterior', () => {
    const base = comTipo([japones('a', 5)], 'data')
    const igual = digitarDataDoPrazo(base, '2026-12-14', ctx).estado
    const [linha] = situacaoDoPrazo(igual.orc, ctx).fornecedores
    expect(linha.texto).toBe(
      'Fornecedor entrega em 5 dias úteis (se aprovado hoje, 14/12/2026). Defina o prazo ao cliente com folga para revisão e possíveis atrasos.',
    )
    expect(linha.aviso).toBe('O prazo do orçamento (14/12/2026) não é posterior à entrega do fornecedor.')
    expect(linha).toMatchObject({ idiomaOrigem: 'ja', idiomaDestino: 'pt' })
    const depois = digitarDataDoPrazo(base, '2026-12-15', ctx).estado
    expect(situacaoDoPrazo(depois.orc, ctx).fornecedores[0].aviso).toBeNull()
  })

  it('1 dia útil no singular', () => {
    const e = estado([japones('a', 1)])
    expect(situacaoDoPrazo(e.orc, ctx).fornecedores[0].texto).toContain('Fornecedor entrega em 1 dia útil (')
  })

  it('sem prazo do fornecedor: nenhuma linha de fornecedor, mesmo com dois destinos', () => {
    const a = japones('a', null)
    const dois = {
      ...a,
      destinos: [a.destinos[0], { ...a.destinos[0], id: 'a-d2', idioma: 'es' }],
    }
    const e = estado([dois, japones('b', null)])
    expect(situacaoDoPrazo(e.orc, ctx).fornecedores).toEqual([])
  })

  it('destino externo em Interpretação não conta', () => {
    const e = estado([bloco('a', 'interpretacao', { idiomaOrigem: 'ja' })])
    expect(situacaoDoPrazo(e.orc, ctx).fornecedores).toEqual([])
  })

  it('dias que ainda são os de uma sugestão anterior, não digitados, pedem conferência', () => {
    const e = estado([japones('a', null)], { prazoTipo: 'ideal', prazoDias: 3, prazoManual: false })
    const sincronizado = sincronizarPrazo(e, ctx)
    expect(sincronizado.orc.prazoDias).toBe(3)
    expect(situacaoDoPrazo(sincronizado.orc, ctx).confirmarComFornecedor).toBe(true)
    const digitado = digitarDiasDoPrazo(sincronizado, 3, ctx).estado
    expect(situacaoDoPrazo(digitado.orc, ctx).confirmarComFornecedor).toBe(false)
  })

  it('com opções, só a opção com tradutor externo pede conferência', () => {
    const e = estado([traducao('a'), japones('b', null)], {
      comOpcoes: true,
      prazoTipo: 'ideal',
    })
    const base = sincronizarPrazo(e, ctx)
    const comDias = {
      ...base,
      orc: {
        ...base.orc,
        itens: base.orc.itens.map((it) => ({
          ...it,
          prazoDaOpcao: { dias: 3, data: '2026-12-10', clienteDias: 4, manual: false },
        })),
      },
    }
    const s = situacaoDoPrazo(comDias.orc, ctx)
    expect(s.confirmarComFornecedor).toBe(true)
    expect(s.porOpcao.map((o) => o.sugestao.tipo)).toEqual(['calculada', 'manual_fornecedor'])
    // só a opção 1 (normal) com dias antigos, sem tradutor externo: nada a conferir
    const soNormal = { ...comDias.orc, itens: [comDias.orc.itens[0], { ...comDias.orc.itens[0], id: 'c' }] }
    expect(situacaoDoPrazo(soNormal, ctx).confirmarComFornecedor).toBe(false)
  })

  it('sem sugestão manual não pede conferência', () => {
    const e = comTipo([traducao('a')], 'ideal')
    expect(situacaoDoPrazo(e.orc, ctx).confirmarComFornecedor).toBe(false)
  })
})

describe('só Interpretação (R16)', () => {
  const ctx = contexto()

  it('não é só Interpretação quando há tradução junto', () => {
    expect(situacaoDoPrazo(estado([bloco('a', 'interpretacao')]).orc, ctx).soInterpretacao).toBe(true)
    expect(situacaoDoPrazo(estado([bloco('a', 'interpretacao'), traducao('b')]).orc, ctx).soInterpretacao).toBe(false)
  })

  it('zera dias, prazo do cliente e "digitado" sem mexer em tipo, data e hora', () => {
    const e = estado([bloco('a', 'interpretacao')], {
      prazoTipo: 'data',
      prazo: '2026-12-21',
      prazoHora: '14:00',
      prazoDias: 4,
      prazoCliente: '2026-12-22',
      prazoClienteDias: 5,
      prazoManual: true,
    })
    const r = sincronizarPrazo(e, ctx)
    expect(r.orc).toMatchObject({
      prazoTipo: 'data',
      prazo: '2026-12-21',
      prazoHora: '14:00',
      prazoDias: null,
      prazoCliente: null,
      prazoClienteDias: null,
      prazoManual: false,
    })
    expect(sincronizarPrazo(r, ctx)).toBe(r)
  })

  it('o texto do cliente não existe para só Interpretação', () => {
    const e = estado([bloco('a', 'interpretacao')], { prazoTipo: 'data', prazo: '2026-12-21' })
    expect(situacaoDoPrazo(e.orc, ctx).textoCliente).toBeNull()
  })
})

describe('configuração inválida', () => {
  it('a sincronização não mexe no estado e a situação avisa com erro', () => {
    const ruim = contexto(SABADO, { parametros: { ...P, laudasPorDia: 0 } })
    const e = comTipo([traducao('a')], 'ideal')
    expect(sincronizarPrazo(e, ruim)).toBe(e)
    expect(() => situacaoDoPrazo(e.orc, ruim)).toThrow(RangeError)
  })
})

describe('Tipo de prazo depois dos Valores só com tradutor externo (T-135)', () => {
  /** Como a janela decide a ordem: a sugestão manual do prazo vira `prazoDepoisDosValores`. */
  function ordem(itens: ItemGravavel[]) {
    const e = estado(itens)
    const manual = prazoManualPorFornecedor(e.orc, contexto())
    const etapas = etapasVisiveis(e, aplicarHeranca(itens.map((it) => itemDoDominio(it))), catalogo, {
      sugestaoManual: manual,
    })
    return { manual, etapas }
  }

  it('idioma interno (inglês para português): Tipo de prazo antes dos Valores', () => {
    const { manual, etapas } = ordem([traducao('a')])
    expect(manual).toBe(false)
    expect(etapas.prazoDepoisDosValores).toBe(false)
    expect(ordemDoPrazo(etapas.prazoDepoisDosValores)).toBeLessThan(ORDEM_DOS_VALORES)
  })

  it('idioma de tradutor externo: Valores antes do Tipo de prazo', () => {
    const { manual, etapas } = ordem([japones('a', null)])
    expect(manual).toBe(true)
    expect(etapas.prazoDepoisDosValores).toBe(true)
    expect(ordemDoPrazo(etapas.prazoDepoisDosValores)).toBeGreaterThan(ORDEM_DOS_VALORES)
  })

  it('um item externo entre vários já troca a ordem', () => {
    expect(ordem([traducao('a'), japones('b', 5)]).etapas.prazoDepoisDosValores).toBe(true)
  })

  it('Interpretação com idioma externo não troca a ordem', () => {
    const base = bloco('i', 'interpretacao')
    const interp = { ...base, idiomaOrigem: 'pt', destinos: [{ ...base.destinos[0], idioma: 'ja' }] }
    expect(ordem([interp]).manual).toBe(false)
    expect(ordem([interp]).etapas.prazoDepoisDosValores).toBe(false)
  })

  it('trocar o destino de inglês para japonês e voltar só muda a ordem: o prazo não depende dela', () => {
    expect(ordem([traducao('a')]).etapas.prazoDepoisDosValores).toBe(false)
    expect(ordem([japones('a', null)]).etapas.prazoDepoisDosValores).toBe(true)
    expect(ordem([traducao('a')]).etapas.prazoDepoisDosValores).toBe(false)
  })
})
