import { describe, expect, it } from 'vitest'
import { catalogoDeTeste, contexto, itemCompleto, orcamento } from '@/testes/orcamento'
import { PARAMETROS_DE_PRAZO } from '@/testes/saidas'
import { itemComLinhas } from '@/testes/subtotal'
import { criarCalendario } from '../diasUteis'
import type { IdiomaParaEtapas, TipoEtapaParaGeracao } from '../etapas'
import { type JobFinanceiro, jobEstaNoArquivo, situacaoFinanceira } from '../financeiro'
import {
  type CotacaoGravavel,
  type DestinoGravavel,
  type ItemGravavel,
  novoItemGravavel,
  novoOrcamento,
  type OrcamentoGravavel,
} from '../orcamento/gravacao'
import { type ParametrosDoTotal, totalDoOrcamento } from '../orcamento/opcoes'
import { bloqueioDoOrcamento } from '../orcamento/validacao'
import { montarAprovacao } from './aprovacao'
import {
  aprovacaoSemCobranca,
  bloqueioDeDesfazerOriginal,
  type CopiaCongelada,
  desfazerLiberaONumero,
  ehTrabalhoSemCobranca,
  escolherServicos,
  type JobParaSemCobranca,
  jobRaiz,
  ligadosAtivos,
  MSG_DESFAZER_COM_SEM_COBRANCA,
  MSG_ESCOLHA_UM_SERVICO,
  MSG_JOB_CANCELADO_SEM_COBRANCA,
  MSG_JOB_DESFEITO_SEM_COBRANCA,
  MSG_SEM_PERMISSAO_SEM_COBRANCA,
  MSG_SERVICO_FORA_DO_JOB,
  numeroConfereComOriginal,
  numeroDoTrabalhoSemCobranca,
  numeroParaAviso,
  podeCriarTrabalhoSemCobranca,
  rotuloDoJob,
  servicosCopiaveis,
  textoDosLigados,
  textoDoValorSemCobranca,
  VALOR_SEM_COBRANCA,
} from './semCobranca'

const job = (p: Partial<JobParaSemCobranca> = {}): JobParaSemCobranca => ({
  id: 'j1',
  numero: 21500,
  jobOriginalId: null,
  cancelado: false,
  desfeita: false,
  ...p,
})

describe('quem pode criar (R3, R6)', () => {
  it('coordenação e comercial podem, em job ativo', () => {
    expect(podeCriarTrabalhoSemCobranca(job(), 'coordenacao')).toBeNull()
    expect(podeCriarTrabalhoSemCobranca(job(), 'comercial')).toBeNull()
  })
  it('financeiro, executor e sem perfil não', () => {
    for (const perfil of ['financeiro', 'executor', null, undefined] as const) {
      expect(podeCriarTrabalhoSemCobranca(job(), perfil)).toBe(MSG_SEM_PERMISSAO_SEM_COBRANCA)
    }
  })
  it('job cancelado e job com a aprovação desfeita recusam', () => {
    expect(podeCriarTrabalhoSemCobranca(job({ cancelado: true }), 'coordenacao')).toBe(MSG_JOB_CANCELADO_SEM_COBRANCA)
    expect(podeCriarTrabalhoSemCobranca(job({ desfeita: true }), 'coordenacao')).toBe(MSG_JOB_DESFEITO_SEM_COBRANCA)
  })
  it('job sem número recusa', () => {
    expect(podeCriarTrabalhoSemCobranca(job({ numero: null }), 'coordenacao')).not.toBeNull()
  })
  it('a permissão vem antes do estado do job', () => {
    expect(podeCriarTrabalhoSemCobranca(job({ cancelado: true }), 'financeiro')).toBe(MSG_SEM_PERMISSAO_SEM_COBRANCA)
  })
})

