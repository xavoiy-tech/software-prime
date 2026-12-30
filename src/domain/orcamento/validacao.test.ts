import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, contexto, item, itemCompleto, orcamento, PADROES_CARTORIO } from '@/testes/orcamento'
import { EXTRAS_VAZIOS, type ItemOrcamento } from './item'
import {
  bloqueioDoOrcamento,
  FALTA_OPCAO_PELA_METADE,
  faltaAoSalvar,
  faltaDeValores,
  faltaDoItem,
  orcamentoCompleto,
  type PadroesDoCartorio,
  soInterpretacao,
} from './validacao'

const cat = catalogoDeTeste()
const regras = { catalogo: cat, padroesCartorio: PADROES_CARTORIO }
const falta1 = (it: ItemOrcamento) => faltaDoItem([it], 0, cat)
const valores1 = (it: ItemOrcamento, padroes: PadroesDoCartorio = PADROES_CARTORIO) =>
  faltaDeValores([it], 0, { catalogo: cat, padroesCartorio: padroes })
const interpretacao = (resto: Partial<ItemOrcamento> = {}) =>
  item('interpretacao', 'en', ['pt'], {
    eventos: [{ data: '2026-12-07', inicio: '09:00', fim: '17:00' }],
    ...resto,
  })

describe('faltas do item (R24)', () => {
  it('item completo não tem falta', () => {
    expect(falta1(itemCompleto('simples', 'en', ['pt']))).toBeNull()
    expect(falta1(itemCompleto('juramentada', 'en', ['pt']))).toBeNull()
    expect(falta1(interpretacao())).toBeNull()
  })
  it('mensagem igual à do protótipo, formatação antes do idioma', () => {
    expect(falta1(item('simples'))).toEqual({
      mensagem: '1. Tradução Simples: escolha a formatação',
      campo: { nome: 'formatacao', item: 0 },
    })
  })
  it('formatação em risco sem "Conferi"', () => {
    const it = itemCompleto('simples', 'en', ['pt'], { formatacao: 'nao_aplicavel', formatacaoEmRisco: true })
    expect(falta1(it)?.campo.nome).toBe('formatacaoConferida')
    expect(falta1({ ...it, formatacaoConferida: true })).toBeNull()
  })
  it('juramentada: entrega e depois envio', () => {
    const it = itemCompleto('juramentada', 'en', ['pt'], { entrega: null })
    expect(falta1(it)?.mensagem).toBe('1. Tradução Juramentada: escolha a entrega (Digital ou Físico)')
    const fisico = { ...it, entrega: 'fisico' as const }
    expect(falta1(fisico)?.campo.nome).toBe('envio')
    expect(falta1({ ...fisico, extras: { ...EXTRAS_VAZIOS, envio: { meio: 'correios', valor: null } } })).toBeNull()
  })
  it('origem: Revisão pede "o idioma"', () => {
    expect(falta1(itemCompleto('revisao', null, []))?.mensagem).toBe('1. Revisão: escolha o idioma')
    expect(falta1(itemCompleto('simples', null, ['pt']))?.mensagem).toBe(
      '1. Tradução Simples: escolha o idioma de origem',
    )
  })
  it('destinos com caixa vazia apontam a caixa', () => {
    expect(falta1(itemCompleto('simples', 'en', ['pt', null as unknown as string]))?.campo).toEqual({
      nome: 'destino',
      item: 0,
      alvo: 1,
    })
  })
  it('evento sem horário de término aponta o dia certo', () => {
    const it = interpretacao({
      eventos: [
        { data: '2026-12-07', inicio: '09:00', fim: '17:00' },
        { data: '2026-12-08', inicio: '09:00', fim: null },
      ],
    })
    expect(falta1(it)).toEqual({
      mensagem: '1. Interpretação: informe o horário de término do dia 2 do evento',
      campo: { nome: 'eventoFim', item: 0, posicao: 1 },
    })
    expect(falta1(interpretacao({ eventos: [] }))?.campo.nome).toBe('eventoData')
  })
  it('vídeo: quantidade, duração e legenda', () => {
    const vid = itemCompleto('video', 'en', ['pt'], { quantidadeArquivos: null, videos: [] })
    expect(falta1(vid)?.campo.nome).toBe('quantidadeVideos')
    const comQtd = { ...vid, quantidadeArquivos: 2, videos: [{ duracaoSeg: 60 }, { duracaoSeg: 0 }] }
    expect(falta1(comQtd)?.mensagem).toBe('1. Tradução de Vídeo: informe a duração do vídeo 2')
    const ok = { ...comQtd, videos: [{ duracaoSeg: 60 }, { duracaoSeg: 30 }] }
    expect(falta1(ok)).toBeNull()
    expect(falta1({ ...ok, legenda: true })?.campo.nome).toBe('legendaTipo')
  })
  it('legenda na Tradução Simples com mídia: tipo e minutos', () => {
    const it = itemCompleto('simples', 'en', ['pt'], { legenda: true, temArquivoDeMidia: true })
    expect(falta1(it)?.campo.nome).toBe('legendaTipo')
    expect(falta1({ ...it, legendaTipo: 'srt' })?.campo.nome).toBe('minutosLegenda')
    expect(falta1({ ...it, legendaTipo: 'srt', minutosLegenda: 12 })).toBeNull()
  })
  it('palavras antes de arquivos; japonês dispensa palavras', () => {
    const it = itemCompleto('simples', 'en', ['pt'], { palavras: null, quantidadeArquivos: null })
    expect(falta1(it)?.campo.nome).toBe('palavras')
    expect(falta1({ ...it, idiomaOrigem: 'ja' })?.campo.nome).toBe('quantidadeArquivos')
  })
  it('nomes dos arquivos, salvo "mesmo arquivo"', () => {
    const rev = itemCompleto('revisao', 'en', [])
    const sim = itemCompleto('simples', 'en', ['pt'], { nomesArquivos: [' '], quantidadeArquivos: null })
    expect(faltaDoItem([rev, sim], 1, cat)?.campo.nome).toBe('quantidadeArquivos')
    expect(faltaDoItem([rev, { ...sim, mesmoArquivoAnterior: true }], 1, cat)).toBeNull()
    expect(faltaDoItem([rev, { ...sim, quantidadeArquivos: 1 }], 1, cat)?.mensagem).toBe(
      '2. Tradução Simples: informe os nomes dos arquivos',
    )
  })
  it('Apostilamento não pede idioma, palavras nem nomes', () => {
    expect(falta1(item('apostilamento', null, [], { quantidadeArquivos: 2 }))).toBeNull()
  })
})

