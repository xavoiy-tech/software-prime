import { describe, expect, it } from 'vitest'
import { item } from '@/testes/orcamento'
import { entradaDoModelo, PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { criarCalendario } from '../diasUteis'
import { datasDoPrazo } from '../prazo-orcamento'
import {
  type ContextoDoEmail,
  ehAVista,
  FRASE_DE_ESTIMADOS,
  fechamentoDeAprovacao,
  linhaDoPix,
  montarEmailDoOrcamento,
} from './emailOrcamento'
import { textoOrcamentoPrevio } from './previa'
import { montarModeloDasSaidas } from './saidas'

// Espaço inseparável entre o símbolo e o número, como o formatador de dinheiro do sistema.
const rs = (v: string) => `R$ ${v}`
const us = (v: string) => `R$ ${v}`

const CONTEXTO_PJ: ContextoDoEmail = {
  clientePessoaFisica: false,
  aVista: false,
  previa: '',
  pix: { chave: null, tipo: null },
}

const APROVACAO = 'Aguardo sua aprovação para iniciarmos o serviço e, desde já, te agradeço.'
const APROVACAO_OPCAO =
  'Aguardo sua aprovação, com a opção escolhida, para iniciarmos o serviço e, desde já, te agradeço.'
const COMPROVANTE =
  'Se estiver de acordo com a proposta, basta nos enviar o comprovante de pagamento para iniciarmos o serviço.'

function email(entrada: Parameters<typeof entradaDoModelo>[0], ctx: Partial<ContextoDoEmail> = {}) {
  return montarEmailDoOrcamento(montarModeloDasSaidas(entradaDoModelo(entrada)), { ...CONTEXTO_PJ, ...ctx })
}

const simples = (resto = {}) =>
  item('simples', 'en', ['pt'], { quantidadeArquivos: 1, nomesArquivos: ['contrato.docx'], ...resto })

describe('e-mail sem opções (R2)', () => {
  it('um serviço: sem numeração, sem saudação, termina em "Atenciosamente,"', () => {
    const { texto, avisos } = email({ itens: [simples()] })
    expect(texto).toBe(
      [
        'Segue o orçamento nº 123 para o serviço solicitado:',
        '',
        'Tradução Simples – Inglês → Português',
        '   1 arquivo(s)',
        '   • contrato.docx',
        '',
        `Valor total: ${rs('100,00')}`,
        'Prazo de entrega: 2-3 dias úteis após a aprovação',
        '',
        APROVACAO,
        '',
        'Atenciosamente,',
      ].join('\n'),
    )
    expect(avisos).toEqual([])
  })

  it('três serviços: numerados; detalhes e arquivos só depois do último item do grupo "mesmo arquivo"', () => {
    const revisao = item('revisao', 'en', [], { quantidadeArquivos: 3, nomesArquivos: ['a.docx', 'b.docx', 'c.docx'] })
    const traducao = item('simples', 'en', ['pt'], { quantidadeArquivos: 3, mesmoArquivoAnterior: true })
    const juramentada = item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 1,
      nomesArquivos: ['certidao.pdf'],
      entrega: 'digital',
    })
    const { texto } = email({ itens: [revisao, traducao, juramentada], subtotais: [10000, 20000, 30000] })
    expect(texto).toBe(
      [
        'Segue o orçamento nº 123 para o serviço solicitado:',
        '',
        '1. Revisão – Inglês',
        '2. Tradução Simples – Inglês → Português',
        '   3 arquivo(s)',
        '   • a.docx',
        '   • b.docx',
        '   • c.docx',
        '3. Tradução Juramentada – Inglês → Português',
        '   1 arquivo(s) · Entrega: Digital',
        '   • certidao.pdf',
        '',
        `Valor total: ${rs('600,00')}`,
        'Prazo de entrega: 2-3 dias úteis após a aprovação',
        '',
        APROVACAO,
        '',
        'Atenciosamente,',
      ].join('\n'),
    )
  })

  it('serviço sem par (apostilamento): título sem " – par"', () => {
    const apo = item('apostilamento', null, [], {
      apostilamento: { quantidade: 2, valorCartorio: null, taxaServico: null },
    })
    const { texto } = email({ itens: [apo] })
    expect(texto).toContain('\nApostilamento\n   2 apostila(s)\n')
  })

  it('sem número do orçamento', () => {
    expect(email({ itens: [simples()], numero: null }).texto.split('\n')[0]).toBe(
      'Segue o orçamento para o serviço solicitado:',
    )
    expect(email({ itens: [simples()], numero: '  ' }).texto.split('\n')[0]).toBe(
      'Segue o orçamento para o serviço solicitado:',
    )
  })

  it('urgência com percentual', () => {
    const { texto } = email({
      itens: [simples()],
      subtotais: [10000],
      urgente: true,
      urgenciaPct: 2000,
      bruto: 12000,
      total: 12000,
    })
    expect(texto).toContain(`Valor total: ${rs('120,00')} (inclui taxa de urgência de 20%)`)
  })

  it('urgência com percentual decimal; sem percentual informado fica só "(inclui taxa de urgência)"', () => {
    const base = { itens: [simples()], subtotais: [10000], urgente: true, bruto: 10750, total: 10750 }
    expect(email({ ...base, urgenciaPct: 750 }).texto).toContain(`${rs('107,50')} (inclui taxa de urgência de 7,5%)`)
    expect(email({ ...base, urgenciaPct: null }).texto).toContain(`${rs('107,50')} (inclui taxa de urgência)`)
  })

  it('sem urgência: nada sobre urgência', () => {
    expect(email({ itens: [simples()], urgente: false }).texto).not.toContain('urgência')
  })

  it('desconto + urgência: a urgência fica na primeira linha', () => {
    const { texto } = email({
      itens: [simples()],
      subtotais: [10000],
      urgente: true,
      urgenciaPct: 2000,
      bruto: 12000,
      desconto: 1200,
      total: 10800,
    })
    expect(texto).toContain(
      `Valor total: ${rs('120,00')} (inclui taxa de urgência de 20%)\nValor total com desconto: ${rs('108,00')}\n`,
    )
  })

  it('total digitado à mão: sem desconto', () => {
    const { texto } = email({ itens: [simples()], bruto: 10000, desconto: 1000, total: 9000, totalManual: true })
    expect(texto).toContain(`Valor total: ${rs('90,00')}\n`)
    expect(texto).not.toContain('com desconto')
  })

  it('valor zero imprime R$ 0,00', () => {
    expect(email({ itens: [simples()], subtotais: [0], bruto: 0, total: 0 }).texto).toContain(
      `Valor total: ${rs('0,00')}`,
    )
  })

  it('valor por arquivo ligado: cada arquivo com o seu valor, sem linha "Valor:"', () => {
    const { texto } = email({
      itens: [simples({ nomesArquivos: ['a.docx', 'b.docx'], quantidadeArquivos: 2 })],
      valorPorArquivo: true,
      arquivosComValor: [
        [
          { nome: 'a.docx', valor: 6000 },
          { nome: 'b.docx', valor: 4000 },
        ],
      ],
    })
    expect(texto).toContain(`   • a.docx: ${rs('60,00')}\n   • b.docx: ${rs('40,00')}\n`)
    expect(texto).not.toContain('   Valor:')
  })

  it('valor por arquivo ligado sem o valor de cada arquivo: mostra "Valor:" do serviço, com "(estimado)"', () => {
    const estimado = simples({
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          precoVideo: null,
          precoLegendaMinuto: null,
          sujeitoAoMinimo: false,
          cotacao: { fornecedorValor: 1, estimada: true },
        },
      ],
    })
    const { texto } = email({ itens: [estimado], valorPorArquivo: true })
    expect(texto).toContain(`   • contrato.docx\n   Valor: ${rs('100,00')} (estimado)\n`)
  })

  it('versão dupla: uma linha com origem → Português → destino', () => {
    const etapa1 = item('simples', 'de', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, quantidadeArquivos: 1 })
    const etapa2 = item('simples', 'pt', ['es'], { dupla: { grupo: 'g', etapa: 2 } })
    const { texto } = email({ itens: [etapa1, etapa2], subtotais: [6000, 4000] })
    expect(texto).toContain('\nVersão dupla Simples – Alemão → Português → Espanhol\n   1 arquivo(s)\n')
    expect(texto).toContain(`Valor total: ${rs('100,00')}`)
  })

  it('aviso de valores estimados', () => {
    const estimado = simples({
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          precoVideo: null,
          precoLegendaMinuto: null,
          sujeitoAoMinimo: false,
          cotacao: { fornecedorValor: 1, estimada: true },
        },
      ],
    })
    const { texto } = email({ itens: [estimado] })
    expect(texto).toContain(
      `Prazo de entrega: 2-3 dias úteis após a aprovação\n\n${FRASE_DE_ESTIMADOS}\n\n${APROVACAO}`,
    )
    expect(email({ itens: [simples()] }).texto).not.toContain('estimados')
  })

  it('orçamento prévio entra antes do fechamento', () => {
    const previa = textoOrcamentoPrevio({ paginasPrevistas: 10, descricoes: ['Contrato'] })
    const { texto } = email({ itens: [simples()] }, { previa })
    expect(texto).toContain(`\n\n${previa}\n\n${APROVACAO}\n\nAtenciosamente,`)
  })

  it('o texto termina em "Atenciosamente," e não tem três quebras seguidas nem espaço nas pontas', () => {
    const { texto } = email({ itens: [simples()] }, { previa: 'Prévio.' })
    expect(texto.endsWith('Atenciosamente,')).toBe(true)
    expect(texto).not.toMatch(/\n{3,}/)
    expect(texto).toBe(texto.trim())
  })
})

