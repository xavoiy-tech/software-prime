import { describe, expect, it } from 'vitest'
import { criarCalendario } from './diasUteis'
import {
  conferirEmissaoDaJanela,
  dadosDaEmissao,
  descricaoSugeridaDaNota,
  documentoDaEmissao,
  itemDaDescricaoDaNota,
  MSG_ESCOLHA_A_PARCELA,
  modoInicialDaEmissao,
  OPCOES_DE_PENDENCIA,
  parcelaInicialDaEmissao,
  tipoDaNota,
  totaisDaNota,
} from './emissaoDaNota'
import { type JobParaFaturar, listasAFaturar, MSG_EMISSAO } from './faturamento'
import { IMPOSTO_PADRAO_INICIAL, type NotaEmVigor } from './financeiro'
import { formatarDinheiro } from './formato'
import { type CatalogoIdiomas, novoItem } from './orcamento/item'
import { condicaoDoJob } from './recebimentos'

const HOJE = '2026-12-10'
const cal = criarCalendario()
const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })

const catalogo: CatalogoIdiomas = new Map([
  ['pt', { nome: 'Português', orcaInterno: true, contaPalavras: true }],
  ['en', { nome: 'Inglês', orcaInterno: true, contaPalavras: true }],
  ['es', { nome: 'Espanhol', orcaInterno: true, contaPalavras: true }],
])

/** Job base: PJ liberado em 07/12, R$ 100,00, nota por job, ainda sem nota. */
function job(id: string, extra: Partial<JobParaFaturar> = {}): JobParaFaturar {
  return {
    id,
    clienteId: 'c1',
    ativo: true,
    total: brl(10000),
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: '2026-12-07',
    nota: null,
    ...extra,
  }
}
const d306090 = { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] }
const notaDaParcela = (id: string, parcelaNumero: number | null): NotaEmVigor => ({
  id,
  parcelaNumero,
  emissao: '2026-12-08',
  vencimento: null,
})
/** Já na lista de "A faturar", como a janela recebe. */
const naLista = (...jobs: JobParaFaturar[]) => listasAFaturar(jobs, HOJE, cal).porJob
const em306090 = (id: string, extra: Partial<JobParaFaturar> = {}) =>
  job(id, { total: brl(300000), condicao: d306090, liberadoEm: '2026-11-05', ...extra })

describe('tipo, documento e como a janela abre (R10, P-09)', () => {
  it('"invoice" vira invoice; nota vira nota fiscal', () => {
    expect(tipoDaNota('nota')).toBe('nf')
    expect(tipoDaNota('invoice')).toBe('invoice')
    expect(documentoDaEmissao(naLista(job('a', { documentoFiscal: 'invoice' })))).toBe('invoice')
  })
  it('abre em nota única quando pode; só por parcela quando alguma parcela já tem nota', () => {
    expect(modoInicialDaEmissao(['unica', 'parcela'])).toBe('unica')
    expect(modoInicialDaEmissao(['unica'])).toBe('unica')
    expect(modoInicialDaEmissao(['parcela'])).toBe('parcela')
  })
  it('a parcela sugerida é a primeira sem nota', () => {
    const [j] = naLista(em306090('a', { notas: [notaDaParcela('n1', 1)], nota: { vencimento: null } }))
    expect(parcelaInicialDaEmissao(j)).toBe(2)
    expect(parcelaInicialDaEmissao(naLista(job('b'))[0])).toBe(1)
  })
})

describe('motivos da pendência (R6)', () => {
  it('quatro motivos, o último é "Outro"', () => {
    expect(OPCOES_DE_PENDENCIA.map((o) => o.valor)).toEqual(['pc', 'dados', 'aprov', 'outro'])
    expect(OPCOES_DE_PENDENCIA.map((o) => o.rotulo)).toEqual([
      'Aguardando pedido de compra',
      'Aguardando dados do cliente',
      'Aguardando aprovação da medição/valor pelo cliente',
      'Outro',
    ])
  })
})

