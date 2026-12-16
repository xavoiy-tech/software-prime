import { describe, expect, it } from 'vitest'
import { item } from '@/testes/orcamento'
import { entradaDoModelo } from '@/testes/saidas'
import { CONTEXTO_DO_WORD, conteudoDoWord } from '@/testes/word'
import { criarCalendario } from '../diasUteis'
import { diasPrazoLegado } from '../prazo-orcamento'
import { montarConteudoDoWord, textoDoAvisoDoWord } from './conteudoWord'
import { montarEmailDoOrcamento } from './emailOrcamento'
import { montarModeloDasSaidas } from './saidas'

const simples = (resto = {}) => item('simples', 'en', ['pt'], { quantidadeArquivos: 2, ...resto })

describe('cabeçalho (R6)', () => {
  it('número e data por extenso, com a data ISO para o campo de data', () => {
    const c = conteudoDoWord({ itens: [simples()], numero: '34398' })
    expect(c.numero).toBe('34398')
    expect(c.data).toEqual({ extenso: '5 de dezembro de 2026', iso: '2026-12-05' })
  })

  it('empresa com contato: solicitante = contato, empresa = cliente; coordenação "contato – cliente"', () => {
    const c = conteudoDoWord({ itens: [simples()] })
    expect(c.cliente).toEqual({
      solicitante: 'Carla Dias',
      empresa: 'Empresa Fictícia Ltda',
      nomeDoCliente: 'Carla Dias – Empresa Fictícia Ltda',
      pessoaFisica: false,
    })
  })

  it('empresa sem contato: solicitante vazio; coordenação só o cliente', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      { cliente: { tipo: 'pj', nome: 'Empresa Fictícia Ltda', contato: null } },
    )
    expect(c.cliente).toMatchObject({
      solicitante: '',
      empresa: 'Empresa Fictícia Ltda',
      nomeDoCliente: 'Empresa Fictícia Ltda',
    })
  })

  it('pessoa física: o nome do cliente e sem linha da empresa (ou o contato, se não há nome)', () => {
    const pf = conteudoDoWord({ itens: [simples()] }, { cliente: { tipo: 'pf', nome: 'João Teste', contato: 'Maria' } })
    expect(pf.cliente).toEqual({
      solicitante: 'João Teste',
      empresa: null,
      nomeDoCliente: 'João Teste',
      pessoaFisica: true,
    })
    const soContato = conteudoDoWord({ itens: [simples()] }, { cliente: { tipo: 'pf', nome: '', contato: 'Maria' } })
    expect(soContato.cliente).toMatchObject({ solicitante: 'Maria', nomeDoCliente: 'Maria' })
  })

  it('sem número: não monta', () => {
    const e = entradaDoModelo({ itens: [simples()], numero: null })
    expect(montarConteudoDoWord(montarModeloDasSaidas(e), e, CONTEXTO_DO_WORD)).toEqual({
      ok: false,
      motivo: 'sem_numero',
    })
  })
})

