import { describe, expect, it } from 'vitest'
import {
  COLUNAS_PROIBIDAS,
  CONJUNTOS,
  type Coluna,
  conjuntoPorId,
  conjuntoSeguro,
  conjuntosDoPerfil,
  dataHoraParaCelula,
  dataParaCelula,
  desdobrar,
  escaparCelula,
  formatarCelula,
  montarCsv,
  nomeDoArquivo,
  podeExportar,
  valorDaLinha,
} from './exportacao'

const texto = (titulo: string, campo: string): Coluna => ({ titulo, tipo: 'texto', campo })

describe('escaparCelula', () => {
  it('texto simples fica como está', () => {
    expect(escaparCelula('Maria da Silva')).toBe('Maria da Silva')
  })

  it('ponto e vírgula, aspas e quebra de linha põem a célula entre aspas, e as aspas dobram', () => {
    expect(escaparCelula('a;b')).toBe('"a;b"')
    expect(escaparCelula('disse "oi"')).toBe('"disse ""oi"""')
    expect(escaparCelula('linha 1\nlinha 2')).toBe('"linha 1\nlinha 2"')
    expect(escaparCelula('linha 1\r\nlinha 2')).toBe('"linha 1\r\nlinha 2"')
  })

  it.each(['=SOMA(A1:A2)', '+55 11 99999-0000', '-1+1', '@usuario'])(
    'protege texto que começa como fórmula: %s',
    (t) => {
      expect(escaparCelula(t)).toBe(`'${t}`)
    },
  )

  it('protege e entre aspas quando as duas coisas acontecem', () => {
    expect(escaparCelula('=A1;B1')).toBe('"\'=A1;B1"')
  })

  it('número de verdade (coluna numérica) não leva a aspa: o negativo continua número', () => {
    expect(escaparCelula('-10,00', false)).toBe('-10,00')
  })
})

