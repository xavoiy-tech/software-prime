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
  valoresDaEntradaPeloTotal,
} from './saidas'
import type { ItemComSubtotal } from './total'
import type { ResultadoPorArquivo } from './valorPorArquivo'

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
      { bruto: 10000, total: 9000, desconto: 1000, prazoTexto: '3 dias úteis após a aprovação' },
      { bruto: 20000, total: 20000, desconto: 0, prazoTexto: '3 dias úteis após a aprovação' },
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
