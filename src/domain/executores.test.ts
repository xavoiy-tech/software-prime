import { describe, expect, it } from 'vitest'
import type { Capacidade, Funcao, PessoaEquipe, TipoEtapa } from './equipe'
import {
  type ConsultaExecutores,
  type DadosExecutores,
  type ExternoExecutor,
  externosDoPar,
  type IdiomaRaro,
  listaExecutores,
  mesmaPessoaTrdRev,
  msgSemFornecedor,
  parEhRaro,
  rotuloExecutor,
  textoPar,
} from './executores'
import type { CategoriaExterno, Par } from './externos'

// Dados fictícios (nenhum nome da equipe real).

const FUNCOES: Funcao[] = [
  { nome: 'Comercial', administrativa: true, consultor: true, ativo: true },
  { nome: 'Financeiro', administrativa: true, consultor: false, ativo: true },
  { nome: 'Tradutor/Revisor', administrativa: false, consultor: false, ativo: true },
]

const SIGLAS: [string, TipoEtapa['regraExecutor']][] = [
  ['PR JUR', 'capacidade'],
  ['TRD', 'capacidade'],
  ['REV', 'capacidade'],
  ['ASS', 'juramentado_do_par'],
  ['RF', 'qualquer_executor'],
  ['APOST', 'qualquer_executor'],
  ['CDT', 'qualquer_executor'],
]
const TIPOS: TipoEtapa[] = SIGLAS.map(([codigo, regraExecutor], i) => ({
  codigo,
  nome: codigo,
  ordemPadrao: i + 1,
  cor: '#000000',
  regraExecutor,
  ativo: true,
}))

const IDIOMAS: IdiomaRaro[] = [
  { codigo: 'pt', nome: 'Português', raroJuramentada: false, raroSimples: false },
  { codigo: 'en', nome: 'Inglês', raroJuramentada: false, raroSimples: false },
  { codigo: 'es', nome: 'Espanhol', raroJuramentada: false, raroSimples: false },
  { codigo: 'it', nome: 'Italiano', raroJuramentada: true, raroSimples: false },
  { codigo: 'de', nome: 'Alemão', raroJuramentada: true, raroSimples: true },
]

const PT_EN: Par = { origem: 'pt', destino: 'en' }
const EN_PT: Par = { origem: 'en', destino: 'pt' }
const PT_IT: Par = { origem: 'pt', destino: 'it' }
const PT_DE: Par = { origem: 'pt', destino: 'de' }
const PT_ZZ: Par = { origem: 'pt', destino: 'zz' }

let seq = 0
function interno(dados: Partial<PessoaEquipe> = {}): PessoaEquipe {
  seq += 1
  return {
    id: `i${seq}`,
    num: null,
    nome: `Interno ${String(seq).padStart(3, '0')}`,
    tipo: 'INT',
    funcao: 'Tradutor/Revisor',
    perfil: 'executor',
    ativo: true,
    userId: `u${seq}`,
    ...dados,
  }
}
function externo(dados: Partial<ExternoExecutor> = {}): ExternoExecutor {
  seq += 1
  return {
    id: `e${seq}`,
    num: null,
    nome: `Externo ${String(seq).padStart(3, '0')}`,
    tipo: 'EXT',
    funcao: 'Tradutor externo',
    perfil: null,
    ativo: true,
    userId: null,
    categorias: ['simples'] as CategoriaExterno[],
    pares: [PT_EN],
    variante: null,
    ...dados,
  }
}
function cap(pessoaId: string, etapaCod: string, extra: Partial<Capacidade> = {}): Capacidade {
  return { pessoaId, etapaCod, prioridade: 0, parRaro: false, ativo: true, ...extra }
}