describe('serviços (R5, R7)', () => {
  it('uma linha por serviço com título, origem, destino, quantidade e nomes', () => {
    const c = conteudoDoWord({ itens: [simples({ nomesArquivos: ['contrato.pdf', ' certidão.pdf '] })] })
    expect(c.servicos).toEqual([
      {
        titulo: 'Tradução Simples',
        origem: 'Inglês',
        destino: 'Português',
        rotuloQuantidade: 'Quantidade de arquivos:',
        quantidade: '2',
        arquivos: ['contrato.pdf', 'certidão.pdf'],
        valorDoServico: null,
        extras: [],
        formaDeEntrega: null,
        opcao: null,
      },
    ])
  })

  it('versão dupla: uma linha, origem = idioma de origem, destino = "Português → destinos"', () => {
    const etapa1 = item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, quantidadeArquivos: 1 })
    const etapa2 = item('simples', 'pt', ['zh'], { dupla: { grupo: 'g', etapa: 2 } })
    const c = conteudoDoWord({ itens: [etapa1, etapa2] })
    expect(c.servicos).toHaveLength(1)
    expect(c.servicos[0]).toMatchObject({
      titulo: 'Versão dupla Simples',
      origem: 'Japonês',
      destino: 'Português → Chinês',
    })
  })

  it('"+ idioma": origens unidas por " e ", destinos por vírgula', () => {
    const principal = item('juramentada', 'en', ['pt', 'fr'], { quantidadeArquivos: 3 })
    const extra = item('juramentada', 'es', ['pt'], { origemExtraDe: principal.id })
    const c = conteudoDoWord({ itens: [principal, extra] })
    expect(c.servicos).toHaveLength(1)
    expect(c.servicos[0]).toMatchObject({ origem: 'Inglês e Espanhol', destino: 'Português, Francês', quantidade: '3' })
  })

  it('revisão: só origem; apostilamento: sem idiomas e "Quantidade de apostilas:"', () => {
    const revisao = item('revisao', 'en', [], { quantidadeArquivos: 1200 })
    const apostila = item('apostilamento', null, [], {
      apostilamento: { quantidade: 2, valorCartorio: null, taxaServico: null },
    })
    const c = conteudoDoWord({ itens: [revisao, apostila] })
    expect(c.servicos[0]).toMatchObject({ origem: 'Inglês', destino: '', quantidade: '1.200' })
    expect(c.servicos[1]).toMatchObject({
      origem: '',
      destino: '',
      rotuloQuantidade: 'Quantidade de apostilas:',
      quantidade: '2',
    })
  })

  it('interpretação: "Evento:" com os dias com data, ou "a definir"; sem prazo', () => {
    const com = item('interpretacao', 'en', ['pt'], {
      eventos: [
        { data: '2026-12-15', inicio: '09:00', fim: '12:00' },
        { data: null, inicio: '10:00', fim: '11:00' },
      ],
    })
    const c = conteudoDoWord({ itens: [com] })
    expect(c.servicos[0]).toMatchObject({ rotuloQuantidade: 'Evento:', quantidade: '15/12/2026 das 09:00 às 12:00' })
    expect(c.prazo).toBeNull()
    const sem = item('interpretacao', 'en', ['pt'], { eventos: [{ data: null, inicio: null, fim: null }] })
    expect(conteudoDoWord({ itens: [sem] }).servicos[0].quantidade).toBe('a definir')
  })

  it('vídeo: número de vídeos e, no padrão, a duração total; legenda SRT marcada', () => {
    const video = item('video', 'en', ['pt'], {
      videos: [{ duracaoSeg: 3000 }, { duracaoSeg: 1800 }],
      legenda: true,
      legendaTipo: 'srt',
    })
    const c = conteudoDoWord({ itens: [video] })
    expect(c.servicos[0]).toMatchObject({ rotuloQuantidade: 'Quantidade de vídeos:', quantidade: '2 (1h20 no total)' })
    expect(c.video).toEqual({ srt: true, embutida: false })
    const coord = conteudoDoWord({ itens: [video] }, { layout: 'coordenacao' })
    expect(coord.servicos[0].quantidade).toBe('2')
    expect(coord.video).toBeNull()
  })

  it('"mesmo arquivo": a quantidade da linha anterior', () => {
    const a = simples({ quantidadeArquivos: 4 })
    const b = item('revisao', 'en', [], { mesmoArquivoAnterior: true, quantidadeArquivos: null })
    const c = conteudoDoWord({ itens: [a, b] })
    expect(c.servicos[1].quantidade).toBe('4')
  })

  it('sem número de arquivos: quantidade vazia', () => {
    expect(conteudoDoWord({ itens: [simples({ quantidadeArquivos: null })] }).servicos[0].quantidade).toBe('')
  })
})

describe('formatação (R8)', () => {
  it('formatações dos itens Simples e Certificada, sem repetir e sem "Não aplicável"', () => {
    const c = conteudoDoWord({
      itens: [
        simples({ formatacao: 'diagramacao' }),
        item('certificada', 'en', ['pt'], { formatacao: 'editoracao' }),
        simples({ formatacao: 'diagramacao' }),
        simples({ formatacao: 'nao_aplicavel' }),
      ],
    })
    expect(c.formatacao).toEqual({ editoracao: 'Diagramação / Editoração' })
  })

  it('só "Não aplicável": marca "Não aplicável"', () => {
    expect(conteudoDoWord({ itens: [simples({ formatacao: 'nao_aplicavel' })] }).formatacao).toEqual({
      editoracao: null,
    })
  })

  it('sem Simples nem Certificada: as linhas saem; coordenação nunca tem', () => {
    expect(conteudoDoWord({ itens: [item('juramentada', 'en', ['pt'])] }).formatacao).toBeNull()
    expect(
      conteudoDoWord({ itens: [simples({ formatacao: 'diagramacao' })] }, { layout: 'coordenacao' }).formatacao,
    ).toBeNull()
  })
})

