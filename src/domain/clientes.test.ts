import { describe, expect, it } from 'vitest'
import {
  atendentePadrao,
  type ClienteDaLista,
  type CondicaoPagamento,
  consultoresDeClientes,
  contarFollowUpsVencidos,
  type DadosParaValidar,
  ehPessoaFisica,
  filtrarClientes,
  followUpAFazer,
  type GradePrecos,
  gradeParaPrecos,
  gradeVazia,
  lerInteiro,
  normalizarCondicao,
  opcoesTipoDaFicha,
  type PrecoCliente,
  padroesNovoCliente,
  precisaGravarVencimentoBase,
  precoDoCliente,
  precosParaGrade,
  precosParaGravar,
  proximoFollowUp,
  regrasComoPJ,
  resumoTabelaPrecos,
  rotuloTipoCliente,
  situacaoFollowUp,
  textoCondicao,
  textoFollowUp,
  tiposParaEscolha,
  validarCliente,
} from './clientes'
import type { PessoaEquipe } from './equipe'

// Dados fictícios (nenhum cliente real).
const HOJE = '2026-12-05'

const CONDICOES: CondicaoPagamento[] = [
  { codigo: 'avista', nome: 'À vista', modo: 'antecipado', dias: 0, foraOMes: false },
  { codigo: 'd30', nome: '30 dias após a entrega do serviço', modo: 'nota', dias: 30, foraOMes: false },
  { codigo: 'dfm30', nome: '30 dias fora o mês', modo: 'nota', dias: 30, foraOMes: true },
  { codigo: 'mensal', nome: 'Faturamento mensal', modo: 'mensal', dias: null, foraOMes: false },
  { codigo: 'outro', nome: 'Outro prazo (especificar)', modo: 'nota', dias: null, foraOMes: false },
]

function grade(parcial: Partial<GradePrecos> = {}): GradePrecos {
  return { ...gradeVazia(), ...parcial }
}

describe('padrões de cliente novo', () => {
  it('pessoa física: à vista e sem nota fiscal', () => {
    const p = padroesNovoCliente('pf')
    expect(p.condicaoPagamento).toBe('avista')
    expect(p.documentoFiscal).toBe('sem')
  })
  it('pessoa jurídica, agência e estrangeira: sem condição e com nota fiscal', () => {
    for (const t of ['pj', 'agencia', 'estrangeira'] as const) {
      const p = padroesNovoCliente(t)
      expect(p.condicaoPagamento).toBeNull()
      expect(p.documentoFiscal).toBe('nf')
    }
  })
  it('moeda BRL, urgência zero, B.V. em % vazio, follow-up de 30 dias e lauda', () => {
    const p = padroesNovoCliente('pj')
    expect(p).toMatchObject({ moeda: 'BRL', urgenciaPct: 0, bvTipo: 'pct', bvValor: null, followUpDias: 30 })
    expect(p.unidade).toBe('lauda')
  })
  it('agência e estrangeira seguem as regras de PJ; só PF é diferente', () => {
    expect(regrasComoPJ('pf')).toBe(false)
    expect(regrasComoPJ('agencia')).toBe(true)
    expect(regrasComoPJ('estrangeira')).toBe(true)
  })
})

