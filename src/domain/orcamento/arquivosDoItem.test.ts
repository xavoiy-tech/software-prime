import { describe, expect, it } from 'vitest'
import type { LeituraArquivo } from '@/domain/arquivos'
import { catalogoDeTeste } from '@/testes/orcamento'
import {
  AVISO_DEIXE_UM_ARQUIVO,
  AVISO_MARQUE_OS_ARQUIVOS,
  alternarPaginasParciais,
  aplicarLeituraAoBloco,
  aplicarLeituraAoItem,
  cabecalhoDaLista,
  colarNomesNaLista,
  ligarValorPorArquivo,
  mensagensDaLeitura,
  mudarPaginasDoArquivo,
  mudarPalavrasDoArquivo,
  mudarSelecaoDePaginas,
  nomesDoTextoEditado,
  palavrasDoBlocoPorArquivo,
  podeSepararArquivos,
  removerArquivo,
  separarArquivos,
  situacaoDaSelecao,
  somaDasPalavrasPorArquivo,
  textoDoAvisoDeFormatacao,
  trocarListaDeNomes,
} from './arquivosDoItem'
import { type ContextoDoFormulario, type EstadoDoFormulario, normalizar } from './formulario'
import { type ArquivoGravavel, type ItemGravavel, novoItemGravavel, novoOrcamento } from './gravacao'
import type { Servico } from './item'

// ---------------------------------------------------------------------------
// Auxiliares

function contexto(): ContextoDoFormulario {
  let n = 0
  return { catalogo: catalogoDeTeste(), novoId: () => `id-${++n}` }
}

function arq(nome: string, extra: Partial<ArquivoGravavel> = {}): ArquivoGravavel {
  return {
    id: `a-${nome}`,
    nome,
    paginas: null,
    imagens: null,
    digitalizado: null,
    palavrasWord: null,
    duracaoSegundos: null,
    selecaoPaginas: '',
    palavras: null,
    ...extra,
  }
}

function bloco(servico: Servico, extra: Partial<ItemGravavel> = {}, id = 'i1'): ItemGravavel {
  return { ...novoItemGravavel(id, servico, `${id}-d0`), ...extra }
}

function estadoCom(
  itens: ItemGravavel[],
  orc: Partial<EstadoDoFormulario['orc']> = {},
  mesmo: boolean | null = false,
): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), mesmoServicoEPar: mesmo, itens, ...orc },
    clienteTexto: 'Acme',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  }
}

const lido = (nome: string, extra: Partial<LeituraArquivo> = {}): LeituraArquivo => ({
  nome,
  paginas: null,
  imagens: null,
  digitalizado: null,
  palavrasWord: null,
  duracaoSegundos: null,
  ...extra,
})

const nomes = (it: ItemGravavel) => it.arquivos.map((a) => a.nome)

function ids() {
  let n = 0
  return () => `novo-${++n}`
}

// ---------------------------------------------------------------------------
// Ler os arquivos

