import { describe, expect, it } from 'vitest'
import { jobParaFila } from './leitura'
import {
  arquivosDaPessoaNoItem,
  chavesDeValor,
  entradasDasMinhasTarefas,
  itensDaPessoa,
  type JobDaResposta,
  jobsDasMinhasTarefas,
  palavrasPorParte,
  type RespostaMinhasTarefas,
  vazamentosParaExecutor,
} from './minhasTarefas'

// Resposta de exemplo no formato do Plano §6: PR JUR (3 arquivos, contada) → TRD (do executor) → REV (de outra
// pessoa) → FIN (externo), mais uma parcial.
const job = (x: Partial<JobDaResposta> = {}): JobDaResposta => ({
  id: 'job-1',
  numero: 1234,
  orcamento_numero: 987,
  orcamento_numero_legado: null,
  cliente_nome: 'Cliente Exemplo',
  aprovado_em: '2026-12-01T12:00:00Z',
  prazo_tipo: 'fatal',
  prazo: '2026-12-20',
  prazo_hora: '18:00:00',
  prazo_cliente: '2026-12-21',
  pedido_compra: null,
  previa: false,
  documento_final_recebido_em: null,
  obs: 'Usar o glossário do cliente',
  liberado_em: null,
  cancelado_em: null,
  aprovacao_desfeita_em: null,
  em_standby: false,
  motivo_standby: null,
  atualizado_em: '2026-12-01T12:00:00Z',
  itens: [
    {
      id: 'item-1',
      ordem: 0,
      servico: 'juramentada',
      idioma_origem: 'pt',
      destinos: [{ id: 'd1', ordem: 0, idioma_destino: 'en' }],
      palavras: 900,
      formatacao: 'imagens_simples',
      imagens: 3,
      paginas: 12,
      entrega: 'digital',
      legenda: false,
      legendagem: null,
      legenda_antes: false,
      mesmo_arquivo_anterior: false,
      dupla_grupo: null,
      dupla_etapa: null,
      arquivos: [
        {
          id: 'a2',
          ordem: 1,
          nome: 'b.pdf',
          paginas: 4,
          imagens: null,
          palavras: 200,
          palavras_word: null,
          duracao_seg: null,
          selecao_paginas: null,
        },
        {
          id: 'a1',
          ordem: 0,
          nome: 'a.pdf',
          paginas: 6,
          imagens: 1,
          palavras: null,
          palavras_word: 150,
          duracao_seg: null,
          selecao_paginas: '1-3',
        },
      ],
    },
  ],
  etapas: [
    {
      id: 'e1',
      job_id: 'job-1',
      item_id: 'item-1',
      destino_id: null,
      etapa_cod: 'PR JUR',
      cadeia: 1,
      ordem: 1,
      revisao_paralela: false,
      revisor_finaliza: false,
      com_erros: false,
      rodada: 1,
      origem: 'gerada',
      correcao_de_id: null,
      removida_em: null,
      desfeita_em: null,
    },
    {
      id: 'e2',
      job_id: 'job-1',
      item_id: 'item-1',
      destino_id: 'd1',
      etapa_cod: 'TRD',
      cadeia: 1,
      ordem: 2,
      revisao_paralela: false,
      revisor_finaliza: false,
      com_erros: false,
      rodada: 1,
      origem: 'gerada',
      correcao_de_id: null,
      removida_em: null,
      desfeita_em: null,
    },
    {
      id: 'e3',
      job_id: 'job-1',
      item_id: 'item-1',
      destino_id: 'd1',
      etapa_cod: 'FIN',
      cadeia: 1,
      ordem: 3,
      revisao_paralela: false,
      revisor_finaliza: false,
      com_erros: false,
      rodada: 1,
      origem: 'gerada',
      correcao_de_id: null,
      removida_em: null,
      desfeita_em: null,
    },
  ],
  partes: [
    parte('p1', 'e1', { executor_id: 'eu', concluida_em: '2026-12-02T10:00:00Z', palavras_contadas: 350 }),
    parte('p2', 'e2', { executor_id: 'eu', priorizada_em: '2026-12-03T10:00:00Z', prazo: '2026-12-10' }),
    parte('p3', 'e3', { executor_id: 'ext' }),
  ],
  parte_arquivos: [],
  parte_arquivo_palavras: [
    { parte_id: 'p1', arquivo_id: 'a1', palavras: 150 },
    { parte_id: 'p1', arquivo_id: 'a2', palavras: 200 },
    { parte_id: 'p1', arquivo_id: null, palavras: 5 },
  ],
  parciais: [],
  ...x,
})

