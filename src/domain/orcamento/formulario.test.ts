import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import {
  AVISO_ETAPA_REMOVIDA,
  AVISO_NAO_ACOMPANHA,
  AVISO_PALAVRAS_PROPRIAS,
  AVISO_SIM_COM_BLOCOS,
  AVISO_VERSAO_DUPLA,
  adicionarDestino,
  adicionarDiaDoEvento,
  adicionarOrigem,
  adicionarParte,
  avisoDoEspelho,
  blocoEspelhado,
  type ContextoDoFormulario,
  colarNomesDosArquivos,
  definirNomesDosArquivos,
  definirQuantidadeDeApostilas,
  definirQuantidadeDeVideos,
  duracaoComParte,
  type EstadoDoFormulario,
  fazerDiretoNoFormulario,
  formatacoesDoServico,
  idiomasIndisponiveis,
  idiomasPorGrupo,
  igualarAOpcao1,
  ligarOpcoes,
  marcarExtra,
  marcarMesmoArquivo,
  marcarServico,
  mudarDestino,
  mudarDiaDoEvento,
  mudarDuracaoDoVideo,
  mudarEntrega,
  mudarFormatacao,
  mudarMeioDeEnvio,
  mudarOrigem,
  normalizar,
  opcoesComMesmosArquivos,
  podeAdicionarOrigem,
  podeAdicionarParte,
  podeIgualarAOpcao1,
  type ResultadoDaAcao,
  removerBloco,
  responderMesmoServico,
  textoDaDuracao,
  trocarTipoDoVideo,
} from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento } from './gravacao'
import { opcoesAtivas, type Servico } from './item'

// ---------------------------------------------------------------------------
// Auxiliares

function contexto(): ContextoDoFormulario {
  let n = 0
  return { catalogo: catalogoDeTeste(), novoId: () => `id-${++n}` }
}

function estadoVazio(mesmo: boolean | null = false): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), mesmoServicoEPar: mesmo },
    clienteTexto: 'Acme',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  }
}

function bloco(id: string, servico: Servico, extra: Partial<ItemGravavel> = {}): ItemGravavel {
  return { ...novoItemGravavel(id, servico, `${id}-d0`), ...extra }
}

function comItens(itens: ItemGravavel[], extra: Partial<EstadoDoFormulario['orc']> = {}): EstadoDoFormulario {
  const e = estadoVazio()
  return { ...e, orc: { ...e.orc, itens, ...extra } }
}

/** Aplica a ação e depois `normalizar`, como a tela faz. */
function aplicar(
  estado: EstadoDoFormulario,
  acao: (e: EstadoDoFormulario) => ResultadoDaAcao,
  ctx: ContextoDoFormulario,
): ResultadoDaAcao {
  const r = acao(estado)
  const n = normalizar(r.estado, ctx, estado)
  return { estado: n.estado, aviso: n.aviso ?? r.aviso }
}

const idiomas = (it: ItemGravavel) => [it.idiomaOrigem, ...it.destinos.map((d) => d.idioma)]
const todosOsIds = (e: EstadoDoFormulario) =>
  e.orc.itens.flatMap((it) => [it.id, ...it.destinos.map((d) => d.id), ...it.arquivos.map((a) => a.id)])

// ---------------------------------------------------------------------------

describe('pergunta "mesmo serviço e par?" (R12)', () => {
  it('"Sim" com 2 blocos é recusado com a frase e nada muda', () => {
    const e = comItens([bloco('a', 'simples'), bloco('b', 'juramentada')])
    const r = responderMesmoServico(e, true)
    expect(r.aviso).toBe(AVISO_SIM_COM_BLOCOS)
    expect(r.estado).toBe(e)
  })
  it('"Sim" com um bloco e o "+ idioma" dele é aceito (um bloco só)', () => {
    const e = comItens([bloco('a', 'simples'), bloco('b', 'simples', { origemExtraDe: 'a' })])
    expect(responderMesmoServico(e, true).estado.orc.mesmoServicoEPar).toBe(true)
  })
})

describe('serviços (R13)', () => {
  it('trocar o serviço no "Sim" mantém palavras e quantidade e perde os idiomas', () => {
    const ctx = contexto()
    const e = comItens([bloco('a', 'simples', { idiomaOrigem: 'en', palavras: 1234, quantidadeArquivos: 2 })], {
      mesmoServicoEPar: true,
    })
    const r = marcarServico(e, 'juramentada', true, ctx)
    const [it] = r.estado.orc.itens
    expect(r.estado.orc.itens).toHaveLength(1)
    expect(it.servico).toBe('juramentada')
    expect(it.palavras).toBe(1234)
    expect(it.quantidadeArquivos).toBe(2)
    expect(it.idiomaOrigem).toBeNull()
  })
  it('no "Não" marcar acrescenta no fim e desmarcar remove os blocos do serviço (com os "+ idioma")', () => {
    const ctx = contexto()
    let e = estadoVazio(false)
    e = marcarServico(e, 'simples', true, ctx).estado
    e = marcarServico(e, 'juramentada', true, ctx).estado
    e = adicionarOrigem(e, 0, ctx).estado
    expect(e.orc.itens.map((i) => i.servico)).toEqual(['simples', 'simples', 'juramentada'])
    e = marcarServico(e, 'simples', false, ctx).estado
    expect(e.orc.itens.map((i) => i.servico)).toEqual(['juramentada'])
  })
  it('Transcrição conta como Áudio/Vídeo: marcar de novo não duplica, desmarcar remove', () => {
    const ctx = contexto()
    const e = comItens([bloco('a', 'transcricao')])
    expect(marcarServico(e, 'video', true, ctx).estado.orc.itens).toHaveLength(1)
    expect(marcarServico(e, 'video', false, ctx).estado.orc.itens).toHaveLength(0)
  })
  it('"Apenas transcrição" mantém as palavras e tira a legenda; "Tradução" limpa o destino', () => {
    const e = comItens([bloco('a', 'video', { idiomaOrigem: 'en', palavras: 480, legenda: true, legendaTipo: 'srt' })])
    const t = trocarTipoDoVideo(e, 0, 'transcricao', contexto()).estado.orc.itens[0]
    expect(t.servico).toBe('transcricao')
    expect(t.palavras).toBe(480)
    expect(t.legenda).toBe(false)
    const v = trocarTipoDoVideo(comItens([t]), 0, 'video', contexto()).estado.orc.itens[0]
    expect(v.servico).toBe('video')
    expect(v.destinos[0].idioma).toBeNull()
  })
})