describe('formatarCelula', () => {
  it('valor em reais: 2 casas, vírgula e sem separador de milhar', () => {
    expect(formatarCelula({ tipo: 'valor' }, '1234.5')).toBe('1234,50')
    expect(formatarCelula({ tipo: 'valor' }, '1234567.89')).toBe('1234567,89')
    expect(formatarCelula({ tipo: 'valor' }, 1500)).toBe('1500,00')
  })

  it('zero sai 0,00; nulo sai vazio (não 0)', () => {
    expect(formatarCelula({ tipo: 'valor' }, '0.00')).toBe('0,00')
    expect(formatarCelula({ tipo: 'valor' }, 0)).toBe('0,00')
    expect(formatarCelula({ tipo: 'valor' }, null)).toBe('')
    expect(formatarCelula({ tipo: 'valor' }, undefined)).toBe('')
    expect(formatarCelula({ tipo: 'inteiro' }, null)).toBe('')
  })

  it('valor negativo mantém o sinal', () => {
    expect(formatarCelula({ tipo: 'valor' }, '-10.5')).toBe('-10,50')
  })

  it('preço unitário com 4 casas', () => {
    expect(formatarCelula({ tipo: 'preco' }, '0.0850')).toBe('0,0850')
    expect(formatarCelula({ tipo: 'preco' }, '35.1')).toBe('35,1000')
  })

  it('decimal exato: 0,1 e 0,2 chegam como texto do banco e nunca viram float', () => {
    expect(formatarCelula({ tipo: 'valor' }, '0.10')).toBe('0,10')
    expect(formatarCelula({ tipo: 'valor' }, '0.30')).toBe('0,30')
    expect(formatarCelula({ tipo: 'valor' }, '0.1') === formatarCelula({ tipo: 'valor' }, '0.10')).toBe(true)
  })

  it('percentual com 2 casas', () => {
    expect(formatarCelula({ tipo: 'percentual' }, '15.5')).toBe('15,50')
  })

  it('data ISO vira dd/mm/aaaa sem deslocar um dia por fuso; nula sai vazia', () => {
    expect(formatarCelula({ tipo: 'data' }, '2026-12-01')).toBe('01/12/2026')
    expect(dataParaCelula('2026-01-01')).toBe('01/01/2026')
    expect(dataParaCelula('2026-12-31T23:30:00+00:00')).toBe('31/12/2026')
    expect(dataParaCelula(null)).toBe('')
    expect(dataParaCelula('')).toBe('')
  })

  it('instante sai no horário de Brasília', () => {
    expect(dataHoraParaCelula('2026-12-16T02:30:00+00:00')).toBe('15/12/2026 23:30')
    expect(dataHoraParaCelula('2026-12-16T15:05:00Z')).toBe('16/12/2026 12:05')
    expect(dataHoraParaCelula(null)).toBe('')
    expect(dataHoraParaCelula('nada')).toBe('')
  })

  it('hora sem os segundos; vazio fica vazio', () => {
    expect(formatarCelula({ tipo: 'hora' }, '18:00:00')).toBe('18:00')
    expect(formatarCelula({ tipo: 'hora' }, null)).toBe('')
    expect(formatarCelula({ tipo: 'hora' }, 'x')).toBe('conferir: x')
  })

  it('sim/não em português', () => {
    expect(formatarCelula({ tipo: 'simNao' }, true)).toBe('Sim')
    expect(formatarCelula({ tipo: 'simNao' }, false)).toBe('Não')
    expect(formatarCelula({ tipo: 'simNao' }, null)).toBe('')
  })

  it('rótulo da tela; código desconhecido sai como veio', () => {
    const c = { tipo: 'rotulo' as const, rotulos: { pf: 'Pessoa física' } }
    expect(formatarCelula(c, 'pf')).toBe('Pessoa física')
    expect(formatarCelula(c, 'novo')).toBe('novo')
  })

  it('lista de textos', () => {
    expect(formatarCelula({ tipo: 'lista' }, ['a', 'b'])).toBe('a, b')
  })

  it('valor fora do padrão sai como está, com a marca "conferir", sem travar nada', () => {
    expect(formatarCelula({ tipo: 'valor' }, 'abc')).toBe('conferir: abc')
    expect(formatarCelula({ tipo: 'valor' }, '1e3')).toBe('conferir: 1e3')
    expect(formatarCelula({ tipo: 'preco' }, '0.12345')).toBe('conferir: 0.12345')
    expect(formatarCelula({ tipo: 'percentual' }, 'x')).toBe('conferir: x')
    expect(formatarCelula({ tipo: 'inteiro' }, 'dez')).toBe('conferir: dez')
    expect(formatarCelula({ tipo: 'data' }, 'ontem')).toBe('conferir: ontem')
    expect(formatarCelula({ tipo: 'dataHora' }, 'nada')).toBe('conferir: nada')
    expect(formatarCelula({ tipo: 'hora' }, 'x')).toBe('conferir: x')
    expect(formatarCelula({ tipo: 'valor' }, { a: 1 })).toBe('conferir: {"a":1}')
  })

  it('a marca não vira fórmula do Excel nem desmonta a linha', () => {
    const colunas: Coluna[] = [
      { titulo: 'Valor', tipo: 'valor', campo: 'valor' },
      { titulo: 'Moeda', tipo: 'texto', campo: 'moeda' },
    ]
    const csv = montarCsv(colunas, [{ valor: '=1+1;"x"', moeda: 'BRL' }])
    expect(csv).toBe('\uFEFFValor;Moeda\r\n"conferir: =1+1;""x""";BRL\r\n')
  })

  it('uma linha com valor fora do padrão não impede as outras: o restante baixa', () => {
    const colunas: Coluna[] = [{ titulo: 'Valor', tipo: 'valor', campo: 'valor' }]
    const csv = montarCsv(colunas, [{ valor: '10' }, { valor: 'lixo' }, { valor: '20.5' }])
    expect(csv).toBe('\uFEFFValor\r\n10,00\r\nconferir: lixo\r\n20,50\r\n')
  })
})

