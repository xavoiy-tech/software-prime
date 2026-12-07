import { describe, expect, it } from 'vitest'
import { jobParaFila } from './leitura'
import {
  chavesDeValor,
  entradasDasMinhasTarefas,
  type JobDaResposta,
  jobsDasMinhasTarefas,
  palavrasPorParte,
  type RespostaMinhasTarefas,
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
