import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import {
  aguardandoDocumentoFinal,
  blocosDoResumo,
  faltaConferirJobCriado,
  type ItemDoResumo,
  mostraFaixaDoDocumentoFinal,
  podeConfirmarDocumentoFinal,
  prazoParaCliente,
} from './resumo'

const catalogo = catalogoDeTeste()
const nome = (c: string) => catalogo.get(c)?.nome ?? c

const arquivo = (nomeDoArquivo: string, paginas: number | null = null, selecaoPaginas = '') => ({
  nome: nomeDoArquivo,
  paginas,
  selecaoPaginas,
})

const item = (resto: Partial<ItemDoResumo> = {}): ItemDoResumo => ({
  id: 'i1',
  servico: 'simples',
  idiomaOrigem: 'en',
  dupla: null,
  palavras: 1000,
  paginas: null,
  formatacao: null,
  imagens: null,
  entrega: null,
  legenda: false,
  legendaTipo: null,
  destinos: [{ idioma: 'pt' }],
  arquivos: [arquivo('contrato.pdf', 3)],
  ...resto,
})

const um = (resto: Partial<ItemDoResumo> = {}) => blocosDoResumo([item(resto)], 21465, catalogo)[0]

describe('documento final do orçamento prévio', () => {
  const previa = { previa: true, recebidoNoJobEm: null, recebidoNoOrcamentoEm: null }
  const aberto = { liberado: false, cancelado: false }

  it('prévia sem nenhuma das datas aguarda o documento', () => {
    expect(aguardandoDocumentoFinal(previa)).toBe(true)
    expect(mostraFaixaDoDocumentoFinal({ ...previa, ...aberto })).toBe(true)
  })

  it('data no job ou no orçamento encerra a espera; sem prévia não há espera', () => {
    expect(aguardandoDocumentoFinal({ ...previa, recebidoNoJobEm: '2026-12-02T10:00:00Z' })).toBe(false)
    expect(aguardandoDocumentoFinal({ ...previa, recebidoNoOrcamentoEm: '2026-12-02T10:00:00Z' })).toBe(false)
    expect(aguardandoDocumentoFinal({ ...previa, previa: false })).toBe(false)
  })

  it('job liberado ou cancelado não mostra a faixa', () => {
    expect(mostraFaixaDoDocumentoFinal({ ...previa, ...aberto, liberado: true })).toBe(false)
    expect(mostraFaixaDoDocumentoFinal({ ...previa, ...aberto, cancelado: true })).toBe(false)
  })

  it('só coordenação e comercial confirmam', () => {
    expect(podeConfirmarDocumentoFinal('coordenacao')).toBe(true)
    expect(podeConfirmarDocumentoFinal('comercial')).toBe(true)
    expect(podeConfirmarDocumentoFinal('financeiro')).toBe(false)
    expect(podeConfirmarDocumentoFinal('executor')).toBe(false)
    expect(podeConfirmarDocumentoFinal(null)).toBe(false)
  })
})

describe('conferência "Job criado" pela metade', () => {
  const ok = { arquivosRenomeados: true, pastaTransferida: true, liberado: false, cancelado: false }

  it('cada confirmação falsa, sozinha, pede a conferência', () => {
    expect(faltaConferirJobCriado({ ...ok, arquivosRenomeados: false })).toBe(true)
    expect(faltaConferirJobCriado({ ...ok, pastaTransferida: false })).toBe(true)
    expect(faltaConferirJobCriado(ok)).toBe(false)
  })

  it('job cancelado ou liberado não pede', () => {
    const falta = { ...ok, arquivosRenomeados: false, pastaTransferida: false }
    expect(faltaConferirJobCriado({ ...falta, cancelado: true })).toBe(false)
    expect(faltaConferirJobCriado({ ...falta, liberado: true })).toBe(false)
  })
})

describe('prazo para o cliente', () => {
  it('só aparece quando existe e é diferente do prazo de entrega', () => {
    expect(prazoParaCliente('2026-12-10', '2026-12-10')).toBeNull()
    expect(prazoParaCliente('2026-12-10', '2026-12-11')).toBe('2026-12-11')
    expect(prazoParaCliente('2026-12-10', null)).toBeNull()
    expect(prazoParaCliente(null, '2026-12-11')).toBe('2026-12-11')
  })
})