describe('grade de preços ↔ linhas', () => {
  const cheia = grade({
    simples: { versao: 350000, traducao: 300000, unidade: 'lauda' },
    juramentada: { versao: 850, traducao: 900, unidade: 'palavra' },
    revisao: { valor: 150000, unidade: 'lauda' },
    diagramacaoPagina: 120000,
    imagem: 0,
  })

  it('ida e volta idêntica', () => {
    expect(precosParaGrade(gradeParaPrecos(cheia))).toEqual(cheia)
    expect(precosParaGrade(gradeParaPrecos(gradeVazia()))).toEqual(gradeVazia())
  })

  it('sempre 7 linhas; campo vazio vira valor nulo, sem sumir com a linha', () => {
    const linhas = gradeParaPrecos(grade({ simples: { versao: null, traducao: 300000, unidade: 'lauda' } }))
    expect(linhas).toHaveLength(7)
    const versao = linhas.find((l) => l.servico === 'simples' && l.direcao === 'versao')
    expect(versao?.valor).toBeNull()
  })

  it('a unidade "palavra" da Simples vale para versão e tradução', () => {
    const linhas = gradeParaPrecos(grade({ simples: { versao: 850, traducao: 900, unidade: 'palavra' } }))
    expect(linhas.filter((l) => l.servico === 'simples').map((l) => l.unidade)).toEqual(['palavra', 'palavra'])
  })

  it('a juramentada nasce por lauda', () => {
    expect(gradeVazia().juramentada.unidade).toBe('lauda')
    expect(precosParaGrade([]).juramentada.unidade).toBe('lauda')
  })

  it('diagramação é por página e imagens por imagem; revisão e extras não têm direção', () => {
    const linhas = gradeParaPrecos(cheia)
    expect(linhas.find((l) => l.servico === 'diagramacao_pagina')).toMatchObject({ unidade: 'pagina', direcao: null })
    expect(linhas.find((l) => l.servico === 'imagem')).toMatchObject({ unidade: 'imagem', direcao: null, valor: 0 })
    expect(linhas.find((l) => l.servico === 'revisao')?.direcao).toBeNull()
  })

  it('linhas com par de idiomas ficam de fora da grade', () => {
    const porPar: PrecoCliente = {
      servico: 'simples',
      direcao: 'traducao',
      idiomaOrigem: 'en',
      idiomaDestino: 'pt',
      unidade: 'palavra',
      valor: 999,
    }
    const g = precosParaGrade([...gradeParaPrecos(cheia), porPar])
    expect(g).toEqual(cheia)
  })

  it('a moeda de cada linha gravada é o real', () => {
    const gravar = precosParaGravar(gradeParaPrecos(cheia), 'BRL')
    expect(gravar.every((l) => l.moeda === 'BRL')).toBe(true)
  })

  it('preço com 4 casas passa inteiro: 0,0850 por palavra', () => {
    const g = precosParaGrade(gradeParaPrecos(grade({ simples: { versao: null, traducao: 850, unidade: 'palavra' } })))
    expect(g.simples.traducao).toBe(850)
  })
})