describe('blocos (R15)', () => {
  it('"+ outra parte" copia formatação, entrega e primeiro destino, marca "mesmo arquivo", com ids novos', () => {
    const ctx = contexto()
    const a = bloco('a', 'juramentada', {
      idiomaOrigem: 'en',
      destinos: [{ ...bloco('x', 'simples').destinos[0], id: 'a-d0', idioma: 'pt' }],
      entrega: 'fisico',
      extras: { ...bloco('x', 'simples').extras, cdt: { valorTotal: 9000, diasUteis: 3 } },
      formatacao: 'texto_corrido',
    })
    const r = adicionarParte(comItens([a]), 0, ctx)
    const novo = r.estado.orc.itens[1]
    expect(novo.mesmoArquivoAnterior).toBe(true)
    expect(novo.entrega).toBe('fisico')
    expect(novo.extras.cdt).toEqual({ valorTotal: null, diasUteis: 3 })
    expect(novo.formatacao).toBe('texto_corrido')
    expect(novo.destinos[0].idioma).toBe('pt')
    expect(novo.idiomaOrigem).toBeNull()
    expect(novo.id).not.toBe(a.id)
    expect(novo.destinos[0].id).not.toBe(a.destinos[0].id)
  })
  it('"+ outra parte" numa Revisão continua "mesmo arquivo" depois de normalizar; na Simples não', () => {
    const ctx = contexto()
    const rev = aplicar(comItens([bloco('a', 'revisao')]), (e) => adicionarParte(e, 0, ctx), ctx)
    expect(rev.estado.orc.itens[1].mesmoArquivoAnterior).toBe(true)
    const sim = aplicar(comItens([bloco('a', 'simples')]), (e) => adicionarParte(e, 0, ctx), ctx)
    expect(sim.estado.orc.itens[1].mesmoArquivoAnterior).toBe(false)
  })
  it('"×" leva junto os "+ idioma" e desfaz a versão dupla órfã', () => {
    const ctx = contexto()
    const e = comItens([
      bloco('a', 'simples', { idiomaOrigem: 'ja', destinos: [{ ...bloco('x', 'simples').destinos[0], idioma: 'pt' }] }),
      bloco('b', 'simples', { origemExtraDe: 'a', idiomaOrigem: 'zh' }),
      bloco('c', 'simples', { idiomaOrigem: 'ja', dupla: { grupo: 'g', etapa: 1 } }),
      bloco('d', 'simples', { idiomaOrigem: 'pt', dupla: { grupo: 'g', etapa: 2 } }),
    ])
    const r1 = aplicar(e, (x) => removerBloco(x, 0), ctx)
    expect(r1.estado.orc.itens.map((i) => i.id)).toEqual(['c', 'd'])
    const r2 = aplicar(r1.estado, (x) => removerBloco(x, 0), ctx)
    expect(r2.estado.orc.itens.map((i) => i.id)).toEqual(['d'])
    expect(r2.estado.orc.itens[0].dupla).toBeNull()
    expect(r2.estado.orc.itens[0].duplaDireta).toBe(true)
  })
  it('"+ idioma" em De herda o serviço e os destinos do principal, com ids próprios', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'simples', { idiomaOrigem: 'en' })])
    e = aplicar(e, (x) => mudarDestino(x, 0, 0, 'pt'), ctx).estado
    e = aplicar(e, (x) => adicionarDestino(x, 0, ctx), ctx).estado
    e = aplicar(e, (x) => mudarDestino(x, 0, 1, 'es'), ctx).estado
    e = aplicar(e, (x) => adicionarOrigem(x, 0, ctx), ctx).estado
    const [principal, filho] = e.orc.itens
    expect(filho.origemExtraDe).toBe('a')
    expect(filho.destinos.map((d) => d.idioma)).toEqual(['pt', 'es'])
    expect(filho.destinos.map((d) => d.id)).not.toEqual(principal.destinos.map((d) => d.id))
    // mudar o destino do principal chega ao filho
    e = aplicar(e, (x) => mudarDestino(x, 0, 1, 'fr'), ctx).estado
    expect(e.orc.itens[1].destinos.map((d) => d.idioma)).toEqual(['pt', 'fr'])
    expect(new Set(todosOsIds(e)).size).toBe(todosOsIds(e).length)
  })
})

