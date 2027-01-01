import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MSG_JANELA_DE_DESFAZER } from '../configuracao'
import {
  aindaOferece,
  bloqueiosDoDesfazer,
  confirmacaoDeDesfazer,
  dentroDaJanela,
  desfazerDaParte,
  type EntradaDaParteDoJob,
  type EntradaDosBloqueios,
  type EtapaParaDesfazer,
  etapasParaDesfazer,
  etapasSeguintesComecadas,
  finsJuntasComAParte,
  instanteDeEncerrar,
  MARGEM_DA_TELA_S,
  MSG_DESFAZER,
  msgEtapaSeguinte,
  type ParteParaDesfazer,
  partesComPagamentoQueImpede,
  quemPodeDesfazer,
  segundosComBotao,
  segundosRestantes,
  textoDaJanela,
} from './desfazerConclusao'

const T0 = '2026-12-16T15:00:00.000Z'
const apos = (s: number) => new Date(Date.parse(T0) + s * 1000)

describe('janela do executor (R2)', () => {
  it('59 e 61 segundos depois, com 60 de janela', () => {
    expect(dentroDaJanela(T0, apos(59), 60)).toBe(true)
    expect(dentroDaJanela(T0, apos(61), 60)).toBe(false)
  })

  it('exatamente no limite ainda vale (o banco compara com "maior que")', () => {
    expect(dentroDaJanela(T0, apos(60), 60)).toBe(true)
    expect(dentroDaJanela(T0, apos(60.001), 60)).toBe(false)
  })

  it('vale com as janelas mínima e máxima do banco (10 s e 600 s)', () => {
    expect(dentroDaJanela(T0, apos(10), 10)).toBe(true)
    expect(dentroDaJanela(T0, apos(11), 10)).toBe(false)
    expect(dentroDaJanela(T0, apos(600), 600)).toBe(true)
    expect(dentroDaJanela(T0, apos(601), 600)).toBe(false)
  })

  it('segundos restantes: arredonda para cima e nunca passa de 0', () => {
    expect(segundosRestantes(T0, apos(0), 60)).toBe(60)
    expect(segundosRestantes(T0, apos(0.2), 60)).toBe(60)
    expect(segundosRestantes(T0, apos(1.5), 60)).toBe(59)
    expect(segundosRestantes(T0, apos(60), 60)).toBe(0)
    expect(segundosRestantes(T0, apos(500), 60)).toBe(0)
  })

  it('relógio da tela atrasado: não promete mais que a janela inteira', () => {
    expect(segundosRestantes(T0, apos(-30), 60)).toBe(60)
    expect(dentroDaJanela(T0, apos(-30), 60)).toBe(true)
  })

  it('o texto cita o tempo em que o botão fica na tela: a janela menos a margem', () => {
    expect(segundosComBotao(60)).toBe(57)
    expect(segundosComBotao(10)).toBe(7)
    expect(instanteDeEncerrar(T0, 60) - Date.parse(T0)).toBe(segundosComBotao(60) * 1000)
  })

  it('a tela esconde o botão 3 segundos antes do fim', () => {
    expect(MARGEM_DA_TELA_S).toBe(3)
    expect(instanteDeEncerrar(T0, 60)).toBe(Date.parse(T0) + 57_000)
    expect(aindaOferece(T0, apos(56), 60)).toBe(true)
    expect(aindaOferece(T0, apos(57), 60)).toBe(false)
    // O que a tela some antes ainda valeria no banco (a margem é só segurança).
    expect(dentroDaJanela(T0, apos(58), 60)).toBe(true)
  })

  it('janela menor que a margem esconde na hora, nunca antes da conclusão', () => {
    expect(instanteDeEncerrar(T0, 2)).toBe(Date.parse(T0))
  })

  it('duração zero, negativa ou quebrada não existe (o banco limita de 10 a 600)', () => {
    expect(() => dentroDaJanela(T0, T0, 0)).toThrow()
    expect(() => segundosRestantes(T0, T0, -5)).toThrow()
    expect(() => instanteDeEncerrar(T0, 1.5)).toThrow()
    expect(() => dentroDaJanela('ontem', T0, 60)).toThrow()
  })

  it('escreve a duração para a tela', () => {
    expect(textoDaJanela(10)).toBe('10 segundos')
    expect(textoDaJanela(30)).toBe('30 segundos')
    expect(textoDaJanela(60)).toBe('1 minuto')
    expect(textoDaJanela(90)).toBe('1 minuto e 30 segundos')
    expect(textoDaJanela(120)).toBe('2 minutos')
    expect(textoDaJanela(601)).toBe('10 minutos e 1 segundo')
    expect(() => textoDaJanela(0)).toThrow()
  })
})

