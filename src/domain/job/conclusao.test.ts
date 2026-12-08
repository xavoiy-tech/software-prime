import { describe, expect, it } from 'vitest'
import { statusDoJob } from '../andamento'
import { FUNCOES_DO_TRABALHO, PERFIS_DO_TRABALHO } from '../trabalho'
import {
  definirExecutor,
  dividirEtapa,
  type EstadoDaAlocacao,
  type EtapaDaAlocacao,
  estadoInicial,
  type ItemDaAlocacao,
  type JobDaAlocacao,
  linhasDaAlocacao,
  NOTA_REVISOR_FINALIZA,
  type ParteDaAlocacao,
} from './alocacao'
import {
  acoesDeConclusao,
  acoesParaOEnvio,
  andamentoComMarcas,
  type ContextoDaConclusao,
  caixaDaEtapaDividida,
  caixaDaParte,
  camposDaConclusao,
  continuaParado,
  linhasComMarcas,
  type Marcas,
  MSG_PARADO_NAO_CONCLUI,
  MSG_SALVE_A_DIVISAO,
  marcasDepoisDaEdicao,
  mensagemDePalavras,
  TEXTO_DAS_CAIXAS,
} from './conclusao'
import type { PalavrasDigitadas } from './meusServicos'

// ---------------------------------------------------------------------------
// Construtores (nenhum nome real)

const V = '2026-12-01T12:00:00Z'
const EU = 'coord'
const FORA = 'externo'
const FORA2 = 'externo-2'
const COLEGA = 'interno'

