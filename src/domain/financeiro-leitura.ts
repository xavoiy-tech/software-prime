/**
 * Leitura do financeiro (T-83, parte A2; Plano §8): converte as linhas das tabelas do financeiro (recebimentos,
 * documentos_fiscais, documento_fiscal_jobs, custos, pagamentos_fornecedores) no que as regras já usam
 * (`JobFinanceiro` de financeiro.ts e `CustoGravado.pago` de custos.ts), sem mudá-las.
 *
 * - Lançamento estornado não vale (estorno.ts): fica no banco, fora das contas.
 * - Tudo em reais (T-140): linha em outra moeda é erro de leitura (`moedaDoBanco`), nunca vira R$ em silêncio. O erro é
 *   só daquele job: a tela chama `pagamentosDoJob` job a job e mostra o problema nele, sem derrubar a lista (nota da T-49).
 * - A nota do job é a mais recente em vigor; estornada, o job volta a "A faturar" (T-86 R7). `notasDoJob` traz todas as
 *   em vigor, com a parcela de cada uma, e `parcelasGravadas` as parcelas vigentes do job (T-83 B3).
 * - Custo pago = o pagamento dele está em vigor; com o pagamento estornado, volta ao "a pagar" (T-83 D7).
 *
 * Sem Supabase: as formas das linhas são declaradas aqui (compatíveis com src/lib/database.types.ts, que o
 * domínio não importa). Valores `numeric` chegam como número JSON ou texto. Nada da entrada é alterado.
 */

import { type Centavos, deNumericBanco, moedaDoBanco, type Valor } from './dinheiro'
import { emVigor } from './estorno'
import type { Parcela } from './parcelas'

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
  /** Nulo ou ausente = nota única (cobre o job inteiro); preenchido = nota daquela parcela (T-83 B2). */
  parcela_id?: string | null
}

/** Linha de `job_parcelas` (vigentes e substituídas). */
export interface LinhaParcela {
  id: string
  numero: number
  dias: number
  valor: Numeric
  moeda: string
  substituida_em: string | null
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

function centavos(valor: Numeric): Centavos {
  const c = deNumericBanco(valor, 2)
  if (c === null) throw new Error('valor vazio')
  return c
}

/**
 * Pagamentos do job (`JobFinanceiro.pagamentos`) e recebimentos do Arquivo: só os recebimentos em vigor, em reais.
 * Recebimento em vigor em outra moeda lança "moeda fora do real"; o estornado é ignorado.
 */
export function pagamentosDoJob(recebimentos: readonly LinhaRecebimento[]): Valor[] {
  return recebimentos
    .filter((r) => emVigor({ estornadoEm: r.estornado_em }))
    .map((r) => ({ centavos: centavos(r.valor), moeda: moedaDoBanco(r.moeda) }))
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
    valor: { centavos: centavos(escolhida.valor), moeda: moedaDoBanco(escolhida.moeda) },
  }
}

/** Nota em vigor do job com a parcela que ela cobre (`JobFinanceiro.notas`). */
export interface NotaComParcela extends NotaDoJob {
  /** Nulo = nota única (cobre o job inteiro). */
  parcelaNumero: number | null
}

/**
 * Todas as notas em vigor do job (`JobFinanceiro.notas`, T-83 B3), da emissão mais antiga para a mais nova (no empate,
 * a registrada antes), cada uma com o número da parcela que cobre (nulo = nota única).
 * @param vinculos linhas de documento_fiscal_jobs do job (com `parcela_id`)
 * @param notas linhas de documentos_fiscais (só contam as ligadas ao job)
 * @param parcelas linhas de job_parcelas do job, inclusive as substituídas; a parcela de uma nota em vigor que não
 *   estiver aqui é erro de leitura
 */
export function notasDoJob(
  vinculos: readonly LinhaVinculoNota[],
  notas: readonly LinhaNota[],
  parcelas: readonly Pick<LinhaParcela, 'id' | 'numero'>[],
): NotaComParcela[] {
  const numeroDaParcela = new Map(parcelas.map((p) => [p.id, p.numero]))
  const parcelaDaNota = new Map(vinculos.map((v) => [v.documento_fiscal_id, v.parcela_id ?? null]))
  return notas
    .filter((n) => parcelaDaNota.has(n.id) && emVigor({ estornadoEm: n.estornado_em }))
    .sort((a, b) => a.emissao.localeCompare(b.emissao) || a.criado_em.localeCompare(b.criado_em))
    .map((n): NotaComParcela => {
      const parcelaId = parcelaDaNota.get(n.id) ?? null
      const parcelaNumero = parcelaId === null ? null : numeroDaParcela.get(parcelaId)
      if (parcelaNumero === undefined) throw new Error(`parcela da nota não carregada: ${parcelaId}`)
      return {
        id: n.id,
        tipo: n.tipo,
        numero: n.numero,
        emissao: n.emissao,
        vencimento: n.vencimento,
        valor: { centavos: centavos(n.valor), moeda: moedaDoBanco(n.moeda) },
        parcelaNumero,
      }
    })
}

/**
 * Parcelas gravadas no job (`JobFinanceiro.parcelas`): só as vigentes (as substituídas ficam fora), em centavos e em
 * reais, na ordem dos números. Nenhuma vigente → `null` (valem as da condição, P-05).
 */
export function parcelasGravadas(linhas: readonly LinhaParcela[]): Parcela[] | null {
  const vigentes = linhas
    .filter((l) => l.substituida_em === null)
    .map((l): Parcela => {
      moedaDoBanco(l.moeda) // parcela fora do real: erro de leitura, nunca vira R$ em silêncio
      return { numero: l.numero, dias: l.dias, valor: centavos(l.valor) }
    })
    .sort((a, b) => a.numero - b.numero)
  return vigentes.length > 0 ? vigentes : null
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

/** Linha de `custo_adiantamentos` com o pagamento dela (T-198). */
export interface LinhaDoAdiantamento {
  parte_id: string
  valor: number | string
  pagamentos_fornecedores: { estornado_em: string | null } | null
}

/** Quanto cada parte já tem adiantado em vigor (id da parte → centavos). Valor ilegível falha: nunca vira zero. */
export function somaDosAdiantamentos(linhas: readonly LinhaDoAdiantamento[]): Map<string, Centavos> {
  const porParte = new Map<string, Centavos>()
  for (const l of linhas) {
    if (!l.pagamentos_fornecedores) throw new Error('Não foi possível ler o pagamento de um adiantamento.')
    if (l.pagamentos_fornecedores.estornado_em !== null) continue
    const centavos = deNumericBanco(l.valor, 2)
    if (centavos === null) throw new Error('Não foi possível ler o valor de um adiantamento.')
    porParte.set(l.parte_id, (porParte.get(l.parte_id) ?? 0) + centavos)
  }
  return porParte
}
