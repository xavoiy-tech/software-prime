import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import { somarValores } from '../dinheiro'
import type { CotacaoDeValor } from './cotacao'
import { DESTINO_VAZIO, type DestinoItem, EXTRAS_VAZIOS, type ItemOrcamento } from './item'
import {
  COMPLEMENTO_VAZIO,
  type ComplementoDeValor,
  type ParametrosDeValor,
  subtotaisDosItens,
  subtotalDoItem,
  taxaDoPar,
} from './subtotais'

const P: ParametrosDeValor = {
  moeda: 'BRL',
  catalogo: catalogoDeTeste(),
  padraoApostila: 16_414,
  padraoReconhecimento: 894,
  acrescimoCartorioPct: 10_000,
  acrescimoCotacaoPct: 10_000,
  taxasPorArquivo: new Map([
    ['en', 1200],
    ['es', 1500],
  ]),
}

const dest = (idioma: string | null, resto: Partial<DestinoItem> = {}): DestinoItem => ({
  ...DESTINO_VAZIO,
  idioma,
  ...resto,
})

/** Cotação do fornecedor em reais, sem acréscimo próprio (a moeda sempre vem junto da cotação). */
const EM_REAIS: CotacaoDeValor = { moedaFornecedor: 'BRL', acrescimoPct: null, valorClienteManual: null }

const cotacaoDe = (fornecedorValor: number | null) => ({ fornecedorValor, estimada: false })

function calc(
  it: ItemOrcamento,
  comp: Partial<ComplementoDeValor> = {},
  p: ParametrosDeValor = P,
  arquivos: number = it.quantidadeArquivos ?? 0,
) {
  return subtotalDoItem(it, { ...COMPLEMENTO_VAZIO, ...comp }, { arquivos, origemExtra: false }, p)
}

const tipos = (r: ReturnType<typeof calc>) => r.linhas.map((l) => l.tipo)
const valor = (r: ReturnType<typeof calc>, tipo: string) => r.linhas.find((l) => l.tipo === tipo)?.centavos

const simples = (palavras: number | null, preco: number | null, resto: Partial<ItemOrcamento> = {}) =>
  item('simples', 'en', ['pt'], { palavras, destinos: [dest('pt', { preco })], ...resto })

describe('linha de serviço (R1, R2, R4)', () => {
  it('1.234 palavras × R$ 0,0850 = R$ 104,89', () => {
    const r = calc(simples(1234, 850))
    expect(r.total).toBe(10_489)
    expect(r.moeda).toBe('BRL')
    expect(r.linhas).toEqual([{ tipo: 'servico', destino: 0, centavos: 10_489 }])
  })
  it('1.234 palavras em laudas (8,87) × R$ 35,10 = R$ 311,34', () => {
    expect(calc(simples(1234, 351_000), { unidade: 'lauda' }).total).toBe(31_134)
  })
  it('meio centavo arredonda para cima', () => {
    expect(calc(simples(1, 850)).total).toBe(9)
  })
  it('quantidade nula ou preço nulo = zero', () => {
    expect(calc(simples(null, 850)).total).toBe(0)
    expect(calc(simples(1234, null)).total).toBe(0)
  })
  it('palavras + previstas são somadas', () => {
    expect(calc(simples(1000, 850), { palavrasPrevistas: 234 }).total).toBe(10_489)
  })
  it('unidade documento usa os arquivos', () => {
    expect(calc(simples(null, 500_000, { quantidadeArquivos: 3 }), { unidade: 'documento' }).total).toBe(15_000)
  })
  it('unidade página soma as páginas', () => {
    expect(calc(simples(null, 20_000), { unidade: 'pagina', paginasDosDocumentos: [2, 3, 5] }).total).toBe(2000)
  })
  it('hora usa a quantidade digitada (2,5 h × R$ 60,00)', () => {
    expect(calc(simples(null, 600_000), { unidade: 'hora', quantidadeManual: 250 }).total).toBe(15_000)
  })
  it('serviço sem par tem uma linha sem destino', () => {
    const r = calc(item('revisao', 'en', [], { palavras: 1234, destinos: [dest(null, { preco: 850 })] }))
    expect(r.linhas).toEqual([{ tipo: 'servico', destino: null, centavos: 10_489 }])
  })
})

