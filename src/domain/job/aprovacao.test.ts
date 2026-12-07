import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { itemComLinhas } from '@/testes/subtotal'
import { criarCalendario } from '../diasUteis'
import type { IdiomaParaEtapas, TipoEtapaParaGeracao } from '../etapas'
import {
  type CotacaoGravavel,
  type DestinoGravavel,
  type ItemGravavel,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
} from '../orcamento/gravacao'
import { type ParametrosDoTotal, totalDoOrcamento } from '../orcamento/opcoes'
import {
  type EntradaDaAprovacao,
  FUNCOES_DA_APROVACAO,
  type ItemParaAprovacao,
  itemParaEtapas,
  itensDaAprovacao,
  montarAprovacao,
  nomeOrg,
  PERFIS_DA_APROVACAO,
  podeDesfazerAprovacao,
  preencherPelaCotacao,
  type SituacaoParaDesfazer,
  valorAprovado,
} from './aprovacao'

const cal = criarCalendario()
const catalogo = catalogoDeTeste()
const SEGUNDA = '2026-11-30'
const SEXTA = '2026-12-04'
const SABADO = '2026-12-05'

const idiomas: IdiomaParaEtapas[] = ['pt', 'en', 'es', 'fr', 'it', 'de', 'ja', 'zh'].map((codigo) => ({
  codigo,
  raroJuramentada: ['de', 'zh', 'ja'].includes(codigo),
  alfabetoLatino: !['zh', 'ja'].includes(codigo),
}))
const PREP = ['TRN', 'PR JUR', 'PR SIM', 'DGR', 'MM']
const tiposEtapa: TipoEtapaParaGeracao[] = [
  ...PREP,
  ...['TRD', 'REV', 'REV ORG', 'EDT', 'CONF EDT', 'LEG', 'FIN', 'CERT', 'ASS', 'RF', 'APOST', 'CDT'],
].map((codigo) => ({ codigo, preparacao: PREP.includes(codigo) }))

const cot = (p: Partial<CotacaoGravavel> = {}): CotacaoGravavel => ({
  fornecedorId: 'f1',
  fornecedorValor: 30_000,
  fornecedorMoeda: 'BRL',
  fornecedorPrazoDu: 5,
  acrescimoPct: null,
  valorClienteManual: null,
  estimada: false,
  interpretes: [],
  ...p,
})
const dest = (id: string, idioma: string | null, cotacao: CotacaoGravavel | null = null): DestinoGravavel => ({
  id,
  idioma,
  preco: null,
  precoVideo: null,
  precoLegendaMinuto: null,
  cotacao,
})
const bloco = (id: string, servico: ItemGravavel['servico'], p: Partial<ItemGravavel> = {}): ItemGravavel => ({
  ...novoItemGravavel(id, servico, `${id}-d`),
  ...p,
})
const ativos = new Set(['f1', 'f2'])

describe('quem pode', () => {
  it('as quatro funções: coordenação e comercial', () => {
    expect(FUNCOES_DA_APROVACAO).toHaveLength(4)
    for (const f of FUNCOES_DA_APROVACAO) expect(PERFIS_DA_APROVACAO[f]).toEqual(['coordenacao', 'comercial'])
  })
})

describe('itensDaAprovacao', () => {
  const sem: ItemParaAprovacao[] = [
    { id: 'a', opcaoId: 'o1', itemOrigemDeId: null, duplaGrupo: null },
    { id: 'b', opcaoId: 'o1', itemOrigemDeId: null, duplaGrupo: null },
  ]
  const com: ItemParaAprovacao[] = [
    { id: 'a', opcaoId: 'o1', itemOrigemDeId: null, duplaGrupo: null },
    { id: 'b', opcaoId: 'o2', itemOrigemDeId: 'a', duplaGrupo: null },
    { id: 'c', opcaoId: 'o3', itemOrigemDeId: null, duplaGrupo: 'g' },
    { id: 'd', opcaoId: 'o4', itemOrigemDeId: null, duplaGrupo: 'g' },
    { id: 'e', opcaoId: 'o5', itemOrigemDeId: null, duplaGrupo: null },
  ]

  it('sem opções: todos', () => {
    expect(itensDaAprovacao(sem, 'o1')).toEqual(['a', 'b'])
  })
  it('com opções: só o da escolhida', () => {
    expect(itensDaAprovacao(com, 'o5')).toEqual(['e'])
  })
  it('"+ idioma" e etapa 2 da dupla: provisório leva só o da opção', () => {
    expect(itensDaAprovacao(com, 'o2')).toEqual(['b'])
    expect(itensDaAprovacao(com, 'o4')).toEqual(['d'])
  })
  it('com os ligados: o "+ idioma" leva o principal (e o inverso) e a dupla leva a outra etapa', () => {
    expect(itensDaAprovacao(com, 'o2', true)).toEqual(['a', 'b'])
    expect(itensDaAprovacao(com, 'o1', true)).toEqual(['a', 'b'])
    expect(itensDaAprovacao(com, 'o4', true)).toEqual(['c', 'd'])
    expect(itensDaAprovacao(com, 'o5', true)).toEqual(['e'])
  })
})

