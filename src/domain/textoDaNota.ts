/**
 * T-155. Texto sugerido da nota além da frase do serviço, na ordem da resposta 11 da Fernanda (4ª rodada, 11/12):
 * orçamento e solicitante; vencimento (ou parcelas); banco, agência, conta e Pix da empresa; valor líquido a pagar,
 * valor total bruto e impostos. Funções puras, sem tela e sem banco; tudo em reais (T-140).
 *
 * O documento do cliente (CPF/CNPJ/Tax ID) fica no cabeçalho da nota, nunca neste texto. Nunca entra dado de pessoa da
 * equipe: banco e Pix são só os da empresa (Configurações).
 * Provisório (pergunta à Fernanda): "impostos detalhados" = uma linha "Impostos (18%)" com o imposto padrão.
 */

import type { TipoChavePix } from './configuracao'
import type { DataISO } from './diasUteis'
import { formatarDecimalBR } from './dinheiro'
import { formatarData, formatarDinheiro } from './formato'
import { linhaDoPix } from './orcamento/emailOrcamento'
import { type Parcela, textoDasParcelas } from './parcelas'

export interface OrcamentoDaNota {
  /** Número como aparece ("34395" ou o antigo "U123"); vazio = sem número. */
  numero: string
  solicitante: string | null
}

function semRepetir(textos: readonly (string | null | undefined)[]): string[] {
  return [...new Set(textos.map((t) => t?.trim() ?? '').filter((t) => t !== ''))]
}

/** "Orçamento 34395 · Solicitante: Maria"; vários, sem repetir e na ordem: "Orçamentos A, B · Solicitantes: X, Y". */
export function linhaDoOrcamentoEDoSolicitante(orcamentos: readonly OrcamentoDaNota[]): string | null {
  const numeros = semRepetir(orcamentos.map((o) => o.numero))
  const solicitantes = semRepetir(orcamentos.map((o) => o.solicitante))
  const partes: string[] = []
  if (numeros.length > 0) partes.push(`Orçamento${numeros.length > 1 ? 's' : ''} ${numeros.join(', ')}`)
  if (solicitantes.length > 0)
    partes.push(`Solicitante${solicitantes.length > 1 ? 's' : ''}: ${solicitantes.join(', ')}`)
  return partes.length > 0 ? partes.join(' · ') : null
}

export interface VencimentoDaNota {
  /** O vencimento da janela (digitado ou sugerido). */
  vencimento: DataISO | null
  /** Nota única de job em parcelas: cada parcela com o vencimento (mesma posição nas duas listas). */
  parcelas?: { parcelas: readonly Parcela[]; vencimentos: readonly (DataISO | null)[] } | null
  /** Nota só de uma parcela: qual é e de quantas. */
  parcelaVigente?: { numero: number; de: number } | null
}

/** "Parcela 2 de 3 – vence …", as parcelas da nota única ou "Vencimento: …"; sem data nenhuma, sem linha. */
export function linhaDoVencimento({ vencimento, parcelas, parcelaVigente }: VencimentoDaNota): string | null {
  if (parcelaVigente) {
    const quando = vencimento ? `vence ${formatarData(vencimento)}` : 'sem vencimento'
    return `Parcela ${parcelaVigente.numero} de ${parcelaVigente.de} – ${quando}`
  }
  if (parcelas && parcelas.parcelas.length > 0) return textoDasParcelas(parcelas.parcelas, parcelas.vencimentos)
  return vencimento ? `Vencimento: ${formatarData(vencimento)}` : null
}

/** Banco e Pix da empresa, de Configurações. Nunca de consultor ou de dado bancário de pessoa. */
export interface PagamentoDaNota {
  banco: string | null
  agencia: string | null
  conta: string | null
  chave: string | null
  tipo: TipoChavePix | null
  titular: string | null
}

/** "Banco: X · Agência: 0001 · Conta: 123-4"; só o que está preenchido. */
export function linhaDoBanco({ banco, agencia, conta }: PagamentoDaNota): string | null {
  const partes = [
    ['Banco', banco],
    ['Agência', agencia],
    ['Conta', conta],
  ].flatMap(([rotulo, valor]) => (valor?.trim() ? [`${rotulo}: ${valor.trim()}`] : []))
  return partes.length > 0 ? partes.join(' · ') : null
}

/** "Chave pix (CNPJ): 12.345.678/0001-90 – Titular: …"; sem chave, sem linha. */
export function linhaDaChavePix({ chave, tipo, titular }: PagamentoDaNota): string | null {
  const { linha } = linhaDoPix({ chave, tipo }, true)
  if (!linha) return null
  const nome = titular?.trim()
  return `${linha}${nome ? ` – Titular: ${nome}` : ''}`
}

/** Os totais da nota (`totaisDaNota`), em centavos; `impostoPct` na escala 2 (18% = 1800), zero = sem imposto. */
export interface ValoresDoTexto {
  liquido: number
  bruto: number
  imposto: number
  impostoPct: number
}

/** "Valor líquido a pagar", "Valor total bruto" e "Impostos (18%)"; sem imposto (invoice), a última não sai. */
export function linhasDosValores({ liquido, bruto, imposto, impostoPct }: ValoresDoTexto): string[] {
  const linhas = [
    `Valor líquido a pagar: ${formatarDinheiro(liquido, 'BRL')}`,
    `Valor total bruto: ${formatarDinheiro(bruto, 'BRL')}`,
  ]
  if (impostoPct > 0) {
    const pct = formatarDecimalBR(impostoPct, 2, { minimoCasas: 0 })
    linhas.push(`Impostos (${pct}%): ${formatarDinheiro(imposto, 'BRL')}`)
  }
  return linhas
}

export interface EntradaDoTextoDaNota {
  orcamentos: readonly OrcamentoDaNota[]
  vencimento: VencimentoDaNota
  pagamento: PagamentoDaNota
  valores: ValoresDoTexto
}

/** Junta as linhas, uma por linha, na ordem da resposta 11, omitindo as vazias. */
export function montarTextoDaNota({ orcamentos, vencimento, pagamento, valores }: EntradaDoTextoDaNota): string {
  return [
    linhaDoOrcamentoEDoSolicitante(orcamentos),
    linhaDoVencimento(vencimento),
    linhaDoBanco(pagamento),
    linhaDaChavePix(pagamento),
    ...linhasDosValores(valores),
  ]
    .filter((l): l is string => !!l)
    .join('\n')
}
