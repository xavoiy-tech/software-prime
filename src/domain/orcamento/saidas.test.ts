import { describe, expect, it } from 'vitest'
import { item } from '@/testes/orcamento'
import { entradaDoModelo } from '@/testes/saidas'
import { itemComLinhas } from '@/testes/subtotal'
import { type ParametrosDoTotal, totalDoOrcamento } from './opcoes'
import {
  arquivosComValorDoResultado,
  montarModeloDasSaidas,
  numeroComMilhar,
  opcoesDaEntradaPelosBlocos,
  rotuloDaUrgencia,
  valoresDaEntradaPeloTotal,
} from './saidas'
import type { TipoDeLinha } from './subtotais'
import type { ItemComSubtotal } from './total'
import { type ResultadoPorArquivo, valorPorArquivo } from './valorPorArquivo'

const modelo = (resto: Parameters<typeof entradaDoModelo>[0]) => montarModeloDasSaidas(entradaDoModelo(resto))

describe('linhas: título e par (R1)', () => {
  it('serviço simples', () => {
    const m = modelo({ itens: [item('simples', 'en', ['pt'], { quantidadeArquivos: 1 })] })
    expect(m.linhas).toHaveLength(1)
    expect(m.linhas[0]).toMatchObject({
      titulo: 'Tradução Simples',
      par: 'Inglês → Português',
      detalhe: '1 arquivo(s)',
      valor: 10000,
      estimado: false,
    })
  })

  it('vários destinos separados por vírgula; "Versão" quando a origem é o português', () => {
    const m = modelo({ itens: [item('juramentada', 'pt', ['en', 'es'])] })
    expect(m.linhas[0]).toMatchObject({ titulo: 'Versão Juramentada', par: 'Português → Inglês, Espanhol' })
  })

  it('versão dupla: uma linha, "origem → Português → destinos", valor = etapa 1 + etapa 2', () => {
    const etapa1 = item('simples', 'de', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, quantidadeArquivos: 2 })
    const etapa2 = item('simples', 'pt', ['es', 'fr'], { dupla: { grupo: 'g', etapa: 2 } })
    const m = modelo({ itens: [etapa1, etapa2], subtotais: [6000, 4000] })
    expect(m.linhas).toHaveLength(1)
    expect(m.linhas[0]).toMatchObject({
      titulo: 'Versão dupla Simples',
      par: 'Alemão → Português → Espanhol, Francês',
      detalhe: '2 arquivo(s)',
      valor: 10000,
    })
  })

  it('item "+ idioma" não gera linha e junta a origem com " e "', () => {
    const principal = item('simples', 'en', ['pt'])
    const extra = item('simples', 'fr', ['pt'], { origemExtraDe: principal.id })
    const m = modelo({ itens: [principal, extra], subtotais: [7000, 3000] })
    expect(m.linhas).toHaveLength(1)
    expect(m.linhas[0]).toMatchObject({ par: 'Inglês e Francês → Português', valor: 10000 })
  })

  it('"+ idioma" com a mesma origem não repete o nome', () => {
    const principal = item('simples', 'en', ['pt'])
    const extra = item('simples', 'en', ['pt'], { origemExtraDe: principal.id })
    expect(modelo({ itens: [principal, extra] }).linhas[0].par).toBe('Inglês → Português')
  })

  it('revisão usa só o idioma de origem', () => {
    const m = modelo({ itens: [item('revisao', 'en', [], { quantidadeArquivos: 2 })] })
    expect(m.linhas[0]).toMatchObject({ titulo: 'Revisão', par: 'Inglês', detalhe: '2 arquivo(s)' })
  })

  it('apostilamento: par vazio e "N apostila(s)"', () => {
    const it = item('apostilamento', null, [], {
      apostilamento: { quantidade: 2, valorCartorio: null, taxaServico: null },
    })
    expect(modelo({ itens: [it] }).linhas[0]).toMatchObject({
      titulo: 'Apostilamento',
      par: '',
      detalhe: '2 apostila(s)',
    })
  })

  it('serviço de áudio/vídeo', () => {
    expect(modelo({ itens: [item('video', 'en', ['pt'])] }).linhas[0].titulo).toBe('Tradução de Áudio/Vídeo')
  })
})