describe('aplicarLeituraAoItem', () => {
  const tres = [
    lido('a.pdf', { paginas: 3, digitalizado: false }),
    lido('b.docx', { paginas: null, palavrasWord: 2000, imagens: 1 }),
    lido('c.jpg', { paginas: 1 }),
  ]

  it('item novo com PDF, Word e JPG: ids novos, páginas, Word contado e palavras do bloco', () => {
    const { item, resumo } = aplicarLeituraAoItem(bloco('simples'), tres, ids())
    expect(nomes(item)).toEqual(['a.pdf', 'b.docx', 'c.jpg'])
    expect(item.arquivos.map((a) => a.id)).toEqual(['novo-1', 'novo-2', 'novo-3'])
    expect(item.arquivos.map((a) => a.paginas)).toEqual([3, null, 1])
    expect(item.arquivos[1].palavrasWord).toBe(2000)
    expect(item.arquivos[1].palavras).toBe(2000)
    expect(item.arquivos[1].imagens).toBe(1)
    expect(item.palavras).toBeNull() // só um dos três é Word: não soma
    expect(resumo.palavrasWord).toEqual({ total: 2000, arquivos: 1, todos: false })
  })

  it('relendo os mesmos nomes mantém ids, seleção de páginas e palavras digitadas', () => {
    const antes = bloco('simples', {
      palavras: 500,
      arquivos: [
        arq('a.pdf', { id: 'x1', paginas: 10, selecaoPaginas: '1-3', palavras: 700 }),
        arq('c.jpg', { id: 'x3', palavras: 40 }),
      ],
    })
    const { item } = aplicarLeituraAoItem(antes, [lido('a.pdf', { paginas: 10 }), lido('c.jpg', { paginas: 1 })], ids())
    expect(item.arquivos.map((a) => a.id)).toEqual(['x1', 'x3'])
    expect(item.arquivos[0].selecaoPaginas).toBe('1-3')
    expect(item.arquivos[0].palavras).toBe(700)
    expect(item.arquivos[1].palavras).toBe(40)
    expect(item.palavras).toBe(500)
  })

  it('palavras do bloco só são preenchidas se estavam vazias; todos Word = soma', () => {
    const palavras = [lido('a.docx', { palavrasWord: 100 }), lido('b.docx', { palavrasWord: 250 })]
    expect(aplicarLeituraAoItem(bloco('simples'), palavras, ids()).item.palavras).toBe(350)
    expect(aplicarLeituraAoItem(bloco('simples', { palavras: 9 }), palavras, ids()).item.palavras).toBe(9)
    expect(aplicarLeituraAoItem(bloco('simples'), palavras, ids()).resumo.palavrasWord?.todos).toBe(true)
  })

  it('nome com ponto e vírgula fica inteiro e arquivo de sistema é ignorado', () => {
    const { item } = aplicarLeituraAoItem(
      bloco('simples'),
      [lido('Certidão; João.pdf', { paginas: 2 }), lido('desktop.ini'), lido('~$x.docx')],
      ids(),
    )
    expect(nomes(item)).toEqual(['Certidão; João.pdf'])
  })

  it('sem nenhum arquivo válido, o bloco não muda', () => {
    const antes = bloco('simples', { arquivos: [arq('a.pdf')] })
    expect(aplicarLeituraAoItem(antes, [lido('desktop.ini')], ids()).item).toBe(antes)
  })

  it('Diagramação com páginas vazias recebe as consideradas; com páginas já preenchidas, não; "Conferi" volta a falso', () => {
    const vazio = bloco('simples', { formatacao: 'diagramacao', formatacaoConferida: true })
    const a = aplicarLeituraAoItem(vazio, tres, ids()).item
    expect(a.paginas).toBe(4)
    expect(a.formatacaoConferida).toBe(false)
    const cheio = aplicarLeituraAoItem({ ...vazio, paginas: 12 }, tres, ids()).item
    expect(cheio.paginas).toBe(12)
    const texto = aplicarLeituraAoItem(bloco('simples', { formatacao: 'texto_corrido' }), tres, ids()).item
    expect(texto.paginas).toBeNull()
  })

  it('áudio de 90 s vira 240 palavras só se o bloco estava vazio', () => {
    const r = aplicarLeituraAoItem(bloco('simples'), [lido('a.mp3', { duracaoSegundos: 90 })], ids())
    expect(r.item.palavras).toBe(240)
    expect(r.item.arquivos[0].duracaoSegundos).toBe(90)
    expect(r.item.arquivos[0].palavras).toBe(240)
    expect(r.resumo.estimativaAudioVideo).toEqual({ total: 240, arquivos: 1, todos: true })
    const cheio = aplicarLeituraAoItem(
      bloco('simples', { palavras: 10 }),
      [lido('a.mp3', { duracaoSegundos: 90 })],
      ids(),
    )
    expect(cheio.item.palavras).toBe(10)
  })

  it('Transcrição lê a duração e estima as palavras', () => {
    const r = aplicarLeituraAoItem(bloco('transcricao'), [lido('a.mp4', { duracaoSegundos: 60 })], ids())
    expect(r.item.palavras).toBe(160)
  })

  it('com valor por arquivo, as palavras do bloco são a soma dos arquivos', () => {
    const antes = bloco('simples', { palavras: 5, arquivos: [arq('b.pdf', { palavras: 30 })] })
    const r = aplicarLeituraAoItem(
      antes,
      [lido('a.docx', { palavrasWord: 100 }), lido('b.pdf', { paginas: 2 })],
      ids(),
      {
        palavrasPorArquivo: true,
      },
    )
    expect(r.item.palavras).toBe(130)
  })

  describe('Tradução de Vídeo', () => {
    it('a duração entra na linha do nome certo, mesmo com a lista em outra ordem', () => {
      const antes = bloco('video', {
        arquivos: [arq('a.mp4'), arq('b.mp4')],
        videos: [{ duracaoSeg: 60 }, { duracaoSeg: 300 }],
      })
      const r = aplicarLeituraAoItem(
        antes,
        [lido('b.mp4', { duracaoSegundos: 125.6 }), lido('a.mp4', { duracaoSegundos: null })],
        ids(),
      )
      expect(nomes(r.item)).toEqual(['b.mp4', 'a.mp4'])
      // b.mp4: 125,6 s arredondado = 126 s (2 min 6 s); a.mp4 sem duração lida mantém os 60 s de antes
      expect(r.item.videos).toEqual([{ duracaoSeg: 126 }, { duracaoSeg: 60 }])
      expect(r.resumo.videos).toEqual({ comDuracao: 1, semDuracao: ['a.mp4'] })
    })

    it('não lê páginas nem palavras', () => {
      const r = aplicarLeituraAoItem(
        bloco('video'),
        [lido('a.mp4', { duracaoSegundos: 60, paginas: 9, palavrasWord: 5 })],
        ids(),
      )
      expect(r.item.arquivos[0].paginas).toBeNull()
      expect(r.item.arquivos[0].palavrasWord).toBeNull()
      expect(r.item.palavras).toBeNull()
      expect(r.item.videos).toEqual([{ duracaoSeg: 60 }])
    })

    it('linhas de duração digitadas sem nome são aproveitadas pela posição', () => {
      const antes = bloco('video', { videos: [{ duracaoSeg: 90 }, { duracaoSeg: null }] })
      const r = aplicarLeituraAoItem(antes, [lido('a.mp4'), lido('b.mp4', { duracaoSegundos: 30 })], ids())
      expect(r.item.videos).toEqual([{ duracaoSeg: 90 }, { duracaoSeg: 30 }])
    })
  })
})