describe('prazo no e-mail (T-37 R20)', () => {
  const comPrazo = (prazo: Partial<Parameters<typeof entradaDoModelo>[0] & object>['prazo']) =>
    email({ itens: [simples()], prazo }).texto

  it('ideal: "2-3 dias úteis após a aprovação"', () => {
    expect(comPrazo({ tipo: 'ideal', prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false })).toContain(
      'Prazo de entrega: 2-3 dias úteis após a aprovação',
    )
  })

  it('fatal 1: "1 dia útil após a aprovação"', () => {
    expect(comPrazo({ tipo: 'fatal', prazoDias: 1, prazo: null, prazoHora: null, soInterpretacao: false })).toContain(
      'Prazo de entrega: 1 dia útil após a aprovação',
    )
  })

  it('data com hora: "até 15/12/2026 às 18:00"', () => {
    expect(
      comPrazo({ tipo: 'data', prazoDias: null, prazo: '2026-12-15', prazoHora: '18:00', soInterpretacao: false }),
    ).toContain('Prazo de entrega: até 15/12/2026 às 18:00')
  })

  it('sem prazo definido: "a combinar"', () => {
    expect(comPrazo({ tipo: 'data', prazoDias: null, prazo: null, prazoHora: null, soInterpretacao: false })).toContain(
      'Prazo de entrega: a combinar',
    )
  })

  it('só interpretação: sem linha de prazo, com o evento no detalhe', () => {
    const it = item('interpretacao', 'en', ['pt'], {
      eventos: [{ data: '2026-12-15', inicio: '09:00', fim: '12:00' }],
    })
    const { texto } = email({ itens: [it] })
    expect(texto).not.toContain('Prazo de entrega')
    expect(texto).toContain('Interpretação – Inglês → Português\n   Evento: 15/12/2026 das 09:00 às 12:00\n')
  })

  it('feriado já contado: o prazo em dias úteis atravessa o Natal e o texto continua em dias úteis', () => {
    const datas = datasDoPrazo(
      { tipo: 'ideal', dias: 5, data: null, hora: null },
      PARAMETROS_DE_PRAZO,
      '2026-12-21',
      criarCalendario(),
    )
    // 21/12 (segunda) + 5 dias úteis, sem contar 25/12 (sexta, Natal) = 29/12 e não 28/12.
    expect(datas.prazo).toBe('2026-12-29')
    const { texto } = email({
      itens: [simples()],
      prazo: { tipo: 'ideal', prazoDias: datas.prazoDias, prazo: datas.prazo, prazoHora: null, soInterpretacao: false },
    })
    expect(texto).toContain('Prazo de entrega: 5-6 dias úteis após a aprovação')
    expect(texto).not.toContain('29/12/2026')
  })
})