describe('linhas: detalhes (R1)', () => {
  it('interpretação: só os dias com data; hora de término antes do início é impressa como está', () => {
    const it = item('interpretacao', 'en', ['pt'], {
      eventos: [
        { data: '2026-12-15', inicio: '09:00', fim: '12:00' },
        { data: null, inicio: '10:00', fim: '11:00' },
        { data: '2026-12-16', inicio: '22:00', fim: '02:00' },
        { data: '2026-12-17', inicio: null, fim: null },
      ],
    })
    expect(modelo({ itens: [it] }).linhas[0].detalhe).toBe(
      'Evento: 15/12/2026 das 09:00 às 12:00; 16/12/2026 das 22:00 às 02:00; 17/12/2026',
    )
  })

  it('interpretação sem nenhum dia com data: sem detalhe', () => {
    const it = item('interpretacao', 'en', ['pt'], { eventos: [{ data: null, inicio: null, fim: null }] })
    expect(modelo({ itens: [it] }).linhas[0].detalhe).toBe('')
  })

  it('juramentada física com CDT, apostilamento, reconhecimento e envio por Sedex (Correios)', () => {
    const it = item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 3,
      entrega: 'fisico',
      extras: {
        cdt: { valorTotal: 100 },
        apostila: { valorUnitario: null },
        reconhecimento: { valorUnitario: null },
        etiqueta: false,
        taxaServico: null,
        envio: { meio: 'correios', valor: 3000 },
      },
    })
    expect(modelo({ itens: [it] }).linhas[0].detalhe).toBe(
      '3 arquivo(s) · Entrega: Via física + CDT + apostilamento + reconhecimento de firma · envio por Correios',
    )
  })

  it('envio por motoboy aparece como está', () => {
    const it = item('juramentada', 'en', ['pt'], {
      entrega: 'fisico',
      extras: { ...item('juramentada').extras, envio: { meio: 'motoboy', valor: 2500 } },
    })
    expect(modelo({ itens: [it] }).linhas[0].detalhe).toBe('Entrega: Via física · envio por Motoboy')
  })

  it('juramentada digital sem extras: sem envio; só etiqueta também não pede envio', () => {
    const digital = item('juramentada', 'en', ['pt'], { entrega: 'digital' })
    expect(modelo({ itens: [digital] }).linhas[0].detalhe).toBe('Entrega: Digital')
    const etiqueta = item('juramentada', 'en', ['pt'], {
      entrega: 'digital',
      extras: { ...digital.extras, etiqueta: true, envio: { meio: 'correios', valor: 1000 } },
    })
    expect(modelo({ itens: [etiqueta] }).linhas[0].detalhe).toBe('Entrega: Digital')
  })

  it('legendagem: arquivo SRT, legenda queimada e sem tipo', () => {
    const base = { servico: 'simples' as const, quantidadeArquivos: 1, legenda: true }
    const srt = item('simples', 'en', ['pt'], { ...base, legendaTipo: 'srt' })
    const queimada = item('simples', 'en', ['pt'], { ...base, legendaTipo: 'queimada' })
    const sem = item('simples', 'en', ['pt'], { ...base, legendaTipo: null })
    expect(modelo({ itens: [srt] }).linhas[0].detalhe).toBe('1 arquivo(s) · com legendagem (arquivo SRT)')
    expect(modelo({ itens: [queimada] }).linhas[0].detalhe).toBe('1 arquivo(s) · com legendagem (legenda queimada)')
    expect(modelo({ itens: [sem] }).linhas[0].detalhe).toBe('1 arquivo(s) · com legendagem')
  })

  it('"mesmo arquivo": sem "N arquivo(s)" e marcado como mesmo arquivo', () => {
    const revisao = item('revisao', 'en', [], { quantidadeArquivos: 3 })
    const traducao = item('simples', 'en', ['pt'], { quantidadeArquivos: 3, mesmoArquivoAnterior: true })
    const m = modelo({ itens: [revisao, traducao] })
    expect(m.linhas.map((l) => l.detalhe)).toEqual(['3 arquivo(s)', ''])
    expect(m.linhas.map((l) => l.mesmoArquivo)).toEqual([false, true])
  })

  it('quantidade com milhar', () => {
    expect(numeroComMilhar(1234)).toBe('1.234')
    expect(numeroComMilhar(12)).toBe('12')
    expect(modelo({ itens: [item('simples', 'en', ['pt'], { quantidadeArquivos: 1500 })] }).linhas[0].detalhe).toBe(
      '1.500 arquivo(s)',
    )
  })
})

describe('arquivos e valor por arquivo (R1)', () => {
  const principal = item('simples', 'en', ['pt'], { quantidadeArquivos: 2, nomesArquivos: [' a.docx ', '', 'b.docx'] })

  it('valor por arquivo desligado: só os nomes (sem espaços sobrando)', () => {
    const m = modelo({ itens: [principal] })
    expect(m.linhas[0].arquivos).toEqual([
      { nome: 'a.docx', valor: null },
      { nome: 'b.docx', valor: null },
    ])
    expect(m.linhas[0].arquivosComValor).toBe(false)
  })

  it('valor por arquivo ligado: cada arquivo vem com o seu valor', () => {
    const m = modelo({
      itens: [principal],
      valorPorArquivo: true,
      arquivosComValor: [
        [
          { nome: 'a.docx', valor: 6000 },
          { nome: 'b.docx', valor: 4000 },
        ],
      ],
    })
    expect(m.linhas[0].arquivos).toEqual([
      { nome: 'a.docx', valor: 6000 },
      { nome: 'b.docx', valor: 4000 },
    ])
    expect(m.linhas[0].arquivosComValor).toBe(true)
  })

  it('na versão dupla o valor por arquivo não vale: só os nomes', () => {
    const etapa1 = item('simples', 'de', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, nomesArquivos: ['x.docx'] })
    const etapa2 = item('simples', 'pt', ['es'], { dupla: { grupo: 'g', etapa: 2 } })
    const m = modelo({
      itens: [etapa1, etapa2],
      valorPorArquivo: true,
      arquivosComValor: [[{ nome: 'x.docx', valor: 10000 }]],
    })
    expect(m.linhas[0].arquivos).toEqual([{ nome: 'x.docx', valor: null }])
    expect(m.linhas[0].arquivosComValor).toBe(false)
  })

  it('o "+ idioma" não repete os nomes dos arquivos', () => {
    const p = item('simples', 'en', ['pt'], { nomesArquivos: ['a.docx'] })
    const extra = item('simples', 'fr', ['pt'], { origemExtraDe: p.id })
    expect(modelo({ itens: [p, extra] }).linhas[0].arquivos).toEqual([{ nome: 'a.docx', valor: null }])
  })
})