describe('valores (R9)', () => {
  it('sem desconto: "Valor total:" com o total', () => {
    expect(conteudoDoWord({ itens: [simples()] }).valores).toEqual([
      { rotulo: 'Valor total:', valor: 'R$ 100,00', riscado: false },
    ])
  })

  it('com desconto: bruto riscado e "Valor total com desconto:"; coordenação "Valor:"/"Valor com desconto:"', () => {
    const entrada = { itens: [simples()], subtotais: [100000], bruto: 100000, total: 90000, desconto: 10000 }
    expect(conteudoDoWord(entrada).valores).toEqual([
      { rotulo: 'Valor total:', valor: 'R$ 1.000,00', riscado: true },
      { rotulo: 'Valor total com desconto:', valor: 'R$ 900,00', riscado: false },
    ])
    expect(conteudoDoWord(entrada, { layout: 'coordenacao' }).valores.map((v) => v.rotulo)).toEqual([
      'Valor:',
      'Valor com desconto:',
    ])
  })

  it('total digitado à mão: sem desconto', () => {
    const c = conteudoDoWord({
      itens: [simples()],
      subtotais: [100000],
      bruto: 100000,
      total: 95000,
      desconto: 10000,
      totalManual: true,
    })
    expect(c.valores).toEqual([{ rotulo: 'Valor total:', valor: 'R$ 950,00', riscado: false }])
  })

  it('estimado: acrescenta o aviso ao valor final', () => {
    const it = simples({
      destinos: [
        {
          idioma: 'pt',
          preco: null,
          unidade: null,
          cotacao: { fornecedor: null, fornecedorValor: 5000, estimada: true },
        } as never,
      ],
    })
    expect(conteudoDoWord({ itens: [it] }).valores[0].valor).toBe('R$ 100,00 (valor estimado, a confirmar)')
  })

  it('empresa estrangeira: R$ em todos os valores, texto em português, sem Pix', () => {
    const c = conteudoDoWord(
      { itens: [simples()], moeda: 'BRL' },
      {
        cliente: { tipo: 'estrangeira', nome: 'Fictional Corp', contato: null },
        condicao: 'À vista · emissão de invoice',
      },
    )
    expect(c.valores[0].valor).toBe('R$ 100,00')
    expect(c.condicao).toBe('À vista · emissão de invoice')
    expect(c.pagamento).toEqual({ rotulo: 'Forma de pagamento:', valor: 'Boleto bancário' })
    expect(c.avisos).toEqual([])
  })
})

describe('opções (R9)', () => {
  const dois = () => [simples(), item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })]
  const opcoes = [
    {
      bruto: 20000,
      total: 18000,
      prazo: { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false },
    },
    {
      bruto: 30000,
      total: 30000,
      prazo: {
        tipo: 'data' as const,
        prazoDias: null,
        prazo: '2027-04-21',
        prazoHora: '18:00',
        soInterpretacao: false,
      },
    },
  ]

  it('valor e prazo por opção, sem valores gerais nem prazo geral', () => {
    const c = conteudoDoWord({ itens: dois(), comOpcoes: true, opcoes, descontoAtivo: true })
    expect(c.comOpcoes).toBe(true)
    expect(c.valores).toEqual([])
    expect(c.prazo).toBeNull()
    expect(c.servicos.map((s) => s.titulo)).toEqual(['Opção 1 – Tradução Simples', 'Opção 2 – Tradução Juramentada'])
    expect(c.servicos[0].opcao).toEqual({
      valores: [
        { rotulo: 'Valor:', valor: 'R$ 200,00', riscado: true },
        { rotulo: 'Valor com desconto:', valor: 'R$ 180,00', riscado: false },
      ],
      prazo: '2-3 dias úteis após a aprovação',
    })
    expect(c.servicos[1].opcao).toEqual({
      valores: [{ rotulo: 'Valor:', valor: 'R$ 300,00', riscado: false }],
      prazo: 'até 21/04/2027 às 18:00',
    })
  })

  it('opções que não batem com as linhas: não monta', () => {
    const e = entradaDoModelo({ itens: dois(), comOpcoes: true, opcoes: [opcoes[0]] })
    expect(montarConteudoDoWord(montarModeloDasSaidas(e), e, CONTEXTO_DO_WORD)).toEqual({
      ok: false,
      motivo: 'opcoes_nao_batem',
    })
  })
})

describe('prazo (R10)', () => {
  it('ideal e data', () => {
    expect(conteudoDoWord({ itens: [simples()] }).prazo).toBe('2-3 dias úteis após a aprovação')
    const data = conteudoDoWord({
      itens: [simples()],
      prazo: { tipo: 'data', prazoDias: null, prazo: '2027-04-21', prazoHora: '18:00', soInterpretacao: false },
    })
    expect(data.prazo).toBe('até 21/04/2027 às 18:00')
  })

  it('orçamento antigo: dias úteis da criação ao prazo, sem contar Tiradentes', () => {
    const dias = diasPrazoLegado('2027-04-19', '2027-04-23', criarCalendario())
    expect(dias).toBe(3)
    const c = conteudoDoWord({
      itens: [simples()],
      prazo: { tipo: 'fatal', prazoDias: null, prazo: null, prazoHora: null, soInterpretacao: false, diasLegado: dias },
    })
    expect(c.prazo).toBe('3 dias úteis após a aprovação')
  })
})

