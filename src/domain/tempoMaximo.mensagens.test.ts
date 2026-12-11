import { describe, expect, it } from 'vitest'
import { mensagemDeErroNumeracao } from './numeracao'
import { mensagemDeErroFuncaoOrcamento } from './orcamento/transicoes'
import { CODIGO_TEMPO_ESGOTADO, MENSAGEM_TEMPO_ESGOTADO } from './tempoMaximo'

describe('tempo esgotado numa gravação nunca diz só "Tente de novo"', () => {
  const erro = { code: CODIGO_TEMPO_ESGOTADO, message: 'qualquer coisa' }

  it('funções de orçamento, finanças e número do job', () => {
    expect(mensagemDeErroFuncaoOrcamento(erro)).toBe(MENSAGEM_TEMPO_ESGOTADO)
  })

  it('numeração', () => {
    expect(mensagemDeErroNumeracao(erro)).toBe(MENSAGEM_TEMPO_ESGOTADO)
  })

  it('um erro qualquer continua com a frase genérica', () => {
    expect(mensagemDeErroFuncaoOrcamento({ code: 'XX000' })).toBe('Não foi possível concluir. Tente de novo.')
  })
})