describe('itemParaEtapas', () => {
  it('tipo do arquivo pelo nome, extras de entrega, dupla e legenda', () => {
    const it = itemParaEtapas(
      bloco('i1', 'juramentada', {
        idiomaOrigem: 'en',
        arquivos: [
          { id: 'a1', nome: 'video.mp4', palavras: null } as ItemGravavel['arquivos'][number],
          { id: 'a2', nome: 'doc.pdf', palavras: null } as ItemGravavel['arquivos'][number],
        ],
        extras: {
          cdt: { valorTotal: 0, diasUteis: null },
          apostila: null,
          reconhecimento: { valorUnitario: null, acrescimoPct: null, diasUteis: null },
          etiqueta: true,
          taxaServico: null,
          envio: null,
        },
        dupla: { grupo: 'g', etapa: 2 },
        legenda: true,
        legendaAntes: true,
      }),
    )
    expect(it.arquivos).toEqual([{ audioVideo: true }, { audioVideo: false }])
    expect(it.entrega).toEqual({ reconhecimentoFirma: true, apostilamento: false, cdt: true })
    expect(it.duplaGrupo).toBe('g')
    expect(it.legendagem).toBe(true)
    expect(it.destinos).toEqual([{ id: 'i1-d' }])
  })
})

describe('preencherPelaCotacao', () => {
  const ja = (p: Partial<ItemGravavel> = {}) =>
    bloco('i1', 'simples', { idiomaOrigem: 'ja', destinos: [dest('d1', 'pt', cot())], ...p })
  const etapasDe = (itens: ItemGravavel[]) =>
    preencherPelaCotacao(
      itens.flatMap((i) =>
        i.destinos.flatMap((d, k) => [
          { itemId: i.id, destinoId: d.id, cadeia: 1, ordem: k * 2 + 1, etapaCod: 'TRD' },
          { itemId: i.id, destinoId: d.id, cadeia: 1, ordem: k * 2 + 2, etapaCod: 'REV' },
        ]),
      ),
      itens,
      catalogo,
      ativos,
      SEGUNDA,
      cal,
    )

  it('TRD com fornecedor cotado em 5 d.u. aprovado numa segunda: executor e prazo', () => {
    const [trd, rev] = etapasDe([ja()])
    expect(trd).toMatchObject({ executorId: 'f1', prazo: '2026-12-07' })
    expect(rev).toMatchObject({ executorId: null, prazo: null })
  })

  it('aprovado antes de feriado (19/11/2026, 20/11 feriado): 3 d.u. → 25/11', () => {
    const it = ja({ destinos: [dest('d1', 'pt', cot({ fornecedorPrazoDu: 3 }))] })
    const r = preencherPelaCotacao(
      [{ itemId: 'i1', destinoId: 'd1', cadeia: 1, ordem: 1, etapaCod: 'TRD' }],
      [it],
      catalogo,
      ativos,
      '2026-11-19',
      cal,
    )
    expect(r[0].prazo).toBe('2026-11-25')
  })

  it('aprovado num sábado conta da segunda; feriado extra da empresa entra na conta', () => {
    const it = ja({ destinos: [dest('d1', 'pt', cot({ fornecedorPrazoDu: 3 }))] })
    const trd = [{ itemId: 'i1', destinoId: 'd1', cadeia: 1, ordem: 1, etapaCod: 'TRD' }]
    expect(preencherPelaCotacao(trd, [it], catalogo, ativos, SABADO, cal)[0].prazo).toBe('2026-12-10')
    const comExtra = criarCalendario([{ data: '2026-12-08', nome: 'Feriado da empresa' }])
    expect(preencherPelaCotacao(trd, [it], catalogo, ativos, SABADO, comExtra)[0].prazo).toBe('2026-12-11')
  })

  it('destino interno (sem cotação) fica sem executor', () => {
    const r = etapasDe([bloco('i1', 'simples', { idiomaOrigem: 'pt', destinos: [dest('d1', 'en', null)] })])
    expect(r.every((e) => e.executorId === null && e.prazo === null)).toBe(true)
  })

  it('cotação para destino interno não vale (o alvo não vai para cotação)', () => {
    const r = etapasDe([bloco('i1', 'simples', { idiomaOrigem: 'pt', destinos: [dest('d1', 'en', cot())] })])
    expect(r[0].executorId).toBeNull()
  })

  it('dois destinos com fornecedores diferentes: cada TRD recebe o seu', () => {
    const it = bloco('i1', 'simples', {
      idiomaOrigem: 'pt',
      destinos: [dest('d1', 'ja', cot()), dest('d2', 'zh', cot({ fornecedorId: 'f2', fornecedorPrazoDu: 2 }))],
    })
    const r = etapasDe([it])
    expect(r.filter((e) => e.etapaCod === 'TRD').map((e) => [e.executorId, e.prazo])).toEqual([
      ['f1', '2026-12-07'],
      ['f2', '2026-12-02'],
    ])
  })

  it('REV de Revisão e de Transcrição recebe; REV de tradução simples não', () => {
    for (const servico of ['revisao', 'transcricao'] as const) {
      const it = bloco('i1', servico, { idiomaOrigem: 'ja', destinos: [dest('d1', null, cot())] })
      const [rev] = preencherPelaCotacao(
        [{ itemId: 'i1', destinoId: 'd1', cadeia: 1, ordem: 1, etapaCod: 'REV' }],
        [it],
        catalogo,
        ativos,
        SEGUNDA,
        cal,
      )
      expect(rev.executorId).toBe('f1')
    }
    expect(etapasDe([ja()])[1].executorId).toBeNull()
  })

  it('fornecedor desativado não vira executor (o prazo fica, como no protótipo)', () => {
    const [trd] = etapasDe([ja({ destinos: [dest('d1', 'pt', cot({ fornecedorId: 'f9' }))] })])
    expect(trd).toMatchObject({ executorId: null, prazo: '2026-12-07' })
  })

  it('cotação sem prazo: executor sem prazo; sem fornecedor: nada', () => {
    expect(etapasDe([ja({ destinos: [dest('d1', 'pt', cot({ fornecedorPrazoDu: null }))] })])[0]).toMatchObject({
      executorId: 'f1',
      prazo: null,
    })
    expect(etapasDe([ja({ destinos: [dest('d1', 'pt', cot({ fornecedorId: null }))] })])[0]).toMatchObject({
      executorId: null,
      prazo: null,
    })
  })

  it('cotação em R$ num orçamento em US$: nada muda', () => {
    const [trd] = etapasDe([ja({ destinos: [dest('d1', 'pt', cot({ fornecedorMoeda: 'BRL' }))] })])
    expect(trd.executorId).toBe('f1')
  })

  it('preparação nunca recebe', () => {
    const r = preencherPelaCotacao(
      [{ itemId: 'i1', destinoId: null, cadeia: 1, ordem: 1, etapaCod: 'PR SIM' }],
      [ja()],
      catalogo,
      ativos,
      SEGUNDA,
      cal,
    )
    expect(r[0]).toMatchObject({ executorId: null, prazo: null })
  })
})