describe('pagamento (R11, R12)', () => {
  it('padrão, empresa: forma de pagamento do orçamento', () => {
    expect(conteudoDoWord({ itens: [simples()] }).pagamento).toEqual({
      rotulo: 'Forma de pagamento:',
      valor: 'Boleto bancário',
    })
  })

  it('pessoa física: a chave Pix da configuração, nos dois layouts', () => {
    const pf = { cliente: { tipo: 'pf' as const, nome: 'João Teste', contato: null } }
    expect(conteudoDoWord({ itens: [simples()] }, pf).pagamento).toEqual({
      rotulo: 'Chave pix (CNPJ):',
      valor: '11.222.333/0001-81',
    })
    expect(
      conteudoDoWord(
        { itens: [simples()] },
        { ...pf, layout: 'coordenacao', pix: { chave: 'pix@ficticio.com', tipo: 'email' } },
      ).pagamento,
    ).toEqual({ rotulo: 'Chave pix:', valor: 'pix@ficticio.com' })
  })

  it('pessoa física sem chave: sem linha e com aviso', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      { cliente: { tipo: 'pf', nome: 'João Teste', contato: null }, pix: { chave: null, tipo: null } },
    )
    expect(c.pagamento).toBeNull()
    expect(c.avisos).toEqual(['pix_nao_configurado'])
    expect(textoDoAvisoDoWord('pix_nao_configurado', c)).toMatch(/^Chave Pix não configurada/)
  })

  it('coordenação, empresa: sem linha de pagamento', () => {
    expect(conteudoDoWord({ itens: [simples()] }, { layout: 'coordenacao' }).pagamento).toBeNull()
  })
})

describe('forma de entrega (T-121, R2)', () => {
  const juramentada = (resto = {}) => item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1, ...resto })
  const entrega = (resto: object) => conteudoDoWord({ itens: [juramentada(resto)] }).servicos[0].formaDeEntrega

  it('via física com apostilamento e Correios', () => {
    expect(entrega({ entrega: 'fisico', extras: { apostila: true, envio: { meio: 'correios' } } })).toBe(
      'Via física + apostilamento · envio por Correios',
    )
  })

  it('digital; CDT, apostilamento e reconhecimento; Motoboy; nada marcado', () => {
    expect(entrega({ entrega: 'digital', extras: {} })).toBe('Digital')
    expect(
      entrega({
        entrega: 'digital',
        extras: { cdt: true, apostila: true, reconhecimento: true, envio: { meio: 'motoboy' } },
      }),
    ).toBe('Digital + CDT + apostilamento + reconhecimento de firma · envio por Motoboy')
    expect(entrega({ entrega: null, extras: {} })).toBeNull()
  })

  it('serviço não juramentado não mostra', () => {
    const c = conteudoDoWord({ itens: [simples({ entrega: 'fisico', extras: { apostila: true } })] })
    expect(c.servicos[0].formaDeEntrega).toBeNull()
  })

  it('com opções, cada opção mostra a sua', () => {
    const prazo = { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false }
    const c = conteudoDoWord({
      itens: [juramentada({ entrega: 'fisico', extras: {} }), juramentada({ entrega: 'digital', extras: {} })],
      comOpcoes: true,
      opcoes: [
        { bruto: 100, total: 100, prazo },
        { bruto: 200, total: 200, prazo },
      ],
    })
    expect(c.servicos.map((s) => s.formaDeEntrega)).toEqual(['Via física', 'Digital'])
  })

  it('versão dupla com entregas diferentes: a da 1ª etapa, como o e-mail', () => {
    const etapa1 = juramentada({ dupla: { grupo: 'g', etapa: 1 }, entrega: 'fisico', extras: {} })
    const etapa2 = item('juramentada', 'pt', ['zh'], { dupla: { grupo: 'g', etapa: 2 }, entrega: 'digital' })
    expect(conteudoDoWord({ itens: [etapa1, etapa2] }).servicos.map((s) => s.formaDeEntrega)).toEqual(['Via física'])
  })
})

