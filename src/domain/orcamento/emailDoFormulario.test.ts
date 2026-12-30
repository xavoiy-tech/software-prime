import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { criarCalendario } from '../diasUteis'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { AVISO_DO_EMAIL, emailDoFormulario, MOTIVO_SEM_VALOR } from './emailDoFormulario'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'

const CALENDARIO = criarCalendario()

let seq = 0
const novoId = () => `id-${++seq}`

function simples(preco: number | null): ItemGravavel {
  const base = novoItemGravavel(novoId(), 'simples', novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: 'en',
    destinos: [{ ...base.destinos[0], idioma: 'pt', preco }],
    palavras: 1000,
    quantidadeArquivos: 1,
    formatacao: 'nao_aplicavel',
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function estado(itens: ItemGravavel[], resto: Partial<OrcamentoGravavel> = {}): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      numero: 321,
      clienteId: 'c1',
      consultorId: 'p1',
      prazoTipo: 'ideal',
      prazoDias: 2,
      prazo: '2026-12-20',
      prazoCliente: '2026-12-21',
      condicaoPagamento: 'avista',
      itens,
      ...resto,
    },
    clienteTexto: 'Maria',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: 'c1',
  }
}

const contexto: ContextoDoCalculo = {
  catalogo: catalogoDeTeste(),
  parametros: {
    padraoApostila: 4500,
    padraoReconhecimento: 1200,
    acrescimoCartorioPct: 0,
    acrescimoCotacaoPct: 3000,
    taxasArquivo: [],
  },
  cliente: { nome: 'Maria', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
  temJob: false,
}

function gerar(e: EstadoDoFormulario, chave: string | null = '11999990000') {
  return emailDoFormulario({
    estado: e,
    calculo: calcularOrcamento(e, contexto),
    catalogo: contexto.catalogo,
    parametrosPrazo: PARAMETROS_DE_PRAZO,
    calendario: CALENDARIO,
    condicoes: [{ codigo: 'avista', nome: 'À vista', modo: 'antecipado' }],
    pix: { chave, tipo: 'telefone' },
  })
}

describe('e-mail a partir do formulário', () => {
  it('orçamento completo: gera o texto com número, valor e Pix (pessoa física)', () => {
    const r = gerar(estado([simples(1000)]))
    expect(r).toMatchObject({ ok: true })
    if (!r.ok) return
    expect(r.texto).toContain('Segue o orçamento nº 321')
    expect(r.texto).toContain('contrato.docx')
    expect(r.texto).toContain('Chave pix: 11999990000')
    expect(r.texto).toContain('comprovante de pagamento')
    expect(r.texto.endsWith('Atenciosamente,')).toBe(true)
    expect(r.avisos).toEqual([])
  })

  it('sem chave Pix: gera sem a linha e avisa', () => {
    const r = gerar(estado([simples(1000)]), null)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.texto).not.toContain('Chave pix')
    expect(r.avisos.map((a) => AVISO_DO_EMAIL[a])).toEqual([
      'A chave Pix da empresa não está cadastrada: o e-mail saiu sem a linha do Pix.',
    ])
  })

  it('sem valor: bloqueia com a frase em português', () => {
    const r = gerar(estado([simples(null)]))
    expect(r).toEqual({ ok: false, motivo: MOTIVO_SEM_VALOR })
  })

  it('opção pela metade: não monta o texto, com ou sem "+ idioma" (T-196)', () => {
    const a = simples(600)
    const etapa1 = { ...a, dupla: { grupo: 'g', etapa: 1 as const } }
    const etapa2 = { ...simples(400), dupla: { grupo: 'g', etapa: 2 as const } }
    const outroIdioma = { ...simples(400), idiomaOrigem: 'es', origemExtraDe: a.id }
    for (const itens of [
      [etapa1, etapa2, simples(900)],
      [a, outroIdioma, simples(900)],
    ]) {
      const r = gerar(estado(itens, { comOpcoes: true }))
      expect(!r.ok && r.motivo).toContain('o cliente receberia o valor de só uma parte')
      expect(gerar(estado(itens)).ok).toBe(true)
    }
  })

  it('incompleto (sem consultor): bloqueia', () => {
    const r = gerar(estado([simples(1000)], { consultorId: null }))
    expect(r.ok).toBe(false)
  })
})
