import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, item } from '@/testes/orcamento'
import {
  alvosDoItem,
  aplicarHeranca,
  ehRevisaoDoOriginal,
  formatarHoras,
  gruposDasOpcoes,
  minutosDoEvento,
  numeroDoBloco,
  opcoesAtivas,
  palavrasOpcionais,
  podeMesmoArquivo,
  precisaEnvio,
  resumoDosEventos,
  rotuloDaOpcao,
  rotuloDoBloco,
  rotuloDoServico,
  temLigadosSeparados,
  temPar,
  tipoDeTraducao,
  usaArquivosDoAnterior,
  vaiParaCotacao,
} from './item'

const cat = catalogoDeTeste()

describe('serviço sem par (R2)', () => {
  it('Revisão, Transcrição e Apostilamento não têm par', () => {
    expect(temPar('revisao')).toBe(false)
    expect(temPar('transcricao')).toBe(false)
    expect(temPar('apostilamento')).toBe(false)
    expect(temPar('interpretacao')).toBe(true)
    expect(temPar('video')).toBe(true)
  })
})

describe('tipo de tradução e rótulo (R3, R4)', () => {
  it('PT → EN é versão', () => {
    expect(rotuloDoServico(item('juramentada', 'pt', ['en']))).toBe('Versão Juramentada')
  })
  it('EN → PT é tradução', () => {
    expect(rotuloDoServico(item('simples', 'en', ['pt']))).toBe('Tradução Simples')
  })
  it('destinos mistos (PT e ES) é tradução', () => {
    expect(tipoDeTraducao(item('simples', 'en', ['pt', 'es']))).toBe('Tradução')
  })
  it('sem origem ou sem destino é tradução', () => {
    expect(tipoDeTraducao(item('simples', null, ['en']))).toBe('Tradução')
    expect(tipoDeTraducao(item('simples', 'en', [null]))).toBe('Tradução')
  })
  it('JA → EN sem dividir é versão dupla', () => {
    expect(rotuloDoServico(item('simples', 'ja', ['en']))).toBe('Versão dupla Simples')
  })
  it('etapas da dupla têm prefixo', () => {
    expect(rotuloDoServico(item('certificada', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }))).toBe(
      'Etapa 1 · Tradução Certificada (intermediária)',
    )
    expect(rotuloDoServico(item('certificada', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }))).toBe(
      'Etapa 2 · Versão Certificada',
    )
  })
  it('vídeo e demais serviços', () => {
    expect(rotuloDoServico(item('video', 'en', ['pt']))).toBe('Tradução de Áudio/Vídeo')
    expect(rotuloDoServico(item('revisao', 'en'))).toBe('Revisão')
    expect(rotuloDoServico(item('interpretacao', 'en', ['pt']))).toBe('Interpretação')
  })
})

describe('rótulo do bloco (R5)', () => {
  const principal = item('simples', 'en', ['pt'])
  const itens = [principal, item('simples', 'es', ['pt'], { origemExtraDe: principal.id }), item('revisao', 'pt')]
  it('numera pulando o item "+ idioma"', () => {
    expect(rotuloDoBloco(itens, 0, false)).toBe('1. Tradução Simples')
    expect(rotuloDoBloco(itens, 1, false)).toBe('↳ Mesmo arquivo · outro idioma de origem')
    expect(rotuloDoBloco(itens, 2, false)).toBe('2. Revisão')
    expect(numeroDoBloco(itens, 2)).toBe(2)
  })
  it('com opções usa "Opção N"', () => {
    const op = [item('simples', 'en', ['pt']), item('juramentada', 'en', ['pt'])]
    expect(rotuloDoBloco(op, 1, true)).toBe('Opção 2 · Tradução Juramentada')
  })
  it('opções com um item só não valem', () => {
    expect(rotuloDoBloco([item('simples', 'en', ['pt'])], 0, true)).toBe('1. Tradução Simples')
  })
})

