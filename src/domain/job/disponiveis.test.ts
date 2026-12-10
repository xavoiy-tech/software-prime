import { describe, expect, it } from 'vitest'
import type { EtapaDaFila, ItemDaFila, JobParaFila, ParteDaFila } from '../fila'
import { blocosParaRegistrar, itensParaRegistrar, novosDisponiveis, servicosDisponiveis } from './disponiveis'
import { type JobDaResposta, jobsDasMinhasTarefas, type RespostaMinhasTarefas } from './minhasTarefas'

const ANA = 'ana'
const BRUNA = 'bruna'
const CAIO = 'caio'

const parte = (id: string, executorId: string | null, o: Partial<ParteDaFila> = {}): ParteDaFila => ({
  id,
  executorId,
  executorExterno: false,
  iniciada: false,
  pausada: false,
  concluida: false,
  numero: 1,
  arquivoIds: [],
  parcialNumero: null,
  prazo: null,
  hora: null,
  palavras: null,
  priorizadaEm: null,
  iniciadaEm: null,
  concluidaEm: null,
  palavrasContadas: null,
  ...o,
})

const etapa = (
  id: string,
  etapaCod: string,
  ordem: number,
  partes: ParteDaFila[],
  o: Partial<EtapaDaFila> = {},
): EtapaDaFila => ({
  id,
  etapaCod,
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem,
  revisaoParalela: false,
  partes,
  revisorFinaliza: false,
  rodada: 1,
  correcao: false,
  contaEmTarefas: false,
  mostraImagens: false,
  palavrasPadrao: null,
  ...o,
})

const arquivos = (n: number): ItemDaFila['arquivos'] =>
  Array.from({ length: n }, (_, k) => ({ id: `a${k + 1}`, nome: `${k + 1}.docx`, paginas: 0, palavras: null }))

const job = (etapas: EtapaDaFila[], nArquivos = 0, o: Partial<JobParaFila> = {}): JobParaFila => ({
  id: 'j1',
  etapas,
  itens: [{ id: 'i1', arquivos: arquivos(nArquivos), parciais: [], imagens: null }],
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  prazo: null,
  prazoHora: null,
  ...o,
})

const feita = { iniciada: true, concluida: true }

/** "pessoa etapa documento" de cada item. */
const resumo = (j: JobParaFila) =>
  servicosDisponiveis(j).map((s) => [s.executorId, s.etapaCod, s.documento].filter(Boolean).join(' '))

const novos = (antes: JobParaFila, depois: JobParaFila, quemAgiu: string | null = null) =>
  novosDisponiveis(servicosDisponiveis(antes), servicosDisponiveis(depois), quemAgiu).map((s) =>
    [s.executorId, s.etapaCod, s.documento].filter(Boolean).join(' '),
  )

const traducaoERevisao = (trd: Partial<ParteDaFila> = {}) =>
  job([etapa('t', 'TRD', 1, [parte('pt', ANA, trd)]), etapa('r', 'REV', 2, [parte('pr', BRUNA)])])

/** Duas traduções por documento e duas revisões por documento. */
const porDocumento = (trd01: Partial<ParteDaFila> = {}, trd02: Partial<ParteDaFila> = {}) =>
  job(
    [
      etapa('t', 'TRD', 1, [
        parte('t1', ANA, { arquivoIds: ['a1'], ...trd01 }),
        parte('t2', CAIO, { numero: 2, arquivoIds: ['a2'], ...trd02 }),
      ]),
      etapa('r', 'REV', 2, [
        parte('r1', BRUNA, { arquivoIds: ['a1'] }),
        parte('r2', BRUNA, { numero: 2, arquivoIds: ['a2'] }),
      ]),
    ],
    2,
  )