describe('e-mail com opções (R2b)', () => {
  const dois = [
    simples(),
    item('juramentada', 'pt', ['en'], { quantidadeArquivos: 1, nomesArquivos: ['certidao.pdf'], entrega: 'digital' }),
  ]
  const prazoA = { tipo: 'fatal' as const, prazoDias: 3, prazo: null, prazoHora: null, soInterpretacao: false }
  const prazoB = { tipo: 'ideal' as const, prazoDias: 4, prazo: null, prazoHora: null, soInterpretacao: false }
  const opcoes = [
    { bruto: 10000, total: 10000, prazo: prazoA },
    { bruto: 20000, total: 20000, prazo: prazoB },
  ]

  it('abertura, prazo por opção, valor e fechamento "com a opção escolhida"', () => {
    const { texto } = email({ itens: dois, comOpcoes: true, opcoes })
    expect(texto).toBe(
      [
        'Segue o orçamento nº 123 com as opções solicitadas:',
        '',
        'Opção 1 – Tradução Simples – Inglês → Português',
        '   1 arquivo(s)',
        '   • contrato.docx',
        '   Prazo de entrega: 3 dias úteis após a aprovação',
        `   Valor: ${rs('100,00')}`,
        '',
        'Opção 2 – Versão Juramentada – Português → Inglês',
        '   1 arquivo(s) · Entrega: Digital',
        '   • certidao.pdf',
        '   Prazo de entrega: 4-5 dias úteis após a aprovação',
        `   Valor: ${rs('200,00')}`,
        '',
        APROVACAO_OPCAO,
        '',
        'Atenciosamente,',
      ].join('\n'),
    )
  })

  it('sem número do orçamento', () => {
    expect(email({ itens: dois, comOpcoes: true, opcoes, numero: null }).texto.split('\n')[0]).toBe(
      'Segue o orçamento com as opções solicitadas:',
    )
  })

  it('sem linha de valor total; sem estimado, sem aviso de estimados', () => {
    const { texto } = email({ itens: dois, comOpcoes: true, opcoes })
    expect(texto).not.toContain('Valor total')
    expect(texto).not.toContain('estimado')
  })

  it('com valor estimado (T-175, R4): a frase de estimados e "(estimado)" só na opção certa', () => {
    const estimado = simples({
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          precoVideo: null,
          precoLegendaMinuto: null,
          sujeitoAoMinimo: false,
          cotacao: { fornecedorValor: 1, estimada: true },
        },
      ],
    })
    const { texto } = email({ itens: [estimado, dois[1]], comOpcoes: true, opcoes })
    expect(texto).not.toContain('Valor total')
    expect(texto).toContain(`   Valor: ${rs('100,00')} (estimado)\n`)
    expect(texto).toContain(`   Valor: ${rs('200,00')}\n`)
    expect(texto).toContain(`\n${FRASE_DE_ESTIMADOS}\n\n${APROVACAO_OPCAO}`)
    // Com desconto, o aviso vai depois do valor final.
    const comDesconto = email({
      itens: [estimado, dois[1]],
      comOpcoes: true,
      descontoAtivo: true,
      opcoes: [{ bruto: 10000, total: 9000, prazo: prazoA }, opcoes[1]],
    }).texto
    expect(comDesconto).toContain(`   Valor: ${rs('100,00')}\n   Valor com desconto: ${rs('90,00')} (estimado)\n`)
  })

  it('urgência por opção, sem percentual', () => {
    const { texto } = email({
      itens: dois,
      comOpcoes: true,
      opcoes,
      urgente: true,
      urgenciaPct: 2000,
    })
    expect(texto).toContain(`   Valor: ${rs('100,00')} (inclui taxa de urgência)\n`)
    expect(texto).not.toContain('urgência de')
  })

  it('T-180: com valor por arquivo, o complemento do mínimo sai dentro da opção, antes do valor', () => {
    const { texto } = email({
      itens: dois,
      comOpcoes: true,
      valorPorArquivo: true,
      arquivosComValor: [[{ nome: 'a.docx', valor: 8000 }], []],
      opcoes: [{ bruto: 18000, total: 18000, minimo: 10000, prazo: prazoA }, opcoes[1]],
    })
    expect(texto).toContain(`   Complemento do valor mínimo: ${rs('100,00')}\n   Valor: ${rs('180,00')}\n`)
    expect(texto.match(/Complemento do valor mínimo/g)).toHaveLength(1)
    const semArquivo = email({
      itens: dois,
      comOpcoes: true,
      opcoes: [{ bruto: 18000, total: 18000, minimo: 10000, prazo: prazoA }, opcoes[1]],
    }).texto
    expect(semArquivo).not.toContain('Complemento')
  })

  it('desconto na opção: valor e valor com desconto, sem texto de urgência', () => {
    const { texto } = email({
      itens: dois,
      comOpcoes: true,
      descontoAtivo: true,
      urgente: true,
      opcoes: [{ bruto: 10000, total: 9000, prazo: prazoA }, opcoes[1]],
    })
    expect(texto).toContain(`   Valor: ${rs('100,00')}\n   Valor com desconto: ${rs('90,00')}\n`)
    expect(texto).toContain(`   Valor: ${rs('200,00')} (inclui taxa de urgência)\n`)
  })

  it('valor por arquivo: cada arquivo com o seu valor', () => {
    const { texto } = email({
      itens: dois,
      comOpcoes: true,
      opcoes,
      valorPorArquivo: true,
      arquivosComValor: [[{ nome: 'contrato.docx', valor: 10000 }]],
    })
    expect(texto).toContain(`   • contrato.docx: ${rs('100,00')}\n   Prazo de entrega: 3 dias`)
  })

  it('só interpretação: sem prazo por opção', () => {
    const itens = [item('interpretacao', 'en', ['pt']), item('interpretacao', 'pt', ['en'])]
    const { texto } = email({ itens, comOpcoes: true, opcoes })
    expect(texto).not.toContain('Prazo de entrega')
  })

  it('menos opções do que serviços: não monta o texto e avisa', () => {
    expect(email({ itens: dois, comOpcoes: true, opcoes: [opcoes[0]] })).toEqual({
      texto: '',
      avisos: ['opcoes_nao_batem'],
    })
    expect(email({ itens: dois, comOpcoes: true, opcoes: [] }).avisos).toEqual(['opcoes_nao_batem'])
  })

  it('mais opções do que serviços: também não monta o texto', () => {
    expect(email({ itens: dois, comOpcoes: true, opcoes: [...opcoes, opcoes[0]] })).toEqual({
      texto: '',
      avisos: ['opcoes_nao_batem'],
    })
  })

  it('versão dupla com opções: vale uma opção por linha, não por item', () => {
    const etapa1 = item('simples', 'de', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, quantidadeArquivos: 1 })
    const etapa2 = item('simples', 'pt', ['es'], { dupla: { grupo: 'g', etapa: 2 } })
    const itens = [etapa1, etapa2, dois[1]]
    // Três itens, duas linhas: três opções não batem; duas batem.
    expect(email({ itens, comOpcoes: true, opcoes: [...opcoes, opcoes[0]] }).avisos).toEqual(['opcoes_nao_batem'])
    const certo = email({ itens, comOpcoes: true, opcoes, subtotais: [6000, 4000, 20000] })
    expect(certo.avisos).toEqual([])
    expect(certo.texto).toContain('Opção 1 – Versão dupla Simples – Alemão → Português → Espanhol')
    expect(certo.texto).toContain('Opção 2 – ')
  })

  it('sem opções ativas, a lista de opções é ignorada', () => {
    expect(email({ itens: dois, comOpcoes: false, opcoes: [] }).avisos).toEqual([])
  })

  it('com um serviço só, as opções não valem: e-mail sem opções', () => {
    const { texto } = email({ itens: [simples()], comOpcoes: true, opcoes: [opcoes[0]] })
    expect(texto).toContain('para o serviço solicitado:')
    expect(texto).toContain('Valor total:')
  })

  it('Pix e prévio entram antes do fechamento', () => {
    const { texto } = email(
      { itens: dois, comOpcoes: true, opcoes },
      {
        clientePessoaFisica: true,
        previa: 'Prévio.',
        pix: { chave: 'financeiro@exemplo.com.br', tipo: 'email' },
      },
    )
    expect(texto).toContain(
      `   Valor: ${rs('200,00')}\n\nChave pix: financeiro@exemplo.com.br\n\nPrévio.\n\n${COMPROVANTE}\n\nAtenciosamente,`,
    )
  })
})

