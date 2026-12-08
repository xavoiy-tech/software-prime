import { describe, expect, it } from 'vitest'
import { type EstadoDaAlocacao, estadoInicial, type JobDaAlocacao, type ParteDaAlocacao } from './alocacao'
import {
  type AcaoDeConclusao,
  acoesDeConclusao,
  avisoDeJaConcluidas,
  type ContextoDaConclusao,
  comMarca,
  conferirAntesDeEnviar,
  digitadoDasAcoes,
  type Marcas,
  marcasDepoisDaLeitura,
  type QuemConcluiu,
} from './conclusao'
import type { PalavrasDigitadas } from './meusServicos'

// Nenhum nome real.
const V = '2026-12-01T12:00:00Z'
const V2 = '2026-12-01T13:00:00Z'
const EU = 'coord'
const FORA = 'externo'
const OUTRA = 'coord-2'
const COLEGA = 'interno'

const parte = (o: Partial<ParteDaAlocacao> = {}): ParteDaAlocacao => ({
  id: 'p',
  numero: 1,
  atualizadoEm: V,
  executorId: FORA,
  executorExterno: true,
  iniciada: false,
  pausada: false,
  concluida: false,
  arquivoIds: [],
  parcialNumero: null,
  parcialId: null,
  parcial: null,
  prazo: null,
  hora: null,
  palavras: null,
  palavrasContadas: null,
  arquivosContados: 0,
  ...o,
})

/** Uma preparação (PR SIM) de um item com dois arquivos. */
const job = (o: Partial<ParteDaAlocacao> = {}): JobDaAlocacao => ({
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  etapas: [
    {
      id: 'pr',
      etapaCod: 'PR SIM',
      itemId: 'i1',
      destinoId: null,
      cadeia: 1,
      ordem: 1,
      revisaoParalela: false,
      atualizadoEm: V,
      revisorFinaliza: false,
      rodada: 1,
      correcao: false,
      exigePalavras: true,
      replicaParcial: false,
      partes: [parte(o)],
    },
  ],
  itens: [
    {
      id: 'i1',
      rotulo: 'Tradução',
      idiomaOrigem: 'en',
      juramentada: false,
      destinos: [{ id: 'd1', idioma: 'pt', fornecedorId: null }],
      arquivos: [
        { id: 'a1', nome: 'um.pdf', palavras: null, paginas: 1 },
        { id: 'a2', nome: 'dois.pdf', palavras: null, paginas: 1 },
      ],
    },
  ],
})

const feita = (a1: number, a2: number, o: Partial<ParteDaAlocacao> = {}) =>
  job({
    concluida: true,
    atualizadoEm: V2,
    palavrasContadas: a1 + a2,
    arquivosContados: 2,
    palavrasPorArquivo: new Map([
      ['a1', a1],
      ['a2', a2],
    ]),
    ...o,
  })

const contexto: ContextoDaConclusao = {
  perfil: 'coordenacao',
  pessoaId: EU,
  pessoas: new Map([
    [EU, { nome: 'Coordenadora Teste', tipo: 'INT' }],
    [OUTRA, { nome: 'Outra Coordenadora', tipo: 'INT' }],
    [FORA, { nome: 'Fornecedor Um', tipo: 'EXT' }],
    [COLEGA, { nome: 'Colega Teste', tipo: 'INT' }],
  ]),
  parado: false,
  concluidasEm: new Map(),
}

const quem = (por: string | null = OUTRA): QuemConcluiu => ({
  concluidasPor: new Map(por ? [['p', por]] : []),
  contexto,
})

const marcada: Marcas = new Map([['p', true]])
const DIGITADO: PalavrasDigitadas = { 'p:a1': '700', 'p:a2': '800' }

function pedidas(e: EstadoDaAlocacao, m: Marcas = marcada, d: PalavrasDigitadas = DIGITADO): AcaoDeConclusao[] {
  const r = acoesDeConclusao(e, e, m, d, contexto)
  if (!r.ok) throw new Error(r.erro)
  return r.valor
}

const aviso = (naTela: EstadoDaAlocacao, nova: JobDaAlocacao, a = pedidas(naTela), q = quem()) => {
  const r = conferirAntesDeEnviar(naTela, nova, a, q)
  return r.ok ? null : r.aviso
}

