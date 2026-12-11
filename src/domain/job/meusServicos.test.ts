import { describe, expect, it } from 'vitest'
import type { CatalogoIdiomas } from '../orcamento/item'
import {
  argumentosDeConcluir,
  argumentosDeDevolver,
  argumentosDeIniciar,
  argumentosDeRetomar,
  avisoDaJanelaSemCampos,
  avisoLevaAosServicos,
  historicoDaTela,
  type LinhaDaTela,
  lerPalavras,
  MSG_SAIU_DA_LISTA,
  MSG_SERVICO_MUDOU,
  mensagemDepoisDaAcao,
  mensagemDepoisDeDevolver,
  mostraIndicadores,
  nomeDoMes,
  parDaLinha,
  resumoDoExecutor,
  telaDaFila,
  temMeusServicos,
  textoDaFaixa,
  textoDoPrazoDoExecutor,
  totalDigitado,
} from './meusServicos'
import {
  chavesDeValor,
  type ItemDaResposta,
  type JobDaResposta,
  type RespostaHistorico,
  type RespostaMinhasTarefas,
} from './minhasTarefas'

// Respostas inventadas no formato de `minhas_tarefas` (T-78, Plano §6). Nada real.

const HOJE = '2026-12-04' // sexta-feira
const VERSAO = '2026-12-01T12:00:00Z'