function consulta(dados: Partial<ConsultaExecutores>): ConsultaExecutores {
  return { etapaCod: 'TRD', par: null, juramentada: false, externoNoProcesso: false, atualId: null, ...dados }
}
function base(pessoas: DadosExecutores['pessoas'], capacidades: Capacidade[] = []): DadosExecutores {
  return { pessoas, tiposEtapa: TIPOS, capacidades, funcoes: FUNCOES, idiomas: IDIOMAS }
}
const ids = (lista: ReturnType<typeof listaExecutores>, tipo: string) =>
  lista.grupos.find((g) => g.tipo === tipo)?.pessoas.map((p) => p.id) ?? []
const tipos = (lista: ReturnType<typeof listaExecutores>) => lista.grupos.map((g) => g.tipo)

describe('parEhRaro', () => {
  it('par de idiomas comuns não é raro', () => {
    expect(parEhRaro(PT_EN, false, IDIOMAS)).toBe(false)
  })
  it('destino raro conta, e origem rara também', () => {
    expect(parEhRaro(PT_DE, false, IDIOMAS)).toBe(true)
    expect(parEhRaro({ origem: 'de', destino: 'pt' }, false, IDIOMAS)).toBe(true)
  })
  it('a marca depende do serviço: italiano raro só na juramentada', () => {
    expect(parEhRaro(PT_IT, true, IDIOMAS)).toBe(true)
    expect(parEhRaro(PT_IT, false, IDIOMAS)).toBe(false)
  })
  it('idioma fora da lista conta como raro; sem par não é raro', () => {
    expect(parEhRaro(PT_ZZ, false, IDIOMAS)).toBe(true)
    expect(parEhRaro(null, true, IDIOMAS)).toBe(false)
  })
})

describe('rótulos', () => {
  it('"nº – nome", sem nº e com variante', () => {
    expect(rotuloExecutor(interno({ num: '12', nome: 'Ana' }))).toBe('12 – Ana')
    expect(rotuloExecutor(interno({ num: null, nome: 'Bia' }))).toBe('Bia')
    expect(rotuloExecutor(externo({ num: '7', nome: 'Caio', variante: 'Portugal' }))).toBe('7 – Caio (Portugal)')
    expect(rotuloExecutor(externo({ num: null, nome: 'Dani', variante: null }))).toBe('Dani')
  })
  it('texto do par e mensagem sem fornecedor', () => {
    expect(textoPar(EN_PT, IDIOMAS)).toBe('Inglês → Português')
    expect(textoPar({ origem: 'pt', destino: 'zz' }, IDIOMAS)).toBe('Português → ZZ')
    expect(msgSemFornecedor(PT_DE, IDIOMAS)).toBe('Nenhum fornecedor cadastrado para Português → Alemão')
  })
  it('externosDoPar respeita o sentido', () => {
    const a = externo({ pares: [PT_EN] })
    const b = externo({ pares: [EN_PT] })
    expect(externosDoPar([a, b], PT_EN)).toEqual([a])
  })
})