describe('valores e totais (R1)', () => {
  const comEstimado = (estimada: boolean[]) =>
    item('simples', 'it', ['en', 'es'], {
      destinos: estimada.map((e, k) => ({
        idioma: k === 0 ? 'en' : 'es',
        preco: null,
        precoVideo: null,
        precoLegendaMinuto: null,
        sujeitoAoMinimo: false,
        cotacao: { fornecedorValor: 1000, estimada: e },
      })),
    })

  it('cotação estimada em apenas um destino marca a linha e o orçamento', () => {
    const m = modelo({ itens: [comEstimado([false, true])] })
    expect(m.linhas[0].estimado).toBe(true)
    expect(m.estimado).toBe(true)
  })

  it('sem cotação estimada: nada marcado', () => {
    const m = modelo({ itens: [comEstimado([false, false])] })
    expect(m.linhas[0].estimado).toBe(false)
    expect(m.estimado).toBe(false)
  })

  it('cotação estimada na etapa 1 marca a linha da versão dupla', () => {
    const etapa1 = {
      ...item('simples', 'de', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }),
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          precoVideo: null,
          precoLegendaMinuto: null,
          sujeitoAoMinimo: false,
          cotacao: { fornecedorValor: 1, estimada: true },
        },
      ],
    }
    const etapa2 = item('simples', 'pt', ['es'], { dupla: { grupo: 'g', etapa: 2 } })
    expect(modelo({ itens: [etapa1, etapa2] }).linhas[0].estimado).toBe(true)
  })

  it('urgência = bruto − soma dos itens, só se o orçamento é urgente', () => {
    const itens = [item('simples', 'en', ['pt'])]
    const urgente = modelo({ itens, subtotais: [10000], urgente: true, urgenciaPct: 2000, bruto: 12000, total: 12000 })
    expect(urgente.urgenciaValor).toBe(2000)
    expect(urgente.urgenciaPct).toBe(2000)
    expect(modelo({ itens, subtotais: [10000], urgente: false, bruto: 12000, total: 12000 }).urgenciaValor).toBe(0)
  })

  it('urgente sem diferença entre bruto e soma: sem valor de urgência', () => {
    const itens = [item('simples', 'en', ['pt'])]
    expect(modelo({ itens, subtotais: [10000], urgente: true, bruto: 10000, total: 10000 }).urgenciaValor).toBe(0)
  })

  it('desconto aparece; com total digitado à mão some', () => {
    const itens = [item('simples', 'en', ['pt'])]
    expect(modelo({ itens, bruto: 10000, total: 9000, desconto: 1000 }).descontoValor).toBe(1000)
    expect(modelo({ itens, bruto: 10000, total: 9000, desconto: 1000, totalManual: true }).descontoValor).toBe(0)
    expect(modelo({ itens, bruto: 10000, total: 10000, desconto: 0 }).descontoValor).toBe(0)
  })

  it('limite de 1 centavo: a urgência e o desconto aparecem a partir de 1 centavo, com 0 não', () => {
    const itens = [item('simples', 'en', ['pt'])]
    const urgencia = (bruto: number) => modelo({ itens, subtotais: [10000], urgente: true, bruto, total: bruto })
    expect(urgencia(10001).urgenciaValor).toBe(1)
    expect(urgencia(10000).urgenciaValor).toBe(0)
    expect(urgencia(9999).urgenciaValor).toBe(0)
    const desconto = (centavos: number) => modelo({ itens, bruto: 10000, total: 10000 - centavos, desconto: centavos })
    expect(desconto(1).descontoValor).toBe(1)
    expect(desconto(0).descontoValor).toBe(0)
  })

  it('limite de 1 centavo no desconto da opção', () => {
    const dois = [item('simples', 'en', ['pt']), item('juramentada', 'en', ['pt'])]
    const prazo = { tipo: 'fatal' as const, prazoDias: 3, prazo: null, prazoHora: null, soInterpretacao: false }
    const m = modelo({
      itens: dois,
      comOpcoes: true,
      descontoAtivo: true,
      opcoes: [
        { bruto: 10000, total: 9999, prazo },
        { bruto: 10000, total: 10000, prazo },
      ],
    })
    expect(m.opcoes.map((o) => o.desconto)).toEqual([1, 0])
  })

  it('valor zero é mantido', () => {
    const m = modelo({ itens: [item('simples', 'en', ['pt'])], subtotais: [0], bruto: 0, total: 0 })
    expect(m.linhas[0].valor).toBe(0)
    expect(m.total).toBe(0)
  })

  it('número do orçamento sem espaços; nulo vira vazio', () => {
    expect(modelo({ numero: ' 77 ' }).numero).toBe('77')
    expect(modelo({ numero: null }).numero).toBe('')
  })
})