describe('valor por arquivo (T-121, R3)', () => {
  const tabela = [
    { nome: 'contrato.pdf', valor: 12000 },
    { nome: 'certidão.pdf', valor: 18000 },
  ]
  const comValor = { valorPorArquivo: true, arquivosComValor: [tabela], subtotais: [30000] }
  const nomesArquivos = ['contrato.pdf', 'certidão.pdf']
  const comOsValores = ['contrato.pdf: R$ 120,00', 'certidão.pdf: R$ 180,00']
  const prazo = { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false }
  const servico = (entrada: Parameters<typeof conteudoDoWord>[0]) => conteudoDoWord(entrada).servicos[0]

  it('um idioma: cada arquivo com o seu valor, igual ao do e-mail, sem "Valor:" no serviço', () => {
    const entrada = entradaDoModelo({ itens: [simples({ nomesArquivos })], ...comValor })
    const s = servico(entrada)
    expect(s).toMatchObject({ arquivos: comOsValores, valorDoServico: null })
    const email = montarEmailDoOrcamento(montarModeloDasSaidas(entrada), {
      pix: { chave: null, tipo: null },
      clientePessoaFisica: false,
      aVista: false,
      previa: '',
    }).texto
    for (const a of s.arquivos) expect(email).toContain(`• ${a}`)
  })

  it('sem a marca: só os nomes, como hoje', () => {
    const s = servico({ itens: [simples({ nomesArquivos })], ...comValor, valorPorArquivo: false })
    expect(s).toMatchObject({ arquivos: nomesArquivos, valorDoServico: null })
  })

  it('arquivo de valor zero', () => {
    const s = servico({
      itens: [simples({ nomesArquivos })],
      ...comValor,
      moeda: 'BRL',
      arquivosComValor: [[tabela[0], { nome: 'vazio.pdf', valor: 0 }]],
    })
    expect(s.arquivos).toEqual(['contrato.pdf: R$ 120,00', 'vazio.pdf: R$ 0,00'])
  })

  it('sem tabela por arquivo: nomes e "Valor:" do serviço', () => {
    const s = servico({ itens: [simples({ nomesArquivos })], valorPorArquivo: true, subtotais: [30000] })
    expect(s).toMatchObject({ arquivos: nomesArquivos, valorDoServico: 'R$ 300,00' })
    const apostila = item('apostilamento', null, [], {
      apostilamento: { quantidade: 2, valorCartorio: null, taxaServico: null },
    })
    expect(servico({ itens: [apostila], valorPorArquivo: true }).valorDoServico).toBe('R$ 100,00')
  })

  it('cotação estimada: "(estimado)"', () => {
    const cotacao = { fornecedor: null, fornecedorValor: 1, estimada: true }
    const cotado = simples({ destinos: [{ idioma: 'pt', preco: null, unidade: null, cotacao } as never] })
    expect(servico({ itens: [cotado], valorPorArquivo: true }).valorDoServico).toBe('R$ 100,00 (estimado)')
  })

  it('versão dupla: uma linha com o valor do serviço somado', () => {
    const etapa1 = item('simples', 'ja', ['pt'], { dupla: { grupo: 'g', etapa: 1 }, nomesArquivos })
    const etapa2 = item('simples', 'pt', ['zh'], { dupla: { grupo: 'g', etapa: 2 } })
    const s = servico({ itens: [etapa1, etapa2], valorPorArquivo: true, arquivosComValor: [tabela] })
    expect(s).toMatchObject({ arquivos: nomesArquivos, valorDoServico: 'R$ 200,00' })
  })

  it('2 idiomas de destino ou "+ idioma" (T-175, R2): só os nomes e o "Valor:" do serviço, soma dos idiomas', () => {
    const dois = item('simples', 'pt', ['en', 'es'], { nomesArquivos })
    expect(servico({ itens: [dois], ...comValor })).toMatchObject({
      arquivos: nomesArquivos,
      valorDoServico: 'R$ 300,00',
    })
    const principal = simples({ nomesArquivos })
    const extra = item('simples', 'es', ['pt'], { origemExtraDe: principal.id })
    const s = servico({ itens: [principal, extra], ...comValor, subtotais: [30000, 100] })
    expect(s).toMatchObject({ arquivos: nomesArquivos, valorDoServico: 'R$ 301,00' })
  })

  it('2 idiomas com opções: só os nomes, sem repetir o "Valor:" da opção', () => {
    const c = conteudoDoWord({
      itens: [item('simples', 'pt', ['en', 'es'], { nomesArquivos }), item('juramentada', 'en', ['pt'])],
      ...comValor,
      subtotais: [30000, 40000],
      comOpcoes: true,
      opcoes: [
        { bruto: 30000, total: 30000, prazo },
        { bruto: 40000, total: 40000, prazo },
      ],
    })
    expect(c.servicos[0]).toMatchObject({ arquivos: nomesArquivos, valorDoServico: null })
    expect(c.servicos[0].opcao?.valores).toEqual([{ rotulo: 'Valor:', valor: 'R$ 300,00', riscado: false }])
  })

  it('com opções: os arquivos com valor; o serviço sem tabela não repete o valor da opção', () => {
    const c = conteudoDoWord({
      itens: [simples({ nomesArquivos }), item('juramentada', 'en', ['pt'])],
      ...comValor,
      subtotais: [30000, 40000],
      comOpcoes: true,
      opcoes: [
        { bruto: 30000, total: 30000, prazo },
        { bruto: 40000, total: 40000, prazo },
      ],
    })
    expect(c.servicos[0].arquivos).toEqual(comOsValores)
    expect(c.servicos.map((s) => s.valorDoServico)).toEqual([null, null])
  })

  it('com desconto: total riscado e com desconto como hoje; os arquivos sem desconto', () => {
    const entrada = { bruto: 30000, total: 27000, desconto: 3000 }
    const c = conteudoDoWord({ itens: [simples({ nomesArquivos })], ...comValor, ...entrada })
    expect(c.servicos[0].arquivos).toEqual(comOsValores)
    expect(c.valores.map((v) => v.valor)).toEqual(['R$ 300,00', 'R$ 270,00'])
  })

  it('arquivo sem nome: nunca "• : R$"; sai o valor do serviço', () => {
    const s = servico({
      itens: [simples({ nomesArquivos: ['contrato.pdf'] })],
      ...comValor,
      arquivosComValor: [[tabela[0], { nome: '  ', valor: 18000 }]],
    })
    expect(s).toMatchObject({ arquivos: ['contrato.pdf'], valorDoServico: 'R$ 300,00' })
  })
})

