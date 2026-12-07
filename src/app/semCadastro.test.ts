import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SemCadastro } from './SemCadastro'

const desenhar = (estado: 'carregando' | 'falhou' | 'lido') =>
  renderToStaticMarkup(createElement(SemCadastro, { estado, aoTentar: () => {} }))

describe('tela sem cadastro', () => {
  it('enquanto carrega não fala em acesso inativo', () => {
    expect(desenhar('carregando')).toContain('Carregando')
    expect(desenhar('carregando')).not.toContain('não está ativo')
  })

  it('falha de conexão oferece tentar de novo, sem falar em acesso inativo', () => {
    expect(desenhar('falhou')).toContain('Falha de conexão')
    expect(desenhar('falhou')).toContain('Tentar de novo')
    expect(desenhar('falhou')).not.toContain('não está ativo')
  })

  it('banco respondeu sem pessoa: acesso inativo', () => {
    expect(desenhar('lido')).toContain('Seu acesso não está ativo')
  })
})