describe('dois destinos (R4, R6)', () => {
  const dois = (p1: number | null, p2: number | null) =>
    item('simples', 'en', ['pt', 'es'], {
      palavras: 1234,
      destinos: [dest('pt', { preco: p1 }), dest('es', { preco: p2 })],
    })

  it('soma das linhas, cada uma com o seu preço', () => {
    const r = calc(dois(850, 1000))
    expect(r.linhas).toEqual([
      { tipo: 'servico', destino: 0, centavos: 10_489 },
      { tipo: 'servico', destino: 1, centavos: 12_340 },
    ])
    expect(r.total).toBe(22_829)
  })
  it('destino sem preço = zero e o outro continua', () => {
    const r = calc(dois(850, null))
    expect(r.total).toBe(10_489)
    expect(r.linhas[1].centavos).toBe(0)
  })
  it('valor zero no item todo = total zero', () => {
    expect(calc(dois(null, null)).total).toBe(0)
    expect(calc(item('simples', 'en', ['pt'])).total).toBe(0)
  })
  it('cada linha é arredondada antes da soma (pergunta 1)', () => {
    // 1 palavra × R$ 0,085 em dois destinos: R$ 0,09 + R$ 0,09 = R$ 0,18 (soma exata daria R$ 0,17)
    const it = item('simples', 'en', ['pt', 'es'], {
      palavras: 1,
      destinos: [dest('pt', { preco: 850 }), dest('es', { preco: 850 })],
    })
    expect(calc(it).total).toBe(18)
  })
})

describe('cotação do fornecedor (R5, R14 a R17)', () => {
  const externo = (valorFornecedor: number | null, resto: Partial<ItemOrcamento> = {}) =>
    item('simples', 'it', ['pt'], {
      palavras: 1234,
      destinos: [dest('pt', { preco: 850, cotacao: cotacaoDe(valorFornecedor) })],
      ...resto,
    })

  it('a linha vale o valor ao cliente, não quantidade × preço', () => {
    const r = calc(externo(10_000), { cotacoes: [EM_REAIS] })
    expect(r.linhas).toEqual([{ tipo: 'cotacao', destino: 0, centavos: 20_000 }])
    expect(r.total).toBe(20_000)
  })
  it('acréscimo próprio da cotação', () => {
    const cotacao: CotacaoDeValor = { moedaFornecedor: 'BRL', acrescimoPct: 3733, valorClienteManual: null }
    expect(calc(externo(30_000), { cotacoes: [cotacao] }).total).toBe(41_199)
  })
  it('acréscimo padrão vem da configuração', () => {
    expect(calc(externo(10_000), { cotacoes: [EM_REAIS] }, { ...P, acrescimoCotacaoPct: 5000 }).total).toBe(15_000)
  })
  it('fornecedor ainda sem valor = zero', () => {
    expect(calc(externo(null)).total).toBe(0)
  })
  it('orçamento em dólar com fornecedor em reais: só vale o valor digitado, sem converter', () => {
    const usd: ParametrosDeValor = { ...P, moeda: 'USD' }
    const manual: CotacaoDeValor = { moedaFornecedor: 'BRL', acrescimoPct: null, valorClienteManual: 50_000 }
    const r = calc(externo(10_000), { cotacoes: [manual] }, usd)
    expect(r.total).toBe(50_000)
    expect(r.moeda).toBe('USD')
    expect(calc(externo(10_000), { cotacoes: [{ ...manual, valorClienteManual: null }] }, usd).total).toBe(0)
  })
  it('orçamento em dólar com fornecedor em dólar funciona', () => {
    const usd: ParametrosDeValor = { ...P, moeda: 'USD' }
    const c: CotacaoDeValor = { moedaFornecedor: 'USD', acrescimoPct: null, valorClienteManual: null }
    expect(calc(externo(10_000), { cotacoes: [c] }, usd).total).toBe(20_000)
  })
  it('orçamento em dólar com a cotação do destino ausente: recusa, não assume a moeda do fornecedor', () => {
    const usd: ParametrosDeValor = { ...P, moeda: 'USD' }
    expect(() => calc(externo(10_000), {}, usd)).toThrow(/moeda do fornecedor/)
    expect(() => calc(externo(10_000), { cotacoes: [null] }, usd)).toThrow(/moeda do fornecedor/)
  })
  it('cotação ausente sem valor do fornecedor conta zero', () => {
    expect(calc(externo(null), {}, { ...P, moeda: 'USD' }).total).toBe(0)
  })
  it('item misto: um destino interno e um externo', () => {
    const it = item('simples', 'en', ['pt', 'it'], {
      palavras: 1234,
      destinos: [dest('pt', { preco: 850 }), dest('it', { cotacao: cotacaoDe(10_000) })],
    })
    const r = calc(it, { cotacoes: [null, EM_REAIS] })
    expect(r.linhas).toEqual([
      { tipo: 'servico', destino: 0, centavos: 10_489 },
      { tipo: 'cotacao', destino: 1, centavos: 20_000 },
    ])
    expect(r.total).toBe(30_489)
  })
})

