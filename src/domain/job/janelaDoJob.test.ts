import { describe, expect, it } from 'vitest'
import type { PessoaEquipe, TipoEtapa } from '../equipe'
import { listaExecutores } from '../executores'
import type { EtapaDaFila, JobParaFila, ParteDaFila } from '../fila'
import { abasDoJob, consultaDoExecutor, estadoInicial, linhasDaAlocacao, mudancasDaAlocacao } from './alocacao'
import {
  dadosDosExecutores,
  type EntradaDaAlocacao,
  jobDaAlocacao,
  listaDaParte,
  ordemPadraoDe,
  situacaoDaLeitura,
} from './janelaDoJob'

function parte(id: string, extra: Partial<ParteDaFila> = {}): ParteDaFila {
  return {
    id,
    numero: 1,
    executorId: null,
    executorExterno: false,
    iniciada: false,
    pausada: false,
    concluida: false,
    arquivoIds: [],
    parcialNumero: null,
    prazo: null,
    hora: null,
    palavras: null,
    priorizadaEm: null,
    iniciadaEm: null,
    concluidaEm: null,
    palavrasContadas: null,
    ...extra,
  }
}

function etapa(id: string, etapaCod: string, ordem: number, extra: Partial<EtapaDaFila> = {}): EtapaDaFila {
  return {
    id,
    etapaCod,
    itemId: 'i1',
    destinoId: 'd1',
    cadeia: 1,
    ordem,
    revisaoParalela: false,
    removida: false,
    partes: [parte(`${id}-p`)],
    revisorFinaliza: false,
    rodada: 1,
    correcao: false,
    contaEmTarefas: false,
    mostraImagens: false,
    palavrasPadrao: null,
    ...extra,
  }
}

function fila(etapas: EtapaDaFila[], extra: Partial<JobParaFila> = {}): JobParaFila {
  return {
    id: 'j1',
    prazo: null,
    prazoHora: null,
    liberado: false,
    cancelado: false,
    emStandBy: false,
    motivoStandBy: null,
    prontoMarcado: false,
    etapas,
    itens: [
      { id: 'i1', arquivos: [{ id: 'a1', nome: 'carta.pdf', palavras: 100, paginas: 1 }], parciais: [], imagens: null },
      { id: 'i2', arquivos: [], parciais: [], imagens: null },
    ],
    ...extra,
  }
}

function versoesDe(etapas: EtapaDaFila[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const e of etapas) {
    m.set(e.id, `v-${e.id}`)
    for (const p of e.partes) m.set(p.id, `v-${p.id}`)
  }
  return m
}

function entrada(etapas: EtapaDaFila[], extra: Partial<EntradaDaAlocacao> = {}): EntradaDaAlocacao {
  return {
    fila: fila(etapas),
    versoes: versoesDe(etapas),
    exigemPalavras: new Set(['PR']),
    arquivosContados: new Map(),
    itens: [
      {
        id: 'i1',
        servico: 'juramentada',
        idiomaOrigem: 'pt',
        destinos: [
          { id: 'd2', ordem: 2, idioma: 'es', fornecedorId: null },
          { id: 'd1', ordem: 1, idioma: 'en', fornecedorId: 'f1' },
        ],
      },
      {
        id: 'i2',
        servico: 'simples',
        idiomaOrigem: 'en',
        destinos: [{ id: 'd3', ordem: 1, idioma: 'pt', fornecedorId: null }],
      },
    ],
    blocos: [
      { id: 'i1', titulo: '1. Tradução Juramentada', idiomas: 'Português → Inglês, Português → Espanhol' },
      { id: 'i2', titulo: '2. Tradução Simples', idiomas: '' },
    ],
    ...extra,
  }
}