describe('prazo (R1)', () => {
  const itens = [item('simples', 'en', ['pt'])]

  it('texto do prazo ao cliente (T-37)', () => {
    expect(modelo({ itens }).prazoTexto).toBe('2-3 dias úteis após a aprovação')
  })

  it('só interpretação: sem prazo, mesmo que a entrada diga o contrário', () => {
    const m = modelo({ itens: [item('interpretacao', 'en', ['pt'])] })
    expect(m.prazoTexto).toBeNull()
  })
})

describe('opções (R1)', () => {
  const dois = [item('simples', 'en', ['pt']), item('juramentada', 'en', ['pt'])]
  const prazo = { tipo: 'fatal' as const, prazoDias: 3, prazo: null, prazoHora: null, soInterpretacao: false }

  it('opções só valem com 2 ou mais serviços', () => {
    expect(modelo({ itens: dois, comOpcoes: true }).comOpcoes).toBe(true)
    expect(modelo({ itens: [dois[0]], comOpcoes: true }).comOpcoes).toBe(false)
    expect(modelo({ itens: dois, comOpcoes: false }).comOpcoes).toBe(false)
  })

  it('cada opção traz valor, desconto e prazo', () => {
    const m = modelo({
      itens: dois,
      comOpcoes: true,
      descontoAtivo: true,
      opcoes: [
        { bruto: 10000, total: 9000, prazo },
        { bruto: 20000, total: 20000, prazo },
      ],
    })
    expect(m.opcoes).toEqual([
      {
        bruto: 10000,
        total: 9000,
        urgencia: 0,
        minimo: 0,
        desconto: 1000,
        prazoTexto: '3 dias úteis após a aprovação',
      },
      { bruto: 20000, total: 20000, urgencia: 0, minimo: 0, desconto: 0, prazoTexto: '3 dias úteis após a aprovação' },
    ])
  })

  it('sem desconto ativo, a diferença não vira desconto', () => {
    const m = modelo({
      itens: dois,
      comOpcoes: true,
      descontoAtivo: false,
      opcoes: [{ bruto: 10000, total: 9000, prazo }],
    })
    expect(m.opcoes[0].desconto).toBe(0)
  })
})

