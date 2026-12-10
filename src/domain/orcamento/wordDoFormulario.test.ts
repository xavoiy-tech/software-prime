import { describe, expect, it } from 'vitest'
import { catalogoDeTeste } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { CNPJ_FICTICIO } from '@/testes/word'
import { criarCalendario } from '../diasUteis'
import { type ContextoDoCalculo, calcularOrcamento } from './calculo'
import { definirNomesDosArquivos, type EstadoDoFormulario } from './formulario'
import { type ItemGravavel, novoItemGravavel, novoOrcamento, type OrcamentoGravavel } from './gravacao'
import {
  type CadastrosDoWord,
  type FormatoDoDocumento,
  MOTIVO_SEM_NUMERO,
  modeloDoFormulario,
  wordDoFormulario,
} from './wordDoFormulario'

const CALENDARIO = criarCalendario()

let seq = 0
const novoId = () => `id-${++seq}`

function simples(): ItemGravavel {
  const base = novoItemGravavel(novoId(), 'simples', novoId())
  const it: ItemGravavel = {
    ...base,
    idiomaOrigem: 'en',
    destinos: [{ ...base.destinos[0], idioma: 'pt', preco: 1000 }],
    palavras: 1000,
    quantidadeArquivos: 1,
    formatacao: 'nao_aplicavel',
  }
  return definirNomesDosArquivos(it, ['contrato.docx'], novoId)
}