describe('versão dupla (R17)', () => {
  function japonesEspanhol(ctx: ContextoDoFormulario) {
    let e = comItens([bloco('a', 'simples')])
    e = aplicar(e, (x) => mudarOrigem(x, 0, 'ja'), ctx).estado
    return aplicar(e, (x) => mudarDestino(x, 0, 0, 'es'), ctx)
  }
  it('japonês → espanhol vira duas etapas, passando pelo português, com o aviso', () => {
    const ctx = contexto()
    const r = japonesEspanhol(ctx)
    expect(r.aviso).toBe(AVISO_VERSAO_DUPLA)
    const [e1, e2] = r.estado.orc.itens
    expect(idiomas(e1)).toEqual(['ja', 'pt'])
    expect(idiomas(e2)).toEqual(['pt', 'es'])
    expect(e1.dupla?.etapa).toBe(1)
    expect(e2.dupla).toEqual({ grupo: e1.dupla?.grupo, etapa: 2 })
    expect(e2.arquivos).toEqual([])
    expect(new Set(todosOsIds(r.estado)).size).toBe(todosOsIds(r.estado).length)
  })
  it('mudar o destino da etapa 1 para inglês desfaz; outra ação não divide de novo', () => {
    const ctx = contexto()
    const r = aplicar(japonesEspanhol(ctx).estado, (x) => mudarDestino(x, 0, 0, 'en'), ctx)
    expect(r.estado.orc.itens).toHaveLength(1)
    expect(idiomas(r.estado.orc.itens[0])).toEqual(['ja', 'en'])
    expect(r.estado.orc.itens[0].dupla).toBeNull()
    const depois = aplicar(r.estado, (x) => marcarMesmoArquivo(x, 0, false), ctx)
    expect(depois.estado.orc.itens).toHaveLength(1)
  })
  it('"Fazer direto" leva os destinos e as cotações da etapa 2 e não divide de novo', () => {
    const ctx = contexto()
    const dividido = japonesEspanhol(ctx).estado
    const cot = {
      fornecedorId: 'f1',
      fornecedorValor: 30000,
      fornecedorMoeda: 'BRL' as const,
      fornecedorPrazoDu: 5,
      acrescimoPct: null,
      valorClienteManual: null,
      estimada: false,
      interpretes: [],
    }
    const comCotacao = {
      ...dividido,
      orc: {
        ...dividido.orc,
        itens: dividido.orc.itens.map((it, i) =>
          i === 1 ? { ...it, destinos: it.destinos.map((d) => ({ ...d, cotacao: cot })) } : it,
        ),
      },
    }
    const r = aplicar(comCotacao, (x) => fazerDiretoNoFormulario(x, 0), ctx)
    expect(r.estado.orc.itens).toHaveLength(1)
    const [it] = r.estado.orc.itens
    expect(idiomas(it)).toEqual(['ja', 'es'])
    expect(it.duplaDireta).toBe(true)
    expect(it.destinos[0].cotacao).toEqual(cot)
    expect(r.aviso).toBeNull()
  })
  it('inglês → espanhol vai direto (pares entre idiomas internos; contradição #5, provisório)', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'simples')])
    e = aplicar(e, (x) => mudarOrigem(x, 0, 'en'), ctx).estado
    const r = aplicar(e, (x) => mudarDestino(x, 0, 0, 'es'), ctx)
    expect(r.estado.orc.itens).toHaveLength(1)
    expect(r.aviso).toBeNull()
  })
})

describe('idiomas indisponíveis (R16)', () => {
  it('Para não repete a origem nem outro destino; a origem não repete um destino', () => {
    const it = bloco('a', 'simples', {
      idiomaOrigem: 'en',
      destinos: [
        { ...bloco('x', 'simples').destinos[0], idioma: 'pt' },
        { ...bloco('y', 'simples').destinos[0], idioma: 'es' },
      ],
    })
    expect([...idiomasIndisponiveis(it, 0)].sort()).toEqual(['en', 'es'])
    expect([...idiomasIndisponiveis(it, 1)].sort()).toEqual(['en', 'pt'])
    expect([...idiomasIndisponiveis(it, 'origem')].sort()).toEqual(['es', 'pt'])
  })
  it('Revisão não bloqueia nada', () => {
    expect(idiomasIndisponiveis(bloco('a', 'revisao', { idiomaOrigem: 'en' }), 'origem').size).toBe(0)
  })
})

describe('opções (R14)', () => {
  function duasOpcoes(): EstadoDoFormulario {
    const arquivos = [
      {
        id: 'arq-1',
        nome: 'contrato.pdf',
        paginas: 3,
        imagens: null,
        digitalizado: null,
        palavrasWord: null,
        duracaoSegundos: null,
        selecaoPaginas: '',
        palavras: null,
      },
      {
        id: 'arq-2',
        nome: 'anexo.pdf',
        paginas: 1,
        imagens: null,
        digitalizado: null,
        palavrasWord: null,
        duracaoSegundos: null,
        selecaoPaginas: '',
        palavras: null,
      },
    ]
    return comItens(
      [
        bloco('a', 'simples', {
          idiomaOrigem: 'en',
          destinos: [{ ...bloco('x', 'simples').destinos[0], id: 'a-d0', idioma: 'pt' }],
          palavras: 1234,
          arquivos,
          quantidadeArquivos: 2,
          formatacao: 'diagramacao',
          paginas: 4,
        }),
        bloco('b', 'juramentada', {
          arquivos: [{ ...arquivos[0], id: 'b-arq-1' }],
        }),
      ],
      { comOpcoes: true, opcoesMesmosArquivos: true },
    )
  }
  it('com "Sim", a opção 2 espelha a opção 1; arquivo de mesmo nome mantém o id, o outro ganha id novo', () => {
    const ctx = contexto()
    const r = normalizar(duasOpcoes(), ctx)
    const b = r.estado.orc.itens[1]
    expect(idiomas(b)).toEqual(['en', 'pt'])
    expect(b.palavras).toBe(1234)
    expect(b.arquivos.map((a) => a.nome)).toEqual(['contrato.pdf', 'anexo.pdf'])
    expect(b.arquivos[0].id).toBe('b-arq-1')
    expect(b.arquivos[1].id).not.toBe('arq-2')
    expect(b.formatacao).toBeNull()
  })
  it('"Igualar à opção 1" copia formatação e quantidades, com ids novos', () => {
    const ctx = contexto()
    const base = duasOpcoes()
    const e = { ...base, orc: { ...base.orc, itens: [base.orc.itens[0], bloco('b', 'certificada')] } }
    const r = igualarAOpcao1(e, 1, ctx)
    const b = r.estado.orc.itens[1]
    expect(r.aviso).toBe('Opção 2 igualada à opção 1')
    expect(b.formatacao).toBe('diagramacao')
    expect(b.paginas).toBe(4)
    expect(b.arquivos.map((a) => a.nome)).toEqual(['contrato.pdf', 'anexo.pdf'])
    const idsDaPrimeira = new Set(e.orc.itens[0].arquivos.map((a) => a.id))
    expect(b.arquivos.some((a) => idsDaPrimeira.has(a.id))).toBe(false)
  })
  it('"Não" preenche as opções vazias com a opção 1', () => {
    const ctx = contexto()
    const base = duasOpcoes()
    const e = { ...base, orc: { ...base.orc, itens: [base.orc.itens[0], bloco('b', 'certificada')] } }
    const r = opcoesComMesmosArquivos(e, false, ctx)
    expect(r.estado.orc.itens[1].palavras).toBe(1234)
    expect(r.estado.orc.opcoesMesmosArquivos).toBe(false)
  })
  it('opções com um bloco só não ativam', () => {
    const e = ligarOpcoes(comItens([bloco('a', 'simples')]), true).estado
    expect(e.orc.comOpcoes).toBe(true)
    expect(opcoesAtivas(e.orc.comOpcoes, e.orc.itens)).toBe(false)
  })
})