const SEM_NADA: ParametrosDoTotal = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
  bv: null,
  totalManual: null,
  comOpcoes: false,
  valorPorArquivo: false,
}
const linha = (centavos: number, moeda: 'BRL' | 'USD' = 'BRL') =>
  itemComLinhas('simples', [['servico', centavos]], moeda)

describe('valorAprovado', () => {
  it('sem opções: o total digitado à mão', () => {
    const t = totalDoOrcamento([linha(10_000)], { ...SEM_NADA, totalManual: 9_500 })
    expect(valorAprovado(t, null)).toBe(9_500)
  })
  it('com 3 opções: a escolhida, não a menor', () => {
    const t = totalDoOrcamento([linha(10_000), linha(15_000), linha(8_000)], { ...SEM_NADA, comOpcoes: true })
    expect(t.total).toBe(8_000)
    expect(valorAprovado(t, 1)).toBe(15_000)
    expect(() => valorAprovado(t, 5)).toThrow(RangeError)
  })
  it('valor zero e US$', () => {
    expect(valorAprovado(totalDoOrcamento([linha(0)], SEM_NADA), null)).toBe(0)
    const usd = totalDoOrcamento([linha(12_345, 'USD')], { ...SEM_NADA, moeda: 'USD' })
    expect(valorAprovado(usd, null)).toBe(12_345)
    expect(usd.moeda).toBe('USD')
  })
})