describe('herança do "+ idioma" (R6)', () => {
  it('herda serviço, arquivos, formatação, entrega, envio e destinos; nunca "mesmo arquivo"', () => {
    const principal = item('juramentada', 'en', ['pt'], {
      nomesArquivos: ['a.pdf'],
      quantidadeArquivos: 1,
      formatacao: null,
      entrega: 'fisico',
      extras: {
        cdt: { valorTotal: 5000 },
        apostila: null,
        reconhecimento: null,
        etiqueta: true,
        taxaServico: 1000,
        envio: { meio: 'motoboy', valor: 3000 },
      },
    })
    const filho = item('simples', 'es', [], { origemExtraDe: principal.id, mesmoArquivoAnterior: true })
    const [, h] = aplicarHeranca([principal, filho])
    expect(h.servico).toBe('juramentada')
    expect(h.idiomaOrigem).toBe('es')
    expect(h.nomesArquivos).toEqual(['a.pdf'])
    expect(h.entrega).toBe('fisico')
    expect(h.extras.cdt).toEqual({ valorTotal: null })
    expect(h.extras.envio).toEqual({ meio: 'motoboy', valor: null })
    expect(h.destinos.map((d) => d.idioma)).toEqual(['pt'])
    expect(h.mesmoArquivoAnterior).toBe(false)
  })
  it('primeiro item nunca é "+ idioma"', () => {
    const [p] = aplicarHeranca([item('simples', 'en', ['pt'], { origemExtraDe: 'x' })])
    expect(p.origemExtraDe).toBeNull()
  })
})

describe('palavras opcionais (R7)', () => {
  it('japonês opcional, alemão obrigatório', () => {
    expect(palavrasOpcionais(item('simples', 'ja', ['pt']), cat)).toBe(true)
    expect(palavrasOpcionais(item('simples', 'de', ['pt']), cat)).toBe(false)
  })
  it('etapa 2 da dupla é opcional', () => {
    expect(palavrasOpcionais(item('simples', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }), cat)).toBe(true)
  })
  it('vídeo, interpretação e apostilamento não entram na regra', () => {
    expect(palavrasOpcionais(item('video', 'ja', ['pt']), cat)).toBe(false)
    expect(palavrasOpcionais(item('interpretacao', 'ja', ['pt']), cat)).toBe(false)
  })
})

describe('cotação externa (R8)', () => {
  it('italiano → português vai para cotação (provisório)', () => {
    expect(vaiParaCotacao(item('simples', 'it', ['pt']), 0, cat)).toBe(true)
  })
  it('com italiano interno no catálogo, não vai (sem lista fixa)', () => {
    expect(vaiParaCotacao(item('simples', 'it', ['pt']), 0, catalogoDeTeste({ it: { orcaInterno: true } }))).toBe(false)
  })
  it('alemão → português simples vai', () => {
    expect(vaiParaCotacao(item('simples', 'de', ['pt']), 0, cat)).toBe(true)
  })
  it('Revisão em japonês vai; em inglês não', () => {
    expect(vaiParaCotacao(item('revisao', 'ja'), 0, cat)).toBe(true)
    expect(vaiParaCotacao(item('revisao', 'en'), 0, cat)).toBe(false)
  })
  it('Interpretação sempre; Apostilamento nunca; sem origem nunca', () => {
    expect(vaiParaCotacao(item('interpretacao', 'en', ['pt']), 0, cat)).toBe(true)
    expect(vaiParaCotacao(item('apostilamento'), 0, cat)).toBe(false)
    expect(vaiParaCotacao(item('simples', null, ['ja']), 0, cat)).toBe(false)
  })
  it('EN → [ES, JA]: só o alvo JA vai', () => {
    const it = item('simples', 'en', ['es', 'ja'])
    expect(alvosDoItem(it).map((a) => a.idioma)).toEqual(['es', 'ja'])
    expect(vaiParaCotacao(it, 0, cat)).toBe(false)
    expect(vaiParaCotacao(it, 1, cat)).toBe(true)
  })
})

describe('par sem português caso a caso (T-167)', () => {
  const vai = (de: string, para: string, catalogo = cat) => vaiParaCotacao(item('simples', de, [para]), 0, catalogo)

  it('inglês ↔ francês e espanhol ↔ francês vão para avaliação, sem preço automático', () => {
    for (const [de, para] of [
      ['en', 'fr'],
      ['fr', 'en'],
      ['es', 'fr'],
      ['fr', 'es'],
    ])
      expect(vai(de, para)).toBe(true)
  })

  it('inglês ↔ espanhol é direto; com português e revisão de francês, como antes', () => {
    expect(vai('en', 'es')).toBe(false)
    expect(vai('es', 'en')).toBe(false)
    expect(vai('fr', 'pt')).toBe(false)
    expect(vai('pt', 'fr')).toBe(false)
    expect(vaiParaCotacao(item('revisao', 'fr'), 0, cat)).toBe(false)
  })

  it('a marca vem do catálogo (sem lista fixa)', () => {
    expect(vai('en', 'fr', catalogoDeTeste({ fr: { casoACasoSemPt: false } }))).toBe(false)
    expect(vai('en', 'es', catalogoDeTeste({ es: { casoACasoSemPt: true } }))).toBe(true)
  })
})

