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

const CLIENTE: NonNullable<ContextoDoCalculo['cliente']> = {
  nome: 'Maria',
  tipo: 'pf',
  moeda: 'BRL',
  valorMinimo: null,
  solicitantes: [{ id: 's1', nome: 'Ana', email: '' }],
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
  cliente: CLIENTE,
  temJob: false,
}

function gerar(e: EstadoDoFormulario, chave: string | null = '11999990000', tipo: 'pf' | 'pj' = 'pf') {
  return emailDoFormulario({
    estado: e,
    calculo: calcularOrcamento(e, { ...contexto, cliente: { ...CLIENTE, tipo } }),
    catalogo: contexto.catalogo,
    parametrosPrazo: PARAMETROS_DE_PRAZO,
    calendario: CALENDARIO,
    condicoes: [
      { codigo: 'avista', nome: 'À vista', modo: 'antecipado' },
      { codigo: 'd30', nome: '30 dias após a entrega do serviço', modo: 'nota' },
      { codigo: 'outro', nome: 'Outro prazo', modo: 'nota' },
    ],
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

  it('empresa: a chave Pix entra à vista e não entra a prazo (T-197)', () => {
    const daEmpresa = (condicaoPagamento: string) =>
      gerar(estado([simples(1000)], { condicaoPagamento, solicitanteId: 's1' }), undefined, 'pj')
    const aVista = daEmpresa('avista')
    const aPrazo = daEmpresa('d30')
    if (!aVista.ok || !aPrazo.ok) throw new Error('o e-mail devia sair')
    expect(aVista.texto).toContain('Chave pix: 11999990000')
    expect(aPrazo.texto).not.toContain('Chave pix')
    expect(aPrazo.avisos).toEqual([])
  })

  it('empresa em "Outro prazo" com "data prevista" no texto: sem Pix e sem pedir o comprovante (T-197)', () => {
    const condicaoTexto = '45 dias após a data prevista de entrega'
    const r = gerar(
      estado([simples(1000)], { condicaoPagamento: 'outro', condicaoTexto, solicitanteId: 's1' }),
      undefined,
      'pj',
    )
    if (!r.ok) throw new Error(r.motivo)
    expect(r.texto).not.toContain('Chave pix')
    expect(r.texto).not.toContain('comprovante')
    expect(r.texto).toContain('Aguardo sua aprovação')
  })

  it('sem valor: bloqueia com a frase em português', () => {
    const r = gerar(estado([simples(null)]))
    expect(r).toEqual({ ok: false, motivo: MOTIVO_SEM_VALOR })
  })

  it('opção com duas etapas ou dois idiomas: um valor só, a soma, com o número da opção (T-196)', () => {
    const a = simples(6000)
    const etapa1 = { ...a, dupla: { grupo: 'g', etapa: 1 as const } }
    const etapa2 = {
      ...simples(4000),
      idiomaOrigem: 'pt',
      destinos: simples(4000).destinos.map((d) => ({ ...d, idioma: 'es' })),
      dupla: { grupo: 'g', etapa: 2 as const },
    }
    const outroIdioma = { ...simples(4000), idiomaOrigem: 'es', origemExtraDe: a.id }
    for (const itens of [
      [etapa1, etapa2, simples(9000)],
      [a, outroIdioma, simples(9000)],
    ]) {
      const r = gerar(estado(itens, { comOpcoes: true }))
      if (!r.ok) throw new Error(r.motivo)
      expect(r.texto).toContain('Opção 1')
      expect(r.texto).toContain('Opção 2')
      expect(r.texto).not.toContain('Opção 3')
      expect(r.texto).toMatch(/1\.000,00/)
      expect(r.texto).toMatch(/900,00/)
      expect(r.texto).not.toMatch(/600,00|[^.\d]400,00/)
    }
  })

  it('formato antigo: não monta o texto (T-196)', () => {
    const r = gerar(estado([simples(600), simples(900)], { comOpcoes: true, opcoesPorServico: true }))
    expect(!r.ok && r.motivo).toContain('conferir o valor e salvar de novo')
  })

  it('incompleto (sem consultor): bloqueia', () => {
    const r = gerar(estado([simples(1000)], { consultorId: null }))
    expect(r.ok).toBe(false)
  })
})