describe('interpretação (R16)', () => {
  const interpretacao = (c: Partial<CotacaoDeValor>, fornecedor: number | null = null) =>
    calc(item('interpretacao', 'en', ['pt'], { destinos: [dest('pt', { cotacao: cotacaoDe(fornecedor) })] }), {
      cotacoes: [{ moedaFornecedor: 'BRL', acrescimoPct: null, valorClienteManual: null, ...c }],
    })

  it('dois intérpretes somam e recebem o acréscimo', () => {
    const r = interpretacao({ interpretes: [{ valor: 10_000 }, { valor: 5000 }] })
    expect(r.linhas).toEqual([{ tipo: 'cotacao', destino: 0, centavos: 30_000 }])
  })
  it('um intérprete sem valor deixa a cotação sem valor (zero)', () => {
    expect(interpretacao({ interpretes: [{ valor: 10_000 }, { valor: null }] }).total).toBe(0)
  })
  it('sem intérpretes vale o valor do fornecedor do destino', () => {
    expect(interpretacao({}, 10_000).total).toBe(20_000)
    expect(interpretacao({}).total).toBe(0)
  })
})

describe('vídeo e legendagem (R7)', () => {
  const video = (resto: Partial<ItemOrcamento> = {}, preco: Partial<DestinoItem> = {}) =>
    item('video', 'en', ['pt'], {
      palavras: 1000,
      videos: [{ duracaoSeg: 90 }],
      destinos: [dest('pt', { precoVideo: 850, precoLegendaMinuto: 20_000, ...preco })],
      ...resto,
    })

  it('tradução por palavra: 1.000 palavras × R$ 0,085', () => {
    const r = calc(video(), { unidadeVideo: 'palavra' })
    expect(r.linhas).toEqual([{ tipo: 'video', destino: 0, centavos: 8500 }])
  })
  it('tradução por lauda: 7,19 laudas', () => {
    expect(calc(video({}, { precoVideo: 351_000 })).total).toBe(25_237)
  })
  it('legendagem: 90 s × R$ 2,00 por minuto = R$ 3,00', () => {
    const r = calc(video({ legenda: true, legendaTipo: 'srt' }), { unidadeVideo: 'palavra' })
    expect(valor(r, 'legenda')).toBe(300)
    expect(r.total).toBe(8800)
  })
  it('legendagem de 61 s usa os segundos exatos (R$ 2,03, não 1,02 min × 2,00)', () => {
    const r = calc(video({ legenda: true, videos: [{ duracaoSeg: 61 }] }))
    expect(valor(r, 'legenda')).toBe(203)
  })
  it('sem a legenda marcada não há linha de legendagem', () => {
    expect(tipos(calc(video()))).toEqual(['video'])
  })
  it('destino em cotação não cobra a tradução, mas a legendagem continua somada', () => {
    const r = calc(video({ idiomaOrigem: 'it', legenda: true }, { cotacao: cotacaoDe(10_000) }), {
      cotacoes: [EM_REAIS],
    })
    expect(r.linhas).toEqual([
      { tipo: 'cotacao', destino: 0, centavos: 20_000 },
      { tipo: 'legenda', destino: 0, centavos: 300 },
    ])
  })
  it('vários vídeos somam os segundos', () => {
    const r = calc(video({ legenda: true, videos: [{ duracaoSeg: 60 }, { duracaoSeg: 30 }] }))
    expect(valor(r, 'legenda')).toBe(300)
  })
})

