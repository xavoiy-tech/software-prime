/**
 * Rascunho do orçamento no navegador (T-54, R31; I-45). Protótipo `rascSave` l. 1900, `rascGet` l. 1898,
 * `pedForm` l. 992 (oferece se é mais novo que o gravado), `recRasc`/`dropRasc` l. 1701–1702.
 *
 * Separado por login e por orçamento (`novo` ou o id). Guarda o estado inteiro do formulário (inclusive o nome
 * do cliente digitado, docs/11). Só a tela lê e grava no `localStorage`; aqui ficam as regras.
 */

import { FUSO_PRIME } from '../diasUteis'
import type { EstadoDoFormulario } from './formulario'
import { temLigadosSeparados } from './item'

export interface Rascunho {
  v: 1
  /** Instante ISO em que foi guardado. */
  t: string
  /** `atualizado_em` do orçamento quando o rascunho foi feito (nulo no novo). */
  base: string | null
  /** Guardado com um id de opção por grupo de etapas e idiomas (T-196). Ausente = rascunho de antes: um por serviço. */
  opcoesPorGrupo?: true
  estado: EstadoDoFormulario
}

/** Margem do protótipo (`pedForm` l. 992): o rascunho precisa ser mais de 1 s mais novo que o gravado. */
const MARGEM_MS = 1000

export function chaveDoRascunho(pessoaId: string, orcamentoId: string | null): string {
  return `prime:rascunho:${pessoaId}:${orcamentoId ?? 'novo'}`
}

export function criarRascunho(estado: EstadoDoFormulario, agora: Date): Rascunho {
  return { v: 1, t: agora.toISOString(), base: estado.orc.atualizadoEm, opcoesPorGrupo: true, estado }
}

const ehObjeto = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** Lê o texto guardado; versão diferente, forma errada ou lixo = nulo. */
export function lerRascunho(texto: string | null): Rascunho | null {
  if (!texto) return null
  let dado: unknown
  try {
    dado = JSON.parse(texto)
  } catch {
    return null
  }
  if (!ehObjeto(dado) || dado.v !== 1 || typeof dado.t !== 'string' || Number.isNaN(Date.parse(dado.t))) return null
  if (dado.base !== null && typeof dado.base !== 'string') return null
  const e = dado.estado
  if (!ehObjeto(e) || typeof e.clienteTexto !== 'string' || typeof e.solicitanteTexto !== 'string') return null
  if (!ehObjeto(e.orc) || !Array.isArray(e.orc.itens) || !Array.isArray(e.orc.idsDasOpcoes)) return null
  // Rascunho de antes das parcelas combinadas (T-83 B5) não tem a lista: vale "sem combinar".
  if (!Array.isArray(e.orc.parcelas)) e.orc.parcelas = []
  const r = dado as unknown as Rascunho
  const { orc } = r.estado
  // Rascunho de antes da T-196: as opções dele são por serviço; `juntarOpcoes` as junta ao recuperar.
  if (!r.opcoesPorGrupo && orc.comOpcoes && temLigadosSeparados(orc.itens, [...orc.itens.keys()]))
    orc.opcoesPorServico = true
  return r
}

/**
 * Só em edição, só com cliente ou serviço (`rascSave`) e só se o formulário mudou desde a abertura ou desde a última
 * gravação (`base`): clicar em "Editar orçamento" e fechar sem mexer não deixa rascunho (o protótipo só gravava em
 * `input`/`change`, l. 1901).
 */
export function deveGuardarRascunho(estado: EstadoDoFormulario, emEdicao: boolean, base: EstadoDoFormulario): boolean {
  return emEdicao && estado !== base && (!!estado.clienteTexto.trim() || estado.orc.itens.length > 0)
}

/** Oferece o rascunho se não há orçamento gravado ou se ele é mais novo que a última gravação. */
export function deveOferecerRascunho(r: Rascunho, atualizadoEm: string | null): boolean {
  if (!atualizadoEm) return true
  const gravado = Date.parse(atualizadoEm)
  if (Number.isNaN(gravado)) return true
  return Date.parse(r.t) > gravado + MARGEM_MS
}

const formatoData = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_PRIME,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const formatoHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO_PRIME,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** "Há um orçamento não salvo (Cliente, 05/12/2026 às 14:30)." ou "Há alterações não salvas neste orçamento (…)". */
export function textoDoRascunho(r: Rascunho, novo: boolean): string {
  const quando = new Date(r.t)
  const cliente = r.estado.clienteTexto.trim() || 'sem cliente'
  const detalhe = `(${cliente}, ${formatoData.format(quando)} às ${formatoHora.format(quando)})`
  return novo ? `Há um orçamento não salvo ${detalhe}.` : `Há alterações não salvas neste orçamento ${detalhe}.`
}