function parte(id: string, etapaId: string, x: Partial<JobDaResposta['partes'][number]> = {}) {
  return {
    id,
    etapa_id: etapaId,
    numero: 1,
    parcial_id: null,
    executor_id: null,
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
    ...x,
  }
}

const tipo = (codigo: string, x = {}) => ({
  codigo,
  nome: codigo,
  cor: '#000000',
  exige_palavras: false,
  preparacao: false,
  recebe_palavras: false,
  conta_como_tarefa: false,
  mostra_imagens: false,
  replica_parcial: true,
  ...x,
})

const resposta = (jobs: JobDaResposta[] = [job()]): RespostaMinhasTarefas => ({
  pessoa_id: 'eu',
  jobs,
  pessoas: [
    { id: 'eu', nome: 'Eu', tipo: 'INT' },
    { id: 'ext', nome: 'Fornecedor', tipo: 'EXT' },
  ],
  tipos_etapa: [
    tipo('PR JUR', { exige_palavras: true, preparacao: true, conta_como_tarefa: true, mostra_imagens: true }),
    tipo('TRD', { recebe_palavras: true }),
    tipo('FIN', { recebe_palavras: true }),
  ],
})

const congelar = <T>(x: T): T => {
  if (x && typeof x === 'object') {
    for (const v of Object.values(x)) congelar(v)
    Object.freeze(x)
  }
  return x
}

describe('jobsDasMinhasTarefas', () => {
  it('dá o mesmo JobParaFila que jobParaFila com as mesmas linhas', () => {
    const r = resposta()
    const [j] = jobsDasMinhasTarefas(r)
    const direto = jobParaFila(entradasDasMinhasTarefas(r)[0])
    expect(j).toEqual(direto)
    expect(j.etapas.map((e) => e.etapaCod)).toEqual(['PR JUR', 'TRD', 'FIN'])
    expect(j.itens[0].arquivos.map((a) => a.id)).toEqual(['a1', 'a2'])
    expect(j.itens[0].arquivos[0]).toEqual({ id: 'a1', nome: 'a.pdf', palavras: 150, paginas: 3, paginasTotais: 6 })
    expect(j.prazoHora).toBe('18:00')
  })
  it('tipoDoExecutor vem de pessoas: externo → executorExterno', () => {
    const [j] = jobsDasMinhasTarefas(resposta())
    const fin = j.etapas.find((e) => e.etapaCod === 'FIN')
    expect(fin?.partes[0].executorExterno).toBe(true)
    expect(j.etapas[1].partes[0].executorExterno).toBe(false)
    expect(j.etapas[0].contaEmTarefas).toBe(true)
  })
  it('stand by e motivo do job', () => {
    const [j] = jobsDasMinhasTarefas(resposta([job({ em_standby: true, motivo_standby: 'Aguardando cliente' })]))
    expect(j.emStandBy).toBe(true)
    expect(j.motivoStandBy).toBe('Aguardando cliente')
  })
  it('jobs vazios → lista vazia', () => {
    expect(jobsDasMinhasTarefas(resposta([]))).toEqual([])
  })
  it('a entrada não é alterada', () => {
    const r = congelar(resposta())
    expect(() => jobsDasMinhasTarefas(r)).not.toThrow()
  })
})

describe('palavrasPorParte', () => {
  it('junta por parte e por arquivo, ignorando arquivo removido', () => {
    const m = palavrasPorParte(resposta())
    expect([...m.keys()]).toEqual(['p1'])
    expect(Object.fromEntries(m.get('p1') ?? [])).toEqual({ a1: 150, a2: 200 })
  })
  it('sem jobs → vazio', () => {
    expect(palavrasPorParte(resposta([])).size).toBe(0)
  })
})

