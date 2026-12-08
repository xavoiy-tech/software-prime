// Financeiro de teste (T-83, Plano §9), sobre os jobs de teste (fixtures/jobs.mjs). Nada real: valores, números de
// nota e arquivos inventados. Referências simbólicas, resolvidas pelo bloco:
//   job: 'job-NN'                   → job de teste (id fixo do bloco jobs)
//   parte: ['e1', 2]                → parte de etapa daquele job (id fixo do bloco jobs)
//   fornecedor / coordenacao: '<chave>' → pessoa de teste (equipe ou externo)
// O cliente e a moeda da nota e do recebimento são os do job (a cópia do orçamento aprovado).
// Nenhum lançamento é ligado aos logins de teste de permissão (rls:*).

/** Quem estorna e resolve na limpeza: a coordenação de teste. */
export const COORDENACAO = 'eq-01'

/** Jobs que recebem a cópia congelada da aprovação (só os que ainda não têm), com o valor aprovado. */
export const COPIAS = [
  { job: 'job-06', valor: '255.00' }, // liberado, em reais
  { job: 'job-02', valor: '285.00' }, // em dólar
  { job: 'job-05', valor: '255.00' }, // pronto, com pendência
  { job: 'job-03', valor: '765.00' }, // parte externa com custo pago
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
    cotacao: null,
    valor_brl: null,
  },
  // Em dólar com a cotação do dia (US$ 100,00 × 5,2000 = R$ 520,00), sem nota ainda (invoice depois).
  {
    chave: 'rec-02',
    job: 'job-02',
    nota: null,
    valor: '100.00',
    data: '2026-12-07',
    forma: 'wire_swift',
    cotacao: '5.2000',
    valor_brl: '520.00',
  },
]

export const PENDENCIAS = [
  { chave: 'pend-01', job: 'job-05', tipo: 'pc', texto: '[TESTE] Aguardando o pedido de compra' },
]

export const PAGAMENTOS = [
  // Em euro, com o valor em reais (€ 150,00 × 6,1234 = R$ 918,51).
  {
    chave: 'pag-01',
    fornecedor: 'ext-01',
    valor: '150.00',
    moeda: 'EUR',
    data: '2026-12-07',
    forma: 'pix',
    cotacao: '6.1234',
    valor_brl: '918.51',
  },
]

export const CUSTOS = [
  // Parte externa (TRD da PC2) com custo informado e pago em euro.
  {
    chave: 'custo-01',
    job: 'job-03',
    parte: ['e1', 2],
    fornecedor: 'ext-01',
    valor_manual: '150.00',
    moeda: 'EUR',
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

export const METAS = [{ mes: '2026-12-01', valor: '50000.00' }]