describe('o que está disponível', () => {
  it('tradução concluída libera a revisão; sem conclusão não', () => {
    expect(resumo(traducaoERevisao())).toEqual(['ana TRD'])
    expect(resumo(traducaoERevisao(feita))).toEqual(['bruna REV'])
    expect(novos(traducaoERevisao(), traducaoERevisao(feita), ANA)).toEqual(['bruna REV'])
    expect(novos(traducaoERevisao(), traducaoERevisao({ iniciada: true }))).toEqual([])
  })

  it('por documento: a tradução do 01 libera só a revisão do 01', () => {
    expect(novos(porDocumento(), porDocumento(feita), ANA)).toEqual(['bruna REV 01'])
  })

  it('revisão com uma parte de vários documentos espera todas as traduções', () => {
    const revisaoInteira = (trd01: Partial<ParteDaFila>, trd02: Partial<ParteDaFila>) => {
      const j = porDocumento(trd01, trd02)
      return { ...j, etapas: [j.etapas[0], etapa('r', 'REV', 2, [parte('r1', BRUNA, { arquivoIds: ['a1', 'a2'] })])] }
    }
    expect(resumo(revisaoInteira(feita, {}))).toEqual(['caio TRD 02'])
    expect(resumo(revisaoInteira(feita, feita))).toEqual(['bruna REV'])
  })

  it('parcial: a PC1 libera a PC1', () => {
    const parciais = (trd1: Partial<ParteDaFila>) =>
      job(
        [
          etapa('t', 'TRD', 1, [
            parte('t1', ANA, { parcialNumero: 1, arquivoIds: ['a1'], ...trd1 }),
            parte('t2', CAIO, { numero: 2, parcialNumero: 2, arquivoIds: ['a1'] }),
          ]),
          etapa('r', 'REV', 2, [
            parte('r1', BRUNA, { parcialNumero: 1, arquivoIds: ['a1'] }),
            parte('r2', BRUNA, { numero: 2, parcialNumero: 2, arquivoIds: ['a1'] }),
          ]),
        ],
        1,
      )
    expect(novos(parciais({}), parciais(feita), ANA)).toEqual(['bruna REV PC1'])
  })

  it('duas traduções concluídas ao mesmo tempo liberam a revisão', () => {
    const duas = (a: Partial<ParteDaFila>, b: Partial<ParteDaFila>) =>
      job([
        etapa('t', 'TRD', 1, [parte('t1', ANA, a), parte('t2', CAIO, { numero: 2, ...b })]),
        etapa('r', 'REV', 2, [parte('r1', BRUNA)]),
      ])
    expect(novos(duas({}, feita), duas(feita, feita), ANA)).toEqual(['bruna REV'])
  })

  it('numera os documentos conforme a divisão', () => {
    const inteira = (n: number) => job([etapa('t', 'TRD', 1, [parte('t1', ANA)])], n)
    expect(resumo(inteira(0))).toEqual(['ana TRD'])
    expect(resumo(inteira(1))).toEqual(['ana TRD'])
    expect(resumo(inteira(2))).toEqual(['ana TRD 01', 'ana TRD 02'])
  })

  it('segue a ordem das etapas e dos documentos, mesmo com prioridade no último', () => {
    const j = porDocumento({}, { priorizadaEm: '2026-12-08T12:00:00Z' })
    expect(resumo(j)).toEqual(['ana TRD 01', 'caio TRD 02'])
  })
})

describe('o que é novo', () => {
  it('alocação e troca de executor avisam quem recebeu o serviço', () => {
    const com = (executorId: string | null) => job([etapa('t', 'TRD', 1, [parte('t1', executorId)])])
    expect(novos(com(null), com(ANA))).toEqual(['ana TRD'])
    expect(novos(com(ANA), com(CAIO))).toEqual(['caio TRD'])
    expect(novos(com(ANA), com(ANA))).toEqual([])
  })

  it('dividir um por arquivo não avisa de novo', () => {
    const antes = job([etapa('t', 'TRD', 1, [parte('t1', ANA)])], 2)
    const depois = job(
      [
        etapa('t', 'TRD', 1, [
          parte('t1', ANA, { arquivoIds: ['a1'], iniciada: true }),
          parte('t9', ANA, { numero: 2, arquivoIds: ['a2'] }),
        ]),
      ],
      2,
    )
    expect(novos(antes, depois)).toEqual([])
  })

  it('começar a etapa inteira de vários arquivos não muda o que está disponível', () => {
    const j = (o: Partial<ParteDaFila>) => job([etapa('t', 'TRD', 1, [parte('t1', ANA, o)])], 2)
    expect(novos(j({}), j({ iniciada: true }))).toEqual([])
    expect(novos(j({ iniciada: true }), j({ iniciada: true, pausada: true }))).toEqual([])
  })

  it('revisão inteira já começada, que a lista mostra aguardando, só avisa quando a tradução toda termina', () => {
    const j = (trd01: Partial<ParteDaFila>, trd02: Partial<ParteDaFila>, rev: Partial<ParteDaFila>) => {
      const base = porDocumento(trd01, trd02)
      return { ...base, etapas: [base.etapas[0], etapa('r', 'REV', 2, [parte('r1', BRUNA, rev)])] }
    }
    for (const rev of [{ iniciada: true }, { iniciada: true, pausada: true }]) {
      expect(novos(j({}, {}, rev), j(feita, {}, rev), ANA)).toEqual([])
      expect(novos(j(feita, {}, rev), j(feita, feita, rev), CAIO)).toEqual(['bruna REV 01', 'bruna REV 02'])
    }
  })

  it('saída do stand by avisa tudo, inclusive o iniciado e o pausado', () => {
    const etapas = [
      etapa('t', 'TRD', 1, [
        parte('t1', ANA, { iniciada: true }),
        parte('t2', CAIO, { numero: 2, iniciada: true, pausada: true }),
      ]),
    ]
    const parado = job(etapas, 0, { emStandBy: true })
    expect(resumo(parado)).toEqual([])
    expect(novos(parado, job(etapas))).toEqual(['ana TRD', 'caio TRD'])
  })

  it('desmarcar a conclusão faz a parte reaberta voltar como nova', () => {
    expect(novos(traducaoERevisao(feita), traducaoERevisao())).toEqual(['ana TRD'])
  })

  it('deixa de fora quem fez a ação', () => {
    expect(novos(traducaoERevisao(), traducaoERevisao(feita), BRUNA)).toEqual([])
  })
})

