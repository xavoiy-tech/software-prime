import { describe, expect, it } from 'vitest'
import {
  type Capacidade,
  checarCoordenacao,
  etapasPorCapacidade,
  executoresInternos,
  type Funcao,
  MSG_PROPRIA_COORDENACAO,
  MSG_ULTIMA_COORDENACAO,
  normalizarCapacidades,
  ordenarEquipe,
  type PessoaEquipe,
  podeFazer,
  separarEquipe,
  type TipoEtapa,
  validarPessoaInterna,
} from './equipe'

// Dados fictícios (nenhum nome da equipe real).

const FUNCOES: Funcao[] = [
  { nome: 'Coordenação', administrativa: false, consultor: true, ativo: true },
  { nome: 'Comercial', administrativa: true, consultor: true, ativo: true },
  { nome: 'Financeiro', administrativa: true, consultor: false, ativo: true },
  { nome: 'Preparador', administrativa: false, consultor: false, ativo: true },
  { nome: 'Tradutor/Revisor', administrativa: false, consultor: false, ativo: true },
  { nome: 'Função antiga', administrativa: false, consultor: false, ativo: false },
]

const SIGLAS: [string, TipoEtapa['regraExecutor']][] = [
  ['TRN', 'capacidade'],
  ['PR JUR', 'capacidade'],
  ['DGR', 'capacidade'],
  ['PR SIM', 'capacidade'],
  ['MM', 'capacidade'],
  ['REV ORG', 'capacidade'],
  ['TRD', 'capacidade'],
  ['REV', 'capacidade'],
  ['EDT', 'capacidade'],
  ['CONF EDT', 'capacidade'],
  ['LEG', 'capacidade'],
  ['FIN', 'capacidade'],
  ['CERT', 'capacidade'],
  ['ASS', 'juramentado_do_par'],
  ['RF', 'qualquer_executor'],
  ['APOST', 'qualquer_executor'],
  ['CDT', 'qualquer_executor'],
]
const ETAPAS: TipoEtapa[] = SIGLAS.map(([codigo, regraExecutor], i) => ({
  codigo,
  nome: codigo,
  ordemPadrao: i + 1,
  cor: '#000000',
  regraExecutor,
  ativo: true,
}))
const etapa = (cod: string) => ETAPAS.find((e) => e.codigo === cod)!

let seq = 0
function pessoa(dados: Partial<PessoaEquipe>): PessoaEquipe {
  seq += 1
  return {
    id: `p${seq}`,
    num: null,
    nome: `Pessoa ${seq}`,
    tipo: 'INT',
    funcao: 'Tradutor/Revisor',
    perfil: 'executor',
    ativo: true,
    userId: `u${seq}`,
    ...dados,
  }
}
const cap = (p: PessoaEquipe, etapaCod: string, extra: Partial<Capacidade> = {}): Capacidade => ({
  pessoaId: p.id,
  etapaCod,
  prioridade: 0,
  parRaro: false,
  ativo: true,
  ...extra,
})

describe('ordenarEquipe', () => {
  it('ordena pelo valor numérico do nº e põe quem não tem nº no fim', () => {
    const l = [
      pessoa({ num: '100', nome: 'C' }),
      pessoa({ num: null, nome: 'A' }),
      pessoa({ num: '012', nome: 'B' }),
      pessoa({ num: '002', nome: 'D' }),
      pessoa({ num: '9', nome: 'E' }),
    ]
    expect(ordenarEquipe(l).map((p) => p.num)).toEqual(['002', '9', '012', '100', null])
  })

  it('desempata pelo nome em português', () => {
    const l = [pessoa({ nome: 'Ândrea' }), pessoa({ nome: 'Andre' }), pessoa({ nome: 'Beatriz' })]
    expect(ordenarEquipe(l).map((p) => p.nome)).toEqual(['Andre', 'Ândrea', 'Beatriz'])
  })

  it('não altera a lista original', () => {
    const l = [pessoa({ num: '2' }), pessoa({ num: '1' })]
    ordenarEquipe(l)
    expect(l.map((p) => p.num)).toEqual(['2', '1'])
  })
})

describe('separarEquipe', () => {
  it('separa execução, administrativa e inativos; ignora externos', () => {
    const exec = pessoa({ funcao: 'Preparador' })
    const semFuncao = pessoa({ funcao: null })
    const com = pessoa({ funcao: 'Comercial', perfil: 'comercial' })
    const fin = pessoa({ funcao: 'Financeiro', perfil: 'financeiro' })
    const inativo = pessoa({ ativo: false })
    const inativoAdm = pessoa({ funcao: 'Comercial', ativo: false })
    const externo = pessoa({ tipo: 'EXT', perfil: null })
    const r = separarEquipe([exec, semFuncao, com, fin, inativo, inativoAdm, externo], FUNCOES)
    expect(r.execucao).toEqual([exec, semFuncao])
    expect(r.administrativa).toEqual([com, fin])
    expect(r.inativos).toEqual([inativo, inativoAdm])
  })
})