describe('alvos (R9)', () => {
  it('sem par tem um alvo só', () => {
    expect(alvosDoItem(item('revisao', 'en', ['en', 'es']))).toEqual([{ indice: 0, idioma: null }])
  })
  it('um destino = um alvo', () => {
    expect(alvosDoItem(item('simples', 'en', ['pt']))).toEqual([{ indice: 0, idioma: 'pt' }])
  })
})

describe('precisa de envio (R11)', () => {
  const jur = (entrega: 'digital' | 'fisico', extras = {}) =>
    item('juramentada', 'en', ['pt'], { entrega, extras: { ...item('juramentada').extras, ...extras } })
  it('Físico pede envio', () => expect(precisaEnvio(jur('fisico'))).toBe(true))
  it('Digital sozinho não pede', () => expect(precisaEnvio(jur('digital'))).toBe(false))
  it('Digital com CDT, apostila ou reconhecimento pede', () => {
    expect(precisaEnvio(jur('digital', { cdt: { valorTotal: null } }))).toBe(true)
    expect(precisaEnvio(jur('digital', { apostila: { valorUnitario: null } }))).toBe(true)
    expect(precisaEnvio(jur('digital', { reconhecimento: { valorUnitario: null } }))).toBe(true)
  })
  it('Digital só com etiqueta não pede', () => expect(precisaEnvio(jur('digital', { etiqueta: true }))).toBe(false))
  it('simples nunca pede', () => expect(precisaEnvio(item('simples', 'en', ['pt'], { entrega: 'fisico' }))).toBe(false))
})

describe('mesmo arquivo (R16, R17)', () => {
  it('primeiro item nunca', () => {
    expect(podeMesmoArquivo([item('revisao', 'en')], 0)).toBe(false)
  })
  it('permitido depois de Revisão, e é a revisão do original', () => {
    const itens = [item('revisao', 'en'), item('simples', 'en', ['pt'], { mesmoArquivoAnterior: true })]
    expect(podeMesmoArquivo(itens, 1)).toBe(true)
    expect(ehRevisaoDoOriginal(itens, 0)).toBe(true)
  })
  it('Revisão depois de outro serviço', () => {
    const itens = [item('simples', 'en', ['pt']), item('revisao', 'pt')]
    expect(podeMesmoArquivo(itens, 1)).toBe(true)
  })
  it('recusado em juramentada, mesmo depois de Revisão', () => {
    const itens = [item('revisao', 'en'), item('juramentada', 'en', ['pt'], { mesmoArquivoAnterior: true })]
    expect(podeMesmoArquivo(itens, 1)).toBe(false)
    expect(usaArquivosDoAnterior(itens, 1)).toBe(false)
    expect(ehRevisaoDoOriginal(itens, 0)).toBe(false)
  })
  it('etapa 2 da dupla juramentada herda os arquivos pelo grupo', () => {
    const itens = [
      item('juramentada', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 } }),
      item('juramentada', 'pt', ['en'], { dupla: { grupo: 'g', etapa: 2 } }),
    ]
    expect(podeMesmoArquivo(itens, 1)).toBe(true)
    expect(usaArquivosDoAnterior(itens, 1)).toBe(true)
  })
  it('nunca em Interpretação, nem logo depois de Revisão (nota da T-39, T-54 R25)', () => {
    const itens = [item('revisao', 'en'), item('interpretacao', 'en', ['pt'], { mesmoArquivoAnterior: true })]
    expect(podeMesmoArquivo(itens, 1)).toBe(false)
    expect(usaArquivosDoAnterior(itens, 1)).toBe(false)
    expect(ehRevisaoDoOriginal(itens, 0)).toBe(false)
  })
  it('Simples depois de Revisão continua podendo', () => {
    const itens = [item('revisao', 'en'), item('simples', 'en', ['pt'])]
    expect(podeMesmoArquivo(itens, 1)).toBe(true)
  })
  it('sem a caixa marcada não usa os arquivos do anterior', () => {
    const itens = [item('revisao', 'en'), item('simples', 'en', ['pt'])]
    expect(usaArquivosDoAnterior(itens, 1)).toBe(false)
    expect(ehRevisaoDoOriginal(itens, 0)).toBe(false)
  })
})