describe('valores do item (R25)', () => {
  it('preço zero falta, com o par na mensagem', () => {
    const it = itemCompleto('simples', 'en', ['pt'])
    it.destinos[0].preco = 0
    expect(valores1(it)).toEqual({
      mensagem: 'Valores: informe o valor de Tradução Simples (Inglês → Português)',
      campo: { nome: 'preco', item: 0 },
    })
  })
  it('com 2+ destinos, aponta o alvo', () => {
    const it = itemCompleto('simples', 'en', ['pt', 'es'])
    it.destinos[1].preco = null
    expect(valores1(it)?.campo).toEqual({ nome: 'preco', item: 0, alvo: 1 })
    expect(valores1(it)?.mensagem).toBe('Valores: informe o valor de Tradução Simples (Inglês → Espanhol)')
  })
  it('legendagem marcada em destino de cotação (italiano, alemão, japonês) pede o valor da legendagem (T-174)', () => {
    for (const [de, para] of [
      ['it', 'pt'],
      ['pt', 'de'],
      ['ja', 'pt'],
    ] as const) {
      const it = itemCompleto('simples', de, [para], { legenda: true, temArquivoDeMidia: true })
      it.destinos[0].preco = null
      // Com valor do fornecedor ou da equipe, mas sem o valor da legendagem: falta.
      it.destinos[0].cotacao = { fornecedorValor: 500, estimada: false, comFornecedor: true }
      expect(valores1(it)?.mensagem).toContain('Valores: informe o valor da legendagem')
      expect(valores1(it)?.campo).toEqual({ nome: 'precoLegenda', item: 0 })
      it.destinos[0].precoLegendaMinuto = 0
      expect(valores1(it)?.campo.nome).toBe('precoLegenda')
      it.destinos[0].precoLegendaMinuto = 500
      expect(valores1(it)).toBeNull()
    }
  })
  it('sem legendagem marcada, destino de cotação com valor do fornecedor não pede nada (T-174)', () => {
    const it = itemCompleto('simples', 'ja', ['pt'])
    it.destinos[0].preco = null
    it.destinos[0].cotacao = { fornecedorValor: 500, estimada: false, comFornecedor: true }
    expect(valores1(it)).toBeNull()
  })
  it('destino de cotação não pede preço', () => {
    const it = itemCompleto('simples', 'en', ['es', 'ja'])
    it.destinos[1].preco = null
    expect(valores1(it)).toBeNull()
  })
  it('vídeo: preço do vídeo e da legendagem', () => {
    const it = itemCompleto('video', 'en', ['pt'], { legenda: true })
    expect(valores1(it)?.campo.nome).toBe('precoVideo')
    it.destinos[0].precoVideo = 500
    expect(valores1(it)?.mensagem).toBe('Valores: informe o valor da legendagem (Inglês → Português)')
  })
  it('preço da formatação', () => {
    const it = itemCompleto('simples', 'en', ['pt'], { formatacao: 'diagramacao' })
    expect(valores1(it)?.mensagem).toBe('Valores: informe o valor de Diagramação')
    expect(valores1({ ...it, formatacao: 'imagens_diagramadas' })?.mensagem).toBe(
      'Valores: informe o valor de Imagens diagramadas',
    )
    expect(valores1({ ...it, precoFormatacao: 1500 })).toBeNull()
  })
  describe('extras da juramentada', () => {
    const jur = (extras: Partial<typeof EXTRAS_VAZIOS>) =>
      itemCompleto('juramentada', 'en', ['pt'], { extras: { ...EXTRAS_VAZIOS, ...extras } })
    it('padrão do cartório preenchido: apostila e reconhecimento não faltam', () => {
      const it = jur({ apostila: { valorUnitario: null }, reconhecimento: { valorUnitario: null }, taxaServico: 0 })
      expect(valores1(it)).toBeNull()
    })
    it('padrão vazio: faltam', () => {
      const it = jur({ apostila: { valorUnitario: null }, taxaServico: 0 })
      expect(valores1(it, { apostila: null, reconhecimento: null })?.mensagem).toBe(
        'Valores: informe o valor do apostilamento por arquivo',
      )
      const rec = jur({ reconhecimento: { valorUnitario: null }, taxaServico: 0 })
      expect(valores1(rec, { apostila: null, reconhecimento: null })?.campo.nome).toBe('reconhecimento')
    })
    it('CDT pede o valor total; algum extra pede a taxa de serviço', () => {
      expect(valores1(jur({ cdt: { valorTotal: null } }))?.mensagem).toBe('Valores: informe o valor total do CDT')
      expect(valores1(jur({ cdt: { valorTotal: 9000 } }))?.campo.nome).toBe('taxaServico')
      expect(valores1(jur({ etiqueta: true }))).toBeNull()
    })
  })
  it('Apostilamento avulso: taxa nula falta, taxa zero não', () => {
    const apo = (taxaServico: number | null) =>
      item('apostilamento', null, [], { apostilamento: { quantidade: 1, valorCartorio: null, taxaServico } })
    expect(valores1(apo(null))?.mensagem).toBe('Valores: informe a taxa de serviço do apostilamento')
    expect(valores1(apo(0))).toBeNull()
    expect(valores1(apo(0), { apostila: null, reconhecimento: null })?.mensagem).toBe(
      'Valores: informe o valor do cartório por apostila',
    )
  })
})

