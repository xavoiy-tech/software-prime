import { describe, expect, it } from 'vitest'
import {
  cadeiasDosItens,
  type EtapaGerada,
  etapasDoItem,
  gerarEtapas,
  type IdiomaParaEtapas,
  type ItemParaEtapas,
  origemRara,
  servicoTemPar,
  soAudioVideo,
  type TipoEtapaParaGeracao,
  temAudioVideo,
} from './etapas'

// Valores de docs/14 §4.8.
const idiomas: IdiomaParaEtapas[] = [
  { codigo: 'pt', raroJuramentada: false, alfabetoLatino: true },
  { codigo: 'en', raroJuramentada: false, alfabetoLatino: true },
  { codigo: 'es', raroJuramentada: false, alfabetoLatino: true },
  { codigo: 'fr', raroJuramentada: false, alfabetoLatino: true },
  { codigo: 'it', raroJuramentada: false, alfabetoLatino: true },
  { codigo: 'de', raroJuramentada: true, alfabetoLatino: true },
  { codigo: 'zh', raroJuramentada: true, alfabetoLatino: false },
  { codigo: 'ja', raroJuramentada: true, alfabetoLatino: false },
]

// 17 siglas de docs/02; preparação em TRN, PR JUR, PR SIM, DGR, MM.
const PREP = ['TRN', 'PR JUR', 'PR SIM', 'DGR', 'MM']
const tiposEtapa: TipoEtapaParaGeracao[] = [
  'TRN',
  'PR JUR',
  'PR SIM',
  'DGR',
  'MM',
  'TRD',
  'REV',
  'REV ORG',
  'EDT',
  'CONF EDT',
  'LEG',
  'FIN',
  'CERT',
  'ASS',
  'RF',
  'APOST',
  'CDT',
].map((codigo) => ({ codigo, preparacao: PREP.includes(codigo) }))

const semEntrega = { reconhecimentoFirma: false, apostilamento: false, cdt: false }
let seq = 0
function item(p: Partial<ItemParaEtapas> = {}): ItemParaEtapas {
  seq += 1
  return {
    id: `i${seq}`,
    servico: 'simples',
    idiomaOrigem: 'en',
    destinos: [{ id: 'pt' }],
    formatacao: null,
    arquivos: [],
    legendagem: false,
    legendaAntes: false,
    mesmoArquivoAnterior: false,
    duplaGrupo: null,
    entrega: semEntrega,
    ...p,
  }
}
const av = (...tipos: boolean[]) => tipos.map((audioVideo) => ({ audioVideo }))
const etapas = (p: Partial<ItemParaEtapas>) => etapasDoItem(item(p), idiomas)
const siglas = (l: EtapaGerada[]) => l.map((e) => e.etapaCod)

describe('funções auxiliares', () => {
  it('servicoTemPar: Revisão, Transcrição e Apostilamento não têm par', () => {
    expect(servicoTemPar('revisao')).toBe(false)
    expect(servicoTemPar('transcricao')).toBe(false)
    expect(servicoTemPar('apostilamento')).toBe(false)
    expect(servicoTemPar('simples')).toBe(true)
    expect(servicoTemPar('interpretacao')).toBe(true)
  })

  it('temAudioVideo / soAudioVideo', () => {
    expect(temAudioVideo(item({ servico: 'video' }))).toBe(true)
    expect(soAudioVideo(item({ servico: 'video' }))).toBe(true)
    expect(temAudioVideo(item({ arquivos: av(true, false) }))).toBe(true)
    expect(soAudioVideo(item({ arquivos: av(true, false) }))).toBe(false)
    expect(soAudioVideo(item({ arquivos: av(true, true) }))).toBe(true)
    expect(temAudioVideo(item({ arquivos: [] }))).toBe(false)
    expect(soAudioVideo(item({ arquivos: [] }))).toBe(false)
  })

  it('origemRara lê as colunas do idioma', () => {
    expect(origemRara({ servico: 'juramentada', idiomaOrigem: 'de' }, idiomas)).toBe(true)
    expect(origemRara({ servico: 'simples', idiomaOrigem: 'de' }, idiomas)).toBe(false)
    expect(origemRara({ servico: 'simples', idiomaOrigem: 'zh' }, idiomas)).toBe(true)
    expect(origemRara({ servico: 'juramentada', idiomaOrigem: null }, idiomas)).toBe(false)
    expect(
      origemRara({ servico: 'simples', idiomaOrigem: 'xx' }, [
        { codigo: 'xx', raroJuramentada: true, alfabetoLatino: null },
      ]),
    ).toBe(false)
  })
})