describe('aplicarLeituraAoBloco (R20)', () => {
  it('aplica pelo id, mesmo com o bloco em outra posição, sobre o estado de depois', () => {
    const e = estadoCom([bloco('simples', {}, 'outro'), bloco('simples', { palavras: 7 }, 'alvo')])
    const r = aplicarLeituraAoBloco(e, 'alvo', [lido('a.docx', { palavrasWord: 80 })], contexto())
    expect(nomes(r.estado.orc.itens[1])).toEqual(['a.docx'])
    expect(nomes(r.estado.orc.itens[0])).toEqual([])
    expect(r.estado.orc.itens[1].palavras).toBe(7)
    expect(r.mensagens).toEqual(['Palavras contadas nos arquivos Word: 80 (inclui caixas de texto e notas)'])
  })

  it('bloco que já não existe ou sem arquivos próprios: descarta', () => {
    const e = estadoCom([bloco('simples')])
    expect(aplicarLeituraAoBloco(e, 'sumiu', [lido('a.pdf')], contexto()).estado).toBe(e)
    const apo = estadoCom([bloco('apostilamento')])
    expect(aplicarLeituraAoBloco(apo, 'i1', [lido('a.pdf')], contexto()).estado).toBe(apo)
  })

  it('com valor por arquivo, soma as palavras dos arquivos no bloco', () => {
    const e = estadoCom([bloco('simples')], { valorPorArquivo: true })
    const e2 = estadoCom([bloco('simples', { arquivos: [arq('a.docx')] })], { valorPorArquivo: true })
    const r = aplicarLeituraAoBloco(
      e2,
      'i1',
      [lido('a.docx', { palavrasWord: 90 }), lido('b.docx', { palavrasWord: 10 })],
      contexto(),
    )
    expect(r.estado.orc.itens[0].palavras).toBe(100)
    expect(e.orc.itens[0].palavras).toBeNull()
  })

  it('primeira leitura com valor por arquivo e palavras já preenchidas: o bloco passa a ser a soma', () => {
    const e = estadoCom([bloco('simples', { palavras: 500 })], { valorPorArquivo: true })
    const r = aplicarLeituraAoBloco(
      e,
      'i1',
      [lido('a.docx', { palavrasWord: 90 }), lido('b.pdf', { paginas: 2 })],
      contexto(),
    )
    expect(r.estado.orc.itens[0].palavras).toBe(90)
    const sem = aplicarLeituraAoBloco(
      estadoCom([bloco('simples', { palavras: 500 })]),
      'i1',
      [lido('a.docx', { palavrasWord: 90 }), lido('b.pdf', { paginas: 2 })],
      contexto(),
    )
    expect(sem.estado.orc.itens[0].palavras).toBe(500)
  })
})

// ---------------------------------------------------------------------------
// Lista de nomes

describe('colarNomesNaLista', () => {
  const base = () => estadoCom([bloco('simples', { arquivos: [arq('a.pdf', { paginas: 4 })] })])

  it('acrescenta, não repete, ignora arquivo temporário e limpa o caminho', () => {
    const r = colarNomesNaLista(base(), 0, 'a.pdf\n~$x.docx\nC:\\a\\b.pdf\ndesktop.ini', contexto())
    expect(nomes(r.estado.orc.itens[0])).toEqual(['a.pdf', 'b.pdf'])
    expect(r.estado.orc.itens[0].arquivos[0].paginas).toBe(4)
  })

  it('texto vazio ou só de repetidos não muda nada', () => {
    const e = base()
    expect(colarNomesNaLista(e, 0, '   ', contexto()).estado).toBe(e)
    expect(colarNomesNaLista(e, 0, 'a.pdf', contexto()).estado).toBe(e)
  })

  it('nomes separados por ponto e vírgula entram um a um', () => {
    const r = colarNomesNaLista(base(), 0, 'b.pdf; c.pdf', contexto())
    expect(nomes(r.estado.orc.itens[0])).toEqual(['a.pdf', 'b.pdf', 'c.pdf'])
  })
})

