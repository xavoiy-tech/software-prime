// Financeiro de teste (T-83, Plano §9), sobre os jobs de teste (fixtures/jobs.mjs). Nada real: valores, números de
// nota e arquivos inventados. Referências simbólicas, resolvidas pelo bloco:
//   job: 'job-NN'                   → job de teste (id fixo do bloco jobs)
//   parte: ['e1', 2]                → parte de etapa daquele job (id fixo do bloco jobs)
//   fornecedor / coordenacao: '<chave>' → pessoa de teste (equipe ou externo)
// O cliente da nota e do recebimento é o do job (a cópia do orçamento aprovado). Tudo em reais (T-140): sem cotação
// do dia nem valor em reais à parte; a moeda dos lançamentos é sempre BRL.
// Nenhum lançamento é ligado aos logins de teste de permissão (rls:*).

/** Quem estorna e resolve na limpeza: a coordenação de teste. */
export const COORDENACAO = 'eq-01'

/** Quem dá a baixa sem nota de teste (T-168): só o financeiro dá baixa. */
export const FINANCEIRO = 'eq-04'

/** Jobs que recebem a cópia congelada da aprovação (só os que ainda não têm), com o valor aprovado. */
export const COPIAS = [
  { job: 'job-06', valor: '255.00' }, // liberado, em reais
  { job: 'job-02', valor: '285.00' }, // cliente do exterior
  { job: 'job-05', valor: '255.00' }, // pronto, com pendência
  { job: 'job-03', valor: '765.00' }, // parte externa com custo pago
  // Liberado, cliente empresa, em 30/60/90 (T-83 B2): a condição entra na cópia no lugar da do orçamento de teste.
  { job: 'job-14', valor: '1000.00', condicao: 'd306090' },
  // Baixa sem nota (T-168): cliente empresa que paga antes ("À vista"), ainda não liberados.
  { job: 'job-10', valor: '300.00', condicao: 'avista' }, // pago sem nota: a baixa gravou o pagamento
  { job: 'job-04', valor: '200.00', condicao: 'avista' }, // já tinha pago: a baixa só pôs a marca
]

/** Comprovante de pagamento do cliente anexado no job (bucket comprovantes-recebimento). */
export const COMPROVANTES = [{ job: 'job-06' }]

export const NOTAS = [
  {
    chave: 'nota-01',
    job: 'job-06',
    tipo: 'nf',
    numero: 'TESTE-0001',
    emissao: '2026-12-05',
    vencimento: '2027-01-04',
    valor: '255.00',
    descricao: '[TESTE] Nota de exemplo',
    pdf: true,
  },
]

export const RECEBIMENTOS = [
  // Em reais, ligado à nota, num job liberado.
  {
    chave: 'rec-01',
    job: 'job-06',
    nota: 'nota-01',
    valor: '255.00',
    data: '2026-12-07',
    forma: 'transferencia_pix',
  },
  // Cliente do exterior, em reais (R$ 520,00), sem nota ainda (invoice depois).
  {
    chave: 'rec-02',
    job: 'job-02',
    nota: null,
    valor: '520.00',
    data: '2026-12-07',
    forma: 'wire_swift',
  },
  // Cliente que paga antes, pago por inteiro antes da baixa sem nota (baixa-02, só a marca).
  {
    chave: 'rec-03',
    job: 'job-04',
    nota: null,
    valor: '200.00',
    data: '2026-12-08',
    forma: 'transferencia_pix',
  },
  // O pagamento gravado pela baixa sem nota baixa-01 (o saldo inteiro do job).
  {
    chave: 'rec-04',
    job: 'job-10',
    nota: null,
    valor: '300.00',
    data: '2026-12-09',
    forma: 'transferencia_pix',
  },
]

/**
 * Baixas sem nota em vigor (T-168): o job fica "Pago sem nota". `recebimento`: o pagamento que a baixa gravou (nulo = o
 * job já estava pago e só recebeu a marca). Como os demais lançamentos: a limpeza estorna e semear cria a geração
 * seguinte. Só entram se o job não tiver outra baixa em vigor nem nota em vigor (quem testou pode ter mexido).
 */
export const BAIXAS = [
  { chave: 'baixa-01', job: 'job-10', recebimento: 'rec-04', motivo: '[TESTE] Cliente pagou e não precisa de nota' },
  { chave: 'baixa-02', job: 'job-04', recebimento: null, motivo: null },
]

/**
 * Baixa sem nota já estornada, com o pagamento que ela gravou (estornado junto): o job volta a "A faturar". Id fixo (sem
 * geração): já nasce estornada, então a limpeza não a mexe e semear de novo não a repete.
 */
export const BAIXAS_ESTORNADAS = [
  {
    chave: 'baixa-03',
    job: 'job-14',
    valor: '1000.00',
    data: '2026-12-09',
    forma: 'transferencia_pix',
    motivo: '[TESTE] Baixa dada por engano',
    criadaEm: '2026-12-09T15:00:00Z',
    estornadaEm: '2026-12-10T12:00:00Z',
    motivoEstorno: '[TESTE] O cliente pediu a nota',
  },
]

export const PENDENCIAS = [
  { chave: 'pend-01', job: 'job-05', tipo: 'pc', texto: '[TESTE] Aguardando o pedido de compra' },
]

export const PAGAMENTOS = [
  // Tradutor do exterior, pago em reais (R$ 918,51).
  {
    chave: 'pag-01',
    fornecedor: 'ext-01',
    valor: '918.51',
    moeda: 'BRL',
    data: '2026-12-07',
    forma: 'pix',
  },
]

export const CUSTOS = [
  // Parte externa (TRD da PC2) com custo informado e pago em reais.
  {
    chave: 'custo-01',
    job: 'job-03',
    parte: ['e1', 2],
    fornecedor: 'ext-01',
    valor_manual: '918.51',
    moeda: 'BRL',
    pagamento: 'pag-01',
  },
  // Custo zero (assinatura): vale, e não entra no "A pagar".
  {
    chave: 'custo-02',
    job: 'job-02',
    parte: ['e4', 1],
    fornecedor: 'ext-02',
    valor_manual: '0.00',
    moeda: 'BRL',
    pagamento: null,
  },
]

/**
 * Parcelas gravadas no job (T-83 B2): as da condição 30/60/90 de R$ 1.000,00, como a primeira nota as congelaria
 * (333,33 + 333,33 + 333,34). Só entram se o job não tiver outras parcelas vigentes (quem testou pode ter trocado).
 */
export const PARCELAS = [
  { job: 'job-14', numero: 1, dias: 30, valor: '333.33' },
  { job: 'job-14', numero: 2, dias: 60, valor: '333.33' },
  { job: 'job-14', numero: 3, dias: 90, valor: '333.34' },
]

export const METAS = [{ mes: '2026-12-01', valor: '50000.00' }]