describe('valorDaLinha e desdobrar', () => {
  it('segue o caminho pelas tabelas ligadas; o que falta é nulo', () => {
    const linha = { clientes: { nome: 'Ana' }, orcamento_aprovado: { valor: '10.00' } }
    expect(valorDaLinha({ campo: 'clientes.nome' }, linha)).toBe('Ana')
    expect(valorDaLinha({ campo: 'orcamento_aprovado.valor' }, linha)).toBe('10.00')
    expect(valorDaLinha({ campo: 'clientes.fone' }, linha)).toBeNull()
    expect(valorDaLinha({ campo: 'jobs.numero' }, linha)).toBeNull()
  })

  it('tabela ligada que veio como lista: usa a primeira', () => {
    expect(valorDaLinha({ campo: 'p.nome' }, { p: [{ nome: 'Um' }, { nome: 'Dois' }] })).toBe('Um')
  })

  it('desdobra uma linha por elemento; sem elemento sai uma vez', () => {
    const linhas = [
      { id: 1, filhos: [{ n: 1 }, { n: 2 }] },
      { id: 2, filhos: [] },
    ]
    expect(desdobrar(linhas, 'filhos', 'filho')).toEqual([
      { id: 1, filhos: [{ n: 1 }, { n: 2 }], filho: { n: 1 } },
      { id: 1, filhos: [{ n: 1 }, { n: 2 }], filho: { n: 2 } },
      { id: 2, filhos: [], filho: null },
    ])
  })
})