describe('etapasDoItem: serviços de etapa fixa', () => {
  it('Revisão → REV, FIN', () => expect(etapas({ servico: 'revisao' })).toEqual(['REV', 'FIN']))
  it('Transcrição → TRN, REV, FIN', () => expect(etapas({ servico: 'transcricao' })).toEqual(['TRN', 'REV', 'FIN']))
  it('Interpretação → nenhuma', () => expect(etapas({ servico: 'interpretacao' })).toEqual([]))
  it('Apostilamento → nenhuma', () => expect(etapas({ servico: 'apostilamento' })).toEqual([]))
})

describe('etapasDoItem: simples EN → PT por formatação', () => {
  it('Não aplicável → TRD, REV, FIN', () => {
    expect(etapas({ formatacao: 'nao_aplicavel' })).toEqual(['TRD', 'REV', 'FIN'])
    expect(etapas({ formatacao: null })).toEqual(['TRD', 'REV', 'FIN'])
  })
  it('Diagramação e Imagens diagramadas → DGR', () => {
    expect(etapas({ formatacao: 'diagramacao' })).toEqual(['DGR', 'TRD', 'REV', 'FIN'])
    expect(etapas({ formatacao: 'imagens_diagramadas' })).toEqual(['DGR', 'TRD', 'REV', 'FIN'])
  })
  it('Texto corrido e Imagens em texto corrido → PR SIM', () => {
    expect(etapas({ formatacao: 'texto_corrido' })).toEqual(['PR SIM', 'TRD', 'REV', 'FIN'])
    expect(etapas({ formatacao: 'imagens_texto_corrido' })).toEqual(['PR SIM', 'TRD', 'REV', 'FIN'])
  })
  it('Editoração → PR SIM, TRD, REV, EDT, CONF EDT, FIN', () => {
    expect(etapas({ formatacao: 'editoracao' })).toEqual(['PR SIM', 'TRD', 'REV', 'EDT', 'CONF EDT', 'FIN'])
  })
  it('extras de entrega não geram etapa fora da juramentada', () => {
    expect(
      etapas({ formatacao: 'texto_corrido', entrega: { reconhecimentoFirma: true, apostilamento: true, cdt: true } }),
    ).toEqual(['PR SIM', 'TRD', 'REV', 'FIN'])
  })
})

describe('etapasDoItem: juramentada', () => {
  const jur = (p: Partial<ItemParaEtapas>) => etapas({ servico: 'juramentada', ...p })
  it('com reconhecimento, apostilamento e CDT', () => {
    expect(jur({ entrega: { reconhecimentoFirma: true, apostilamento: true, cdt: true } })).toEqual([
      'PR JUR',
      'TRD',
      'REV',
      'FIN',
      'ASS',
      'RF',
      'APOST',
      'CDT',
    ])
  })
  it('só com CDT', () => {
    expect(jur({ entrega: { ...semEntrega, cdt: true } })).toEqual(['PR JUR', 'TRD', 'REV', 'FIN', 'ASS', 'CDT'])
  })
  it('sem extras', () => expect(jur({})).toEqual(['PR JUR', 'TRD', 'REV', 'FIN', 'ASS']))
  it('com Editoração não gera EDT', () =>
    expect(jur({ formatacao: 'editoracao' })).toEqual(['PR JUR', 'TRD', 'REV', 'FIN', 'ASS']))
  it('alemão → PT é raro: sem preparação', () =>
    expect(jur({ idiomaOrigem: 'de' })).toEqual(['TRD', 'REV', 'FIN', 'ASS']))
  it('italiano → PT não é raro', () =>
    expect(jur({ idiomaOrigem: 'it' })).toEqual(['PR JUR', 'TRD', 'REV', 'FIN', 'ASS']))
  it('sem origem → não rara', () => expect(jur({ idiomaOrigem: null })).toEqual(['PR JUR', 'TRD', 'REV', 'FIN', 'ASS']))
})