describe('alinhamento com os resultados da T-44', () => {
  const trad = (centavos: number): ItemComSubtotal => itemComLinhas('simples', [['servico', centavos]])
  const params = (p: Partial<ParametrosDoTotal>): ParametrosDoTotal => ({
    moeda: 'BRL',
    urgencia: { ativa: true, pct: 1000 },
    minimo: null,
    dispensarMinimo: false,
    desconto: null,
    bv: null,
    totalManual: null,
    comOpcoes: false,
    valorPorArquivo: false,
    ...p,
  })

  it('com o mínimo do cliente, a urgência é a da T-44 (8,00) e não "bruto − itens" (20,00)', () => {
    const itens = [item('simples', 'en', ['pt'])]
    const t = totalDoOrcamento([trad(8_000)], params({ minimo: { valor: 10_000, moeda: 'BRL' } }))
    expect(t.blocos[0].urgencia).toBe(800)
    const campos = valoresDaEntradaPeloTotal(t)
    expect(campos.bruto).toBe(10_000)
    const m = modelo({ itens, subtotais: [8_000], urgente: true, urgenciaPct: 1000, ...campos })
    expect(m.urgenciaValor).toBe(800)
    expect(m.total).toBe(10_000)
    // sem o valor pronto, o cálculo antigo erraria
    expect(modelo({ itens, subtotais: [8_000], urgente: true, bruto: 10_000, total: 10_000 }).urgenciaValor).toBe(2_000)
  })

  it('T-180: os dois mínimos juntos (francês e cliente) dão uma só linha de complemento e a conta fecha', () => {
    const frances: ItemComSubtotal = {
      ...itemComLinhas('juramentada', [
        ['servico', 8_000, 0],
        ['envio', 3_000],
      ]),
      minimoDoPadrao: { valor: 18_000, destinos: [0] },
    }
    const itens = [item('juramentada', 'fr', ['pt'])]
    const dos = (minimo: number | null) => {
      const t = totalDoOrcamento(
        [frances],
        params({ urgencia: { ativa: false, pct: null }, minimo: minimo ? { valor: minimo, moeda: 'BRL' } : null }),
      )
      const campos = valoresDaEntradaPeloTotal(t)
      const m = modelo({
        itens,
        subtotais: [11_000],
        valorPorArquivo: true,
        arquivosComValor: [[{ nome: 'a.docx', valor: 8_000 }]],
        linhasDosItens: [frances.subtotal.linhas],
        ...campos,
      })
      const l = m.linhas[0]
      const soma = somaDosArquivos(l) + l.extras.reduce((a, x) => a + x.valor, 0) + m.minimoValor
      expect(soma).toBe(m.total)
      return m
    }
    // só o francês: 180 + 30 = 210; complemento 100
    expect(dos(null).minimoValor).toBe(10_000)
    expect(dos(null).total).toBe(21_000)
    // cliente 250 passa o francês: o bruto vira 250 e o complemento é 250 − 110 = 140, uma linha só
    const dois = dos(25_000)
    expect(dois.minimoValor).toBe(14_000)
    expect(dois.total).toBe(25_000)
    expect(dois.linhas[0].extras.map((x) => x.tipo)).toEqual(['envio'])
    // cliente 100 abaixo do francês: vale o francês, complemento igual
    expect(dos(10_000).minimoValor).toBe(10_000)
  })

  it('moeda e valores do total chegam ao modelo', () => {
    const t = totalDoOrcamento(
      [itemComLinhas('simples', [['servico', 8_000]], 'BRL')],
      params({ moeda: 'BRL', minimo: { valor: 10_000, moeda: 'BRL' } }),
    )
    const campos = valoresDaEntradaPeloTotal(t)
    expect(campos.moeda).toBe('BRL')
    const m = modelo({ itens: [item('simples', 'en', ['pt'])], subtotais: [8_000], urgente: true, ...campos })
    expect(m.moeda).toBe('BRL')
    expect(m.urgenciaValor).toBe(800)
  })

  it('total digitado só é "à mão" se difere do calculado', () => {
    const itens = [trad(10_000)]
    const igual = totalDoOrcamento(itens, params({ urgencia: { ativa: false, pct: null }, totalManual: 10_000 }))
    expect(valoresDaEntradaPeloTotal(igual).totalManual).toBe(false)
    const outro = totalDoOrcamento(itens, params({ urgencia: { ativa: false, pct: null }, totalManual: 9_000 }))
    expect(valoresDaEntradaPeloTotal(outro).totalManual).toBe(true)
  })

  it('opções vêm dos blocos da T-44', () => {
    const t = totalDoOrcamento(
      [trad(10_000), trad(15_000)],
      params({ comOpcoes: true, urgencia: { ativa: false, pct: null }, desconto: { tipo: 'valor', valor: 1_000 } }),
    )
    const prazo = { tipo: 'dias' as const, dias: 3 } as unknown as Parameters<typeof opcoesDaEntradaPelosBlocos>[1][0]
    expect(opcoesDaEntradaPelosBlocos(t, [prazo, prazo]).map((o) => [o.bruto, o.total])).toEqual([
      [10_000, 9_000],
      [15_000, 14_000],
    ])
    expect(valoresDaEntradaPeloTotal(t).total).toBe(9_000)
  })

  it('valor por arquivo: usa o total de cada arquivo e recusa outra moeda', () => {
    const r: ResultadoPorArquivo = {
      moeda: 'BRL',
      arquivos: [{ nome: 'a.pdf', moeda: 'BRL', palavras: 100, traducao: 900, formatacao: 100, total: 1_000 }],
      totalDoServico: 1_000,
      diferencaDoServico: 0,
      ajustado: false,
    }
    expect(arquivosComValorDoResultado(r, 'BRL')).toEqual([{ nome: 'a.pdf', valor: 1_000 }])
    expect(() => arquivosComValorDoResultado(r, 'USD' as never)).toThrow()
    expect(arquivosComValorDoResultado(null, 'BRL')).toBeUndefined()
  })
})

const somaDosArquivos = (l: { arquivos: { valor: number | null }[] }) =>
  l.arquivos.reduce((a, f) => a + (f.valor ?? 0), 0)

