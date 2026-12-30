import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, itemDoDominio, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import { aplicarHeranca, type Servico } from './item'
import { ESPERA, etapasVisiveis, gruposVisiveisDoItem } from './revelacao'

const catalogo = catalogoDeTeste()
let seq = 0
const novoId = () => `id-${++seq}`

function bloco(servico: Servico, extra: Partial<ItemGravavel> = {}): ItemGravavel {
  return { ...novoItemGravavel(novoId(), servico, novoId()), ...extra }
}

function completo(servico: Servico = 'simples'): ItemGravavel {
  const b = bloco(servico)
  return definirNomesDosArquivos(
    {
      ...b,
      idiomaOrigem: 'pt',
      destinos: [{ ...b.destinos[0], idioma: 'en' }],
      palavras: 500,
      quantidadeArquivos: 1,
      formatacao: servico === 'simples' ? 'nao_aplicavel' : null,
      entrega: servico === 'juramentada' ? 'digital' : null,
    },
    ['carta.docx'],
    novoId,
  )
}

function estado(cliente: string, orc: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), ...orc },
    clienteTexto: cliente,
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  }
}

function etapas(e: EstadoDoFormulario, opcoes: { sugestaoManual?: boolean; mostrarTudo?: boolean } = {}) {
  return etapasVisiveis(e, aplicarHeranca(e.orc.itens.map(itemDoDominio)), catalogo, opcoes)
}

describe('etapas e frases de espera (R26)', () => {
  it('as seis frases, na ordem', () => {
    expect(etapas(estado('')).espera).toBe(ESPERA.cliente)
    expect(etapas(estado('')).servicos).toBe(false)
    expect(etapas(estado('Maria')).espera).toBe(ESPERA.pergunta)
    expect(etapas(estado('Maria', { mesmoServicoEPar: false })).espera).toBe(ESPERA.servico)
    const incompleto = etapas(estado('Maria', { mesmoServicoEPar: true, itens: [bloco('simples')] }))
    expect(incompleto).toMatchObject({ servicos: true, blocos: true, prazo: false, espera: ESPERA.completar })
    const semTipo = etapas(estado('Maria', { mesmoServicoEPar: true, itens: [completo()] }))
    expect(semTipo).toMatchObject({ prazo: true, valores: false, espera: ESPERA.tipoDePrazo })
    const semData = etapas(estado('Maria', { mesmoServicoEPar: true, itens: [completo()], prazoTipo: 'fatal' }))
    expect(semData.espera).toBe(ESPERA.prazo)
    const pronto = etapas(
      estado('Maria', { mesmoServicoEPar: true, itens: [completo()], prazoTipo: 'fatal', prazo: '2026-12-20' }),
    )
    expect(pronto).toMatchObject({ valores: true, espera: null })
  })

  it('frase com o destaque separado', () => {
    expect(`${ESPERA.cliente.antes}${ESPERA.cliente.destaque}${ESPERA.cliente.depois}`).toBe(
      'Escolha o cliente para continuar.',
    )
  })

  it('só Interpretação mostra os valores sem prazo', () => {
    const it = bloco('interpretacao', {
      idiomaOrigem: 'pt',
      destinos: [{ ...bloco('interpretacao').destinos[0], idioma: 'en' }],
      eventos: [{ id: novoId(), data: '2026-12-20', inicio: '09:00', fim: '12:00' }],
    })
    expect(etapas(estado('Maria', { itens: [it] }))).toMatchObject({ valores: true, espera: null })
  })

  it('prazo manual por fornecedor mostra os valores', () => {
    const e = estado('Maria', { itens: [completo()] })
    expect(etapas(e).valores).toBe(false)
    expect(etapas(e, { sugestaoManual: true }).valores).toBe(true)
  })

  it('com idioma externo, o tipo de prazo vem depois dos valores; sem, antes (T-135)', () => {
    const e = estado('Maria', { itens: [completo()] })
    expect(etapas(e).prazoDepoisDosValores).toBe(false)
    expect(etapas(e, { sugestaoManual: true })).toMatchObject({
      prazo: true,
      valores: true,
      prazoDepoisDosValores: true,
    })
  })

  it('a ordem também vale em só leitura e Interpretação não troca nada (T-135)', () => {
    expect(etapas(estado(''), { mostrarTudo: true, sugestaoManual: true }).prazoDepoisDosValores).toBe(true)
    expect(etapas(estado(''), { mostrarTudo: true }).prazoDepoisDosValores).toBe(false)
    const it = bloco('interpretacao', {
      idiomaOrigem: 'pt',
      destinos: [{ ...bloco('interpretacao').destinos[0], idioma: 'en' }],
      eventos: [{ id: novoId(), data: '2026-12-20', inicio: '09:00', fim: '12:00' }],
    })
    expect(etapas(estado('Maria', { itens: [it] })).prazoDepoisDosValores).toBe(false)
  })

  it('só leitura mostra tudo', () => {
    expect(etapas(estado(''), { mostrarTudo: true })).toMatchObject({ servicos: true, valores: true, espera: null })
  })
})