describe('o que não gera aviso', () => {
  it('a finalização que o próprio revisor faz', () => {
    const j = (revisorFinaliza: boolean) =>
      job([
        etapa('t', 'TRD', 1, [parte('t1', ANA, feita)]),
        etapa('r', 'REV', 2, [parte('r1', BRUNA, feita)], { revisorFinaliza }),
        etapa('f', 'FIN', 3, [parte('f1', BRUNA)]),
      ])
    expect(resumo(j(true))).toEqual([])
    expect(resumo(j(false))).toEqual(['bruna FIN'])
  })

  it('revisão em paralelo ainda esperando a tradução', () => {
    const j = job([
      etapa('t', 'TRD', 1, [parte('t1', ANA)]),
      etapa('r', 'REV', 2, [parte('r1', BRUNA)], { revisaoParalela: true }),
    ])
    expect(resumo(j)).toEqual(['ana TRD'])
  })

  it('job liberado ou cancelado, etapa removida e parte sem executor', () => {
    const etapas = [etapa('t', 'TRD', 1, [parte('t1', ANA)])]
    expect(resumo(job(etapas, 0, { liberado: true }))).toEqual([])
    expect(resumo(job(etapas, 0, { cancelado: true }))).toEqual([])
    expect(resumo(job([{ ...etapas[0], removida: true }]))).toEqual([])
    expect(resumo(job([etapa('t', 'TRD', 1, [parte('t1', null)])]))).toEqual([])
  })

  it('não altera a entrada', () => {
    const j = job([etapa('t', 'TRD', 1, [parte('t1', ANA, { iniciada: true, pausada: true })])], 2)
    const copia = structuredClone(j)
    servicosDisponiveis(j)
    expect(j).toEqual(copia)
  })
})

describe('itens para registrar', () => {
  it('manda só a parte e o documento, sem repetir', () => {
    const lista = servicosDisponiveis(job([etapa('t', 'TRD', 1, [parte('t1', ANA)])], 2))
    expect(itensParaRegistrar([...lista, ...lista])).toEqual([
      { parte_id: 't1', documento: '01' },
      { parte_id: 't1', documento: '02' },
    ])
    expect(itensParaRegistrar([])).toEqual([])
  })
})