describe('montarCsv', () => {
  const colunas: Coluna[] = [
    texto('Nome', 'nome'),
    { titulo: 'Valor', tipo: 'valor', campo: 'valor' },
    { titulo: 'Moeda', tipo: 'texto', campo: 'moeda' },
  ]

  it('BOM no começo, ; entre campos, CRLF entre linhas e cabeçalho em português', () => {
    const csv = montarCsv(colunas, [{ nome: 'Ana', valor: '10.5', moeda: 'BRL' }])
    expect(csv).toBe('﻿Nome;Valor;Moeda\r\nAna;10,50;BRL\r\n')
  })

  it('zero linhas: só o cabeçalho', () => {
    expect(montarCsv(colunas, [])).toBe('﻿Nome;Valor;Moeda\r\n')
  })

  it('linha com menos campos completa com vazio', () => {
    expect(montarCsv(colunas, [{ nome: 'Ana' }])).toBe('﻿Nome;Valor;Moeda\r\nAna;;\r\n')
  })

  it('aspas, ; e quebra de linha dentro do texto não desmontam a linha', () => {
    const csv = montarCsv(colunas, [{ nome: 'a;"b"\nc', valor: '1', moeda: 'BRL' }])
    expect(csv).toBe('﻿Nome;Valor;Moeda\r\n"a;""b""\nc";1,00;BRL\r\n')
  })

  it('texto com cara de fórmula sai protegido; valor negativo de verdade não', () => {
    const csv = montarCsv(colunas, [
      { nome: '=1+1', valor: '-5', moeda: 'BRL' },
      { nome: '@x', valor: '2', moeda: '-' },
    ])
    expect(csv).toBe("﻿Nome;Valor;Moeda\r\n'=1+1;-5,00;BRL\r\n'@x;2,00;'-\r\n")
  })

  it('moeda sempre acompanha o valor nos conjuntos reais', () => {
    for (const c of CONJUNTOS) {
      c.colunas.forEach((col, i) => {
        if (col.tipo === 'valor' || col.tipo === 'preco') {
          const vizinhas = c.colunas.slice(i + 1, i + 3).map((x) => x.titulo)
          expect(vizinhas, `${c.id}: ${col.titulo}`).toContain('Moeda')
        }
      })
    }
  })

  it('excluídos e cancelados saem com a situação certa e não somem', () => {
    const clientes = conjuntoPorId('clientes')
    const jobs = conjuntoPorId('jobs')
    if (!clientes || !jobs) throw new Error('conjunto não existe')
    const situacao = (c: typeof clientes, linha: Record<string, unknown>) => {
      const col = c.colunas.find((x) => x.titulo === 'Situação')
      if (!col) throw new Error('sem coluna de situação')
      return formatarCelula(col, valorDaLinha(col, linha))
    }
    expect(situacao(clientes, { ativo: true })).toBe('Ativo')
    expect(situacao(clientes, { ativo: false })).toBe('Inativo')
    expect(situacao(jobs, { cancelado_em: '2026-12-01T10:00:00Z' })).toBe('Cancelado')
    expect(situacao(jobs, { liberado_em: '2026-12-01' })).toBe('Liberado')
    expect(situacao(jobs, { pronto_em: '2026-12-01' })).toBe('Realizado')
    expect(situacao(jobs, {})).toBe('Em andamento')
    const csv = montarCsv(clientes.colunas, [
      { nome: 'Ativa', ativo: true },
      { nome: 'Inativa', ativo: false },
    ])
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(3)
  })

  it('A pagar: pago, pendente e estornado', () => {
    const c = conjuntoPorId('a-pagar')
    const col = c?.colunas.find((x) => x.titulo === 'Situação')
    if (!col) throw new Error('sem coluna de situação')
    const sit = (l: Record<string, unknown>) => formatarCelula(col, valorDaLinha(col, l))
    expect(sit({ pagamento_id: 'p', pagamentos_fornecedores: { estornado_em: null } })).toBe('Pago')
    expect(sit({ pagamento_id: null })).toBe('A pagar')
    expect(sit({ pagamento_id: 'p', pagamentos_fornecedores: { estornado_em: '2026-12-01' } })).toBe('A pagar')
    // T-198: falta o resto = a pagar; o adiantado cobriu o valor = pago.
    expect(sit({ pagamento_id: null, valor_final: '100.00', adiantado_em_vigor: '40.00' })).toBe('A pagar')
    expect(sit({ pagamento_id: null, valor_final: '100.00', adiantado_em_vigor: '100.00' })).toBe('Pago')
    expect(sit({ pagamento_id: null, valor_final: '0.00', adiantado_em_vigor: null })).toBe('A pagar')
  })

  it('Orçamentos desdobra uma linha por opção, com o total e a moeda de cada uma', () => {
    const c = conjuntoPorId('orcamentos')
    if (!c?.desdobrar) throw new Error('orçamentos precisa desdobrar as opções')
    const linhas = desdobrar(
      [
        {
          numero: 10,
          clientes: { nome: 'Ana' },
          jobs: [],
          orcamento_opcoes: [
            { numero: 1, total_sistema: '100.00', moeda: 'BRL' },
            { numero: 2, total_sistema: '250.50', moeda: 'BRL' },
          ],
        },
      ],
      c.desdobrar.campo,
      c.desdobrar.como,
    )
    const csv = montarCsv(c.colunas, linhas).split('\r\n')
    // Sem a situação calculada pela leitura, a célula avisa em vez de chutar um rótulo
    expect(csv[1]).toContain('Conferir')
    expect(csv[1]).toContain(';1;100,00;BRL;')
    expect(csv[2]).toContain(';2;250,50;BRL;')
  })
})

describe('nomeDoArquivo', () => {
  it('prime-<conjunto>-AAAA-MM-DD.csv', () => {
    expect(nomeDoArquivo('clientes', '2026-12-16')).toBe('prime-clientes-2026-12-16.csv')
  })
})

