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
  acoesDoOrcamentoInterno,
  aprovacaoSemCobranca,
  blocoDoJobSemCobranca,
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
  MSG_ORIGINAL_CANCELADO_SEM_COBRANCA,
  MSG_ORIGINAL_DESFEITO_SEM_COBRANCA,
  MSG_ORIGINAL_NAO_ENCONTRADO_SEM_COBRANCA,
  MSG_SEM_PERMISSAO_SEM_COBRANCA,
  MSG_SERVICO_FORA_DO_JOB,
  numeroConfereComOriginal,
  numeroDoJobOriginal,
  numeroDoTrabalhoSemCobranca,
  numeroParaAviso,
  orcamentoTemSaidasEEdicao,
  perfilVeJobs,
  podeAprovarSemCobranca,
  podeCriarAPartirDoJob,
  podeCriarTrabalhoSemCobranca,
  rotuloDoJob,
  rotuloDoLigado,
  servicosCopiaveis,
  servicosParaRefazer,
  textoDoOriginal,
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
  const it0 = (id: string, servico: string, extra: object = {}) => ({
    id,
    servico,
    item_origem_de_id: null,
    dupla_grupo: null,
    ...extra,
  })
  const copia: CopiaCongelada = {
    itens_aprovados: ['i3', 'i1'],
    opcoes: [{ itens: [it0('i1', 'simples'), it0('i2', 'juramentada')] }, { itens: [it0('i3', 'revisao')] }],
  }
  const lista = (c: CopiaCongelada) => servicosCopiaveis(c)
  it('só os aprovados, na ordem da cópia (não na de itens_aprovados)', () => {
    expect(lista(copia).map((s) => s.id)).toEqual(['i1', 'i3'])
  })
  it('a posição é a do orçamento: o que não foi aprovado também conta', () => {
    expect(lista(copia).map((s) => s.posicao)).toEqual([1, 3])
  })
  it('cópia sem aprovados: nenhum', () => {
    expect(lista({ ...copia, itens_aprovados: [] })).toEqual([])
  })
  it('escolha: nenhum marcado recusa', () => {
    expect(escolherServicos(lista(copia), [])).toEqual({ ok: false, erro: MSG_ESCOLHA_UM_SERVICO })
  })
  it('escolha: serviço de fora do job recusa', () => {
    expect(escolherServicos(lista(copia), ['i2'])).toEqual({ ok: false, erro: MSG_SERVICO_FORA_DO_JOB })
    expect(escolherServicos(lista(copia), ['i1', 'zzz']).ok).toBe(false)
  })
  it('escolha: ids na ordem do job, sem repetir, sem acrescentar nada', () => {
    expect(escolherServicos(lista(copia), ['i3', 'i1', 'i3'])).toEqual({
      ok: true,
      ids: ['i1', 'i3'],
      acrescentados: [],
    })
  })

  describe('serviços que andam juntos', () => {
    // i1 principal; i2 é o "+ idioma" de origem do i1 (não tem número); i3 e i4 são as duas etapas de uma versão dupla.
    const ligada: CopiaCongelada = {
      itens_aprovados: ['i1', 'i2', 'i3', 'i4', 'i5'],
      opcoes: [
        {
          itens: [
            it0('i1', 'simples'),
            it0('i2', 'simples', { item_origem_de_id: 'i1' }),
            it0('i3', 'simples', { dupla_grupo: 'g1' }),
            it0('i4', 'revisao', { dupla_grupo: 'g1' }),
            it0('i5', 'juramentada'),
          ],
        },
      ],
    }
    const escolher = (marcados: string[]) => escolherServicos(lista(ligada), marcados)
    it('"+ idioma" de origem não tem número e os demais seguem a conta do orçamento', () => {
      expect(lista(ligada).map((s) => s.posicao)).toEqual([1, null, 2, 3, 4])
    })
    it('marcar só o "+ idioma" leva o principal', () => {
      expect(escolher(['i2'])).toEqual({ ok: true, ids: ['i1', 'i2'], acrescentados: ['i1'] })
    })
    it('marcar só o principal leva o "+ idioma" de origem', () => {
      expect(escolher(['i1'])).toEqual({ ok: true, ids: ['i1', 'i2'], acrescentados: ['i2'] })
    })
    it('marcar uma das versões duplas leva a outra', () => {
      expect(escolher(['i4'])).toEqual({ ok: true, ids: ['i3', 'i4'], acrescentados: ['i3'] })
    })
    it('serviço sem ligação não leva ninguém; marcar os dois lados não acrescenta nada', () => {
      expect(escolher(['i5'])).toEqual({ ok: true, ids: ['i5'], acrescentados: [] })
      expect(escolher(['i3', 'i4'])).toEqual({ ok: true, ids: ['i3', 'i4'], acrescentados: [] })
    })
    it('o ligado que o cliente não aprovou fica de fora', () => {
      const so = escolherServicos(lista({ ...ligada, itens_aprovados: ['i1', 'i5'] }), ['i1'])
      expect(so).toEqual({ ok: true, ids: ['i1'], acrescentados: [] })
    })
  })
})