describe('precoDoCliente (preço sugerido)', () => {
  const linhas = (g: Partial<GradePrecos>) => gradeParaPrecos(grade(g))

  it('versão sem preço de versão usa o de tradução, e vice-versa', () => {
    const t = linhas({ simples: { versao: null, traducao: 300000, unidade: 'lauda' } })
    expect(precoDoCliente(t, { servico: 'simples', direcao: 'versao' })).toEqual({ valor: 300000, unidade: 'lauda' })
    const v = linhas({ simples: { versao: 350000, traducao: null, unidade: 'lauda' } })
    expect(precoDoCliente(v, { servico: 'simples', direcao: 'traducao' })).toEqual({ valor: 350000, unidade: 'lauda' })
  })

  it('a juramentada tem o mesmo comportamento', () => {
    const t = linhas({ juramentada: { versao: null, traducao: 400000, unidade: 'lauda' } })
    expect(precoDoCliente(t, { servico: 'juramentada', direcao: 'versao' })).toEqual({
      valor: 400000,
      unidade: 'lauda',
    })
  })

  it('cada direção usa o próprio preço quando existe', () => {
    const l = linhas({ simples: { versao: 350000, traducao: 300000, unidade: 'lauda' } })
    expect(precoDoCliente(l, { servico: 'simples', direcao: 'versao' })?.valor).toBe(350000)
    expect(precoDoCliente(l, { servico: 'simples', direcao: 'traducao' })?.valor).toBe(300000)
  })

  it('revisão usa o preço da revisão', () => {
    const l = linhas({ revisao: { valor: 150000, unidade: 'palavra' } })
    expect(precoDoCliente(l, { servico: 'revisao', direcao: null })).toEqual({ valor: 150000, unidade: 'palavra' })
  })

  it('preço zero é sugerido (não cai no fallback)', () => {
    const l = linhas({ simples: { versao: 0, traducao: 300000, unidade: 'lauda' } })
    expect(precoDoCliente(l, { servico: 'simples', direcao: 'versao' })).toEqual({ valor: 0, unidade: 'lauda' })
  })

  it('tudo vazio → null; Transcrição nunca tem preço do cliente', () => {
    expect(precoDoCliente(gradeParaPrecos(gradeVazia()), { servico: 'simples', direcao: 'traducao' })).toBeNull()
    expect(precoDoCliente([], { servico: 'revisao', direcao: null })).toBeNull()
    const l = linhas({ simples: { versao: 1, traducao: 1, unidade: 'lauda' } })
    expect(precoDoCliente(l, { servico: 'transcricao', direcao: null })).toBeNull()
  })

  it('a unidade devolvida é a do grupo', () => {
    const l = linhas({ simples: { versao: 850, traducao: 900, unidade: 'palavra' } })
    expect(precoDoCliente(l, { servico: 'simples', direcao: 'traducao' })?.unidade).toBe('palavra')
  })

  it('linha com par de idiomas não interfere na sugestão sem par', () => {
    const porPar: PrecoCliente = {
      servico: 'simples',
      direcao: 'traducao',
      idiomaOrigem: 'en',
      idiomaDestino: 'pt',
      unidade: 'palavra',
      valor: 999,
    }
    const l = linhas({ simples: { versao: null, traducao: 300000, unidade: 'lauda' } })
    expect(precoDoCliente([porPar, ...l], { servico: 'simples', direcao: 'traducao' })?.valor).toBe(300000)
    expect(precoDoCliente([porPar], { servico: 'simples', direcao: 'traducao' })).toBeNull()
  })

  it('diagramação e imagens têm preço próprio', () => {
    const l = linhas({ diagramacaoPagina: 120000, imagem: 50000 })
    expect(precoDoCliente(l, { servico: 'diagramacao_pagina', direcao: null })).toEqual({
      valor: 120000,
      unidade: 'pagina',
    })
    expect(precoDoCliente(l, { servico: 'imagem', direcao: null })?.unidade).toBe('imagem')
  })
})

describe('resumoTabelaPrecos', () => {
  // o símbolo da moeda vem com espaço inseparável; aqui comparamos com espaço comum
  const resumo = (...a: Parameters<typeof resumoTabelaPrecos>) =>
    resumoTabelaPrecos(...a).map((t) => t.replaceAll(' ', ' '))

  it('mostra Simples, Jur. e Revisão em reais, com "—" no que não tem preço', () => {
    const l = gradeParaPrecos(
      grade({
        simples: { versao: 350000, traducao: 300000, unidade: 'lauda' },
        juramentada: { versao: null, traducao: 400000, unidade: 'lauda' },
        revisao: { valor: 150000, unidade: 'lauda' },
      }),
    )
    expect(resumo(l, 'BRL')).toEqual([
      'Simples: V R$ 35,00 · T R$ 30,00',
      'Jur.: V — · T R$ 40,00',
      'Revisão: R$ 15,00',
    ])
  })

  it('por palavra: "R$ 0,085/pal."', () => {
    const l = gradeParaPrecos(grade({ simples: { versao: null, traducao: 850, unidade: 'palavra' } }))
    expect(resumo(l, 'BRL')).toEqual(['Simples: V — · T R$ 0,085/pal.'])
  })

  it('preço zero aparece; sem nenhum preço → "—"', () => {
    expect(resumo(gradeParaPrecos(grade({ revisao: { valor: 0, unidade: 'lauda' } })), 'BRL')).toEqual([
      'Revisão: R$ 0,00',
    ])
    expect(resumo([], 'BRL')).toEqual(['—'])
  })
})

