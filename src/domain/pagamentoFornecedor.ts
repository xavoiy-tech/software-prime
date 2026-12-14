// Quando o fornecedor externo recebe e quando vence (T-17, docs/06 "Quando o fornecedor recebe").
// A contagem é em dias CORRIDOS, como o protótipo (`venc`); o vencimento que cai em sábado, domingo ou feriado
// passa ao próximo dia útil (docs/07 "Decisões da 1ª rodada"; T-89 R4).

import { type Calendario, type DataISO, ehDiaUtil, proximoDiaUtil, somarDias, validarData } from './diasUteis'

export type ModoPagamento = 'aprovacao' | 'dias' | 'mes20' | 'outro' | 'antecipado' | 'combinado'

export const DIAS_PADRAO = 30

const ROTULO_FIXO: Record<Exclude<ModoPagamento, 'dias' | 'outro'>, string> = {
  aprovacao: 'Mediante aprovação',
  mes20: 'Dia 20 do mês seguinte',
  antecipado: 'Antecipado',
  combinado: 'Combinado caso a caso',
}

export interface PagamentoFornecedor {
  modo: ModoPagamento
  /** Só no modo `dias`. */
  dias: number | null
  /** Só no modo `outro`. */
  texto: string | null
}

/**
 * Fornecedor externo sem "quando pagar" cadastrado: vence em 30 dias da conclusão, como o cadastro novo (T-169). É o
 * único padrão: a lista "A pagar", o financeiro do job e a previsão de caixa usam este (provisório, rodada 5).
 */
export const QUANDO_PAGAR_PADRAO: Pick<PagamentoFornecedor, 'modo' | 'dias'> = { modo: 'dias', dias: DIAS_PADRAO }

/**
 * Vencimento a partir da conclusão: dia 20 do mês seguinte, conclusão + N dias corridos, ou a própria data.
 * Em qualquer dos modos, data sem expediente passa ao próximo dia útil.
 */
export function vencimentoFornecedor(
  concluidaEm: DataISO,
  modo: ModoPagamento,
  dias: number | null,
  cal: Calendario,
): DataISO {
  validarData(concluidaEm)
  const data = vencimentoNoCalendario(concluidaEm, modo, dias)
  return ehDiaUtil(data, cal) ? data : proximoDiaUtil(data, cal)
}

/** A data contada, antes de olhar se há expediente. */
function vencimentoNoCalendario(concluidaEm: DataISO, modo: ModoPagamento, dias: number | null): DataISO {
  if (modo === 'mes20') {
    const ano = Number(concluidaEm.slice(0, 4))
    const mes = Number(concluidaEm.slice(5, 7))
    const [a, m] = mes === 12 ? [ano + 1, 1] : [ano, mes + 1]
    return `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-20`
  }
  if (modo === 'dias') return somarDias(concluidaEm, dias ?? DIAS_PADRAO)
  return concluidaEm
}

/** Texto da lista (`pagTxt`): "30 dias após a entrega", "Dia 20 do mês seguinte"… */
export function textoPagamento(modo: ModoPagamento, dias: number | null, texto: string | null): string {
  if (modo === 'dias') return `${dias ?? DIAS_PADRAO} dias após a entrega`
  if (modo === 'outro') return texto?.trim() || 'Outro'
  return ROTULO_FIXO[modo]
}

/** Mensagens do formulário (vazio = pode salvar), as do protótipo. */
export function validarPagamento(p: PagamentoFornecedor): string[] {
  if (p.modo === 'dias' && !(p.dias !== null && Number.isSafeInteger(p.dias) && p.dias > 0))
    return ['Informe quantos dias após a entrega']
  if (p.modo === 'outro' && !p.texto?.trim()) return ['Descreva a forma de pagamento']
  return []
}

// -- Opções do formulário (`pesForm`): "30 dias" é uma opção própria do modo `dias` ----------------------------

export type OpcaoQuandoPagar = 'aprovacao' | 'd30' | 'dias' | 'mes20' | 'outro' | 'antecipado' | 'combinado'

export const OPCOES_QUANDO_PAGAR: ReadonlyArray<{ valor: OpcaoQuandoPagar; rotulo: string }> = [
  { valor: 'aprovacao', rotulo: 'Mediante aprovação' },
  { valor: 'd30', rotulo: '30 dias após a entrega' },
  { valor: 'dias', rotulo: 'Outra quantidade de dias após a entrega' },
  { valor: 'mes20', rotulo: 'Dia 20 do mês seguinte' },
  { valor: 'outro', rotulo: 'Outro (descrever)' },
]

/** Opção que o formulário mostra para o que está gravado (legados aparecem só se já estiverem gravados). */
export function opcaoQuandoPagar(modo: ModoPagamento, dias: number | null): OpcaoQuandoPagar {
  if (modo === 'dias') return (dias ?? DIAS_PADRAO) === DIAS_PADRAO ? 'd30' : 'dias'
  return modo
}

/** Opções oferecidas: as cinco do formulário e, se já gravado, o modo legado. */
export function opcoesQuandoPagar(modoAtual: ModoPagamento | null): Array<{ valor: OpcaoQuandoPagar; rotulo: string }> {
  const legado = modoAtual === 'antecipado' || modoAtual === 'combinado' ? modoAtual : null
  return legado
    ? [...OPCOES_QUANDO_PAGAR.map((o) => ({ ...o })), { valor: legado, rotulo: ROTULO_FIXO[legado] }]
    : OPCOES_QUANDO_PAGAR.map((o) => ({ ...o }))
}

/** Opção escolhida + dias e texto digitados → o que se grava. Dias e texto só valem no modo que os usa. */
export function pagamentoDaOpcao(
  opcao: OpcaoQuandoPagar,
  diasDigitados: number | null,
  texto: string,
): PagamentoFornecedor {
  switch (opcao) {
    case 'd30':
      return { modo: 'dias', dias: DIAS_PADRAO, texto: null }
    case 'dias':
      return { modo: 'dias', dias: diasDigitados, texto: null }
    case 'outro':
      return { modo: 'outro', dias: null, texto: texto.trim() || null }
    default:
      return { modo: opcao, dias: null, texto: null }
  }
}
