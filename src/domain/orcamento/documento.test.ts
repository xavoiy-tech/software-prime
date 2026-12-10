import { describe, expect, it } from 'vitest'
import type { CondicaoPagamento } from '../clientes'
import {
  assinaturaDoConsultor,
  dataPorExtenso,
  duracaoEmHoras,
  modeloDoConsultor,
  nomeDoArquivoDoOrcamento,
  pixDoDocumento,
  textoCondicaoDoOrcamento,
} from './documento'
import { linhaDoPix } from './emailOrcamento'

describe('pixDoDocumento (T-121, R4)', () => {
  // Chaves inventadas.
  const empresa = { chave: '11222333000181', tipo: 'cnpj' as const }
  const consultor = { chave: 'ana@exemplo.invalid', tipo: 'email' as const }

  it('o consultor com chave própria usa a dele', () => {
    expect(pixDoDocumento(consultor, empresa)).toBe(consultor)
  })

  it('sem linha do consultor, chave vazia ou só espaços: vale a da empresa', () => {
    expect(pixDoDocumento(null, empresa)).toBe(empresa)
    expect(pixDoDocumento({ chave: null, tipo: null }, empresa)).toBe(empresa)
    expect(pixDoDocumento({ chave: '   ', tipo: 'email' }, empresa)).toBe(empresa)
  })

  it('sem nenhuma das duas: devolve a vazia da empresa e a linha do Pix avisa', () => {
    const vazia = { chave: null, tipo: null }
    const r = pixDoDocumento({ chave: '', tipo: null }, vazia)
    expect(r).toBe(vazia)
    expect(linhaDoPix(r, true)).toEqual({ linha: null, aviso: 'pix_nao_configurado' })
  })

  it('rótulo: CNPJ com o rótulo do CNPJ e a máscara; os demais como digitados; pessoa jurídica sem linha', () => {
    expect(linhaDoPix(pixDoDocumento(null, empresa), true).linha).toBe('Chave pix (CNPJ): 11.222.333/0001-81')
    expect(linhaDoPix(pixDoDocumento({ chave: '52998224725', tipo: 'cpf' }, empresa), true).linha).toBe(
      'Chave pix: 52998224725',
    )
    expect(linhaDoPix(pixDoDocumento(consultor, empresa), true).linha).toBe('Chave pix: ana@exemplo.invalid')
    expect(linhaDoPix(pixDoDocumento(consultor, empresa), false)).toEqual({ linha: null, aviso: null })
  })
})

describe('nomeDoArquivoDoOrcamento (R15)', () => {
  it('número - cliente.docx', () => {
    expect(nomeDoArquivoDoOrcamento('34398', 'Empresa Fictícia Ltda', 'docx')).toBe(
      '34398 - Empresa Fictícia Ltda.docx',
    )
  })

  it('sem cliente: só o número, sem " - " sobrando', () => {
    expect(nomeDoArquivoDoOrcamento('34398', null, 'docx')).toBe('34398.docx')
    expect(nomeDoArquivoDoOrcamento('34398', '   ', 'pdf')).toBe('34398.pdf')
  })

  it('troca \\ / : * ? " < > | por espaço e junta os espaços', () => {
    expect(nomeDoArquivoDoOrcamento('34398', 'A/B\\C:D*E?F"G<H>I|J', 'docx')).toBe('34398 - A B C D E F G H I J.docx')
    expect(nomeDoArquivoDoOrcamento('34398', 'Ana   e  Bia / Ltda', 'docx')).toBe('34398 - Ana e Bia Ltda.docx')
  })

  it('número legado', () => {
    expect(nomeDoArquivoDoOrcamento('U1234', 'Cliente', 'docx')).toBe('U1234 - Cliente.docx')
  })
})

describe('dataPorExtenso (R6)', () => {
  it('dia sem zero e mês minúsculo', () => {
    expect(dataPorExtenso('2027-03-01')).toBe('1 de março de 2027')
    expect(dataPorExtenso('2026-12-05')).toBe('5 de dezembro de 2026')
    expect(dataPorExtenso('2028-02-29')).toBe('29 de fevereiro de 2028')
  })

  it('data inválida lança erro', () => {
    expect(() => dataPorExtenso('2026-13-01')).toThrow()
    expect(() => dataPorExtenso('ontem')).toThrow()
  })
})