const CATALOGO: CatalogoIdiomas = new Map([
  ['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }],
  ['en', { nome: 'Inglês', orcaInterno: true, contaPalavras: true }],
  ['es', { nome: 'Espanhol', orcaInterno: true, contaPalavras: true }],
])

const arquivo = (id: string, ordem: number, x: Partial<ItemDaResposta['arquivos'][number]> = {}) => ({
  id,
  ordem,
  nome: `${id}.docx`,
  paginas: 2,
  imagens: null,
  palavras: 100 * (ordem + 1),
  palavras_word: null,
  duracao_seg: null,
  selecao_paginas: null,
  ...x,
})

const item = (x: Partial<ItemDaResposta> = {}): ItemDaResposta => ({
  id: 'i1',
  ordem: 0,
  servico: 'simples',
  idioma_origem: 'pt',
  destinos: [
    { id: 'd1', ordem: 0, idioma_destino: 'en' },
    { id: 'd2', ordem: 1, idioma_destino: 'es' },
  ],
  palavras: 600,
  formatacao: 'texto_corrido',
  imagens: null,
  paginas: 6,
  entrega: null,
  legenda: false,
  legendagem: null,
  legenda_antes: false,
  mesmo_arquivo_anterior: false,
  dupla_grupo: null,
  dupla_etapa: null,
  arquivos: [arquivo('a1', 0), arquivo('a2', 1), arquivo('a3', 2)],
  ...x,
})

type Etapa = JobDaResposta['etapas'][number]
type Parte = JobDaResposta['partes'][number]

const etapa = (id: string, ordem: number, cod: string, x: Partial<Etapa> = {}): Etapa => ({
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
  ...x,
})

const parte = (id: string, etapaId: string, x: Partial<Parte> = {}): Parte => ({
  id,
  etapa_id: etapaId,
  numero: 1,
  parcial_id: null,
  executor_id: 'eu',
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
const concluida = { ...iniciada, concluida_em: '2026-12-03T18:00:00Z', concluida_por: 'eu' }

const job = (x: Partial<JobDaResposta> = {}): JobDaResposta => ({
  id: 'j1',
  numero: 1234,
  orcamento_numero: 567,
  orcamento_numero_legado: null,
  cliente_nome: 'Cliente Exemplo',
  aprovado_em: '2026-12-01T12:00:00Z',
  prazo_tipo: 'fatal',
  prazo: '2026-12-10',
  prazo_hora: '18:00:00',
  prazo_cliente: '2026-12-11',
  pedido_compra: 'PC-9',
  previa: false,
  documento_final_recebido_em: null,
  obs: 'Usar o glossário',
  liberado_em: null,
  cancelado_em: null,
  aprovacao_desfeita_em: null,
  em_standby: false,
  motivo_standby: null,
  atualizado_em: VERSAO,
  itens: [item()],
  etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV')],
  partes: [parte('p1', 'e1'), parte('p2', 'e2', { executor_id: 'bia' })],
  parte_arquivos: [],
  parte_arquivo_palavras: [],
  parciais: [],
  ...x,
})

const tipo = (codigo: string, nome: string, x = {}) => ({
  codigo,
  nome,
  cor: '#000000',
  exige_palavras: false,
  preparacao: false,
  recebe_palavras: false,
  conta_como_tarefa: false,
  mostra_imagens: false,
  replica_parcial: true,
  ...x,
})

const resposta = (...jobs: JobDaResposta[]): RespostaMinhasTarefas => ({
  pessoa_id: 'eu',
  jobs,
  pessoas: [
    { id: 'eu', nome: 'Ana', tipo: 'INT' },
    { id: 'bia', nome: 'Bia', tipo: 'INT' },
  ],
  tipos_etapa: [
    tipo('PR SIM', 'Preparação', { exige_palavras: true, conta_como_tarefa: true, mostra_imagens: true }),
    tipo('TRD', 'Tradução'),
    tipo('REV', 'Revisão'),
    tipo('FIN', 'Finalização'),
    tipo('CONF EDT', 'Conferência da editoração'),
  ],
})

const tela = (r: RespostaMinhasTarefas, hoje = HOJE) => telaDaFila(r, 'eu', 'executor', hoje, CATALOGO)
const linhas = (r: RespostaMinhasTarefas): LinhaDaTela[] => tela(r).grupos.flatMap((g) => g.linhas)

/** Preparação (PR SIM) sozinha, já iniciada: a parte `p1` pede palavras ao concluir. */
const preparacao = (itemX: Partial<ItemDaResposta> = {}, parteX: Partial<Parte> = {}, x: Partial<JobDaResposta> = {}) =>
  resposta(
    job({
      itens: [item(itemX)],
      etapas: [etapa('e1', 1, 'PR SIM', { destino_id: null })],
      partes: [parte('p1', 'e1', { ...iniciada, ...parteX })],
      ...x,
    }),
  )

describe('quem tem a tela', () => {
  it('só o executor', () => {
    expect(temMeusServicos({ perfil: 'executor' })).toBe(true)
    for (const perfil of ['coordenacao', 'comercial', 'financeiro'] as const) {
      expect(temMeusServicos({ perfil })).toBe(false)
    }
    expect(temMeusServicos(null)).toBe(false)
  })
  it('"Ver" só nos avisos de disponível, prioridade e pausa, para o executor', () => {
    for (const t of ['disp', 'prio', 'pausa']) expect(avisoLevaAosServicos(t, { perfil: 'executor' })).toBe(true)
    expect(avisoLevaAosServicos('nota', { perfil: 'executor' })).toBe(false)
    expect(avisoLevaAosServicos('prio', { perfil: 'coordenacao' })).toBe(false)
  })
  it('perfil que não é executor não ganha botão', () => {
    const r = resposta(job())
    const t = telaDaFila(r, 'eu', 'financeiro', HOJE, CATALOGO)
    expect(t.grupos.flatMap((g) => g.linhas).every((l) => l.botao === null)).toBe(true)
  })
})

describe('grupos e linhas', () => {
  it('o mesmo job em linhas separadas repete o cabeçalho; serviços sem repetir', () => {
    const a = job({
      itens: [item({ arquivos: [] }), item({ id: 'i2', ordem: 1, arquivos: [] })],
      etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'TRD', { item_id: 'i2', cadeia: 2 })],
      partes: [parte('p1', 'e1', { prazo: '2026-12-05' }), parte('p2', 'e2', { prazo: '2026-12-09' })],
    })
    const b = job({
      id: 'j2',
      numero: 1235,
      orcamento_numero: null,
      orcamento_numero_legado: '99U',
      itens: [item({ arquivos: [] })],
      etapas: [etapa('f1', 1, 'TRD', { job_id: 'j2' })],
      partes: [parte('q1', 'f1', { prazo: '2026-12-07' })],
    })
    const t = tela(resposta(a, b))
    expect(t.total).toBe(3)
    expect(t.grupos.map((g) => g.numero)).toEqual(['1234_567', '1235_99U', '1234_567'])
    expect(t.grupos[0].servicos).toBe('Versão Simples')
    expect(t.grupos[0].cliente).toBe('Cliente Exemplo')
    expect(t.grupos.map((g) => g.linhas[0].ordem)).toEqual([1, 2, 3])
    expect(new Set(t.grupos.map((g) => g.chave)).size).toBe(3)
  })

  it('textos do processo: nome, par, imagens, documento e arquivo', () => {
    const r = preparacao({ formatacao: 'imagens_diagramadas', imagens: 2, arquivos: [arquivo('a1', 0)] }, {})
    const [l] = linhas(r)
    expect(l.etapa).toBe('Preparação')
    expect(l.par).toBe('Português → Inglês')
    expect(l.imagens).toEqual({ texto: '2 imagens', titulo: 'Formatação: Imagens diagramadas' })
    expect(l.detalhe).toBe('a1.docx')
    expect(l.paginas).toBe('2')
    expect(l.rotulo).toBe('')
  })

  it('par: destino da etapa; revisão só a origem; interpretação nenhum', () => {
    expect(parDaLinha(item(), 'd2', CATALOGO)).toBe('Português → Espanhol')
    expect(parDaLinha(item(), null, CATALOGO)).toBe('Português → Inglês')
    expect(parDaLinha(item({ servico: 'revisao' }), 'd1', CATALOGO)).toBe('Português')
    expect(parDaLinha(item({ servico: 'interpretacao' }), 'd1', CATALOGO)).toBe('')
    expect(parDaLinha(undefined, null, CATALOGO)).toBe('')
  })

  it('parcial mostra o intervalo de páginas e o rótulo PC', () => {
    const r = resposta(
      job({
        etapas: [etapa('e1', 1, 'TRD')],
        partes: [parte('p1', 'e1', { parcial_id: 'pc', palavras: null })],
        parciais: [
          { id: 'pc', job_id: 'j1', item_id: 'i1', arquivo_id: 'a1', numero: 1, pagina_de: 1, pagina_ate: 15 },
        ],
      }),
    )
    const [l] = linhas(r)
    expect(l.rotulo).toBe('PC1')
    expect(l.detalhe).toBe('págs. 1-15 · a1.docx')
    expect(l.paginas).toBe('15')
    expect(l.palavras).toBe('—')
  })

  it('aguardando: texto do motivo, "você" no próprio nome, sem botão nem prioridade', () => {
    const r = resposta(
      job({
        itens: [item({ arquivos: [] })],
        partes: [parte('p1', 'e1', iniciada), parte('p2', 'e2', { priorizada_em: VERSAO })],
      }),
    )
    const [, espera] = linhas(r)
    expect(espera.situacao).toBe('aguardando')
    expect(espera.espera).toBe('Aguardando tradução (você)')
    expect(espera.botao).toBeNull()
    expect(espera.prioridade).toBe(false)
  })

  it('revisão com finalização do revisor', () => {
    const r = resposta(
      job({
        etapas: [
          etapa('e2', 2, 'REV', { revisor_finaliza: true, rodada: 2, origem: 'correcao' }),
          etapa('e3', 3, 'FIN'),
        ],
        partes: [parte('p2', 'e2'), parte('p3', 'e3')],
        itens: [item({ arquivos: [] })],
      }),
    )
    const [l, ...resto] = linhas(r)
    expect(resto).toEqual([])
    expect(l.etapa).toBe('Revisão + finalização')
    expect(l.rodada).toBe(' · correção · 2ª')
  })
})

describe('botões', () => {
  const unica = (cod: string, x: Partial<Parte>, jobX: Partial<JobDaResposta> = {}) =>
    linhas(
      resposta(
        job({
          itens: [item({ arquivos: [] })],
          etapas: [etapa('e1', 1, cod)],
          partes: [parte('p1', 'e1', x)],
          ...jobX,
        }),
      ),
    )[0]

  it('um por situação', () => {
    expect(unica('TRD', {}).botao?.rotulo).toBe('Iniciar')
    expect(unica('TRD', { ...iniciada, pausada: true }).botao?.rotulo).toBe('Retomar')
    expect(unica('TRD', iniciada).botao?.rotulo).toBe('Concluir')
    expect(unica('CONF EDT', iniciada).botao?.rotulo).toBe('Conferência concluída')
  })

  it('job em stand by: nenhum botão', () => {
    const l = unica('TRD', iniciada, { em_standby: true, motivo_standby: 'cliente' })
    expect(l.botao).toBeNull()
    expect(l.espera).toBe('Job em stand by: cliente')
  })
})

describe('indicadores (R2)', () => {
  it('só palavras, só tarefas, os dois e zero', () => {
    expect(textoDaFaixa({ palavras: 1200, tarefas: 0 })).toEqual({ valor: '1.200 palavras', nota: null })
    expect(textoDaFaixa({ palavras: 0, tarefas: 2 })).toEqual({ valor: '2 tarefa(s)', nota: null })
    expect(textoDaFaixa({ palavras: 50, tarefas: 1 })).toEqual({
      valor: '50 palavras',
      nota: '+ 1 tarefa(s) sem palavras',
    })
    expect(textoDaFaixa({ palavras: 0, tarefas: 0 })).toEqual({ valor: '0 palavras', nota: null })
  })

  it('aparecem conforme a marca da função; sem função, aparecem; marca ainda não lida, não', () => {
    expect(mostraIndicadores(true)).toBe(true)
    expect(mostraIndicadores(false)).toBe(false)
    expect(mostraIndicadores(null)).toBe(true)
    expect(mostraIndicadores(undefined)).toBe(false)
  })

  it('hoje, amanhã e a semana', () => {
    const r = resposta(
      job({
        itens: [item({ arquivos: [] })],
        etapas: [etapa('e1', 1, 'TRD')],
        partes: [parte('p1', 'e1', { prazo: HOJE })],
      }),
    )
    expect(tela(r).indicadores.map((i) => [i.titulo, i.valor])).toEqual([
      ['Hoje', '600 palavras'],
      ['Amanhã', '0 palavras'],
      ['Esta semana', '600 palavras'],
    ])
  })
})

describe('prazo (R5)', () => {
  const texto = (prazo: string | null, hora: string | null = null, standBy = false) => {
    const p = textoDoPrazoDoExecutor(prazo, hora, HOJE, standBy)
    return [p.data, p.complemento, p.atrasado]
  }
  it('hoje, amanhã, dias corridos e atraso', () => {
    expect(texto('2026-12-04', '18:00')).toEqual(['04/12/2026 18:00', 'hoje', false])
    expect(texto('2026-12-05')).toEqual(['05/12/2026', 'amanhã', false])
    expect(texto('2026-12-07')).toEqual(['07/12/2026', 'em 3d', false])
    expect(texto('2026-12-03')).toEqual(['03/12/2026', '1d atrasado', true])
    expect(texto('2026-11-30')).toEqual(['30/11/2026', '4d atrasado', true])
  })
  it('feriado também conta como dia corrido', () => {
    expect(textoDoPrazoDoExecutor('2026-12-26', null, '2026-12-24', false).complemento).toBe('em 2d')
  })
  it('sem prazo e stand by (nunca atrasado)', () => {
    expect(texto(null)).toEqual(['sem prazo definido', '', false])
    expect(texto('2026-12-01', null, true)).toEqual(['01/12/2026', 'stand by', false])
  })
})

describe('palavras ao concluir (R9)', () => {
  it('um arquivo: campo na linha, preenchido', () => {
    const r = preparacao({ arquivos: [arquivo('a1', 0, { palavras: 300 })] })
    const [l] = linhas(r)
    expect(l.campos).toEqual({
      modo: 'linha',
      campo: { chave: 'p1:a1', arquivoId: 'a1', posicao: '01', rotulo: 'Doc. 01', sugerido: '300' },
    })
  })

  it('três arquivos: janela com um campo por arquivo e o total', () => {
    const [l] = linhas(preparacao())
    expect(l.campos.modo).toBe('janela')
    if (l.campos.modo !== 'janela') return
    expect(l.campos.campos.map((c) => [c.rotulo, c.sugerido])).toEqual([
      ['Doc. 01', '100'],
      ['Doc. 02', '200'],
      ['Doc. 03', '300'],
    ])
    expect(totalDigitado(l.campos.campos, {})).toBe('Total: 600 palavras')
    expect(totalDigitado(l.campos.campos, { 'p1:a1': '', 'p1:a2': '50' })).toBe('Total: 350 palavras')
  })

  it('item sem arquivos e parcial: um campo "Palavras *"', () => {
    const [semArquivo] = linhas(preparacao({ arquivos: [] }))
    expect(semArquivo.campos).toMatchObject({ modo: 'janela', campos: [{ chave: 'p1:total', rotulo: 'Palavras *' }] })
    const [parcial] = linhas(
      preparacao(
        {},
        { parcial_id: 'pc' },
        {
          parciais: [
            { id: 'pc', job_id: 'j1', item_id: 'i1', arquivo_id: 'a1', numero: 1, pagina_de: 1, pagina_ate: 3 },
          ],
        },
      ),
    )
    expect(parcial.campos).toMatchObject({ modo: 'janela', campos: [{ arquivoId: null }] })
  })

  it('etapa sem a marca: nenhum campo e conclui sem palavras', () => {
    const r = resposta(
      job({ etapas: [etapa('e1', 1, 'TRD')], partes: [parte('p1', 'e1', iniciada)], itens: [item({ arquivos: [] })] }),
    )
    expect(linhas(r)[0].campos).toEqual({ modo: 'nenhum' })
    expect(argumentosDeConcluir(r, 'eu', 'p1', {})).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO, p_proximas: [] },
    })
  })

  it('só número inteiro maior que zero', () => {
    for (const t of ['', '0', '-3', '1,5', '1.500', 'abc', '99999999999']) expect(lerPalavras(t), t).toBeNull()
    expect(lerPalavras(' 1500 ')).toBe(1500)
  })

  it('recusa com a mensagem certa', () => {
    const um = preparacao(
      { arquivos: [arquivo('a1', 0), arquivo('a2', 1)] },
      {},
      {
        parte_arquivos: [{ parte_id: 'p1', arquivo_id: 'a2' }],
      },
    )
    expect(argumentosDeConcluir(um, 'eu', 'p1', { 'p1:a2': '' })).toEqual({
      ok: false,
      erro: 'Informe as palavras do doc. 02 antes de concluir',
    })
    expect(argumentosDeConcluir(preparacao(), 'eu', 'p1', { 'p1:a3': '0' })).toEqual({
      ok: false,
      erro: 'Informe as palavras do doc. 03',
    })
    expect(argumentosDeConcluir(preparacao({ arquivos: [] }), 'eu', 'p1', { 'p1:total': '' })).toEqual({
      ok: false,
      erro: 'Informe as palavras (maior que zero).',
    })
  })

  it('número com ponto ou vírgula pede só algarismos, em vez de dizer que o campo está vazio', () => {
    expect(argumentosDeConcluir(preparacao(), 'eu', 'p1', { 'p1:a2': '1.200' })).toEqual({
      ok: false,
      erro: 'Use só números, sem ponto, nas palavras do doc. 02',
    })
    expect(argumentosDeConcluir(preparacao({ arquivos: [] }), 'eu', 'p1', { 'p1:total': '2,5' })).toEqual({
      ok: false,
      erro: 'Use só números, sem ponto, nas palavras',
    })
  })

  it('janela sem campos: serviço pausado continua na lista; o que saiu dela tem a outra frase', () => {
    const [pausada] = linhas(preparacao({}, { pausada: true }))
    expect(pausada.botao?.acao).toBe('retomar')
    expect(avisoDaJanelaSemCampos(pausada)).toBe(MSG_SERVICO_MUDOU)
    expect(avisoDaJanelaSemCampos(null)).toBe(MSG_SAIU_DA_LISTA)
  })

  it('manda uma contagem por arquivo, com o total, ou só o total', () => {
    expect(argumentosDeConcluir(preparacao(), 'eu', 'p1', { 'p1:a2': '250' })).toEqual({
      ok: true,
      valor: {
        p_parte_id: 'p1',
        p_atualizado_em: VERSAO,
        p_proximas: [],
        p_palavras: 650,
        p_palavras_arquivos: [
          { arquivo_id: 'a1', palavras: 100 },
          { arquivo_id: 'a2', palavras: 250 },
          { arquivo_id: 'a3', palavras: 300 },
        ],
      },
    })
    const total = argumentosDeConcluir(preparacao({ arquivos: [] }), 'eu', 'p1', { 'p1:total': '800' })
    expect(total).toMatchObject({ ok: true, valor: { p_palavras: 800 } })
    expect(total.ok && 'p_palavras_arquivos' in total.valor).toBe(false)
  })

  it('parte que saiu da lista', () => {
    expect(argumentosDeConcluir(resposta(job()), 'eu', 'sumiu', {})).toEqual({ ok: false, erro: MSG_SAIU_DA_LISTA })
  })
})

