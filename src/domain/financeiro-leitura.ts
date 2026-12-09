/**
 * Leitura do financeiro (T-83, parte A2; Plano §8): converte as linhas das tabelas do financeiro (recebimentos,
 * documentos_fiscais, documento_fiscal_jobs, custos, pagamentos_fornecedores) no que as regras já usam
 * (`JobFinanceiro` de financeiro.ts e `CustoGravado.pago` de custos.ts), sem mudá-las.
 *
 * - Lançamento estornado não vale (estorno.ts): fica no banco, fora das contas.
 * - Recebimento em moeda diferente da do job é erro (não há conversão, docs/12 §5 bug 2). O erro é só daquele job:
 *   a tela chama `pagamentosDoJob` job a job e mostra o problema nele, sem derrubar a lista (nota da T-49).
 * - A nota do job é a mais recente em vigor; estornada, o job volta a "A faturar" (T-86 R7).
 * - Custo pago = o pagamento dele está em vigor; com o pagamento estornado, volta ao "a pagar" (T-83 D7).
 *
 * Sem Supabase: as formas das linhas são declaradas aqui (compatíveis com src/lib/database.types.ts, que o
 * domínio não importa). Valores `numeric` chegam como número JSON ou texto. Nada da entrada é alterado.
 */

import { type Centavos, deNumericBanco, ehMoeda, type Moeda, type Valor } from './dinheiro'
import { emVigor } from './estorno'

// ---------------------------------------------------------------------------
// Linhas do banco (só as colunas lidas)

type Numeric = number | string

export interface LinhaRecebimento {
  id: string
  valor: Numeric
  moeda: string
  estornado_em: string | null
}

export interface LinhaVinculoNota {
  documento_fiscal_id: string
  job_id: string
}

export interface LinhaNota {
  id: string
  tipo: 'nf' | 'invoice'
  numero: string
  emissao: string
  vencimento: string | null
  valor: Numeric
  moeda: string
  criado_em: string
  estornado_em: string | null
}

export interface LinhaCusto {
  pagamento_id: string | null
}

export interface LinhaPagamentoFornecedor {
  id: string
  estornado_em: string | null
}

// ---------------------------------------------------------------------------

export const MSG_RECEBIMENTO_EM_OUTRA_MOEDA = 'Há recebimento em moeda diferente da do job.'

export class MoedaDiferenteDoJob extends Error {
  constructor(readonly moedaDoJob: Moeda) {
    super(MSG_RECEBIMENTO_EM_OUTRA_MOEDA)
    this.name = 'MoedaDiferenteDoJob'
  }
}

function moedaDaLinha(moeda: string): Moeda {
  if (!ehMoeda(moeda)) throw new Error(`moeda desconhecida: ${moeda}`)
  return moeda
}

function centavos(valor: Numeric): Centavos {
  const c = deNumericBanco(valor, 2)
  if (c === null) throw new Error('valor vazio')
  return c
}

/**
 * Pagamentos do job (`JobFinanceiro.pagamentos`): só os recebimentos em vigor, na moeda do job.
 * Recebimento em vigor em outra moeda lança `MoedaDiferenteDoJob`; o estornado é ignorado, qualquer que seja a moeda.
 */
export function pagamentosDoJob(recebimentos: readonly LinhaRecebimento[], moedaDoJob: Moeda): Valor[] {
  const pagamentos: Valor[] = []
  for (const r of recebimentos) {
    if (!emVigor({ estornadoEm: r.estornado_em })) continue
    const moeda = moedaDaLinha(r.moeda)
    if (moeda !== moedaDoJob) throw new MoedaDiferenteDoJob(moedaDoJob)
    pagamentos.push({ centavos: centavos(r.valor), moeda })
  }
  return pagamentos
}

/**
 * Recebimentos em vigor como valores, cada um na moeda da própria linha (sem conferir com a do job). É o que o Arquivo
 * recebe: quem monta a lista decide o que fazer com a moeda diferente (`temRecebimentoEmOutraMoeda`, R8 da T-87).
 * O estornado fica de fora, qualquer que seja a moeda.
 */
export function valoresDosRecebimentos(recebimentos: readonly LinhaRecebimento[]): Valor[] {
  return recebimentos
    .filter((r) => emVigor({ estornadoEm: r.estornado_em }))
    .map((r) => ({ centavos: centavos(r.valor), moeda: moedaDaLinha(r.moeda) }))
}

export interface NotaDoJob {
  id: string
  tipo: 'nf' | 'invoice'
  numero: string
  emissao: string
  vencimento: string | null
  /** Valor da nota inteira (pode cobrir outros jobs). */
  valor: Valor
}

/**
 * Nota do job (`JobFinanceiro.nota`): entre as notas ligadas ao job, a mais recente em vigor (emissão mais nova;
 * no empate, a registrada por último). Sem nota em vigor → `null`.
 * @param vinculos linhas de documento_fiscal_jobs do job
 * @param notas linhas de documentos_fiscais (podem vir notas de outros jobs: só contam as ligadas ao job)
 */
export function notaDoJob(vinculos: readonly LinhaVinculoNota[], notas: readonly LinhaNota[]): NotaDoJob | null {
  const ligadas = new Set(vinculos.map((v) => v.documento_fiscal_id))
  let escolhida: LinhaNota | null = null
  for (const n of notas) {
    if (!ligadas.has(n.id) || !emVigor({ estornadoEm: n.estornado_em })) continue
    if (
      escolhida === null ||
      n.emissao > escolhida.emissao ||
      (n.emissao === escolhida.emissao && n.criado_em > escolhida.criado_em)
    )
      escolhida = n
  }
  if (escolhida === null) return null
  return {
    id: escolhida.id,
    tipo: escolhida.tipo,
    numero: escolhida.numero,
    emissao: escolhida.emissao,
    vencimento: escolhida.vencimento,
    valor: { centavos: centavos(escolhida.valor), moeda: moedaDaLinha(escolhida.moeda) },
  }
}

/**
 * Custo pago (`CustoGravado.pago`): tem pagamento e ele está em vigor. Pagamento estornado → volta ao "a pagar".
 * O pagamento do custo precisa estar na lista (faltar é erro de leitura, não "a pagar").
 */
export function custoEstaPago(custo: LinhaCusto, pagamentos: readonly LinhaPagamentoFornecedor[]): boolean {
  if (custo.pagamento_id === null) return false
  const pagamento = pagamentos.find((p) => p.id === custo.pagamento_id)
  if (pagamento === undefined) throw new Error(`pagamento do custo não carregado: ${custo.pagamento_id}`)
  return emVigor({ estornadoEm: pagamento.estornado_em })
}