describe('nomesDoTextoEditado', () => {
  it('uma linha por nome; nome já existente com ";" fica inteiro; o resto passa pela limpeza', () => {
    const atuais = ['Certidão; João.pdf']
    expect(nomesDoTextoEditado('Certidão; João.pdf\n"C:\\x\\y.docx"\n\n~$z.docx\r\nw.pdf; v.pdf', atuais)).toEqual([
      'Certidão; João.pdf',
      'y.docx',
      'w.pdf',
      'v.pdf',
    ])
  })
})

describe('trocarListaDeNomes', () => {
  it('nome igual mantém id e leitura; nome novo entra sem leitura; quem saiu leva a seleção', () => {
    const e = estadoCom([
      bloco('simples', {
        arquivos: [
          arq('a.pdf', { paginas: 9, selecaoPaginas: '1-2' }),
          arq('b.pdf', { paginas: 2, selecaoPaginas: '1' }),
        ],
      }),
    ])
    const r = trocarListaDeNomes(e, 0, ['b.pdf', 'novo.pdf'], contexto())
    const lista = r.estado.orc.itens[0].arquivos
    expect(lista.map((a) => a.nome)).toEqual(['b.pdf', 'novo.pdf'])
    expect(lista[0].id).toBe('a-b.pdf')
    expect(lista[0].selecaoPaginas).toBe('1')
    expect(lista[1].paginas).toBeNull()
    expect(lista[1].id).toBe('id-1')
  })

  it('nome novo desmarca o "Conferi"; só tirar nomes não', () => {
    const e = estadoCom([bloco('simples', { arquivos: [arq('a.pdf'), arq('b.pdf')], formatacaoConferida: true })])
    expect(trocarListaDeNomes(e, 0, ['a.pdf', 'c.pdf'], contexto()).estado.orc.itens[0].formatacaoConferida).toBe(false)
    expect(trocarListaDeNomes(e, 0, ['a.pdf'], contexto()).estado.orc.itens[0].formatacaoConferida).toBe(true)
    expect(colarNomesNaLista(e, 0, 'novo.pdf', contexto()).estado.orc.itens[0].formatacaoConferida).toBe(false)
  })

  it('lista igual não muda o estado; lista vazia zera a quantidade', () => {
    const e = estadoCom([bloco('simples', { arquivos: [arq('a.pdf')], quantidadeArquivos: 1 })])
    expect(trocarListaDeNomes(e, 0, ['a.pdf'], contexto()).estado).toBe(e)
    const vazio = trocarListaDeNomes(e, 0, [], contexto()).estado.orc.itens[0]
    expect(vazio.arquivos).toEqual([])
    expect(vazio.quantidadeArquivos).toBeNull()
  })

  describe('vídeo por nome', () => {
    const e = () =>
      estadoCom([
        bloco('video', {
          arquivos: [arq('a.mp4'), arq('b.mp4'), arq('c.mp4')],
          videos: [{ duracaoSeg: 10 }, { duracaoSeg: 20 }, { duracaoSeg: 30 }],
        }),
      ])

    it('trocar a ordem leva a duração junto', () => {
      const r = trocarListaDeNomes(e(), 0, ['c.mp4', 'a.mp4', 'b.mp4'], contexto())
      expect(r.estado.orc.itens[0].videos).toEqual([{ duracaoSeg: 30 }, { duracaoSeg: 10 }, { duracaoSeg: 20 }])
    })

    it('tirar o 2º de 3 tira a duração do 2º', () => {
      const r = trocarListaDeNomes(e(), 0, ['a.mp4', 'c.mp4'], contexto())
      expect(r.estado.orc.itens[0].videos).toEqual([{ duracaoSeg: 10 }, { duracaoSeg: 30 }])
    })

    it('nome desconhecido recebe duração vazia', () => {
      const r = trocarListaDeNomes(e(), 0, ['a.mp4', 'novo.mp4'], contexto())
      expect(r.estado.orc.itens[0].videos).toEqual([{ duracaoSeg: 10 }, { duracaoSeg: null }])
    })
  })
})

describe('removerArquivo', () => {
  it('tira a leitura, a seleção e as palavras; no valor por arquivo recalcula as palavras do bloco', () => {
    const e = estadoCom(
      [
        bloco('simples', {
          palavras: 300,
          arquivos: [arq('a.pdf', { palavras: 100 }), arq('b.pdf', { palavras: 200, selecaoPaginas: '1' })],
        }),
      ],
      { valorPorArquivo: true },
    )
    const r = removerArquivo(e, 0, 1).estado.orc.itens[0]
    expect(nomes(r)).toEqual(['a.pdf'])
    expect(r.palavras).toBe(100)
  })

  it('o último arquivo removido deixa a lista vazia e a quantidade nula depois do normalizar', () => {
    const e = estadoCom([bloco('simples', { arquivos: [arq('a.pdf')], quantidadeArquivos: 1 })])
    const r = removerArquivo(e, 0, 0).estado
    const n = normalizar(r, contexto(), e).estado.orc.itens[0]
    expect(n.arquivos).toEqual([])
    expect(n.quantidadeArquivos).toBeNull()
  })

  it('vídeo: tira a duração da posição do arquivo', () => {
    const e = estadoCom([
      bloco('video', { arquivos: [arq('a.mp4'), arq('b.mp4')], videos: [{ duracaoSeg: 10 }, { duracaoSeg: 20 }] }),
    ])
    expect(removerArquivo(e, 0, 0).estado.orc.itens[0].videos).toEqual([{ duracaoSeg: 20 }])
  })

  it('posição que não existe não muda nada', () => {
    const e = estadoCom([bloco('simples', { arquivos: [arq('a.pdf')] })])
    expect(removerArquivo(e, 0, 5).estado).toBe(e)
  })
})