describe('podeFazer e executoresInternos', () => {
  const todas = pessoa({ nome: 'Coordenadora', funcao: 'Coordenação', perfil: 'coordenacao' })
  const prep = pessoa({ nome: 'Preparadora', funcao: 'Preparador' })
  const adm = pessoa({ nome: 'Vendedor', funcao: 'Comercial', perfil: 'comercial' })
  const inativo = pessoa({ nome: 'Saiu', ativo: false })
  const caps: Capacidade[] = [
    ...etapasPorCapacidade(ETAPAS).map((e) => cap(todas, e.codigo, { parRaro: e.codigo === 'TRD' })),
    cap(prep, 'PR JUR'),
    cap(prep, 'TRD'),
    cap(inativo, 'CERT'),
  ]

  it('CERT só para quem tem a capacidade', () => {
    expect(podeFazer(todas, etapa('CERT'), caps, FUNCOES)).toBe(true)
    expect(podeFazer(prep, etapa('CERT'), caps, FUNCOES)).toBe(false)
    expect(podeFazer(inativo, etapa('CERT'), caps, FUNCOES)).toBe(false)
  })

  it('RF, APOST e CDT: qualquer interno da execução, sem capacidade marcada', () => {
    for (const cod of ['RF', 'APOST', 'CDT']) {
      const r = executoresInternos(cod, [todas, prep, adm, inativo], ETAPAS, [], FUNCOES)
      expect(r.prioridade).toEqual([])
      expect(r.outros.map((p) => p.nome)).toEqual(['Coordenadora', 'Preparadora'])
    }
  })

  it('ASS: nenhum interno, nem quem tem todas as capacidades', () => {
    const r = executoresInternos('ASS', [todas, prep], ETAPAS, [...caps, cap(todas, 'ASS')], FUNCOES)
    expect(r).toEqual({ prioridade: [], outros: [] })
  })

  it('TRD em par raro: só quem tem a marca; em par comum, todos com TRD', () => {
    const raro = executoresInternos('TRD', [todas, prep], ETAPAS, caps, FUNCOES, { parRaro: true })
    expect(raro.outros).toEqual([todas])
    const comum = executoresInternos('TRD', [todas, prep], ETAPAS, caps, FUNCOES, { parRaro: false })
    expect(comum.outros.map((p) => p.nome)).toEqual(['Coordenadora', 'Preparadora'])
  })

  it('PR JUR: prioridade > 0 primeiro (maior antes, depois nome); prioridade 0 em outros', () => {
    const a = pessoa({ nome: 'Bruno' })
    const b = pessoa({ nome: 'Alice' })
    const c = pessoa({ nome: 'Carla' })
    const d = pessoa({ nome: 'Diego' })
    const l = [
      cap(a, 'PR JUR', { prioridade: 1 }),
      cap(b, 'PR JUR', { prioridade: 1 }),
      cap(c, 'PR JUR', { prioridade: 2 }),
      cap(d, 'PR JUR'),
    ]
    const r = executoresInternos('PR JUR', [a, b, c, d], ETAPAS, l, FUNCOES)
    expect(r.prioridade.map((p) => p.nome)).toEqual(['Carla', 'Alice', 'Bruno'])
    expect(r.outros.map((p) => p.nome)).toEqual(['Diego'])
  })

  it('capacidade desativada não conta; pessoa sem login e sem perfil aparece', () => {
    const semLogin = pessoa({ nome: 'Sem login', perfil: null, userId: null })
    const desativada = pessoa({ nome: 'Desmarcada' })
    const l = [cap(semLogin, 'REV'), cap(desativada, 'REV', { ativo: false })]
    const r = executoresInternos('REV', [semLogin, desativada], ETAPAS, l, FUNCOES)
    expect(r.outros).toEqual([semLogin])
  })

  it('administrativo nunca aparece, mesmo com capacidade gravada', () => {
    expect(podeFazer(adm, etapa('REV'), [cap(adm, 'REV')], FUNCOES)).toBe(false)
  })

  it('etapa desconhecida ou desativada não tem executores', () => {
    expect(executoresInternos('XYZ', [todas], ETAPAS, caps, FUNCOES)).toEqual({ prioridade: [], outros: [] })
    const inativa = ETAPAS.map((e) => (e.codigo === 'REV' ? { ...e, ativo: false } : e))
    expect(executoresInternos('REV', [todas], inativa, caps, FUNCOES).outros).toEqual([])
  })
})

describe('etapasPorCapacidade', () => {
  it('só as etapas por capacidade, na ordem padrão', () => {
    const embaralhadas = [...ETAPAS].reverse()
    const cods = etapasPorCapacidade(embaralhadas).map((e) => e.codigo)
    expect(cods[0]).toBe('TRN')
    expect(cods.at(-1)).toBe('CERT')
    expect(cods).toHaveLength(13)
    for (const fora of ['ASS', 'RF', 'APOST', 'CDT']) expect(cods).not.toContain(fora)
  })
})