describe('quem pode desfazer (R1)', () => {
  const base = {
    pessoaId: 'ana',
    concluidaPor: 'ana',
    concluidaEm: T0,
    agora: apos(30),
    janelaSegundos: 60,
  }

  it('o executor desfaz a própria conclusão dentro da janela', () => {
    expect(quemPodeDesfazer({ ...base, perfil: 'executor' })).toEqual({ pode: true })
  })

  it('o executor, depois da janela, fica para a coordenação', () => {
    expect(quemPodeDesfazer({ ...base, perfil: 'executor', agora: apos(61) })).toEqual({
      pode: false,
      motivo: MSG_DESFAZER.tempoAcabou,
    })
  })

  it('o executor não desfaz a conclusão que a coordenação fez nem a de outra pessoa', () => {
    expect(quemPodeDesfazer({ ...base, perfil: 'executor', concluidaPor: 'fernanda' })).toEqual({
      pode: false,
      motivo: MSG_DESFAZER.naoFoiVoce,
    })
  })

  it('a coordenação desfaz de qualquer perfil de executor, interno ou externo, a qualquer momento', () => {
    for (const concluidaPor of ['ana', 'externo-1', 'fernanda']) {
      expect(
        quemPodeDesfazer({
          ...base,
          perfil: 'coordenacao',
          pessoaId: 'fernanda',
          concluidaPor,
          agora: apos(3 * 24 * 3600),
        }),
      ).toEqual({ pode: true })
    }
  })

  it('comercial, financeiro, visitante (sem perfil) e login desativado nunca desfazem', () => {
    for (const perfil of ['comercial', 'financeiro'] as const) {
      expect(quemPodeDesfazer({ ...base, perfil })).toEqual({ pode: false, motivo: MSG_DESFAZER.semPermissao })
    }
    expect(quemPodeDesfazer({ ...base, perfil: null })).toEqual({ pode: false, motivo: MSG_DESFAZER.semPermissao })
    expect(quemPodeDesfazer({ ...base, perfil: 'executor', pessoaId: null })).toEqual({
      pode: false,
      motivo: MSG_DESFAZER.semPermissao,
    })
  })
})

// ---------------------------------------------------------------------------
// Etapas

const parte = (id: string, o: Partial<ParteParaDesfazer> = {}): ParteParaDesfazer => ({
  id,
  numero: 1,
  iniciada: false,
  concluidaEm: null,
  concluidaPor: null,
  arquivoIds: [],
  ...o,
})
const etapa = (id: string, etapaCod: string, ordem: number, o: Partial<EtapaParaDesfazer> = {}): EtapaParaDesfazer => ({
  id,
  etapaCod,
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem,
  revisorFinaliza: false,
  partes: [parte(`${id}-p1`)],
  ...o,
})
const feita = (id: string, por = 'ana', em = T0, o: Partial<ParteParaDesfazer> = {}) =>
  parte(id, { iniciada: true, concluidaEm: em, concluidaPor: por, ...o })