describe('condição de pagamento', () => {
  const norm = (codigo: string | null, dias: number | null = null, texto: string | null = null) =>
    normalizarCondicao({ codigo, dias, texto }, CONDICOES)

  it('os dias vêm da tabela', () => {
    expect(norm('d30')).toEqual({ codigo: 'd30', dias: 30, texto: null })
    expect(norm('avista', 15)).toEqual({ codigo: 'avista', dias: 0, texto: null })
    expect(norm('dfm30')).toEqual({ codigo: 'dfm30', dias: 30, texto: null })
    expect(CONDICOES.find((c) => c.codigo === 'dfm30')?.foraOMes).toBe(true)
  })

  it('faturamento mensal usa os dias informados; sem dias, zero', () => {
    expect(norm('mensal', 15)).toEqual({ codigo: 'mensal', dias: 15, texto: null })
    expect(norm('mensal')).toEqual({ codigo: 'mensal', dias: 0, texto: null })
  })

  it('"outro" tira os dias do primeiro número do texto e guarda o texto', () => {
    expect(norm('outro', null, '45 dias após a nota')).toEqual({
      codigo: 'outro',
      dias: 45,
      texto: '45 dias após a nota',
    })
    expect(norm('outro', null, 'Conforme contrato')).toEqual({
      codigo: 'outro',
      dias: 0,
      texto: 'Conforme contrato',
    })
    expect(norm('outro', null, '')).toEqual({ codigo: 'outro', dias: 0, texto: null })
  })

  it('código vazio ou desconhecido (legado) → sem condição', () => {
    const sem = { codigo: null, dias: null, texto: null }
    expect(norm(null)).toEqual(sem)
    expect(norm('d45')).toEqual(sem)
  })

  it('texto da condição', () => {
    const t = (codigo: string | null, dias: number | null, texto: string | null = null) =>
      textoCondicao({ codigo, dias, texto }, CONDICOES)
    expect(t('mensal', 15)).toBe('Faturamento mensal · 15 dias')
    expect(t('mensal', 0)).toBe('Faturamento mensal')
    expect(t('outro', 45, '45 dias após a nota')).toBe('45 dias após a nota')
    expect(t('outro', 20)).toBe('20 dias após a entrega do serviço')
    expect(t('d30', 30)).toBe('30 dias após a entrega do serviço')
    expect(t('avista', 0)).toBe('À vista')
    expect(t(null, null)).toBe('')
    expect(t('d45', 45)).toBe('')
  })
})

describe('follow-up (dias corridos)', () => {
  it('sem último → "sem registro", e não é "a fazer"', () => {
    const s = situacaoFollowUp(null, 30, HOJE)
    expect(s).toEqual({ tipo: 'sem-registro', dias: null, proximo: null })
    expect(textoFollowUp(s)).toBe('sem registro')
    expect(followUpAFazer(null, 30, HOJE)).toBe(false)
  })

  it('próximo hoje → "fazer hoje"', () => {
    const s = situacaoFollowUp('2026-11-05', 30, HOJE)
    expect(s).toEqual({ tipo: 'hoje', dias: 0, proximo: '2026-12-05' })
    expect(textoFollowUp(s)).toBe('fazer hoje')
  })

  it('atrasado há 4 dias; no singular, "1 dia"', () => {
    const s = situacaoFollowUp('2026-11-01', 30, HOJE)
    expect(s).toMatchObject({ tipo: 'atrasado', dias: 4, proximo: '2026-12-01' })
    expect(textoFollowUp(s)).toBe('atrasado há 4 dias')
    expect(textoFollowUp(situacaoFollowUp('2026-11-04', 30, HOJE))).toBe('atrasado há 1 dia')
  })

  it('em 7 dias é "em breve" e conta como a fazer; em 8 dias não', () => {
    const em7 = situacaoFollowUp('2026-11-12', 30, HOJE)
    expect(em7).toMatchObject({ tipo: 'em-breve', dias: 7 })
    expect(textoFollowUp(em7)).toBe('em 7 dias')
    expect(followUpAFazer('2026-11-12', 30, HOJE)).toBe(true)
    const em8 = situacaoFollowUp('2026-11-13', 30, HOJE)
    expect(em8).toMatchObject({ tipo: 'futuro', dias: 8 })
    expect(followUpAFazer('2026-11-13', 30, HOJE)).toBe(false)
    expect(textoFollowUp(situacaoFollowUp('2026-11-06', 30, HOJE))).toBe('em 1 dia')
  })

  it('atrasado e hoje também contam como a fazer', () => {
    expect(followUpAFazer('2026-11-01', 30, HOJE)).toBe(true)
    expect(followUpAFazer('2026-11-05', 30, HOJE)).toBe(true)
  })

  it('virada de ano: último 2026-12-20 + 30 dias = 2027-01-19', () => {
    expect(proximoFollowUp('2026-12-20', 30)).toBe('2027-01-19')
  })

  it('conta em dias corridos, atravessando feriado (25/12 conta como dia)', () => {
    const s = situacaoFollowUp('2026-12-20', 10, '2026-12-24')
    expect(s).toMatchObject({ tipo: 'em-breve', dias: 6, proximo: '2026-12-30' })
  })
})