describe('jobDaAlocacao', () => {
  it('leva a versão lida de cada etapa e parte, e as marcas do tipo de etapa', () => {
    const etapas = [
      etapa('pr', 'PR', 1, { destinoId: null, partes: [parte('pr-p', { concluida: true, palavrasContadas: 900 })] }),
      etapa('trd', 'TRD', 2),
    ]
    const j = jobDaAlocacao(entrada(etapas, { arquivosContados: new Map([['pr-p', 2]]) }))
    expect(j.etapas.map((e) => [e.id, e.atualizadoEm, e.exigePalavras])).toEqual([
      ['pr', 'v-pr', true],
      ['trd', 'v-trd', false],
    ])
    expect(j.etapas[0].partes[0]).toMatchObject({ atualizadoEm: 'v-pr-p', arquivosContados: 2, palavrasContadas: 900 })
    expect(j.etapas[1].partes[0].arquivosContados).toBe(0)
    // A contagem da preparação concluída aparece na linha.
    expect(linhasDaAlocacao(estadoInicial(j))[0].contagemTexto).toBe('900 palavras · 2 arq.')
  })

  it('parcial da parte, marca replica_parcial e palavras por arquivo chegam à janela (T-71)', () => {
    const intervalo = { arquivoId: 'a1', paginaDe: 1, paginaAte: 69 }
    const etapas = [
      etapa('trd', 'TRD', 1, {
        replicaParcial: true,
        partes: [parte('t1', { arquivoIds: ['a1'], parcialNumero: 1, parcialId: 'pc1', parcial: intervalo })],
      }),
      etapa('ass', 'ASS', 2, { replicaParcial: false }),
      etapa('fin', 'FIN', 3),
    ]
    const palavras = new Map([['t1', new Map([['a1', 450]])]])
    const j = jobDaAlocacao(entrada(etapas, { palavrasPorParte: palavras }))
    expect(j.etapas.map((e) => e.replicaParcial)).toEqual([true, false, false])
    expect(j.etapas[0].partes[0]).toMatchObject({ parcialNumero: 1, parcialId: 'pc1', parcial: intervalo })
    expect(j.etapas[0].partes[0].palavrasPorArquivo?.get('a1')).toBe(450)
    expect(j.etapas[1].partes[0]).toMatchObject({ parcialId: null, parcial: null })
    expect(j.etapas[1].partes[0].palavrasPorArquivo).toBeUndefined()
  })

  it('marca "tem histórico" com as mesmas condições do banco; stand by não grava histórico na parte', () => {
    const etapas = [
      etapa('trd', 'TRD', 1, {
        partes: [
          parte('livre'),
          parte('iniciada', { iniciada: true }),
          parte('concluida', { concluida: true }),
          parte('contada', { palavrasContadas: 0 }),
          parte('por-arquivo'),
          parte('desmarcada'),
          parte('prazo'),
        ],
      }),
    ]
    const j = jobDaAlocacao(
      entrada(etapas, {
        arquivosContados: new Map([
          ['por-arquivo', 1],
          ['livre', 0],
        ]),
        // Evento de trabalho (concluída e desmarcada) e prazo da parte registrado.
        partesComHistorico: new Set(['desmarcada', 'prazo']),
      }),
    )
    expect(j.etapas[0].partes.map((p) => [p.id, p.temHistorico])).toEqual([
      ['livre', false],
      ['iniciada', true],
      ['concluida', true],
      ['contada', true],
      ['por-arquivo', true],
      ['desmarcada', true],
      ['prazo', true],
    ])
    // Sem a lista (resumo antigo), só o que vem da própria parte.
    expect(jobDaAlocacao(entrada(etapas)).etapas[0].partes.map((p) => p.temHistorico)).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
      false,
    ])
  })

  it('itens: rótulo da aba, juramentada, destinos na ordem e arquivos da fila', () => {
    const j = jobDaAlocacao(entrada([etapa('trd', 'TRD', 1), etapa('t2', 'TRD', 2, { itemId: 'i2', destinoId: 'd3' })]))
    expect(j.itens[0]).toMatchObject({
      rotulo: '1. Tradução Juramentada · Português → Inglês, Português → Espanhol',
      juramentada: true,
      idiomaOrigem: 'pt',
      destinos: [
        { id: 'd1', idioma: 'en', fornecedorId: 'f1' },
        { id: 'd2', idioma: 'es', fornecedorId: null },
      ],
    })
    expect(j.itens[0].arquivos.map((a) => a.id)).toEqual(['a1'])
    expect(j.itens[1]).toMatchObject({ rotulo: '2. Tradução Simples', juramentada: false, arquivos: [] })
    expect(abasDoJob(j.etapas, j.itens).map((a) => a.rotulo)).toEqual([
      '1. Tradução Juramentada · Português → Inglês, Português → Espanhol',
      '2. Tradução Simples',
      'Todos',
    ])
  })

  it('o fornecedor cotado do destino chega à consulta da lista de executores', () => {
    const j = jobDaAlocacao(entrada([etapa('trd', 'TRD', 1)]))
    const c = consultaDoExecutor(j.etapas[0], j.itens[0], new Map(), null)
    expect(c).toMatchObject({ par: { origem: 'pt', destino: 'en' }, juramentada: true, externoNoProcesso: true })
  })

  it('situação do job e removidas passam como estão; nada muda ao abrir', () => {
    const etapas = [etapa('trd', 'TRD', 1), etapa('rev', 'REV', 2, { removida: true })]
    const e = entrada(etapas, { fila: { ...fila(etapas), liberado: true, emStandBy: true, motivoStandBy: 'cliente' } })
    const j = jobDaAlocacao(e)
    expect(j).toMatchObject({ liberado: true, cancelado: false, emStandBy: true, motivoStandBy: 'cliente' })
    expect(j.etapas[1].removida).toBe(true)
    const inicial = estadoInicial(j)
    expect(mudancasDaAlocacao(inicial, inicial)).toEqual({
      etapas: [],
      partes: [],
      divisoes: { parciais: [], etapas: [] },
    })
  })

  it('versão faltando é erro (a tela não manda gravação sem versão)', () => {
    const etapas = [etapa('trd', 'TRD', 1)]
    expect(() => jobDaAlocacao(entrada(etapas, { versoes: new Map() }))).toThrow()
  })

  it('USD ou valor zero não mudam nada: a entrada não tem dinheiro', () => {
    const etapas = [etapa('trd', 'TRD', 1)]
    expect(jobDaAlocacao(entrada(etapas))).toEqual(jobDaAlocacao(entrada(etapas)))
  })
})