describe('blocos para registrar', () => {
  const numeros = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(3, '0'))
  const servicos = (docs: string[], executorId: string) =>
    docs.map((documento) => ({
      chave: `${executorId}|e|${documento}`,
      executorId,
      etapaId: 'e',
      etapaCod: 'TRD',
      parteId: `p-${executorId}`,
      documento,
    }))

  it('lista vazia não chama o banco', () => {
    expect(blocosParaRegistrar([])).toEqual([])
  })

  it('até 200 itens vão em uma chamada só', () => {
    expect(blocosParaRegistrar(servicos(numeros(200), 'ana')).map((b) => b.length)).toEqual([200])
  })

  it('mais de 200 documentos se dividem em blocos de até 200, sem perder nenhum', () => {
    const blocos = blocosParaRegistrar([...servicos(numeros(250), 'ana'), ...servicos(numeros(30), 'bruna')])
    expect(blocos.map((b) => b.length)).toEqual([200, 80])
    expect(blocos.flat()).toHaveLength(280)
  })

  it('o mesmo executor fica junto no mesmo bloco', () => {
    const misturado = [
      ...servicos(['01', '02'], 'bruna'),
      ...servicos(['01', '02'], 'ana'),
      ...servicos(['03'], 'bruna'),
    ]
    const blocos = blocosParaRegistrar(misturado, 3)
    expect(blocos.map((b) => b.length)).toEqual([3, 2])
    // Ana (2) + o primeiro de Bruna no primeiro bloco; Bruna não é dividida além do necessário.
    expect(blocos[0].map((i) => i.documento)).toEqual(['01', '02', '01'])
  })
})

// ---------------------------------------------------------------------------
// R6 da T-124: o aviso "disponível para você" continua com o job cortado que o executor recebe (parte B): das partes
// dos outros só vêm as marcas e um apelido ('outro-1'...). Este teste falha se o corte tirar o que o aviso precisa.