describe('contarFollowUpsVencidos (número da aba Clientes)', () => {
  const com = (followUpUltimo: string | null, ativo = true) => ({ ativo, followUpUltimo, followUpDias: 30 })

  it('conta atrasado e hoje', () => {
    expect(contarFollowUpsVencidos([com('2026-11-01'), com('2026-11-05')], HOJE)).toBe(2)
  })

  it('não conta amanhã, em 7 dias, sem registro nem cliente desativado', () => {
    const lista = [com('2026-11-06'), com('2026-11-12'), com(null), com('2026-11-01', false)]
    expect(contarFollowUpsVencidos(lista, HOJE)).toBe(0)
  })

  it('lista vazia = 0', () => {
    expect(contarFollowUpsVencidos([], HOJE)).toBe(0)
  })

  it('vira o mês e o ano em dias corridos', () => {
    // 20/12 + 30 dias = 19/01
    expect(contarFollowUpsVencidos([com('2026-12-20')], '2027-01-18')).toBe(0)
    expect(contarFollowUpsVencidos([com('2026-12-20')], '2027-01-19')).toBe(1)
  })
})

describe('validarCliente', () => {
  const ok: DadosParaValidar = {
    nome: 'Cliente Teste',
    valorMinimo: null,
    urgenciaPct: 0,
    bvTipo: 'pct',
    bvValor: null,
    followUpDias: 30,
    condicaoDias: null,
  }
  const com = (p: Partial<DadosParaValidar>) => validarCliente({ ...ok, ...p })

  it('cadastro correto não tem erro', () => {
    expect(com({})).toEqual([])
  })
  it('nome é obrigatório', () => {
    expect(com({ nome: '   ' })).toEqual(['Informe o nome do cliente'])
  })
  it('valor mínimo zero é aceito (equivale a sem mínimo); negativo não', () => {
    expect(com({ valorMinimo: 0 })).toEqual([])
    expect(com({ valorMinimo: -1 })).toHaveLength(1)
  })
  it('B.V. de 100% é aceito e 100,01% é recusado', () => {
    expect(com({ bvTipo: 'pct', bvValor: 10000 })).toEqual([])
    expect(com({ bvTipo: 'pct', bvValor: 10001 })).toHaveLength(1)
  })
  it('B.V. em valor: zero é aceito e não tem teto de 100', () => {
    expect(com({ bvTipo: 'valor', bvValor: 0 })).toEqual([])
    expect(com({ bvTipo: 'valor', bvValor: 500000 })).toEqual([])
    expect(com({ bvTipo: 'valor', bvValor: -1 })).toHaveLength(1)
  })
  it('urgência negativa é recusada e o limite do banco (999,99%) também', () => {
    expect(com({ urgenciaPct: -1 })).toHaveLength(1)
    expect(com({ urgenciaPct: 99999 })).toEqual([])
    expect(com({ urgenciaPct: 100000 })).toHaveLength(1)
  })
  it('follow-up de 0 dias, vazio ou fracionado é recusado', () => {
    expect(com({ followUpDias: 0 })).toHaveLength(1)
    expect(com({ followUpDias: null })).toHaveLength(1)
    expect(com({ followUpDias: 1.5 })).toHaveLength(1)
    expect(com({ followUpDias: 1 })).toEqual([])
  })
  it('dias da condição: zero é aceito; negativo ou fracionado, não', () => {
    expect(com({ condicaoDias: 0 })).toEqual([])
    expect(com({ condicaoDias: -2 })).toHaveLength(1)
    expect(com({ condicaoDias: 2.5 })).toHaveLength(1)
  })
})