describe('totais da nota com o imposto fixo (T-168; o que o passo 5 da T-155 usa)', () => {
  /** Nota fiscal (ou invoice) com os valores dados e o padrão de 18%. */
  const nota = (centavos: number[], documentoFiscal: 'nf' | 'invoice' | 'sem' = 'nf') =>
    totaisDaNota({ valores: centavos.map(brl), padraoPct: IMPOSTO_PADRAO_INICIAL, documentoFiscal })

  it('R$ 3.000,00 a 18%: bruto R$ 3.000,00, impostos R$ 540,00, líquido a pagar R$ 2.460,00', () => {
    expect(nota([300000])).toEqual({
      bruto: brl(300000),
      imposto: brl(54000),
      liquido: brl(246000),
      impostoPct: 1800,
      semImposto: null,
    })
  })
  it('invoice de empresa de fora: sem imposto, líquido igual ao bruto', () => {
    expect(nota([300000], 'invoice')).toEqual({
      bruto: brl(300000),
      imposto: brl(0),
      liquido: brl(300000),
      impostoPct: 0,
      semImposto: 'invoice',
    })
  })
  it('cliente "sem emissão" paga o imposto (P-168-02)', () => {
    expect(nota([100000], 'sem').imposto).toEqual(brl(18000))
  })
  it('nota por parcela: o imposto é sobre o valor da parcela (R$ 1.000,00 → R$ 180,00)', () => {
    expect(nota([100000])).toMatchObject({ bruto: brl(100000), imposto: brl(18000), liquido: brl(82000) })
  })
  it('centavos inteiros, meio centavo para cima', () => {
    expect(nota([25]).imposto).toEqual(brl(5)) // R$ 0,25 × 18% = 4,5 centavos, exatamente meio → R$ 0,05
    expect(nota([5]).imposto).toEqual(brl(1)) // 0,9 centavo
    expect(nota([3]).imposto).toEqual(brl(1)) // 0,54 centavo
    expect(nota([2]).imposto).toEqual(brl(0)) // 0,36 centavo
    expect(nota([1234567])).toMatchObject({ imposto: brl(222222), liquido: brl(1012345) }) // 2.222,2206
  })
  it('o padrão atual vale: mudar o padrão muda a nota (P-168-03)', () => {
    expect(totaisDaNota({ valores: [brl(300000)], padraoPct: 1600, documentoFiscal: 'nf' }).imposto).toEqual(brl(48000))
  })
  it('valor zero dá tudo zero', () => {
    expect(nota([0])).toMatchObject({ bruto: brl(0), imposto: brl(0), liquido: brl(0) })
  })
  it('nota do mês com vários jobs: o imposto sai do total da nota, uma vez (P-168-10)', () => {
    // 18% de R$ 204,50 = R$ 36,81. Somando job a job (R$ 18,41 + R$ 18,41) dariam R$ 36,82.
    const v = nota([10225, 10225])
    expect(v).toMatchObject({ bruto: brl(20450), imposto: brl(3681), liquido: brl(16769) })
    expect(v.liquido.centavos + v.imposto.centavos).toBe(v.bruto.centavos)
  })
  it('valor fora do real não entra em silêncio', () => {
    expect(() =>
      totaisDaNota({
        valores: [{ centavos: 100, moeda: 'USD' as never }],
        padraoPct: 1800,
        documentoFiscal: 'nf',
      }),
    ).toThrow()
  })
})