describe('chavesDeValor', () => {
  it('a resposta de exemplo não tem chave de valor', () => {
    expect(chavesDeValor(resposta())).toEqual([])
  })
  it('acha chave de valor em qualquer nível', () => {
    expect(
      chavesDeValor({ jobs: [{ itens: [{ preco_unitario: 1, destinos: [{ fornecedor_id: 'x' }] }], moeda: 'USD' }] }),
    ).toEqual(['fornecedor_id', 'moeda', 'preco_unitario'])
    expect(chavesDeValor({ bv_valor: 1, bv: 2, obs_faturamento: 'x', orcamento_aprovado: {} })).toEqual([
      'bv',
      'bv_valor',
      'obs_faturamento',
      'orcamento_aprovado',
    ])
    expect(chavesDeValor({ obs: 'x', previa: true, documentos: 1, documento_final_recebido_em: null })).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// O job como o executor passa a recebê-lo (T-124): só a parte dele.

const UUID_DE_OUTRO = '11111111-2222-3333-4444-555555555555'

/** Parte de OUTRA pessoa no formato cortado: apelido, sem prazo, palavras, prioridade nem datas, só as marcas. */
const doOutro = (id: string, etapaId: string, apelido: string | null, marcas: Record<string, boolean> = {}) => ({
  id,
  etapa_id: etapaId,
  numero: 1,
  parcial_id: null,
  executor_id: apelido,
  pausada: false,
  ...marcas,
})

const arquivoCortado = (id: string, ordem: number) => ({
  id,
  ordem,
  nome: null,
  paginas: null,
  imagens: null,
  palavras: null,
  palavras_word: null,
  duracao_seg: null,
  selecao_paginas: null,
})

/** PR JUR e TRD do 'eu' no serviço item-1 (TRD seguida de FIN de outro), e item-2 só de outro (esqueleto). */
const cortado = (): JobDaResposta => {
  const { prazo_cliente: _a, pedido_compra: _b, ...base } = job()
  return {
    ...base,
    itens: [
      base.itens[0],
      {
        id: 'item-2',
        ordem: 1,
        servico: null,
        idioma_origem: null,
        destinos: [{ id: 'd2', ordem: 0, idioma_destino: null }],
        palavras: null,
        formatacao: null,
        imagens: null,
        paginas: null,
        entrega: null,
        legenda: null,
        legendagem: null,
        legenda_antes: false,
        mesmo_arquivo_anterior: false,
        dupla_grupo: null,
        dupla_etapa: null,
        arquivos: [arquivoCortado('x1', 0)],
      },
    ],
    etapas: [...base.etapas, { ...base.etapas[1], id: 'e4', item_id: 'item-2', destino_id: 'd2', ordem: 4 }],
    partes: [
      parte('p1', 'e1', { executor_id: 'eu', concluida_em: '2026-12-02T10:00:00Z' }),
      parte('p2', 'e2', { executor_id: 'eu' }),
      doOutro('p3', 'e3', 'outro-1', { iniciada: true, concluida: false }),
      doOutro('p4', 'e4', 'outro-2', { iniciada: false, concluida: true }),
    ],
  }
}

const respostaCortada = (j: JobDaResposta = cortado()): RespostaMinhasTarefas => ({
  ...resposta([j]),
  pessoas: [{ id: 'eu', nome: 'Eu', tipo: 'INT' }],
})

describe('o job cortado (T-124)', () => {
  it('as marcas valem no lugar das datas e as partes dos outros ficam sem prazo, palavras, prioridade e datas', () => {
    const [j] = jobsDasMinhasTarefas(respostaCortada())
    const p3 = j.etapas.find((e) => e.id === 'e3')?.partes[0]
    expect(p3).toMatchObject({
      executorId: 'outro-1',
      executorExterno: false,
      iniciada: true,
      pausada: false,
      concluida: false,
      prazo: null,
      hora: null,
      palavras: null,
      priorizadaEm: null,
      iniciadaEm: null,
      concluidaEm: null,
    })
    const p4 = j.etapas.find((e) => e.id === 'e4')?.partes[0]
    expect(p4).toMatchObject({ executorId: 'outro-2', iniciada: false, concluida: true })
    // As partes dele continuam com as datas.
    expect(j.etapas[0].partes[0].concluida).toBe(true)
    expect(j.etapas[0].partes[0].concluidaEm).toBe('2026-12-02T10:00:00Z')
  })

  it('o job inteiro e o cortado dão a mesma fila para a pessoa', () => {
    const inteiro = job({
      partes: [
        parte('p1', 'e1', { executor_id: 'eu', concluida_em: '2026-12-02T10:00:00Z' }),
        parte('p2', 'e2', { executor_id: 'eu' }),
        parte('p3', 'e3', { executor_id: 'ext', iniciada_em: '2026-12-02T09:00:00Z', prazo: '2026-12-09' }),
      ],
    })
    const cortadoIgual = {
      ...inteiro,
      partes: [inteiro.partes[0], inteiro.partes[1], doOutro('p3', 'e3', 'outro-1', { iniciada: true })],
    }
    const forma = (j: JobDaResposta) =>
      jobsDasMinhasTarefas(respostaCortada(j))[0].etapas.map((e) =>
        e.partes.map((p) => [p.iniciada, p.pausada, p.concluida]),
      )
    expect(forma(cortadoIgual)).toEqual(forma(inteiro))
  })

  it('serviço esqueleto e arquivo sem nome convertem sem erro', () => {
    const [j] = jobsDasMinhasTarefas(respostaCortada())
    expect(j.itens.map((i) => i.id)).toEqual(['item-1', 'item-2'])
    expect(j.itens[1].arquivos).toEqual([{ id: 'x1', nome: '', palavras: null, paginas: 0, paginasTotais: 0 }])
  })

  it('a resposta cortada não tem chave de valor', () => {
    expect(chavesDeValor(respostaCortada())).toEqual([])
  })
})

describe('arquivosDaPessoaNoItem (T-124 D4)', () => {
  it('sem parte no serviço: nada', () => {
    expect(arquivosDaPessoaNoItem(cortado(), 'item-2', 'eu')).toEqual({ temParte: false, todos: false, arquivoIds: [] })
    expect([...itensDaPessoa(cortado(), 'eu')]).toEqual(['item-1'])
  })

  it('etapa sem divisão: todos os arquivos do serviço, na ordem', () => {
    expect(arquivosDaPessoaNoItem(cortado(), 'item-1', 'eu')).toEqual({
      temParte: true,
      todos: true,
      arquivoIds: ['a1', 'a2'],
    })
  })

  it('dividida por arquivo: só os arquivos da parte dele', () => {
    const j = {
      ...cortado(),
      partes: [
        parte('p1', 'e1', { executor_id: 'eu', concluida_em: '2026-12-02T10:00:00Z' }),
        parte('p2', 'e2', { executor_id: 'eu' }),
        doOutro('p3', 'e3', 'outro-1'),
      ],
      parte_arquivos: [
        { parte_id: 'p1', arquivo_id: 'a2' },
        { parte_id: 'p2', arquivo_id: 'a2' },
        { parte_id: 'p3', arquivo_id: 'a1' },
      ],
    }
    expect(arquivosDaPessoaNoItem(j, 'item-1', 'eu')).toEqual({ temParte: true, todos: false, arquivoIds: ['a2'] })
  })

  it('parcial: o arquivo da parcial da parte; várias partes dele somam', () => {
    const j = {
      ...cortado(),
      partes: [
        parte('p1', 'e1', { executor_id: 'eu', parcial_id: 'pc1' }),
        parte('p2', 'e2', { executor_id: 'eu' }),
        doOutro('p3', 'e3', 'outro-1'),
      ],
      parte_arquivos: [{ parte_id: 'p2', arquivo_id: 'a1' }],
      parciais: [
        { id: 'pc1', job_id: 'job-1', item_id: 'item-1', arquivo_id: 'a2', numero: 1, pagina_de: 1, pagina_ate: 2 },
      ],
    }
    expect(arquivosDaPessoaNoItem(j, 'item-1', 'eu')).toMatchObject({ todos: true, arquivoIds: ['a1', 'a2'] })
  })

  it('etapa removida ou desfeita não conta, e parte já concluída conta', () => {
    const j = cortado()
    const semEtapas = { ...j, etapas: j.etapas.map((e) => ({ ...e, removida_em: '2026-12-02T10:00:00Z' })) }
    expect(arquivosDaPessoaNoItem(semEtapas, 'item-1', 'eu').temParte).toBe(false)
    const desfeitas = { ...j, etapas: j.etapas.map((e) => ({ ...e, desfeita_em: '2026-12-02T10:00:00Z' })) }
    expect(arquivosDaPessoaNoItem(desfeitas, 'item-1', 'eu').temParte).toBe(false)
    const soConcluida = { ...j, partes: [j.partes[0]] }
    expect(arquivosDaPessoaNoItem(soConcluida, 'item-1', 'eu').temParte).toBe(true)
  })
})

describe('vazamentosParaExecutor (T-124)', () => {
  const limpa = (): RespostaMinhasTarefas => respostaCortada()

  it('a resposta cortada não tem vazamento', () => {
    expect(vazamentosParaExecutor(limpa(), 'eu')).toEqual([])
  })

  it('acusa prazo ao cliente e pedido de compra, mesmo vazios', () => {
    const r = limpa()
    Object.assign(r.jobs[0], { prazo_cliente: null, pedido_compra: null })
    expect(vazamentosParaExecutor(r, 'eu')).toEqual(['job 1234: prazo_cliente', 'job 1234: pedido_compra'])
  })

  it('acusa pessoa além da própria', () => {
    const r = limpa()
    r.pessoas.push({ id: 'ext', nome: 'Fornecedor', tipo: 'EXT' })
    expect(vazamentosParaExecutor(r, 'eu')).toEqual(['pessoas: alguém além da própria pessoa (ext)'])
  })

  it('acusa parte de outra pessoa com o id real e com prazo, palavras, prioridade ou datas', () => {
    const r = limpa()
    r.jobs[0].partes[2] = parte('p3', 'e3', {
      executor_id: UUID_DE_OUTRO,
      prazo: '2026-12-09',
      palavras: 100,
      priorizada_em: '2026-12-03T10:00:00Z',
      iniciada_em: '2026-12-03T10:00:00Z',
    })
    const achados = vazamentosParaExecutor(r, 'eu')
    expect(achados).toContain('job 1234: parte p3 com o id real do executor')
    for (const campo of ['prazo', 'palavras', 'priorizada_em', 'iniciada_em', 'atualizado_em']) {
      expect(achados).toContain(`job 1234: parte p3 de outra pessoa com ${campo}`)
    }
  })

  it('acusa serviço sem parte dele com dados e arquivo que não é dele com nome ou páginas', () => {
    const r = limpa()
    r.jobs[0].itens[1].servico = 'simples'
    r.jobs[0].itens[1].arquivos[0] = { ...arquivoCortado('x1', 0), nome: 'cliente.pdf', paginas: 3 }
    const achados = vazamentosParaExecutor(r, 'eu')
    expect(achados).toContain('job 1234: serviço sem parte da pessoa com servico')
    expect(achados).toContain('job 1234: arquivo que não é da pessoa com nome')
    expect(achados).toContain('job 1234: arquivo que não é da pessoa com paginas')
  })

  it('acusa arquivo que não é dele num serviço em que ele tem parte', () => {
    const r = limpa()
    r.jobs[0].partes[0] = parte('p1', 'e1', { executor_id: 'eu' })
    r.jobs[0].partes[1] = parte('p2', 'e2', { executor_id: 'eu' })
    r.jobs[0].parte_arquivos = [
      { parte_id: 'p1', arquivo_id: 'a2' },
      { parte_id: 'p2', arquivo_id: 'a2' },
    ]
    const item = r.jobs[0].itens[0]
    expect(item.arquivos.find((a) => a.id === 'a1')?.nome).toBe('a.pdf')
    expect(vazamentosParaExecutor(r, 'eu')).toContain('job 1234: arquivo que não é da pessoa com nome')
  })

  it('a resposta de hoje (job inteiro) é acusada, para a parte B poder usar o teste', () => {
    expect(vazamentosParaExecutor(resposta(), 'eu').length).toBeGreaterThan(0)
  })

  it('resposta vazia ou estranha não quebra', () => {
    expect(vazamentosParaExecutor(null, 'eu')).toEqual([])
    expect(vazamentosParaExecutor({}, 'eu')).toEqual([])
  })
})