describe('etapasDoItem: simples com idioma raro', () => {
  it('chinês → PT sem preparação', () =>
    expect(etapas({ idiomaOrigem: 'zh', formatacao: 'texto_corrido' })).toEqual(['TRD', 'REV', 'FIN']))
  it('PT → chinês com preparação', () =>
    expect(etapas({ idiomaOrigem: 'pt', destinos: [{ id: 'zh' }], formatacao: 'texto_corrido' })).toEqual([
      'PR SIM',
      'TRD',
      'REV',
      'FIN',
    ]))
  it('alemão → PT com preparação (alfabeto latino)', () =>
    expect(etapas({ idiomaOrigem: 'de', formatacao: 'texto_corrido' })).toEqual(['PR SIM', 'TRD', 'REV', 'FIN']))
})

describe('etapasDoItem: certificada (sem FIN)', () => {
  const cert = (p: Partial<ItemParaEtapas>) => etapas({ servico: 'certificada', ...p })
  it('sem formatação', () => expect(cert({})).toEqual(['TRD', 'REV', 'CERT']))
  it('com Diagramação', () => expect(cert({ formatacao: 'diagramacao' })).toEqual(['DGR', 'TRD', 'REV', 'CERT']))
  it('com texto corrido', () => expect(cert({ formatacao: 'texto_corrido' })).toEqual(['PR SIM', 'TRD', 'REV', 'CERT']))
  it('com áudio/vídeo', () => expect(cert({ arquivos: av(true) })).toEqual(['TRN', 'TRD', 'REV', 'CERT']))
  it('com Editoração', () =>
    expect(cert({ formatacao: 'editoracao' })).toEqual(['PR SIM', 'TRD', 'REV', 'EDT', 'CONF EDT', 'CERT']))
  it('com legenda antes', () =>
    expect(cert({ legendagem: true, legendaAntes: true })).toEqual(['LEG', 'TRD', 'REV', 'CERT']))
  it('com legenda depois', () => expect(cert({ legendagem: true })).toEqual(['TRD', 'REV', 'LEG', 'CERT']))
  it('japonês → PT', () =>
    expect(cert({ idiomaOrigem: 'ja', formatacao: 'diagramacao' })).toEqual(['TRD', 'REV', 'CERT']))
})

describe('etapasDoItem: vídeo e áudio', () => {
  it('vídeo sem legenda', () =>
    expect(etapas({ servico: 'video', formatacao: 'texto_corrido' })).toEqual(['TRN', 'TRD', 'REV', 'FIN']))
  it('vídeo com legenda depois', () =>
    expect(etapas({ servico: 'video', legendagem: true })).toEqual(['TRN', 'TRD', 'REV', 'LEG', 'FIN']))
  it('vídeo com legenda antes', () =>
    expect(etapas({ servico: 'video', legendagem: true, legendaAntes: true })).toEqual([
      'TRN',
      'LEG',
      'TRD',
      'REV',
      'FIN',
    ]))
  it('simples com todos os arquivos de áudio/vídeo', () =>
    expect(etapas({ arquivos: av(true, true), formatacao: 'texto_corrido' })).toEqual(['TRN', 'TRD', 'REV', 'FIN']))
  it('simples com parte dos arquivos de áudio/vídeo', () =>
    expect(etapas({ arquivos: av(true, false), formatacao: 'texto_corrido' })).toEqual([
      'TRN',
      'PR SIM',
      'TRD',
      'REV',
      'FIN',
    ]))
  it('simples sem arquivos: sem TRN, com preparação', () =>
    expect(etapas({ arquivos: [], formatacao: 'texto_corrido' })).toEqual(['PR SIM', 'TRD', 'REV', 'FIN']))
  it('simples com áudio/vídeo e legenda', () =>
    expect(etapas({ arquivos: av(true), legendagem: true })).toEqual(['TRN', 'TRD', 'REV', 'LEG', 'FIN']))
})

describe('cadeiasDosItens', () => {
  it('A, B "mesmo arquivo", C → 1, 1, 2', () => {
    expect(cadeiasDosItens([item(), item({ mesmoArquivoAnterior: true }), item()])).toEqual([1, 1, 2])
  })
  it('versão dupla fica na mesma cadeia', () => {
    expect(cadeiasDosItens([item({ duplaGrupo: 'g' }), item({ duplaGrupo: 'g' }), item({ duplaGrupo: 'h' })])).toEqual([
      1, 1, 2,
    ])
  })
  it('lista vazia', () => expect(cadeiasDosItens([])).toEqual([]))
})