describe('raiz da ligação (R6)', () => {
  const original = job({ id: 'a' })
  const ligado = job({ id: 'b', jobOriginalId: 'a' })
  const doLigado = job({ id: 'c', jobOriginalId: 'b' })
  const todos = [original, ligado, doLigado]
  it('job comum é a própria raiz', () => {
    expect(jobRaiz(original, todos)).toBe(original)
  })
  it('trabalho sem cobrança aponta para o original', () => {
    expect(jobRaiz(ligado, todos)).toBe(original)
  })
  it('criar a partir de um trabalho sem cobrança nunca faz cadeia: vai à raiz', () => {
    expect(jobRaiz(doLigado, todos)).toBe(original)
  })
  it('original fora da lista ou ligação em volta: nulo', () => {
    expect(jobRaiz(ligado, [ligado])).toBeNull()
    const x = job({ id: 'x', jobOriginalId: 'y' })
    const y = job({ id: 'y', jobOriginalId: 'x' })
    expect(jobRaiz(x, [x, y])).toBeNull()
  })
  it('ehTrabalhoSemCobranca', () => {
    expect(ehTrabalhoSemCobranca(original)).toBe(false)
    expect(ehTrabalhoSemCobranca(ligado)).toBe(true)
  })
})

describe('serviços que se copiam (R7)', () => {
  const copia: CopiaCongelada = {
    itens_aprovados: ['i3', 'i1'],
    opcoes: [
      {
        itens: [
          { id: 'i1', servico: 'simples' },
          { id: 'i2', servico: 'juramentada' },
        ],
      },
      { itens: [{ id: 'i3', servico: 'revisao' }] },
    ],
  }
  it('só os aprovados, na ordem da cópia (não na de itens_aprovados), com a posição', () => {
    expect(servicosCopiaveis(copia)).toEqual([
      { id: 'i1', servico: 'simples', posicao: 1 },
      { id: 'i3', servico: 'revisao', posicao: 2 },
    ])
  })
  it('cópia sem aprovados: nenhum', () => {
    expect(servicosCopiaveis({ ...copia, itens_aprovados: [] })).toEqual([])
  })
  it('escolha: nenhum marcado recusa', () => {
    expect(escolherServicos(servicosCopiaveis(copia), [])).toEqual({
      ok: false,
      erro: MSG_ESCOLHA_UM_SERVICO,
    })
  })
  it('escolha: serviço de fora do job recusa', () => {
    expect(escolherServicos(servicosCopiaveis(copia), ['i2'])).toEqual({
      ok: false,
      erro: MSG_SERVICO_FORA_DO_JOB,
    })
    expect(escolherServicos(servicosCopiaveis(copia), ['i1', 'zzz']).ok).toBe(false)
  })
  it('escolha: ids na ordem do job, sem repetir', () => {
    expect(escolherServicos(servicosCopiaveis(copia), ['i3', 'i1', 'i3'])).toEqual({ ok: true, ids: ['i1', 'i3'] })
  })
})

describe('número compartilhado (R2, R10)', () => {
  it('o ligado usa o número do original', () => {
    expect(numeroDoTrabalhoSemCobranca(job({ numero: 21500 }))).toBe(21500)
    expect(numeroConfereComOriginal(job({ numero: 21500 }), job({ numero: 21500 }))).toBe(true)
    expect(numeroConfereComOriginal(job({ numero: 21501 }), job({ numero: 21500 }))).toBe(false)
    expect(numeroConfereComOriginal(job({ numero: null }), job({ numero: null }))).toBe(false)
  })
  it('desfazer o ligado não libera o número; desfazer o comum libera', () => {
    expect(desfazerLiberaONumero({ jobOriginalId: 'a' })).toBe(false)
    expect(desfazerLiberaONumero({ jobOriginalId: null })).toBe(true)
  })
  it('desfazer o original com ligado ativo é recusado', () => {
    const original = job({ id: 'a' })
    const ligado = job({ id: 'b', jobOriginalId: 'a' })
    expect(bloqueioDeDesfazerOriginal(original, [original, ligado])).toBe(MSG_DESFAZER_COM_SEM_COBRANCA)
  })
  it('ligado cancelado ou desfeito não bloqueia; sem ligado, passa', () => {
    const original = job({ id: 'a' })
    expect(bloqueioDeDesfazerOriginal(original, [original])).toBeNull()
    expect(bloqueioDeDesfazerOriginal(original, [job({ id: 'b', jobOriginalId: 'a', cancelado: true })])).toBeNull()
    expect(bloqueioDeDesfazerOriginal(original, [job({ id: 'b', jobOriginalId: 'a', desfeita: true })])).toBeNull()
  })
  it('desfazer o próprio ligado não é barrado por esta regra', () => {
    const ligado = job({ id: 'b', jobOriginalId: 'a' })
    expect(bloqueioDeDesfazerOriginal(ligado, [job({ id: 'a' }), ligado])).toBeNull()
  })
  it('dois trabalhos sem cobrança do mesmo job contam os dois', () => {
    const original = job({ id: 'a' })
    const l1 = job({ id: 'b', jobOriginalId: 'a' })
    const l2 = job({ id: 'c', jobOriginalId: 'a' })
    const l3 = job({ id: 'd', jobOriginalId: 'a', cancelado: true })
    expect(ligadosAtivos(original, [original, l1, l2, l3]).map((j) => j.id)).toEqual(['b', 'c'])
  })
})