describe('conjuntoSeguro', () => {
  const base = { id: 'x', tabela: 'clientes', selecao: 'id, nome', ordem: 'id' }

  it.each(['cpf', 'cnpj', 'conta', 'agencia', 'pix', 'documento_fiscal', 'chave_pix', 'documento', 'antes'])(
    'falha com a coluna %s',
    (campo) => {
      expect(() => conjuntoSeguro({ ...base, colunas: [texto('Qualquer', campo)] })).toThrow(/proibida/)
      expect(() => conjuntoSeguro({ ...base, colunas: [texto('Qualquer', `pessoas.${campo}`)] })).toThrow(/proibida/)
      expect(() => conjuntoSeguro({ ...base, selecao: `id, ${campo}`, colunas: [texto('Nome', 'nome')] })).toThrow(
        /proibida/,
      )
    },
  )

  it('pagamento_texto e a observação de pessoas são recusados; a observação de cliente passa', () => {
    expect(() => conjuntoSeguro({ ...base, colunas: [texto('Quando pagar', 'pagamento_texto')] })).toThrow(/proibida/)
    expect(() => conjuntoSeguro({ ...base, selecao: 'id, pagamento_texto', colunas: [texto('Nome', 'nome')] })).toThrow(
      /proibida/,
    )
    expect(() => conjuntoSeguro({ ...base, tabela: 'pessoas', colunas: [texto('Observações', 'obs')] })).toThrow(
      /proibida/,
    )
    expect(() => conjuntoSeguro({ ...base, colunas: [texto('Observações', 'pessoas.obs')] })).toThrow(/proibida/)
    expect(() => conjuntoSeguro({ ...base, colunas: [texto('Observações', 'atendente.obs')] })).toThrow(/proibida/)
    expect(() =>
      conjuntoSeguro({
        ...base,
        selecao: 'id, pessoas!externos_pessoa_id_fkey(nome, obs)',
        colunas: [texto('Nome', 'nome')],
      }),
    ).toThrow(/proibida/)
    expect(() => conjuntoSeguro({ ...base, colunas: [texto('Observações', 'obs')] })).not.toThrow()
  })

  it.each([
    'pessoas_dados_sensiveis',
    'cliente_dados_fiscais',
    'consultores_pix',
    'auditoria',
    'erros_sistema',
    'ci_fila',
    'exportacoes',
  ])('falha ao ler a tabela %s, direto ou ligada', (tabela) => {
    expect(() => conjuntoSeguro({ ...base, tabela, colunas: [texto('Nome', 'nome')] })).toThrow(/proibida/)
    expect(() => conjuntoSeguro({ ...base, selecao: `id, ${tabela}(nome)`, colunas: [texto('Nome', 'nome')] })).toThrow(
      /proibida/,
    )
  })

  it('passa para todos os conjuntos reais, que nunca usam coluna proibida', () => {
    for (const c of CONJUNTOS) {
      expect(() => conjuntoSeguro(c), c.id).not.toThrow()
      for (const col of c.colunas) {
        expect(COLUNAS_PROIBIDAS).not.toContain(col.campo.split('.').pop())
      }
    }
  })

  it('o que fica de fora: nem o título de coluna fala de CPF, banco ou Pix', () => {
    for (const c of CONJUNTOS) {
      for (const col of c.colunas) {
        expect(col.titulo.toLowerCase(), `${c.id}: ${col.titulo}`).not.toMatch(/cpf|cnpj|banc|ag[eê]ncia|\bconta\b|pix/)
      }
    }
  })

  it('cada conjunto tem id único, só letras minúsculas, números e hífen, e sem asterisco na consulta', () => {
    const ids = CONJUNTOS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of CONJUNTOS) {
      expect(c.id).toMatch(/^[a-z0-9-]+$/)
      expect(c.selecao).not.toContain('*')
      expect(c.colunas.length).toBeGreaterThan(0)
    }
  })
})

describe('conjuntosDoPerfil', () => {
  it('coordenação baixa todos', () => {
    expect(conjuntosDoPerfil('coordenacao')).toHaveLength(CONJUNTOS.length)
  })

  it('financeiro baixa todos menos "Etapas e partes dos jobs"', () => {
    const ids = conjuntosDoPerfil('financeiro').map((c) => c.id)
    expect(ids).not.toContain('etapas-e-partes')
    expect(ids).toHaveLength(CONJUNTOS.length - 1)
    expect(ids).toContain('a-pagar')
  })

  it('comercial, executor e sem perfil: nenhum', () => {
    expect(conjuntosDoPerfil('comercial')).toEqual([])
    expect(conjuntosDoPerfil('executor')).toEqual([])
    expect(conjuntosDoPerfil(null)).toEqual([])
  })

  it('quem pode exportar', () => {
    expect(podeExportar('coordenacao')).toBe(true)
    expect(podeExportar('financeiro')).toBe(true)
    expect(podeExportar('comercial')).toBe(false)
    expect(podeExportar('executor')).toBe(false)
    expect(podeExportar(undefined)).toBe(false)
  })
})