describe("dados da emissão: valor e vencimento sugerido (R5, R5', P-09 a P-11)", () => {
  it('liberado em 03/10, 30 dias: vence 02/11 (Finados, feriado), e a sugestão vai para 03/11', () => {
    const j = naLista(job('a', { liberadoEm: '2026-10-03' }))
    const d = dadosDaEmissao({ jobs: j, modo: 'unica', parcelaNumero: null, emissao: '2026-10-22', cal })
    expect(d.vencimentoSugerido).toBe('2026-11-03')
    expect(d.valores).toEqual([{ jobId: 'a', valor: brl(10000) }])
    expect(d.baseDoVencimento).toBe('Conta da entrega')
    expect(d.vencimentoDigitavel).toBe(true)
    expect(d.parcelasDaNotaUnica).toBeNull()
  })
  it('vencimento que cairia no sábado vai para a segunda', () => {
    // liberado em 05/11/2026 + 30 dias = 05/12/2026, que é sábado
    const j = naLista(job('a', { liberadoEm: '2026-11-05' }))
    const d = dadosDaEmissao({ jobs: j, modo: 'unica', parcelaNumero: null, emissao: '2026-11-06', cal })
    expect(d.vencimentoSugerido).toBe('2026-12-07')
  })
  it('cliente "conta da nota": a sugestão parte da data da nota', () => {
    const j = naLista(job('a', { liberadoEm: '2026-10-01', baseVencimento: 'nota' }))
    const d = dadosDaEmissao({ jobs: j, modo: 'unica', parcelaNumero: null, emissao: '2026-12-10', cal })
    expect(d.vencimentoSugerido).toBe('2027-01-11') // 10/12 + 30 = 09/01/2027 (sábado) → segunda 11/01
    expect(d.baseDoVencimento).toBe('Conta da nota')
  })
  it('"30 dias fora o mês" com cliente "conta da nota": nota única e por parcela contam da entrega (T-171)', () => {
    const condicao = { modo: 'nota' as const, dias: 30, foraOMes: true }
    const parcelas = [
      { numero: 1, dias: 30, valor: 100000 },
      { numero: 2, dias: 60, valor: 200000 },
    ]
    const j = naLista(em306090('a', { condicao, parcelas, liberadoEm: '2026-11-10', baseVencimento: 'nota' }))
    const unica = dadosDaEmissao({ jobs: j, modo: 'unica', parcelaNumero: null, emissao: '2026-12-10', cal })
    expect(unica.parcelasDaNotaUnica?.map((p) => p.vencimento)).toEqual(['2026-12-30', '2027-01-29'])
    expect(unica.vencimentoSugerido).toBe('2027-01-29')
    expect(unica.baseDoVencimento).toBe('Conta da entrega')
    const porParcela = dadosDaEmissao({ jobs: j, modo: 'parcela', parcelaNumero: 2, emissao: '2026-12-10', cal })
    expect(porParcela.vencimentoSugerido).toBe('2027-01-29')
    expect(porParcela.baseDoVencimento).toBe('Conta da entrega')
  })
  it('"30/60/90" de R$ 3.000,00, nota única: três parcelas de R$ 1.000,00 com o vencimento de cada, o da última gravado', () => {
    const j = naLista(em306090('a'))
    const d = dadosDaEmissao({ jobs: j, modo: 'unica', parcelaNumero: null, emissao: '2026-11-06', cal })
    expect(d.total).toEqual(brl(300000))
    expect(d.parcelasDaNotaUnica?.map((p) => [p.parcela.numero, p.parcela.valor, p.vencimento])).toEqual([
      [1, 100000, '2026-12-07'], // 05/11 + 30 = 05/12 (sábado)
      [2, 100000, '2027-01-04'], // + 60 = 04/01
      [3, 100000, '2027-02-03'], // + 90 = 03/02
    ])
    expect(d.vencimentoSugerido).toBe('2027-02-03')
    expect(d.vencimentoDigitavel).toBe(false)
  })
  it('só a parcela 1: valor de R$ 1.000,00 e vencimento daquela parcela, editável', () => {
    const j = naLista(em306090('a'))
    const d = dadosDaEmissao({ jobs: j, modo: 'parcela', parcelaNumero: 1, emissao: '2026-11-06', cal })
    expect(d.parcelaNumero).toBe(1)
    expect(d.valores).toEqual([{ jobId: 'a', valor: brl(100000) }])
    expect(d.total).toEqual(brl(100000))
    expect(d.vencimentoSugerido).toBe('2026-12-07')
    expect(d.vencimentoDigitavel).toBe(true)
    expect(d.parcelasDaNotaUnica).toBeNull()
  })
  it('a 2ª parcela depois da 1ª: o valor e o vencimento são os dela', () => {
    const j = naLista(em306090('a', { notas: [notaDaParcela('n1', 1)], nota: { vencimento: null } }))
    const d = dadosDaEmissao({ jobs: j, modo: 'parcela', parcelaNumero: 2, emissao: '2026-12-10', cal })
    expect(d.valores[0].valor).toEqual(brl(100000))
    expect(d.vencimentoSugerido).toBe('2027-01-04')
  })
  it('nota do mês: soma os jobs; nota por parcela não vale para mais de um job (a janela usa nota única)', () => {
    const mensal = { modo: 'mensal' as const, dias: 15, foraOMes: false }
    const j = listasAFaturar(
      [job('a', { condicao: mensal }), job('b', { condicao: mensal, total: brl(5000) })],
      HOJE,
      cal,
    ).mensais[0].jobs
    const d = dadosDaEmissao({ jobs: j, modo: 'parcela', parcelaNumero: 1, emissao: '2026-12-10', cal })
    expect(d.parcelaNumero).toBeNull()
    expect(d.total).toEqual(brl(15000))
  })
  it('sem data de emissão não há vencimento sugerido', () => {
    const d = dadosDaEmissao({ jobs: naLista(job('a')), modo: 'unica', parcelaNumero: null, emissao: null, cal })
    expect(d.vencimentoSugerido).toBeNull()
  })
})