describe('Pix (R4)', () => {
  const dois = (comOpcoes: boolean) => {
    const prazo = { tipo: 'ideal' as const, prazoDias: 4, prazo: null, prazoHora: null, soInterpretacao: false }
    const opcoes = [10000, 20000].map((v) => ({ bruto: v, total: v, prazo }))
    return { itens: [simples(), simples()], subtotais: [10000, 20000], comOpcoes, opcoes: comOpcoes ? opcoes : [] }
  }

  it('chave CNPJ: formatada', () => {
    expect(linhaDoPix({ chave: '11222333000181', tipo: 'cnpj' }, true)).toEqual({
      linha: 'Chave pix (CNPJ): 11.222.333/0001-81',
      aviso: null,
    })
  })

  it('chave de e-mail, telefone ou aleatória', () => {
    expect(linhaDoPix({ chave: 'financeiro@exemplo.com.br', tipo: 'email' }, true).linha).toBe(
      'Chave pix: financeiro@exemplo.com.br',
    )
    expect(linhaDoPix({ chave: '+5511999990000', tipo: 'telefone' }, true).linha).toBe('Chave pix: +5511999990000')
    expect(linhaDoPix({ chave: 'abc-123', tipo: 'aleatoria' }, true).linha).toBe('Chave pix: abc-123')
  })

  it('documento que não mostra o Pix: sem linha e sem aviso', () => {
    expect(linhaDoPix({ chave: '11222333000181', tipo: 'cnpj' }, false)).toEqual({ linha: null, aviso: null })
  })

  it('sem chave configurada: sem linha e com aviso', () => {
    expect(linhaDoPix({ chave: null, tipo: null }, true)).toEqual({ linha: null, aviso: 'pix_nao_configurado' })
    expect(linhaDoPix({ chave: '   ', tipo: 'email' }, true)).toEqual({ linha: null, aviso: 'pix_nao_configurado' })
  })

  it('no e-mail: pessoa física leva a chave logo depois do prazo e o pedido de comprovante', () => {
    const { texto, avisos } = email(
      { itens: [simples()] },
      { clientePessoaFisica: true, pix: { chave: '11222333000181', tipo: 'cnpj' } },
    )
    expect(texto).toContain(
      `Prazo de entrega: 2-3 dias úteis após a aprovação\nChave pix (CNPJ): 11.222.333/0001-81\n\n${COMPROVANTE}\n\nAtenciosamente,`,
    )
    expect(avisos).toEqual([])
  })

  it('no e-mail: pessoa física sem chave não tem linha e o resultado traz o aviso', () => {
    const { texto, avisos } = email({ itens: [simples()] }, { clientePessoaFisica: true })
    expect(texto).not.toContain('Chave pix')
    expect(texto).toContain(COMPROVANTE)
    expect(avisos).toEqual(['pix_nao_configurado'])
  })

  it('no e-mail: empresa à vista leva a chave logo depois do prazo e o pedido de comprovante (T-197)', () => {
    const { texto, avisos } = email(
      { itens: [simples()] },
      { aVista: true, pix: { chave: '11222333000181', tipo: 'cnpj' } },
    )
    expect(texto).toContain(
      `Prazo de entrega: 2-3 dias úteis após a aprovação\nChave pix (CNPJ): 11.222.333/0001-81\n\n${COMPROVANTE}\n\nAtenciosamente,`,
    )
    expect(avisos).toEqual([])
  })

  it('no e-mail com opções: empresa à vista leva a chave uma vez só, depois das opções (T-197)', () => {
    const { texto, avisos } = email(dois(true), { aVista: true, pix: { chave: '11222333000181', tipo: 'cnpj' } })
    expect(texto).toContain(
      `   Valor: ${rs('200,00')}\n\nChave pix (CNPJ): 11.222.333/0001-81\n\n${COMPROVANTE}\n\nAtenciosamente,`,
    )
    expect(texto.split('Chave pix')).toHaveLength(2)
    expect(avisos).toEqual([])
  })

  it('no e-mail: empresa à vista sem chave não tem linha e o resultado traz o aviso, com e sem opções (T-197)', () => {
    for (const comOpcoes of [false, true]) {
      const { texto, avisos } = email(dois(comOpcoes), { aVista: true })
      expect(texto).not.toContain('Chave pix')
      expect(texto).toContain(COMPROVANTE)
      expect(avisos).toEqual(['pix_nao_configurado'])
    }
  })

  it('no e-mail: empresa a prazo não leva a chave nem o aviso, com e sem opções', () => {
    for (const comOpcoes of [false, true])
      for (const chave of ['11222333000181', null]) {
        const { texto, avisos } = email(dois(comOpcoes), { pix: { chave, tipo: chave ? 'cnpj' : null } })
        expect(texto).not.toContain('Chave pix')
        expect(avisos).toEqual([])
      }
  })

  it('nenhuma chave ou CNPJ aparece sem ser passado por argumento', () => {
    expect(email({ itens: [simples()] }).texto).not.toMatch(/pix|cnpj|\d{2}\.\d{3}\.\d{3}/i)
  })
})