const parte = (id: string, o: Partial<ParteDaAlocacao> = {}): ParteDaAlocacao => ({
  id,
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

const etapa = (id: string, etapaCod: string, ordem: number, o: Partial<EtapaDaAlocacao> = {}): EtapaDaAlocacao => ({
  id,
  etapaCod,
  itemId: 'i1',
  destinoId: 'd1',
  cadeia: 1,
  ordem,
  revisaoParalela: false,
  atualizadoEm: V,
  revisorFinaliza: false,
  rodada: 1,
  correcao: false,
  exigePalavras: false,
  replicaParcial: true,
  partes: [parte(`${id}-p1`)],
  ...o,
})

const ARQUIVOS = [
  { id: 'a1', nome: 'um.pdf', palavras: 100, paginas: 2 },
  { id: 'a2', nome: 'dois.pdf', palavras: 200, paginas: 3 },
  { id: 'a3', nome: 'tres.pdf', palavras: 300, paginas: 4 },
]

const item = (o: Partial<ItemDaAlocacao> = {}): ItemDaAlocacao => ({
  id: 'i1',
  rotulo: 'Tradução Simples',
  idiomaOrigem: 'en',
  juramentada: false,
  destinos: [{ id: 'd1', idioma: 'pt', fornecedorId: null }],
  arquivos: ARQUIVOS,
  ...o,
})

const job = (etapas: EtapaDaAlocacao[], o: Partial<JobDaAlocacao> = {}): JobDaAlocacao => ({
  liberado: false,
  cancelado: false,
  emStandBy: false,
  motivoStandBy: null,
  prontoMarcado: false,
  etapas,
  itens: [item()],
  ...o,
})

const preparacao = (o: Partial<EtapaDaAlocacao> = {}) =>
  etapa('pr', 'PR SIM', 1, { destinoId: null, exigePalavras: true, ...o })

const contexto = (o: Partial<ContextoDaConclusao> = {}): ContextoDaConclusao => ({
  perfil: 'coordenacao',
  pessoaId: EU,
  pessoas: new Map([
    [EU, { nome: 'Coordenadora Teste', tipo: 'INT' }],
    [FORA, { nome: 'Fornecedor Um', tipo: 'EXT' }],
    [FORA2, { nome: 'Fornecedor Dois', tipo: 'EXT' }],
    [COLEGA, { nome: 'Colega Teste', tipo: 'INT' }],
  ]),
  parado: false,
  concluidasEm: new Map(),
  ...o,
})

const marcas = (...x: [string, boolean][]): Marcas => new Map(x)

const caixa = (e: EstadoDaAlocacao, parteId: string, m: Marcas = marcas(), c = contexto()) => {
  const r = caixaDaParte(e, e, m, c, parteId)
  if (!r) throw new Error(`parte ${parteId} não encontrada`)
  return r
}

const acoes = (e: EstadoDaAlocacao, m: Marcas, d: PalavrasDigitadas = {}, c = contexto()) =>
  acoesDeConclusao(e, e, m, d, c)

const lista = (e: EstadoDaAlocacao, m: Marcas, d: PalavrasDigitadas = {}, c = contexto()) => {
  const r = acoes(e, m, d, c)
  if (!r.ok) throw new Error(r.erro)
  return r.valor.map((a) => `${a.acao}:${a.parteId}`)
}

/** TRD → REV (revisor finaliza) → FIN. */
const comRevisorFinaliza = (rev: Partial<EtapaDaAlocacao> = {}, fin: Partial<ParteDaAlocacao> = {}) =>
  estadoInicial(
    job([
      etapa('trd', 'TRD', 1, { partes: [parte('trd-p1', { concluida: true })] }),
      etapa('rev', 'REV', 2, { revisorFinaliza: true, ...rev }),
      etapa('fin', 'FIN', 3, { partes: [parte('fin-p1', fin)] }),
    ]),
  )

// ---------------------------------------------------------------------------

describe('convivência com a divisão (contrato da T-71 C)', () => {
  const doisServicos = () =>
    estadoInicial(
      job([
        etapa('trd', 'TRD', 1, { partes: [parte('trd-p1', { executorId: FORA })] }),
        etapa('rev', 'REV', 2, { partes: [parte('rev-p1', { executorId: FORA2 })] }),
      ]),
    )

  it('etapa com marca pendente não oferece Dividir nem Parciais; as outras seguem iguais', () => {
    const e = doisServicos()
    const linhas = linhasDaAlocacao(e)
    expect(linhas.map((l) => [l.podeDividir, l.podeParciais])).toEqual([
      [true, true],
      [true, true],
    ])
    const comMarca = linhasComMarcas(linhas, e, marcas(['trd-p1', true]))
    expect(comMarca.map((l) => [l.id, l.podeDividir, l.podeParciais])).toEqual([
      ['trd', false, false],
      ['rev', true, true],
    ])
    expect(comMarca[1]).toBe(linhas[1])
    expect(linhasComMarcas(linhas, e, marcas())).toEqual(linhas)
  })

  it('escolher outro executor descarta a marca e volta a oferecer Dividir', () => {
    const antes = doisServicos()
    const depois = definirExecutor(antes, 'trd-p1', FORA2)
    const m = marcasDepoisDaEdicao(marcas(['trd-p1', true]), antes, depois)
    expect(linhasComMarcas(linhasDaAlocacao(depois), depois, m)[0].podeDividir).toBe(true)
  })

  it('parte criada pela divisão ainda não salva: caixa desligada', () => {
    const e = doisServicos()
    const dividido = dividirEtapa(e, 'trd')
    const nova = dividido.etapas[0].partes[1]
    expect(nova.nova).toBe(true)
    const c = caixaDaParte(e, dividido, marcas(), contexto(), nova.id)
    expect(c).toMatchObject({ habilitada: false, marcada: false, dica: MSG_SALVE_A_DIVISAO })
  })
})

describe('quem pode', () => {
  it('reabrir e salvar conclusões: só a coordenação', () => {
    expect(FUNCOES_DO_TRABALHO).toContain('reabrir_parte')
    expect(FUNCOES_DO_TRABALHO).toContain('salvar_conclusoes')
    expect(PERFIS_DO_TRABALHO.reabrir_parte).toEqual(['coordenacao'])
    expect(PERFIS_DO_TRABALHO.salvar_conclusoes).toEqual(['coordenacao'])
  })
})

describe('caixa "concluído"', () => {
  const um = (o: Partial<ParteDaAlocacao>, j: Partial<JobDaAlocacao> = {}) =>
    estadoInicial(job([etapa('trd', 'TRD', 1, { partes: [parte('p', o)] })], j))

  it('externo e a própria coordenação: ligada', () => {
    expect(caixa(um({}), 'p')).toEqual({
      marcada: false,
      habilitada: true,
      dica: 'Executor externo: marque quando ele entregar',
    })
    expect(caixa(um({ executorId: EU }), 'p')).toEqual({
      marcada: false,
      habilitada: true,
      dica: 'Marque quando você concluir',
    })
  })

  it('interno de outra pessoa e sem executor: desligada, mesmo com marca', () => {
    expect(caixa(um({ executorId: COLEGA }), 'p', marcas(['p', true]))).toEqual({
      marcada: false,
      habilitada: false,
      dica: 'Será marcado quando Colega Teste concluir em Meus serviços',
    })
    expect(caixa(um({ executorId: null }), 'p', marcas(['p', true]))).toEqual({
      marcada: false,
      habilitada: false,
      dica: 'Sem executor',
    })
  })

  it('concluída: marcada, com quem e quando; a de interno alheio não se desmarca', () => {
    const c = contexto({ concluidasEm: new Map([['p', '2026-12-03T15:00:00Z']]) })
    expect(caixa(um({ concluida: true }), 'p', marcas(), c)).toEqual({
      marcada: true,
      habilitada: true,
      dica: 'Concluído por Fornecedor Um em 03/12',
    })
    expect(caixa(um({ concluida: true, executorId: COLEGA }), 'p', marcas(['p', false]), c)).toEqual({
      marcada: true,
      habilitada: false,
      dica: 'Concluído por Colega Teste em 03/12',
    })
    expect(caixa(um({ concluida: true }), 'p', marcas(['p', false]), c).marcada).toBe(false)
  })

  it('data da conclusão no fuso de São Paulo', () => {
    const em = (instante: string) =>
      caixa(um({ concluida: true }), 'p', marcas(), contexto({ concluidasEm: new Map([['p', instante]]) })).dica
    expect(em('2026-12-06T02:50:00Z')).toBe('Concluído por Fornecedor Um em 05/12')
    expect(em('2026-12-06T03:10:00Z')).toBe('Concluído por Fornecedor Um em 06/12')
  })

  it('job liberado, cancelado ou quem não é coordenação: só para ver', () => {
    expect(caixa(um({}, { liberado: true }), 'p').habilitada).toBe(false)
    expect(caixa(um({}, { cancelado: true }), 'p').habilitada).toBe(false)
    for (const perfil of ['comercial', 'financeiro', 'executor', null] as const) {
      expect(caixa(um({}), 'p', marcas(), contexto({ perfil })).habilitada).toBe(false)
    }
  })

  it('stand by: não deixa marcar, deixa desmarcar', () => {
    const c = contexto({ parado: true })
    expect(caixa(um({}), 'p', marcas(['p', true]), c)).toEqual({
      marcada: false,
      habilitada: false,
      dica: MSG_PARADO_NAO_CONCLUI,
    })
    expect(caixa(um({ concluida: true }), 'p', marcas(['p', false]), c)).toMatchObject({
      marcada: false,
      habilitada: true,
    })
  })

  it('só continua parado o job em stand by que não está saindo dele', () => {
    expect(continuaParado(true, true)).toBe(true)
    expect(continuaParado(true, false)).toBe(false)
    expect(continuaParado(false, true)).toBe(false)
  })

  it('parte criada na tela e ainda não salva: desligada', () => {
    const lido = estadoInicial(job([etapa('trd', 'TRD', 1, { partes: [parte('p')] })]))
    const dividido = dividirEtapa(lido, 'trd')
    const partes = dividido.etapas[0].partes
    expect(partes).toHaveLength(3)
    for (const p of partes) {
      expect(caixaDaParte(lido, dividido, marcas([p.id, true]), contexto(), p.id)).toEqual({
        marcada: false,
        habilitada: false,
        dica: MSG_SALVE_A_DIVISAO,
      })
    }
    expect(acoesDeConclusao(lido, dividido, marcas(['p', true]), {}, contexto())).toEqual({ ok: true, valor: [] })
  })

  it('trocar o executor na tela muda a caixa e descarta a marca', () => {
    const lido = um({ executorId: COLEGA, executorExterno: false })
    const trocado = definirExecutor(lido, 'p', FORA)
    expect(caixaDaParte(lido, trocado, marcas(), contexto(), 'p')?.habilitada).toBe(true)
    const outro = definirExecutor(trocado, 'p', FORA2)
    expect(marcasDepoisDaEdicao(marcas(['p', true]), trocado, outro).size).toBe(0)
    expect(marcasDepoisDaEdicao(marcas(['p', true]), trocado, trocado).get('p')).toBe(true)
    expect(marcasDepoisDaEdicao(marcas(['sumiu', true]), trocado, trocado).size).toBe(0)
  })

  it('caixa da etapa dividida: nunca clicável, marcada só com todas as partes', () => {
    const e = estadoInicial(
      job([
        etapa('trd', 'TRD', 1, {
          partes: [parte('p1', { arquivoIds: ['a1'] }), parte('p2', { numero: 2, arquivoIds: ['a2'] })],
        }),
      ]),
    )
    const uma = caixaDaEtapaDividida(e, e, marcas(['p1', true]), contexto(), 'trd')
    const duas = caixaDaEtapaDividida(e, e, marcas(['p1', true], ['p2', true]), contexto(), 'trd')
    expect(uma).toMatchObject({ marcada: false, habilitada: false })
    expect(duas).toMatchObject({ marcada: true, habilitada: false })
  })

  it('texto abaixo das etapas', () => {
    expect(TEXTO_DAS_CAIXAS).toContain('Meus serviços')
  })
})

describe('campos de palavras', () => {
  const campos = (e: EstadoDaAlocacao, parteId: string, m: Marcas = marcas([parteId, true])) =>
    camposDaConclusao(e, e, m, contexto(), parteId)
  const comUmArquivo = { itens: [item({ arquivos: [ARQUIVOS[0]] })] }

  it('etapa que não exige palavras ou caixa desmarcada: sem campo', () => {
    expect(campos(estadoInicial(job([etapa('trd', 'TRD', 1)])), 'trd-p1')).toEqual([])
    expect(campos(estadoInicial(job([preparacao()])), 'pr-p1', marcas())).toEqual([])
  })

  it('um campo por arquivo (1 e 3 arquivos), vazio', () => {
    expect(campos(estadoInicial(job([preparacao()], comUmArquivo)), 'pr-p1').map((c) => c.rotulo)).toEqual(['Doc. 01'])
    const tres = campos(estadoInicial(job([preparacao()])), 'pr-p1')
    expect(tres.map((c) => `${c.rotulo}|${c.sugerido}`)).toEqual(['Doc. 01|', 'Doc. 02|', 'Doc. 03|'])
  })

  it('parte com 2 arquivos pede os 2; a sem arquivo de etapa dividida, um total com as previstas', () => {
    const e = estadoInicial(
      job([
        preparacao({
          partes: [parte('p1', { arquivoIds: ['a2', 'a3'], palavras: 500 }), parte('p2', { numero: 2, palavras: 70 })],
        }),
      ]),
    )
    expect(campos(e, 'p1').map((c) => c.arquivoId)).toEqual(['a2', 'a3'])
    expect(campos(e, 'p2')).toMatchObject([{ chave: 'p2:total', arquivoId: null, sugerido: '70' }])
  })

  it('parcial e item sem arquivo: um total só', () => {
    const parcial = estadoInicial(
      job([preparacao({ partes: [parte('pc', { parcialNumero: 1, arquivoIds: ['a1'] })] })]),
    )
    expect(campos(parcial, 'pc')).toMatchObject([{ rotulo: 'Palavras *', arquivoId: null }])
    const semArquivo = estadoInicial(job([preparacao()], { itens: [item({ arquivos: [] })] }))
    expect(campos(semArquivo, 'pr-p1')).toMatchObject([{ rotulo: 'Palavras *', sugerido: '' }])
  })

  it('parte reaberta traz a contagem anterior', () => {
    const e = estadoInicial(
      job([
        preparacao({
          partes: [
            parte('p', {
              iniciada: true,
              arquivosContados: 3,
              palavrasPorArquivo: new Map([
                ['a1', 10],
                ['a2', 20],
                ['a3', 30],
              ]),
            }),
          ],
        }),
      ]),
    )
    expect(campos(e, 'p').map((c) => c.sugerido)).toEqual(['10', '20', '30'])
  })
})

describe('ações: palavras obrigatórias', () => {
  const pr = () => estadoInicial(job([preparacao()]))
  const digitado = (a: string, b: string, c: string) => ({ 'pr-p1:a1': a, 'pr-p1:a2': b, 'pr-p1:a3': c })

  it('zero, negativo, decimal, "1.500" e vazio: erro, com o campo a focar, e nada a salvar', () => {
    for (const ruim of ['0', '-5', '1,5', '1.5', '1.500', '', 'abc']) {
      expect(acoes(pr(), marcas(['pr-p1', true]), digitado('10', ruim, '30'))).toEqual({
        ok: false,
        erro: 'Informe as palavras de cada arquivo após PR SIM (obrigatório ao concluir)',
        parteId: 'pr-p1',
        chave: 'pr-p1:a2',
      })
    }
  })

  it('na etapa dividida a mensagem diz o número da parte', () => {
    const e = estadoInicial(
      job([
        preparacao({
          partes: [parte('p1', { arquivoIds: ['a1'] }), parte('p2', { numero: 2, arquivoIds: ['a2'] })],
        }),
      ]),
    )
    expect(acoes(e, marcas(['p2', true]))).toMatchObject({
      ok: false,
      erro: 'Informe as palavras da parte 2 de PR SIM (obrigatório ao concluir)',
    })
    expect(mensagemDePalavras('DGR', 3)).toBe('Informe as palavras da parte 3 de DGR (obrigatório ao concluir)')
  })

  it('concluir com as palavras manda o total e cada arquivo, com a versão lida', () => {
    const r = acoes(pr(), marcas(['pr-p1', true]), digitado('10', '20', '30'))
    expect(r).toEqual({
      ok: true,
      valor: [
        {
          parteId: 'pr-p1',
          acao: 'concluir',
          atualizadoEm: V,
          palavras: 60,
          palavrasArquivos: [
            { arquivoId: 'a1', palavras: 10 },
            { arquivoId: 'a2', palavras: 20 },
            { arquivoId: 'a3', palavras: 30 },
          ],
        },
      ],
    })
    expect(r.ok && acoesParaOEnvio(r.valor)[0]).toEqual({
      parte_id: 'pr-p1',
      acao: 'concluir',
      atualizado_em: V,
      palavras: 60,
      palavras_arquivos: [
        { arquivo_id: 'a1', palavras: 10 },
        { arquivo_id: 'a2', palavras: 20 },
        { arquivo_id: 'a3', palavras: 30 },
      ],
    })
  })

  it('etapa que não exige palavras: conclui sem nada', () => {
    const e = estadoInicial(job([etapa('trd', 'TRD', 1)]))
    expect(acoes(e, marcas(['trd-p1', true]))).toMatchObject({
      ok: true,
      valor: [{ acao: 'concluir', palavras: null, palavrasArquivos: null }],
    })
  })

  it('conclusão antiga sem contagem e campos vazios: nada; preenchida pela metade: erro', () => {
    const e = estadoInicial(job([preparacao({ partes: [parte('pr-p1', { concluida: true })] })]))
    expect(lista(e, marcas())).toEqual([])
    expect(acoes(e, marcas(), { 'pr-p1:a1': '10' })).toMatchObject({ ok: false, chave: 'pr-p1:a2' })
    expect(lista(e, marcas(), digitado('1', '2', '3'))).toEqual(['palavras:pr-p1'])
  })

  const contada = () =>
    estadoInicial(
      job([preparacao({ partes: [parte('pr-p1', { concluida: true, palavrasContadas: 100, arquivosContados: 1 })] })], {
        itens: [item({ arquivos: [] })],
      }),
    )

  it('correção: só quando o número muda; apagar a contagem é recusado', () => {
    expect(lista(contada(), marcas(), {})).toEqual([])
    expect(lista(contada(), marcas(), { 'pr-p1:total': '100' })).toEqual([])
    expect(lista(contada(), marcas(), { 'pr-p1:total': '0100' })).toEqual([])
    expect(acoes(contada(), marcas(), { 'pr-p1:total': '120' })).toMatchObject({
      ok: true,
      valor: [{ acao: 'palavras', palavras: 120, palavrasArquivos: null }],
    })
    expect(acoes(contada(), marcas(), { 'pr-p1:total': '' })).toMatchObject({ ok: false })
  })

  it('correção de um arquivo manda todos', () => {
    const e = estadoInicial(
      job([
        preparacao({
          partes: [
            parte('pr-p1', {
              concluida: true,
              palavrasContadas: 60,
              palavrasPorArquivo: new Map([
                ['a1', 10],
                ['a2', 20],
                ['a3', 30],
              ]),
            }),
          ],
        }),
      ]),
    )
    expect(lista(e, marcas(), { 'pr-p1:a2': '20' })).toEqual([])
    expect(acoes(e, marcas(), { 'pr-p1:a2': '25' })).toMatchObject({ valor: [{ acao: 'palavras', palavras: 65 }] })
  })
})

describe('ações: ordem e o que não gera nada', () => {
  const tres = (feitas: boolean) =>
    estadoInicial(
      job([
        etapa('e1', 'TRD', 1, { partes: [parte('p1', { concluida: feitas })] }),
        etapa('e2', 'REV', 2, { partes: [parte('p2', { concluida: feitas })] }),
        etapa('e3', 'FIN', 3, { partes: [parte('p3', { concluida: feitas })] }),
      ]),
    )

  it('marcar e desmarcar antes de salvar: nada', () => {
    expect(lista(tres(false), marcas(['p1', false]))).toEqual([])
    expect(lista(tres(true), marcas(['p1', true]))).toEqual([])
  })

  it('reaberturas da última para a primeira; conclusões na ordem das etapas', () => {
    expect(lista(tres(true), marcas(['p1', false], ['p3', false]))).toEqual(['reabrir:p3', 'reabrir:p1'])
    expect(lista(tres(false), marcas(['p3', true], ['p1', true]))).toEqual(['concluir:p1', 'concluir:p3'])
  })

  it('reaberturas, depois correções, depois conclusões', () => {
    const e = estadoInicial(
      job([
        preparacao({
          partes: [
            parte('a', { concluida: true, palavrasContadas: 5, palavras: 5 }),
            parte('b', { numero: 2 }),
            parte('c', { numero: 3, concluida: true, palavrasContadas: 7 }),
          ],
        }),
      ]),
    )
    const r = lista(e, marcas(['b', true], ['c', false]), { 'a:total': '6', 'b:total': '4' })
    expect(r).toEqual(['reabrir:c', 'palavras:a', 'concluir:b'])
  })

  it('não altera a entrada', () => {
    const e = tres(false)
    const m = marcas(['p1', true])
    const antes = JSON.stringify(e)
    acoes(e, m)
    andamentoComMarcas(e, e, m, contexto())
    expect(JSON.stringify(e)).toBe(antes)
    expect([...m]).toEqual([['p1', true]])
  })

  it('não há dinheiro: o resultado é o mesmo em qualquer job (US$ ou valor zero não entram)', () => {
    expect(lista(tres(false), marcas(['p1', true]))).toEqual(['concluir:p1'])
  })
})

describe('prévia e "o revisor também finaliza"', () => {
  it('o status muda na hora, antes de salvar', () => {
    const e = estadoInicial(job([etapa('trd', 'TRD', 1), etapa('rev', 'REV', 2)]))
    expect(statusDoJob(andamentoComMarcas(e, e, marcas(), contexto())).codigo).toBe('TRD')
    expect(statusDoJob(andamentoComMarcas(e, e, marcas(['trd-p1', true]), contexto())).codigo).toBe('REV')
  })

  it('desmarcar deixa como o banco deixará: iniciada quando há contagem por arquivo', () => {
    const e = estadoInicial(job([preparacao({ partes: [parte('p', { concluida: true, arquivosContados: 3 })] })]))
    const depois = andamentoComMarcas(e, e, marcas(['p', false]), contexto())
    expect(depois.etapas[0].partes[0]).toMatchObject({ concluida: false, iniciada: true, pausada: false })
  })

  it('marcar a revisão marca a finalização, sem ação duplicada', () => {
    const e = comRevisorFinaliza()
    const m = marcas(['rev-p1', true])
    expect(caixa(e, 'fin-p1', m)).toEqual({ marcada: true, habilitada: false, dica: NOTA_REVISOR_FINALIZA })
    expect(statusDoJob(andamentoComMarcas(e, e, m, contexto())).tipo).toBe('pronto')
    expect(lista(e, m)).toEqual(['concluir:rev-p1'])
    expect(lista(e, marcas(['rev-p1', true], ['fin-p1', true]))).toEqual(['concluir:rev-p1'])
  })

  it('sem a caixa do revisor, a finalização não muda', () => {
    const e = comRevisorFinaliza({ revisorFinaliza: false })
    expect(caixa(e, 'fin-p1', marcas(['rev-p1', true])).marcada).toBe(false)
  })

  it('revisão dividida só conclui a finalização com todas as partes', () => {
    const e = comRevisorFinaliza({
      partes: [parte('r1', { arquivoIds: ['a1'] }), parte('r2', { numero: 2, arquivoIds: ['a2'] })],
    })
    expect(caixa(e, 'fin-p1', marcas(['r1', true])).marcada).toBe(false)
    expect(caixa(e, 'fin-p1', marcas(['r1', true], ['r2', true])).marcada).toBe(true)
  })

  it('desmarcar a revisão não desmarca a finalização', () => {
    const e = comRevisorFinaliza({ partes: [parte('rev-p1', { concluida: true })] }, { concluida: true })
    const m = marcas(['rev-p1', false])
    expect(caixa(e, 'fin-p1', m)).toMatchObject({ marcada: true, habilitada: true })
    expect(lista(e, m)).toEqual(['reabrir:rev-p1'])
  })
})