describe('blocos do resumo', () => {
  it('um item não é numerado e mostra palavras, laudas, páginas e arquivo ORG', () => {
    expect(um()).toEqual({
      id: 'i1',
      titulo: 'Tradução Simples',
      idiomas: `${nome('en')} → ${nome('pt')}`,
      arquivos: 1,
      paginas: 3,
      palavras: 1000,
      laudas: 7.19,
      formatacao: '—',
      entrega: null,
      nomesOrg: ['ORG_01_21465_contrato.pdf'],
    })
  })

  it('dois itens são numerados e o mesmo arquivo mantém o número ORG, com contagem por item', () => {
    const blocos = blocosDoResumo(
      [
        item({ arquivos: [arquivo('a.pdf'), arquivo('b.pdf')] }),
        item({ id: 'i2', arquivos: [arquivo('b.pdf'), arquivo('c.pdf')] }),
        item({ id: 'i3', arquivos: [arquivo('a.pdf')] }),
      ],
      21465,
      catalogo,
    )
    expect(blocos.map((b) => b.titulo.slice(0, 3))).toEqual(['1. ', '2. ', '3. '])
    expect(blocos.map((b) => b.arquivos)).toEqual([2, 2, 1])
    expect(blocos[1].nomesOrg).toEqual(['ORG_02_21465_b.pdf', 'ORG_03_21465_c.pdf'])
    expect(blocos[2].nomesOrg).toEqual(['ORG_01_21465_a.pdf'])
  })

  it('revisão e transcrição mostram só a origem', () => {
    expect(um({ servico: 'revisao' }).idiomas).toBe(nome('en'))
    expect(um({ servico: 'transcricao' }).idiomas).toBe(nome('en'))
  })

  it('vários destinos vêm separados por vírgula', () => {
    expect(um({ idiomaOrigem: 'pt', destinos: [{ idioma: 'en' }, { idioma: 'ja' }] }).idiomas).toBe(
      `${nome('pt')} → ${nome('en')}, ${nome('pt')} → ${nome('ja')}`,
    )
  })

  it('versão dupla usa os rótulos das etapas', () => {
    const blocos = blocosDoResumo(
      [
        item({ dupla: { grupo: 'g', etapa: 1 } }),
        item({ id: 'i2', idiomaOrigem: 'pt', destinos: [{ idioma: 'ja' }], dupla: { grupo: 'g', etapa: 2 } }),
      ],
      1,
      catalogo,
    )
    expect(blocos[0].titulo).toMatch(/^1\. Etapa 1 · .*\(intermediária\)$/)
    expect(blocos[1].titulo).toMatch(/^2\. Etapa 2 · /)
  })

  it('as páginas do item valem; vazio ou zero soma as páginas usadas dos arquivos', () => {
    const arquivos = [arquivo('a.pdf', 10, '1-3'), arquivo('b.pdf', 5)]
    expect(um({ paginas: 20, arquivos }).paginas).toBe(20)
    expect(um({ paginas: null, arquivos }).paginas).toBe(8)
    expect(um({ paginas: 0, arquivos }).paginas).toBe(8)
    expect(um({ arquivos: [arquivo('a.docx')] }).paginas).toBeNull()
  })

  it('sem palavras ou com zero não há palavras nem laudas', () => {
    for (const palavras of [null, 0]) {
      expect(um({ palavras })).toMatchObject({ palavras: null, laudas: null })
    }
  })

  it('formatação de imagens conta as imagens', () => {
    expect(um({ formatacao: 'imagens_diagramadas', imagens: 1 }).formatacao).toBe('Imagens diagramadas · 1 imagem')
    expect(um({ formatacao: 'imagens_texto_corrido', imagens: 2 }).formatacao).toBe(
      'Imagens em texto corrido · 2 imagens',
    )
    expect(um({ formatacao: 'diagramacao', imagens: 2 }).formatacao).toBe('Diagramação')
    expect(um({ formatacao: 'nao_aplicavel' }).formatacao).toBe('—')
  })

  it('entrega: juramentada digital ou física e legendagem', () => {
    expect(um({ servico: 'juramentada', entrega: 'digital' }).entrega).toBe('Digital')
    expect(um({ servico: 'juramentada', entrega: 'fisico' }).entrega).toBe('Físico')
    expect(um({ servico: 'video', legenda: true, legendaTipo: 'srt' }).entrega).toBe('com legendagem (SRT)')
    expect(um({ legenda: true, legendaTipo: 'queimada' }).entrega).toBe('com legendagem (queimada)')
    expect(um({ legenda: true }).entrega).toBe('com legendagem')
    expect(um({ entrega: 'digital' }).entrega).toBeNull()
  })

  it('sem arquivos não há contagem nem nomes', () => {
    expect(um({ arquivos: [] })).toMatchObject({ arquivos: null, paginas: null, nomesOrg: [] })
  })
})
