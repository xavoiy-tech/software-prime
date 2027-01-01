import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONJUNTOS, conjuntoPorId } from '../domain/exportacao'
import {
  type ClienteDeLeitura,
  type Consulta,
  ErroDeExportacao,
  gerarCsvDoConjunto,
  lerTodasAsLinhas,
  MENSAGEM_FALHA_AO_LER,
  MENSAGEM_SEM_PERMISSAO,
  mensagemDaExportacao,
  TAMANHO_DA_PAGINA,
} from './exportacaoLeitura'

/** Cliente simulado: `total` linhas, no máximo `limite` por consulta (como o `max_rows` do banco). */
function clienteDe(total: number, opcoes: { limite?: number; falhaNaPagina?: number; erro?: object } = {}) {
  const chamadas: {
    tabela: string
    colunas: string
    ordem: string | null
    filtro: string | null
    de: number
    ate: number
  }[] = []
  const limite = opcoes.limite ?? TAMANHO_DA_PAGINA
  const cliente: ClienteDeLeitura = {
    from(tabela) {
      return {
        select(colunas) {
          const estado = { ordem: null as string | null, filtro: null as string | null }
          const consulta: Consulta = {
            eq(coluna, valor) {
              estado.filtro = `${coluna}=${valor}`
              return consulta
            },
            order(coluna) {
              estado.ordem = coluna
              return consulta
            },
            range(de, ate) {
              chamadas.push({ tabela, colunas, ordem: estado.ordem, filtro: estado.filtro, de, ate })
              const pagina = chamadas.length
              const resposta =
                opcoes.falhaNaPagina === pagina
                  ? { data: null, error: opcoes.erro ?? { code: '57014', message: 'rede caiu' } }
                  : {
                      data: Array.from({ length: Math.max(0, Math.min(ate + 1, total, de + limite) - de) }, (_, i) => ({
                        id: de + i,
                        nome: `Cliente ${de + i}`,
                        ativo: true,
                      })),
                      error: null,
                    }
              return Object.assign(Promise.resolve(resposta), consulta) as unknown as Consulta
            },
            // biome-ignore lint/suspicious/noThenProperty: o cliente do supabase-js também é "esperável"
            then: (a, b) => Promise.resolve({ data: [], error: null }).then(a, b),
          }
          return consulta
        },
      }
    },
  }
  return { cliente, chamadas }
}

describe('lerTodasAsLinhas', () => {
  it('2500 linhas voltam as 2500, sem repetir nem pular, em páginas de 1000', async () => {
    const { cliente, chamadas } = clienteDe(2500)
    const conjunto = conjuntoPorId('clientes')
    if (!conjunto) throw new Error('sem conjunto')
    const linhas = await lerTodasAsLinhas((de, ate) => cliente.from('clientes').select('id').order('id').range(de, ate))
    expect(linhas).toHaveLength(2500)
    expect(new Set(linhas.map((l) => l.id)).size).toBe(2500)
    expect(linhas.map((l) => l.id)).toEqual(Array.from({ length: 2500 }, (_, i) => i))
    expect(chamadas.map((c) => [c.de, c.ate])).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ])
  })

  it('múltiplo exato de 1000: pede mais uma página (vazia) e não perde nem repete nada', async () => {
    const { cliente, chamadas } = clienteDe(2000)
    const linhas = await lerTodasAsLinhas((de, ate) => cliente.from('t').select('id').order('id').range(de, ate))
    expect(linhas).toHaveLength(2000)
    expect(chamadas).toHaveLength(3)
  })

  it('tabela vazia: uma consulta, zero linhas', async () => {
    const { cliente, chamadas } = clienteDe(0)
    expect(await lerTodasAsLinhas((de, ate) => cliente.from('t').select('id').order('id').range(de, ate))).toEqual([])
    expect(chamadas).toHaveLength(1)
  })

  it('falha na segunda página aborta sem devolver nada', async () => {
    const { cliente } = clienteDe(2500, { falhaNaPagina: 2 })
    await expect(
      lerTodasAsLinhas((de, ate) => cliente.from('t').select('id').order('id').range(de, ate)),
    ).rejects.toThrow(MENSAGEM_FALHA_AO_LER)
  })

  it('falta de permissão vira mensagem em português', async () => {
    const { cliente } = clienteDe(10, { falhaNaPagina: 1, erro: { code: '42501', message: 'permission denied' } })
    await expect(
      lerTodasAsLinhas((de, ate) => cliente.from('t').select('id').order('id').range(de, ate)),
    ).rejects.toThrow(MENSAGEM_SEM_PERMISSAO)
  })
})

