/**
 * Botão "Aprovado" do orçamento (T-64, N-32): quando aparece, o que o bloqueia, as opções para escolher e o
 * prazo que a pessoa informa quando a opção não tem. A tela só mostra o resultado destas funções.
 *
 * Fontes: docs/04 "Fluxo e botões" (3 a 5); protótipo `vOrc` l. 690 (botão só em "Aguardando aprovação"),
 * ação `aprovar` l. 1781 (escolha da opção e bloqueio `aguardaForn`), `aprovaOpc` l. 1779.
 * O envio para o banco (etapas, valor, prazo) é de `montarAprovacao`, em `aprovacao.ts`.
 */

import { baseDeContagem, type Calendario, type DataISO, dataEhValida, somarDiasUteis } from '../diasUteis'
import type { Centavos } from '../dinheiro'
import type { Perfil } from '../equipe'
import { type CatalogoIdiomas, gruposDasOpcoes, type ItemOrcamento, rotuloDaOpcao } from '../orcamento/item'
import type { TotalDoOrcamento } from '../orcamento/opcoes'
import { aguardaFornecedor, type StatusCalculado } from '../orcamento/status'
import type { ParametrosPrazo, PrazoTipo } from '../prazo-orcamento'
import { PERFIS_DA_APROVACAO } from './aprovacao'

/** O botão aparece só no orçamento enviado, para quem pode aprovar (o banco confere de novo). */
export function podeAprovar(status: StatusCalculado, perfil: Perfil | null): boolean {
  return status === 'Aguardando aprovação' && perfil !== null && PERFIS_DA_APROVACAO.aprovar_orcamento.includes(perfil)
}

export interface EntradaDoBloqueio {
  consultorId: string | null
  /** Itens do orçamento (com a herança do "+ idioma" aplicada), na ordem. */
  itens: readonly ItemOrcamento[]
  comOpcoes: boolean
  /** Salvo no formato antigo (T-196 T3): precisa ser aberto e salvo de novo. */
  opcoesPorServico?: boolean
  /** Posição da opção escolhida (com opções ativas); sem opções, ignorada. Nula = ainda por escolher. */
  indiceDaOpcao: number | null
  catalogo: CatalogoIdiomas
}

/** A mesma frase do banco (`aprovar_orcamento`). */
export const MSG_FORMATO_ANTIGO =
  'Este orçamento foi salvo antes de as etapas e os idiomas ficarem na mesma opção: abra, confira o valor e salve de novo antes de aprovar.'

/**
 * Motivo de não poder aprovar, em português, ou nulo. Só olha a opção que será aprovada: as outras saem do
 * pedido e a falta de valor nelas não importa (protótipo `aprovaOpc`).
 */
export function bloqueioDaAprovacao(e: EntradaDoBloqueio): string | null {
  if (!e.consultorId) return 'Informe o consultor antes de aprovar.'
  if (e.itens.length === 0) return 'Acrescente pelo menos um serviço antes de aprovar.'
  if (e.opcoesPorServico) return MSG_FORMATO_ANTIGO
  const grupos = gruposDasOpcoes(e.itens)
  let alvo = e.itens
  if (e.comOpcoes && grupos.length > 1) {
    if (e.indiceDaOpcao === null) return null
    const grupo = grupos[e.indiceDaOpcao]
    if (!grupo) return 'Escolha a opção que o cliente aprovou.'
    alvo = grupo.map((n) => e.itens[n])
  }
  if (aguardaFornecedor(alvo, e.catalogo)) {
    return 'Faltam informações de valor (fornecedor, intérprete ou envio). Complete o orçamento antes de aprovar.'
  }
  return null
}

export interface OpcaoParaEscolher {
  indice: number
  /** "Opção 2 · Tradução Juramentada". */
  rotulo: string
  /** Valor calculado da opção, na moeda do orçamento. */
  valor: Centavos
}

/** As opções que o cliente pode ter aprovado (vazio quando o orçamento não tem opções). */
export function opcoesParaEscolher(
  itens: readonly ItemOrcamento[],
  comOpcoes: boolean,
  total: TotalDoOrcamento,
): OpcaoParaEscolher[] {
  const grupos = gruposDasOpcoes(itens)
  if (!comOpcoes || grupos.length < 2) return []
  return grupos.map((g, n) => ({
    indice: n,
    rotulo: rotuloDaOpcao(itens, g, n),
    valor: total.blocos[n]?.calculado ?? 0,
  }))
}

// ---------------------------------------------------------------------------
// Prazo informado na hora de aprovar

export interface PrazoDigitado {
  /** AAAA-MM-DD ou vazio. */
  data: string
  /** HH:MM ou vazio (sem horário definido). */
  hora: string
}

export type PrazoInformado =
  | { ok: true; prazo: { prazo: DataISO; prazoHora: string | null; prazoCliente: DataISO | null } }
  | { ok: false; mensagem: string }

const DATA = /^\d{4}-\d{2}-\d{2}$/
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/** O horário só vale para prazo fatal ou data (o banco recusa nos outros). */
export function aceitaHoraNoPrazo(tipo: PrazoTipo | null): boolean {
  return tipo === 'fatal' || tipo === 'data'
}

/**
 * Valida o prazo digitado ao aprovar e calcula o que o cliente vê: no prazo ideal, a data digitada mais a folga
 * do cliente em dias úteis (docs/04 "Prazo"); nos demais, a mesma data. A data digitada não pode ser passada.
 */
export function prazoDaAprovacao(
  tipo: PrazoTipo | null,
  digitado: PrazoDigitado,
  hoje: DataISO,
  parametros: ParametrosPrazo,
  cal: Calendario,
): PrazoInformado {
  const data = digitado.data.trim()
  if (!DATA.test(data) || !dataEhValida(data)) {
    return { ok: false, mensagem: 'Informe o prazo do job.' }
  }
  if (data < hoje) return { ok: false, mensagem: 'O prazo não pode ser uma data que já passou.' }
  const hora = digitado.hora.trim()
  if (hora && !aceitaHoraNoPrazo(tipo)) {
    return { ok: false, mensagem: 'O horário só vale para prazo fatal ou data.' }
  }
  if (hora && !HORA.test(hora)) return { ok: false, mensagem: 'Horário inválido. Use o formato 14:30.' }
  const prazoCliente =
    tipo === 'ideal' ? somarDiasUteis(baseDeContagem(data, cal), parametros.folgaPrazoClienteDu, cal) : data
  return { ok: true, prazo: { prazo: data, prazoHora: hora || null, prazoCliente } }
}