describe('job marcado "cliente mensal" (T-88 B, P-30)', () => {
  const condicoes = new Map([
    ['d306090', { modo: 'nota' as const, dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] }],
  ])
  it('mesmo com a condição 30/60/90, vai para a nota do mês e não aceita parcelas', () => {
    const condicao = condicaoDoJob('d306090', null, condicoes, true)
    const { mensais, porJob } = listasAFaturar([job('m', { total: brl(300000), condicao })], HOJE, cal)
    expect(porJob).toEqual([])
    expect(mensais[0].jobs[0].parcelas).toHaveLength(1)
    expect(mensais[0].jobs[0].modos).toEqual(['unica'])
    const d = dadosDaEmissao({ jobs: mensais[0].jobs, modo: 'parcela', parcelaNumero: 1, emissao: '2026-12-10', cal })
    expect(d.parcelaNumero).toBeNull()
    expect(d.total).toEqual(brl(300000))
  })
  it('marcado "nota individual", as parcelas valem', () => {
    const condicao = condicaoDoJob('d306090', null, condicoes, false)
    const [j] = listasAFaturar([job('n', { total: brl(300000), condicao })], HOJE, cal).porJob
    expect(j.parcelas).toHaveLength(3)
  })
})

describe('conferir antes de registrar (R4, R6, R15)', () => {
  const pronta = (extra: Partial<Parameters<typeof conferirEmissaoDaJanela>[0]> = {}) => ({
    numero: '123',
    emissao: '2026-12-10' as const,
    vencimento: '2027-01-11' as const,
    modo: 'unica' as const,
    parcelaNumero: null,
    jobs: naLista(job('a')).map((j) => ({ ...j, pendenciaAberta: false })),
    ...extra,
  })

  it('emissão no futuro é recusada; emissão atrasada sugere o vencimento da própria emissão (P-44)', () => {
    expect(conferirEmissaoDaJanela(pronta({ emissao: '2027-01-05', hoje: '2026-12-10' }))).toContain(
      MSG_EMISSAO.emissaoFutura,
    )
    const j = naLista(job('a', { liberadoEm: '2026-10-21' }))
    const d = dadosDaEmissao({ jobs: j, modo: 'unica', parcelaNumero: null, emissao: '2026-12-10', cal })
    expect(d.vencimentoSugerido).toBe('2026-12-10') // 23/11 já passou: sugere a emissão (quinta, dia útil)
  })
  it('tudo certo: nada a corrigir', () => {
    expect(conferirEmissaoDaJanela(pronta())).toEqual([])
  })
  it('sem número, com pendência e vencimento antes da emissão: as frases do banco', () => {
    const jobs = naLista(job('a')).map((j) => ({ ...j, pendenciaAberta: true }))
    expect(conferirEmissaoDaJanela(pronta({ numero: ' ', vencimento: '2026-12-01', jobs }))).toEqual([
      MSG_EMISSAO.numero,
      MSG_EMISSAO.vencimentoAntes,
      MSG_EMISSAO.pendencia,
    ])
  })
  it('nota só de uma parcela sem escolher a parcela', () => {
    const jobs = naLista(em306090('a')).map((j) => ({ ...j, pendenciaAberta: false }))
    expect(conferirEmissaoDaJanela(pronta({ modo: 'parcela', parcelaNumero: null, jobs }))).toContain(
      MSG_ESCOLHA_A_PARCELA,
    )
    expect(conferirEmissaoDaJanela(pronta({ modo: 'parcela', parcelaNumero: 1, jobs }))).toEqual([])
  })
  it('parcela que já tem nota é recusada; nota única depois de nota de parcela também', () => {
    const jobs = naLista(em306090('a', { notas: [notaDaParcela('n1', 1)], nota: { vencimento: null } })).map((j) => ({
      ...j,
      pendenciaAberta: false,
    }))
    expect(conferirEmissaoDaJanela(pronta({ modo: 'parcela', parcelaNumero: 1, jobs }))).toContain(
      MSG_EMISSAO.parcelaComNota,
    )
    expect(conferirEmissaoDaJanela(pronta({ modo: 'parcela', parcelaNumero: 2, jobs }))).toEqual([])
    expect(conferirEmissaoDaJanela(pronta({ modo: 'unica', jobs }))).toContain(MSG_EMISSAO.jaTemNota)
  })
  it('clientes diferentes na mesma nota', () => {
    const jobs = naLista(job('a'), job('b', { clienteId: 'c2' })).map((j) => ({ ...j, pendenciaAberta: false }))
    expect(conferirEmissaoDaJanela(pronta({ jobs }))).toEqual([MSG_EMISSAO.clientes])
  })
})