describe('fechamento de aprovação (R3)', () => {
  it('pessoa física ou à vista: comprovante (com ou sem opções)', () => {
    expect(fechamentoDeAprovacao(true, false, false)).toBe(COMPROVANTE)
    expect(fechamentoDeAprovacao(false, true, true)).toBe(COMPROVANTE)
    expect(fechamentoDeAprovacao(true, true, true)).toBe(COMPROVANTE)
  })

  it('demais: aprovação, com ou sem opção escolhida', () => {
    expect(fechamentoDeAprovacao(false, false, false)).toBe(APROVACAO)
    expect(fechamentoDeAprovacao(false, false, true)).toBe(APROVACAO_OPCAO)
  })
})

describe('ehAVista (R3, pergunta 5)', () => {
  it('cobrança antecipada', () => {
    expect(ehAVista('antecipado', null)).toBe(true)
    expect(ehAVista('antecipado', '')).toBe(true)
  })

  it.each([
    'À vista',
    'à vista',
    'a vista',
    'A VISTA',
    'À VISTA',
    'Pagamento à VISTA',
    'avista',
    'Pagamento (à vista), com desconto',
    'À vista'.normalize('NFD'),
  ])('texto da condição com a expressão "à vista": %s', (texto) => {
    expect(ehAVista(null, texto)).toBe(true)
    expect(ehAVista('nota', texto)).toBe(true)
  })

  it.each([
    '45 dias após a data prevista de entrega',
    '45 DIAS APÓS A DATA PREVISTA DE ENTREGA',
    '30 dias após a entrega prevista',
    '20 dias após a revista sair',
    '15 dias após a entrevista',
    '10 dias após a vistoria',
    '60 dias, tendo em vista o contrato',
  ])('"vista" dentro de outra palavra ou com outro sentido não é à vista (T-197): %s', (texto) => {
    expect(ehAVista(null, texto)).toBe(false)
    expect(ehAVista('nota', texto)).toBe(false)
  })

  it('faturamento mensal e demais condições não são à vista', () => {
    expect(ehAVista('mensal', 'Faturamento mensal · 30 dias')).toBe(false)
    expect(ehAVista('nota', '30 dias após a emissão da nota fiscal')).toBe(false)
    expect(ehAVista(null, null)).toBe(false)
  })
})