describe('legendagem na Tradução Simples (R8)', () => {
  const legenda = (resto: Partial<ItemOrcamento> = {}) =>
    item('simples', 'en', ['pt'], {
      temArquivoDeMidia: true,
      legenda: true,
      destinos: [dest('pt', { precoLegendaMinuto: 20_000 })],
      ...resto,
    })

  it('minutos digitados ganham da duração dos arquivos', () => {
    const r = calc(legenda({ minutosLegenda: 12.5 }), { segundosAudioVideo: 100 })
    expect(valor(r, 'legenda')).toBe(2500)
  })
  it('sem minutos digitados usa a duração dos arquivos, em 2 casas (100 s = 1,67 min)', () => {
    expect(valor(calc(legenda(), { segundosAudioVideo: 100 }), 'legenda')).toBe(334)
  })
  it('sem arquivo de áudio/vídeo não há legendagem', () => {
    expect(tipos(calc(legenda({ temArquivoDeMidia: false, minutosLegenda: 10 })))).not.toContain('legenda')
  })
  it('em outro serviço não existe legendagem', () => {
    const it = item('juramentada', 'en', ['pt'], {
      temArquivoDeMidia: true,
      legenda: true,
      minutosLegenda: 10,
      entrega: 'digital',
    })
    expect(tipos(calc(it))).not.toContain('legenda')
  })
  it('legenda desmarcada não cobra', () => {
    expect(tipos(calc(legenda({ legenda: false, minutosLegenda: 10 })))).not.toContain('legenda')
  })
})

describe('formatação (R9, R10)', () => {
  const formatado = (resto: Partial<ItemOrcamento>, para: string[] = ['pt']) =>
    item('simples', 'en', para, { precoFormatacao: 50_000, ...resto })

  it('Diagramação: páginas × preço por página', () => {
    const r = calc(formatado({ formatacao: 'diagramacao', paginas: 10 }))
    expect(valor(r, 'formatacao')).toBe(5000)
  })
  it('Imagens diagramadas: imagens × preço por imagem', () => {
    const r = calc(formatado({ formatacao: 'imagens_diagramadas', imagens: 4, precoFormatacao: 30_000 }))
    expect(valor(r, 'formatacao')).toBe(1200)
  })
  it('Editoração com 3 destinos custa 3 vezes', () => {
    const r = calc(formatado({ formatacao: 'editoracao', paginas: 2 }, ['pt', 'es', 'fr']))
    expect(valor(r, 'formatacao')).toBe(3000)
    expect(r.total).toBe(3000)
  })
  it('Diagramação com 3 destinos cobra uma vez só', () => {
    const r = calc(formatado({ formatacao: 'diagramacao', paginas: 2 }, ['pt', 'es', 'fr']))
    expect(valor(r, 'formatacao')).toBe(1000)
  })
  it('Texto corrido e Não aplicável não cobram', () => {
    expect(tipos(calc(formatado({ formatacao: 'texto_corrido', paginas: 10 })))).not.toContain('formatacao')
    expect(tipos(calc(formatado({ formatacao: 'nao_aplicavel', paginas: 10 })))).not.toContain('formatacao')
  })
  it('serviço sem formatação (Revisão, Vídeo, Juramentada) não cobra', () => {
    for (const s of ['revisao', 'video', 'juramentada'] as const) {
      const it = item(s, 'en', s === 'revisao' ? [] : ['pt'], {
        formatacao: 'diagramacao',
        paginas: 10,
        precoFormatacao: 50_000,
      })
      expect(tipos(calc(it))).not.toContain('formatacao')
    }
  })
  it('páginas ou preço vazios = linha com zero', () => {
    expect(valor(calc(formatado({ formatacao: 'diagramacao' })), 'formatacao')).toBe(0)
  })
  it('o item "+ idioma" de origem não cobra formatação (já está no principal)', () => {
    const principal = formatado({ formatacao: 'diagramacao', paginas: 10 })
    const filho = item('simples', 'es', ['pt'], { origemExtraDe: principal.id, paginas: 10, precoFormatacao: 50_000 })
    const [a, b] = subtotaisDosItens([principal, filho], [], P)
    expect(tipos(a)).toContain('formatacao')
    expect(tipos(b)).not.toContain('formatacao')
  })
})