describe('lerInteiro', () => {
  it('lê inteiro, vazio e recusa o resto', () => {
    expect(lerInteiro('30')).toEqual({ valor: 30, valido: true })
    expect(lerInteiro(' ')).toEqual({ valor: null, valido: true })
    expect(lerInteiro('3,5')).toEqual({ valor: null, valido: false })
    expect(lerInteiro('-1')).toEqual({ valor: null, valido: false })
  })
})

describe('atendido por', () => {
  const p = (id: string, perfil: PessoaEquipe['perfil'], extra: Partial<PessoaEquipe> = {}): PessoaEquipe => ({
    id,
    num: null,
    nome: `Pessoa ${id}`,
    tipo: 'INT',
    funcao: null,
    perfil,
    ativo: true,
    userId: null,
    ...extra,
  })
  const pessoas = [
    p('exec', 'executor'),
    p('coord', 'coordenacao'),
    p('fin', 'financeiro'),
    p('com-inativo', 'comercial', { ativo: false }),
    p('com', 'comercial'),
    p('ext', 'comercial', { tipo: 'EXT' }),
  ]

  it('consultores: internos ativos de perfil comercial ou coordenação', () => {
    expect(consultoresDeClientes(pessoas).map((x) => x.id)).toEqual(['com', 'coord'])
  })
  it('padrão: a primeira pessoa ativa de perfil comercial', () => {
    expect(atendentePadrao(consultoresDeClientes(pessoas))).toBe('com')
    expect(atendentePadrao(consultoresDeClientes([p('c', 'coordenacao')]))).toBeNull()
  })
})

describe('filtrarClientes', () => {
  const c = (id: string, nome: string, extra: Partial<ClienteDaLista> = {}): ClienteDaLista => ({
    id,
    nome,
    email: null,
    documento: '',
    pendente: false,
    ativo: true,
    followUpUltimo: null,
    followUpDias: 30,
    solicitantes: [],
    ...extra,
  })
  const lista = [
    c('1', 'Zeta Tradutores', { followUpUltimo: '2026-11-20' }), // próximo 2026-12-20
    c('2', 'João da Silva', { email: 'joao@exemplo.com' }),
    c('3', 'Acme Ltda', {
      documento: '11.222.333/0001-81',
      solicitantes: [{ nome: 'Marina Souza' }],
      followUpUltimo: '2026-11-01', // próximo 2026-12-01: atrasado
      pendente: true,
    }),
    c('4', 'Antiga Ltda', { ativo: false }),
  ]
  const base = { busca: '', pendentes: false, followUp: false, ordenarPorFollowUp: false, ativos: true }
  const ids = (f: Partial<typeof base>) => filtrarClientes(lista, { ...base, ...f }, HOJE).map((x) => x.id)

  it('ordem alfabética e desativados fora da lista padrão', () => {
    expect(ids({})).toEqual(['3', '2', '1'])
  })
  it('desativados aparecem só quando pedidos', () => {
    expect(ids({ ativos: false })).toEqual(['4'])
  })
  it('busca sem acento e sem caixa', () => {
    expect(ids({ busca: 'joao' })).toEqual(['2'])
    expect(ids({ busca: 'JOÃO' })).toEqual(['2'])
  })
  it('busca por e-mail, por documento com e sem máscara e por nome de solicitante', () => {
    expect(ids({ busca: 'joao@exemplo' })).toEqual(['2'])
    expect(ids({ busca: '11.222.333/0001-81' })).toEqual(['3'])
    expect(ids({ busca: '11222333000181' })).toEqual(['3'])
    expect(ids({ busca: '1122233' })).toEqual(['3'])
    expect(ids({ busca: 'marina' })).toEqual(['3'])
  })
  it('busca sem dígitos não casa por documento', () => {
    expect(ids({ busca: 'xyz' })).toEqual([])
  })
  it('filtro de cadastro pendente e de follow-up a fazer', () => {
    expect(ids({ pendentes: true })).toEqual(['3'])
    expect(ids({ followUp: true })).toEqual(['3'])
  })
  it('ordenar pelo próximo follow-up deixa "sem registro" no fim', () => {
    expect(ids({ ordenarPorFollowUp: true })).toEqual(['3', '1', '2'])
  })
})