describe('internos', () => {
  it('PR JUR: prioridade primeiro (maior antes) e "Outros" depois', () => {
    const a = interno({ nome: 'Ana' })
    const b = interno({ nome: 'Bia' })
    const c = interno({ nome: 'Cris' })
    const d = interno({ nome: 'Duda' })
    const caps = [
      cap(a.id, 'PR JUR'),
      cap(b.id, 'PR JUR', { prioridade: 1 }),
      cap(c.id, 'PR JUR', { prioridade: 2 }),
      cap(d.id, 'PR JUR'),
    ]
    const r = listaExecutores(consulta({ etapaCod: 'PR JUR' }), base([a, b, c, d], caps))
    expect(tipos(r)).toEqual(['prioridade', 'outros'])
    expect(r.grupos[0].rotulo).toBe('Prioridade')
    expect(ids(r, 'prioridade')).toEqual([c.id, b.id])
    expect(ids(r, 'outros')).toEqual([a.id, d.id])
  })

  it('sem prioridade vira um grupo só "Internos"', () => {
    const a = interno()
    const r = listaExecutores(consulta({ etapaCod: 'PR JUR' }), base([a], [cap(a.id, 'PR JUR')]))
    expect(r.grupos).toHaveLength(1)
    expect(r.grupos[0]).toMatchObject({ tipo: 'internos', rotulo: 'Internos' })
  })

  it('administrativo, inativo e sem capacidade nunca aparecem', () => {
    const ok = interno()
    const comercial = interno({ funcao: 'Comercial', perfil: 'comercial' })
    const financeiro = interno({ funcao: 'Financeiro', perfil: 'financeiro' })
    const inativo = interno({ ativo: false })
    const semCap = interno()
    const caps = [ok, comercial, financeiro, inativo].map((p) => cap(p.id, 'PR JUR'))
    const r = listaExecutores(
      consulta({ etapaCod: 'PR JUR' }),
      base([ok, comercial, financeiro, inativo, semCap], caps),
    )
    expect(ids(r, 'internos')).toEqual([ok.id])
  })

  it('capacidade desativada é ignorada', () => {
    const a = interno()
    const r = listaExecutores(consulta({ etapaCod: 'PR JUR' }), base([a], [cap(a.id, 'PR JUR', { ativo: false })]))
    expect(r.grupos).toEqual([])
  })

  it('RF, APOST e CDT: qualquer interno da execução', () => {
    const a = interno()
    const b = interno()
    const comercial = interno({ funcao: 'Comercial', perfil: 'comercial' })
    const ext = externo()
    for (const etapaCod of ['RF', 'APOST', 'CDT']) {
      const r = listaExecutores(consulta({ etapaCod }), base([a, b, comercial, ext]))
      expect(ids(r, 'internos').sort()).toEqual([a.id, b.id].sort())
    }
  })

  it('etapa inexistente ou desativada: lista vazia, mas o "Atual" continua', () => {
    const a = interno()
    const caps = [cap(a.id, 'PR JUR')]
    expect(listaExecutores(consulta({ etapaCod: 'XXX' }), base([a], caps)).grupos).toEqual([])
    const dados = { ...base([a], caps), tiposEtapa: TIPOS.map((t) => ({ ...t, ativo: false })) }
    const r = listaExecutores(consulta({ etapaCod: 'PR JUR', atualId: a.id }), dados)
    expect(tipos(r)).toEqual(['atual'])
  })
})