describe('etapa seguinte já começou (R3)', () => {
  it('nada começou depois: vazio', () => {
    const etapas = [etapa('e1', 'TRD', 1, { partes: [feita('p1')] }), etapa('e2', 'REV', 2)]
    expect(etapasSeguintesComecadas(etapas, 'p1')).toEqual([])
  })

  it('seguinte iniciada, concluída e não iniciada', () => {
    const base = (seguinte: ParteParaDesfazer) => [
      etapa('e1', 'TRD', 1, { partes: [feita('p1')] }),
      etapa('e2', 'REV', 2, { partes: [seguinte] }),
    ]
    expect(etapasSeguintesComecadas(base(parte('q', { iniciada: true })), 'p1')).toEqual(['REV'])
    expect(etapasSeguintesComecadas(base(feita('q')), 'p1')).toEqual(['REV'])
    expect(etapasSeguintesComecadas(base(parte('q')), 'p1')).toEqual([])
  })

  it('a etapa anterior, a removida e a de outra cadeia não contam', () => {
    const etapas = [
      etapa('e0', 'PR SIM', 1, { partes: [feita('p0')] }),
      etapa('e1', 'TRD', 2, { partes: [feita('p1')] }),
      etapa('e2', 'REV', 3, { removida: true, partes: [feita('q2')] }),
      etapa('e3', 'REV', 4, { cadeia: 2, partes: [feita('q3')] }),
    ]
    expect(etapasSeguintesComecadas(etapas, 'p1')).toEqual([])
  })

  it('outro destino do mesmo serviço não conta; a preparação vale para todos os destinos', () => {
    const etapas = [
      etapa('e0', 'PR SIM', 1, { destinoId: null, partes: [feita('p0')] }),
      etapa('e1', 'TRD', 2, { destinoId: 'd1', partes: [feita('p1')] }),
      etapa('e2', 'REV', 3, { destinoId: 'd2', partes: [feita('q2')] }),
    ]
    expect(etapasSeguintesComecadas(etapas, 'p1')).toEqual([])
    expect(etapasSeguintesComecadas(etapas, 'p0')).toEqual(['TRD', 'REV'])
  })

  it('por documento: a REV do documento 2 iniciada não bloqueia desfazer a TRD do documento 1', () => {
    const etapas = [
      etapa('e1', 'TRD', 1, {
        partes: [feita('t1', 'ana', T0, { arquivoIds: ['a1'] }), parte('t2', { arquivoIds: ['a2'] })],
      }),
      etapa('e2', 'REV', 2, {
        partes: [parte('r1', { arquivoIds: ['a1'] }), parte('r2', { arquivoIds: ['a2'], iniciada: true })],
      }),
    ]
    expect(etapasSeguintesComecadas(etapas, 't1')).toEqual([])
    // Já a REV do mesmo documento iniciada bloqueia.
    etapas[1].partes = [parte('r1', { arquivoIds: ['a1'], iniciada: true }), parte('r2', { arquivoIds: ['a2'] })]
    expect(etapasSeguintesComecadas(etapas, 't1')).toEqual(['REV'])
  })

  it('seguinte sem divisão (cobre o serviço todo) e parte sem arquivos (qualquer parte conta)', () => {
    const doc1 = [
      etapa('e1', 'TRD', 1, { partes: [feita('t1', 'ana', T0, { arquivoIds: ['a1'] })] }),
      etapa('e2', 'REV', 2, { partes: [parte('r', { iniciada: true })] }),
    ]
    expect(etapasSeguintesComecadas(doc1, 't1')).toEqual(['REV'])
    const semArquivos = [
      etapa('e1', 'TRD', 1, { partes: [feita('t1')] }),
      etapa('e2', 'REV', 2, { partes: [parte('r1', { arquivoIds: ['a9'], iniciada: true })] }),
    ]
    expect(etapasSeguintesComecadas(semArquivos, 't1')).toEqual(['REV'])
  })

  it('parte inexistente: erro', () => {
    expect(() => etapasSeguintesComecadas([etapa('e1', 'TRD', 1)], 'x')).toThrow('Parte não encontrada.')
  })
})