describe('opções com etapas ou idiomas ligados (T-196)', () => {
  const par = (id: string, de: string, para: string[]) => ({
    idiomaOrigem: de,
    destinos: para.map((idioma, k) => ({ ...bloco('x', 'simples').destinos[0], id: `${id}-d${k}`, idioma })),
  })
  const resumo = (e: EstadoDoFormulario) =>
    e.orc.itens.map((it) => `${it.servico}${it.dupla ? ` e${it.dupla.etapa}` : ''} ${idiomas(it).join('>')}`)
  const itens = (e: EstadoDoFormulario) => e.orc.itens
  const mudar = (e: EstadoDoFormulario, n: number, m: Partial<ItemGravavel>, ctx: ContextoDoFormulario) =>
    aplicar(
      e,
      (x) => ({
        estado: { ...x, orc: { ...x.orc, itens: x.orc.itens.map((it, i) => (i === n ? { ...it, ...m } : it)) } },
        aviso: null,
      }),
      ctx,
    ).estado

  const QUATRO = ['juramentada e1 it>pt', 'juramentada e2 pt>en', 'simples e1 it>pt', 'simples e2 pt>en']

  /** Juramentada e simples de italiano para inglês, já divididas em etapas, sem opções. */
  function quatroBlocos(ctx: ContextoDoFormulario): EstadoDoFormulario {
    return normalizar(
      comItens([
        bloco('a', 'juramentada', { ...par('a', 'it', ['en']), palavras: 1000 }),
        bloco('b', 'simples', { ...par('b', 'it', ['en']), palavras: 1000 }),
      ]),
      ctx,
    ).estado
  }

  it.each([true, false])(
    'duas etapas em cada opção (mesmos arquivos: %s): nada some depois de várias alterações',
    (sim) => {
      const ctx = contexto()
      const inicio = quatroBlocos(ctx)
      expect(resumo(inicio)).toEqual(QUATRO)
      let e = aplicar(inicio, (x) => ligarOpcoes(x, true), ctx).estado
      e = aplicar(e, (x) => opcoesComMesmosArquivos(x, sim, ctx), ctx).estado
      for (let i = 0; i < 3; i++) e = normalizar(e, ctx, e).estado
      e = mudar(e, 3, { quantidadeArquivos: null }, ctx)
      expect(resumo(e)).toEqual(QUATRO)
      expect(itens(e).map((it) => it.id)).toEqual(itens(inicio).map((it) => it.id))
      expect(itens(e).map((it) => it.palavras)).toEqual([1000, 1000, 1000, 1000])
    },
  )

  it('"Não" não copia a opção 1 para a etapa 2 sem palavras (opcionais nela) nem para o "+ idioma" sem palavras', () => {
    const ctx = contexto()
    let e = quatroBlocos(ctx)
    e = mudar(e, 1, { palavras: null }, ctx)
    e = mudar(e, 3, { palavras: null }, ctx)
    e = aplicar(e, (x) => ligarOpcoes(x, true), ctx).estado
    e = aplicar(e, (x) => opcoesComMesmosArquivos(x, false, ctx), ctx).estado
    expect(resumo(e)).toEqual(QUATRO)

    const comOrigem = comItens(
      [
        bloco('a', 'simples', { ...par('a', 'en', ['pt']), palavras: 1000 }),
        bloco('b', 'simples', { ...par('b', 'es', ['pt']), origemExtraDe: 'a' }),
      ],
      { comOpcoes: true },
    )
    const r = aplicar(comOrigem, (x) => opcoesComMesmosArquivos(x, false, ctx), ctx).estado
    expect(resumo(r)).toEqual(['simples en>pt', 'simples es>pt'])
  })

  it('com "Sim", etapa 1 espelha etapa 1 e etapa 2 espelha etapa 2; os preços de cada uma ficam', () => {
    const ctx = contexto()
    let e = quatroBlocos(ctx)
    e = mudar(e, 2, { destinos: [{ ...itens(e)[2].destinos[0], preco: 1100 }] }, ctx)
    e = mudar(e, 3, { destinos: [{ ...itens(e)[3].destinos[0], preco: 2200 }] }, ctx)
    e = aplicar(e, (x) => ligarOpcoes(x, true), ctx).estado
    e = mudar(e, 0, { palavras: 1200 }, ctx)
    e = mudar(e, 1, { palavras: 1300 }, ctx)
    e = aplicar(e, (x) => mudarOrigem(x, 0, 'de'), ctx).estado
    e = aplicar(e, (x) => mudarDestino(x, 1, 0, 'es'), ctx).estado
    expect(resumo(e)).toEqual(['juramentada e1 de>pt', 'juramentada e2 pt>es', 'simples e1 de>pt', 'simples e2 pt>es'])
    expect(itens(e).map((it) => it.palavras)).toEqual([1200, 1300, 1200, 1300])
    expect(itens(e)[2].destinos[0].preco).toBe(1100)
    expect(itens(e)[3].destinos[0].preco).toBe(2200)
  })

  it('serviço acrescentado depois recebe o par original e também se divide; o que não tem etapas fica inteiro', () => {
    const ctx = contexto()
    let e = aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado
    e = aplicar(e, (x) => marcarServico(x, 'certificada', true, ctx), ctx).estado
    e = aplicar(e, (x) => marcarServico(x, 'video', true, ctx), ctx).estado
    e = normalizar(e, ctx, e).estado
    expect(resumo(e)).toEqual([...QUATRO, 'certificada e1 it>pt', 'certificada e2 pt>en', 'video it>en'])
    const ids = todosOsIds(e)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('"Fazer direto" na opção 1: a outra opção continua com as duas etapas e acompanha o par e as palavras', () => {
    const ctx = contexto()
    let e = aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado
    e = aplicar(e, (x) => fazerDiretoNoFormulario(x, 0), ctx).estado
    e = mudar(e, 0, { palavras: 700 }, ctx)
    expect(resumo(e)).toEqual(['juramentada it>en', 'simples e1 it>pt', 'simples e2 pt>en'])
    expect(itens(e).map((it) => it.palavras)).toEqual([700, 700, 700])
    e = aplicar(e, (x) => mudarDestino(x, 0, 0, 'es'), ctx).estado
    expect(resumo(e)).toEqual(['juramentada it>es', 'simples e1 it>pt', 'simples e2 pt>es'])
  })

  it('"Fazer direto" na opção 2: ela fica com o par original, sem se dividir de novo', () => {
    const ctx = contexto()
    let e = aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado
    e = aplicar(e, (x) => fazerDiretoNoFormulario(x, 2), ctx).estado
    e = normalizar(e, ctx, e).estado
    expect(resumo(e)).toEqual(['juramentada e1 it>pt', 'juramentada e2 pt>en', 'simples it>en'])
  })

  it('opção 1 com português no par: as etapas da opção 2 não cabem nele e ficam como estão, à vista', () => {
    const ctx = contexto()
    let e = normalizar(
      comItens([
        bloco('a', 'simples', { ...par('a', 'en', ['pt']), palavras: 500 }),
        bloco('b', 'juramentada', { ...par('b', 'it', ['en']), palavras: 1000 }),
      ]),
      ctx,
    ).estado
    e = aplicar(e, (x) => ligarOpcoes(x, true), ctx).estado
    e = normalizar(e, ctx, e).estado
    expect(resumo(e)).toEqual(['simples en>pt', 'juramentada e1 it>pt', 'juramentada e2 pt>en'])
    expect(itens(e).map((it) => it.palavras)).toEqual([500, 1000, 1000])
    expect([0, 1, 2].map((n) => blocoEspelhado(e.orc, n))).toEqual([false, false, false])
  })

  const comPrecos = (e: EstadoDoFormulario, ctx: ContextoDoFormulario) => {
    const cotacao = { valorClienteManual: 60000 } as never
    let r = e
    for (let n = 0; n < e.orc.itens.length; n++)
      r = mudar(
        r,
        n,
        { destinos: [{ ...itens(r)[n].destinos[0], preco: 600 + n, cotacao: n === 2 ? cotacao : null }] },
        ctx,
      )
    return r
  }

  it('remover a etapa 2 da opção 2: o preço da etapa 1 não vira o do par inteiro, e a tela avisa', () => {
    const ctx = contexto()
    const e = comPrecos(aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado, ctx)
    const r = aplicar(e, (x) => removerBloco(x, 3), ctx)
    expect(resumo(r.estado)).toEqual(['juramentada e1 it>pt', 'juramentada e2 pt>en', 'simples it>en'])
    expect(itens(r.estado)[2].destinos[0]).toMatchObject({ preco: null, cotacao: null })
    expect(itens(r.estado).map((it) => it.destinos[0].preco)).toEqual([600, 601, null])
    expect(r.aviso).toBe(AVISO_ETAPA_REMOVIDA)
    // Preço digitado depois fica.
    const d = itens(r.estado)[2].destinos[0]
    const depois = mudar(r.estado, 2, { destinos: [{ ...d, preco: 900 }] }, ctx)
    expect(itens(normalizar(depois, ctx, depois).estado)[2].destinos[0].preco).toBe(900)
  })

  it('remover a etapa 1 da opção 2: idem, com a etapa 2 que sobra', () => {
    const ctx = contexto()
    const e = comPrecos(aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado, ctx)
    const r = aplicar(e, (x) => removerBloco(x, 2), ctx)
    expect(resumo(r.estado)[2]).toBe('simples it>en')
    expect(itens(r.estado)[2].destinos[0].preco).toBeNull()
    expect(r.aviso).toBe(AVISO_ETAPA_REMOVIDA)
  })

  it('a etapa 2 removida também limpa o preço do "+ idioma" que muda de par; o da outra opção fica', () => {
    const ctx = contexto()
    let e = comPrecos(aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado, ctx)
    const [a, b, c, d] = itens(e)
    const extra = (id: string, principal: ItemGravavel, preco: number) =>
      bloco(id, principal.servico, {
        ...par(id, 'de', ['pt']),
        destinos: [{ ...principal.destinos[0], id: `${id}-d0`, preco, cotacao: null }],
        palavras: 300,
        origemExtraDe: principal.id,
      })
    e = { ...e, orc: { ...e.orc, itens: [a, extra('a2', a, 700), b, c, extra('c2', c, 800), d] } }
    e = normalizar(e, ctx, e).estado
    expect(itens(e).map((it) => it.destinos[0].preco)).toEqual([600, 700, 601, 602, 800, 603])
    const r = aplicar(e, (x) => removerBloco(x, 5), ctx)
    expect(resumo(r.estado).slice(3)).toEqual(['simples it>en', 'simples de>en'])
    expect(itens(r.estado).map((it) => it.destinos[0].preco)).toEqual([600, 700, 601, null, null])
    expect(r.aviso).toBe(AVISO_ETAPA_REMOVIDA)
  })

  it('"Fazer direto" não limpa preço, porque o par já é o inteiro', () => {
    const ctx = contexto()
    const e = comPrecos(aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado, ctx)
    const r = aplicar(e, (x) => fazerDiretoNoFormulario(x, 2), ctx)
    expect(resumo(r.estado)[2]).toBe('simples it>en')
    expect(itens(r.estado)[2].destinos[0].preco).toBe(603)
  })

  it('remover a etapa 2 da opção 1: a opção 2 fica como estava, com o aviso de que não acompanha', () => {
    const ctx = contexto()
    let e = comPrecos(aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado, ctx)
    expect([0, 1, 2, 3].map((n) => avisoDoEspelho(e.orc, n))).toEqual([null, null, null, null])
    e = aplicar(e, (x) => removerBloco(x, 1), ctx).estado
    e = mudar(e, 0, { palavras: 800 }, ctx)
    expect(resumo(e)).toEqual(['juramentada it>pt', 'simples e1 it>pt', 'simples e2 pt>en'])
    expect(itens(e).map((it) => it.palavras)).toEqual([800, 1000, 1000])
    expect(itens(e).map((it) => it.destinos[0].preco)).toEqual([600, 602, 603])
    expect([0, 1, 2].map((n) => avisoDoEspelho(e.orc, n))).toEqual([null, AVISO_NAO_ACOMPANHA, AVISO_NAO_ACOMPANHA])
    const nao = aplicar(e, (x) => opcoesComMesmosArquivos(x, false, ctx), ctx).estado
    expect(avisoDoEspelho(nao.orc, 1)).toBeNull()
  })

  it('etapa 2 com contagem própria não acompanha as palavras da opção 1, e a tela avisa', () => {
    const ctx = contexto()
    let e = mudar(quatroBlocos(ctx), 3, { palavras: 1100 }, ctx)
    e = aplicar(e, (x) => fazerDiretoNoFormulario(x, 0), ctx).estado
    e = aplicar(e, (x) => ligarOpcoes(x, true), ctx).estado
    e = mudar(e, 0, { palavras: 700 }, ctx)
    expect(itens(e).map((it) => it.palavras)).toEqual([700, 700, 1100])
    expect([0, 1, 2].map((n) => avisoDoEspelho(e.orc, n))).toEqual([null, null, AVISO_PALAVRAS_PROPRIAS])
  })

  it('"+ idioma" com "Sim": origem e palavras próprias ficam; os destinos seguem o serviço dele', () => {
    const ctx = contexto()
    let e = comItens([
      bloco('a', 'juramentada', { ...par('a', 'en', ['pt']), palavras: 1000 }),
      bloco('a2', 'juramentada', { ...par('a2', 'es', ['pt']), palavras: 300, origemExtraDe: 'a' }),
      bloco('b', 'simples', { ...par('b', 'en', ['pt']), palavras: 1000 }),
      bloco('b2', 'simples', { ...par('b2', 'fr', ['pt']), palavras: 200, origemExtraDe: 'b' }),
    ])
    e = aplicar(e, (x) => ligarOpcoes(x, true), ctx).estado
    for (let i = 0; i < 3; i++) e = normalizar(e, ctx, e).estado
    expect(resumo(e)).toEqual(['juramentada en>pt', 'juramentada es>pt', 'simples en>pt', 'simples fr>pt'])
    expect(itens(e).map((it) => it.palavras)).toEqual([1000, 300, 1000, 200])
    expect(itens(e)[1].origemExtraDe).toBe('a')
    expect(itens(e)[3].origemExtraDe).toBe('b')
  })

  it('a etapa 2 da opção 1 não é cópia: continua com os campos à vista e sem "Igualar à opção 1"', () => {
    const ctx = contexto()
    const e = aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado
    expect([0, 1, 2, 3].map((n) => blocoEspelhado(e.orc, n))).toEqual([false, false, true, true])
    expect([0, 1, 2, 3].map((n) => podeIgualarAOpcao1(e.orc.itens, n))).toEqual([false, false, true, true])
    expect(igualarAOpcao1(e, 1, ctx).estado).toBe(e)
  })

  it('"Igualar à opção 1" na etapa 2 copia da etapa 2', () => {
    const ctx = contexto()
    let e = aplicar(quatroBlocos(ctx), (x) => ligarOpcoes(x, true), ctx).estado
    e = aplicar(e, (x) => opcoesComMesmosArquivos(x, false, ctx), ctx).estado
    e = aplicar(e, (x) => mudarDestino(x, 3, 0, 'es'), ctx).estado
    expect(resumo(e)[3]).toBe('simples e2 pt>es')
    e = aplicar(e, (x) => igualarAOpcao1(x, 3, ctx), ctx).estado
    expect(resumo(e)).toEqual(QUATRO)
  })
})

describe('campos do bloco (R18–R24)', () => {
  it('quantidade de apostilas grava nos dois lugares', () => {
    const r = definirQuantidadeDeApostilas(comItens([bloco('a', 'apostilamento')]), 0, 3)
    const [it] = r.estado.orc.itens
    expect(it.quantidadeArquivos).toBe(3)
    expect(it.apostilamento?.quantidade).toBe(3)
  })
  it('trocar a formatação limpa o preço da formatação', () => {
    const e = comItens([bloco('a', 'simples', { formatacao: 'diagramacao', precoFormatacao: 50000 })])
    expect(mudarFormatacao(e, 0, 'editoracao').estado.orc.itens[0].precoFormatacao).toBeNull()
  })
  it('"+ dia do evento" depois de 31/12/2026 sugere 01/01/2027 (feriado, dia corrido) com o mesmo horário', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'interpretacao')])
    e = mudarDiaDoEvento(e, 0, 0, { data: '2026-12-31', inicio: '20:00', fim: '02:00' }, ctx).estado
    e = adicionarDiaDoEvento(e, 0, ctx).estado
    const ev = e.orc.itens[0].eventos
    expect(ev).toHaveLength(2)
    expect(ev[1]).toMatchObject({ data: '2027-01-01', inicio: '20:00', fim: '02:00' })
    expect(ev[1].id).not.toBe(ev[0].id)
  })
  it('vídeo com 2 vídeos de 1:30 → 480 palavras estimadas e quantidade 2', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'video')])
    e = aplicar(e, (x) => definirQuantidadeDeVideos(x, 0, 2), ctx).estado
    e = aplicar(e, (x) => mudarDuracaoDoVideo(x, 0, 0, 90), ctx).estado
    e = aplicar(e, (x) => mudarDuracaoDoVideo(x, 0, 1, 90), ctx).estado
    expect(e.orc.itens[0].palavras).toBe(480)
    expect(e.orc.itens[0].quantidadeArquivos).toBe(2)
  })
  it('vídeo com nomes colados: uma linha de duração por nome e a quantidade é a da lista', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'video')])
    e = aplicar(e, (x) => mudarDuracaoDoVideo(x, 0, 0, 60), ctx).estado
    e = aplicar(e, (x) => colarNomesDosArquivos(x, 0, 'aula1.mp4\naula2.mp4\naula3.mp4', ctx), ctx).estado
    expect(e.orc.itens[0].videos).toEqual([{ duracaoSeg: 60 }, { duracaoSeg: null }, { duracaoSeg: null }])
    expect(e.orc.itens[0].quantidadeArquivos).toBe(3)
    e = aplicar(e, (x) => mudarDuracaoDoVideo(x, 0, 2, 120), ctx).estado
    expect(e.orc.itens[0].palavras).toBe(480)
    // Um nome a menos: a duração de cada um fica na sua posição.
    e = aplicar(e, (x) => colarNomesDosArquivos(x, 0, 'aula1.mp4\naula2.mp4', ctx), ctx).estado
    expect(e.orc.itens[0].videos).toEqual([{ duracaoSeg: 60 }, { duracaoSeg: null }])
    expect(e.orc.itens[0].quantidadeArquivos).toBe(2)
  })
  it('duração: segundos acima de 59 viram minutos (90 s = 1 min 30 s); os dois vazios = sem duração', () => {
    expect(duracaoComParte(null, 'seg', 90)).toBe(90)
    expect(duracaoComParte(120, 'seg', 90)).toBe(210)
    expect(duracaoComParte(95, 'min', 3)).toBe(215)
    expect(duracaoComParte(30, 'seg', null)).toBe(0)
    expect(duracaoComParte(null, 'min', null)).toBeNull()
  })
  it('serviço sem par sem destino ganha um destino com id novo (UUID do contexto), não derivado do bloco', () => {
    const ctx = contexto()
    const e = comItens([bloco('a', 'apostilamento', { destinos: [] })])
    const d = normalizar(e, ctx).estado.orc.itens[0].destinos
    expect(d).toHaveLength(1)
    expect(d[0].id).toMatch(/^id-\d+$/)
    const sem = comItens([bloco('v', 'video', { destinos: [] })])
    const t = trocarTipoDoVideo(sem, 0, 'transcricao', ctx).estado.orc.itens[0].destinos
    expect(t[0].id).toMatch(/^id-\d+$/)
  })
  it('entrega Digital + CDT pede envio; só Etiqueta não (o envio escolhido some)', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'juramentada')])
    e = aplicar(e, (x) => mudarEntrega(x, 0, 'digital'), ctx).estado
    e = aplicar(e, (x) => marcarExtra(x, 0, 'cdt', true), ctx).estado
    e = aplicar(e, (x) => mudarMeioDeEnvio(x, 0, 'correios'), ctx).estado
    expect(e.orc.itens[0].extras.envio?.meio).toBe('correios')
    e = aplicar(e, (x) => marcarExtra(x, 0, 'cdt', false), ctx).estado
    e = aplicar(e, (x) => marcarExtra(x, 0, 'etiqueta', true), ctx).estado
    expect(e.orc.itens[0].extras.envio).toBeNull()
    expect(e.orc.itens[0].extras.etiqueta).toBe(true)
  })
  it('tirar a juramentada (trocar por Simples no "Sim") não leva entrega nem extras', () => {
    const ctx = contexto()
    let e = comItens([bloco('a', 'juramentada', { entrega: 'fisico' })], { mesmoServicoEPar: true })
    e = aplicar(e, (x) => marcarExtra(x, 0, 'cdt', true), ctx).estado
    e = aplicar(e, (x) => marcarServico(x, 'simples', true, ctx), ctx).estado
    expect(e.orc.itens[0].entrega).toBeNull()
    expect(e.orc.itens[0].extras.cdt).toBeNull()
  })
  it('"mesmo arquivo" desmarcado onde não pode (Interpretação depois de Revisão)', () => {
    const ctx = contexto()
    const e = comItens([bloco('a', 'revisao'), bloco('b', 'interpretacao', { mesmoArquivoAnterior: true })])
    expect(normalizar(e, ctx).estado.orc.itens[1].mesmoArquivoAnterior).toBe(false)
  })
  it('colar nomes: ignora desktop.ini e ~$, repetidos uma vez, quantidade = número de nomes', () => {
    const ctx = contexto()
    const e = aplicar(
      comItens([bloco('a', 'simples')]),
      (x) => colarNomesDosArquivos(x, 0, 'contrato.pdf\ndesktop.ini; ~$rascunho.docx\ncontrato.pdf;anexo.docx', ctx),
      ctx,
    ).estado
    const [it] = e.orc.itens
    expect(it.arquivos.map((a) => a.nome)).toEqual(['contrato.pdf', 'anexo.docx'])
    expect(it.quantidadeArquivos).toBe(2)
  })
  it('definir os nomes de novo mantém o id e o que foi lido do arquivo que continua', () => {
    let n = 0
    const novoId = () => `n${++n}`
    const it1 = definirNomesDosArquivos(bloco('a', 'simples'), ['a.pdf'], novoId)
    const lido = { ...it1, arquivos: [{ ...it1.arquivos[0], paginas: 7 }] }
    const it2 = definirNomesDosArquivos(lido, ['a.pdf', 'b.pdf'], novoId)
    expect(it2.arquivos[0]).toEqual(lido.arquivos[0])
    expect(it2.arquivos[1].id).toBe('n2')
  })
})

