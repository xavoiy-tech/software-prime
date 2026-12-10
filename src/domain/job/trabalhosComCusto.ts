/**
 * Os trabalhos do job que têm custo de fornecedor, para a janela "Financeiro do job" (T-88 C, R8). Só monta as entradas
 * de `custos.ts` e de `financeiroDoJob.ts` a partir do job lido; nenhuma regra de custo nasce aqui.
 *
 * Diferente de `custosDoJob` (T-85 C, que mostra só o custo a informar das partes concluídas), aqui entram também as
 * partes ainda em produção, com o custo previsto (P-33: a margem soma o previsto das partes abertas, como o protótipo).
 * Parte sem executor externo e sem pagamento não tem custo e não vira linha.
 */

import { type CustoGravado, custoDaParte, type ParteParaCusto } from '../custos'
import { type DataISO, dataDeInstante } from '../diasUteis'
import { palavrasDaParte } from '../fila'
import type { TrabalhoComCusto } from '../financeiroDoJob'
import type { PagamentoFornecedor } from '../pagamentoFornecedor'
import {
  custosDosServicos,
  documentosDaParte,
  type EntradaDosCustos,
  type LinhaDeCusto,
  origemDaEtapa,
  paraGravado,
} from './custosDoJob'

/** Linha de `custos` com o dia do pagamento em vigor (nulo = não pago, ou pagamento estornado). */
export interface CustoGravadoComPagamento extends LinhaDeCusto {
  pagoEm: DataISO | null
}

export type QuandoPagar = Pick<PagamentoFornecedor, 'modo' | 'dias'>

export interface EntradaDosTrabalhos extends Omit<EntradaDosCustos, 'gravados'> {
  gravados: readonly CustoGravadoComPagamento[]
  /** "Quando pagar" de cada fornecedor (cadastro). Sem cadastro, vale "mediante aprovação" (P-35). */
  quandoPagar: ReadonlyMap<string, QuandoPagar>
  /** Quando o job foi marcado "Realizado" (serviços sem etapa); nulo = ainda não. */
  prontoEm: DataISO | null
  /** Nome do idioma pelo código. */
  idioma: (codigo: string) => string
}

/** P-35: fornecedor sem cadastro de pagamento vence no dia da conclusão. */
const QUANDO_PAGAR_PADRAO: QuandoPagar = { modo: 'aprovacao', dias: null }

function gravadaDaOrigem(
  gravados: readonly CustoGravadoComPagamento[],
  o: { parteId?: string; destinoId?: string; profissionalId?: string },
): CustoGravadoComPagamento | undefined {
  if (o.parteId) return gravados.find((g) => g.parteId === o.parteId)
  if (o.destinoId) return gravados.find((g) => g.destinoId === o.destinoId)
  return gravados.find((g) => g.profissionalId === o.profissionalId)
}

/** Um trabalho por parte de etapa (concluída ou não) e por serviço sem etapa, com o custo que vale agora. */
export function trabalhosDoJob(e: EntradaDosTrabalhos): TrabalhoComCusto[] {
  const itemPorId = new Map(e.itens.map((i) => [i.id, i]))
  const etapas = e.fila.etapas.filter((x) => x.removida !== true)
  const itemDaFila = new Map(e.fila.itens.map((i) => [i.id, i]))
  const quando = (id: string | null) => (id ? (e.quandoPagar.get(id) ?? QUANDO_PAGAR_PADRAO) : QUANDO_PAGAR_PADRAO)

  const todas = etapas.flatMap((et) => et.partes.map((p) => ({ et, p })))
  const partesDoJob = todas.map(({ et, p }) => ({
    parteId: p.id,
    etapaCod: et.etapaCod,
    itemId: et.itemId,
    executorId: p.executorId,
  }))
  const gravadaDaParte = new Map(e.gravados.flatMap((g) => (g.parteId ? [[g.parteId, g] as const] : [])))

  const trabalhos: TrabalhoComCusto[] = []
  for (const { et, p } of todas) {
    const gravada = gravadaDaParte.get(p.id)
    const item = itemPorId.get(et.itemId)
    const destino = item?.destinos.find((d) => d.id === et.destinoId) ?? null
    const idiomaOrigem = item?.idiomaOrigem ?? null
    const par = idiomaOrigem && destino?.idioma ? { origem: idiomaOrigem, destino: destino.idioma } : null
    const doItem = itemDaFila.get(et.itemId)

    const parte: ParteParaCusto = {
      parteId: p.id,
      etapaCod: et.etapaCod,
      itemId: et.itemId,
      servico: item?.servico ?? 'simples',
      destinoId: et.destinoId,
      origemEtapa: origemDaEtapa(et),
      executorId: p.executorId,
      executorExterno: p.executorExterno,
      concluidaEm: p.concluidaEm ? dataDeInstante(p.concluidaEm) : null,
      palavrasContadas: p.palavrasContadas,
      palavrasPrevistas: palavrasDaParte(et, p),
      documentos: documentosDaParte(p, doItem?.arquivos ?? [], doItem?.parciais ?? []),
      fisico: item?.fisico ?? false,
      par,
    }
    const cotacaoDoDestino =
      destino?.fornecedorId && destino.valor
        ? { destinoId: destino.id, fornecedorId: destino.fornecedorId, valor: destino.valor }
        : null
    const partesDaEtapa = todas
      .filter(
        (o) =>
          o.et.etapaCod === et.etapaCod &&
          o.et.destinoId === et.destinoId &&
          o.et.itemId === et.itemId &&
          !o.et.correcao &&
          o.et.rodada <= 1,
      )
      .map((o) => ({ parteId: o.p.id }))
    const custo = custoDaParte(parte, {
      regrasDoFornecedor: (p.executorId ? e.regras.get(p.executorId) : undefined) ?? [],
      cotacao: cotacaoDoDestino,
      partesDaEtapa,
      partesDoJob,
      gravado: paraGravado(gravada) as CustoGravado | null,
      hoje: e.hoje,
    })
    if (custo.tipo === 'nao_se_aplica') continue

    const idioma = destino?.idioma ? e.idioma(destino.idioma) : null
    const divisao = et.partes.length > 1 ? ` · parte ${p.numero}` : ''
    trabalhos.push({
      processo: `${et.etapaCod}${idioma ? ` · ${idioma}` : ''}${divisao}`,
      fornecedorId: p.executorId,
      custo,
      concluidaEm: parte.concluidaEm,
      prazo: (p.prazo as DataISO | null) ?? null,
      pagoEm: gravada?.pago ? gravada.pagoEm : null,
      quandoPagar: quando(p.executorId),
    })
  }

  for (const s of custosDosServicos({ ...e, gravados: e.gravados }, etapas)) {
    const gravada = gravadaDaOrigem(e.gravados, s.origem)
    trabalhos.push({
      processo: s.processo,
      fornecedorId: s.fornecedorId,
      custo: s.custo,
      concluidaEm: e.prontoEm,
      prazo: null,
      pagoEm: gravada?.pago ? gravada.pagoEm : null,
      quandoPagar: quando(s.fornecedorId),
    })
  }
  return trabalhos
}