describe('grupos do bloco (R26)', () => {
  it('arquivos vazios escondem os idiomas', () => {
    const orc = { ...novoOrcamento(), itens: [bloco('simples')] }
    expect(gruposVisiveisDoItem(orc, 0, catalogo)).toEqual(['arquivos'])
  })

  it('opção espelhada esconde idiomas e palavras, menos quando tem "+ idioma" com dados próprios (T-196)', () => {
    const a = completo()
    const b = completo()
    const opcoes = { ...novoOrcamento(), comOpcoes: true, opcoesMesmosArquivos: true }
    expect(gruposVisiveisDoItem({ ...opcoes, itens: [a, b] }, 1, catalogo)).toEqual(['formatacao'])
    const outro = { ...completo(), idiomaOrigem: 'es', origemExtraDe: b.id, arquivos: [] }
    expect(gruposVisiveisDoItem({ ...opcoes, itens: [a, b, outro] }, 1, catalogo)).toEqual([
      'idiomas',
      'palavras',
      'formatacao',
    ])
  })

  it('para no primeiro obrigatório vazio, que aparece', () => {
    const it = definirNomesDosArquivos(bloco('simples', { idiomaOrigem: 'pt' }), ['a.docx'], novoId)
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [it] }, 0, catalogo)).toEqual(['arquivos', 'idiomas'])
    const comPar = { ...it, destinos: [{ ...it.destinos[0], idioma: 'en' }] }
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [comPar] }, 0, catalogo)).toEqual([
      'arquivos',
      'idiomas',
      'palavras',
    ])
  })

  it('bloco completo mostra todos os grupos do serviço', () => {
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [completo()] }, 0, catalogo)).toEqual([
      'arquivos',
      'idiomas',
      'palavras',
      'formatacao',
    ])
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [completo('juramentada')] }, 0, catalogo)).toEqual([
      'arquivos',
      'idiomas',
      'palavras',
      'entrega',
    ])
  })

  it('vídeo não exige arquivos', () => {
    const v = bloco('video', { idiomaOrigem: 'en', destinos: [{ ...bloco('video').destinos[0], idioma: 'pt' }] })
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [v] }, 0, catalogo)).toEqual([
      'arquivos',
      'idiomas',
      'video',
    ])
  })

  it('diagramação pede as páginas', () => {
    const it = { ...completo(), formatacao: 'diagramacao' as const }
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [it] }, 0, catalogo).at(-1)).toBe(
      'quantidadesDaFormatacao',
    )
  })

  it('apostilamento: só a quantidade de apostilas', () => {
    expect(gruposVisiveisDoItem({ ...novoOrcamento(), itens: [bloco('apostilamento')] }, 0, catalogo)).toEqual([
      'apostilas',
    ])
  })

  it('só leitura mostra todos', () => {
    expect(
      gruposVisiveisDoItem({ ...novoOrcamento(), itens: [bloco('simples')] }, 0, catalogo, { mostrarTudo: true }),
    ).toEqual(['arquivos', 'idiomas', 'palavras', 'formatacao', 'quantidadeArquivos'])
  })
})
