/**
 * T-155. Texto sugerido da nota além da frase do serviço: orçamento e solicitante, valor e parcela, pagamento (Pix da
 * empresa) e dados fiscais do cliente. Funções puras, sem tela e sem banco; tudo em reais (T-140).
 *
 * Nunca entra dado de pessoa da equipe: a chave Pix é só a da empresa (Configurações) e o documento é só o do cliente.
 * Provisório (perguntas abertas na T-155): a linha de dados fiscais traz só o documento do cliente; o imposto fica
 * para depois da decisão da Fernanda e entra como mais um pedaço desta mesma linha.
 */

import type { TipoCliente } from './clientes'
import type { TipoChavePix } from './configuracao'
import type { DataISO } from './diasUteis'
import { formatarDocumento, soDigitos } from './documentos'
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

export interface ValorDaNota {
  /** Total da nota, em centavos de real. */
  total: number
  /** Nota única de job em parcelas: cada parcela com o vencimento (mesma posição nas duas listas). */
  parcelas?: { parcelas: readonly Parcela[]; vencimentos: readonly (DataISO | null)[] } | null
  /** Nota só de uma parcela: qual é e de quantas. O valor é o `total`. */
  parcelaVigente?: { numero: number; de: number; vencimento: DataISO | null } | null
}

/** "Valor: R$ 3.000,00", com as parcelas (nota única) ou "Parcela 2 de 3 – Valor: … – vence …" (só uma parcela). */
export function linhaDoValorEDaParcela({ total, parcelas, parcelaVigente }: ValorDaNota): string {
  const valor = `Valor: ${formatarDinheiro(total, 'BRL')}`
  if (parcelaVigente) {
    const quando = parcelaVigente.vencimento ? `vence ${formatarData(parcelaVigente.vencimento)}` : 'sem vencimento'
    return `Parcela ${parcelaVigente.numero} de ${parcelaVigente.de} – ${valor} – ${quando}`
  }
  if (parcelas && parcelas.parcelas.length > 0)
    return `${valor} – ${textoDasParcelas(parcelas.parcelas, parcelas.vencimentos)}`
  return valor
}

export interface PagamentoDaNota {
  /** Chave Pix da empresa, de Configurações. Nunca de consultor ou de dado bancário de pessoa. */
  chave: string | null
  tipo: TipoChavePix | null
  titular: string | null
}

/** "Pagamento: Chave pix (CNPJ): 12.345.678/0001-90 – Titular: …"; sem chave, sem linha. */
export function linhaDoPagamento({ chave, tipo, titular }: PagamentoDaNota): string | null {
  const { linha } = linhaDoPix({ chave, tipo }, true)
  if (!linha) return null
  const nome = titular?.trim()
  return `Pagamento: ${linha}${nome ? ` – Titular: ${nome}` : ''}`
}

/** "CPF", "CNPJ", "Tax ID" (cliente de fora) ou "Documento" quando o número não bate com nenhum. */
export function rotuloDoDocumentoDoCliente(tipo: TipoCliente | null, documento: string): string {
  if (tipo === 'estrangeira') return 'Tax ID'
  const tamanho = soDigitos(documento).length
  if (tamanho === 11) return 'CPF'
  if (tamanho === 14) return 'CNPJ'
  return 'Documento'
}

export interface FiscalDaNota {
  tipoCliente: TipoCliente | null
  /** Documento do cliente (CPF, CNPJ ou Tax ID); vazio = não cadastrado. */
  documentoDoCliente: string | null
}

/** "Dados fiscais: CNPJ do cliente 11.222.333/0001-81"; sem documento, sem linha. Tax ID não é formatado. */
export function linhaDosDadosFiscais({ tipoCliente, documentoDoCliente }: FiscalDaNota): string | null {
  const documento = documentoDoCliente?.trim()
  if (!documento) return null
  const mostrado = tipoCliente === 'estrangeira' ? documento : formatarDocumento(documento)
  return `Dados fiscais: ${rotuloDoDocumentoDoCliente(tipoCliente, documento)} do cliente ${mostrado}`
}

export interface EntradaDoTextoDaNota {
  orcamentos: readonly OrcamentoDaNota[]
  valor: ValorDaNota
  pagamento?: PagamentoDaNota | null
  fiscal?: FiscalDaNota | null
}

/** Junta as linhas (orçamento, valor e parcela, pagamento, dados fiscais), uma por linha, omitindo as vazias. */
export function montarTextoDaNota({ orcamentos, valor, pagamento, fiscal }: EntradaDoTextoDaNota): string {
  return [
    linhaDoOrcamentoEDoSolicitante(orcamentos),
    linhaDoValorEDaParcela(valor),
    pagamento ? linhaDoPagamento(pagamento) : null,
    fiscal ? linhaDosDadosFiscais(fiscal) : null,
  ]
    .filter((l): l is string => !!l)
    .join('\n')
}
