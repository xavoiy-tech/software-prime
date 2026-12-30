/**
 * Status do orçamento (T-36, R10, R29–R31, R33–R35).
 * docs/02 "Status do orçamento"; docs/09 (cores); docs/11 (botões, sem lista suspensa);
 * protótipo `aguardaForn` l. 201, `orcStDe` l. 586, `stPill` l. 595, `semResp` l. 677,
 * `vOrc` l. 690, ação `enviado` l. 1714, `temEstim` l. 197.
 *
 * O status é sempre calculado: nunca há lista suspensa nem status gravado.
 * "Aguardando informação do cliente" nunca é calculado (contradição #14, pergunta 27 da T-32).
 */

import type { StatusOrcamento } from '../cores'
import { type DataISO, diasCorridosEntre } from '../diasUteis'
import {
  alvosDoItem,
  aplicarHeranca,
  type CatalogoIdiomas,
  destinoDoAlvo,
  type ItemOrcamento,
  precisaDeFornecedor,
} from './item'
import {
  type ContextoDoOrcamento,
  type Falta,
  faltaOValorDoEnvio,
  faltaParaEnvio,
  type OrcamentoParaValidar,
  orcamentoCompleto,
} from './validacao'

/** Status calculado. "Aprovado" vira job; a lista mostra o status do consultor (T-45). */
export type StatusCalculado = Exclude<StatusOrcamento, 'Aguardando informação do cliente'> | 'Aprovado'

/** R10: algum alvo com cotação externa sem o valor do fornecedor (nem o valor da equipe, T-167). */
function aguardaCotacao(itens: readonly ItemOrcamento[], catalogo: CatalogoIdiomas): boolean {
  return aplicarHeranca(itens).some((it) =>
    alvosDoItem(it).some(
      ({ indice }) =>
        precisaDeFornecedor(it, indice, catalogo) &&
        (destinoDoAlvo(it, indice).cotacao?.fornecedorValor ?? null) === null,
    ),
  )
}

/**
 * Cotação sem valor ou juramentada sem o valor do envio: o que impede aprovar, gerar Word e PDF e aplicar a mudança
 * no job. O status "Aguardando informação do fornecedor" é só o da cotação (T-193).
 */
export function aguardaFornecedor(itens: readonly ItemOrcamento[], catalogo: CatalogoIdiomas): boolean {
  const comHeranca = aplicarHeranca(itens)
  return aguardaCotacao(itens, catalogo) || comHeranca.some((_, n) => faltaOValorDoEnvio(comHeranca, n))
}

/**
 * R29–R32: arquivado → Arquivado; com job → Aprovado; enviado → Aguardando aprovação;
 * cotação sem valor → Aguardando informação do fornecedor; completo, sem nenhuma falta de
 * salvar e sem bloqueio (`faltaParaEnvio`) → Pronto para envio; senão A completar (inclui o
 * "Em preparação" do protótipo e o valor do envio em branco, T-193).
 */
export function statusDoOrcamento(orc: OrcamentoParaValidar, ctx: ContextoDoOrcamento): StatusCalculado {
  if (orc.arquivadoEm) return 'Arquivado'
  if (orc.temJob) return 'Aprovado'
  if (orc.enviadoEm) return 'Aguardando aprovação'
  if (aguardaCotacao(orc.itens, ctx.catalogo)) return 'Aguardando informação do fornecedor'
  if (orcamentoCompleto(orc) && !faltaParaEnvio(orc, ctx)) return 'Pronto para envio'
  return 'A completar'
}

/**
 * T-193: a primeira coisa que falta para o orçamento ficar "Pronto para envio". Nula quando nada falta e no que já
 * foi enviado, aprovado ou arquivado. Todo "A completar" e todo "Aguardando informação do fornecedor" tem falta.
 */
export function pendenciaDoOrcamento(orc: OrcamentoParaValidar, ctx: ContextoDoOrcamento): Falta | null {
  if (orc.arquivadoEm || orc.temJob || orc.enviadoEm) return null
  return faltaParaEnvio(orc, ctx)
}

/** A frase da falta, a mesma na janela e na lista. */
export function fraseDaPendencia(falta: Falta): string {
  return `Falta: ${falta.mensagem}`
}

/**
 * R33: "Sem resposta há X dias". Só em "Aguardando aprovação"; dias corridos desde o envio
 * (provisório, pergunta 28 da T-32); aparece a partir de `limite`
 * (`configuracao_empresa.sem_resposta_dias`, padrão 30). Devolve 0 quando não aparece.
 */
export function diasSemResposta(
  status: StatusCalculado,
  enviadoEm: DataISO | null,
  hoje: DataISO,
  limite: number,
): number {
  if (status !== 'Aguardando aprovação' || !enviadoEm) return 0
  const dias = diasCorridosEntre(enviadoEm, hoje)
  return dias >= limite ? dias : 0
}

export type AcaoDaLista = 'enviado' | 'aprovado' | 'arquivar'

export const ROTULO_DA_ACAO: Readonly<Record<AcaoDaLista, string>> = {
  enviado: 'Enviado',
  aprovado: 'Aprovado',
  arquivar: 'Arquivar',
}

/** R34: botões da lista. Sem "Enviado"/"Aprovado" enquanto aguarda o fornecedor. */
export function acoesDaLista(status: StatusCalculado): AcaoDaLista[] {
  if (status === 'Pronto para envio') return ['enviado']
  if (status === 'Aguardando aprovação') return ['aprovado', 'arquivar']
  return []
}

/**
 * R34 (ação `enviado` l. 1714): só um orçamento "Pronto para envio" pode ser marcado como
 * enviado (sem falta, sem bloqueio, sem fornecedor pendente, ainda não enviado nem arquivado).
 */
export function podeMarcarEnviado(orc: OrcamentoParaValidar, ctx: ContextoDoOrcamento): boolean {
  return statusDoOrcamento(orc, ctx) === 'Pronto para envio'
}

/** R35: alguma cotação marcada como valor estimado. */
export function temCotacaoEstimada(itens: readonly ItemOrcamento[]): boolean {
  return itens.some((it) => it.destinos.some((d) => d.cotacao?.estimada === true))
}