// ---------------------------------------------------------------------------
// Páginas

describe('páginas por arquivo', () => {
  const dg = (extra: Partial<ItemGravavel> = {}) =>
    estadoCom([
      bloco('simples', {
        formatacao: 'diagramacao',
        paginasParciais: true,
        arquivos: [arq('a.pdf', { paginas: 10 }), arq('b.pdf', { paginas: 5 })],
        paginas: 15,
        ...extra,
      }),
    ])

  it('"1-3, 6" em PDF de 10 páginas soma 4 e a página do bloco acompanha', () => {
    const r = mudarSelecaoDePaginas(dg(), 0, 0, '1-3, 6').estado.orc.itens[0]
    expect(r.arquivos[0].selecaoPaginas).toBe('1-3, 6')
    expect(r.paginas).toBe(9) // 4 + 5
  })

  it('"50" em 10 páginas dá 0 e "abc" é inválida', () => {
    expect(situacaoDaSelecao({ paginas: 10, selecaoPaginas: '50' })).toEqual({ texto: '= 0 páginas', valida: true })
    expect(situacaoDaSelecao({ paginas: 10, selecaoPaginas: 'abc' })).toEqual({
      texto: 'Seleção inválida',
      valida: false,
    })
    expect(situacaoDaSelecao({ paginas: 10, selecaoPaginas: '1-3, 6' })).toEqual({ texto: '= 4 páginas', valida: true })
    expect(situacaoDaSelecao({ paginas: 10, selecaoPaginas: '2' })).toEqual({ texto: '= 1 página', valida: true })
    expect(situacaoDaSelecao({ paginas: 10, selecaoPaginas: '' })).toEqual({ texto: null, valida: true })
    expect(situacaoDaSelecao({ paginas: null, selecaoPaginas: 'todas' })).toEqual({ texto: null, valida: true })
  })

  it('seleção inválida: o arquivo não soma, mas o bloco não zera', () => {
    const r = mudarSelecaoDePaginas(dg(), 0, 0, 'abc').estado.orc.itens[0]
    expect(r.paginas).toBe(5)
  })

  it('total considerado 0 não sobrescreve as páginas do bloco', () => {
    const e = estadoCom([
      bloco('simples', {
        formatacao: 'diagramacao',
        paginasParciais: true,
        arquivos: [arq('a.pdf', { paginas: 10 })],
        paginas: 10,
      }),
    ])
    expect(mudarSelecaoDePaginas(e, 0, 0, '50').estado.orc.itens[0].paginas).toBe(10)
  })

  it('desligar "Só parte das páginas" apaga as seleções e volta ao total', () => {
    const ligado = mudarSelecaoDePaginas(dg(), 0, 0, '1-3').estado
    const r = alternarPaginasParciais(ligado, 0, false).estado.orc.itens[0]
    expect(r.paginasParciais).toBe(false)
    expect(r.arquivos.map((a) => a.selecaoPaginas)).toEqual(['', ''])
    expect(r.paginas).toBe(15)
  })

  it('com "Texto corrido" a página do bloco não é mexida', () => {
    const e = dg({ formatacao: 'texto_corrido', paginas: null })
    expect(mudarSelecaoDePaginas(e, 0, 0, '1-3').estado.orc.itens[0].paginas).toBeNull()
  })

  it('"Págs." digitada num arquivo desconhecido entra no total', () => {
    const e = estadoCom([
      bloco('simples', {
        formatacao: 'diagramacao',
        arquivos: [arq('a.pdf', { paginas: 4 }), arq('b.pdf')],
        paginas: null,
      }),
    ])
    const r = mudarPaginasDoArquivo(e, 0, 1, 6).estado.orc.itens[0]
    expect(r.arquivos[1].paginas).toBe(6)
    expect(r.paginas).toBe(10)
  })

  it('"Págs." digitada não sobrescreve as páginas a diagramar que a pessoa já digitou', () => {
    const e = estadoCom([
      bloco('simples', {
        formatacao: 'diagramacao',
        arquivos: [arq('a.pdf', { paginas: 4 }), arq('b.pdf')],
        paginas: 10,
      }),
    ])
    const r = mudarPaginasDoArquivo(e, 0, 1, 25).estado.orc.itens[0]
    expect(r.arquivos[1].paginas).toBe(25)
    expect(r.paginas).toBe(10)
  })

  it('cabeçalho: total de páginas, e "N de M consideradas" com só parte', () => {
    const it = dg({ paginasParciais: false }).orc.itens[0]
    expect(cabecalhoDaLista(it)).toEqual({ titulo: 'Arquivos (2)', paginas: '15 páginas' })
    const parcial = mudarSelecaoDePaginas(dg(), 0, 0, '1-3').estado.orc.itens[0]
    expect(cabecalhoDaLista(parcial).paginas).toBe('8 de 15 páginas consideradas')
    expect(cabecalhoDaLista(bloco('simples', { arquivos: [arq('a.mp3')] })).paginas).toBeNull()
    expect(cabecalhoDaLista(bloco('video', { arquivos: [arq('a.mp4')] })).titulo).toBe('Vídeos (1)')
  })
})