describe('ordemPadraoDe', () => {
  it('usa a ordem do tipo; desconhecido vai para o fim', () => {
    const ordem = ordemPadraoDe([
      { codigo: 'TRD', ordemPadrao: 20 },
      { codigo: 'REV', ordemPadrao: 30 },
    ])
    expect(ordem('REV')).toBe(30)
    expect(ordem('XYZ')).toBeGreaterThan(ordem('REV'))
  })
})

describe('dadosDosExecutores', () => {
  const pessoa = (id: string, tipo: 'INT' | 'EXT', extra: Partial<PessoaEquipe> = {}): PessoaEquipe => ({
    id,
    num: null,
    nome: id,
    tipo,
    funcao: null,
    perfil: null,
    ativo: true,
    userId: null,
    ...extra,
  })
  const tipos: TipoEtapa[] = [
    { codigo: 'TRD', nome: 'Tradução', ordemPadrao: 20, cor: '', regraExecutor: 'capacidade', ativo: true },
    { codigo: 'ASS', nome: 'Assinatura', ordemPadrao: 50, cor: '', regraExecutor: 'juramentado_do_par', ativo: true },
  ]
  const idiomas = [
    { codigo: 'pt', nome: 'Português', raroJuramentada: false, raroSimples: false },
    { codigo: 'en', nome: 'Inglês', raroJuramentada: false, raroSimples: false },
  ]

  it('externo ganha categorias e pares; externo sem dados de fornecedor fica fora dos grupos de externos', () => {
    const dados = dadosDosExecutores({
      pessoas: [pessoa('int', 'INT'), pessoa('jur', 'EXT'), pessoa('sem', 'EXT')],
      externos: [{ id: 'jur', categorias: ['juramentada'], pares: [{ origem: 'pt', destino: 'en' }], variante: null }],
      tiposEtapa: tipos,
      capacidades: [{ pessoaId: 'int', etapaCod: 'TRD', prioridade: 0, parRaro: false, ativo: true }],
      funcoes: [],
      idiomas,
    })
    const ass = listaExecutores(
      {
        etapaCod: 'ASS',
        par: { origem: 'pt', destino: 'en' },
        juramentada: true,
        externoNoProcesso: false,
        atualId: null,
      },
      dados,
    )
    expect(ass.grupos.flatMap((g) => g.pessoas.map((p) => p.id))).toEqual(['jur'])
    const trd = listaExecutores(
      {
        etapaCod: 'TRD',
        par: { origem: 'pt', destino: 'en' },
        juramentada: false,
        externoNoProcesso: false,
        atualId: 'sem',
      },
      dados,
    )
    expect(trd.grupos.map((g) => [g.tipo, g.pessoas.map((p) => p.id)])).toEqual([
      ['internos', ['int']],
      ['trd_externos_par', ['jur']],
      ['atual', ['sem']],
    ])
  })
})