describe('taxa de serviço por par (R11, taxaDoPar)', () => {
  it('lê o idioma que não é português, nos dois sentidos', () => {
    expect(taxaDoPar('pt', 'en', P.taxasPorArquivo)).toBe(1200)
    expect(taxaDoPar('en', 'pt', P.taxasPorArquivo)).toBe(1200)
    expect(taxaDoPar('pt', 'es', P.taxasPorArquivo)).toBe(1500)
  })
  it('par sem português, sem taxa cadastrada ou incompleto = sem taxa', () => {
    expect(taxaDoPar('es', 'en', P.taxasPorArquivo)).toBeNull()
    expect(taxaDoPar('pt', 'fr', P.taxasPorArquivo)).toBeNull()
    expect(taxaDoPar('pt', 'pt', P.taxasPorArquivo)).toBeNull()
    expect(taxaDoPar(null, 'en', P.taxasPorArquivo)).toBeNull()
    expect(taxaDoPar('pt', null, P.taxasPorArquivo)).toBeNull()
  })
})

describe('taxa por arquivo da juramentada (R11)', () => {
  const jur = (de: string, para: string[], resto: Partial<ItemOrcamento> = {}) =>
    item('juramentada', de, para, { quantidadeArquivos: 4, entrega: 'digital', ...resto })

  it('4 arquivos × R$ 12,00 em PT→EN, somada ao serviço', () => {
    const r = calc(jur('pt', ['en'], { palavras: 1234, destinos: [dest('en', { preco: 850 })] }))
    expect(r.linhas).toEqual([
      { tipo: 'servico', destino: 0, centavos: 10_489 },
      { tipo: 'taxa_arquivo', destino: 0, centavos: 4800 },
    ])
    expect(r.total).toBe(15_289)
  })
  it('EN→PT também', () => {
    expect(valor(calc(jur('en', ['pt'])), 'taxa_arquivo')).toBe(4800)
  })
  it('ES→EN (sem português) e par sem taxa cadastrada: sem taxa', () => {
    expect(tipos(calc(jur('es', ['en'])))).not.toContain('taxa_arquivo')
    expect(tipos(calc(jur('pt', ['fr'])))).not.toContain('taxa_arquivo')
  })
  it('dois destinos: uma taxa por destino, cada uma do seu par', () => {
    const r = calc(jur('pt', ['en', 'es']))
    expect(r.linhas.filter((l) => l.tipo === 'taxa_arquivo')).toEqual([
      { tipo: 'taxa_arquivo', destino: 0, centavos: 4800 },
      { tipo: 'taxa_arquivo', destino: 1, centavos: 6000 },
    ])
  })
  it('taxa removida do serviço inteiro', () => {
    expect(tipos(calc(jur('pt', ['en']), { semTaxaArquivo: true }))).not.toContain('taxa_arquivo')
  })
  it('destino em cotação não cobra a taxa', () => {
    const r = calc(jur('pt', ['it'], { destinos: [dest('it', { cotacao: cotacaoDe(10_000) })] }), {
      cotacoes: [EM_REAIS],
    })
    expect(tipos(r)).toEqual(['cotacao'])
  })
  it('fora da juramentada não há taxa por arquivo', () => {
    expect(tipos(calc(item('simples', 'pt', ['en'], { quantidadeArquivos: 4 })))).not.toContain('taxa_arquivo')
    expect(tipos(calc(item('certificada', 'pt', ['en'], { quantidadeArquivos: 4 })))).not.toContain('taxa_arquivo')
  })
  it('a tabela de taxas vem do parâmetro (nada fixo)', () => {
    const outra = { ...P, taxasPorArquivo: new Map([['en', 2000]]) }
    expect(valor(calc(jur('pt', ['en']), {}, outra), 'taxa_arquivo')).toBe(8000)
  })
})