describe('iniciar e retomar', () => {
  it('linha por arquivo manda a divisão e inicia só aquele documento', () => {
    const r = resposta(job())
    const [, segunda] = linhas(r)
    expect(segunda.chave).toBe('p1:a2')
    expect(segunda.rotulo).toBe('Doc. 02')
    expect(argumentosDeIniciar(r, 'eu', 'p1:a2')).toEqual({
      ok: true,
      valor: {
        p_parte_id: 'p1',
        p_atualizado_em: VERSAO,
        p_arquivo_id: 'a2',
        p_divisao: [
          { arquivo_id: 'a1', palavras: 100 },
          { arquivo_id: 'a2', palavras: 200 },
          { arquivo_id: 'a3', palavras: 300 },
        ],
      },
    })
    expect(mensagemDepoisDaAcao(r, 'eu', 'p1:a2', 'iniciar')).toBe('TRD · Doc. 02 em andamento')
  })

  it('etapa de um arquivo só (tem arquivo, mas não é linha por arquivo) não divide', () => {
    const r = resposta(job({ itens: [item({ arquivos: [arquivo('a1', 0)] })] }))
    expect(argumentosDeIniciar(r, 'eu', 'p1')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO },
    })
  })

  it('arquivo fora da contagem da preparação: erro', () => {
    const r = resposta(
      job({
        etapas: [etapa('e0', 0, 'PR SIM', { destino_id: null }), etapa('e1', 1, 'TRD')],
        partes: [parte('p0', 'e0', concluida), parte('p1', 'e1')],
        parte_arquivo_palavras: [
          { parte_id: 'p0', arquivo_id: 'a1', palavras: 10 },
          { parte_id: 'p0', arquivo_id: 'a2', palavras: 20 },
        ],
      }),
    )
    expect(argumentosDeIniciar(r, 'eu', 'p1:a3').ok).toBe(false)
    expect(argumentosDeIniciar(r, 'eu', 'p1:a1')).toMatchObject({
      ok: true,
      valor: {
        p_divisao: [
          { arquivo_id: 'a1', palavras: 10 },
          { arquivo_id: 'a2', palavras: 20 },
        ],
      },
    })
  })

  it('retomar manda a versão lida', () => {
    const r = resposta(
      job({ itens: [item({ arquivos: [] })], partes: [parte('p1', 'e1', { ...iniciada, pausada: true })] }),
    )
    expect(argumentosDeRetomar(r, 'eu', 'p1')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO },
    })
    expect(mensagemDepoisDaAcao(r, 'eu', 'p1', 'retomar')).toBe('TRD retomado')
  })
})