describe('FIN concluída junto com a REV (R5)', () => {
  const cadeia = (fin: ParteParaDesfazer, revisorFinaliza = true) => [
    etapa('e1', 'TRD', 1, { partes: [feita('t1', 'ana', '2026-12-16T14:00:00.000Z')] }),
    etapa('e2', 'REV', 2, { revisorFinaliza, partes: [feita('r1', 'beto')] }),
    etapa('e3', 'FIN', 3, { partes: [fin] }),
  ]

  it('a FIN concluída no mesmo instante e pela mesma pessoa vai junto e não bloqueia', () => {
    const etapas = cadeia(feita('f1', 'beto'))
    expect(finsJuntasComAParte(etapas, 'r1')).toEqual(['f1'])
    expect(etapasSeguintesComecadas(etapas, 'r1')).toEqual([])
  })

  it('a FIN mexida depois (outro instante ou outra pessoa) bloqueia', () => {
    const depois = cadeia(feita('f1', 'beto', '2026-12-16T15:10:00.000Z'))
    expect(finsJuntasComAParte(depois, 'r1')).toEqual([])
    expect(etapasSeguintesComecadas(depois, 'r1')).toEqual(['FIN'])
    const outra = cadeia(feita('f1', 'fernanda'))
    expect(etapasSeguintesComecadas(outra, 'r1')).toEqual(['FIN'])
  })

  it('FIN só iniciada (sem conclusão junto) bloqueia', () => {
    expect(etapasSeguintesComecadas(cadeia(parte('f1', { iniciada: true })), 'r1')).toEqual(['FIN'])
  })

  it('sem "o revisor também finaliza", a FIN concluída é etapa seguinte comum', () => {
    const etapas = cadeia(feita('f1', 'beto'), false)
    expect(finsJuntasComAParte(etapas, 'r1')).toEqual([])
    expect(etapasSeguintesComecadas(etapas, 'r1')).toEqual(['FIN'])
  })

  it('a TRD e as partes abertas nunca têm FIN junta', () => {
    const etapas = cadeia(feita('f1', 'beto'))
    expect(finsJuntasComAParte(etapas, 't1')).toEqual([])
    expect(finsJuntasComAParte(cadeia(parte('f1')), 'r1')).toEqual([])
  })

  it('a FIN depois de outra REV ou TRD do grupo não é a do revisor', () => {
    const etapas = [
      etapa('e1', 'REV', 1, { revisorFinaliza: true, partes: [feita('r1', 'beto')] }),
      etapa('e2', 'TRD', 2, { partes: [parte('t')] }),
      etapa('e3', 'FIN', 3, { partes: [feita('f1', 'beto')] }),
    ]
    expect(finsJuntasComAParte(etapas, 'r1')).toEqual([])
  })
})