describe('extras em linha própria, com valor por arquivo (T-175, R1)', () => {
  const juramentada = (meio: 'correios' | 'motoboy' = 'correios') =>
    item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 2,
      nomesArquivos: ['a.docx', 'b.docx'],
      entrega: 'fisico',
      extras: { ...item('juramentada').extras, envio: { meio, valor: 3000 } },
    })
  const arquivos = [
    [
      { nome: 'a.docx', valor: 6000 },
      { nome: 'b.docx', valor: 4000 },
    ],
  ]
  const linhas = (...x: [TipoDeLinha, number][]) => [x.map(([tipo, centavos]) => ({ tipo, destino: null, centavos }))]
  // Serviço 10.000 + CDT 2.500 + apostilamento 1.800 + firma 1.200 + taxa 900 + envio 3.000 = 19.400
  const completo = linhas(
    ['servico', 10000],
    ['cdt', 2500],
    ['apostila', 1800],
    ['reconhecimento', 1200],
    ['taxa_servico', 900],
    ['envio', 3000],
  )

  it('cada extra vira uma linha, na ordem fixa, e o valor do serviço fica sem eles', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [19400],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: completo,
    })
    expect(m.linhas[0].extras).toEqual([
      { tipo: 'cdt', rotulo: 'CDT', valor: 2500 },
      { tipo: 'apostila', rotulo: 'Apostilamento', valor: 1800 },
      { tipo: 'reconhecimento', rotulo: 'Reconhecimento de firma', valor: 1200 },
      { tipo: 'taxa_servico', rotulo: 'Taxa de serviço', valor: 900 },
      { tipo: 'envio', rotulo: 'Envio por Correios', valor: 3000 },
    ])
    expect(m.linhas[0].valorSemExtras).toBe(10000)
    expect(m.linhas[0].valor).toBe(19400)
  })

  it('a conta fecha: arquivos + extras = valor da linha', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [19400],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: completo,
    })
    const l = m.linhas[0]
    const soArquivos = l.arquivos.reduce((a, f) => a + (f.valor ?? 0), 0)
    expect(soArquivos + l.extras.reduce((a, x) => a + x.valor, 0)).toBe(l.valor)
  })

  it('o envio leva o meio do item: Correios ou Motoboy', () => {
    const e = (meio: 'correios' | 'motoboy') =>
      modelo({
        itens: [juramentada(meio)],
        subtotais: [13000],
        valorPorArquivo: true,
        arquivosComValor: arquivos,
        linhasDosItens: linhas(['servico', 10000], ['envio', 3000]),
      }).linhas[0].extras
    expect(e('correios')).toEqual([{ tipo: 'envio', rotulo: 'Envio por Correios', valor: 3000 }])
    expect(e('motoboy')).toEqual([{ tipo: 'envio', rotulo: 'Envio por Motoboy', valor: 3000 }])
  })

  it('extra de valor zero não vira linha; sem extra algum, a lista é vazia', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [10000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: linhas(['servico', 10000], ['envio', 0], ['cdt', 0]),
    })
    expect(m.linhas[0].extras).toEqual([])
    expect(m.linhas[0].valorSemExtras).toBe(10000)
  })

  it('taxa por arquivo e formatação já estão no valor de cada arquivo: não são extras', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [13000],
      valorPorArquivo: true,
      arquivosComValor: [
        [
          { nome: 'a.docx', valor: 6000 },
          { nome: 'b.docx', valor: 7000 },
        ],
      ],
      linhasDosItens: linhas(['servico', 10000], ['taxa_arquivo', 1000], ['formatacao', 2000]),
    })
    expect(m.linhas[0].extras).toEqual([])
    expect(m.linhas[0].valorSemExtras).toBe(13000)
  })

  it('legendagem fora dos arquivos: linha "Legendagem" que fecha a conta', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [16000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: linhas(['servico', 10000], ['legenda', 3000], ['envio', 3000]),
    })
    const l = m.linhas[0]
    expect(l.extras).toEqual([
      { tipo: 'envio', rotulo: 'Envio por Correios', valor: 3000 },
      { tipo: 'legenda', rotulo: 'Legendagem', valor: 3000 },
    ])
    expect(somaDosArquivos(l) + l.extras.reduce((a, x) => a + x.valor, 0)).toBe(l.valor)
  })

  it('T-180: o complemento do mínimo (francês ou cliente) é uma linha própria e não vira "Ajuste"', () => {
    const base = {
      itens: [juramentada()],
      subtotais: [11000],
      valorPorArquivo: true,
      arquivosComValor: [[{ nome: 'a.docx', valor: 8000 }]],
      linhasDosItens: linhas(['servico', 8000], ['envio', 3000]),
    }
    const frances = modelo({ ...base, minimoValor: 10000, bruto: 21000, total: 21000 })
    expect(frances.minimoValor).toBe(10000)
    expect(frances.linhas[0].extras.map((x) => x.rotulo)).toEqual(['Envio por Correios'])
    const l = frances.linhas[0]
    expect(somaDosArquivos(l) + l.extras.reduce((a, x) => a + x.valor, 0) + frances.minimoValor).toBe(frances.total)
    // mínimo do cliente: o mesmo caminho (vem de bruto − brutoSemMinimo)
    expect(modelo({ ...base, minimoValor: 4000, bruto: 15000, total: 15000 }).minimoValor).toBe(4000)
    // sem mínimo, ou total digitado à mão: nada
    expect(modelo({ ...base, bruto: 11000, total: 11000 }).minimoValor).toBe(0)
    expect(modelo({ ...base, minimoValor: 10000, bruto: 21000, total: 20000, totalManual: true }).minimoValor).toBe(0)
  })

  it('arquivos que não somam o serviço (rateio com diferença de R$ 1,00 ou mais): linha "Ajuste" que fecha, mesmo negativa', () => {
    const faltando = modelo({
      itens: [juramentada()],
      subtotais: [10000],
      valorPorArquivo: true,
      arquivosComValor: [
        [
          { nome: 'a.docx', valor: 6000 },
          { nome: 'b.docx', valor: 3000 },
        ],
      ],
      linhasDosItens: linhas(['servico', 10000]),
    })
    expect(faltando.linhas[0].extras).toEqual([{ tipo: 'ajuste', rotulo: 'Ajuste', valor: 1000 }])
    const sobrando = modelo({
      itens: [juramentada()],
      subtotais: [10000],
      valorPorArquivo: true,
      arquivosComValor: [
        [
          { nome: 'a.docx', valor: 6000 },
          { nome: 'b.docx', valor: 5000 },
        ],
      ],
      linhasDosItens: linhas(['servico', 10000]),
    })
    expect(sobrando.linhas[0].extras).toEqual([{ tipo: 'ajuste', rotulo: 'Ajuste', valor: -1000 }])
    for (const m of [faltando, sobrando]) {
      const l = m.linhas[0]
      expect(somaDosArquivos(l) + l.extras.reduce((a, x) => a + x.valor, 0)).toBe(l.valor)
    }
  })

  it('o rateio real: diferença menor que R$ 1,00 vai para o último arquivo e a conta fecha sem ajuste', () => {
    const r = valorPorArquivo({
      moeda: 'BRL',
      arquivos: [
        { nome: 'a.docx', palavras: 333 },
        { nome: 'b.docx', palavras: 333 },
      ],
      unidade: 'palavra',
      preco: 1234,
      taxaPorArquivo: 0,
      valorDoServico: 8222,
      valorDaFormatacao: 0,
      externo: false,
    })
    const m = modelo({
      itens: [juramentada()],
      subtotais: [8222],
      valorPorArquivo: true,
      arquivosComValor: [arquivosComValorDoResultado(r, 'BRL') ?? []],
      linhasDosItens: linhas(['servico', 8222]),
    })
    expect(r?.ajustado).toBe(true)
    expect(m.linhas[0].extras).toEqual([])
  })

  it('o rateio real: diferença de R$ 1,00 ou mais não é ajustada pelo rateio; a linha "Ajuste" fecha', () => {
    const r = valorPorArquivo({
      moeda: 'BRL',
      arquivos: [
        { nome: 'a.docx', palavras: 1000 },
        { nome: 'b.docx', palavras: 1000 },
      ],
      unidade: 'palavra',
      preco: 1000,
      taxaPorArquivo: 0,
      valorDoServico: 20500,
      valorDaFormatacao: 0,
      externo: false,
    })
    expect(r?.ajustado).toBe(false)
    expect(r?.diferencaDoServico).toBe(500)
    const m = modelo({
      itens: [juramentada()],
      subtotais: [20500],
      valorPorArquivo: true,
      arquivosComValor: [arquivosComValorDoResultado(r, 'BRL') ?? []],
      linhasDosItens: linhas(['servico', 20500]),
    })
    const l = m.linhas[0]
    expect(l.extras).toEqual([{ tipo: 'ajuste', rotulo: 'Ajuste', valor: r?.diferencaDoServico ?? 0 }])
    expect(somaDosArquivos(l) + l.extras.reduce((a, x) => a + x.valor, 0)).toBe(l.valor)
  })

  it('cotação (valor estimado) e vídeo: sem tabela por arquivo, o "Valor:" do serviço e os extras bastam', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [13000],
      valorPorArquivo: true,
      arquivosComValor: [],
      linhasDosItens: linhas(['cotacao', 10000], ['envio', 3000]),
    })
    const l = m.linhas[0]
    expect(l.arquivosComValor).toBe(false)
    expect(l.valorSemExtras + l.extras.reduce((a, x) => a + x.valor, 0)).toBe(l.valor)
    expect(l.extras.map((x) => x.tipo)).toEqual(['envio'])
  })

  it('sem valor por arquivo os extras não saem em linha: ficam somados no valor', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [19400],
      valorPorArquivo: false,
      linhasDosItens: completo,
    })
    expect(m.linhas[0].extras).toEqual([])
    expect(m.linhas[0].valorSemExtras).toBe(19400)
  })

  it('serviço sem tabela por arquivo (Apostilamento, Interpretação): nada muda', () => {
    const apostilamento = item('apostilamento', null, [], {
      apostilamento: { quantidade: 2, valorCartorio: null, taxaServico: null },
    })
    const m = modelo({
      itens: [apostilamento],
      subtotais: [5000],
      valorPorArquivo: true,
      linhasDosItens: linhas(['apostilamento', 5000]),
    })
    expect(m.linhas[0].extras).toEqual([])
    expect(m.linhas[0].valorSemExtras).toBe(5000)
  })

  it('versão dupla e "+ idioma": os extras de todos os itens do grupo entram na mesma linha', () => {
    const p = item('juramentada', 'en', ['pt'], {
      extras: { ...item('juramentada').extras, envio: { meio: 'motoboy', valor: 2000 } },
    })
    const extra = item('juramentada', 'fr', ['pt'], { origemExtraDe: p.id })
    const m = modelo({
      itens: [p, extra],
      subtotais: [8000, 5000],
      valorPorArquivo: true,
      linhasDosItens: [
        [
          { tipo: 'servico', destino: null, centavos: 6000 },
          { tipo: 'envio', destino: null, centavos: 2000 },
        ],
        [
          { tipo: 'servico', destino: null, centavos: 4000 },
          { tipo: 'cdt', destino: null, centavos: 1000 },
        ],
      ],
    })
    expect(m.linhas).toHaveLength(1)
    expect(m.linhas[0].extras.map((x) => [x.tipo, x.valor])).toEqual([
      ['cdt', 1000],
      ['envio', 2000],
    ])
    expect(m.linhas[0].valorSemExtras).toBe(10000)
  })

  it('o rótulo da urgência leva o percentual, sem zeros sobrando', () => {
    expect(rotuloDaUrgencia(2000)).toBe('Taxa de urgência (20%)')
    expect(rotuloDaUrgencia(1550)).toBe('Taxa de urgência (15,5%)')
    expect(rotuloDaUrgencia(null)).toBe('Taxa de urgência')
  })

  it('a conta fecha com a urgência: arquivos + extras + urgência = bruto', () => {
    const t = totalDoOrcamento(
      [
        {
          servico: 'juramentada',
          subtotal: {
            moeda: 'BRL',
            total: 13000,
            linhas: [
              { tipo: 'servico', destino: null, centavos: 10000 },
              { tipo: 'envio', destino: null, centavos: 3000 },
            ],
          },
        },
      ],
      {
        moeda: 'BRL',
        urgencia: { ativa: true, pct: 2000 },
        minimo: null,
        dispensarMinimo: false,
        desconto: null,
        bv: null,
        totalManual: null,
        comOpcoes: false,
        valorPorArquivo: true,
      },
    )
    // A urgência vale só sobre o serviço (10.000 x 20%), nunca sobre o envio.
    const campos = valoresDaEntradaPeloTotal(t)
    const m = modelo({
      itens: [juramentada()],
      subtotais: [13000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: linhas(['servico', 10000], ['envio', 3000]),
      urgente: true,
      urgenciaPct: 2000,
      ...campos,
    })
    const l = m.linhas[0]
    const arquivosSoma = l.arquivos.reduce((a, f) => a + (f.valor ?? 0), 0)
    expect(m.urgenciaValor).toBe(2000)
    expect(arquivosSoma + l.extras.reduce((a, x) => a + x.valor, 0) + m.urgenciaValor).toBe(campos.bruto)
    expect(m.total).toBe(campos.bruto)
  })

  it('desconto: a conta fecha antes dele, e o desconto sai do total', () => {
    const m = modelo({
      itens: [juramentada()],
      subtotais: [13000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: linhas(['servico', 10000], ['envio', 3000]),
      bruto: 13000,
      total: 11700,
      desconto: 1300,
    })
    expect(m.descontoValor + m.total).toBe(13000)
  })
})

