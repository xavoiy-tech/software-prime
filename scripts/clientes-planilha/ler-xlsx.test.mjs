import { describe, expect, it } from 'vitest'
import { ErroPlanilha, indiceDaColuna, lerPlanilhaDeClientes, normalizarTitulo } from './ler-xlsx.mjs'
import { linhaFicticia, xlsxFicticio } from './xlsx-ficticio.mjs'

describe('leitor da planilha de clientes (planilha inventada)', () => {
  it('lê títulos certos, célula numérica com o texto exato e texto compartilhado', () => {
    const bytes = xlsxFicticio([
      linhaFicticia({
        empresa: 'Empresa Fictícia',
        follow: 45000,
        telefone: { n: '11900000000' },
        simplesVersao: { n: '0.10000000000000001' },
        obs: 'Linha 1\nLinha 2',
      }),
      linhaFicticia({}),
      linhaFicticia({ ramo: 'Só ramo' }),
    ])
    const { linhas } = lerPlanilhaDeClientes(bytes)
    expect(linhas).toHaveLength(2) // a linha toda vazia não conta
    expect(linhas[0].numero).toBe(3)
    expect(linhas[0].celulas.empresa).toEqual({ tipo: 'texto', valor: 'Empresa Fictícia' })
    expect(linhas[0].celulas.follow).toEqual({ tipo: 'numero', valor: '45000' })
    expect(linhas[0].celulas.simplesVersao).toEqual({ tipo: 'numero', valor: '0.10000000000000001' })
    expect(linhas[0].celulas.obs).toEqual({ tipo: 'texto', valor: 'Linha 1\nLinha 2' })
    expect(linhas[0].celulas.contato).toBeNull()
    expect(linhas[1].numero).toBe(5)
    expect(linhas[1].celulas.empresa).toBeNull()
  })

  it('aceita texto em linha (inlineStr)', () => {
    const { linhas } = lerPlanilhaDeClientes(xlsxFicticio([linhaFicticia({ empresa: 'X' })], { inline: true }))
    expect(linhas[0].celulas.empresa).toEqual({ tipo: 'texto', valor: 'X' })
  })

  it('título trocado para: diz só a coluna, sem o texto lido', () => {
    const titulos = [
      'Empresa',
      'Follow',
      'Ramo',
      'Cliente desde',
      'Contato',
      'Endereço',
      'Particularidades',
      'E-mail',
      'Celular secreto',
      'Prazo Pagto',
      'Banco',
      'Forma Pagto',
      'Versão',
      'Tradução',
      'Versão',
      'Tradução',
      'Revisão',
      'Obs',
    ]
    const ler = () => lerPlanilhaDeClientes(xlsxFicticio([], { titulos }))
    expect(ler).toThrow(ErroPlanilha)
    expect(ler).toThrow('título diferente na coluna 9')
    try {
      ler()
    } catch (e) {
      expect(e.message).not.toMatch(/Celular|secreto/)
    }
  })

  it('aba ausente e arquivo que não é .xlsx', () => {
    expect(() => lerPlanilhaDeClientes(xlsxFicticio([], { aba: 'Outra' }))).toThrow('aba "Clientes" não encontrada')
    expect(() => lerPlanilhaDeClientes(new TextEncoder().encode('não é zip'))).toThrow(ErroPlanilha)
  })

  it('auxiliares', () => {
    expect(indiceDaColuna('A')).toBe(1)
    expect(indiceDaColuna('R')).toBe(18)
    expect(indiceDaColuna('AA')).toBe(27)
    expect(normalizarTitulo(' Prazo  Pagto. ')).toBe('prazo pagto')
    expect(normalizarTitulo('E-mail')).toBe('e mail')
  })
})