describe('bloqueios do desfazer (R3)', () => {
  const livre: EntradaDosBloqueios = {
    perfil: 'coordenacao',
    jobDesfeito: false,
    jobCancelado: false,
    jobLiberado: false,
    notaEmVigor: false,
    etapaComErros: false,
    pagamentoEmVigor: false,
    etapasSeguintes: [],
    aprovacaoMarcada: false,
  }

  it('nada impede: lista vazia', () => {
    expect(bloqueiosDoDesfazer(livre)).toEqual([])
  })

  it('pagamento em vigor bloqueia; estornado (sem pagamento em vigor) libera', () => {
    expect(bloqueiosDoDesfazer({ ...livre, pagamentoEmVigor: true })).toEqual([MSG_DESFAZER.pago])
    expect(bloqueiosDoDesfazer({ ...livre, pagamentoEmVigor: false })).toEqual([])
  })

  it('etapa seguinte começada: a frase cita a sigla', () => {
    expect(bloqueiosDoDesfazer({ ...livre, etapasSeguintes: ['REV', 'FIN'] })).toEqual([msgEtapaSeguinte('REV')])
    expect(msgEtapaSeguinte('REV')).toBe(
      'A etapa seguinte (REV) já foi iniciada ou concluída. Não dá para desfazer esta conclusão.',
    )
  })

  it('job liberado, cancelado ou desfeito, e job com nota', () => {
    expect(bloqueiosDoDesfazer({ ...livre, jobLiberado: true })).toEqual([MSG_DESFAZER.jobLiberado])
    expect(bloqueiosDoDesfazer({ ...livre, jobCancelado: true })).toEqual([MSG_DESFAZER.jobCancelado])
    expect(bloqueiosDoDesfazer({ ...livre, jobDesfeito: true })).toEqual([MSG_DESFAZER.jobDesfeito])
    expect(bloqueiosDoDesfazer({ ...livre, notaEmVigor: true })).toEqual([MSG_DESFAZER.nota])
  })

  it('etapa concluída "com erros": manda usar "Desfazer correção"', () => {
    const m = bloqueiosDoDesfazer({ ...livre, etapaComErros: true })
    expect(m).toEqual([MSG_DESFAZER.comErros])
    expect(m[0]).toContain('Desfazer correção')
  })

  it('aprovação do pagamento marcada: o executor recusa, a coordenação desfaz', () => {
    expect(bloqueiosDoDesfazer({ ...livre, perfil: 'executor', aprovacaoMarcada: true })).toEqual([
      MSG_DESFAZER.aprovacao,
    ])
    expect(bloqueiosDoDesfazer({ ...livre, perfil: 'coordenacao', aprovacaoMarcada: true })).toEqual([])
  })

  it('a coordenação não força nenhum bloqueio de efeito já acontecido', () => {
    const tudo = bloqueiosDoDesfazer({
      ...livre,
      perfil: 'coordenacao',
      jobLiberado: true,
      pagamentoEmVigor: true,
      etapasSeguintes: ['REV'],
    })
    expect(tudo).toHaveLength(3)
  })

  it('vários motivos: todos, na mesma ordem em que o banco os confere', () => {
    expect(
      bloqueiosDoDesfazer({
        perfil: 'executor',
        jobDesfeito: true,
        jobCancelado: true,
        jobLiberado: true,
        notaEmVigor: true,
        etapaComErros: true,
        pagamentoEmVigor: true,
        etapasSeguintes: ['REV'],
        aprovacaoMarcada: true,
      }),
    ).toEqual([
      MSG_DESFAZER.jobDesfeito,
      MSG_DESFAZER.jobCancelado,
      MSG_DESFAZER.jobLiberado,
      MSG_DESFAZER.nota,
      MSG_DESFAZER.comErros,
      MSG_DESFAZER.pago,
      msgEtapaSeguinte('REV'),
      MSG_DESFAZER.aprovacao,
    ])
  })

  it('o job em stand by e a etapa removida não impedem (R9: não há prazo novo)', () => {
    // O stand by nem é uma entrada: desfazer vale com o job parado.
    expect(Object.keys(livre)).not.toContain('emStandBy')
    const etapas = [
      etapa('e1', 'TRD', 1, { partes: [feita('p1')] }),
      etapa('e2', 'REV', 2, { removida: true, partes: [feita('q')] }),
    ]
    expect(etapasSeguintesComecadas(etapas, 'p1')).toEqual([])
  })
})

describe('confirmação da coordenação', () => {
  const base = {
    etapaCod: 'TRD',
    nomeDoExecutor: 'Ana',
    jaIniciada: true,
    finJunto: false,
    jobPronto: false,
    aprovacaoMarcada: false,
    palavrasPassadasAdiante: false,
    avisaExecutor: false,
  }

  it('o caso simples diz só para onde a parte volta', () => {
    const c = confirmacaoDeDesfazer(base)
    expect(c.titulo).toBe('Desfazer a conclusão?')
    expect(c.botao).toBe('Desfazer conclusão')
    expect(c.linhas).toEqual([
      'TRD volta para a lista de Ana, em andamento.',
      'A data da conclusão e o total de palavras contado são apagados.',
    ])
  })

  it('concluída direto pela coordenação, sem início: volta a "não iniciada"', () => {
    expect(confirmacaoDeDesfazer({ ...base, jaIniciada: false, rotuloDaParte: 'doc. 01' }).linhas[0]).toBe(
      'TRD (doc. 01) volta para a lista de Ana, ainda não iniciada.',
    )
  })

  it('cada efeito aparece quando existe', () => {
    const c = confirmacaoDeDesfazer({
      ...base,
      etapaCod: 'REV',
      finJunto: true,
      jobPronto: true,
      aprovacaoMarcada: true,
      palavrasPassadasAdiante: true,
      avisaExecutor: true,
    })
    expect(c.linhas).toEqual([
      'REV volta para a lista de Ana, em andamento.',
      'A data da conclusão e o total de palavras contado são apagados.',
      'A finalização, concluída junto com a revisão, também volta.',
      'O job deixa de estar disponível para liberar ao cliente.',
      'A marcação "Cliente aprovou" deste serviço é zerada.',
      'As palavras já passadas para as etapas seguintes não mudam. Se for concluído de novo com outro número, corrija na janela do job.',
      'Ana recebe um aviso.',
    ])
  })
})