describe('mais de um idioma: nunca valor por arquivo (T-175, R2)', () => {
  const arquivos = [
    [
      { nome: 'a.docx', valor: 6000 },
      { nome: 'b.docx', valor: 4000 },
    ],
  ]

  it('dois idiomas de destino: só os nomes e o valor do serviço (a soma dos idiomas)', () => {
    const m = modelo({
      itens: [item('simples', 'en', ['pt', 'es'], { nomesArquivos: ['a.docx', 'b.docx'] })],
      subtotais: [17000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
    })
    const l = m.linhas[0]
    expect(l.tabelaParcial).toBe(true)
    expect(l.arquivosComValor).toBe(false)
    expect(l.arquivos).toEqual([
      { nome: 'a.docx', valor: null },
      { nome: 'b.docx', valor: null },
    ])
    expect(l.valorSemExtras).toBe(17000)
  })

  it('"+ idioma" de origem: o mesmo', () => {
    const p = item('simples', 'en', ['pt'], { nomesArquivos: ['a.docx', 'b.docx'] })
    const extra = item('simples', 'fr', ['pt'], { origemExtraDe: p.id })
    const m = modelo({
      itens: [p, extra],
      subtotais: [10000, 7000],
      valorPorArquivo: true,
      arquivosComValor: [arquivos[0], undefined],
    })
    expect(m.linhas[0].tabelaParcial).toBe(true)
    expect(m.linhas[0].arquivosComValor).toBe(false)
    expect(m.linhas[0].valorSemExtras).toBe(17000)
  })

  it('um idioma só: o valor por arquivo continua', () => {
    const m = modelo({
      itens: [item('simples', 'en', ['pt'], { nomesArquivos: ['a.docx', 'b.docx'] })],
      subtotais: [10000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
    })
    expect(m.linhas[0].tabelaParcial).toBe(false)
    expect(m.linhas[0].arquivosComValor).toBe(true)
  })
})

describe('urgência por opção (T-175)', () => {
  const dois = [item('simples', 'en', ['pt']), item('juramentada', 'en', ['pt'])]
  const prazo = { tipo: 'fatal' as const, prazoDias: 3, prazo: null, prazoHora: null, soInterpretacao: false }

  it('a opção carrega a taxa de urgência do seu bloco, só se o orçamento é urgente', () => {
    const opcoes = [
      { bruto: 12000, total: 12000, urgencia: 2000, prazo },
      { bruto: 20000, total: 20000, urgencia: 0, prazo },
    ]
    expect(modelo({ itens: dois, comOpcoes: true, urgente: true, opcoes }).opcoes.map((o) => o.urgencia)).toEqual([
      2000, 0,
    ])
    expect(modelo({ itens: dois, comOpcoes: true, urgente: false, opcoes }).opcoes.map((o) => o.urgencia)).toEqual([
      0, 0,
    ])
  })
})