describe('duracaoEmHoras (hm)', () => {
  it.each([
    [45, '0h45'],
    [60, '1h'],
    [80, '1h20'],
    [0, '0h'],
    [125, '2h05'],
  ])('%i min = %s', (min, texto) => {
    expect(duracaoEmHoras(min)).toBe(texto)
  })
})

const CONDICOES: CondicaoPagamento[] = [
  { codigo: 'nota_15', nome: '15 dias após a emissão da nota fiscal', modo: 'nota', dias: 15, foraOMes: false },
  { codigo: 'mensal', nome: 'Faturamento mensal', modo: 'mensal', dias: null, foraOMes: false },
  { codigo: 'antecipado', nome: 'À vista', modo: 'antecipado', dias: null, foraOMes: false },
  { codigo: 'outro', nome: 'Outro prazo', modo: 'nota', dias: null, foraOMes: false },
]

describe('textoCondicaoDoOrcamento (R11)', () => {
  const cond = (codigo: string, dias: number | null = null, texto: string | null = null) => ({ codigo, dias, texto })

  it('com nota fiscal: só a condição', () => {
    expect(textoCondicaoDoOrcamento(cond('nota_15'), CONDICOES, 'nf')).toBe('15 dias após a emissão da nota fiscal')
  })

  it('invoice e sem nota acrescentam o documento', () => {
    expect(textoCondicaoDoOrcamento(cond('antecipado'), CONDICOES, 'invoice')).toBe('À vista · emissão de invoice')
    expect(textoCondicaoDoOrcamento(cond('antecipado'), CONDICOES, 'sem')).toBe('À vista · sem emissão de nota fiscal')
  })

  it('"Outro prazo" usa o texto; faturamento mensal mostra os dias', () => {
    expect(textoCondicaoDoOrcamento(cond('outro', 45, '45 dias após a nota'), CONDICOES, 'nf')).toBe(
      '45 dias após a nota',
    )
    expect(textoCondicaoDoOrcamento(cond('mensal', 20), CONDICOES, 'nf')).toBe('Faturamento mensal · 20 dias')
  })

  it('condição desconhecida: "a combinar"', () => {
    expect(textoCondicaoDoOrcamento(cond('xyz'), CONDICOES, 'nf')).toBe('a combinar')
  })
})

describe('modeloDoConsultor (R3)', () => {
  it('sem linha de assinatura: padrão; com linha: o modelo dela', () => {
    expect(modeloDoConsultor(null)).toBe('padrao')
    expect(modeloDoConsultor({ modeloWord: 'coordenacao' })).toBe('coordenacao')
  })
})

describe('assinaturaDoConsultor (R4)', () => {
  const linha = { cargo: 'Gerente de Projetos', modeloWord: 'padrao' as const, imagemAssinaturaPath: null }

  it('usa o nome de assinatura quando há', () => {
    expect(assinaturaDoConsultor({ nome: 'Ana', nomeAssinatura: 'Ana Souza' }, linha)).toEqual({
      nome: 'Ana Souza',
      cargo: 'Gerente de Projetos',
      temImagem: false,
      avisos: [],
    })
  })

  it('sem nome de assinatura usa o nome; com imagem, temImagem', () => {
    const a = assinaturaDoConsultor(
      { nome: 'Bruno Lima', nomeAssinatura: '  ' },
      { ...linha, imagemAssinaturaPath: 'assinaturas/x/y.png' },
    )
    expect(a).toMatchObject({ nome: 'Bruno Lima', temImagem: true })
  })

  it('sem cargo: cargo nulo e aviso', () => {
    expect(assinaturaDoConsultor({ nome: 'Ana', nomeAssinatura: null }, { ...linha, cargo: null })).toMatchObject({
      cargo: null,
      avisos: ['cargo_nao_configurado'],
    })
  })

  it('sem linha de assinatura: sem cargo, sem imagem', () => {
    expect(assinaturaDoConsultor({ nome: 'Ana', nomeAssinatura: null }, null)).toEqual({
      nome: 'Ana',
      cargo: null,
      temImagem: false,
      avisos: ['cargo_nao_configurado'],
    })
  })
})