describe('montarAprovacao', () => {
  function orcamentoCom(itens: ItemGravavel[], p: Partial<OrcamentoGravavel> = {}): OrcamentoGravavel {
    const comOpcoes = p.comOpcoes ?? false
    return {
      ...novoOrcamento(),
      id: 'orc',
      atualizadoEm: '2026-12-04T12:00:00Z',
      itens,
      idsDasOpcoes: comOpcoes && itens.length > 1 ? itens.map((_, k) => `op${k + 1}`) : ['op1'],
      prazoTipo: 'ideal',
      prazoDias: 2,
      prazo: '2026-12-03',
      prazoCliente: '2026-12-04',
      ...p,
    }
  }
  const entrada = (orc: OrcamentoGravavel, p: Partial<EntradaDaAprovacao> = {}): EntradaDaAprovacao => ({
    orc,
    indiceDaOpcao: null,
    catalogo,
    idiomas,
    tiposEtapa,
    fornecedoresAtivos: ativos,
    dataAprovacao: SEXTA,
    cal,
    parametros: PARAMETROS_DE_PRAZO,
    total: totalDoOrcamento(
      orc.itens.map(() => linha(0)),
      { ...SEM_NADA, comOpcoes: orc.comOpcoes },
    ),
    ...p,
  })
  const simples = (id: string, p: Partial<ItemGravavel> = {}) =>
    bloco(id, 'simples', { idiomaOrigem: 'ja', destinos: [dest(`${id}-d`, 'pt', cot())], ...p })

  it('ideal 2 aprovado na sexta → prazo terça, cliente quarta; envio em snake_case com "0.00"', () => {
    const r = montarAprovacao(entrada(orcamentoCom([simples('i1')])))
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_prazo).toEqual({ prazo: '2026-12-08', prazo_hora: null, prazo_cliente: '2026-12-09' })
    expect(r.envio.p_valor).toBe('0.00')
    expect(r.envio.p_orcamento_id).toBe('orc')
    expect(r.envio.p_opcao_id).toBe('op1')
    expect(r.envio.p_atualizado_em_esperado).toBe('2026-12-04T12:00:00Z')
    expect(r.envio.p_etapas.map((e) => e.etapa_cod)).toEqual(['TRD', 'REV', 'FIN'])
    expect(r.envio.p_etapas[0]).toEqual({
      item_id: 'i1',
      destino_id: 'i1-d',
      cadeia: 1,
      ordem: 1,
      etapa_cod: 'TRD',
      executor_id: 'f1',
      prazo: '2026-12-11',
    })
  })

  it('tipo data mantém data e hora', () => {
    const orc = orcamentoCom([simples('i1')], {
      prazoTipo: 'data',
      prazoDias: null,
      prazo: '2026-12-15',
      prazoHora: '18:00',
      prazoCliente: '2026-12-15',
    })
    const r = montarAprovacao(entrada(orc))
    expect(r.ok && r.envio.p_prazo).toEqual({ prazo: '2026-12-15', prazo_hora: '18:00', prazo_cliente: '2026-12-15' })
  })

  it('opção escolhida sem prazo → falta o prazo; com o prazo informado → ok', () => {
    const itens = [
      simples('i1', { prazoDaOpcao: { dias: 3, data: null, clienteDias: null, manual: false } }),
      simples('i2'),
    ]
    const orc = orcamentoCom(itens, { comOpcoes: true })
    expect(montarAprovacao(entrada(orc, { indiceDaOpcao: 1 }))).toEqual({ ok: false, falta: 'prazo' })
    const r = montarAprovacao(
      entrada(orc, {
        indiceDaOpcao: 1,
        prazoInformado: { prazo: '2026-12-20', prazoHora: null, prazoCliente: '2026-12-21' },
      }),
    )
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_opcao_id).toBe('op2')
    expect(r.envio.p_prazo.prazo).toBe('2026-12-20')
    expect(r.envio.p_etapas.every((e) => e.item_id === 'i2')).toBe(true)
  })

  it('com opções, o valor é o da escolhida', () => {
    const itens = [
      simples('i1', { prazoDaOpcao: { dias: 3, data: null, clienteDias: null, manual: false } }),
      simples('i2', { prazoDaOpcao: { dias: 4, data: null, clienteDias: null, manual: false } }),
    ]
    const orc = orcamentoCom(itens, { comOpcoes: true })
    const total = totalDoOrcamento([linha(10_000), linha(25_050)], { ...SEM_NADA, comOpcoes: true })
    const r = montarAprovacao(entrada(orc, { indiceDaOpcao: 1, total }))
    expect(r.ok && r.envio.p_valor).toBe('250.50')
    expect(r.ok && r.envio.p_prazo.prazo).toBe('2026-12-10')
  })

  it('só interpretação sem evento: ok, sem prazo e sem etapas', () => {
    const orc = orcamentoCom([bloco('i1', 'interpretacao', { idiomaOrigem: 'pt' })], {
      prazoTipo: null,
      prazoDias: null,
      prazo: null,
      prazoCliente: null,
    })
    const r = montarAprovacao(entrada(orc))
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_etapas).toEqual([])
    expect(r.envio.p_prazo).toEqual({ prazo: null, prazo_hora: null, prazo_cliente: null })
  })

  it('só interpretação com evento: prazo = primeiro dia do evento', () => {
    const orc = orcamentoCom([
      bloco('i1', 'interpretacao', {
        idiomaOrigem: 'pt',
        eventos: [
          { id: 'e2', data: '2026-12-16', inicio: '14:00', fim: '18:00' },
          { id: 'e1', data: '2026-12-15', inicio: '09:00', fim: '12:00' },
        ],
      }),
    ])
    const r = montarAprovacao(entrada(orc))
    expect(r.ok && r.envio.p_prazo).toEqual({ prazo: '2026-12-15', prazo_hora: '09:00', prazo_cliente: null })
  })

  it('erros de programação: sem id, sem opção escolhida', () => {
    expect(() => montarAprovacao(entrada(orcamentoCom([simples('i1')], { id: null })))).toThrow()
    const orc = orcamentoCom([simples('i1'), simples('i2')], { comOpcoes: true })
    expect(() => montarAprovacao(entrada(orc))).toThrow(RangeError)
  })
})