describe('o que a tela mostra no bloco', () => {
  it('formatações: Certificada sem "Imagens em texto corrido", mas o valor atual fica', () => {
    expect(formatacoesDoServico('simples')).toHaveLength(6)
    expect(formatacoesDoServico('certificada')).not.toContain('imagens_texto_corrido')
    expect(formatacoesDoServico('certificada', 'imagens_texto_corrido')).toContain('imagens_texto_corrido')
  })
  it('"+ outra parte" só no "Não", nunca em Apostilamento nem em Vídeo', () => {
    const itens = [bloco('a', 'simples'), bloco('b', 'video'), bloco('c', 'apostilamento')]
    expect(podeAdicionarParte({ mesmoServicoEPar: false, itens }, 0)).toBe(true)
    expect(podeAdicionarParte({ mesmoServicoEPar: true, itens }, 0)).toBe(false)
    expect(podeAdicionarParte({ mesmoServicoEPar: false, itens }, 1)).toBe(false)
    expect(podeAdicionarParte({ mesmoServicoEPar: false, itens }, 2)).toBe(false)
  })
  it('"+ idioma" em De: fora de opções, Revisão e Vídeo', () => {
    const itens = [bloco('a', 'simples'), bloco('b', 'revisao'), bloco('c', 'video')]
    expect(podeAdicionarOrigem({ comOpcoes: false, itens }, 0)).toBe(true)
    expect(podeAdicionarOrigem({ comOpcoes: false, itens }, 1)).toBe(false)
    expect(podeAdicionarOrigem({ comOpcoes: false, itens }, 2)).toBe(false)
    expect(podeAdicionarOrigem({ comOpcoes: true, itens }, 0)).toBe(false)
  })
  it('duração dos vídeos com as palavras estimadas', () => {
    expect(textoDaDuracao({ videos: [] })).toBe('Total: —')
    expect(textoDaDuracao({ videos: [{ duracaoSeg: 90 }, { duracaoSeg: 90 }] })).toBe(
      'Total: 3 min 0 s · ≈ 480 palavras (estimativa de 160 palavras por minuto)',
    )
  })
})