describe('as frases são as do banco', () => {
  const sql = readFileSync(
    resolve(__dirname, '../../../supabase/migrations/20261217100100_desfazer_conclusao.sql'),
    'utf8',
  )

  // A versão que vale de desfazer_conclusao (T-198 a redefiniu; o tempo para desfazer continua na migração da T-181).
  const funcao = readFileSync(
    resolve(__dirname, '../../../supabase/migrations/20261230210000_pagamento_adiantado_a_tradutor.sql'),
    'utf8',
  )

  it('cada frase do domínio está escrita na função desfazer_conclusao', () => {
    for (const frase of Object.values(MSG_DESFAZER)) {
      // As frases do estado do job vêm de parte_para_trabalho (20261207100000); as demais, desta migração.
      if (
        [MSG_DESFAZER.jobDesfeito, MSG_DESFAZER.jobCancelado, MSG_DESFAZER.jobLiberado].includes(
          frase as typeof MSG_DESFAZER.jobDesfeito,
        )
      ) {
        const base = readFileSync(
          resolve(__dirname, '../../../supabase/migrations/20261207100000_trabalho_executor.sql'),
          'utf8',
        )
        expect(base).toContain(frase)
      } else {
        expect(funcao).toContain(frase)
      }
    }
    expect(funcao).toContain('A etapa seguinte (%) já foi iniciada ou concluída. Não dá para desfazer esta conclusão.')
  })

  it('as frases do tempo para desfazer estão em salvar_janela_desfazer_conclusao', () => {
    expect(sql).toContain(MSG_JANELA_DE_DESFAZER.informe)
    expect(sql).toContain(MSG_JANELA_DE_DESFAZER.faixa)
  })
})

