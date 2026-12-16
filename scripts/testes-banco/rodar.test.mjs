import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { desfazTudo } from './rodar.mjs'

describe('teste:banco só roda SQL que se desfaz', () => {
  it('aceita begin ... rollback', () => {
    expect(desfazTudo('-- x\nbegin;\nselect 1;\nrollback;\n')).toBe(true)
  })
  it('recusa sem rollback, com commit ou sem begin', () => {
    expect(desfazTudo('begin;\nselect 1;\ncommit;\n')).toBe(false)
    expect(desfazTudo('begin;\nselect 1;\n')).toBe(false)
    expect(desfazTudo('select 1;\nrollback;\n')).toBe(false)
    expect(desfazTudo('begin;\nrollback;\ncommit;\n')).toBe(false)
  })
  it('o teste das funções do orçamento se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./orcamento-funcoes.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste dos avisos se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./avisos.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste da aprovação se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./aprovacao.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste do imposto padrão se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./imposto-padrao.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste do executor que não troca depois de começar se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./executor-travado.sql', import.meta.url), 'utf8'))).toBe(true)
  })
  it('o teste da mudança no pedido se desfaz', () => {
    expect(desfazTudo(readFileSync(new URL('./mudanca-do-job.sql', import.meta.url), 'utf8'))).toBe(true)
  })
})