describe('prévia e assinatura (R13, R4)', () => {
  it('a prévia e a assinatura passam como vieram; cargo ausente vira aviso', () => {
    const c = conteudoDoWord(
      { itens: [simples()] },
      {
        previa: 'Orçamento prévio, considerando 3 páginas previstas.',
        assinatura: { nome: 'Bruno Lima', cargo: null, temImagem: true, avisos: ['cargo_nao_configurado'] },
      },
    )
    expect(c.previa).toBe('Orçamento prévio, considerando 3 páginas previstas.')
    expect(c.assinatura).toEqual({ nome: 'Bruno Lima', cargo: null, temImagem: true })
    expect(c.avisos).toEqual(['cargo_nao_configurado'])
    expect(textoDoAvisoDoWord('cargo_nao_configurado', c)).toBe('Cargo de Bruno Lima não configurado em Configurações.')
    expect(textoDoAvisoDoWord('imagem_ilegivel', c)).toBe(
      'Imagem da assinatura de Bruno Lima não pôde ser lida: o Word saiu sem ela. Troque a imagem em Configurações.',
    )
  })

  it('no PDF (T-67, R9): os mesmos avisos falam do PDF, mais o do cabeçalho', () => {
    const c = conteudoDoWord({ itens: [simples()] })
    expect(textoDoAvisoDoWord('pix_nao_configurado', c, 'pdf')).toBe(
      'Chave Pix não configurada: o PDF saiu sem a linha do Pix.',
    )
    expect(textoDoAvisoDoWord('imagem_ilegivel', c, 'pdf')).toBe(
      'Imagem da assinatura de Ana Souza não pôde ser lida: o PDF saiu sem ela. Troque a imagem em Configurações.',
    )
    expect(textoDoAvisoDoWord('cargo_nao_configurado', c, 'pdf')).toBe(
      'Cargo de Ana Souza não configurado em Configurações.',
    )
    expect(textoDoAvisoDoWord('cabecalho_ilegivel', c, 'pdf')).toBe(
      'Cabeçalho do modelo de Word não pôde ser lido: o PDF saiu sem ele. Troque o modelo em Configurações.',
    )
  })
})