describe('gerarCsvDoConjunto', () => {
  it('lê a tabela do conjunto com as colunas, a ordem e o filtro dele, e conta as linhas', async () => {
    const { cliente, chamadas } = clienteDe(1500)
    const equipe = conjuntoPorId('equipe')
    if (!equipe) throw new Error('sem conjunto')
    const { csv, linhas } = await gerarCsvDoConjunto(cliente, equipe)
    expect(linhas).toBe(1500)
    expect(csv.startsWith('\uFEFFNº;Nome;')).toBe(true)
    // cabeçalho + 1500 linhas + fim de linha final
    expect(csv.split('\r\n')).toHaveLength(1502)
    expect(chamadas[0]).toMatchObject({ tabela: 'pessoas', ordem: 'id', filtro: 'tipo=INT', de: 0, ate: 999 })
    expect(chamadas[0]?.colunas).toBe(equipe.selecao)
  })

  it('falha no meio: lança em português e não devolve arquivo', async () => {
    const { cliente } = clienteDe(2500, { falhaNaPagina: 2 })
    const clientes = conjuntoPorId('clientes')
    if (!clientes) throw new Error('sem conjunto')
    await expect(gerarCsvDoConjunto(cliente, clientes)).rejects.toBeInstanceOf(ErroDeExportacao)
  })

  it('valor do banco fora do padrão numa linha: sai com a marca "conferir" e as outras linhas baixam', async () => {
    const cliente: ClienteDeLeitura = {
      from: () => ({
        select: () => {
          const consulta: Consulta = {
            eq: () => consulta,
            order: () => consulta,
            range: () => consulta,
            // biome-ignore lint/suspicious/noThenProperty: simula o cliente do supabase-js
            then: (a, b) =>
              Promise.resolve({ data: [{ valor: '10' }, { valor: 'abc' }, { valor: '20' }], error: null }).then(a, b),
          }
          return consulta
        },
      }),
    }
    const notas = conjuntoPorId('notas')
    if (!notas) throw new Error('sem conjunto')
    const { csv, linhas } = await gerarCsvDoConjunto(cliente, notas)
    expect(linhas).toBe(3)
    expect(csv).toContain('10,00')
    expect(csv).toContain('conferir: abc')
    expect(csv).toContain('20,00')
  })

  it('conjunto com coluna proibida nem chega a ler o banco', async () => {
    const { cliente, chamadas } = clienteDe(10)
    const perigoso = { ...CONJUNTOS[0], id: 'perigoso', selecao: 'id, documento' } as (typeof CONJUNTOS)[number]
    await expect(gerarCsvDoConjunto(cliente, perigoso)).rejects.toThrow(/proibida/)
    expect(chamadas).toHaveLength(0)
  })
})

describe('mensagemDaExportacao', () => {
  it('erro desconhecido vira a mensagem geral, sem texto técnico', () => {
    expect(mensagemDaExportacao(new Error('relation x does not exist'))).toBe(MENSAGEM_FALHA_AO_LER)
  })
})

describe('a lista de conjuntos do banco', () => {
  it('é igual à dos conjuntos do sistema (a migração exportacoes_conjunto)', () => {
    const sql = readFileSync(
      new URL('../../supabase/migrations/20261216180000_exportacoes.sql', import.meta.url),
      'utf8',
    )
    const bloco = /check \(conjunto in \(([\s\S]*?)\)\)/.exec(sql)?.[1] ?? ''
    const noBanco = [...bloco.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]).sort()
    expect(noBanco).toEqual(CONJUNTOS.map((c) => c.id).sort())
  })
})

describe('A pagar com adiantamento (T-198)', () => {
  it('junta o adiantado em vigor de cada serviço e diz se ainda falta pagar', async () => {
    const custo = (parte_id: string, valor_final: string) => ({
      parte_id,
      valor_final,
      moeda: 'BRL',
      vencimento: null,
      pagamento_id: null,
      pagamentos_fornecedores: null,
      jobs: { numero: 7, orcamentos: { clientes: { nome: 'Cliente' } } },
      fornecedor: { nome: 'Tradutor' },
    })
    const adiantamento = (parte_id: string, valor: string, estornado_em: string | null = null) => ({
      parte_id,
      valor,
      pagamentos_fornecedores: { estornado_em },
    })
    const tabelas: Record<string, unknown[]> = {
      custos: [custo('p1', '1000.00'), custo('p2', '300.00'), custo('p3', '50.00')],
      custo_adiantamentos: [
        adiantamento('p1', '500.00'),
        adiantamento('p2', '300.00'),
        adiantamento('p3', '20.00', '2026-12-31T12:00:00Z'),
      ],
    }
    const cliente: ClienteDeLeitura = {
      from: (tabela) => ({
        select: () => {
          const consulta = {
            eq: () => consulta,
            order: () => consulta,
            range: () => Promise.resolve({ data: tabelas[tabela], error: null }),
          } as unknown as Consulta
          return consulta
        },
      }),
    }
    const conjunto = conjuntoPorId('a-pagar')
    if (!conjunto) throw new Error('sem o conjunto "a-pagar"')
    const linhas = (await gerarCsvDoConjunto(cliente, conjunto)).csv.split('\r\n')
    expect(linhas[0]).toContain('Valor;Adiantado;Moeda')
    expect(linhas[1]).toContain('1000,00;500,00;BRL;;A pagar')
    expect(linhas[2]).toContain('300,00;300,00;BRL;;Pago')
    expect(linhas[3]).toContain('50,00;;BRL;;A pagar')
  })
})