describe('depois de concluir (R10)', () => {
  const base = (partes: Parte[], x: Partial<JobDaResposta> = {}) =>
    resposta(job({ itens: [item({ arquivos: [] })], partes, ...x }))

  it('próximo sem nome de quem vem depois, e os ids em p_proximas', () => {
    const r = base([parte('p1', 'e1', iniciada), parte('p2', 'e2', { executor_id: 'bia' })])
    expect(mensagemDepoisDaAcao(r, 'eu', 'p1', 'concluir')).toBe('TRD concluído em 1234_567 · próximo: REV')
    expect(argumentosDeConcluir(r, 'eu', 'p1', {})).toMatchObject({ ok: true, valor: { p_proximas: ['e2'] } })
  })

  it('próxima etapa sem executor: também só a sigla, sem "alocar"', () => {
    const r = base([parte('p1', 'e1', iniciada), parte('p2', 'e2', { executor_id: null })])
    expect(mensagemDepoisDaAcao(r, 'eu', 'p1', 'concluir')).toBe('TRD concluído em 1234_567 · próximo: REV')
  })

  it('faltam partes', () => {
    const r = base(
      [
        parte('p1', 'e1', iniciada),
        parte('p3', 'e1', { numero: 2, executor_id: 'bia' }),
        parte('p2', 'e2', { executor_id: 'bia' }),
      ],
      {
        itens: [item()],
        parte_arquivos: [
          { parte_id: 'p1', arquivo_id: 'a2' },
          { parte_id: 'p3', arquivo_id: 'a3' },
        ],
      },
    )
    expect(mensagemDepoisDaAcao(r, 'eu', 'p1', 'concluir')).toBe(
      'TRD (doc. 02) concluído em 1234_567 · faltam 1 parte(s) de TRD',
    )
  })

  it('pronto para liberar, também quando o revisor finaliza', () => {
    const r = base([parte('p2', 'e2', iniciada), parte('p3', 'e3')], {
      etapas: [etapa('e2', 2, 'REV', { revisor_finaliza: true }), etapa('e3', 3, 'FIN')],
    })
    expect(mensagemDepoisDaAcao(r, 'eu', 'p2', 'concluir')).toBe('REV concluído em 1234_567 · pronto para liberar')
  })
})

