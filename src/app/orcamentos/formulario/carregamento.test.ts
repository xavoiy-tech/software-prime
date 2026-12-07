import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { falhouAoCarregar, lidaNestaAbertura, situacaoDaJanela } from './carregamento'

describe('carregamento da janela do orçamento', () => {
  it('recarga em segundo plano que falha (com os dados já lidos) não é falha', () => {
    expect(falhouAoCarregar([{ isError: true, data: [] }])).toBe(false)
    expect(falhouAoCarregar([{ isError: true, data: null }])).toBe(false)
  })

  it('falha sem nunca ter trazido dados é falha', () => {
    expect(
      falhouAoCarregar([
        { isError: false, data: [] },
        { isError: true, data: undefined },
      ]),
    ).toBe(true)
  })

  it('antes de abrir: erro, carregando, não encontrado ou o formulário', () => {
    const base = { jaAbriu: false, falhou: false, pronto: true, naoEncontrado: false }
    expect(situacaoDaJanela({ ...base, falhou: true })).toBe('erro')
    expect(situacaoDaJanela({ ...base, pronto: false })).toBe('carregando')
    expect(situacaoDaJanela({ ...base, naoEncontrado: true })).toBe('nao-encontrado')
    expect(situacaoDaJanela(base)).toBe('formulario')
  })

  it('depois de aberto, o formulário fica na tela mesmo com falha ou recarga (nada do que foi digitado se perde)', () => {
    expect(situacaoDaJanela({ jaAbriu: true, falhou: true, pronto: false, naoEncontrado: true })).toBe('formulario')
  })
})

describe('leitura do orçamento nesta abertura (T-115)', () => {
  const chave = ['orcamentos', 'o1']
  const assentar = () => new Promise((r) => setTimeout(r, 0))

  /** Abre a "janela": um observador novo sobre o que já está guardado no navegador. */
  function abrir(cliente: QueryClient, ler: () => Promise<string | null>) {
    const observador = new QueryObserver(cliente, {
      queryKey: chave,
      queryFn: ler,
      refetchOnMount: 'always',
      retry: false,
    })
    const fechar = observador.subscribe(() => {})
    return { ver: () => lidaNestaAbertura(observador.getCurrentResult()), observador, fechar }
  }

  function comCopiaGuardada() {
    const cliente = new QueryClient()
    cliente.setQueryData(chave, 'antigo')
    return cliente
  }

  it('a cópia guardada não abre a janela: espera a leitura e usa o que veio dela', async () => {
    const janela = abrir(comCopiaGuardada(), async () => 'novo')
    expect(janela.ver()).toEqual({ data: undefined, isError: false })
    await assentar()
    expect(janela.ver()).toEqual({ data: 'novo', isError: false })
    janela.fechar()
  })

  it('orçamento que deixou de existir vem como não encontrado, não como a cópia', async () => {
    const janela = abrir(comCopiaGuardada(), async () => null)
    await assentar()
    expect(janela.ver()).toEqual({ data: null, isError: false })
    janela.fechar()
  })

  it('leitura que falha é erro, sem usar a cópia; na próxima abertura volta a carregar', async () => {
    const cliente = comCopiaGuardada()
    const janela = abrir(cliente, () => Promise.reject(new Error('sem rede')))
    await assentar()
    expect(janela.ver()).toEqual({ data: undefined, isError: true })
    expect(falhouAoCarregar([janela.ver()])).toBe(true)
    janela.fechar()

    const outra = abrir(cliente, async () => 'novo')
    expect(outra.ver()).toEqual({ data: undefined, isError: false })
    await assentar()
    expect(outra.ver()).toEqual({ data: 'novo', isError: false })
    outra.fechar()
  })

  it('releitura que falha avisa quem pediu (o Recarregar não recria o formulário)', async () => {
    let falha = false
    const janela = abrir(comCopiaGuardada(), async () => {
      if (falha) throw new Error('sem rede')
      return 'novo'
    })
    await assentar()
    falha = true
    expect((await janela.observador.refetch()).isError).toBe(true)
    janela.fechar()
  })
})