describe('extras da juramentada (R12)', () => {
  const comExtras = (extras: Partial<ItemOrcamento['extras']>, resto: Partial<ItemOrcamento> = {}) =>
    item('juramentada', 'pt', ['en'], {
      quantidadeArquivos: 3,
      entrega: 'digital',
      extras: { ...EXTRAS_VAZIOS, ...extras },
      ...resto,
    })

  const completo = {
    cdt: { valorTotal: 20_000 },
    apostila: { valorUnitario: 4500 },
    reconhecimento: { valorUnitario: null },
    taxaServico: 3000,
    envio: { meio: 'correios' as const, valor: 2500 },
  }

  it('CDT, apostila, reconhecimento, taxa de serviço e envio', () => {
    const r = calc(comExtras(completo))
    expect(valor(r, 'cdt')).toBe(20_000)
    expect(valor(r, 'apostila')).toBe(27_000)
    expect(valor(r, 'reconhecimento')).toBe(5364)
    expect(valor(r, 'taxa_servico')).toBe(3000)
    expect(valor(r, 'envio')).toBe(2500)
    expect(r.total).toBe(61_464)
  })
  it('CDT é o valor total digitado: não multiplica por arquivo', () => {
    expect(valor(calc(comExtras({ cdt: { valorTotal: 20_000 } }, { quantidadeArquivos: 10 })), 'cdt')).toBe(20_000)
  })
  it('apostila: 3 arquivos × R$ 45,00 × 2 (acréscimo de 100%)', () => {
    expect(valor(calc(comExtras({ apostila: { valorUnitario: 4500 } })), 'apostila')).toBe(27_000)
  })
  it('acréscimo de 0% não acrescenta', () => {
    const r = calc(comExtras({ apostila: { valorUnitario: 4500 } }), { acrescimoApostilaPct: 0 })
    expect(valor(r, 'apostila')).toBe(13_500)
  })
  it('acréscimo 50% do reconhecimento só vale para ele', () => {
    const r = calc(comExtras({ apostila: { valorUnitario: 4500 }, reconhecimento: { valorUnitario: 1000 } }), {
      acrescimoReconhecimentoPct: 5000,
    })
    expect(valor(r, 'apostila')).toBe(27_000)
    expect(valor(r, 'reconhecimento')).toBe(4500)
  })
  it('valor vazio usa o padrão do cartório da configuração', () => {
    const r = calc(comExtras({ apostila: { valorUnitario: null } }))
    expect(valor(r, 'apostila')).toBe(98_484)
    expect(
      valor(calc(comExtras({ apostila: { valorUnitario: null } }), {}, { ...P, padraoApostila: null }), 'apostila'),
    ).toBe(0)
  })
  it('taxa de serviço só entra com CDT, apostila ou reconhecimento', () => {
    expect(tipos(calc(comExtras({ etiqueta: true, taxaServico: 3000 })))).not.toContain('taxa_servico')
    expect(valor(calc(comExtras({ cdt: { valorTotal: 100 }, taxaServico: 3000 })), 'taxa_servico')).toBe(3000)
  })
  it('envio só entra quando precisa de envio', () => {
    const envio = { meio: 'motoboy' as const, valor: 3000 }
    expect(valor(calc(comExtras({ envio }, { entrega: 'fisico' })), 'envio')).toBe(3000)
    expect(tipos(calc(comExtras({ envio }, { entrega: 'digital' })))).not.toContain('envio')
    expect(valor(calc(comExtras({ envio, cdt: { valorTotal: 100 } }, { entrega: 'digital' })), 'envio')).toBe(3000)
  })
  it('entrega digital simples não cobra nenhum extra', () => {
    expect(tipos(calc(comExtras({})))).toEqual(['servico', 'taxa_arquivo'])
  })
  it('fora da juramentada os extras valem zero', () => {
    const it = item('simples', 'pt', ['en'], { quantidadeArquivos: 3, extras: { ...EXTRAS_VAZIOS, ...completo } })
    expect(calc(it).total).toBe(0)
    expect(tipos(calc(it))).toEqual(['servico'])
  })
  it('o item "+ idioma" de origem não cobra CDT, taxa de serviço nem envio; a taxa por arquivo continua', () => {
    const extras = {
      ...EXTRAS_VAZIOS,
      cdt: { valorTotal: 20_000 },
      taxaServico: 3000,
      envio: { meio: 'correios' as const, valor: 2500 },
    }
    const principal = item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 3,
      entrega: 'digital',
      palavras: 1000,
      extras,
      destinos: [dest('pt', { preco: 850 })],
    })
    const filho = item('juramentada', 'es', ['pt'], {
      origemExtraDe: principal.id,
      palavras: 500,
      extras,
      destinos: [dest('pt', { preco: 850 })],
    })
    const [a, b] = subtotaisDosItens([principal, filho], [], P)
    expect(a.total).toBe(8500 + 3600 + 20_000 + 3000 + 2500)
    expect(b.linhas).toEqual([
      { tipo: 'servico', destino: 0, centavos: 4250 },
      { tipo: 'taxa_arquivo', destino: 0, centavos: 4500 },
    ])
    expect(b.total).toBe(8750)
  })
})