describe('etiquetas', () => {
  it('"Sem cobrança, do job 21500" só no trabalho sem cobrança', () => {
    expect(rotuloDoJob(job({ jobOriginalId: 'a' }))).toBe('Sem cobrança, do job 21500')
    expect(rotuloDoJob(job())).toBeNull()
  })
  it('original mostra quantos trabalhos sem cobrança estão ligados', () => {
    expect(textoDosLigados(1)).toBe('Trabalho sem cobrança: 1')
    expect(textoDosLigados(2)).toBe('Trabalho sem cobrança: 2')
    expect(textoDosLigados(0)).toBeNull()
  })
  it('aviso diz "(sem cobrança)" e o mesmo número', () => {
    expect(numeroParaAviso(job({ jobOriginalId: 'a' }))).toBe('21500 (sem cobrança)')
    expect(numeroParaAviso(job())).toBe('21500')
  })
  it('valor em reais, nunca em moeda estrangeira', () => {
    expect(VALOR_SEM_COBRANCA).toEqual({ centavos: 0, moeda: 'BRL' })
    expect(textoDoValorSemCobranca()).toBe('R$ 0,00')
  })
})

const SEM_NADA: ParametrosDoTotal = {
  moeda: 'BRL',
  urgencia: { ativa: false, pct: null },
  minimo: null,
  dispensarMinimo: false,
  desconto: null,
  bv: null,
  totalManual: null,
  comOpcoes: false,
  valorPorArquivo: false,
}

