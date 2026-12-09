import { describe, expect, it } from 'vitest'
import { botaoDaSaidaVisivel, criarSaida } from './saidaDoOrcamento'

/** Um "banco" mínimo: salvar dá o número na primeira vez e a tela passa a ter o número gravado. */
function cenario(opcoes: { falhaAoSalvar?: boolean } = {}) {
  const tela = { numero: null as number | null }
  const registro = { salvamentos: 0, arquivos: [] as (number | null)[] }
  let proximo = 34400
  const salvarAntes = async () => {
    await Promise.resolve()
    if (opcoes.falhaAoSalvar) return false
    registro.salvamentos++
    tela.numero ??= proximo++
    return true
  }
  return { tela, registro, salvarAntes, proximo: () => proximo }
}

describe('saída do orçamento: salvar antes de gerar (T-136)', () => {
  it('orçamento novo: salva, monta depois de salvar e o número impresso é o gravado', async () => {
    const { tela, registro, salvarAntes } = cenario()
    const saida = criarSaida()
    const r = await saida.executar({
      precisaSalvar: true,
      salvarAntes,
      montar: (recalcular) => ({ recalcular, numero: tela.numero }),
      gerar: (e) => registro.arquivos.push(e.numero) && e,
    })
    expect(r).toEqual({ tipo: 'feito', valor: { recalcular: true, numero: 34400 } })
    expect(registro.salvamentos).toBe(1)
    expect(registro.arquivos).toEqual([tela.numero])
  })

  it('sem alteração: não grava de novo, só gera, com o cálculo que a tela já tem', async () => {
    const { tela, registro, salvarAntes } = cenario()
    tela.numero = 34300
    const r = await criarSaida().executar({
      precisaSalvar: false,
      salvarAntes,
      montar: (recalcular) => ({ recalcular, numero: tela.numero }),
      gerar: (e) => e,
    })
    expect(registro.salvamentos).toBe(0)
    expect(r).toEqual({ tipo: 'feito', valor: { recalcular: false, numero: 34300 } })
  })

  it('salvar falhando (rede, conflito, falta): nada é montado nem gerado', async () => {
    const { registro, salvarAntes } = cenario({ falhaAoSalvar: true })
    let montou = 0
    let gerou = 0
    const r = await criarSaida().executar({
      precisaSalvar: true,
      salvarAntes,
      montar: () => ++montou,
      gerar: () => ++gerou,
    })
    expect(r).toEqual({ tipo: 'nao-gravou' })
    expect(montou).toBe(0)
    expect(gerou).toBe(0)
    expect(registro.salvamentos).toBe(0)
  })

  it('clique duplo: salva e gera uma vez só, sem gastar dois números', async () => {
    const { tela, registro, salvarAntes, proximo } = cenario()
    const saida = criarSaida()
    const passos = {
      precisaSalvar: true,
      salvarAntes,
      montar: () => tela.numero,
      gerar: async (n: number | null) => {
        await Promise.resolve()
        registro.arquivos.push(n)
      },
    }
    const [a, b] = await Promise.all([saida.executar(passos), saida.executar(passos)])
    expect([a.tipo, b.tipo].sort()).toEqual(['feito', 'ocupado'])
    expect(registro.salvamentos).toBe(1)
    expect(registro.arquivos).toEqual([34400])
    expect(proximo()).toBe(34401)
  })

  it('depois de terminar (ou de falhar), um novo clique volta a funcionar', async () => {
    const saida = criarSaida()
    await expect(
      saida.executar({
        precisaSalvar: false,
        salvarAntes: async () => true,
        montar: () => 1,
        gerar: () => {
          throw new Error('rede')
        },
      }),
    ).rejects.toThrow('rede')
    const r = await saida.executar({
      precisaSalvar: false,
      salvarAntes: async () => true,
      montar: () => 1,
      gerar: (n) => n,
    })
    expect(r).toEqual({ tipo: 'feito', valor: 1 })
  })
})

describe('botão da saída na tela (T-136)', () => {
  it('aparece quando pode gerar; some quando não pode', () => {
    expect(botaoDaSaidaVisivel({ podeGerar: true, emAndamento: false })).toBe(true)
    expect(botaoDaSaidaVisivel({ podeGerar: false, emAndamento: false })).toBe(false)
  })

  it('não some no meio do clique, mesmo que a lista velha faça o orçamento parecer incompleto', () => {
    expect(botaoDaSaidaVisivel({ podeGerar: false, emAndamento: true })).toBe(true)
  })
})