describe('podeDesfazerAprovacao', () => {
  const base: SituacaoParaDesfazer = {
    perfil: 'coordenacao',
    aprovadoPorMim: false,
    janelaConfirmada: true,
    desfeita: false,
    cancelado: false,
    liberado: false,
    temParteConcluida: false,
  }
  const pode = (p: Partial<SituacaoParaDesfazer>) => podeDesfazerAprovacao({ ...base, ...p })

  it('coordenação: com parte iniciada sim (iniciada não conta), com parte concluída não', () => {
    expect(pode({})).toBe(true)
    expect(pode({ temParteConcluida: true })).toBe(false)
  })
  it('comercial: só o que aprovou e com a janela aberta', () => {
    expect(pode({ perfil: 'comercial', aprovadoPorMim: true, janelaConfirmada: false })).toBe(true)
    expect(pode({ perfil: 'comercial', aprovadoPorMim: true, janelaConfirmada: true })).toBe(false)
    expect(pode({ perfil: 'comercial', aprovadoPorMim: false, janelaConfirmada: false })).toBe(false)
  })
  it('cancelado, liberado, já desfeito: não', () => {
    expect(pode({ cancelado: true })).toBe(false)
    expect(pode({ liberado: true })).toBe(false)
    expect(pode({ desfeita: true })).toBe(false)
  })
  it('financeiro, executor e sem login: não', () => {
    expect(pode({ perfil: 'financeiro' })).toBe(false)
    expect(pode({ perfil: 'executor', aprovadoPorMim: true, janelaConfirmada: false })).toBe(false)
    expect(pode({ perfil: null })).toBe(false)
  })
})

describe('nomeOrg', () => {
  it('índice 0 e 9; nome com espaços mantido', () => {
    expect(nomeOrg(21466, 'contrato.pdf', 0)).toBe('ORG_01_21466_contrato.pdf')
    expect(nomeOrg('21466', 'certidão de nascimento.pdf', 9)).toBe('ORG_10_21466_certidão de nascimento.pdf')
  })
})