// ---------------------------------------------------------------------------
// Valor por arquivo

describe('valor por arquivo', () => {
  const dois = () =>
    estadoCom([bloco('simples', { arquivos: [arq('a.pdf'), arq('b.pdf')], palavras: 999 })], {
      valorPorArquivo: false,
    })

  it('ligado: o bloco é a soma dos preenchidos; tudo vazio = vazio', () => {
    const ligado = ligarValorPorArquivo(dois(), true).estado
    expect(ligado.orc.valorPorArquivo).toBe(true)
    expect(ligado.orc.itens[0].palavras).toBeNull()
    const a = mudarPalavrasDoArquivo(ligado, 0, 0, 120).estado
    expect(a.orc.itens[0].palavras).toBe(120)
    const b = mudarPalavrasDoArquivo(a, 0, 1, 30).estado
    expect(b.orc.itens[0].palavras).toBe(150)
    expect(mudarPalavrasDoArquivo(b, 0, 0, null).estado.orc.itens[0].palavras).toBe(30)
  })

  it('desligado: a última soma fica e as palavras por arquivo continuam guardadas', () => {
    const b = mudarPalavrasDoArquivo(ligarValorPorArquivo(dois(), true).estado, 0, 0, 120).estado
    const d = ligarValorPorArquivo(b, false).estado.orc.itens[0]
    expect(d.palavras).toBe(120)
    expect(d.arquivos[0].palavras).toBe(120)
    // com a caixa desligada, digitar num arquivo não mexe no bloco
    const e = mudarPalavrasDoArquivo(ligarValorPorArquivo(b, false).estado, 0, 1, 50).estado.orc.itens[0]
    expect(e.palavras).toBe(120)
  })

  it('apostilamento, interpretação, vídeo e "mesmo arquivo" não usam', () => {
    const orc = (itens: ItemGravavel[]) => ({ valorPorArquivo: true, itens })
    const a = [arq('a.pdf')]
    expect(palavrasDoBlocoPorArquivo(orc([bloco('simples', { arquivos: a })]), 0)).toBe(true)
    expect(palavrasDoBlocoPorArquivo(orc([bloco('apostilamento', { arquivos: a })]), 0)).toBe(false)
    expect(palavrasDoBlocoPorArquivo(orc([bloco('interpretacao', { arquivos: a })]), 0)).toBe(false)
    expect(palavrasDoBlocoPorArquivo(orc([bloco('video', { arquivos: a })]), 0)).toBe(false)
    expect(palavrasDoBlocoPorArquivo({ valorPorArquivo: false, itens: [bloco('simples', { arquivos: a })] }, 0)).toBe(
      false,
    )
    expect(palavrasDoBlocoPorArquivo(orc([bloco('simples')]), 0)).toBe(false)
    const segundo = bloco('revisao', { arquivos: a, mesmoArquivoAnterior: true }, 'i2')
    expect(palavrasDoBlocoPorArquivo(orc([bloco('simples', { arquivos: a }), segundo]), 1)).toBe(false)
  })

  it('soma: vazios contam 0 e tudo vazio dá vazio', () => {
    expect(somaDasPalavrasPorArquivo([{ palavras: null }, { palavras: null }])).toBeNull()
    expect(somaDasPalavrasPorArquivo([{ palavras: 3 }, { palavras: null }])).toBe(3)
  })
})

// ---------------------------------------------------------------------------
// Separar arquivos

