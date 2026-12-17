import { describe, expect, it } from 'vitest'
import type { CatalogoIdiomas } from '../orcamento/item'
import {
  argumentosDaCoordenacao,
  botoesDaSituacao,
  confirmacaoDaConclusao,
  confirmacaoDoProprioServico,
  DICA_SERVICO_INTEIRO,
  mensagemDaCoordenacao,
  type QuemOlha,
  textosDaLista,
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
  (botoesDaSituacao(r, 'ana', quem).get(chave) ?? []).map((b) => b.rotulo)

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

  it('lista de outra pessoa: nada para quem não é coordenação', () => {
    const r = comParte(iniciada)
    for (const perfil of ['executor', 'comercial', 'financeiro', null] as const) {
      expect(botoesDaSituacao(r, 'ana', { id: 'coord', perfil }).size).toBe(0)
    }
  })

  it('linha por arquivo: a prioridade vale para o serviço inteiro, com a dica', () => {
    const r = resposta(job({ itens: [item([arquivo('a1', 0), arquivo('a2', 1)])] }))
    const botoes = botoesDaSituacao(r, 'ana', COORD)
    expect([...botoes.keys()]).toEqual(['p1:a1', 'p1:a2'])
    expect(botoes.get('p1:a2')).toEqual([{ acao: 'priorizar', rotulo: 'Passar na frente', dica: DICA_SERVICO_INTEIRO }])
    expect(argumentosDaCoordenacao(r, 'ana', 'p1:a2')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO },
    })
    expect(mensagemDaCoordenacao(r, 'ana', 'p1:a2', 'priorizar')).toBe('TRD passou na frente')
  })
})