describe('tipos de cliente oferecidos (T-138)', () => {
  it('oferece só pessoa física e jurídica', () => {
    expect(tiposParaEscolha()).toEqual(['pf', 'pj'])
    expect(tiposParaEscolha('pj')).toEqual(['pf', 'pj'])
  })
  it('cliente com tipo antigo mantém esse tipo na lista', () => {
    expect(tiposParaEscolha('agencia')).toEqual(['pf', 'pj', 'agencia'])
    expect(tiposParaEscolha('estrangeira')).toEqual(['pf', 'pj', 'estrangeira'])
  })
})

describe('cliente sem tipo (T-126)', () => {
  it('não é pessoa física e segue as regras de empresa', () => {
    expect(ehPessoaFisica(null)).toBe(false)
    expect(regrasComoPJ(null)).toBe(true)
    expect(padroesNovoCliente(null)).toMatchObject({ condicaoPagamento: null, documentoFiscal: 'nf' })
  })
  it('rótulo em branco na lista; os demais com o nome do tipo', () => {
    expect(rotuloTipoCliente(null)).toBe('')
    expect(rotuloTipoCliente('pf')).toBe('Pessoa física')
    expect(rotuloTipoCliente('pj')).toBe('Pessoa jurídica')
  })
  it('a ficha oferece a opção em branco só enquanto o cliente gravado está sem tipo', () => {
    // Gravado sem tipo: em branco, PF e PJ (mesmo depois de escolher, até salvar).
    expect(opcoesTipoDaFicha(null, null)).toEqual([null, 'pf', 'pj'])
    expect(opcoesTipoDaFicha(null, 'pj')).toEqual([null, 'pf', 'pj'])
    // Gravado com tipo e cliente novo: sem a opção em branco.
    expect(opcoesTipoDaFicha('pj', 'pj')).toEqual(['pf', 'pj'])
    expect(opcoesTipoDaFicha('agencia', 'agencia')).toEqual(['pf', 'pj', 'agencia'])
    expect(opcoesTipoDaFicha(undefined, 'pf')).toEqual(['pf', 'pj'])
  })
})

describe('vencimento conta da (T-83 B4)', () => {
  it('só grava à parte quando mudou', () => {
    expect(precisaGravarVencimentoBase('entrega', 'entrega')).toBe(false)
    expect(precisaGravarVencimentoBase('nota', 'nota')).toBe(false)
    expect(precisaGravarVencimentoBase('nota', 'entrega')).toBe(true)
    expect(precisaGravarVencimentoBase('entrega', 'nota')).toBe(true)
  })
  it('cliente novo: o padrão é entrega', () => {
    expect(precisaGravarVencimentoBase('entrega', undefined)).toBe(false)
    expect(precisaGravarVencimentoBase('nota', undefined)).toBe(true)
  })
})