describe('cliente do exterior, em reais (R6)', () => {
  it('valores em R$, texto em português, sem Pix e fechamento padrão', () => {
    const { texto, avisos } = email(
      { itens: [simples()], moeda: 'BRL', subtotais: [123456], bruto: 123456, total: 123456 },
      { clientePessoaFisica: false, pix: { chave: '11222333000181', tipo: 'cnpj' } },
    )
    expect(texto).toContain(`Valor total: ${us('1.234,56')}`)
    expect(texto).toContain('Prazo de entrega: 2-3 dias úteis após a aprovação')
    expect(texto).toContain(APROVACAO)
    expect(texto).not.toContain('Chave pix')
    expect(avisos).toEqual([])
  })

  it('com opções: cada valor em R$', () => {
    const itens = [simples(), simples()]
    const prazo = { tipo: 'fatal' as const, prazoDias: 3, prazo: null, prazoHora: null, soInterpretacao: false }
    const { texto } = email({
      itens,
      moeda: 'BRL',
      comOpcoes: true,
      opcoes: [
        { bruto: 123456, total: 123456, prazo },
        { bruto: 50000, total: 50000, prazo },
      ],
    })
    expect(texto).toContain(`   Valor: ${us('1.234,56')}\n`)
    expect(texto).toContain(`   Valor: ${us('500,00')}\n`)
  })
})