describe('"Pausar" na própria lista (T-119)', () => {
  const EXECUTORA: QuemOlha = { id: 'ana', perfil: 'executor' }
  const COORDENADORA: QuemOlha = { id: 'ana', perfil: 'coordenacao' }

  it.each([EXECUTORA, COORDENADORA])('$perfil: só "Pausar" no serviço em andamento, sem prioridade', (quem) => {
    expect(rotulos(comParte(iniciada), 'p1', quem)).toEqual(['Pausar'])
    expect(rotulos(comParte({ ...iniciada, ...priorizada }), 'p1', quem)).toEqual(['Pausar'])
    expect(botoesDaSituacao(comParte(iniciada), 'ana', quem).get('p1')?.[0].dica).toBeNull()
  })

  it.each([EXECUTORA, COORDENADORA])('$perfil: nada fora de "em andamento" nem na linha por arquivo', (quem) => {
    const aguardando = resposta(
      job({
        etapas: [etapa('e1', 1, 'TRD'), etapa('e2', 2, 'REV')],
        partes: [parte('p1', 'e1', { executor_id: 'outro' }), parte('p2', 'e2')],
      }),
    )
    const semBotao = [
      comParte({}),
      comParte(priorizada),
      comParte({ ...iniciada, pausada: true }),
      aguardando,
      comParte(iniciada, { em_standby: true }),
      resposta(job({ itens: [item([arquivo('a1', 0), arquivo('a2', 1)])] })),
    ]
    for (const r of semBotao) expect(botoesDaSituacao(r, 'ana', quem).size).toBe(0)
  })

  it('comercial e financeiro não pausam nem a própria', () => {
    for (const perfil of ['comercial', 'financeiro', null] as const) {
      expect(botoesDaSituacao(comParte(iniciada), 'ana', { id: 'ana', perfil }).size).toBe(0)
    }
  })

  it('depois de pausar a linha fica "Pausado" com "Retomar", sem "Concluir"', () => {
    const linhaDe = (r: RespostaMinhasTarefas) =>
      telaDaFila(r, 'ana', 'executor', HOJE, CATALOGO, 'ana').grupos[0].linhas[0]
    expect(linhaDe(comParte(iniciada)).botao?.rotulo).toBe('Concluir')
    const pausado = linhaDe(comParte({ ...iniciada, pausada: true }))
    expect(pausado.situacao).toBe('pausado')
    expect(pausado.botao?.rotulo).toBe('Retomar')
  })

  it('argumentos com a versão lida e a mensagem "TRD pausado"', () => {
    const r = comParte(iniciada)
    expect(argumentosDaCoordenacao(r, 'ana', 'p1')).toEqual({
      ok: true,
      valor: { p_parte_id: 'p1', p_atualizado_em: VERSAO },
    })
    expect(mensagemDaCoordenacao(r, 'ana', 'p1', 'pausar')).toBe('TRD pausado')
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

  it('linha que saiu da lista vira erro: "sua lista" só na própria', () => {
    const pausar = argumentosDaCoordenacao(dividido, 'ana', 'p9')
    expect(pausar).toEqual({ ok: false, erro: MSG_SAIU_DA_LISTA })
    expect(pausar.ok ? '' : mensagemParaQuemOlha(pausar.erro, false)).toBe(MSG_SAIU_DA_LISTA_DE_OUTRA)
    expect(mensagemDaCoordenacao(dividido, 'ana', 'p9', 'pausar')).toBe('')
    const retomar = argumentosDeRetomar(dividido, 'ana', 'p9')
    expect(retomar.ok ? '' : mensagemParaQuemOlha(retomar.erro, false)).toBe(MSG_SAIU_DA_LISTA_DE_OUTRA)
    expect(mensagemParaQuemOlha(MSG_SAIU_DA_LISTA, true)).toBe(MSG_SAIU_DA_LISTA)
    expect(avisoDaJanelaSemCampos(null, false)).toBe('Este serviço não está mais na lista.')
    expect(avisoDaJanelaSemCampos(null)).toBe(MSG_SAIU_DA_LISTA)
  })
})

describe('confirmação antes de concluir o serviço de outra pessoa', () => {
  const linhaDe = (r: RespostaMinhasTarefas, chave = 'p1') => {
    const linha = telaDaFila(r, 'ana', 'coordenacao', HOJE, CATALOGO, 'coord')
      .grupos.flatMap((g) => g.linhas)
      .find((l) => l.chave === chave)
    if (!linha) throw new Error(`linha ${chave} não está na tela`)
    return linha
  }
  const dono = 'Este serviço é de Ana Exemplo. Se precisar, desfaça a conclusão na janela do job.'
  const preparacao = (): RespostaMinhasTarefas => {
    const r = resposta(job({ itens: [item([arquivo('a1', 0)])], partes: [parte('p1', 'e1', iniciada)] }))
    return { ...r, tipos_etapa: r.tipos_etapa.map((t) => ({ ...t, exige_palavras: true })) }
  }

  it('sem palavras: diz de quem é e que não se desfaz', () => {
    const r = comParte(iniciada)
    expect(confirmacaoDaConclusao(r, 'ana', 'coord', linhaDe(r), {})).toEqual({
      avisos: [dono],
      contagens: [],
      botao: 'Confirmar: concluir por Ana Exemplo',
    })
  })

  it('na própria lista não pede confirmação', () => {
    const r = comParte(iniciada)
    expect(confirmacaoDaConclusao(r, 'ana', 'ana', linhaDe(r), {})).toBeNull()
  })

  it('preparação: mostra que a contagem sugerida será gravada como real', () => {
    const r = preparacao()
    const c = confirmacaoDaConclusao(r, 'ana', 'coord', linhaDe(r), {})
    expect(c?.contagens).toEqual(['Doc. 01: 100 palavras (sugestão)'])
    expect(c?.avisos).toEqual([
      dono,
      'A contagem sugerida será gravada como a contagem real. Confira antes de confirmar.',
    ])
  })

  it('preparação com o número digitado: não chama de sugestão', () => {
    const r = preparacao()
    const c = confirmacaoDaConclusao(r, 'ana', 'coord', linhaDe(r), { 'p1:a1': '1250' })
    expect(c?.contagens).toEqual(['Doc. 01: 1.250 palavras'])
    expect(c?.avisos).toEqual([dono, 'A contagem informada será gravada como a contagem real.'])
  })

  it('revisão em que o revisor também finaliza: avisa que a finalização vai junto', () => {
    const r = resposta(
      job({
        etapas: [{ ...etapa('e1', 1, 'REV'), revisor_finaliza: true }, etapa('e2', 2, 'FIN')],
        partes: [parte('p1', 'e1', iniciada), parte('p2', 'e2')],
      }),
    )
    expect(confirmacaoDaConclusao(r, 'ana', 'coord', linhaDe(r), {})?.avisos).toEqual([
      dono,
      'A finalização também será concluída.',
    ])
  })

  it('na própria lista, a confirmação diz o que acontece e quanto tempo há para desfazer (T-148, T-181)', () => {
    const r = comParte(iniciada)
    const linha = linhaDe(r)
    expect(confirmacaoDoProprioServico(r, 'ana', linha, {}, 60)).toEqual({
      avisos: ['O serviço sai da sua lista. Você tem 57 segundos para desfazer.'],
      contagens: [],
      botao: `Concluir ${linha.sigla}`,
    })
    // O tempo em que o botão fica na tela (a janela menos a margem) aparece no texto; sem ele, o texto não promete número.
    expect(confirmacaoDoProprioServico(r, 'ana', linha, {}, 30)?.avisos[0]).toBe(
      'O serviço sai da sua lista. Você tem 27 segundos para desfazer.',
    )
    expect(confirmacaoDoProprioServico(r, 'ana', linha, {})?.avisos[0]).toBe(
      'O serviço sai da sua lista. Logo depois de concluir, dá para desfazer pelo aviso.',
    )
  })

  it('na própria lista, mostra a contagem que será gravada', () => {
    const r = preparacao()
    const c = confirmacaoDoProprioServico(r, 'ana', linhaDe(r), { 'p1:a1': '1250' })
    expect(c?.contagens).toEqual(['Doc. 01: 1.250 palavras'])
    expect(c?.avisos.at(-1)).toBe('A contagem informada será gravada como a contagem real.')
  })

  it('na própria lista, o serviço que saiu da lista não tem o que confirmar', () => {
    const r = comParte(iniciada)
    expect(confirmacaoDoProprioServico(r, 'ana', { ...linhaDe(r), chave: 'p9' }, {})).toBeNull()
  })

  it('serviço que saiu da lista não tem o que confirmar', () => {
    const r = comParte(iniciada)
    expect(confirmacaoDaConclusao(r, 'ana', 'coord', { ...linhaDe(r), chave: 'p9' }, {})).toBeNull()
  })
})

describe('textos da lista', () => {
  it('na própria lista ficam como em "Meus serviços"', () => {
    expect(textosDaLista(true)).toEqual({ tituloDoPrazo: 'Seu prazo' })
  })

  it('na lista de outra pessoa não há "seu" nem "você"', () => {
    const textos = textosDaLista(false)
    expect(textos.tituloDoPrazo).toBe('Prazo')
    expect(JSON.stringify(textos)).not.toMatch(/você|Seu /)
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

  it('nenhum nome de outra pessoa (T-124 D3); quem olha vê "você" onde é ela', () => {
    expect(esperas('coord')).toEqual(['Aguardando tradução (você)', 'Aguardando revisão'])
  })

  it('sem informar quem olha, vale a própria pessoa (Meus serviços)', () => {
    expect(esperas()).toEqual(['Aguardando tradução', 'Aguardando revisão (você)'])
  })
})