function estado(
  resto: Partial<OrcamentoGravavel> = {},
  clienteTexto = 'Empresa Fictícia / Filial',
): EstadoDoFormulario {
  return {
    orc: {
      ...novoOrcamento(),
      numero: 34398,
      clienteId: 'c1',
      consultorId: 'p1',
      solicitanteNome: 'Carla Dias',
      recebidoEm: '2026-12-03',
      prazoTipo: 'ideal',
      prazoDias: 2,
      prazo: '2026-12-20',
      prazoCliente: '2026-12-21',
      condicaoPagamento: 'nota',
      condicaoDias: null,
      documentoFiscal: 'invoice',
      formaPagamento: 'boleto',
      itens: [simples()],
      ...resto,
    },
    clienteTexto,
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
  cliente: { nome: 'Empresa Fictícia / Filial', tipo: 'pj', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
  temJob: false,
}

const CADASTROS: CadastrosDoWord = {
  condicoes: [{ codigo: 'nota', nome: 'Na emissão da nota', modo: 'nota', dias: null, foraOMes: false }],
  formas: [{ codigo: 'boleto', nome: 'Boleto bancário' }],
  pessoas: [
    { id: 'p1', nome: 'Bruno', nomeAssinatura: 'Bruno Lima' },
    { id: 'p2', nome: 'Ana', nomeAssinatura: null },
  ],
  assinaturas: [
    { pessoaId: 'p2', cargo: 'Coordenadora', modeloWord: 'coordenacao', imagemAssinaturaPath: 'assinaturas/p2/a.png' },
  ],
  pix: { chave: CNPJ_FICTICIO, tipo: 'cnpj' },
  pixDosConsultores: [],
  hoje: '2026-12-07',
}

// Chaves inventadas (T-121): nunca a chave de verdade.
const CPF_FICTICIO = '52998224725'
const contextoPf: ContextoDoCalculo = {
  ...contexto,
  cliente: { nome: 'Empresa Fictícia / Filial', tipo: 'pf', moeda: 'BRL', valorMinimo: null, solicitantes: [] },
}
const comPixDosConsultores = (...pix: CadastrosDoWord['pixDosConsultores'][number][]): CadastrosDoWord => ({
  ...CADASTROS,
  pixDosConsultores: pix,
})

const gerar = (
  e: EstadoDoFormulario,
  cadastros = CADASTROS,
  formato: FormatoDoDocumento = 'docx',
  ctx: ContextoDoCalculo = contexto,
) =>
  wordDoFormulario(
    {
      estado: e,
      calculo: calcularOrcamento(e, ctx),
      catalogo: ctx.catalogo,
      parametrosPrazo: PARAMETROS_DE_PRAZO,
      calendario: CALENDARIO,
      cadastros,
    },
    formato,
  )

describe('Word a partir do formulário', () => {
  it('consultor sem linha de assinatura: modelo padrão, nome de assinatura, aviso de cargo', () => {
    const r = gerar(estado())
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.pedido.modelo).toBe('padrao')
    expect(r.pedido.nomeArquivo).toBe('34398 - Empresa Fictícia Filial.docx')
    expect(r.pedido.imagemPath).toBeNull()
    const c = r.pedido.conteudo
    expect(c.numero).toBe('34398')
    expect(c.data.extenso).toBe('7 de dezembro de 2026')
    expect(c.cliente).toMatchObject({ solicitante: 'Carla Dias', empresa: 'Empresa Fictícia / Filial' })
    expect(c.condicao).toBe('Na emissão da nota · emissão de invoice')
    expect(c.pagamento).toEqual({ rotulo: 'Forma de pagamento:', valor: 'Boleto bancário' })
    expect(c.assinatura).toEqual({ nome: 'Bruno Lima', cargo: null, temImagem: false })
    expect(c.avisos).toEqual(['cargo_nao_configurado'])
  })

  it('consultor com o modelo da coordenação: modelo, cargo e imagem da configuração', () => {
    const e = estado({ consultorId: 'p2' })
    expect(modeloDoFormulario({ estado: e, cadastros: CADASTROS })).toBe('coordenacao')
    const r = gerar(e)
    expect(r.ok && r.pedido).toMatchObject({
      modelo: 'coordenacao',
      imagemPath: 'assinaturas/p2/a.png',
      conteudo: { assinatura: { nome: 'Ana', cargo: 'Coordenadora', temImagem: true }, avisos: [] },
    })
  })

  it('a data é a do dia da geração, não a do recebimento, nos dois modelos (T-121)', () => {
    const cadastros = { ...CADASTROS, hoje: '2027-03-05' }
    for (const consultorId of ['p1', 'p2']) {
      const r = gerar(estado({ consultorId, recebidoEm: '2027-03-01' }), cadastros)
      expect(r.ok && r.pedido.conteudo.data).toEqual({ extenso: '5 de março de 2027', iso: '2027-03-05' })
      expect(r.ok && r.pedido.conteudo.prazo).toBe('2-3 dias úteis após a aprovação')
    }
  })

  it('valor por arquivo: os valores calculados pelo formulário; sem palavras, o valor do serviço (T-121)', () => {
    const doisArquivos = definirNomesDosArquivos(simples(), ['contrato.docx', 'anexo.docx'], novoId)
    const item: ItemGravavel = {
      ...doisArquivos,
      quantidadeArquivos: 2,
      arquivos: doisArquivos.arquivos.map((a, k) => ({ ...a, palavras: k === 0 ? 400 : 600 })),
    }
    const r = gerar(estado({ valorPorArquivo: true, itens: [item] }))
    expect(r.ok && r.pedido.conteudo.servicos[0]).toMatchObject({
      arquivos: ['contrato.docx: R$ 40,00', 'anexo.docx: R$ 60,00'],
      valorDoServico: null,
    })
    expect(r.ok && r.pedido.conteudo.valores[0].valor).toBe('R$ 100,00')

    const semPalavras = gerar(estado({ valorPorArquivo: true }))
    expect(semPalavras.ok && semPalavras.pedido.conteudo.servicos[0]).toMatchObject({
      arquivos: ['contrato.docx'],
      valorDoServico: 'R$ 100,00',
    })
  })

  describe('Pix por consultor (T-121, R4)', () => {
    const pagamentoDe = (consultorId: string, cadastros: CadastrosDoWord, ctx = contextoPf) => {
      const r = gerar(estado({ consultorId }), cadastros, 'docx', ctx)
      if (!r.ok) throw new Error(`Word não montado: ${r.motivo}`)
      return { pagamento: r.pedido.conteudo.pagamento, avisos: r.pedido.conteudo.avisos }
    }

    it('pessoa física: o consultor do orçamento com chave própria mostra a dele, nos dois modelos', () => {
      const cadastros = comPixDosConsultores(
        { pessoaId: 'p1', chave: CPF_FICTICIO, tipo: 'cpf' },
        { pessoaId: 'p2', chave: 'ana@exemplo.invalid', tipo: 'email' },
      )
      expect(pagamentoDe('p1', cadastros).pagamento).toEqual({ rotulo: 'Chave pix:', valor: CPF_FICTICIO })
      expect(pagamentoDe('p2', cadastros).pagamento).toEqual({ rotulo: 'Chave pix:', valor: 'ana@exemplo.invalid' })
    })

    it('vale o consultor do orçamento, e não outro consultor que tenha chave', () => {
      const cadastros = comPixDosConsultores({ pessoaId: 'p2', chave: 'ana@exemplo.invalid', tipo: 'email' })
      // p1 (sem chave própria) usa a da empresa mesmo existindo a de p2.
      expect(pagamentoDe('p1', cadastros).pagamento).toEqual({
        rotulo: 'Chave pix (CNPJ):',
        valor: '11.222.333/0001-81',
      })
    })

    it('chave própria em branco ou só espaços: vale a da empresa', () => {
      for (const chave of [null, '', '   ']) {
        const cadastros = comPixDosConsultores({ pessoaId: 'p1', chave, tipo: null })
        expect(pagamentoDe('p1', cadastros).pagamento).toEqual({
          rotulo: 'Chave pix (CNPJ):',
          valor: '11.222.333/0001-81',
        })
      }
    })

    it('CNPJ próprio sai formatado, com o rótulo do CNPJ; celular e aleatória como digitados', () => {
      const cnpj = comPixDosConsultores({ pessoaId: 'p1', chave: '45723174000110', tipo: 'cnpj' })
      expect(pagamentoDe('p1', cnpj).pagamento).toEqual({ rotulo: 'Chave pix (CNPJ):', valor: '45.723.174/0001-10' })
      const cel = comPixDosConsultores({ pessoaId: 'p1', chave: '(21) 99999-0000', tipo: 'telefone' })
      expect(pagamentoDe('p1', cel).pagamento).toEqual({ rotulo: 'Chave pix:', valor: '(21) 99999-0000' })
      const aleatoria = comPixDosConsultores({
        pessoaId: 'p1',
        chave: '00000000-0000-4000-8000-000000000321',
        tipo: 'aleatoria',
      })
      expect(pagamentoDe('p1', aleatoria).pagamento).toEqual({
        rotulo: 'Chave pix:',
        valor: '00000000-0000-4000-8000-000000000321',
      })
    })

    it('sem a chave do consultor e sem a da empresa: sem linha e com o aviso', () => {
      const semEmpresa = { ...CADASTROS, pix: { chave: null, tipo: null } }
      expect(pagamentoDe('p1', semEmpresa)).toEqual({
        pagamento: null,
        avisos: ['pix_nao_configurado', 'cargo_nao_configurado'],
      })
      // Com a chave só do consultor, sai a dele.
      const soConsultor = {
        ...semEmpresa,
        pixDosConsultores: [{ pessoaId: 'p1', chave: CPF_FICTICIO, tipo: 'cpf' as const }],
      }
      expect(pagamentoDe('p1', soConsultor).pagamento).toEqual({ rotulo: 'Chave pix:', valor: CPF_FICTICIO })
    })

    it('pessoa jurídica: a chave do consultor não aparece (nos dois modelos); segue a forma de pagamento', () => {
      const cadastros = comPixDosConsultores(
        { pessoaId: 'p1', chave: CPF_FICTICIO, tipo: 'cpf' },
        { pessoaId: 'p2', chave: 'ana@exemplo.invalid', tipo: 'email' },
      )
      expect(pagamentoDe('p1', cadastros, contexto).pagamento).toEqual({
        rotulo: 'Forma de pagamento:',
        valor: 'Boleto bancário',
      })
      expect(pagamentoDe('p2', cadastros, contexto).pagamento).toBeNull()
    })
  })

  it('sem data de recebimento: a data do dia; sem número: não gera', () => {
    const r = gerar(estado({ recebidoEm: null }))
    expect(r.ok && r.pedido.conteudo.data.iso).toBe('2026-12-07')
    expect(gerar(estado({ numero: null }))).toEqual({ ok: false, motivo: MOTIVO_SEM_NUMERO })
  })

  it('PDF (T-67, R2 e R5): o mesmo conteúdo do Word, arquivo .pdf e mensagens que falam do PDF', () => {
    const word = gerar(estado())
    const pdf = gerar(estado(), CADASTROS, 'pdf')
    expect(pdf.ok && pdf.pedido.nomeArquivo).toBe('34398 - Empresa Fictícia Filial.pdf')
    expect(pdf.ok && pdf.pedido.conteudo).toEqual(word.ok && word.pedido.conteudo)
    expect(gerar(estado({ numero: null }), CADASTROS, 'pdf')).toEqual({
      ok: false,
      motivo: 'Reserve o número do orçamento para gerar o PDF.',
    })
  })

  it('número legado no nome do arquivo e no documento', () => {
    const r = gerar(estado({ numero: null, numeroLegado: 'U1234' }))
    expect(r.ok && r.pedido.nomeArquivo).toBe('U1234 - Empresa Fictícia Filial.docx')
    expect(r.ok && r.pedido.conteudo.numero).toBe('U1234')
  })

  it('orçamento antigo sem os dias gravados: o mesmo prazo da tela, em dias úteis, sem contar Tiradentes', () => {
    // Recebido na segunda 19/04/2027, prazo do cliente na sexta 23/04 (21/04 é feriado nacional): 3 dias úteis.
    const antigo = {
      prazoTipo: 'fatal' as const,
      prazoDias: null,
      recebidoEm: '2027-04-19',
      prazoCliente: '2027-04-23',
    }
    const r = gerar(estado(antigo))
    expect(r.ok && r.pedido.conteudo.prazo).toBe('3 dias úteis após a aprovação')
    const ideal = gerar(estado({ ...antigo, prazoTipo: 'ideal' }))
    expect(ideal.ok && ideal.pedido.conteudo.prazo).toBe('3 dias úteis após a aprovação')
  })

  it('orçamento novo, com os dias gravados: não usa a contagem do antigo', () => {
    const r = gerar(estado({ prazoTipo: 'fatal', prazoDias: 5, recebidoEm: '2027-04-19', prazoCliente: '2027-04-23' }))
    expect(r.ok && r.pedido.conteudo.prazo).toBe('5 dias úteis após a aprovação')
  })
})