describe('extras em linha própria e urgência (T-175, R1)', () => {
  const tabela = [
    { nome: 'contrato.pdf', valor: 12000 },
    { nome: 'certidão.pdf', valor: 18000 },
  ]
  const nomesArquivos = ['contrato.pdf', 'certidão.pdf']
  const juramentada = (meio: 'correios' | 'motoboy' = 'correios') =>
    item('juramentada', 'en', ['pt'], {
      quantidadeArquivos: 2,
      nomesArquivos,
      entrega: 'fisico',
      extras: { ...item('juramentada').extras, envio: { meio, valor: 3000 } },
    })
  const linhas = (...x: [string, number][]) => [
    x.map(([tipo, centavos]) => ({ tipo: tipo as 'servico', destino: null, centavos })),
  ]
  const base = {
    valorPorArquivo: true,
    arquivosComValor: [tabela],
    subtotais: [33000],
    linhasDosItens: linhas(['servico', 30000], ['envio', 3000]),
    bruto: 33000,
    total: 33000,
  }
  const prazo = { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false }

  it('o envio sai em linha própria depois dos arquivos; arquivos + envio fecham com o total', () => {
    const c = conteudoDoWord({ itens: [juramentada()], ...base })
    expect(c.servicos[0].arquivos).toEqual(['contrato.pdf: R$ 120,00', 'certidão.pdf: R$ 180,00'])
    expect(c.servicos[0].extras).toEqual([{ rotulo: 'Envio por Correios', valor: 'R$ 30,00' }])
    expect(c.valores).toEqual([{ rotulo: 'Valor total:', valor: 'R$ 330,00', riscado: false }])
    expect(c.ajustes).toEqual([])
  })

  it('motoboy, CDT, apostilamento, reconhecimento e taxa de serviço: um por linha', () => {
    const c = conteudoDoWord({
      itens: [juramentada('motoboy')],
      ...base,
      subtotais: [40000],
      bruto: 40000,
      total: 40000,
      linhasDosItens: linhas(
        ['servico', 30000],
        ['cdt', 1000],
        ['apostila', 2000],
        ['reconhecimento', 1500],
        ['taxa_servico', 500],
        ['envio', 5000],
      ),
    })
    expect(c.servicos[0].extras.map((x) => `${x.rotulo}: ${x.valor}`)).toEqual([
      'CDT: R$ 10,00',
      'Apostilamento: R$ 20,00',
      'Reconhecimento de firma: R$ 15,00',
      'Taxa de serviço: R$ 5,00',
      'Envio por Motoboy: R$ 50,00',
    ])
  })

  it('extra com valor zero não sai', () => {
    const c = conteudoDoWord({
      itens: [juramentada()],
      ...base,
      subtotais: [30000],
      bruto: 30000,
      total: 30000,
      linhasDosItens: linhas(['servico', 30000], ['envio', 0]),
    })
    expect(c.servicos[0].extras).toEqual([])
  })

  it('serviço sem tabela: "Valor:" do serviço sem os extras, e os extras em linhas', () => {
    const c = conteudoDoWord({ itens: [juramentada()], ...base, arquivosComValor: [] })
    expect(c.servicos[0]).toMatchObject({
      arquivos: nomesArquivos,
      valorDoServico: 'R$ 300,00',
      extras: [{ rotulo: 'Envio por Correios', valor: 'R$ 30,00' }],
    })
  })

  it('urgência: linha própria antes do total (padrão e coordenação), não sobre o envio', () => {
    const urgente = {
      ...base,
      urgente: true,
      urgenciaPct: 2000,
      urgenciaValor: 6000,
      bruto: 39000,
      total: 39000,
    }
    for (const layout of ['padrao', 'coordenacao'] as const) {
      const c = conteudoDoWord({ itens: [juramentada()], ...urgente }, { layout })
      expect(c.ajustes).toEqual([{ rotulo: 'Taxa de urgência (20%):', valor: 'R$ 60,00', riscado: false }])
      expect(c.valores[0].valor).toBe('R$ 390,00')
    }
  })

  it('T-180: complemento do valor mínimo em linha própria, antes da urgência, nos dois modelos', () => {
    for (const layout of ['padrao', 'coordenacao'] as const) {
      const c = conteudoDoWord(
        {
          itens: [juramentada()],
          ...base,
          minimoValor: 10000,
          urgente: true,
          urgenciaPct: 2000,
          urgenciaValor: 6000,
          bruto: 49000,
          total: 49000,
        },
        { layout },
      )
      expect(c.ajustes).toEqual([
        { rotulo: 'Complemento do valor mínimo:', valor: 'R$\u00a0100,00', riscado: false },
        { rotulo: 'Taxa de urgência (20%):', valor: 'R$\u00a060,00', riscado: false },
      ])
    }
    expect(
      conteudoDoWord({ itens: [juramentada()], ...base, valorPorArquivo: false, minimoValor: 10000 }).ajustes,
    ).toEqual([])
  })

  it('sem valor por arquivo: nada de extras nem ajustes; o conteúdo é o de hoje', () => {
    const c = conteudoDoWord({
      itens: [juramentada()],
      ...base,
      valorPorArquivo: false,
      arquivosComValor: [],
      urgente: true,
      urgenciaPct: 2000,
      urgenciaValor: 6000,
      bruto: 39000,
      total: 39000,
    })
    expect(c.servicos[0]).toMatchObject({ arquivos: nomesArquivos, valorDoServico: null, extras: [] })
    expect(c.ajustes).toEqual([])
    expect(c.valores).toEqual([{ rotulo: 'Valor total:', valor: 'R$ 390,00', riscado: false }])
  })

  it('com opções: extras do serviço e urgência na própria opção; só no modo por arquivo', () => {
    const entrada = {
      itens: [juramentada(), item('juramentada', 'en', ['pt'])],
      ...base,
      subtotais: [33000, 20000],
      linhasDosItens: [linhas(['servico', 30000], ['envio', 3000])[0], linhas(['servico', 20000])[0]],
      urgente: true,
      urgenciaPct: 2000,
      comOpcoes: true,
      opcoes: [
        { bruto: 39000, total: 39000, urgencia: 6000, prazo },
        { bruto: 24000, total: 24000, urgencia: 4000, prazo },
      ],
    }
    const c = conteudoDoWord(entrada)
    expect(c.ajustes).toEqual([])
    expect(c.servicos[0].extras).toEqual([{ rotulo: 'Envio por Correios', valor: 'R$ 30,00' }])
    expect(c.servicos[0].opcao?.valores).toEqual([
      { rotulo: 'Taxa de urgência (20%):', valor: 'R$ 60,00', riscado: false },
      { rotulo: 'Valor:', valor: 'R$ 390,00', riscado: false },
    ])
    expect(c.servicos[1].opcao?.valores.map((v) => v.rotulo)).toEqual(['Taxa de urgência (20%):', 'Valor:'])
    const semArquivo = conteudoDoWord({ ...entrada, valorPorArquivo: false })
    expect(semArquivo.servicos[0].opcao?.valores).toEqual([{ rotulo: 'Valor:', valor: 'R$ 390,00', riscado: false }])
    expect(semArquivo.servicos[0].extras).toEqual([])
  })
})