describe('separarArquivos', () => {
  const cinco = (extra: Partial<ItemGravavel> = {}, orc: Partial<EstadoDoFormulario['orc']> = {}) =>
    estadoCom(
      [
        bloco('simples', {
          idiomaOrigem: 'en',
          formatacao: 'texto_corrido',
          entrega: null,
          arquivos: ['a', 'b', 'c', 'd', 'e'].map((x) => arq(`${x}.pdf`, { paginas: 2, palavras: 100 })),
          destinos: [{ ...novoItemGravavel('i1', 'simples', 'd').destinos[0], idioma: 'pt' }],
          ...extra,
        }),
        bloco('revisao', {}, 'i2'),
      ],
      orc,
    )

  it('nenhum marcado e todos marcados recusam com a frase certa e não mudam o estado', () => {
    const e = cinco()
    const nada = separarArquivos(e, 0, [], contexto())
    expect(nada.estado).toBe(e)
    expect(nada.aviso).toBe(AVISO_MARQUE_OS_ARQUIVOS)
    const todos = separarArquivos(e, 0, [0, 1, 2, 3, 4], contexto())
    expect(todos.estado).toBe(e)
    expect(todos.aviso).toBe(AVISO_DEIXE_UM_ARQUIVO)
  })

  it('2 de 5 criam o bloco logo abaixo, sem destino, com os dados copiados e arquivos de ids novos', () => {
    const e = cinco()
    const r = separarArquivos(e, 0, [1, 3], contexto())
    const [fica, novo, outro] = r.estado.orc.itens
    expect(r.estado.orc.itens).toHaveLength(3)
    expect(outro.servico).toBe('revisao')
    expect(nomes(fica)).toEqual(['a.pdf', 'c.pdf', 'e.pdf'])
    expect(nomes(novo)).toEqual(['b.pdf', 'd.pdf'])
    expect(novo.servico).toBe('simples')
    expect(novo.idiomaOrigem).toBe('en')
    expect(novo.formatacao).toBe('texto_corrido')
    expect(novo.destinos).toHaveLength(1)
    expect(novo.destinos[0].idioma).toBeNull()
    const idsAntigos = new Set(e.orc.itens[0].arquivos.map((a) => a.id))
    expect(novo.arquivos.every((a) => !idsAntigos.has(a.id))).toBe(true)
    expect(novo.arquivos[0].paginas).toBe(2)
    expect(novo.arquivos[0].palavras).toBe(100)
    expect(fica.arquivos.map((a) => a.id)).toEqual(['a-a.pdf', 'a-c.pdf', 'a-e.pdf'])
    expect(fica.palavras).toBe(300)
    expect(novo.palavras).toBe(200)
    expect(r.aviso).toBe('2 arquivos movidos para o bloco 2: escolha o idioma')
  })

  it('o novo bloco vem depois dos "+ idioma" do bloco', () => {
    const e = cinco()
    const filho = bloco('simples', { origemExtraDe: 'i1' }, 'f1')
    const comFilho = { ...e, orc: { ...e.orc, itens: [e.orc.itens[0], filho, e.orc.itens[1]] } }
    const r = separarArquivos(comFilho, 0, [0], contexto())
    expect(r.estado.orc.itens.map((x) => x.id)).toEqual(['i1', 'f1', 'id-1', 'i2'])
  })

  it('palavras: soma se todos têm; senão vazio e o aviso pede as palavras', () => {
    const e = cinco({
      arquivos: ['a', 'b', 'c'].map((x, k) => arq(`${x}.pdf`, { palavras: k === 2 ? null : 50 })),
    })
    const r = separarArquivos(e, 0, [0], contexto())
    const [fica, novo] = r.estado.orc.itens
    expect(novo.palavras).toBe(50)
    expect(fica.palavras).toBeNull()
    expect(r.aviso).toBe('1 arquivo movido para o bloco 2: escolha o idioma e informe as palavras de cada bloco')
  })

  it('com Diagramação, as páginas de cada bloco são as consideradas dos seus arquivos', () => {
    const e = cinco({
      formatacao: 'diagramacao',
      paginas: 10,
      paginasParciais: true,
      arquivos: [arq('a.pdf', { paginas: 10, selecaoPaginas: '1-3' }), arq('b.pdf', { paginas: 4 }), arq('c.pdf')],
    })
    const [fica, novo] = separarArquivos(e, 0, [0], contexto()).estado.orc.itens
    expect(novo.paginas).toBe(3)
    expect(novo.arquivos[0].selecaoPaginas).toBe('1-3')
    expect(fica.paginas).toBe(4)
    const so = separarArquivos(e, 0, [1, 2], contexto()).estado.orc.itens
    expect(so[0].paginas).toBe(3)
    expect(so[1].paginas).toBe(4) // c.pdf sem páginas
    const semPaginas = separarArquivos(e, 0, [0, 1], contexto()).estado.orc.itens
    expect(semPaginas[0].paginas).toBeNull()
  })

  it('não pode separar com opções, em versão dupla, na resposta "Sim" ou com um arquivo só', () => {
    expect(podeSepararArquivos(cinco().orc, 0)).toBe(true)
    expect(podeSepararArquivos(cinco({}, { comOpcoes: true }).orc, 0)).toBe(false)
    expect(podeSepararArquivos(cinco({ dupla: { grupo: 'g', etapa: 1 } }).orc, 0)).toBe(false)
    const sim = { ...cinco(), orc: { ...cinco().orc, mesmoServicoEPar: true } }
    expect(podeSepararArquivos(sim.orc, 0)).toBe(false)
    expect(podeSepararArquivos(cinco({ arquivos: [arq('a.pdf')] }).orc, 0)).toBe(false)
    const e = cinco({}, { comOpcoes: true })
    expect(separarArquivos(e, 0, [0], contexto()).estado).toBe(e)
  })

  it('depois do normalizar o bloco novo não é dividido enquanto não há destino', () => {
    const e = cinco()
    const r = separarArquivos(e, 0, [0], contexto())
    const n = normalizar(r.estado, contexto(), e).estado
    expect(n.orc.itens).toHaveLength(3)
    expect(n.orc.itens[1].dupla).toBeNull()
    expect(n.orc.itens[1].quantidadeArquivos).toBe(1)
  })

  it('vídeo: as durações vão junto com os arquivos', () => {
    const e = estadoCom([
      bloco('video', {
        arquivos: [arq('a.mp4'), arq('b.mp4'), arq('c.mp4')],
        videos: [{ duracaoSeg: 10 }, { duracaoSeg: 20 }, { duracaoSeg: 30 }],
      }),
    ])
    const [fica, novo] = separarArquivos(e, 0, [1], contexto()).estado.orc.itens
    expect(novo.videos).toEqual([{ duracaoSeg: 20 }])
    expect(fica.videos).toEqual([{ duracaoSeg: 10 }, { duracaoSeg: 30 }])
  })
})

