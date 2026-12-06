import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarAgendaDoRascunho } from './agendaDoRascunho'

describe('agenda do rascunho (R31)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('grava 0,7 s depois da última mudança, só a mais recente', () => {
    const gravar = vi.fn()
    const a = criarAgendaDoRascunho(gravar, 700)
    a.agendar('k', 'M')
    vi.advanceTimersByTime(500)
    a.agendar('k', 'Ma')
    vi.advanceTimersByTime(500)
    expect(gravar).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(gravar).toHaveBeenCalledExactlyOnceWith('k', 'Ma')
  })

  it('fechar a janela logo depois de digitar grava na hora a última mudança', () => {
    const gravar = vi.fn()
    const a = criarAgendaDoRascunho(gravar, 700)
    a.agendar('k', 'Maria')
    vi.advanceTimersByTime(100)
    a.descarregar()
    expect(gravar).toHaveBeenCalledExactlyOnceWith('k', 'Maria')
    vi.advanceTimersByTime(1000)
    expect(gravar).toHaveBeenCalledTimes(1)
  })

  it('sem nada pendente (já gravado, ou depois de salvar), fechar não grava', () => {
    const gravar = vi.fn()
    const a = criarAgendaDoRascunho(gravar, 700)
    a.agendar('k', 'Maria')
    vi.advanceTimersByTime(700)
    a.descarregar()
    expect(gravar).toHaveBeenCalledTimes(1)
    a.agendar('k', 'Maria S')
    a.cancelar()
    a.descarregar()
    vi.advanceTimersByTime(1000)
    expect(gravar).toHaveBeenCalledTimes(1)
  })
})