describe('com o job no formato cortado (T-124 R6)', () => {
  type ParteCortada = JobDaResposta['partes'][number]

  const dela = (id: string, etapaId: string, numero: number, o: Partial<ParteCortada> = {}): ParteCortada => ({
    id,
    etapa_id: etapaId,
    numero,
    parcial_id: null,
    executor_id: ANA,
    prazo: null,
    prazo_hora: null,
    palavras: null,
    palavras_contadas: null,
    documentos: null,
    priorizada_em: null,
    iniciada_em: null,
    pausada: false,
    concluida_em: null,
    concluida_por: null,
    atualizado_em: '2026-12-01T12:00:00Z',
    ...o,
  })
  /** Parte de outra pessoa como o banco entrega: sem prazo, palavras, prioridade nem datas, só as marcas. */
  const dos_outros = (
    id: string,
    etapaId: string,
    numero: number,
    apelido: string | null,
    o: { iniciada?: boolean; pausada?: boolean; concluida?: boolean } = {},
  ): ParteCortada => ({
    id,
    etapa_id: etapaId,
    numero,
    parcial_id: null,
    executor_id: apelido,
    pausada: o.pausada ?? false,
    iniciada: o.iniciada ?? false,
    concluida: o.concluida ?? false,
  })
  const etapaCortada = (id: string, cod: string, ordem: number) => ({
    id,
    job_id: 'j1',
    item_id: 'i1',
    destino_id: 'd1',
    etapa_cod: cod,
    cadeia: 1,
    ordem,
    revisao_paralela: false,
    revisor_finaliza: false,
    com_erros: false,
    rodada: 1,
    origem: 'gerada' as const,
    correcao_de_id: null,
    removida_em: null,
    desfeita_em: null,
  })
  const tipo = (codigo: string) => ({
    codigo,
    nome: codigo,
    cor: '#000000',
    exige_palavras: false,
    preparacao: false,
    recebe_palavras: false,
    conta_como_tarefa: false,
    mostra_imagens: false,
    replica_parcial: true,
  })
  const arquivo = (id: string, ordem: number, dela: boolean) => ({
    id,
    ordem,
    nome: dela ? `${id}.docx` : null,
    paginas: dela ? 2 : null,
    imagens: null,
    palavras: dela ? 100 : null,
    palavras_word: null,
    duracao_seg: null,
    selecao_paginas: null,
  })

  /** Ana traduz o Doc. 01, o 'outro-2' traduz o Doc. 02; o 'outro-1' revisa os dois, um por documento. */
  const cortado = (
    trd: { ana: Partial<ParteCortada>; outro2?: { concluida?: boolean } },
    o: Partial<JobDaResposta> = {},
  ): RespostaMinhasTarefas => ({
    pessoa_id: ANA,
    jobs: [
      {
        id: 'j1',
        numero: 1234,
        orcamento_numero: 567,
        orcamento_numero_legado: null,
        cliente_nome: 'Cliente Exemplo',
        aprovado_em: '2026-12-01T12:00:00Z',
        prazo_tipo: 'fatal',
        prazo: '2026-12-20',
        prazo_hora: '18:00:00',
        previa: false,
        documento_final_recebido_em: null,
        obs: null,
        liberado_em: null,
        cancelado_em: null,
        aprovacao_desfeita_em: null,
        em_standby: false,
        motivo_standby: null,
        atualizado_em: '2026-12-01T12:00:00Z',
        itens: [
          {
            id: 'i1',
            ordem: 0,
            servico: 'simples',
            idioma_origem: 'pt',
            destinos: [{ id: 'd1', ordem: 0, idioma_destino: 'en' }],
            palavras: null,
            formatacao: 'texto_corrido',
            imagens: null,
            paginas: null,
            entrega: null,
            legenda: false,
            legendagem: null,
            legenda_antes: false,
            mesmo_arquivo_anterior: false,
            dupla_grupo: null,
            dupla_etapa: null,
            arquivos: [arquivo('a1', 0, true), arquivo('a2', 1, false)],
          },
        ],
        etapas: [etapaCortada('t', 'TRD', 1), etapaCortada('r', 'REV', 2)],
        partes: [
          dela('t1', 't', 1, trd.ana),
          dos_outros('t2', 't', 2, 'outro-2', trd.outro2),
          dos_outros('r1', 'r', 1, 'outro-1'),
          dos_outros('r2', 'r', 2, 'outro-1'),
        ],
        parte_arquivos: [
          { parte_id: 't1', arquivo_id: 'a1' },
          { parte_id: 't2', arquivo_id: 'a2' },
          { parte_id: 'r1', arquivo_id: 'a1' },
          { parte_id: 'r2', arquivo_id: 'a2' },
        ],
        parte_arquivo_palavras: [],
        parciais: [],
        ...o,
      },
    ],
    pessoas: [{ id: ANA, nome: 'Ana', tipo: 'INT' }],
    tipos_etapa: [tipo('TRD'), tipo('REV')],
  })
  const fila = (r: RespostaMinhasTarefas) => jobsDasMinhasTarefas(r)[0]
  const concluiu = { iniciada_em: '2026-12-02T10:00:00Z', concluida_em: '2026-12-02T12:00:00Z' }

  it('a tradução do Doc. 01 concluída libera a revisão do Doc. 01 do outro-1, e só ela', () => {
    const antes = fila(cortado({ ana: { iniciada_em: '2026-12-02T10:00:00Z' } }))
    const depois = fila(cortado({ ana: concluiu }))
    expect(resumo(antes)).toEqual(['ana TRD 01', 'outro-2 TRD 02'])
    expect(novos(antes, depois, ANA)).toEqual(['outro-1 REV 01'])
  })

  it('o que vai para o banco é a parte do revisor, mesmo sem saber quem ele é', () => {
    const antes = servicosDisponiveis(fila(cortado({ ana: { iniciada_em: '2026-12-02T10:00:00Z' } })))
    const depois = servicosDisponiveis(fila(cortado({ ana: concluiu })))
    expect(blocosParaRegistrar(novosDisponiveis(antes, depois, ANA))).toEqual([[{ parte_id: 'r1', documento: '01' }]])
  })

  it('a revisão do Doc. 02 só libera quando a tradução dele (de outro) termina', () => {
    const depois = fila(cortado({ ana: concluiu, outro2: { concluida: true } }))
    expect(resumo(depois)).toEqual(['outro-1 REV 01', 'outro-1 REV 02'])
  })

  it('dá o mesmo resultado que o job inteiro que o banco entregava antes', () => {
    const inteiro = (ana: Partial<ParteDaFila>) =>
      job(
        [
          etapa('t', 'TRD', 1, [
            parte('t1', ANA, { arquivoIds: ['a1'], ...ana }),
            parte('t2', 'outro-2', { numero: 2, arquivoIds: ['a2'] }),
          ]),
          etapa('r', 'REV', 2, [
            parte('r1', 'outro-1', { arquivoIds: ['a1'] }),
            parte('r2', 'outro-1', { numero: 2, arquivoIds: ['a2'] }),
          ]),
        ],
        2,
      )
    expect(resumo(fila(cortado({ ana: concluiu })))).toEqual(resumo(inteiro(feita)))
    expect(resumo(fila(cortado({ ana: { iniciada_em: '2026-12-02T10:00:00Z' } })))).toEqual(
      resumo(inteiro({ iniciada: true })),
    )
  })

  it('job em stand by não libera nada', () => {
    const parado = fila(cortado({ ana: concluiu }, { em_standby: true, motivo_standby: 'cliente' }))
    expect(resumo(parado)).toEqual([])
  })
})
