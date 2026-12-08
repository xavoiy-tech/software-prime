import { describe, expect, it } from 'vitest'
import {
  conferirAjusteDoUltimo,
  identificacaoPedido,
  lerUltimoNumero,
  mensagemDeErroNumeracao,
  mensagemDeSalvoEmParte,
  proximoNumeroPrevisto,
  ULTIMO_NUMERO_MAXIMO,
} from './numeracao'

describe('conferirAjusteDoUltimo', () => {
  it('aceita número igual ou acima do maior em uso', () => {
    expect(conferirAjusteDoUltimo('34.395', 'orcamento', 34395)).toEqual({ ok: true, valor: 34395 })
    expect(conferirAjusteDoUltimo('34400', 'orcamento', 34395)).toEqual({ ok: true, valor: 34400 })
    expect(conferirAjusteDoUltimo('0', 'job', null)).toEqual({ ok: true, valor: 0 })
  })

  it('recusa voltar abaixo do maior número em uso, em português', () => {
    expect(conferirAjusteDoUltimo('34000', 'orcamento', 34395)).toEqual({
      ok: false,
      erro: 'Não dá para voltar o último número de orçamento para 34000: o número 34395 já está em uso.',
    })
    expect(conferirAjusteDoUltimo('5', 'job', 21465).ok).toBe(false)
  })

  it('devolve o erro de leitura do texto', () => {
    expect(conferirAjusteDoUltimo('', 'job', null)).toEqual({ ok: false, erro: 'Informe o último número usado.' })
    expect(conferirAjusteDoUltimo('-3', 'orcamento', null)).toEqual({
      ok: false,
      erro: 'O número não pode ser negativo.',
    })
  })
})

describe('mensagemDeSalvoEmParte', () => {
  it('diz o que foi salvo e o que não foi', () => {
    const m = mensagemDeSalvoEmParte('orcamento', 'job', 'Você não tem permissão para ajustar a numeração.')
    expect(m).toBe(
      'O último número de orçamento foi salvo; o de job não foi. Você não tem permissão para ajustar a numeração. Tente de novo.',
    )
    expect(mensagemDeErroNumeracao({ code: 'SALVO_EM_PARTE', message: m })).toBe(m)
  })
})

describe('mensagemDeErroNumeracao', () => {
  it('bloqueio do "Ver como" mostra a frase do modo', () => {
    expect(mensagemDeErroNumeracao({ code: 'VER_COMO', message: 'x' })).toBe('Modo Ver como: nada é salvo.')
  })

  it('usa a mensagem do banco quando é regra, e frases padrão nos outros casos', () => {
    expect(mensagemDeErroNumeracao({ code: 'P0001', message: 'Não dá para voltar o último número.' })).toBe(
      'Não dá para voltar o último número.',
    )
    expect(mensagemDeErroNumeracao({ code: '42501', message: 'permission denied for table contadores' })).toBe(
      'Você não tem permissão para ajustar a numeração.',
    )
    expect(mensagemDeErroNumeracao({ code: '23502', message: 'null value in column "ultimo"' })).toBe(
      'Informe o último número usado.',
    )
    expect(mensagemDeErroNumeracao({ message: 'fetch failed' })).toBe(
      'Não foi possível salvar a numeração. Tente de novo.',
    )
    expect(mensagemDeErroNumeracao(null)).toBe('Não foi possível salvar a numeração. Tente de novo.')
  })
})

describe('proximoNumeroPrevisto', () => {
  it('sem livres, segue a sequência', () => {
    expect(proximoNumeroPrevisto(34395, [])).toBe(34396)
    expect(proximoNumeroPrevisto(0, [])).toBe(1)
  })

  it('reaproveita o menor livre antes da sequência', () => {
    expect(proximoNumeroPrevisto(34395, [34390, 34380])).toBe(34380)
  })

  it('ignora livre acima do último número', () => {
    expect(proximoNumeroPrevisto(34395, [34400])).toBe(34396)
    expect(proximoNumeroPrevisto(34395, [34400, 34390])).toBe(34390)
  })

  it('ignora zero, negativo, decimal e repetidos', () => {
    expect(proximoNumeroPrevisto(100, [0, -5, 2.5])).toBe(101)
    expect(proximoNumeroPrevisto(100, [50, 50, 70])).toBe(50)
  })

  it('livre igual ao último é entregue', () => {
    expect(proximoNumeroPrevisto(21465, [21465])).toBe(21465)
  })
})

describe('lerUltimoNumero', () => {
  it('aceita inteiro com ou sem ponto de milhar', () => {
    expect(lerUltimoNumero('34395')).toEqual({ ok: true, valor: 34395 })
    expect(lerUltimoNumero(' 34.395 ')).toEqual({ ok: true, valor: 34395 })
    expect(lerUltimoNumero('1.234.567')).toEqual({ ok: true, valor: 1234567 })
    expect(lerUltimoNumero('0')).toEqual({ ok: true, valor: 0 })
    expect(lerUltimoNumero('007')).toEqual({ ok: true, valor: 7 })
    expect(lerUltimoNumero(String(ULTIMO_NUMERO_MAXIMO))).toEqual({ ok: true, valor: ULTIMO_NUMERO_MAXIMO })
  })

  it('recusa vazio, negativo, decimal, milhar malformado e letras', () => {
    expect(lerUltimoNumero('')).toEqual({ ok: false, erro: 'Informe o último número usado.' })
    expect(lerUltimoNumero('   ').ok).toBe(false)
    expect(lerUltimoNumero('-1')).toEqual({ ok: false, erro: 'O número não pode ser negativo.' })
    expect(lerUltimoNumero('1,5')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
    expect(lerUltimoNumero('34.39')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
    expect(lerUltimoNumero('abc')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
    expect(lerUltimoNumero('12a')).toEqual({ ok: false, erro: 'Informe um número inteiro.' })
  })

  it('recusa valor que não cabe no banco', () => {
    expect(lerUltimoNumero('2147483647')).toEqual({ ok: false, erro: 'Número grande demais.' })
    expect(lerUltimoNumero('99999999999999999999')).toEqual({ ok: false, erro: 'Número grande demais.' })
  })
})

describe('identificacaoPedido', () => {
  it('job_orçamento quando há job', () => {
    expect(identificacaoPedido(34395, 21465)).toBe('21465_34395')
  })

  it('só o orçamento quando não há job', () => {
    expect(identificacaoPedido(34395, null)).toBe('34395')
    expect(identificacaoPedido('U1234', null)).toBe('U1234')
  })
})