describe('extras em linha própria, com valor por arquivo (T-175, R1 e R2)', () => {
  const dois = [
    simples({ nomesArquivos: ['a.docx', 'b.docx'], quantidadeArquivos: 2 }),
    item('juramentada', 'pt', ['en'], { quantidadeArquivos: 1, nomesArquivos: ['certidao.pdf'], entrega: 'digital' }),
  ]
  const arquivos = [
    [
      { nome: 'a.docx', valor: 6000 },
      { nome: 'b.docx', valor: 4000 },
    ],
  ]
  const linhasDe = (...x: [string, number][]) => [
    x.map(([tipo, centavos]) => ({ tipo: tipo as 'servico', destino: null, centavos })),
  ]
  const comEnvio = (resto = {}) => ({
    itens: [
      item('juramentada', 'en', ['pt'], {
        quantidadeArquivos: 2,
        nomesArquivos: ['a.docx', 'b.docx'],
        entrega: 'fisico',
        extras: { ...item('juramentada').extras, envio: { meio: 'correios' as const, valor: 3000 } },
      }),
    ],
    subtotais: [13000],
    valorPorArquivo: true,
    arquivosComValor: arquivos,
    linhasDosItens: linhasDe(['servico', 10000], ['envio', 3000]),
    bruto: 13000,
    total: 13000,
    ...resto,
  })

  it('o envio sai em linha própria, depois dos arquivos, e a conta fecha com o total', () => {
    const { texto } = email(comEnvio())
    expect(texto).toContain(
      `   • a.docx: ${rs('60,00')}\n   • b.docx: ${rs('40,00')}\n   Envio por Correios: ${rs('30,00')}\n`,
    )
    expect(texto).toContain(`Valor total: ${rs('130,00')}\n`)
  })

  it('CDT, apostilamento, reconhecimento e taxa de serviço, cada um em uma linha; zero não sai', () => {
    const { texto } = email(
      comEnvio({
        subtotais: [16700],
        bruto: 16700,
        total: 16700,
        linhasDosItens: linhasDe(
          ['servico', 10000],
          ['cdt', 2500],
          ['apostila', 1800],
          ['reconhecimento', 0],
          ['taxa_servico', 900],
          ['envio', 1500],
        ),
      }),
    )
    expect(texto).toContain(
      [
        `   CDT: ${rs('25,00')}`,
        `   Apostilamento: ${rs('18,00')}`,
        `   Taxa de serviço: ${rs('9,00')}`,
        `   Envio por Correios: ${rs('15,00')}`,
      ].join('\n'),
    )
    expect(texto).not.toContain('Reconhecimento de firma')
  })

  it('a urgência sai em linha própria antes do total, sem repetir "inclui taxa de urgência"', () => {
    const { texto } = email(
      comEnvio({ urgente: true, urgenciaPct: 2000, urgenciaValor: 2000, bruto: 15000, total: 15000 }),
    )
    expect(texto).toContain(`\nTaxa de urgência (20%): ${rs('20,00')}\nValor total: ${rs('150,00')}\n`)
    expect(texto).not.toContain('inclui')
  })

  it('T-180: o complemento do valor mínimo sai antes do total e a conta fecha (arquivos + extra + complemento)', () => {
    const { texto } = email(
      comEnvio({
        subtotais: [11000],
        linhasDosItens: linhasDe(['servico', 8000], ['envio', 3000]),
        arquivosComValor: [[{ nome: 'a.docx', valor: 8000 }]],
        minimoValor: 10000,
        bruto: 21000,
        total: 21000,
      }),
    )
    expect(texto).toContain(
      `   • a.docx: ${rs('80,00')}\n   Envio por Correios: ${rs('30,00')}\n\nComplemento do valor mínimo: ${rs('100,00')}\nValor total: ${rs('210,00')}\n`,
    )
  })

  it('T-180: sem o mínimo ou sem valor por arquivo, a linha não sai', () => {
    expect(email(comEnvio()).texto).not.toContain('Complemento')
    const { texto } = email(comEnvio({ valorPorArquivo: false, arquivosComValor: [], minimoValor: 10000 }))
    expect(texto).not.toContain('Complemento')
  })

  it('com desconto: a urgência vem antes das duas linhas de total', () => {
    const { texto } = email(
      comEnvio({ urgente: true, urgenciaPct: 2000, urgenciaValor: 2000, bruto: 15000, total: 13500, desconto: 1500 }),
    )
    expect(texto).toContain(
      `Taxa de urgência (20%): ${rs('20,00')}\nValor total: ${rs('150,00')}\nValor total com desconto: ${rs('135,00')}`,
    )
  })

  it('sem valor por arquivo: o texto é o de sempre, com a urgência no total e sem linhas de extras', () => {
    const { texto } = email(
      comEnvio({
        valorPorArquivo: false,
        arquivosComValor: [],
        urgente: true,
        urgenciaPct: 2000,
        urgenciaValor: 2000,
        bruto: 15000,
        total: 15000,
      }),
    )
    expect(texto).toContain(`Valor total: ${rs('150,00')} (inclui taxa de urgência de 20%)`)
    expect(texto).not.toContain('Envio por Correios')
    expect(texto).not.toContain('Taxa de urgência (')
  })

  it('dois idiomas de destino: só os nomes e o "Valor:" do serviço, nunca o valor de cada arquivo', () => {
    const { texto } = email({
      itens: [item('simples', 'en', ['pt', 'es'], { nomesArquivos: ['a.docx', 'b.docx'], quantidadeArquivos: 2 })],
      subtotais: [17000],
      valorPorArquivo: true,
      arquivosComValor: arquivos,
    })
    expect(texto).toContain(`   • a.docx\n   • b.docx\n   Valor: ${rs('170,00')}\n`)
    expect(texto).not.toContain('a.docx:')
  })

  it('com opções: cada opção traz arquivos, extras, urgência e o valor da opção, sem "Valor:" repetido', () => {
    const { texto } = email({
      itens: [comEnvio().itens[0], dois[1]],
      comOpcoes: true,
      valorPorArquivo: true,
      arquivosComValor: arquivos,
      linhasDosItens: [linhasDe(['servico', 10000], ['envio', 3000])[0], linhasDe(['servico', 20000])[0]],
      urgente: true,
      urgenciaPct: 2000,
      subtotais: [13000, 20000],
      opcoes: [
        {
          bruto: 15000,
          total: 15000,
          urgencia: 2000,
          prazo: { tipo: 'fatal', prazoDias: 3, prazo: null, prazoHora: null, soInterpretacao: false },
        },
        {
          bruto: 24000,
          total: 24000,
          urgencia: 4000,
          prazo: { tipo: 'ideal', prazoDias: 4, prazo: null, prazoHora: null, soInterpretacao: false },
        },
      ],
    })
    expect(texto).toContain(
      `   • b.docx: ${rs('40,00')}\n   Envio por Correios: ${rs('30,00')}\n   Prazo de entrega: 3 dias úteis após a aprovação\n   Taxa de urgência (20%): ${rs('20,00')}\n   Valor: ${rs('150,00')}\n`,
    )
    expect(texto).toContain(`   Taxa de urgência (20%): ${rs('40,00')}\n   Valor: ${rs('240,00')}\n`)
    expect(texto.match(/Valor:/g)).toHaveLength(2)
  })
})