describe('normalizarCapacidades', () => {
  const tr = FUNCOES.find((f) => f.nome === 'Tradutor/Revisor')!
  it('remove RF e ASS, par raro fora de TRD e repetidas', () => {
    const r = normalizarCapacidades(
      [
        { etapaCod: 'RF', prioridade: 0, parRaro: false },
        { etapaCod: 'ASS', prioridade: 0, parRaro: false },
        { etapaCod: 'REV', prioridade: 0, parRaro: true },
        { etapaCod: 'TRD', prioridade: 1, parRaro: true },
        { etapaCod: 'REV', prioridade: 3, parRaro: false },
        { etapaCod: 'FIN', prioridade: -2, parRaro: false },
      ],
      ETAPAS,
      tr,
    )
    expect(r).toEqual([
      { etapaCod: 'REV', prioridade: 0, parRaro: false },
      { etapaCod: 'TRD', prioridade: 1, parRaro: true },
      { etapaCod: 'FIN', prioridade: 0, parRaro: false },
    ])
  })

  it('função administrativa fica sem etapas', () => {
    const com = FUNCOES.find((f) => f.nome === 'Comercial')!
    expect(normalizarCapacidades([{ etapaCod: 'REV', prioridade: 0, parRaro: false }], ETAPAS, com)).toEqual([])
  })
})

describe('validarPessoaInterna', () => {
  const existentes = [
    { id: 'a', num: '12', nome: 'Fulano' },
    { id: 'b', num: '30', nome: 'Externo antigo' },
  ]
  const base = { num: '', nome: 'Nova', funcao: 'Tradutor/Revisor' }

  it('nome em branco ou só espaços', () => {
    expect(validarPessoaInterna({ ...base, nome: '' }, existentes, FUNCOES)).toEqual(['Informe o nome'])
    expect(validarPessoaInterna({ ...base, nome: '   ' }, existentes, FUNCOES)).toEqual(['Informe o nome'])
  })

  it('nº com letras', () => {
    expect(validarPessoaInterna({ ...base, num: '12a' }, existentes, FUNCOES)).toEqual(['O nº deve ter só números'])
  })

  it('nº repetido compara o valor numérico, inclusive de externos e inativos', () => {
    expect(validarPessoaInterna({ ...base, num: '012' }, existentes, FUNCOES)).toEqual(['O nº 012 já é de Fulano'])
    expect(validarPessoaInterna({ ...base, num: '30' }, existentes, FUNCOES)).toEqual([
      'O nº 30 já é de Externo antigo',
    ])
    expect(validarPessoaInterna({ ...base, num: '13' }, existentes, FUNCOES)).toEqual([])
  })

  it('editar a própria pessoa sem mudar o nº não acusa repetição', () => {
    expect(validarPessoaInterna({ ...base, id: 'a', num: '12' }, existentes, FUNCOES)).toEqual([])
  })

  it('função inexistente ou desativada', () => {
    expect(validarPessoaInterna({ ...base, funcao: 'Astronauta' }, existentes, FUNCOES)).toEqual([
      'Escolha uma função da lista',
    ])
    expect(validarPessoaInterna({ ...base, funcao: 'Função antiga' }, existentes, FUNCOES)).toEqual([
      'A função Função antiga está desativada',
    ])
    expect(
      validarPessoaInterna({ ...base, funcao: 'Função antiga', funcaoAnterior: 'Função antiga' }, existentes, FUNCOES),
    ).toEqual([])
  })
})

describe('checarCoordenacao', () => {
  const eu = pessoa({ perfil: 'coordenacao', funcao: 'Coordenação' })
  const outra = pessoa({ perfil: 'coordenacao', funcao: 'Coordenação' })
  const exec = pessoa({})

  it('não deixa desativar a si mesma nem trocar o próprio perfil', () => {
    const todas = [eu, outra, exec]
    expect(checarCoordenacao(eu.id, eu, { perfil: 'coordenacao', ativo: false }, todas)).toBe(MSG_PROPRIA_COORDENACAO)
    expect(checarCoordenacao(eu.id, eu, { perfil: 'executor', ativo: true }, todas)).toBe(MSG_PROPRIA_COORDENACAO)
    expect(checarCoordenacao(eu.id, eu, { perfil: 'coordenacao', ativo: true }, todas)).toBeNull()
  })

  it('não deixa desativar a última coordenação com login', () => {
    const semLogin = pessoa({ perfil: 'coordenacao', userId: null })
    expect(checarCoordenacao(exec.id, outra, { perfil: 'coordenacao', ativo: false }, [outra, semLogin, exec])).toBe(
      MSG_ULTIMA_COORDENACAO,
    )
  })

  it('desativar uma coordenação quando há outra é permitido', () => {
    expect(checarCoordenacao(eu.id, outra, { perfil: 'coordenacao', ativo: false }, [eu, outra, exec])).toBeNull()
  })

  it('pessoa nova ou que não era coordenação não é afetada', () => {
    expect(checarCoordenacao(eu.id, null, { perfil: 'executor', ativo: true }, [eu])).toBeNull()
    expect(checarCoordenacao(eu.id, exec, { perfil: null, ativo: false }, [eu, exec])).toBeNull()
  })
})