describe('interpretação (R18)', () => {
  it('09:00–17:30 = 510 min', () => {
    expect(minutosDoEvento({ inicio: '09:00', fim: '17:30' })).toBe(510)
  })
  it('22:00–02:00 vira a meia-noite = 240 min', () => {
    expect(minutosDoEvento({ inicio: '22:00', fim: '02:00' })).toBe(240)
  })
  it('sem horário = 0', () => {
    expect(minutosDoEvento({ inicio: '09:00', fim: null })).toBe(0)
  })
  it('resumo conta só dias com data', () => {
    expect(
      resumoDosEventos([
        { data: '2026-12-07', inicio: '09:00', fim: '17:30' },
        { data: '2026-12-08', inicio: '22:00', fim: '02:00' },
        { data: null, inicio: '09:00', fim: '18:00' },
      ]),
    ).toBe('2 dias · 12h30 no total')
    expect(resumoDosEventos([{ data: '2026-12-07', inicio: '09:00', fim: '13:00' }])).toBe('1 dia · 4h no total')
    expect(resumoDosEventos([{ data: '2026-12-07', inicio: null, fim: null }])).toBe('1 dia')
    expect(resumoDosEventos([{ data: null, inicio: '09:00', fim: '10:00' }])).toBe('')
    expect(formatarHoras(65)).toBe('1h05')
  })
})

describe('opções: etapas e idiomas do mesmo arquivo numa só (T-196)', () => {
  const dupla = (grupo: string, etapa: 1 | 2) => ({ dupla: { grupo, etapa } })
  const j1 = item('juramentada', 'it', ['pt'], dupla('g', 1))
  const j2 = item('juramentada', 'pt', ['en'], dupla('g', 2))
  const s = item('simples', 'it', ['en'])

  it('sem ligação, cada serviço é uma opção; "mesmo arquivo" não liga', () => {
    const revisao = item('revisao', 'en', [], { mesmoArquivoAnterior: true })
    expect(gruposDasOpcoes([s, revisao, item('simples', 'en', ['pt'])])).toEqual([[0], [1], [2]])
    expect(gruposDasOpcoes([])).toEqual([])
  })
  it('as etapas da versão dupla ficam juntas, mesmo com outro serviço no meio', () => {
    expect(gruposDasOpcoes([j1, j2, s])).toEqual([[0, 1], [2]])
    expect(gruposDasOpcoes([j1, s, j2])).toEqual([[0, 2], [1]])
  })
  it('o "+ idioma" fica com o serviço dele', () => {
    const outro = item('simples', 'es', ['en'], { origemExtraDe: s.id })
    expect(gruposDasOpcoes([s, outro, j1])).toEqual([[0, 1], [2]])
  })
  it('em corrente: "+ idioma" da etapa 1 e a etapa 2', () => {
    const outro = item('juramentada', 'es', ['pt'], { origemExtraDe: j1.id })
    expect(gruposDasOpcoes([j1, outro, j2, s])).toEqual([[0, 1, 2], [3]])
  })
  it('ligação com um item que não está na lista não conta', () => {
    expect(gruposDasOpcoes([item('simples', 'es', ['en'], { origemExtraDe: 'fora' }), s])).toEqual([[0], [1]])
  })
  it('formato antigo: cada item é uma opção', () => {
    expect(gruposDasOpcoes([j1, j2, s], true)).toEqual([[0], [1], [2]])
    expect(opcoesAtivas(true, [j1, j2], true)).toBe(true)
  })
  it('a versão dupla sozinha conta como sem opções', () => {
    expect(opcoesAtivas(true, [j1, j2])).toBe(false)
    expect(opcoesAtivas(true, [j1, j2, s])).toBe(true)
    expect(opcoesAtivas(false, [j1, j2, s])).toBe(false)
  })
  it('parte ligada em outra opção = formato antigo', () => {
    expect(temLigadosSeparados([j1, j2, s], ['a', 'a', 'b'])).toBe(false)
    expect(temLigadosSeparados([j1, j2, s], ['a', 'b', 'c'])).toBe(true)
    expect(temLigadosSeparados([s, item('simples', 'en', ['pt'])], ['a', 'b'])).toBe(false)
  })
  it('rótulos: as etapas com o mesmo número e o nome da opção inteira', () => {
    const itens = [j1, j2, s]
    expect(itens.map((_, n) => rotuloDoBloco(itens, n, true))).toEqual([
      'Opção 1 · Etapa 1 · Tradução Juramentada (intermediária)',
      'Opção 1 · Etapa 2 · Versão Juramentada',
      'Opção 2 · Versão dupla Simples',
    ])
    expect(rotuloDoBloco(itens, 1, true, true)).toBe('Opção 2 · Etapa 2 · Versão Juramentada')
    expect(gruposDasOpcoes(itens).map((g, k) => rotuloDaOpcao(itens, g, k))).toEqual([
      'Opção 1 · Versão dupla Juramentada',
      'Opção 2 · Versão dupla Simples',
    ])
    expect(rotuloDaOpcao(itens, [1], 1)).toBe('Opção 2 · Etapa 2 · Versão Juramentada')
  })
})