describe('ao salvar (R26)', () => {
  const salvar = (resto: Parameters<typeof orcamento>[1], itens = [itemCompleto('simples', 'en', ['pt'])]) =>
    faltaAoSalvar(orcamento(itens, resto), regras)
  it('orçamento completo salva', () => {
    expect(salvar({})).toBeNull()
  })
  it('cliente, tipo do cliente novo e consultor', () => {
    expect(salvar({ cliente: { id: null, nome: ' ', tipo: null } })?.campo.nome).toBe('cliente')
    expect(salvar({ cliente: { id: null, nome: 'Novo', tipo: null } })?.campo.nome).toBe('clienteTipo')
    expect(salvar({ consultorId: null })?.mensagem).toBe('Informe o consultor')
  })
  it('PJ e agência sem solicitante faltam; PF não', () => {
    expect(salvar({ solicitante: null })?.mensagem).toBe('Cliente pessoa jurídica: informe o nome do solicitante')
    expect(salvar({ solicitante: '', cliente: { id: 'c', nome: 'Ag', tipo: 'agencia' } })?.campo.nome).toBe(
      'solicitante',
    )
    expect(salvar({ solicitante: null, cliente: { id: 'c', nome: 'Maria', tipo: 'pf' } })).toBeNull()
  })
  it('sem serviço', () => {
    expect(salvar({}, [])?.mensagem).toBe('Marque pelo menos um serviço')
  })
  it('prazo, tipo e prazo ao cliente (sem opções)', () => {
    expect(salvar({ prazo: { tipo: 'ideal', data: null, dataCliente: null } })?.campo.nome).toBe('prazo')
    expect(salvar({ prazo: { tipo: null, data: '2026-12-10', dataCliente: null } })?.campo.nome).toBe('prazoTipo')
    expect(salvar({ prazo: { tipo: 'fatal', data: '2026-12-10', dataCliente: null } })?.campo.nome).toBe('prazoCliente')
    expect(salvar({ prazo: { tipo: 'data', data: '2026-12-10', dataCliente: null } })).toBeNull()
    const duas = [itemCompleto('simples', 'en', ['pt']), itemCompleto('certificada', 'en', ['pt'])]
    expect(
      salvar({ comOpcoes: true, prazo: { tipo: 'ideal', data: '2026-12-10', dataCliente: null } }, duas),
    ).toBeNull()
  })
  it('só Interpretação dispensa o prazo', () => {
    const p = { prazo: { tipo: null, data: null, dataCliente: null } }
    expect(salvar(p, [interpretacao()])).toBeNull()
    expect(salvar(p, [interpretacao(), itemCompleto('simples', 'en', ['pt'])])?.campo.nome).toBe('prazo')
  })
  it('faltas do item vêm antes dos valores', () => {
    const it = itemCompleto('simples', 'en', ['pt'], { palavras: null })
    it.destinos[0].preco = null
    expect(salvar({}, [it])?.campo.nome).toBe('palavras')
  })
  it('valores não são conferidos quando falta página da formatação', () => {
    const it = itemCompleto('simples', 'en', ['pt'], { formatacao: 'diagramacao', paginas: null })
    it.destinos[0].preco = null
    expect(salvar({}, [it])).toEqual({
      mensagem: 'Tradução Simples: informe a quantidade de páginas e de arquivos (Diagramação)',
      campo: { nome: 'paginas', item: 0 },
    })
    expect(salvar({}, [{ ...it, paginas: 3 }])?.campo.nome).toBe('preco')
  })
  it('quantidades da formatação', () => {
    const base = itemCompleto('simples', 'en', ['pt'], { precoFormatacao: 1000 })
    expect(salvar({}, [{ ...base, formatacao: 'imagens_diagramadas', imagens: 4 }])).toBeNull()
    expect(
      salvar({}, [{ ...base, formatacao: 'imagens_diagramadas', imagens: 4, formatacaoTodosArquivos: false }])
        ?.mensagem,
    ).toBe('Tradução Simples: informe quantos arquivos têm imagens diagramadas')
    expect(salvar({}, [{ ...base, formatacao: 'imagens_texto_corrido' }])?.mensagem).toBe(
      'Tradução Simples: informe a quantidade de imagens',
    )
  })
  it('De = Para recusado', () => {
    expect(salvar({}, [itemCompleto('simples', 'en', ['pt', 'en'])])).toEqual({
      mensagem: 'Tradução Simples: os idiomas De e Para precisam ser diferentes',
      campo: { nome: 'destino', item: 0, alvo: 1 },
    })
  })
  it('item "+ idioma" herda do principal e não cobra a formatação de novo', () => {
    const principal = itemCompleto('simples', 'en', ['pt'], {
      formatacao: 'diagramacao',
      paginas: 3,
      precoFormatacao: 1500,
    })
    const filho = item('simples', 'es', [], { origemExtraDe: principal.id, palavras: 200 })
    filho.destinos[0].preco = 100
    expect(salvar({}, [principal, filho])).toBeNull()
  })
})

