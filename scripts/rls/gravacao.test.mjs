import { describe, expect, it } from 'vitest'
import { conferirNadaGravado } from './gravacao.mjs'

/** Auditoria de mentira: `porRodada[i]` = linhas que aparecem durante a i-ésima rodada (a 0 já aconteceu). */
function cenario(porRodada, { gravaNaRepeticao = false } = {}) {
  let total = 100 + (porRodada[0] ?? 0)
  let rodadas = 0
  let gravou = false
  return {
    rodadas: () => rodadas,
    opcoes: {
      antes: 100,
      contar: async () => ({ total }),
      repetir: async () => {
        rodadas++
        total += porRodada[rodadas] ?? 0
        if (gravaNaRepeticao) gravou = true
      },
      gravou: () => gravou,
      esperar: async () => {},
      tentativas: 3,
    },
  }
}

describe('conferirNadaGravado', () => {
  it('sem linha nova, passa sem repetir', async () => {
    const c = cenario([0])
    expect(await conferirNadaGravado(c.opcoes)).toBeNull()
    expect(c.rodadas()).toBe(0)
  })

  it('gravação de fora (só na primeira janela): repete e passa', async () => {
    const c = cenario([1, 0])
    expect(await conferirNadaGravado(c.opcoes)).toBeNull()
    expect(c.rodadas()).toBe(1)
  })

  it('o teste grava a cada rodada: falha', async () => {
    const c = cenario([1, 1, 1])
    expect(await conferirNadaGravado(c.opcoes)).toMatch(/subiram em 3 rodadas/)
    expect(c.rodadas()).toBe(2)
  })

  it('operação que gravou falha na hora, sem repetir', async () => {
    const c = cenario([0])
    expect(await conferirNadaGravado({ ...c.opcoes, gravou: () => true })).toMatch(/GRAVADA/)
    expect(c.rodadas()).toBe(0)
  })

  it('gravação durante a repetição também falha', async () => {
    const c = cenario([1, 0], { gravaNaRepeticao: true })
    expect(await conferirNadaGravado(c.opcoes)).toMatch(/GRAVADA/)
  })

  it('erro ao contar é problema', async () => {
    const c = cenario([0])
    expect(await conferirNadaGravado({ ...c.opcoes, contar: async () => ({ erro: 'sem contagem' }) })).toBe(
      'sem contagem',
    )
  })
})