describe('situacaoDaLeitura', () => {
  it('cópia guardada no navegador não monta a janela: espera a leitura desta abertura', () => {
    expect(situacaoDaLeitura({ dados: { id: 'j1' }, lidaNestaAbertura: false, erro: false, jaCarregado: false })).toBe(
      'carregando',
    )
    expect(situacaoDaLeitura({ dados: undefined, lidaNestaAbertura: false, erro: false, jaCarregado: false })).toBe(
      'carregando',
    )
    expect(situacaoDaLeitura({ dados: { id: 'j1' }, lidaNestaAbertura: true, erro: false, jaCarregado: false })).toBe(
      'pronta',
    )
  })

  it('job inexistente e falha da leitura (mesmo com cópia guardada)', () => {
    expect(situacaoDaLeitura({ dados: null, lidaNestaAbertura: true, erro: false, jaCarregado: false })).toBe(
      'nao_encontrado',
    )
    expect(situacaoDaLeitura({ dados: { id: 'j1' }, lidaNestaAbertura: true, erro: true, jaCarregado: false })).toBe(
      'erro',
    )
    expect(situacaoDaLeitura({ dados: undefined, lidaNestaAbertura: false, erro: true, jaCarregado: false })).toBe(
      'erro',
    )
  })

  it('releitura que falha com o job já carregado mantém o formulário (T-130)', () => {
    expect(situacaoDaLeitura({ dados: { id: 'j1' }, lidaNestaAbertura: true, erro: true, jaCarregado: true })).toBe(
      'pronta',
    )
  })

  it('sem o job carregado, a falha mostra a tela de erro (T-130)', () => {
    expect(situacaoDaLeitura({ dados: undefined, lidaNestaAbertura: true, erro: true, jaCarregado: false })).toBe(
      'erro',
    )
    expect(situacaoDaLeitura({ dados: null, lidaNestaAbertura: true, erro: true, jaCarregado: true })).toBe('erro')
  })

  it('job que deixou de existir continua "não encontrado", mesmo já carregado antes', () => {
    expect(situacaoDaLeitura({ dados: null, lidaNestaAbertura: true, erro: false, jaCarregado: true })).toBe(
      'nao_encontrado',
    )
  })
})

describe('listaDaParte', () => {
  const pessoa = (id: string, ativo = true): PessoaEquipe => ({
    id,
    num: null,
    nome: id,
    tipo: 'INT',
    funcao: null,
    perfil: null,
    ativo,
    userId: null,
  })
  const dados = dadosDosExecutores({
    pessoas: [pessoa('ana'), pessoa('bia'), pessoa('saiu', false), pessoa('rev')],
    externos: [],
    tiposEtapa: [
      { codigo: 'TRD', nome: 'Tradução', ordemPadrao: 20, cor: '', regraExecutor: 'capacidade', ativo: true },
      { codigo: 'FIN', nome: 'Finalização', ordemPadrao: 40, cor: '', regraExecutor: 'capacidade', ativo: true },
    ],
    capacidades: [
      { pessoaId: 'ana', etapaCod: 'TRD', prioridade: 0, parRaro: false, ativo: true },
      { pessoaId: 'bia', etapaCod: 'TRD', prioridade: 0, parRaro: false, ativo: true },
      { pessoaId: 'saiu', etapaCod: 'TRD', prioridade: 0, parRaro: false, ativo: true },
      { pessoaId: 'ana', etapaCod: 'FIN', prioridade: 0, parRaro: false, ativo: true },
    ],
    funcoes: [],
    idiomas: [],
  })
  const consulta = { etapaCod: 'TRD', par: null, juramentada: false, externoNoProcesso: false }
  const ids = (l: ReturnType<typeof listaDaParte>) => l.grupos.map((g) => [g.tipo, g.pessoas.map((p) => p.id)])

  it('desativado trocado na tela continua em "Atual" enquanto a janela está aberta', () => {
    expect(ids(listaDaParte(consulta, dados, ['saiu', 'saiu']))).toEqual([
      ['internos', ['ana', 'bia']],
      ['atual', ['saiu']],
    ])
    expect(ids(listaDaParte(consulta, dados, ['ana', 'saiu']))).toEqual([
      ['internos', ['ana', 'bia']],
      ['atual', ['saiu']],
    ])
  })

  it('quem já está na lista não repete; sem ninguém, igual à lista comum', () => {
    expect(ids(listaDaParte(consulta, dados, ['bia', 'ana']))).toEqual([['internos', ['ana', 'bia']]])
    expect(ids(listaDaParte(consulta, dados, [null, null]))).toEqual([['internos', ['ana', 'bia']]])
  })

  it('FIN travada pelo revisor mostra o revisor mesmo fora da lista da FIN', () => {
    const fin = { ...consulta, etapaCod: 'FIN' }
    expect(ids(listaDaParte(fin, dados, ['rev', 'ana']))).toEqual([
      ['internos', ['ana']],
      ['atual', ['rev']],
    ])
  })

  it('id fora do cadastro vira "atual desconhecido"', () => {
    expect(listaDaParte(consulta, dados, ['ana', 'sumiu']).atualDesconhecido).toBe('sumiu')
  })
})