describe('histórico (R14)', () => {
  const historico = (partes: Parte[]): RespostaHistorico => ({
    ...resposta(job({ partes, itens: [item({ arquivos: [] })] })),
    meses: ['2026-12', '2026-11'],
    mes: '2026-12',
  })

  it('por dia no fuso de São Paulo, com contagem, total e início vazio', () => {
    const r = historico([
      parte('p1', 'e1', { concluida_em: '2026-12-04T02:30:00Z', palavras_contadas: 1200 }),
      parte('p2', 'e2', { ...iniciada, concluida_em: '2026-12-04T15:00:00Z' }),
    ])
    const h = historicoDaTela(r, 'eu', HOJE, CATALOGO)
    expect(h.meses.map((m) => m.rotulo)).toEqual(['dezembro de 2026', 'novembro de 2026'])
    expect(h.dias.map((d) => [d.titulo, d.resumo])).toEqual([
      ['04/12 · sexta · hoje', '1 tarefa'],
      ['03/12 · quinta', '1 tarefa · 1.200 palavras'],
    ])
    expect(h.dias[1].linhas[0]).toEqual({
      chave: 'p1',
      numero: '1234_567',
      cliente: 'Cliente Exemplo',
      processo: 'Tradução · Português → Inglês',
      inicio: '—',
      conclusao: '03/12 · 23:30',
    })
  })

  it('vazio', () => {
    const r: RespostaHistorico = { ...resposta(), meses: [], mes: null }
    expect(historicoDaTela(r, 'eu', HOJE, CATALOGO)).toEqual({ meses: [], mes: null, dias: [] })
    expect(nomeDoMes('2027-03')).toBe('março de 2027')
  })
})

describe('resumo do job (R13, T-124)', () => {
  const resumo = (x: Partial<JobDaResposta> = {}) => resumoDoExecutor(resposta(job(x)), 'j1', 'eu', HOJE, CATALOGO)

  it('cabeçalho, blocos e observações, sem valor, prazo ao cliente, pedido de compra nem sigla das etapas', () => {
    const r = resumo()
    expect(r).toMatchObject({
      titulo: '1234_567',
      cliente: 'Cliente Exemplo',
      aprovadoEm: '01/12/2026',
      prazo: '2026-12-10',
      prazoHora: '18:00',
      prazoTipo: 'fatal',
      obs: 'Usar o glossário',
      aguardandoDocumentoFinal: false,
    })
    for (const chave of ['prazoCliente', 'pedidoCompra', 'situacao']) expect(r).not.toHaveProperty(chave)
    expect(r?.blocos[0].idiomas).toBe('Português → Inglês, Português → Espanhol')
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_01_1234_a1.docx', 'ORG_02_1234_a2.docx', 'ORG_03_1234_a3.docx'])
    expect(chavesDeValor(r)).toEqual([])
  })

  it('juramentada, legendagem e versão dupla: só os serviços em que ele tem parte, numerados', () => {
    const r = resumo({
      itens: [
        item({ servico: 'juramentada', entrega: 'fisico', dupla_grupo: 'g', dupla_etapa: 2 }),
        item({ id: 'i2', ordem: 1, servico: 'video', legenda: true, legendagem: 'srt', arquivos: [] }),
      ],
      etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV'), etapa('e3', 3, 'TRD', { item_id: 'i2' })],
      partes: [parte('p1', 'e1'), parte('p2', 'e2', { executor_id: 'bia' }), parte('p3', 'e3')],
    })
    expect(r?.blocos[0].titulo).toBe('1. Etapa 2 · Versão Juramentada')
    expect(r?.blocos[0].entrega).toBe('Físico')
    expect(r?.blocos[1].entrega).toBe('com legendagem (SRT)')
  })

  it('serviço em que ele não tem parte não aparece, nem o esqueleto que o banco manda', () => {
    const esqueleto = item({
      id: 'i2',
      ordem: 1,
      servico: null,
      idioma_origem: null,
      destinos: [{ id: 'd3', ordem: 0, idioma_destino: null }],
      palavras: null,
      formatacao: null,
      paginas: null,
      entrega: null,
      legenda: null,
      legendagem: null,
      arquivos: [arquivo('a9', 0, { nome: null, paginas: null, palavras: null })],
    })
    const r = resumo({
      itens: [item(), esqueleto],
      etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV'), etapa('e3', 3, 'TRD', { item_id: 'i2' })],
      partes: [
        parte('p1', 'e1'),
        parte('p2', 'e2', { executor_id: 'outro-1' }),
        parte('p3', 'e3', { executor_id: 'outro-1' }),
      ],
    })
    expect(r?.blocos.map((b) => b.id)).toEqual(['i1'])
    expect(r?.blocos[0].titulo).toBe('Versão Simples')
  })

  // Dois serviços: o 1 não é dele (chega sem nome, só com a chave do nome); o 2 é dele.
  const doisServicos = (primeiro: ItemDaResposta['arquivos'], segundo: ItemDaResposta['arquivos']) =>
    resumo({
      itens: [item({ id: 'i1', servico: null, arquivos: primeiro }), item({ id: 'i2', ordem: 1, arquivos: segundo })],
      etapas: [etapa('e1', 1, 'TRD', { item_id: 'i2' }), etapa('e2', 2, 'TRD', { item_id: 'i1' })],
      partes: [parte('p1', 'e1'), parte('p2', 'e2', { executor_id: 'outro-1' })],
    })
  const cortado = (id: string, ordem: number, nome_chave: number | null) =>
    arquivo(id, ordem, { nome: null, nome_chave })

  it('a numeração ORG é a do job inteiro: o arquivo dos outros ocupa a posição pela chave do nome', () => {
    const r = doisServicos(
      [cortado('b1', 0, 1), cortado('b2', 1, 2)],
      [arquivo('c1', 0, { nome: 'c1.docx', nome_chave: 3 }), arquivo('c2', 1, { nome: 'c2.docx', nome_chave: 4 })],
    )
    expect(r?.blocos).toHaveLength(1)
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_03_1234_c1.docx', 'ORG_04_1234_c2.docx'])
  })

  it('o mesmo arquivo do cliente em dois serviços mantém o número, mesmo com o nome do primeiro cortado', () => {
    const r = doisServicos(
      [cortado('b1', 0, 1)],
      [
        arquivo('c1', 0, { nome: 'contrato.pdf', nome_chave: 1 }),
        arquivo('c2', 1, { nome: 'anexo.pdf', nome_chave: 2 }),
      ],
    )
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_01_1234_contrato.pdf', 'ORG_02_1234_anexo.pdf'])
  })

  it('arquivo sem nome e sem chave não ocupa posição (igual à pasta e à coordenação)', () => {
    const r = doisServicos(
      [arquivo('b1', 0, { nome: null }), arquivo('b2', 1, { nome: null })],
      [arquivo('c1', 0, { nome: 'contrato.pdf' })],
    )
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_01_1234_contrato.pdf'])
  })

  it('prévia aguardando, recebida; stand by com o motivo; sem etiqueta de atraso nem de etapas', () => {
    expect(resumo({ previa: true })?.aguardandoDocumentoFinal).toBe(true)
    expect(resumo({ previa: true, documento_final_recebido_em: VERSAO })?.aguardandoDocumentoFinal).toBe(false)
    expect(resumo({ em_standby: true, motivo_standby: 'cliente' })).toMatchObject({
      emStandBy: true,
      motivoStandBy: 'cliente',
    })
    expect(resumo({ em_standby: false })).toMatchObject({ emStandBy: false, motivoStandBy: null })
  })

  it('job que saiu da lista', () => {
    expect(resumoDoExecutor(resposta(), 'j1', 'eu', HOJE, CATALOGO)).toBeNull()
  })
})