describe('descrição sugerida (R3)', () => {
  const simples = (origem: string, destinos: string[], docs: number) => ({
    ...novoItem('i', 'simples'),
    idiomaOrigem: origem,
    destinos: destinos.map((idioma) => ({ ...novoItem('x', 'simples').destinos[0], idioma })),
    quantidadeArquivos: docs,
  })

  it('serviço, documentos e idiomas do item', () => {
    const i = itemDaDescricaoDaNota(simples('en', ['pt'], 2), catalogo)
    expect(i).toEqual({
      rotuloServico: 'Tradução Simples',
      documentos: 2,
      trajetos: [{ origem: 'Inglês', destino: 'Português' }],
    })
  })
  it('conta os nomes dos arquivos antes da quantidade; sem nenhum, não cita documentos', () => {
    const comNomes = { ...simples('en', ['pt'], 5), nomesArquivos: ['a.pdf', 'b.pdf'] }
    expect(itemDaDescricaoDaNota(comNomes, catalogo).documentos).toBe(2)
    expect(itemDaDescricaoDaNota(simples('en', ['pt'], 0), catalogo).documentos).toBe(0)
  })
  it('revisão usa só o idioma de origem; apostilamento não tem idiomas', () => {
    const revisao = { ...novoItem('r', 'revisao'), idiomaOrigem: 'en', quantidadeArquivos: 1 }
    expect(itemDaDescricaoDaNota(revisao, catalogo).trajetos).toEqual([{ origem: 'Inglês', destino: null }])
    const apostila = { ...novoItem('a', 'apostilamento'), idiomaOrigem: 'en' }
    expect(itemDaDescricaoDaNota(apostila, catalogo).trajetos).toEqual([])
  })
  it('dois destinos viram dois trajetos', () => {
    expect(itemDaDescricaoDaNota(simples('pt', ['en', 'es'], 1), catalogo).trajetos).toEqual([
      { origem: 'Português', destino: 'Inglês' },
      { origem: 'Português', destino: 'Espanhol' },
    ])
  })

  it('o texto da nota traz serviço, job e pedido de compra', () => {
    const texto = descricaoSugeridaDaNota({
      itens: [simples('en', ['pt'], 2)],
      catalogo,
      jobs: [{ rotulo: '21465_34395', pedidoCompra: 'PC-9' }],
    })
    expect(texto).toBe(
      'Tradução Simples de 2 documentos do inglês para o português – Job 21465_34395 – Pedido de compra PC-9',
    )
  })
  it('nota única em parcelas acrescenta as parcelas com valor e vencimento (P-15)', () => {
    const texto = descricaoSugeridaDaNota({
      itens: [simples('en', ['pt'], 1)],
      catalogo,
      jobs: [{ rotulo: '7_1', pedidoCompra: null }],
      parcelas: {
        parcelas: [
          { numero: 1, dias: 30, valor: 100000 },
          { numero: 2, dias: 60, valor: 100000 },
        ],
        vencimentos: ['2026-12-07', '2027-01-04'],
      },
    })
    const mil = formatarDinheiro(100000, 'BRL') // o espaço depois de "R$" é o do formato do sistema
    expect(texto).toBe(
      `Tradução Simples de 1 documento do inglês para o português – Job 7_1 – Parcelas: 1ª ${mil}, vence 07/12/2026; 2ª ${mil}, vence 04/01/2027`,
    )
  })

  it('T-155: com os campos novos, vem a frase do serviço e as linhas de orçamento, valor, Pix e documento', () => {
    const texto = descricaoSugeridaDaNota({
      itens: [simples('en', ['pt'], 2)],
      catalogo,
      jobs: [{ rotulo: '21465_34395', pedidoCompra: 'PC-9' }],
      orcamentos: [{ numero: '34395', solicitante: 'Maria Souza' }],
      valor: { total: 300000 },
      pagamento: { chave: '12345678000195', tipo: 'cnpj', titular: 'Empresa Teste' },
      fiscal: { tipoCliente: 'pj', documentoDoCliente: '11222333000181' },
    })
    expect(texto.split('\n')).toEqual([
      'Tradução Simples de 2 documentos do inglês para o português – Job 21465_34395 – Pedido de compra PC-9',
      'Orçamento 34395 · Solicitante: Maria Souza',
      `Valor: ${formatarDinheiro(300000, 'BRL')}`,
      'Pagamento: Chave pix (CNPJ): 12.345.678/0001-95 – Titular: Empresa Teste',
      'Dados fiscais: CNPJ do cliente 11.222.333/0001-81',
    ])
  })
  it('T-155: nota única em parcelas lista as parcelas na linha do valor, sem repeti-las no fim', () => {
    const texto = descricaoSugeridaDaNota({
      itens: [simples('en', ['pt'], 1)],
      catalogo,
      jobs: [{ rotulo: '7_1', pedidoCompra: null }],
      parcelas: {
        parcelas: [
          { numero: 1, dias: 30, valor: 100000 },
          { numero: 2, dias: 60, valor: 50000 },
        ],
        vencimentos: ['2026-12-07', '2027-01-04'],
      },
      orcamentos: [{ numero: '1', solicitante: null }],
      valor: { total: 150000 },
    })
    const linhas = texto.split('\n')
    expect(linhas[0]).not.toContain('Parcelas')
    expect(linhas[2]).toBe(
      `Valor: ${formatarDinheiro(150000, 'BRL')} – Parcelas: 1ª ${formatarDinheiro(100000, 'BRL')}, vence 07/12/2026; 2ª ${formatarDinheiro(50000, 'BRL')}, vence 04/01/2027`,
    )
  })
  it('T-155: nota por parcela traz "Parcela 2 de 3" com o vencimento que a janela entrega', () => {
    // O vencimento já vem pronto de `dadosDaEmissao` (dias úteis e feriados são resolvidos lá); aqui só se escreve.
    const texto = descricaoSugeridaDaNota({
      itens: [simples('en', ['pt'], 1)],
      catalogo,
      jobs: [{ rotulo: '7_1', pedidoCompra: null }],
      orcamentos: [{ numero: '1', solicitante: null }],
      valor: { total: 50000, parcelaVigente: { numero: 2, de: 3, vencimento: '2027-04-22' } },
    })
    expect(texto).toContain(`Parcela 2 de 3 – Valor: ${formatarDinheiro(50000, 'BRL')} – vence 22/04/2027`)
  })
  it('T-155: nota do mês (vários jobs) não lista parcelas: o total é de todos e as parcelas seriam só do primeiro', () => {
    const texto = descricaoSugeridaDaNota({
      itens: [simples('en', ['pt'], 1)],
      catalogo,
      jobs: [
        { rotulo: '7_1', pedidoCompra: null },
        { rotulo: '8_2', pedidoCompra: null },
      ],
      parcelas: {
        parcelas: [
          { numero: 1, dias: 30, valor: 100000 },
          { numero: 2, dias: 60, valor: 100000 },
        ],
        vencimentos: ['2026-12-07', '2027-01-04'],
      },
      orcamentos: [
        { numero: '1', solicitante: null },
        { numero: '2', solicitante: null },
      ],
      valor: { total: 500000 },
    })
    expect(texto).toContain(`Valor: ${formatarDinheiro(500000, 'BRL')}`)
    expect(texto).not.toContain('Parcela')
  })
})