// ---------------------------------------------------------------------------
// Textos

describe('textos da tela', () => {
  it('aviso de formatação no singular e no plural', () => {
    expect(textoDoAvisoDeFormatacao({ naoEditaveis: ['a.pdf'], comImagens: [] })).toEqual([
      {
        destaque: '1 arquivo não editável',
        resto: ' (PDF ou imagem): normalmente precisa de diagramação ou editoração.',
      },
    ])
    const dois = textoDoAvisoDeFormatacao({ naoEditaveis: ['a.pdf', 'b.png'], comImagens: ['c.docx'] })
    expect(dois.map((l) => l.destaque + l.resto)).toEqual([
      '2 arquivos não editáveis (PDF ou imagem): normalmente precisam de diagramação ou editoração.',
      '1 arquivo Word/PPT/Excel com imagens: confira se há texto dentro das imagens (não editável).',
    ])
    expect(textoDoAvisoDeFormatacao({ naoEditaveis: [], comImagens: ['a', 'b'] })[0].destaque).toBe(
      '2 arquivos Word/PPT/Excel com imagens',
    )
  })

  it('frases de palavras do Word e de áudio/vídeo', () => {
    const base = { nomes: ['a', 'b'], palavrasWord: null, estimativaAudioVideo: null, videos: null }
    expect(mensagensDaLeitura({ ...base, palavrasWord: { total: 12345, arquivos: 2, todos: true } })).toEqual([
      'Palavras contadas nos arquivos Word: 12.345 (inclui caixas de texto e notas)',
    ])
    expect(mensagensDaLeitura({ ...base, palavrasWord: { total: 80, arquivos: 1, todos: false } })).toEqual([
      'Palavras contadas em 1 arquivo Word: 80; some as dos demais',
    ])
    expect(mensagensDaLeitura({ ...base, estimativaAudioVideo: { total: 240, arquivos: 2, todos: true } })).toEqual([
      'Áudio/vídeo: ≈ 240 palavras estimadas (160 por minuto)',
    ])
    expect(mensagensDaLeitura({ ...base, estimativaAudioVideo: { total: 240, arquivos: 1, todos: false } })).toEqual([
      'Áudio/vídeo: ≈ 240 palavras estimadas (160 por minuto); some as palavras dos demais arquivos',
    ])
    expect(mensagensDaLeitura(base)).toEqual([])
  })

  it('mensagem de duração dos vídeos', () => {
    const base = { nomes: ['a', 'b', 'c'], palavrasWord: null, estimativaAudioVideo: null }
    expect(mensagensDaLeitura({ ...base, videos: { comDuracao: 2, semDuracao: ['c'] } })).toEqual([
      'Duração lida em 2 de 3 vídeos; informe a dos demais',
    ])
    expect(mensagensDaLeitura({ ...base, videos: { comDuracao: 3, semDuracao: [] } })).toEqual([
      'Duração dos 3 vídeos preenchida',
    ])
    expect(mensagensDaLeitura({ ...base, nomes: ['a'], videos: { comDuracao: 1, semDuracao: [] } })).toEqual([
      'Duração do vídeo preenchida',
    ])
    expect(mensagensDaLeitura({ ...base, videos: { comDuracao: 0, semDuracao: ['a', 'b', 'c'] } })).toEqual([
      'Não deu para ler a duração: informe a de cada vídeo',
    ])
  })
})