describe('percentual dos extras de cartório: de 0 a 999,99%', () => {
  const jurApostila = item('juramentada', 'pt', ['en'], {
    quantidadeArquivos: 3,
    entrega: 'digital',
    extras: {
      ...EXTRAS_VAZIOS,
      apostila: { valorUnitario: 4500 },
      reconhecimento: { valorUnitario: 1000 },
      taxaServico: 0,
    },
  })
  it('acréscimo negativo da apostila ou do reconhecimento é recusado', () => {
    expect(() => calc(jurApostila, { acrescimoApostilaPct: -20_000 })).toThrow()
    expect(() => calc(jurApostila, { acrescimoReconhecimentoPct: -1 })).toThrow()
  })
  it('acréscimo padrão negativo ou acima de 999,99% da configuração é recusado', () => {
    expect(() => calc(jurApostila, {}, { ...P, acrescimoCartorioPct: -1 })).toThrow()
    expect(() => calc(jurApostila, {}, { ...P, acrescimoCartorioPct: 100_000 })).toThrow()
  })
  it('acréscimo do apostilamento avulso negativo é recusado', () => {
    const apo = item('apostilamento', null, [], {
      apostilamento: { quantidade: 2, valorCartorio: 10_000, taxaServico: 0 },
    })
    expect(() => calc(apo, { acrescimoApostilamentoPct: -20_000 })).toThrow()
  })
})

describe('apostilamento avulso (R13)', () => {
  const apostilamento = (a: NonNullable<ItemOrcamento['apostilamento']> | null, resto: Partial<ItemOrcamento> = {}) =>
    item('apostilamento', null, [], { apostilamento: a, ...resto })

  it('2 apostilas × R$ 100,00 × (1 + 100%) + taxa de R$ 30,00', () => {
    const r = calc(apostilamento({ quantidade: 2, valorCartorio: 10_000, taxaServico: 3000 }))
    expect(r.linhas).toEqual([{ tipo: 'apostilamento', destino: null, centavos: 43_000 }])
  })
  it('cartório vazio usa o padrão da configuração', () => {
    expect(calc(apostilamento({ quantidade: 1, valorCartorio: null, taxaServico: 0 })).total).toBe(32_828)
  })
  it('sem arquivos = só a taxa de serviço', () => {
    expect(calc(apostilamento({ quantidade: null, valorCartorio: 10_000, taxaServico: 3000 })).total).toBe(3000)
  })
  it('sem a quantidade, usa os arquivos efetivos', () => {
    const r = calc(apostilamento({ quantidade: null, valorCartorio: 10_000, taxaServico: 0 }), {}, P, 2)
    expect(r.total).toBe(40_000)
  })
  it('acréscimo próprio do apostilamento', () => {
    const r = calc(apostilamento({ quantidade: 2, valorCartorio: 10_000, taxaServico: 0 }), {
      acrescimoApostilamentoPct: 0,
    })
    expect(r.total).toBe(20_000)
  })
  it('sem dados do apostilamento = zero', () => {
    expect(calc(apostilamento(null)).total).toBe(0)
  })
  it('não tem linha por destino nem formatação', () => {
    const r = calc(
      apostilamento(
        { quantidade: 1, valorCartorio: 100, taxaServico: 0 },
        { formatacao: 'diagramacao', paginas: 5, precoFormatacao: 100 },
      ),
    )
    expect(tipos(r)).toEqual(['apostilamento'])
  })
})