describe('botão "Desfazer conclusão" da janela do job', () => {
  const parteDaFila = (id: string, o: Record<string, unknown> = {}) => ({
    id,
    executorId: 'ana',
    executorExterno: false,
    iniciada: true,
    pausada: false,
    concluida: false,
    numero: 1,
    arquivoIds: [] as string[],
    parcialNumero: null,
    prazo: null,
    hora: null,
    palavras: null,
    priorizadaEm: null,
    iniciadaEm: '2026-12-16T13:00:00.000Z' as string | null,
    concluidaEm: null as string | null,
    palavrasContadas: null as number | null,
    ...o,
  })
  const etapaDaFila = (id: string, cod: string, ordem: number, partes: ReturnType<typeof parteDaFila>[], o = {}) => ({
    id,
    etapaCod: cod,
    itemId: 'i1',
    destinoId: 'd1',
    cadeia: 1,
    ordem,
    revisaoParalela: false,
    revisorFinaliza: false,
    rodada: 1,
    correcao: false,
    contaEmTarefas: true,
    mostraImagens: false,
    palavrasPadrao: null,
    partes,
    ...o,
  })
  const concluidaNaFila = (id: string, o = {}) => parteDaFila(id, { concluida: true, concluidaEm: T0, ...o })
  const entrada = (
    o: Partial<EntradaDaParteDoJob> = {},
    etapas = [etapaDaFila('e1', 'TRD', 1, [concluidaNaFila('p1')])],
  ) =>
    ({
      notaEmVigor: false,
      fila: { etapas, liberado: false, cancelado: false, prontoMarcado: false },
      concluidasPor: new Map([
        ['p1', 'ana'],
        ['f1', 'ana'],
      ]),
      parteId: 'p1',
      perfil: 'coordenacao',
      quemDesfazId: 'coord',
      pagas: new Set<string>(),
      aprovadas: new Set<string>(),
      executor: { id: 'ana', nome: 'Ana', interno: true },
      rotuloDaParte: null,
      ...o,
    }) as EntradaDaParteDoJob

  it('traduz a fila do job para as etapas, com quem concluiu', () => {
    const [e] = etapasParaDesfazer(entrada().fila, new Map([['p1', 'ana']]))
    expect(e.partes[0]).toMatchObject({ id: 'p1', iniciada: true, concluidaEm: T0, concluidaPor: 'ana' })
  })

  it('só a coordenação vê o botão', () => {
    for (const perfil of ['comercial', 'financeiro', 'executor', null] as const) {
      expect(desfazerDaParte(entrada({ perfil }))).toEqual({ oferece: false })
    }
    expect(desfazerDaParte(entrada()).oferece).toBe(true)
  })

  it('parte aberta ou de etapa removida não tem botão', () => {
    const aberta = [etapaDaFila('e1', 'TRD', 1, [parteDaFila('p1')])]
    expect(desfazerDaParte(entrada({}, aberta))).toEqual({ oferece: false })
    const removida = [etapaDaFila('e1', 'TRD', 1, [concluidaNaFila('p1')], { removida: true })]
    expect(desfazerDaParte(entrada({}, removida))).toEqual({ oferece: false })
  })

  it('o caso simples: botão ligado, sem motivos, e a confirmação diz o que muda', () => {
    const r = desfazerDaParte(entrada({ rotuloDaParte: 'Doc. 01' }))
    expect(r.oferece && r.motivos).toEqual([])
    expect(r.oferece && r.servico).toBe('TRD · Doc. 01')
    expect(r.oferece && r.confirmacao.linhas[0]).toBe('TRD (Doc. 01) volta para a lista de Ana, em andamento.')
    expect(r.oferece && r.confirmacao.linhas).toContain('Ana recebe um aviso.')
  })

  it('stand by não impede (R9)', () => {
    const e = entrada()
    const r = desfazerDaParte({ ...e, fila: { ...e.fila, emStandBy: true } as typeof e.fila })
    expect(r.oferece && r.motivos).toEqual([])
  })

  it('pagamento feito, job liberado e cancelado desligam com a frase do banco', () => {
    expect(desfazerDaParte(entrada({ pagas: new Set(['p1']) }))).toMatchObject({ motivos: [MSG_DESFAZER.pago] })
    const e = entrada()
    expect(desfazerDaParte({ ...e, fila: { ...e.fila, liberado: true } })).toMatchObject({
      motivos: [MSG_DESFAZER.jobLiberado],
    })
    expect(desfazerDaParte({ ...e, fila: { ...e.fila, cancelado: true } })).toMatchObject({
      motivos: [MSG_DESFAZER.jobCancelado],
    })
  })

  it('pagamento: só o registrado depois da conclusão impede; o adiantado, não (T-198)', () => {
    const { fila } = entrada()
    const impede = (registradoEm: string) => [...partesComPagamentoQueImpede(fila, new Map([['p1', registradoEm]]))]
    expect(impede(apos(-3600).toISOString())).toEqual([])
    expect(impede(T0)).toEqual(['p1'])
    expect(impede(apos(1).toISOString())).toEqual(['p1'])
    const adiantada = partesComPagamentoQueImpede(fila, new Map([['p1', apos(-1).toISOString()]]))
    expect(desfazerDaParte(entrada({ pagas: adiantada }))).toMatchObject({ motivos: [] })
    // Parte aberta (paga adiantado) e parte sem pagamento não entram.
    const aberta = { etapas: entrada({}, [etapaDaFila('e1', 'TRD', 1, [parteDaFila('p1')])]).fila.etapas }
    expect([...partesComPagamentoQueImpede(aberta, new Map([['p1', T0]]))]).toEqual([])
    expect([...partesComPagamentoQueImpede(fila, new Map())]).toEqual([])
  })

  it('job reaberto depois da liberação, mas com nota em vigor: desligado com a frase da nota', () => {
    // Liberado = falso (o job foi reaberto), mas a nota emitida continua valendo.
    expect(desfazerDaParte(entrada({ notaEmVigor: true }))).toMatchObject({ motivos: [MSG_DESFAZER.nota] })
    expect(desfazerDaParte(entrada({ notaEmVigor: false }))).toMatchObject({ motivos: [] })
  })

  it('etapa seguinte iniciada desliga; só aberta não', () => {
    const com = (seguinte: ReturnType<typeof parteDaFila>) => [
      etapaDaFila('e1', 'TRD', 1, [concluidaNaFila('p1')]),
      etapaDaFila('e2', 'REV', 2, [seguinte]),
    ]
    expect(desfazerDaParte(entrada({}, com(parteDaFila('q'))))).toMatchObject({ motivos: [msgEtapaSeguinte('REV')] })
    const naoIniciada = parteDaFila('q', { iniciada: false, iniciadaEm: null })
    expect(desfazerDaParte(entrada({}, com(naoIniciada)))).toMatchObject({ motivos: [] })
  })

  it('etapa concluída com erros manda usar "Desfazer correção"', () => {
    const etapas = [etapaDaFila('e1', 'REV', 1, [concluidaNaFila('p1')], { comErros: true })]
    expect(desfazerDaParte(entrada({}, etapas))).toMatchObject({ motivos: [MSG_DESFAZER.comErros] })
  })

  it('"Cliente aprovou" marcado não desliga para a coordenação; a confirmação diz que a marcação é zerada', () => {
    const r = desfazerDaParte(entrada({ aprovadas: new Set(['p1']) }))
    expect(r.oferece && r.motivos).toEqual([])
    expect(r.oferece && r.confirmacao.linhas).toContain('A marcação "Cliente aprovou" deste serviço é zerada.')
  })

  it('REV com a FIN concluída junto: a FIN volta, o pagamento da FIN impede, a FIN iniciada depois também', () => {
    const etapas = (fin: ReturnType<typeof parteDaFila>) => [
      etapaDaFila('e1', 'REV', 1, [concluidaNaFila('p1')], { revisorFinaliza: true }),
      etapaDaFila('e2', 'FIN', 2, [fin]),
    ]
    const junto = concluidaNaFila('f1')
    const r = desfazerDaParte(entrada({}, etapas(junto)))
    expect(r.oferece && r.motivos).toEqual([])
    expect(r.oferece && r.confirmacao.linhas).toContain('A finalização, concluída junto com a revisão, também volta.')
    expect(desfazerDaParte(entrada({ pagas: new Set(['f1']) }, etapas(junto)))).toMatchObject({
      motivos: [MSG_DESFAZER.pago],
    })
    const outroInstante = concluidaNaFila('f1', { concluidaEm: apos(5).toISOString() })
    expect(desfazerDaParte(entrada({}, etapas(outroInstante)))).toMatchObject({ motivos: [msgEtapaSeguinte('FIN')] })
  })

  it('parte concluída direto pela coordenação, sem início, volta a "ainda não iniciada"', () => {
    const etapas = [etapaDaFila('e1', 'TRD', 1, [concluidaNaFila('p1', { iniciada: false, iniciadaEm: null })])]
    const r = desfazerDaParte(entrada({}, etapas))
    expect(r.oferece && r.confirmacao.linhas[0]).toBe('TRD volta para a lista de Ana, ainda não iniciada.')
  })

  it('o aviso ao executor só cita quem tem login e não é quem desfaz', () => {
    const externo = desfazerDaParte(entrada({ executor: { id: 'ex', nome: 'Beto', interno: false } }))
    expect(externo.oferece && externo.confirmacao.linhas.some((l) => l.includes('recebe um aviso'))).toBe(false)
    const eu = desfazerDaParte(entrada({ quemDesfazId: 'ana' }))
    expect(eu.oferece && eu.confirmacao.linhas.some((l) => l.includes('recebe um aviso'))).toBe(false)
  })

  it('job pronto para liberar e palavras já passadas adiante aparecem na confirmação', () => {
    const etapas = [
      etapaDaFila('e1', 'PR SIM', 1, [concluidaNaFila('p1', { palavrasContadas: 120 })]),
      etapaDaFila('e2', 'TRD', 2, [parteDaFila('q', { iniciada: false, iniciadaEm: null })]),
    ]
    const e = entrada({}, etapas)
    const r = desfazerDaParte({ ...e, fila: { ...e.fila, prontoMarcado: true } })
    expect(r.oferece && r.confirmacao.linhas).toEqual(
      expect.arrayContaining([
        'O job deixa de estar disponível para liberar ao cliente.',
        expect.stringContaining('As palavras já passadas'),
      ]),
    )
  })
})
