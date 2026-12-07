import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { type ContextoDoFormulario, type EstadoDoFormulario, normalizar } from './formulario'
import { type ArquivoGravavel, type ItemGravavel, novoItemGravavel, novoOrcamento } from './gravacao'
import type { Servico } from './item'
import { completarPelosArquivos, minutosDaDuracao, segundosDeAudioVideo } from './preenchimentoDosArquivos'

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

function bloco(servico: Servico, extra: Partial<ItemGravavel> = {}): ItemGravavel {
  return { ...novoItemGravavel('i1', servico, 'i1-d0'), ...extra }
}

describe('minutosDaDuracao e segundosDeAudioVideo', () => {
  it('arredonda em 2 casas, como o protótipo', () => {
    expect(minutosDaDuracao(150)).toBe(2.5)
    expect(minutosDaDuracao(125)).toBe(2.08)
    expect(minutosDaDuracao(0)).toBe(0)
  })

  it('soma só a duração de áudio e vídeo', () => {
    const it = bloco('simples', {
      arquivos: [
        arq('a.mp3', { duracaoSegundos: 150 }),
        arq('b.mp4', { duracaoSegundos: 90 }),
        arq('c.pdf', { duracaoSegundos: 999 }),
        arq('d.wav'),
      ],
    })
    expect(segundosDeAudioVideo(it)).toBe(240)
  })
})

describe('completarPelosArquivos: páginas da formatação (R13)', () => {
  const pdf = (paginas: number) => arq('a.pdf', { paginas })

  it('formatação trocada para Diagramação com 5 páginas nos arquivos preenche 5', () => {
    const antes = bloco('simples', { formatacao: 'texto_corrido', arquivos: [pdf(5)] })
    const depois = { ...antes, formatacao: 'diagramacao' as const }
    expect(completarPelosArquivos([depois], [antes])[0].paginas).toBe(5)
  })

  it('arquivos trocados com o campo vazio preenche, também com 0', () => {
    const antes = bloco('simples', { formatacao: 'editoracao', paginas: 0 })
    const depois = { ...antes, arquivos: [pdf(4), arq('b.jpg', { paginas: 1 })] }
    expect(completarPelosArquivos([depois], [antes])[0].paginas).toBe(5)
  })

  it('campo apagado à mão não volta', () => {
    const antes = bloco('simples', { formatacao: 'diagramacao', arquivos: [pdf(5)], paginas: 5 })
    const depois = { ...antes, paginas: null }
    expect(completarPelosArquivos([depois], [antes])[0].paginas).toBeNull()
  })

  it('não sobrescreve páginas já preenchidas nem mexe em formatação sem cobrança por página', () => {
    const antes = bloco('simples', { formatacao: 'texto_corrido', arquivos: [] })
    const cheio = { ...antes, formatacao: 'diagramacao' as const, arquivos: [pdf(5)], paginas: 9 }
    expect(completarPelosArquivos([cheio], [antes])[0].paginas).toBe(9)
    const texto = { ...antes, arquivos: [pdf(5)] }
    expect(completarPelosArquivos([texto], [antes])[0].paginas).toBeNull()
  })

  it('total zero não preenche; sem item anterior ou sem anteriores, nada muda', () => {
    const antes = bloco('simples', { formatacao: 'texto_corrido' })
    const depois = { ...antes, formatacao: 'diagramacao' as const, arquivos: [arq('a.pdf')] }
    expect(completarPelosArquivos([depois], [antes])[0].paginas).toBeNull()
    const com = { ...depois, arquivos: [pdf(3)] }
    expect(completarPelosArquivos([com], [])[0].paginas).toBeNull()
    expect(completarPelosArquivos([com], null)[0].paginas).toBeNull()
  })
})

describe('completarPelosArquivos: minutos a legendar (R18)', () => {
  const mp3 = (s: number, nome = 'a.mp3') => arq(nome, { duracaoSegundos: s })
  const base = () => bloco('simples', { arquivos: [mp3(150)], legenda: false })

  it('ao ligar "Com legendagem" com o campo vazio recebe a duração', () => {
    const antes = base()
    const depois = { ...antes, legenda: true }
    expect(completarPelosArquivos([depois], [antes])[0].minutosLegenda).toBe(2.5)
  })

  it('segundo arquivo de áudio: o valor que era igual à duração acompanha', () => {
    const antes = { ...base(), legenda: true, minutosLegenda: 2.5 }
    const depois = { ...antes, arquivos: [mp3(150), mp3(90, 'b.mp3')] }
    expect(completarPelosArquivos([depois], [antes])[0].minutosLegenda).toBe(4)
  })

  it('valor digitado diferente da duração não muda', () => {
    const antes = { ...base(), legenda: true, minutosLegenda: 10 }
    const depois = { ...antes, arquivos: [mp3(150), mp3(90, 'b.mp3')] }
    expect(completarPelosArquivos([depois], [antes])[0].minutosLegenda).toBe(10)
  })

  it('campo apagado à mão não volta sozinho', () => {
    const antes = { ...base(), legenda: true, minutosLegenda: 2.5 }
    const depois = { ...antes, minutosLegenda: null }
    expect(completarPelosArquivos([depois], [antes])[0].minutosLegenda).toBeNull()
  })

  it('duração zerada limpa o valor que era igual à antiga, mas não o digitado', () => {
    const antes = { ...base(), legenda: true, minutosLegenda: 2.5 }
    const semMidia = { ...antes, arquivos: [] }
    expect(completarPelosArquivos([semMidia], [antes])[0].minutosLegenda).toBeNull()
    const digitado = { ...antes, minutosLegenda: 7 }
    expect(completarPelosArquivos([{ ...digitado, arquivos: [] }], [digitado])[0].minutosLegenda).toBe(7)
  })

  it('125 s vira 2,08', () => {
    const antes = { ...base(), arquivos: [mp3(125)] }
    expect(completarPelosArquivos([{ ...antes, legenda: true }], [antes])[0].minutosLegenda).toBe(2.08)
  })

  it('Vídeo (Tradução) não usa este campo', () => {
    const antes = bloco('video', { arquivos: [mp3(150, 'a.mp4')] })
    const depois = { ...antes, legenda: true }
    expect(completarPelosArquivos([depois], [antes])[0].minutosLegenda).toBeNull()
  })
})

describe('normalizar completa pelos arquivos', () => {
  let contador = 0
  const ctx: ContextoDoFormulario = { catalogo: catalogoDeTeste(), novoId: () => `n-${++contador}` }
  const estado = (itens: ItemGravavel[]): EstadoDoFormulario => ({
    orc: { ...novoOrcamento(), mesmoServicoEPar: true, itens },
    clienteTexto: 'Acme',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  })

  it('Simples com um MP3 e legenda ligada: minutos vêm da duração; remover o arquivo desliga e limpa', () => {
    const antes = estado([bloco('simples', { arquivos: [arq('a.mp3', { duracaoSegundos: 150 })] })])
    const ligou = estado([{ ...antes.orc.itens[0], legenda: true }])
    const n1 = normalizar(ligou, ctx, antes).estado
    expect(n1.orc.itens[0].minutosLegenda).toBe(2.5)
    const sem = estado([{ ...n1.orc.itens[0], arquivos: [] }])
    const n2 = normalizar(sem, ctx, n1).estado
    expect(n2.orc.itens[0].legenda).toBe(false)
    expect(n2.orc.itens[0].minutosLegenda).toBeNull()
  })
})