describe('lista de itens, "mesmo arquivo" em cadeia (R3, R6)', () => {
  const doc: ComplementoDeValor = { ...COMPLEMENTO_VAZIO, unidade: 'documento' }
  const porDocumento = (servico: 'simples' | 'revisao', resto: Partial<ItemOrcamento> = {}) =>
    item(servico, 'en', servico === 'revisao' ? [] : ['pt'], {
      destinos: [dest(servico === 'revisao' ? null : 'pt', { preco: 100_000 })],
      ...resto,
    })

  it('item 2 e item 3 herdam os arquivos do item 1', () => {
    const itens = [
      porDocumento('simples', { quantidadeArquivos: 3 }),
      porDocumento('revisao', { mesmoArquivoAnterior: true }),
      porDocumento('simples', { mesmoArquivoAnterior: true }),
    ]
    const r = subtotaisDosItens(itens, [doc, doc, doc], P)
    expect(r.map((x) => x.total)).toEqual([3000, 3000, 3000])
  })
  it('item com arquivos próprios não herda', () => {
    const itens = [
      porDocumento('simples', { quantidadeArquivos: 3 }),
      porDocumento('revisao', { mesmoArquivoAnterior: true, quantidadeArquivos: 5 }),
    ]
    expect(subtotaisDosItens(itens, [doc, doc], P).map((x) => x.total)).toEqual([3000, 5000])
  })
  it('primeiro item "mesmo arquivo" = 0 arquivos', () => {
    const itens = [porDocumento('revisao', { mesmoArquivoAnterior: true })]
    expect(subtotaisDosItens(itens, [doc], P)[0].total).toBe(0)
  })
  it('item sem complemento usa o complemento vazio', () => {
    expect(subtotaisDosItens([simples(1234, 850)], [], P)[0].total).toBe(10_489)
  })
  it('a T-44 soma os itens só com o que esta tarefa devolve', () => {
    const itens = [simples(1234, 850), simples(1234, 850, { palavras: 1000 })]
    const subs = subtotaisDosItens(itens, [], P)
    const total = somarValores(
      subs.map((s) => ({ centavos: s.total, moeda: s.moeda })),
      'BRL',
    )
    expect(total.centavos).toBe(10_489 + 8500)
  })
  it('o total é sempre a soma das linhas', () => {
    const r = calc(
      item('juramentada', 'pt', ['en', 'es'], {
        palavras: 1234,
        quantidadeArquivos: 3,
        entrega: 'fisico',
        extras: {
          ...EXTRAS_VAZIOS,
          cdt: { valorTotal: 1234 },
          taxaServico: 77,
          envio: { meio: 'correios', valor: 555 },
        },
        destinos: [dest('en', { preco: 851 }), dest('es', { preco: 777 })],
      }),
    )
    expect(r.total).toBe(r.linhas.reduce((a, l) => a + l.centavos, 0))
  })
})

describe('limites e entradas inválidas', () => {
  it('quantidade enorme que estouraria o inteiro seguro lança erro', () => {
    expect(() => calc(simples(null, 1_000_000), { unidade: 'hora', quantidadeManual: 2 ** 50 })).toThrow()
  })
  it('valores negativos são recusados', () => {
    expect(() => calc(simples(1234, -850))).toThrow()
    expect(() => calc(simples(-1, 850))).toThrow()
    expect(() => calc(simples(1234, 850), {}, P, -1)).toThrow()
    expect(() => calc(simples(1234, 850, { precoFormatacao: -1, formatacao: 'diagramacao', paginas: 1 }))).toThrow()
  })
  it('acréscimo da configuração acima de 999,99% é recusado', () => {
    const it = item('simples', 'it', ['pt'], { destinos: [dest('pt', { cotacao: cotacaoDe(10_000) })] })
    expect(() => calc(it, {}, { ...P, acrescimoCotacaoPct: 100_000 })).toThrow()
  })
})