describe('criar a partir da raiz (R6)', () => {
  const a = job({ id: 'a' })
  const b = job({ id: 'b', jobOriginalId: 'a' })
  it('trabalho sem cobrança ativo de original ativo: pode', () => {
    expect(podeCriarAPartirDoJob(b, [a, b], 'coordenacao')).toBeNull()
  })
  it('job comum: vale o estado dele', () => {
    expect(podeCriarAPartirDoJob(a, [a], 'comercial')).toBeNull()
    expect(podeCriarAPartirDoJob({ ...a, cancelado: true }, [a], 'comercial')).toBe(MSG_JOB_CANCELADO_SEM_COBRANCA)
  })
  it('original cancelado: não cria a partir do trabalho sem cobrança dele', () => {
    const cancelado = { ...a, cancelado: true }
    expect(podeCriarAPartirDoJob(b, [cancelado, b], 'coordenacao')).toBe(MSG_ORIGINAL_CANCELADO_SEM_COBRANCA)
    expect(podeCriarTrabalhoSemCobranca(b, 'coordenacao')).toBeNull() // só a janela aberta: por isso a função nova
  })
  it('original com a aprovação desfeita: não cria', () => {
    expect(podeCriarAPartirDoJob(b, [{ ...a, desfeita: true }, b], 'coordenacao')).toBe(
      MSG_ORIGINAL_DESFEITO_SEM_COBRANCA,
    )
  })
  it('a raiz também vale em cadeia antiga (c -> b -> a)', () => {
    const c = job({ id: 'c', jobOriginalId: 'b' })
    expect(podeCriarAPartirDoJob(c, [{ ...a, cancelado: true }, b, c], 'coordenacao')).toBe(
      MSG_ORIGINAL_CANCELADO_SEM_COBRANCA,
    )
  })
  it('original fora da lista: recusa; perfil sem permissão continua primeiro', () => {
    expect(podeCriarAPartirDoJob(b, [b], 'coordenacao')).toBe(MSG_ORIGINAL_NAO_ENCONTRADO_SEM_COBRANCA)
    expect(podeCriarAPartirDoJob(b, [{ ...a, cancelado: true }, b], 'financeiro')).toBe(MSG_SEM_PERMISSAO_SEM_COBRANCA)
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
  it('com o original em mãos usa o número dele e diz se foi cancelado ou desfeito', () => {
    const ligado = job({ jobOriginalId: 'a' })
    expect(rotuloDoJob(ligado, { numero: 21500, cancelado: false, desfeita: false })).toBe('Sem cobrança, do job 21500')
    expect(rotuloDoJob(ligado, { numero: 21500, cancelado: true, desfeita: false })).toBe(
      'Sem cobrança, do job 21500 (cancelado)',
    )
    expect(rotuloDoJob(ligado, { numero: null, cancelado: false, desfeita: true })).toBe(
      'Sem cobrança, do job 21500 (aprovação desfeita)',
    )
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
    sujeitoAoMinimo: false,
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

  it('o valor é sempre R$ 0,00 em reais', () => {
    const r = aprovacaoSemCobranca(base(orc()))
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_valor).toBe('0.00')
    expect(r.valor).toEqual({ centavos: 0, moeda: 'BRL' })
  })

  it('o orçamento comum aplica o mínimo do cliente (R$ 180,00); o sem cobrança não o recebe e fica em R$ 0,00', () => {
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

  it('com opções e o prazo informado: aprova a opção escolhida, ainda a R$ 0,00', () => {
    const itens = [simples('i1'), simples('i2')]
    const o = orc({ itens, comOpcoes: true, idsDasOpcoes: ['op1', 'op2'] })
    const r = aprovacaoSemCobranca({
      ...base(o),
      indiceDaOpcao: 1,
      prazoInformado: { prazo: '2026-12-20', prazoHora: null, prazoCliente: '2026-12-21' },
    })
    if (!r.ok) throw new Error('esperava ok')
    expect(r.envio.p_opcao_id).toBe('op2')
    expect(r.envio.p_valor).toBe('0.00')
    expect(r.envio.p_etapas.every((e) => e.item_id === 'i2')).toBe(true)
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

describe('telas do trabalho sem cobrança (parte C)', () => {
  it('orçamento interno: sem Word, PDF, e-mail, "Enviado" nem edição; o comum mantém tudo', () => {
    expect(orcamentoTemSaidasEEdicao({ jobOriginalId: 'job-1' })).toBe(false)
    expect(orcamentoTemSaidasEEdicao({ jobOriginalId: null })).toBe(true)
    expect(orcamentoTemSaidasEEdicao({})).toBe(true)
  })

  it('orçamento interno só mantém "Descartar"', () => {
    expect(acoesDoOrcamentoInterno(['enviado', 'arquivar', 'reabrir', 'descartar'])).toEqual(['descartar'])
    expect(acoesDoOrcamentoInterno(['enviado'])).toEqual([])
  })

  it('"Aprovar sem cobrança": só o interno, sem job, não arquivado, coordenação e comercial', () => {
    const base = { jobOriginalId: 'job-1', temJob: false, arquivado: false, perfil: 'coordenacao' as const }
    expect(podeAprovarSemCobranca(base)).toBe(true)
    expect(podeAprovarSemCobranca({ ...base, perfil: 'comercial' })).toBe(true)
    expect(podeAprovarSemCobranca({ ...base, perfil: 'financeiro' })).toBe(false)
    expect(podeAprovarSemCobranca({ ...base, perfil: 'executor' })).toBe(false)
    expect(podeAprovarSemCobranca({ ...base, perfil: null })).toBe(false)
    expect(podeAprovarSemCobranca({ ...base, jobOriginalId: null })).toBe(false)
    expect(podeAprovarSemCobranca({ ...base, temJob: true })).toBe(false)
    expect(podeAprovarSemCobranca({ ...base, arquivado: true })).toBe(false)
  })

  it('texto do botão que leva ao trabalho ligado', () => {
    expect(rotuloDoLigado(1, 1)).toBe('Ver trabalho sem cobrança')
    expect(rotuloDoLigado(2, 3)).toBe('Ver o 2º trabalho sem cobrança')
  })

  it('"do job N" usa o número do JOB achado pelo id, não o do orçamento (21465_34395)', () => {
    const jobs = [
      { id: 'job-a', numero: 21465 },
      { id: 'job-b', numero: 21466 },
    ]
    expect(numeroDoJobOriginal('job-a', jobs)).toBe(21465)
    expect(numeroDoJobOriginal('job-a', new Map([['orc-34395', jobs[0]]]).values())).toBe(21465)
    expect(numeroDoJobOriginal('job-x', jobs)).toBeNull()
    expect(numeroDoJobOriginal(null, jobs)).toBeNull()
    expect(textoDoOriginal(numeroDoJobOriginal('job-x', jobs))).toBe('do job original')
  })

  it('quem lê jobs: coordenação, comercial e financeiro', () => {
    expect(perfilVeJobs('coordenacao')).toBe(true)
    expect(perfilVeJobs('comercial')).toBe(true)
    expect(perfilVeJobs('financeiro')).toBe(true)
    expect(perfilVeJobs('executor')).toBe(false)
    expect(perfilVeJobs(null)).toBe(false)
  })

  describe('serviços a refazer lidos da cópia congelada', () => {
    const item = (id: string, extra: Record<string, unknown> = {}) => ({ id, servico: 'traducao', ...extra })
    const copia = {
      itens_aprovados: ['a', 'b', 'c', 'd'],
      opcoes: [
        {
          itens: [
            item('a'),
            item('b', { item_origem_de_id: 'a' }),
            item('c', { dupla_grupo: 'g1' }),
            item('d', { dupla_grupo: 'g1' }),
            item('fora'),
          ],
        },
      ],
    }

    it('só os aprovados, com a ligação do "+ idioma" e da versão dupla', () => {
      const lista = servicosParaRefazer(copia, [])
      expect(lista.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd'])
      expect(lista[1]).toMatchObject({ itemOrigemDeId: 'a', posicao: null })
      expect(lista[2]).toMatchObject({ duplaGrupo: 'g1' })
      expect(lista[3]).toMatchObject({ duplaGrupo: 'g1' })
    })

    it('campos que faltam na cópia contam como sem ligação (nunca como ligados)', () => {
      const lista = servicosParaRefazer(copia, [])
      expect(lista[0]).toMatchObject({ itemOrigemDeId: null, duplaGrupo: null, posicao: 1 })
      // Marcar um serviço solto não puxa nenhum outro.
      const r = escolherServicos(lista, ['a'])
      expect(r.ok && r.ids).toEqual(['a', 'b'])
      const solto = escolherServicos(
        servicosParaRefazer({ itens_aprovados: ['x', 'y'], opcoes: [{ itens: [item('x'), item('y')] }] }, []),
        ['x'],
      )
      expect(solto.ok && solto.ids).toEqual(['x'])
    })

    it('marcar uma das duas etapas da versão dupla leva a outra', () => {
      const r = escolherServicos(servicosParaRefazer(copia, []), ['c'])
      expect(r.ok && r.ids).toEqual(['c', 'd'])
      expect(r.ok && r.acrescentados).toEqual(['d'])
    })

    it('job importado, sem cópia (ou cópia fora do formato): usa os itens da opção aprovada', () => {
      const itens = [
        { id: 'a', servico: 'traducao', origemExtraDe: null, duplaGrupo: null },
        { id: 'b', servico: 'traducao', origemExtraDe: 'a', duplaGrupo: null },
      ]
      for (const sem of [null, undefined, {}, { itens_aprovados: 'x' }]) {
        const lista = servicosParaRefazer(sem, itens)
        expect(lista.map((s) => s.id)).toEqual(['a', 'b'])
        expect(lista[1]).toMatchObject({ itemOrigemDeId: 'a', posicao: null })
      }
    })
  })

  describe('bloco da janela do job', () => {
    const original = job({ id: 'a' })
    const ligado = job({ id: 'b', jobOriginalId: 'a' })
    const base = { perfil: 'coordenacao' as const, orcamentoSemNumero: false }

    it('job comum sem ligados: só o botão', () => {
      const r = blocoDoJobSemCobranca({ ...base, job: original, jobs: [original] })
      expect(r).toEqual({ rotulo: null, ligados: [], textoLigados: null, podeCriar: true })
    })

    it('job original com ligados ativos: conta só os ativos', () => {
      const cancelado = job({ id: 'c', jobOriginalId: 'a', cancelado: true })
      const r = blocoDoJobSemCobranca({ ...base, job: original, jobs: [original, ligado, cancelado] })
      expect(r.ligados.map((j) => j.id)).toEqual(['b'])
      expect(r.textoLigados).toBe('Trabalho sem cobrança: 1')
    })

    it('job ligado: etiqueta com o número do original e botão ligado à raiz', () => {
      const r = blocoDoJobSemCobranca({ ...base, job: ligado, jobs: [original, ligado] })
      expect(r.rotulo).toBe('Sem cobrança, do job 21500')
      expect(r.podeCriar).toBe(true)
      expect(
        blocoDoJobSemCobranca({ ...base, job: ligado, jobs: [job({ id: 'a', cancelado: true }), ligado] }),
      ).toMatchObject({
        rotulo: 'Sem cobrança, do job 21500 (cancelado)',
        podeCriar: false,
      })
    })

    it('enquanto a lista não chega: job comum já mostra o botão; ligado espera', () => {
      expect(blocoDoJobSemCobranca({ ...base, job: original, jobs: undefined }).podeCriar).toBe(true)
      expect(blocoDoJobSemCobranca({ ...base, job: ligado, jobs: undefined }).podeCriar).toBe(false)
    })

    it('financeiro vê a marca mas não o botão; executor nem isso do botão', () => {
      const f = blocoDoJobSemCobranca({ ...base, perfil: 'financeiro', job: ligado, jobs: [original, ligado] })
      expect(f.rotulo).not.toBeNull()
      expect(f.podeCriar).toBe(false)
      expect(blocoDoJobSemCobranca({ ...base, perfil: 'executor', job: original, jobs: [original] }).podeCriar).toBe(
        false,
      )
    })

    it('orçamento antigo, sem número: o botão não aparece', () => {
      expect(
        blocoDoJobSemCobranca({ ...base, orcamentoSemNumero: true, job: original, jobs: [original] }).podeCriar,
      ).toBe(false)
    })
  })

  it('criar a partir de um trabalho sem cobrança cujo original foi cancelado: recusa (R6)', () => {
    const original = job({ id: 'a', cancelado: true })
    const ligado = job({ id: 'b', jobOriginalId: 'a' })
    expect(podeCriarAPartirDoJob(ligado, [original, ligado], 'coordenacao')).toBe(MSG_ORIGINAL_CANCELADO_SEM_COBRANCA)
    expect(podeCriarAPartirDoJob(ligado, [ligado], 'coordenacao')).toBe(MSG_ORIGINAL_NAO_ENCONTRADO_SEM_COBRANCA)
  })
})