describe('os arquivos dele no resumo (T-124 D4)', () => {
  const r = (
    partes: Parte[],
    x: Partial<JobDaResposta> = {},
    arquivos: ItemDaResposta['arquivos'] = [arquivo('a1', 0), arquivo('a2', 1), arquivo('a3', 2)],
  ) =>
    resumoDoExecutor(
      resposta(
        job({
          itens: [item({ arquivos, paginas: 6, palavras: 600 })],
          etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV')],
          partes,
          ...x,
        }),
      ),
      'j1',
      'eu',
      HOJE,
      CATALOGO,
    )?.blocos[0]

  it('etapa sem divisão: todos os arquivos, com as páginas e as palavras do serviço', () => {
    const b = r([parte('p1', 'e1'), parte('p2', 'e2', { executor_id: 'outro-1' })])
    expect(b).toMatchObject({ arquivos: 3, paginas: 6, palavras: 600 })
  })

  it('etapa dividida por arquivo: só o arquivo dele, com as páginas e as palavras dele', () => {
    const b = r([parte('p1', 'e1', { numero: 1 }), parte('p3', 'e1', { numero: 2, executor_id: 'outro-1' })], {
      parte_arquivos: [
        { parte_id: 'p1', arquivo_id: 'a2' },
        { parte_id: 'p3', arquivo_id: 'a1' },
        { parte_id: 'p3', arquivo_id: 'a3' },
      ],
    })
    expect(b).toMatchObject({ arquivos: 1, paginas: 2, palavras: 200 })
    expect(b?.nomesOrg).toEqual(['ORG_02_1234_a2.docx'])
  })

  it('parcial: o arquivo da parcial dele', () => {
    const b = r([parte('p1', 'e1', { parcial_id: 'pc1' })], {
      parciais: [{ id: 'pc1', job_id: 'j1', item_id: 'i1', arquivo_id: 'a3', numero: 1, pagina_de: 1, pagina_ate: 2 }],
    })
    expect(b).toMatchObject({ arquivos: 1, palavras: 300 })
    expect(b?.nomesOrg).toEqual(['ORG_03_1234_a3.docx'])
  })

  it('parte já concluída e o mesmo executor em duas partes: soma os arquivos das duas', () => {
    const b = r([parte('p1', 'e1', { numero: 1, ...concluida }), parte('p3', 'e1', { numero: 2 })], {
      parte_arquivos: [
        { parte_id: 'p1', arquivo_id: 'a1' },
        { parte_id: 'p3', arquivo_id: 'a3' },
      ],
    })
    expect(b).toMatchObject({ arquivos: 2, palavras: 400 })
  })

  it('etapa removida ou desfeita não dá arquivo a ninguém', () => {
    const b = r([parte('p1', 'e1'), parte('p2', 'e2')], {
      etapas: [etapa('e1', 1, 'TRD', { removida_em: VERSAO }), etapa('e2', 2, 'REV', { desfeita_em: VERSAO })],
    })
    expect(b).toBeUndefined()
  })
})