describe('ASS', () => {
  const jur = (dados: Partial<ExternoExecutor> = {}) => externo({ categorias: ['juramentada'], ...dados })

  it('com par: só juramentados daquele par e sentido', () => {
    const a = jur({ pares: [PT_EN] })
    const b = jur({ pares: [EN_PT] })
    const c = jur({ pares: [PT_IT] })
    const r = listaExecutores(consulta({ etapaCod: 'ASS', par: PT_EN }), base([a, b, c]))
    expect(ids(r, 'ass_outros')).toEqual([a.id])
  })

  it('sem par: todos os juramentados; externo só simples ou intérprete fica fora', () => {
    const a = jur({ pares: [PT_EN] })
    const b = jur({ pares: [PT_IT] })
    const simples = externo({ categorias: ['simples'] })
    const interprete = externo({ categorias: ['interpretacao'] })
    const r = listaExecutores(consulta({ etapaCod: 'ASS' }), base([a, b, simples, interprete]))
    expect(ids(r, 'ass_outros')).toEqual([a.id, b.id])
  })

  it('interno nunca aparece, mesmo com tudo marcado', () => {
    const a = interno()
    const caps = TIPOS.map((t) => cap(a.id, t.codigo, { prioridade: 1 }))
    const r = listaExecutores(consulta({ etapaCod: 'ASS' }), base([a], caps))
    expect(r.grupos).toEqual([])
  })

  it('"Mais comuns": prioridade 2 antes da 1, empate por nº, sem nº por último', () => {
    const p1 = jur({ num: '5' })
    const p2 = jur({ num: '9' })
    const p2b = jur({ num: '3' })
    const semNum = jur({ num: null })
    const caps = [
      cap(p1.id, 'ASS', { prioridade: 1 }),
      cap(p2.id, 'ASS', { prioridade: 2 }),
      cap(p2b.id, 'ASS', { prioridade: 2 }),
      cap(semNum.id, 'ASS', { prioridade: 2 }),
    ]
    const r = listaExecutores(consulta({ etapaCod: 'ASS' }), base([p1, p2, p2b, semNum], caps))
    expect(ids(r, 'ass_mais_comuns')).toEqual([p2b.id, p2.id, semNum.id, p1.id])
  })

  it('"Outros juramentados" por nº (numérico, sem nº por último) e sem repetir os mais comuns', () => {
    const comum = jur({ num: '1' })
    const n10 = jur({ num: '10' })
    const n2 = jur({ num: '2' })
    const semNum = jur({ num: null })
    const r = listaExecutores(
      consulta({ etapaCod: 'ASS' }),
      base([comum, n10, n2, semNum], [cap(comum.id, 'ASS', { prioridade: 1 })]),
    )
    expect(tipos(r)).toEqual(['ass_mais_comuns', 'ass_outros'])
    expect(r.grupos[0].rotulo).toBe('Mais comuns')
    expect(r.grupos[1].rotulo).toBe('Outros juramentados')
    expect(ids(r, 'ass_mais_comuns')).toEqual([comum.id])
    expect(ids(r, 'ass_outros')).toEqual([n2.id, n10.id, semNum.id])
  })

  it('externo desativado fica fora', () => {
    const a = jur({ ativo: false })
    const r = listaExecutores(consulta({ etapaCod: 'ASS' }), base([a], [cap(a.id, 'ASS', { prioridade: 1 })]))
    expect(r.grupos).toEqual([])
  })
})

describe('TRD com par', () => {
  it('par comum: internos com TRD e externos do par em grupos separados; outro par fora', () => {
    const int = interno()
    const semTrd = interno()
    const e1 = externo({ num: '2', pares: [PT_EN] })
    const e2 = externo({ num: '1', pares: [PT_EN, PT_IT] })
    const outro = externo({ pares: [PT_IT] })
    const sentidoOposto = externo({ pares: [EN_PT] })
    const r = listaExecutores(
      consulta({ par: PT_EN }),
      base([int, semTrd, e1, e2, outro, sentidoOposto], [cap(int.id, 'TRD')]),
    )
    expect(tipos(r)).toEqual(['internos', 'trd_externos_par'])
    expect(r.grupos[1].rotulo).toBe('Tradução externa · Português → Inglês')
    expect(ids(r, 'internos')).toEqual([int.id])
    expect(ids(r, 'trd_externos_par')).toEqual([e2.id, e1.id])
    expect(r.semFornecedorDoPar).toBe(false)
  })

  it('par raro: interno sem par_raro fica fora, com par_raro entra; externos do par entram', () => {
    const comum = interno()
    const raro = interno()
    const ext = externo({ pares: [PT_DE] })
    const caps = [cap(comum.id, 'TRD'), cap(raro.id, 'TRD', { parRaro: true })]
    const r = listaExecutores(consulta({ par: PT_DE }), base([comum, raro, ext], caps))
    expect(ids(r, 'internos')).toEqual([raro.id])
    expect(ids(r, 'trd_externos_par')).toEqual([ext.id])
  })

  it('idioma fora da lista conta como raro', () => {
    const comum = interno()
    const r = listaExecutores(consulta({ par: PT_ZZ }), base([comum], [cap(comum.id, 'TRD')]))
    expect(r.grupos).toEqual([])
    expect(r.semFornecedorDoPar).toBe(true)
  })

  it('origem rara com destino comum também é par raro', () => {
    const comum = interno()
    const r = listaExecutores(consulta({ par: { origem: 'de', destino: 'pt' } }), base([comum], [cap(comum.id, 'TRD')]))
    expect(ids(r, 'internos')).toEqual([])
  })

  it('juramentada rara: só externos juramentados do par', () => {
    const jur = externo({ categorias: ['juramentada'], pares: [PT_IT] })
    const simples = externo({ categorias: ['simples'], pares: [PT_IT] })
    const r = listaExecutores(consulta({ par: PT_IT, juramentada: true }), base([jur, simples]))
    expect(ids(r, 'trd_externos_par')).toEqual([jur.id])
  })

  it('simples rara: qualquer externo do par', () => {
    const jur = externo({ categorias: ['juramentada'], pares: [PT_DE] })
    const simples = externo({ categorias: ['simples'], pares: [PT_DE] })
    const r = listaExecutores(consulta({ par: PT_DE, juramentada: false }), base([jur, simples]))
    expect(ids(r, 'trd_externos_par').sort()).toEqual([jur.id, simples.id].sort())
  })

  it('juramentada em par comum: qualquer externo do par (sem exigir categoria)', () => {
    const simples = externo({ categorias: ['simples'], pares: [PT_EN] })
    const r = listaExecutores(consulta({ par: PT_EN, juramentada: true }), base([simples]))
    expect(ids(r, 'trd_externos_par')).toEqual([simples.id])
  })

  it('sem fornecedor no par: sinalizador ligado e nenhum grupo externo', () => {
    const outro = externo({ pares: [PT_EN] })
    const r = listaExecutores(consulta({ par: PT_DE }), base([outro]))
    expect(r.semFornecedorDoPar).toBe(true)
    expect(r.grupos).toEqual([])
  })

  it('externo desativado fora; só aparece em "Atual"', () => {
    const e = externo({ ativo: false })
    const r = listaExecutores(consulta({ par: PT_EN, atualId: e.id }), base([e]))
    expect(tipos(r)).toEqual(['atual'])
    expect(r.semFornecedorDoPar).toBe(true)
  })
})

