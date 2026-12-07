import { describe, expect, it } from 'vitest'
import type { CatalogoIdiomas } from '../orcamento/item'
import {
  argumentosDaCoordenacao,
  botoesDaCoordenacao,
  DICA_SERVICO_INTEIRO,
  mensagemDaCoordenacao,
  type QuemOlha,
} from './filaDaCoordenacao'
import {
  argumentosDeRetomar,
  avisoDaJanelaSemCampos,
  MSG_SAIU_DA_LISTA,
  MSG_SAIU_DA_LISTA_DE_OUTRA,
  mensagemDepoisDaAcao,
  mensagemParaQuemOlha,
  telaDaFila,
} from './meusServicos'
import type { ItemDaResposta, JobDaResposta, RespostaMinhasTarefas } from './minhasTarefas'

// Respostas inventadas no formato de `minhas_tarefas`. Nada real. A pessoa vista é "ana"; quem olha é "coord".

const HOJE = '2026-12-04'
const VERSAO = '2026-12-01T12:00:00Z'
const COORD: QuemOlha = { id: 'coord', perfil: 'coordenacao' }
const CATALOGO: CatalogoIdiomas = new Map([['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }]])

type Etapa = JobDaResposta['etapas'][number]
type Parte = JobDaResposta['partes'][number]

const arquivo = (id: string, ordem: number) => ({
  id,
  ordem,
  nome: `${id}.docx`,
  paginas: 1,
  imagens: null,
  palavras: 100,
  palavras_word: null,
  duracao_seg: null,
  selecao_paginas: null,
})

const item = (arquivos: ItemDaResposta['arquivos'] = []): ItemDaResposta => ({
  id: 'i1',
  ordem: 0,
  servico: 'simples',
  idioma_origem: 'pt',
  destinos: [{ id: 'd1', ordem: 0, idioma_destino: 'en' }],
  palavras: 600,
  formatacao: 'texto_corrido',
  imagens: null,
  paginas: 2,
  entrega: null,
  legenda: false,
  legendagem: null,
  legenda_antes: false,
  mesmo_arquivo_anterior: false,
  dupla_grupo: null,
  dupla_etapa: null,
  arquivos,
})

const etapa = (id: string, ordem: number, cod: string): Etapa => ({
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
  origem: 'gerada',
  correcao_de_id: null,
  removida_em: null,
  desfeita_em: null,
})

const parte = (id: string, etapaId: string, x: Partial<Parte> = {}): Parte => ({
  id,
  etapa_id: etapaId,
  numero: 1,
  parcial_id: null,
  executor_id: 'ana',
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
  atualizado_em: VERSAO,
  ...x,
})

const iniciada = { iniciada_em: '2026-12-03T12:00:00Z' }
const priorizada = { priorizada_em: '2026-12-03T13:00:00Z' }

const job = (x: Partial<JobDaResposta> = {}): JobDaResposta => ({
  id: 'j1',
  numero: 1234,
  orcamento_numero: 567,
  orcamento_numero_legado: null,
  cliente_nome: 'Cliente Exemplo',
  aprovado_em: '2026-12-01T12:00:00Z',
  prazo_tipo: 'fatal',
  prazo: '2026-12-10',
  prazo_hora: null,
  prazo_cliente: null,
  pedido_compra: null,
  previa: false,
  documento_final_recebido_em: null,
  obs: null,
  liberado_em: null,
  cancelado_em: null,
  aprovacao_desfeita_em: null,
  em_standby: false,
  motivo_standby: null,
  atualizado_em: VERSAO,
  itens: [item()],
  etapas: [etapa('e1', 1, 'TRD')],
  partes: [parte('p1', 'e1')],
  parte_arquivos: [],
  parte_arquivo_palavras: [],
  parciais: [],
  ...x,
})

const tipo = (codigo: string, nome: string) => ({
  codigo,
  nome,
  cor: '#000000',
  exige_palavras: false,
  preparacao: false,
  recebe_palavras: false,
  conta_como_tarefa: false,
  mostra_imagens: false,
  replica_parcial: false,
})

const resposta = (...jobs: JobDaResposta[]): RespostaMinhasTarefas => ({
  pessoa_id: 'ana',
  jobs,
  pessoas: [
    { id: 'ana', nome: 'Ana Exemplo', tipo: 'INT' },
    { id: 'coord', nome: 'Coordenação Exemplo', tipo: 'INT' },
  ],
  tipos_etapa: [tipo('TRD', 'Tradução'), tipo('REV', 'Revisão'), tipo('FIN', 'Finalização')],
})

const comParte = (x: Partial<Parte>, j: Partial<JobDaResposta> = {}) =>
  resposta(job({ partes: [parte('p1', 'e1', x)], ...j }))

const rotulos = (r: RespostaMinhasTarefas, chave = 'p1', quem: QuemOlha = COORD) =>
  (botoesDaCoordenacao(r, 'ana', quem).get(chave) ?? []).map((b) => b.rotulo)

describe('botões da coordenação (T-82 R7)', () => {
  it('em andamento: Pausar e prioridade', () => {
    expect(rotulos(comParte(iniciada))).toEqual(['Pausar', 'Passar na frente'])
  })

  it('pausado: só prioridade; Retomar continua na ação da linha, uma vez só', () => {
    const r = comParte({ ...iniciada, pausada: true })
    expect(rotulos(r)).toEqual(['Passar na frente'])
    const linha = telaDaFila(r, 'ana', 'coordenacao', HOJE, CATALOGO, 'coord').grupos[0].linhas[0]
    expect(linha.botao?.rotulo).toBe('Retomar')
  })

  it('disponível, aguardando e stand by: só prioridade', () => {
    expect(rotulos(comParte({}))).toEqual(['Passar na frente'])

    const aguardando = resposta(
      job({
        etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV')],
        partes: [parte('p1', 'e1', { executor_id: 'outro' }), parte('p2', 'e2')],
      }),
    )
    expect(rotulos(aguardando, 'p2')).toEqual(['Passar na frente'])

    expect(rotulos(comParte(iniciada, { em_standby: true }))).toEqual(['Passar na frente'])
  })

  it('já priorizada: Tirar prioridade', () => {
    expect(rotulos(comParte(priorizada))).toEqual(['Tirar prioridade'])
    expect(rotulos(comParte({ ...iniciada, ...priorizada }))).toEqual(['Pausar', 'Tirar prioridade'])
  })

  it('na própria lista e para quem não é coordenação não há botão', () => {
    const r = comParte(iniciada)
    expect(botoesDaCoordenacao(r, 'ana', { id: 'ana', perfil: 'coordenacao' }).size).toBe(0)
    for (const perfil of ['executor', 'comercial', 'financeiro', null] as const) {
      expect(botoesDaCoordenacao(r, 'ana', { id: 'coord', perfil }).size).toBe(0)
    }
  })

  it('linha por arquivo: a prioridade vale para o serviço inteiro, com a dica', () => {
    const r = resposta(job({ itens: [item([arquivo('a1', 0), arquivo('a2', 1)])] }))
    const botoes = botoesDaCoordenacao(r, 'ana', COORD)
    expect([...botoes.keys()]).toEqual(['p1:a1', 'p1:a2'])
    expect(botoes.get('p1:a2')).toEqual([{ acao: 'priorizar', rotulo: 'Passar na frente', dica: DICA_SERVICO_INTEIRO }])
    expect(argumentosDaCoordenacao(r, 'ana', 'p1:a2')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO },
    })
    expect(mensagemDaCoordenacao(r, 'ana', 'p1:a2', 'priorizar')).toBe('TRD passou na frente')
  })
})

describe('argumentos e mensagens (T-82 R8)', () => {
  const dividido = resposta(
    job({
      itens: [item([arquivo('a1', 0), arquivo('a2', 1)])],
      partes: [
        parte('p1', 'e1', { executor_id: 'outro' }),
        parte('p2', 'e1', { numero: 2, ...iniciada, ...priorizada }),
      ],
      parte_arquivos: [
        { parte_id: 'p1', arquivo_id: 'a1' },
        { parte_id: 'p2', arquivo_id: 'a2' },
      ],
    }),
  )

  it('manda sempre a versão lida da parte', () => {
    expect(argumentosDaCoordenacao(dividido, 'ana', 'p2')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p2', p_atualizado_em: VERSAO },
    })
  })

  it('cita o documento da parte dividida', () => {
    expect(mensagemDaCoordenacao(dividido, 'ana', 'p2', 'pausar')).toBe('TRD · Doc. 02 pausado')
    expect(mensagemDaCoordenacao(dividido, 'ana', 'p2', 'priorizar')).toBe('TRD · Doc. 02 passou na frente')
    expect(mensagemDaCoordenacao(dividido, 'ana', 'p2', 'tirar_prioridade')).toBe(
      'Prioridade retirada de TRD · Doc. 02',
    )
    expect(mensagemDepoisDaAcao(dividido, 'ana', 'p2', 'retomar')).toBe('TRD · Doc. 02 retomado')
  })

  it('linha que saiu da lista vira erro, sem "sua"', () => {
    expect(argumentosDaCoordenacao(dividido, 'ana', 'p9')).toEqual({ ok: false, erro: MSG_SAIU_DA_LISTA_DE_OUTRA })
    expect(mensagemDaCoordenacao(dividido, 'ana', 'p9', 'pausar')).toBe('')
    const retomar = argumentosDeRetomar(dividido, 'ana', 'p9')
    expect(retomar.ok ? '' : mensagemParaQuemOlha(retomar.erro, false)).toBe(MSG_SAIU_DA_LISTA_DE_OUTRA)
    expect(mensagemParaQuemOlha(MSG_SAIU_DA_LISTA, true)).toBe(MSG_SAIU_DA_LISTA)
    expect(avisoDaJanelaSemCampos(null, false)).toBe('Este serviço não está mais na lista.')
    expect(avisoDaJanelaSemCampos(null)).toBe(MSG_SAIU_DA_LISTA)
  })
})

describe('"você" é quem está olhando (T-82 R5)', () => {
  const r = resposta(
    job({
      etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV'), etapa('e3', 3, 'FIN')],
      partes: [
        parte('p1', 'e1', { executor_id: 'coord' }),
        parte('p2', 'e2', { executor_id: 'ana' }),
        parte('p3', 'e3', { executor_id: 'ana' }),
      ],
    }),
  )
  const esperas = (quemOlhaId?: string) =>
    telaDaFila(r, 'ana', 'coordenacao', HOJE, CATALOGO, quemOlhaId).grupos.flatMap((g) => g.linhas.map((l) => l.espera))

  it('a pessoa vista aparece pelo nome para a coordenação; quem olha vê "você" onde é ela', () => {
    expect(esperas('coord')).toEqual(['Aguardando tradução (você)', 'Aguardando revisão (Ana Exemplo)'])
  })

  it('sem informar quem olha, vale a própria pessoa (Meus serviços)', () => {
    expect(esperas()).toEqual(['Aguardando tradução (Coordenação Exemplo)', 'Aguardando revisão (você)'])
  })
})