describe('aprovação a R$ 0,00 (R4)', () => {
  const cal = criarCalendario()
  const SEXTA = '2026-12-04'
  const catalogo = catalogoDeTeste()
  const idiomas: IdiomaParaEtapas[] = ['pt', 'en', 'es', 'fr', 'ja'].map((codigo) => ({
    codigo,
    raroJuramentada: ['ja'].includes(codigo),
    alfabetoLatino: codigo !== 'ja',
  }))
  const PREP = ['TRN', 'PR JUR', 'PR SIM', 'DGR', 'MM']
  const tiposEtapa: TipoEtapaParaGeracao[] = [
    ...PREP,
    ...['TRD', 'REV', 'REV ORG', 'EDT', 'CONF EDT', 'LEG', 'FIN', 'CERT', 'ASS', 'RF', 'APOST', 'CDT'],
  ].map((codigo) => ({ codigo, preparacao: PREP.includes(codigo) }))
  const cot = (p: Partial<CotacaoGravavel> = {}): CotacaoGravavel => ({
    fornecedorId: 'f1',
    fornecedorValor: 30_000,
    fornecedorMoeda: 'BRL',
    fornecedorPrazoDu: 5,
    acrescimoPct: null,
    valorClienteManual: null,
    estimada: false,
    interpretes: [],
    ...p,
  })
  const dest = (id: string): DestinoGravavel => ({
    id,
    idioma: 'pt',
    preco: null,
    precoVideo: null,
    precoLegendaMinuto: null,
    cotacao: cot(),
  })
  const simples = (id: string): ItemGravavel => ({
    ...novoItemGravavel(id, 'simples', `${id}-d`),
    idiomaOrigem: 'ja',
    destinos: [dest(`${id}-d`)],
  })
  const orc = (p: Partial<OrcamentoGravavel> = {}): OrcamentoGravavel => ({
    ...novoOrcamento(),
    id: 'orc',
    atualizadoEm: '2026-12-04T12:00:00Z',
    itens: [simples('i1')],
    idsDasOpcoes: ['op1'],
    prazoTipo: 'ideal',
    prazoDias: 2,
    prazo: '2026-12-03',
    prazoCliente: '2026-12-04',
    ...p,
  })
  const base = (o: OrcamentoGravavel, c = cal) => ({
    orc: o,
    indiceDaOpcao: null,
    catalogo,
    idiomas,
    tiposEtapa,
    fornecedoresAtivos: new Set(['f1']),
    dataAprovacao: SEXTA,
    cal: c,
    parametros: PARAMETROS_DE_PRAZO,
  })

  it('o valor é R$ 0,00 em reais, mesmo com orçamento em dólar e mínimo do cliente de R$ 180,00', () => {
    const r = aprovacaoSemCobranca(base(orc({ moeda: 'USD' })))
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_valor).toBe('0.00')
    expect(r.valor).toEqual({ centavos: 0, moeda: 'BRL' })
  })

  it('o orçamento comum continua com o mínimo do cliente; o sem cobrança ignora', () => {
    const itens = [itemComLinhas('simples', [['servico', 5_000]])]
    const comMinimo = totalDoOrcamento(itens, {
      ...SEM_NADA,
      minimo: { valor: 18_000, moeda: 'BRL' },
    })
    expect(comMinimo.total).toBe(18_000)
    const comum = montarAprovacao({ ...base(orc()), total: comMinimo })
    expect(comum.ok && comum.envio.p_valor).toBe('180.00')
    const semCobranca = aprovacaoSemCobranca(base(orc()))
    expect(semCobranca.ok && semCobranca.envio.p_valor).toBe('0.00')
  })

  it('etapas, executor da cotação e prazo seguem o fluxo normal da aprovação', () => {
    const r = aprovacaoSemCobranca(base(orc()))
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_etapas.map((e) => e.etapa_cod)).toEqual(['TRD', 'REV', 'FIN'])
    expect(r.envio.p_etapas[0]?.executor_id).toBe('f1')
    expect(r.envio.p_prazo).toEqual({
      prazo: '2026-12-08',
      prazo_hora: null,
      prazo_cliente: '2026-12-09',
    })
  })

  it('prazo em dias úteis com feriado (reuso de prazoNaAprovacao)', () => {
    const comFeriado = criarCalendario([{ data: '2026-12-08', nome: 'Feriado de teste' }])
    const r = aprovacaoSemCobranca(base(orc(), comFeriado))
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_prazo).toEqual({
      prazo: '2026-12-09',
      prazo_hora: null,
      prazo_cliente: '2026-12-10',
    })
  })

  it('opção sem prazo: pede o prazo, como na aprovação comum', () => {
    const itens = [simples('i1'), simples('i2')]
    const o = orc({ itens, comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    expect(aprovacaoSemCobranca({ ...base(o), indiceDaOpcao: 1 })).toEqual({
      ok: false,
      falta: 'prazo',
    })
  })
})

describe('o zero só existe por este caminho (R9)', () => {
  it('orçamento comum com valor total zerado continua recusado', () => {
    const o = orcamento([itemCompleto('simples', 'en', ['pt'])])
    expect(bloqueioDoOrcamento(o, contexto(o, { total: 0 }))?.mensagem).toBe('Valores: o valor total está zerado')
  })
})

describe('financeiro com valor zero (R5)', () => {
  const cal = criarCalendario()
  const HOJE = '2026-12-10'
  const zero = (p: Partial<JobFinanceiro> = {}): JobFinanceiro => ({
    ativo: true,
    total: { centavos: 0, moeda: 'BRL' },
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: null,
    nota: null,
    ...p,
  })
  it('entregue (liberado): vai ao Arquivo, sem situação, nunca "A faturar"', () => {
    const j = zero({ liberadoEm: '2026-12-09' })
    expect(jobEstaNoArquivo(j, HOJE, cal)).toBe(true)
    expect(situacaoFinanceira(j, HOJE, cal)).toBeNull()
  })
  it('em andamento (não liberado): fora do Arquivo, sem situação', () => {
    const j = zero()
    expect(jobEstaNoArquivo(j, HOJE, cal)).toBe(false)
    expect(situacaoFinanceira(j, HOJE, cal)).toBeNull()
  })
  it('vale para cliente que paga antecipado', () => {
    const j = zero({
      liberadoEm: '2026-12-09',
      condicao: { modo: 'antecipado', dias: null, foraOMes: false },
    })
    expect(jobEstaNoArquivo(j, HOJE, cal)).toBe(true)
    expect(situacaoFinanceira(j, HOJE, cal)).toBeNull()
  })
})