describe('serviço que usa os arquivos de outro bloco (T-124, revisão do PR 165)', () => {
  const a1 = arquivo('a1', 0, { paginas: 2, palavras: 100 })
  const a2 = arquivo('a2', 1, { paginas: 3, palavras: 200 })
  /** O bloco de onde vêm os arquivos é dos outros: chega como esqueleto, mas os arquivos dele vêm com nome. */
  const esqueletoComArquivos = (x: Partial<ItemDaResposta> = {}) =>
    item({
      id: 'i1',
      ordem: 0,
      servico: null,
      palavras: null,
      paginas: null,
      formatacao: null,
      arquivos: [a1, a2],
      ...x,
    })
  const resumoDe = (itens: ItemDaResposta[], partes: Parte[], etapas: Etapa[], x: Partial<JobDaResposta> = {}) =>
    resumoDoExecutor(resposta(job({ itens, partes, etapas, ...x })), 'j1', 'eu', HOJE, CATALOGO)

  const eleSoNoSegundo = [
    etapa('e1', 1, 'TRD', { item_id: 'i1' }),
    etapa('e2', 2, 'TRD', { item_id: 'i2', destino_id: 'd2' }),
  ]
  const partesDele = [parte('p1', 'e1', { executor_id: 'outro-1' }), parte('p2', 'e2')]

  it('"mesmo arquivo do bloco anterior": ele vê os arquivos do bloco anterior, com ORG, páginas e palavras', () => {
    const r = resumoDe(
      [
        item({ id: 'i1', arquivos: [a1, a2] }),
        item({ id: 'i2', ordem: 1, mesmo_arquivo_anterior: true, arquivos: [], palavras: null, paginas: null }),
      ],
      partesDele,
      eleSoNoSegundo,
    )
    expect(r?.blocos.map((b) => b.id)).toEqual(['i2'])
    expect(r?.blocos[0]).toMatchObject({ arquivos: 2, paginas: 5 })
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_01_1234_a1.docx', 'ORG_02_1234_a2.docx'])
  })

  it('o bloco de onde vêm os arquivos não aparece para quem não tem parte nele', () => {
    const r = resumoDe(
      [esqueletoComArquivos(), item({ id: 'i2', ordem: 1, mesmo_arquivo_anterior: true, arquivos: [] })],
      partesDele,
      eleSoNoSegundo,
    )
    expect(r?.blocos).toHaveLength(1)
    expect(r?.blocos[0].titulo).toBe('Versão Simples')
    expect(r?.blocos[0].nomesOrg).toHaveLength(2)
  })

  it('etapa 2 da versão dupla: ele vê os arquivos da etapa 1 do mesmo grupo', () => {
    const r = resumoDe(
      [
        item({ id: 'i1', servico: 'juramentada', dupla_grupo: 'g', dupla_etapa: 1, arquivos: [a1, a2] }),
        item({
          id: 'i2',
          ordem: 1,
          servico: 'juramentada',
          dupla_grupo: 'g',
          dupla_etapa: 2,
          arquivos: [],
          palavras: null,
          paginas: null,
        }),
      ],
      partesDele,
      eleSoNoSegundo,
    )
    expect(r?.blocos).toHaveLength(1)
    expect(r?.blocos[0].titulo).toBe('Etapa 2 · Versão Juramentada')
    expect(r?.blocos[0]).toMatchObject({ arquivos: 2, paginas: 5 })
  })

  it('"+ idioma" de origem: ele vê os arquivos do serviço principal, não os do serviço do meio', () => {
    const b1 = arquivo('b1', 0, { nome: 'outro.docx' })
    const r = resumoDe(
      [
        item({ id: 'i1', arquivos: [a1, a2] }),
        item({ id: 'i2', ordem: 1, arquivos: [b1] }),
        item({ id: 'i3', ordem: 2, item_origem_de_id: 'i1', arquivos: [], palavras: null }),
      ],
      [parte('p1', 'e1', { executor_id: 'outro-1' }), parte('p2', 'e2', { executor_id: 'outro-2' }), parte('p3', 'e3')],
      [
        etapa('e1', 1, 'TRD', { item_id: 'i1' }),
        etapa('e2', 2, 'TRD', { item_id: 'i2' }),
        etapa('e3', 3, 'TRD', { item_id: 'i3', destino_id: 'd2' }),
      ],
    )
    expect(r?.blocos.map((b) => b.id)).toEqual(['i3'])
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_01_1234_a1.docx', 'ORG_02_1234_a2.docx'])
  })

  it('com a etapa dividida por arquivo, só os arquivos da parte dele, também nos herdados', () => {
    const r = resumoDe(
      [
        item({ id: 'i1', arquivos: [a1, a2] }),
        item({ id: 'i2', ordem: 1, mesmo_arquivo_anterior: true, arquivos: [], palavras: null }),
      ],
      [
        parte('p1', 'e1', { executor_id: 'outro-1' }),
        parte('p2', 'e2'),
        parte('p3', 'e2', { numero: 2, executor_id: 'outro-1' }),
      ],
      eleSoNoSegundo,
      {
        parte_arquivos: [
          { parte_id: 'p2', arquivo_id: 'a2' },
          { parte_id: 'p3', arquivo_id: 'a1' },
        ],
      },
    )
    expect(r?.blocos[0]).toMatchObject({ arquivos: 1, paginas: 3, palavras: 200 })
    expect(r?.blocos[0].nomesOrg).toEqual(['ORG_02_1234_a2.docx'])
  })

  it('com o banco de hoje (sem o campo do "+ idioma"), serviço sem arquivos usa o bloco anterior', () => {
    const r = resumoDe(
      [item({ id: 'i1', arquivos: [a1, a2] }), item({ id: 'i2', ordem: 1, arquivos: [], palavras: null })],
      partesDele,
      eleSoNoSegundo,
    )
    expect(r?.blocos[0].nomesOrg).toHaveLength(2)
  })
})

describe('o grupo da lista usa só os serviços dele (T-124)', () => {
  it('"Versão Simples + Revisão" só com os serviços em que ele tem parte', () => {
    const rev = item({ id: 'i2', ordem: 1, servico: 'revisao', arquivos: [] })
    const r = resposta(
      job({
        itens: [item(), rev],
        etapas: [etapa('e1', 1, 'TRD'), etapa('e3', 1, 'REV', { item_id: 'i2' })],
        partes: [parte('p1', 'e1'), parte('p3', 'e3', { executor_id: 'outro-1' })],
      }),
    )
    expect(tela(r).grupos[0].servicos).toBe('Versão Simples')
    const os_dois = resposta(
      job({
        itens: [item(), rev],
        etapas: [etapa('e1', 1, 'TRD'), etapa('e3', 1, 'REV', { item_id: 'i2' })],
        partes: [parte('p1', 'e1'), parte('p3', 'e3')],
      }),
    )
    expect(tela(os_dois).grupos[0].servicos).toBe('Versão Simples + Revisão')
  })
})