describe('TRD sem par', () => {
  it('sem externo no processo: nenhum externo', () => {
    const e = externo()
    const int = interno()
    const r = listaExecutores(consulta({ externoNoProcesso: false }), base([e, int], [cap(int.id, 'TRD')]))
    expect(tipos(r)).toEqual(['internos'])
    expect(r.semFornecedorDoPar).toBe(false)
  })

  it('com externo no processo: "mais comuns" (marca TRD) e "outros" por nome; intérprete-só fora', () => {
    const comum2 = externo({ num: '8', nome: 'Zeca' })
    const comum1 = externo({ num: '4', nome: 'Yara' })
    const outroB = externo({ nome: 'Bruno' })
    const outroA = externo({ nome: 'Alice', categorias: ['simples', 'interpretacao'] })
    const interprete = externo({ nome: 'Carla', categorias: ['interpretacao'] })
    const desativado = externo({ nome: 'Dino', ativo: false })
    const caps = [
      cap(comum2.id, 'TRD', { prioridade: 2 }),
      cap(comum1.id, 'TRD', { prioridade: 1 }),
      cap(desativado.id, 'TRD', { prioridade: 3 }),
    ]
    const r = listaExecutores(
      consulta({ externoNoProcesso: true }),
      base([comum2, comum1, outroB, outroA, interprete, desativado], caps),
    )
    expect(tipos(r)).toEqual(['trd_externos_mais_comuns', 'trd_externos_outros'])
    expect(r.grupos[0].rotulo).toBe('Tradução externa · mais comuns')
    expect(r.grupos[1].rotulo).toBe('Tradução externa · outros')
    expect(ids(r, 'trd_externos_mais_comuns')).toEqual([comum2.id, comum1.id])
    expect(ids(r, 'trd_externos_outros')).toEqual([outroA.id, outroB.id])
  })
})