describe('marcas', () => {
  const aberto = estadoInicial(job())

  it('voltar à situação gravada esquece a marca', () => {
    const m = comMarca(new Map(), aberto, 'p', true)
    expect([...m]).toEqual([['p', true]])
    expect([...comMarca(m, aberto, 'p', false)]).toEqual([])
  })

  it('depois de reler, ficam só as que ainda pedem alguma coisa', () => {
    expect([...marcasDepoisDaLeitura(marcada, aberto)]).toEqual([['p', true]])
    expect([...marcasDepoisDaLeitura(marcada, estadoInicial(feita(1, 2)))]).toEqual([])
    expect([...marcasDepoisDaLeitura(new Map([['sumiu', true]]), aberto)]).toEqual([])
  })

  it('os números que iam ser gravados viram texto dos campos', () => {
    expect(digitadoDasAcoes(pedidas(aberto))).toEqual(DIGITADO)
  })
})

describe('antes de enviar', () => {
  const aberto = estadoInicial(job())

  it('nada mudou além da versão: segue com a versão nova', () => {
    const r = conferirAntesDeEnviar(aberto, job({ atualizadoEm: V2, prazo: '2026-12-10' }), pedidas(aberto), quem(null))
    expect(r.ok && r.acoes.map((a) => [a.acao, a.atualizadoEm, a.palavras])).toEqual([['concluir', V2, 1500]])
  })

  it('outra pessoa já concluiu com outro número: avisa quem, o gravado e o informado', () => {
    expect(aviso(aberto, feita(600, 600))).toBe(
      'PR SIM: já foi concluído por Outra Coordenadora, com 1.200 palavras. Você informou 1.500 palavras: o seu ' +
        'número continua no campo. Salve de novo para trocar o gravado, ou feche a janela para mantê-lo. ' +
        'As marcações de "concluído" não foram gravadas. Confira e salve de novo.',
    )
  })

  it('mesmo número: avisa sem falar em número perdido', () => {
    expect(aviso(aberto, feita(700, 800))).toBe(
      'PR SIM: já foi concluído por Outra Coordenadora, com 1.500 palavras. ' +
        'As marcações de "concluído" não foram gravadas. Confira e salve de novo.',
    )
  })

  it('o serviço passou a alguém da equipe: o número informado não pode mais ser gravado', () => {
    expect(aviso(aberto, feita(600, 600, { executorId: COLEGA }))).toContain(
      'Você informou 1.500 palavras, que não foram gravadas.',
    )
  })

  it('correção de palavras que outra pessoa já tinha alterado', () => {
    const naTela = estadoInicial(feita(100, 200))
    const a = pedidas(naTela, new Map(), DIGITADO)
    expect(a.map((x) => x.acao)).toEqual(['palavras'])
    expect(aviso(naTela, feita(300, 300), a)).toContain('PR SIM: outra pessoa alterou as palavras (agora 600).')
  })

  it('desmarcado por outra pessoa, executor trocado e etapa que sumiu', () => {
    const naTela = estadoInicial(feita(100, 200))
    const reabrir = pedidas(naTela, new Map([['p', false]]), {})
    expect(aviso(naTela, job(), reabrir)).toContain('PR SIM: já foi desmarcado por outra pessoa.')
    expect(aviso(aberto, job({ executorId: COLEGA }))).toContain('PR SIM: outra pessoa trocou o executor.')
    expect(aviso(aberto, { ...job(), etapas: [] })).toContain('outra pessoa mudou a divisão ou removeu a etapa.')
  })
})

describe('o banco ignorou o que já estava concluído', () => {
  const acoes = pedidas(estadoInicial(job()))

  it('tudo gravado: sem aviso', () => {
    expect(avisoDeJaConcluidas(acoes, 1, feita(700, 800), quem(EU))).toBeNull()
  })

  it('concluído por outra pessoa: avisa e diz que o resto foi gravado', () => {
    const texto = avisoDeJaConcluidas(acoes, 0, feita(600, 600), quem())
    expect(texto).toContain('PR SIM: já foi concluído por Outra Coordenadora, com 1.200 palavras.')
    expect(texto).toContain('Você informou 1.500 palavras')
    expect(texto).toContain('O restante foi gravado.')
  })

  it('sem saber quem: ainda assim avisa', () => {
    expect(avisoDeJaConcluidas(acoes, 0, feita(700, 800), quem(null))).toBe(
      'Um dos serviços já estava concluído. Confira antes de fechar. O restante foi gravado.',
    )
  })
})