describe('bloqueio (R27, R32) e completo (R28)', () => {
  const ok = () => orcamento([itemCompleto('simples', 'en', ['pt'])])
  it('orçamento completo não tem bloqueio', () => {
    const o = ok()
    expect(bloqueioDoOrcamento(o, contexto(o))).toBeNull()
  })
  it('opção com outra etapa ou outro idioma de origem fora dela bloqueia; sem opções, não (T-196)', () => {
    const etapa = (n: 1 | 2, de: string, para: string) =>
      itemCompleto('juramentada', de, [para], { dupla: { grupo: 'g', etapa: n } })
    const principal = itemCompleto('simples', 'en', ['pt'])
    const outroIdioma = itemCompleto('simples', 'es', ['pt'], { origemExtraDe: principal.id })
    for (const ligados of [
      [etapa(1, 'fr', 'pt'), etapa(2, 'pt', 'en')],
      [principal, outroIdioma],
    ]) {
      const o = orcamento([...ligados, itemCompleto('certificada', 'en', ['pt'])])
      expect(bloqueioDoOrcamento(o, contexto(o))).toBeNull()
      const comOpcoes = { ...o, comOpcoes: true }
      expect(bloqueioDoOrcamento(comOpcoes, contexto(o))).toBe(FALTA_OPCAO_PELA_METADE)
    }
    const soltos = orcamento([itemCompleto('simples', 'en', ['pt']), itemCompleto('certificada', 'en', ['pt'])])
    expect(bloqueioDoOrcamento({ ...soltos, comOpcoes: true }, contexto(soltos))).toBeNull()
  })
  it('total zero bloqueia', () => {
    const o = ok()
    expect(bloqueioDoOrcamento(o, contexto(o, { total: 0 }))?.mensagem).toBe('Valores: o valor total está zerado')
  })
  it('item com subtotal zero bloqueia', () => {
    const o = ok()
    expect(bloqueioDoOrcamento(o, contexto(o, { subtotais: [0] }))?.mensagem).toBe(
      'Valores: Tradução Simples está sem valor',
    )
  })
  it('valor por arquivo com total ajustado à mão bloqueia', () => {
    const o = { ...ok(), valorPorArquivo: true, totalManual: 9990 }
    expect(bloqueioDoOrcamento(o, contexto(o))?.campo.nome).toBe('totalManual')
    expect(bloqueioDoOrcamento({ ...o, totalManual: 10000 }, contexto(o))).toBeNull()
  })
  it('sem condição de pagamento bloqueia', () => {
    const o = { ...ok(), condicaoPagamento: ' ' }
    expect(bloqueioDoOrcamento(o, contexto(o))?.mensagem).toBe('Valores: escolha a condição de pagamento')
  })
  it('forma de pagamento só quando o modelo pede e o cliente não é PF', () => {
    const o = { ...ok(), formaPagamento: null }
    expect(bloqueioDoOrcamento(o, contexto(o))).toBeNull()
    expect(bloqueioDoOrcamento(o, contexto(o), { exigeFormaPagamento: true })?.campo.nome).toBe('formaPagamento')
    const pf = { ...o, cliente: { id: 'c', nome: 'Maria', tipo: 'pf' as const } }
    expect(bloqueioDoOrcamento(pf, contexto(pf), { exigeFormaPagamento: true })).toBeNull()
  })
  it('cotação sem valor ao cliente bloqueia (ex.: fornecedor em outra moeda)', () => {
    const it = itemCompleto('simples', 'en', ['ja'])
    it.destinos[0].cotacao = { fornecedorValor: 500, estimada: false }
    const o = orcamento([it])
    expect(bloqueioDoOrcamento(o, contexto(o))).toBeNull()
    expect(bloqueioDoOrcamento(o, contexto(o, { valorAoClienteDaCotacao: () => null }))).toEqual({
      mensagem: 'Valores: informe o valor do fornecedor de Versão dupla Simples (Inglês → Japonês)',
      campo: { nome: 'cotacao', item: 0, alvo: 0 },
    })
  })
  it('completo: cliente, consultor e prazo; Interpretação dispensa prazo', () => {
    expect(orcamentoCompleto(ok())).toBe(true)
    expect(orcamentoCompleto({ ...ok(), consultorId: null })).toBe(false)
    expect(orcamentoCompleto({ ...ok(), cliente: { id: null, nome: '', tipo: null } })).toBe(false)
    const semPrazo = { ...ok(), prazo: { tipo: null, data: null, dataCliente: null } }
    expect(orcamentoCompleto(semPrazo)).toBe(false)
    expect(orcamentoCompleto({ ...semPrazo, itens: [interpretacao()] })).toBe(true)
    expect(soInterpretacao([])).toBe(false)
  })
})

describe('valor do envio (T-193)', () => {
  const comEnvio = (entrega: 'fisico' | 'digital', valor: number | null) =>
    orcamento([
      itemCompleto('juramentada', 'en', ['pt'], {
        entrega,
        extras: { ...EXTRAS_VAZIOS, envio: { meio: 'correios', valor } },
      }),
    ])

  it('em branco não barra o "Salvar", mas impede o "Pronto para envio"', () => {
    const o = comEnvio('fisico', null)
    expect(faltaAoSalvar(o, contexto(o))).toBeNull()
    expect(bloqueioDoOrcamento(o, contexto(o))?.campo).toEqual({ nome: 'envioValor', item: 0 })
  })

  it('zero vale; Digital sem extras não pede envio', () => {
    for (const o of [comEnvio('fisico', 0), comEnvio('digital', null)])
      expect(bloqueioDoOrcamento(o, contexto(o))).toBeNull()
  })
})