describe('"Atual", duplicados e nomes', () => {
  it('atual desativado, administrativo ou de outro par aparece em "Atual" no fim', () => {
    const int = interno()
    const adm = interno({ funcao: 'Comercial', perfil: 'comercial' })
    const inativo = interno({ ativo: false })
    const deOutroPar = externo({ pares: [PT_IT] })
    const caps = [cap(int.id, 'TRD'), cap(adm.id, 'TRD'), cap(inativo.id, 'TRD')]
    for (const quem of [adm, inativo, deOutroPar]) {
      const r = listaExecutores(consulta({ par: PT_EN, atualId: quem.id }), base([int, adm, inativo, deOutroPar], caps))
      expect(r.grupos.at(-1)).toMatchObject({ tipo: 'atual', rotulo: 'Atual' })
      expect(ids(r, 'atual')).toEqual([quem.id])
      expect(r.atualDesconhecido).toBeNull()
    }
  })

  it('atual que já está na lista não repete', () => {
    const int = interno()
    const r = listaExecutores(consulta({ atualId: int.id }), base([int], [cap(int.id, 'TRD')]))
    expect(tipos(r)).toEqual(['internos'])
  })

  it('ID inexistente vai em atualDesconhecido', () => {
    const r = listaExecutores(consulta({ atualId: 'nao-existe' }), base([]))
    expect(r.grupos).toEqual([])
    expect(r.atualDesconhecido).toBe('nao-existe')
  })

  it('ninguém aparece em dois grupos', () => {
    const e = externo({ pares: [PT_EN] })
    const r = listaExecutores(consulta({ par: PT_EN }), base([e, e]))
    const todos = r.grupos.flatMap((g) => g.pessoas.map((p) => p.id))
    expect(todos).toEqual([e.id])
  })

  it('a lista não depende de nome: mesmo nome em outra pessoa não muda nada', () => {
    const a = interno({ nome: 'Igual' })
    const b = interno({ nome: 'Igual' })
    const r = listaExecutores(consulta({ etapaCod: 'PR JUR' }), base([a, b], [cap(b.id, 'PR JUR')]))
    expect(ids(r, 'internos')).toEqual([b.id])
  })
})

describe('mesmaPessoaTrdRev', () => {
  it('mesmo ID na tradução e na revisão', () => {
    expect(
      mesmaPessoaTrdRev([
        { etapaCod: 'TRD', executorId: 'a' },
        { etapaCod: 'REV', executorId: 'a' },
      ]),
    ).toEqual(['a'])
  })
  it('IDs diferentes: sem aviso', () => {
    expect(
      mesmaPessoaTrdRev([
        { etapaCod: 'TRD', executorId: 'a' },
        { etapaCod: 'REV', executorId: 'b' },
      ]),
    ).toEqual([])
  })
  it('etapa sem executor é ignorada', () => {
    expect(
      mesmaPessoaTrdRev([
        { etapaCod: 'TRD', executorId: null },
        { etapaCod: 'REV', executorId: null },
      ]),
    ).toEqual([])
  })
  it('cada parte conta: vários trechos, sem repetir o ID', () => {
    expect(
      mesmaPessoaTrdRev([
        { etapaCod: 'TRD', executorId: 'a' },
        { etapaCod: 'TRD', executorId: 'b' },
        { etapaCod: 'TRD', executorId: 'a' },
        { etapaCod: 'REV', executorId: 'b' },
        { etapaCod: 'REV', executorId: 'a' },
      ]),
    ).toEqual(['a', 'b'])
  })
  it('só TRD ou só REV, e outras etapas, não geram aviso', () => {
    expect(mesmaPessoaTrdRev([{ etapaCod: 'TRD', executorId: 'a' }])).toEqual([])
    expect(mesmaPessoaTrdRev([{ etapaCod: 'REV', executorId: 'a' }])).toEqual([])
    expect(
      mesmaPessoaTrdRev([
        { etapaCod: 'PR JUR', executorId: 'a' },
        { etapaCod: 'REV', executorId: 'a' },
      ]),
    ).toEqual([])
  })
})
