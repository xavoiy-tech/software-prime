/**
 * Os trabalhos do job que têm custo de fornecedor, para a janela "Financeiro do job" (T-88 C, R8). Só monta as entradas
 * de `custos.ts` e de `financeiroDoJob.ts` a partir do job lido; nenhuma regra de custo nasce aqui.
 *
 * Diferente de `custosDoJob` (T-85 C, que mostra só o custo a informar das partes concluídas), aqui entram também as
 * partes ainda em produção, com o custo previsto (P-33: a margem soma o previsto das partes abertas, como o protótipo).
 * Parte sem executor externo e sem pagamento não tem custo e não vira linha.
 */

import { type DataISO, dataDeInstante } from '../diasUteis'
import type { TrabalhoComCusto } from '../financeiroDoJob'
import { aprovadoEmDaParte, type PagamentoFornecedor, QUANDO_PAGAR_PADRAO } from '../pagamentoFornecedor'
import { custosDoJob, type EntradaDosCustos, type LinhaDeCusto } from './custosDoJob'

/** Linha de `custos` com o dia do pagamento em vigor (nulo = não pago, ou pagamento estornado). */
export interface CustoGravadoComPagamento extends LinhaDeCusto {
  pagoEm: DataISO | null
}

export type QuandoPagar = Pick<PagamentoFornecedor, 'modo' | 'dias'>

export interface EntradaDosTrabalhos extends Omit<EntradaDosCustos, 'gravados' | 'incluirEmProducao'> {
  gravados: readonly CustoGravadoComPagamento[]
  /** "Quando pagar" de cada fornecedor (cadastro). Sem cadastro, vale `QUANDO_PAGAR_PADRAO`. */
  quandoPagar: ReadonlyMap<string, QuandoPagar>
  /** Quando o job foi marcado "Realizado" (serviços sem etapa); nulo = ainda não. */
  prontoEm: DataISO | null
  /** Quando o consultor marcou que o cliente aprovou, por parte (id da parte → instante). Ausente = ninguém marcou. */
  aprovacoes?: ReadonlyMap<string, string>
  /** Nome do idioma pelo código. */
  idioma: (codigo: string) => string
}

/** Um trabalho por parte de etapa (concluída ou não) e por serviço sem etapa, com o custo que vale agora. */
export function trabalhosDoJob(e: EntradaDosTrabalhos): TrabalhoComCusto[] {
  const custos = custosDoJob({ ...e, incluirEmProducao: true })
  const itemPorId = new Map(e.itens.map((i) => [i.id, i]))
  const quando = (id: string | null) => (id ? (e.quandoPagar.get(id) ?? QUANDO_PAGAR_PADRAO) : QUANDO_PAGAR_PADRAO)
  const pagoEmDe = (filtro: (g: CustoGravadoComPagamento) => boolean): DataISO | null => {
    const g = e.gravados.find(filtro)
    return g?.pago ? g.pagoEm : null
  }

  const trabalhos: TrabalhoComCusto[] = []
  for (const et of e.fila.etapas) {
    if (et.removida === true) continue
    const destino = itemPorId.get(et.itemId)?.destinos.find((d) => d.id === et.destinoId) ?? null
    const idioma = destino?.idioma ? e.idioma(destino.idioma) : null
    for (const p of et.partes) {
      const naTela = custos.partes.get(p.id)
      if (!naTela) continue
      const divisao = et.partes.length > 1 ? ` · parte ${p.numero}` : ''
      trabalhos.push({
        processo: `${et.etapaCod}${idioma ? ` · ${idioma}` : ''}${divisao}`,
        fornecedorId: p.executorId,
        custo: naTela.custo,
        adiantado: naTela.adiantado,
        textoAdiantado: naTela.textoAdiantado,
        concluidaEm: p.concluidaEm ? dataDeInstante(p.concluidaEm) : null,
        aprovadoEm: aprovadoEmDaParte({
          marcadaEm: e.aprovacoes?.get(p.id) ?? null,
          concluidaEm: p.concluidaEm ?? null,
          jobCancelado: e.fila.cancelado,
        }),
        prazo: (p.prazo as DataISO | null) ?? null,
        pagoEm: pagoEmDe((g) => g.parteId === p.id),
        quandoPagar: quando(p.executorId),
      })
    }
  }

  for (const s of custos.servicos) {
    const { parteId, destinoId, profissionalId } = s.origem
    trabalhos.push({
      processo: s.processo,
      fornecedorId: s.fornecedorId,
      custo: s.custo,
      concluidaEm: e.prontoEm,
      // Intérprete e apostilamento vencem do dia do "Realizado" (T-169 C, provisório).
      aprovadoEm: e.prontoEm,
      prazo: null,
      pagoEm: pagoEmDe((g) =>
        parteId ? g.parteId === parteId : destinoId ? g.destinoId === destinoId : g.profissionalId === profissionalId,
      ),
      quandoPagar: quando(s.fornecedorId),
    })
  }
  return trabalhos
}