describe('T-180: complemento do mínimo dentro da opção', () => {
  const prazo = { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false }
  it('sai antes da urgência e do valor, só no modo por arquivo', () => {
    const entrada = {
      itens: [item('juramentada', 'fr', ['pt']), item('juramentada', 'en', ['pt'])],
      comOpcoes: true,
      valorPorArquivo: true,
      urgente: true,
      urgenciaPct: 2000,
      opcoes: [
        { bruto: 21600, total: 21600, urgencia: 1600, minimo: 10000, prazo },
        { bruto: 20000, total: 20000, prazo },
      ],
    }
    const c = conteudoDoWord(entrada)
    expect(c.servicos[0].opcao?.valores).toEqual([
      { rotulo: 'Complemento do valor mínimo:', valor: 'R$\u00a0100,00', riscado: false },
      { rotulo: 'Taxa de urgência (20%):', valor: 'R$\u00a016,00', riscado: false },
      { rotulo: 'Valor:', valor: 'R$\u00a0216,00', riscado: false },
    ])
    expect(c.servicos[1].opcao?.valores.map((v) => v.rotulo)).toEqual(['Valor:'])
    const sem = conteudoDoWord({ ...entrada, valorPorArquivo: false })
    expect(sem.servicos[0].opcao?.valores.map((v) => v.rotulo)).toEqual(['Valor:'])
  })
})

describe('opção com valor estimado (T-175, R4)', () => {
  const estimado = item('simples', 'en', ['pt'], {
    quantidadeArquivos: 1,
    destinos: [
      {
        idioma: 'pt',
        preco: null,
        unidade: null,
        cotacao: { fornecedor: null, fornecedorValor: 5000, estimada: true },
      } as never,
    ],
  })
  const prazo = { tipo: 'ideal' as const, prazoDias: 2, prazo: null, prazoHora: null, soInterpretacao: false }
  const opcoes = [
    { bruto: 20000, total: 20000, prazo },
    { bruto: 30000, total: 30000, prazo },
  ]

  it('só a opção estimada ganha "(valor estimado, a confirmar)", também com desconto', () => {
    const itens = [estimado, item('juramentada', 'en', ['pt'], { quantidadeArquivos: 1 })]
    const c = conteudoDoWord({ itens, comOpcoes: true, opcoes })
    expect(c.servicos[0].opcao?.valores).toEqual([
      { rotulo: 'Valor:', valor: 'R$ 200,00 (valor estimado, a confirmar)', riscado: false },
    ])
    expect(c.servicos[1].opcao?.valores).toEqual([{ rotulo: 'Valor:', valor: 'R$ 300,00', riscado: false }])
    const comDesconto = conteudoDoWord({
      itens,
      comOpcoes: true,
      descontoAtivo: true,
      opcoes: [{ bruto: 20000, total: 18000, prazo }, opcoes[1]],
    })
    expect(comDesconto.servicos[0].opcao?.valores).toEqual([
      { rotulo: 'Valor:', valor: 'R$ 200,00', riscado: true },
      { rotulo: 'Valor com desconto:', valor: 'R$ 180,00 (valor estimado, a confirmar)', riscado: false },
    ])
  })
})