describe('gerarEtapas', () => {
  const gerar = (itens: ItemParaEtapas[]) => gerarEtapas(itens, idiomas, tiposEtapa)

  it('lista de itens vazia → lista vazia', () => expect(gerar([])).toEqual([]))

  it('Revisão + Simples "mesmo arquivo" → REV ORG e cadeia única', () => {
    const r = gerar([item({ servico: 'revisao' }), item({ mesmoArquivoAnterior: true })])
    expect(siglas(r)).toEqual(['REV ORG', 'TRD', 'REV', 'FIN'])
    expect(r.map((e) => e.cadeia)).toEqual([1, 1, 1, 1])
    expect(r.map((e) => e.ordem)).toEqual([1, 2, 3, 4])
  })

  it('Revisão + Simples sem "mesmo arquivo" → REV, FIN e cadeia nova', () => {
    const r = gerar([item({ servico: 'revisao' }), item()])
    expect(siglas(r)).toEqual(['REV', 'FIN', 'TRD', 'REV', 'FIN'])
    expect(r.map((e) => e.cadeia)).toEqual([1, 1, 2, 2, 2])
  })

  it('Revisão + Revisão "mesmo arquivo" → sem REV ORG', () => {
    const r = gerar([item({ servico: 'revisao' }), item({ servico: 'revisao', mesmoArquivoAnterior: true })])
    expect(siglas(r)).toEqual(['REV', 'FIN', 'REV', 'FIN'])
  })

  it('juramentada EN → PT, ES: PR JUR uma vez, demais por destino', () => {
    const it1 = item({ servico: 'juramentada', destinos: [{ id: 'pt' }, { id: 'es' }] })
    const r = gerar([it1])
    expect(r.map((e) => [e.etapaCod, e.destinoId])).toEqual([
      ['PR JUR', null],
      ['TRD', 'pt'],
      ['REV', 'pt'],
      ['FIN', 'pt'],
      ['ASS', 'pt'],
      ['TRD', 'es'],
      ['REV', 'es'],
      ['FIN', 'es'],
      ['ASS', 'es'],
    ])
    expect(r.map((e) => e.ordem)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(r.every((e) => e.itemId === it1.id && e.cadeia === 1)).toBe(true)
  })

  it('vídeo com 2 destinos e legenda antes: TRN uma vez, LEG por destino', () => {
    const r = gerar([
      item({ servico: 'video', legendagem: true, legendaAntes: true, destinos: [{ id: 'pt' }, { id: 'es' }] }),
    ])
    expect(r.map((e) => [e.etapaCod, e.destinoId])).toEqual([
      ['TRN', null],
      ['LEG', 'pt'],
      ['TRD', 'pt'],
      ['REV', 'pt'],
      ['FIN', 'pt'],
      ['LEG', 'es'],
      ['TRD', 'es'],
      ['REV', 'es'],
      ['FIN', 'es'],
    ])
  })

  it('Revisão com 2 destinos (sem par): uma vez, destino = o primeiro', () => {
    const r = gerar([item({ servico: 'revisao', destinos: [{ id: 'pt' }, { id: 'es' }] })])
    expect(r.map((e) => [e.etapaCod, e.destinoId])).toEqual([
      ['REV', 'pt'],
      ['FIN', 'pt'],
    ])
  })

  it('um destino só: preparação sem destino, demais com o destino', () => {
    const r = gerar([item({ formatacao: 'texto_corrido' })])
    expect(r.map((e) => [e.etapaCod, e.destinoId])).toEqual([
      ['PR SIM', null],
      ['TRD', 'pt'],
      ['REV', 'pt'],
      ['FIN', 'pt'],
    ])
  })

  it('item sem destino: todas sem destino', () => {
    const r = gerar([item({ destinos: [], formatacao: 'texto_corrido' })])
    expect(r.every((e) => e.destinoId === null)).toBe(true)
    expect(siglas(r)).toEqual(['PR SIM', 'TRD', 'REV', 'FIN'])
  })

  it('versão dupla juramentada japonês → inglês: duas partes na mesma cadeia', () => {
    const r = gerar([
      item({
        servico: 'juramentada',
        idiomaOrigem: 'ja',
        destinos: [{ id: 'pt' }],
        duplaGrupo: 'd',
        arquivos: av(false),
      }),
      item({
        servico: 'juramentada',
        idiomaOrigem: 'pt',
        destinos: [{ id: 'en' }],
        duplaGrupo: 'd',
        mesmoArquivoAnterior: true,
      }),
    ])
    expect(siglas(r)).toEqual(['TRD', 'REV', 'FIN', 'ASS', 'PR JUR', 'TRD', 'REV', 'FIN', 'ASS'])
    expect(r.every((e) => e.cadeia === 1)).toBe(true)
  })

  it('A, B "mesmo arquivo", C → cadeias 1, 1, 2', () => {
    const itens = [item(), item({ mesmoArquivoAnterior: true }), item()]
    const r = gerar(itens)
    const cadeiaDe = (id: string) => [...new Set(r.filter((e) => e.itemId === id).map((e) => e.cadeia))]
    expect(itens.map((i) => cadeiaDe(i.id))).toEqual([[1], [1], [2]])
  })

  it('A, Interpretação, C → cadeias 1 e 3, ordem sem buraco', () => {
    const itens = [item(), item({ servico: 'interpretacao' }), item({ formatacao: 'diagramacao' })]
    const r = gerar(itens)
    expect(siglas(r)).toEqual(['TRD', 'REV', 'FIN', 'DGR', 'TRD', 'REV', 'FIN'])
    expect(r.map((e) => e.cadeia)).toEqual([1, 1, 1, 3, 3, 3, 3])
    expect(r.map((e) => e.ordem)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('ordem contínua no job inteiro com vários itens e destinos', () => {
    const r = gerar([
      item({ servico: 'juramentada', destinos: [{ id: 'pt' }, { id: 'es' }] }),
      item({ servico: 'revisao' }),
      item({ servico: 'certificada', formatacao: 'diagramacao' }),
    ])
    expect(r.map((e) => e.ordem)).toEqual(Array.from({ length: r.length }, (_, i) => i + 1))
    expect(r).toHaveLength(9 + 2 + 4)
  })

  it('certificada com 2 destinos: nenhuma FIN, CERT por destino', () => {
    const r = gerar([item({ servico: 'certificada', destinos: [{ id: 'pt' }, { id: 'es' }] })])
    expect(r.map((e) => [e.etapaCod, e.destinoId])).toEqual([
      ['TRD', 'pt'],
      ['REV', 'pt'],
      ['CERT', 'pt'],
      ['TRD', 'es'],
      ['REV', 'es'],
      ['CERT', 'es'],
    ])
  })

  it('job com item simples e item certificado: FIN só no simples', () => {
    const r = gerar([item(), item({ servico: 'certificada' })])
    expect(siglas(r)).toEqual(['TRD', 'REV', 'FIN', 'TRD', 'REV', 'CERT'])
  })

  it('versão dupla certificada: duas traduções sem FIN na mesma cadeia', () => {
    const r = gerar([
      item({ servico: 'certificada', duplaGrupo: 'd' }),
      item({ servico: 'certificada', duplaGrupo: 'd', idiomaOrigem: 'pt', destinos: [{ id: 'es' }] }),
    ])
    expect(siglas(r)).toEqual(['TRD', 'REV', 'CERT', 'TRD', 'REV', 'CERT'])
    expect(r.every((e) => e.cadeia === 1)).toBe(true)
  })

  it('idioma de origem fora da lista → erro', () => {
    expect(() => gerar([item({ idiomaOrigem: 'ko' })])).toThrow(/Idioma de origem "ko"/)
    expect(() => gerar([item({ servico: 'revisao', idiomaOrigem: 'ko' })])).toThrow(/Idioma de origem "ko"/)
  })

  it('tipos de etapa sem uma sigla gerada → erro', () => {
    const semCert = tiposEtapa.filter((t) => t.codigo !== 'CERT')
    expect(() => gerarEtapas([item({ servico: 'certificada' })], idiomas, semCert)).toThrow(/Tipo de etapa "CERT"/)
  })

  it('preparação vem da tabela de tipos de etapa', () => {
    const prSimNaoPrep = tiposEtapa.map((t) => (t.codigo === 'PR SIM' ? { ...t, preparacao: false } : t))
    const r = gerarEtapas(
      [item({ formatacao: 'texto_corrido', destinos: [{ id: 'pt' }, { id: 'es' }] })],
      idiomas,
      prSimNaoPrep,
    )
    expect(r.map((e) => [e.etapaCod, e.destinoId])).toEqual([
      ['PR SIM', 'pt'],
      ['TRD', 'pt'],
      ['REV', 'pt'],
      ['FIN', 'pt'],
      ['PR SIM', 'es'],
      ['TRD', 'es'],
      ['REV', 'es'],
      ['FIN', 'es'],
    ])
  })
})