describe('idiomasPorGrupo (T-135)', () => {
  const lista = [
    { codigo: 'pt', nome: 'Português', maisComum: true, ativo: true },
    { codigo: 'en', nome: 'Inglês', maisComum: true, ativo: true },
    { codigo: 'pl', nome: 'Polonês', maisComum: false, ativo: true },
    { codigo: 'ru', nome: 'Russo', maisComum: false, ativo: false },
    { codigo: 'xx', nome: 'Antigo comum', maisComum: true, ativo: false },
  ]
  const codigos = (l: { codigo: string }[]) => l.map((i) => i.codigo)

  it('o idioma comum aparece só em "Mais comuns", e o raro só em "Todos"', () => {
    const g = idiomasPorGrupo(lista, null)
    expect(codigos(g.maisComuns)).toEqual(['pt', 'en'])
    expect(codigos(g.outros)).toEqual(['pl'])
  })

  it('o idioma atual desativado continua aparecendo no seu grupo; os outros desativados ficam fora', () => {
    const raro = idiomasPorGrupo(lista, 'ru')
    expect(codigos(raro.outros)).toEqual(['pl', 'ru'])
    const comum = idiomasPorGrupo(lista, 'xx')
    expect(codigos(comum.maisComuns)).toEqual(['pt', 'en', 'xx'])
    expect(codigos(comum.outros)).toEqual(['pl'])
  })

  it('lista vazia e lista só de comuns', () => {
    expect(idiomasPorGrupo([], null)).toEqual({ maisComuns: [], outros: [] })
    expect(idiomasPorGrupo(lista.slice(0, 2), 'pt').outros).toEqual([])
  })
})