describe('"aguardando" sem nome (T-124 R2)', () => {
  it('a etapa anterior é de outra pessoa: nenhum nome, nem apelido', () => {
    const r = resposta(
      job({
        itens: [item({ arquivos: [] })],
        partes: [parte('p1', 'e1', { executor_id: 'outro-1', iniciada: true } as Partial<Parte>), parte('p2', 'e2')],
      }),
    )
    const [linha] = linhas(r)
    expect(linha.espera).toBe('Aguardando tradução')
    expect(JSON.stringify(linha)).not.toMatch(/Bia|outro-1/)
  })
})

describe('devolver para EDT (T-81)', () => {
  const conferencia = (parteX: Partial<Parte>, jobX: Partial<JobDaResposta> = {}, etapaX: Partial<Etapa> = {}) =>
    resposta(
      job({
        itens: [item({ arquivos: [] })],
        etapas: [etapa('e1', 1, 'CONF EDT', etapaX)],
        partes: [parte('p1', 'e1', parteX)],
        ...jobX,
      }),
    )
  const como = (
    r: RespostaMinhasTarefas,
    perfil: 'executor' | 'coordenacao' | 'financeiro' | 'comercial',
    quem = 'eu',
  ) => telaDaFila(r, 'eu', perfil, HOJE, CATALOGO, quem).grupos[0]?.linhas[0]

  it('aparece na conferência em andamento do dono, com os textos da spec', () => {
    const l = como(conferencia(iniciada), 'executor')
    expect(l?.botao?.rotulo).toBe('Conferência concluída')
    expect(l?.devolver).toEqual({
      rotulo: 'Correções a fazer → devolver para EDT',
      rotuloDeConfirmar: 'Confirmar: devolver para EDT',
      dica: 'A conferência encontrou erros: volta para a editoração',
      prazoParaConfirmarMs: 5000,
    })
  })

  it('a coordenação na lista de outra pessoa também vê', () => {
    expect(como(conferencia(iniciada), 'coordenacao', 'coord')?.devolver).not.toBeNull()
  })

  it('não aparece: disponível, pausada, aguardando ou concluída', () => {
    expect(como(conferencia({}), 'executor')?.devolver ?? null).toBeNull()
    expect(como(conferencia({ ...iniciada, pausada: true }), 'executor')?.devolver ?? null).toBeNull()
    expect(como(conferencia(concluida), 'executor')?.devolver ?? null).toBeNull()
  })

  it('não aparece em outra sigla', () => {
    const r = resposta(
      job({ itens: [item({ arquivos: [] })], etapas: [etapa('e1', 1, 'REV')], partes: [parte('p1', 'e1', iniciada)] }),
    )
    expect(como(r, 'executor')?.devolver ?? null).toBeNull()
  })

  it('não aparece em stand by, job liberado ou cancelado', () => {
    expect(
      como(conferencia(iniciada, { em_standby: true, motivo_standby: 'cliente' }), 'executor')?.devolver ?? null,
    ).toBeNull()
    expect(
      como(conferencia(iniciada, { liberado_em: '2026-12-03T12:00:00Z' }), 'executor')?.devolver ?? null,
    ).toBeNull()
    expect(
      como(conferencia(iniciada, { cancelado_em: '2026-12-03T12:00:00Z' }), 'executor')?.devolver ?? null,
    ).toBeNull()
  })

  it('não aparece para financeiro nem em etapa dividida', () => {
    expect(como(conferencia(iniciada), 'financeiro')?.devolver ?? null).toBeNull()
    const dividida = resposta(
      job({
        itens: [item()],
        etapas: [etapa('e1', 1, 'CONF EDT')],
        partes: [parte('p1', 'e1', iniciada), parte('p3', 'e1', { numero: 2, ...iniciada })],
        parte_arquivos: [
          { parte_id: 'p1', arquivo_id: 'a1' },
          { parte_id: 'p3', arquivo_id: 'a2' },
        ],
      }),
    )
    expect(linhas(dividida).every((l) => l.devolver === null)).toBe(true)
  })

  it('não aparece para o comercial', () => {
    expect(como(conferencia(iniciada), 'comercial')?.devolver ?? null).toBeNull()
  })

  it('outro executor não tem a linha, então não tem o botão', () => {
    const r = conferencia({ ...iniciada, executor_id: 'bia' })
    expect(tela(r).grupos).toEqual([])
  })

  it('etapa removida: sem botão', () => {
    const r = conferencia(iniciada, {}, { removida_em: '2026-12-03T12:00:00Z' })
    expect(como(r, 'executor')?.devolver ?? null).toBeNull()
  })

  it('aguardando a editoração: sem botão', () => {
    const r = resposta(
      job({
        itens: [item({ arquivos: [] })],
        etapas: [etapa('e0', 1, 'TRD'), etapa('e1', 2, 'CONF EDT')],
        partes: [parte('p0', 'e0', { executor_id: 'bia' }), parte('p1', 'e1', iniciada)],
      }),
    )
    const l = como(r, 'executor')
    expect(l?.situacao).toBe('aguardando')
    expect(l?.devolver ?? null).toBeNull()
  })

  it('argumentos: a parte e a versão; a lista que mudou é recusada', () => {
    const r = conferencia(iniciada)
    expect(argumentosDeDevolver(r, 'eu', 'p1', 'executor')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO },
    })
    expect(argumentosDeDevolver(r, 'eu', 'p9', 'executor')).toEqual({ ok: false, erro: MSG_SAIU_DA_LISTA })
    expect(argumentosDeDevolver(conferencia({ ...iniciada, pausada: true }), 'eu', 'p1', 'executor')).toEqual({
      ok: false,
      erro: MSG_SERVICO_MUDOU,
    })
  })

  it('mensagem com a próxima rodada', () => {
    expect(mensagemDepoisDeDevolver(conferencia(iniciada), 'eu', 'p1')).toBe('1234_567: devolvido para EDT (2ª rodada)')
    expect(mensagemDepoisDeDevolver(conferencia(iniciada, {}, { rodada: 2 }), 'eu', 'p1')).toBe(
      '1234_567: devolvido para EDT (3ª rodada)',
    )
  })
})
