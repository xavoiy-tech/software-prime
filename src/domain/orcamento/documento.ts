/**
 * Pedaços comuns ao Word (T-66) e ao PDF (T-67) do orçamento: nome do arquivo, data por extenso, duração,
 * texto da condição de pagamento, modelo e assinatura do consultor. Regras puras, sem banco nem relógio.
 *
 * Fontes: docs/04 "Saídas do orçamento > Word e PDF"; protótipo `dataLonga` l. 1085, `hm` l. 323,
 * `orcModel` l. 1038-1039, `usaModeloFe` l. 1072, `assinDe`/`cargoDe` l. 404-405 (sem nomes nem cargos fixos).
 */

import { type CondicaoDoCliente, type CondicaoPagamento, type DocumentoFiscal, textoCondicao } from '../clientes'
import type { ModeloWord } from '../configuracao'
import type { DataISO } from '../diasUteis'
import type { ConfiguracaoDoPix } from './emailOrcamento'

// ---------------------------------------------------------------------------
// R15: nome do arquivo

/** Caracteres que o Windows não aceita em nome de arquivo. */
const PROIBIDOS = /[\\/:*?"<>|]/g

function limpar(texto: string): string {
  return texto.replace(PROIBIDOS, ' ').replace(/\s+/g, ' ').trim()
}

/** "34398 - Cliente.docx"; sem cliente, "34398.docx". */
export function nomeDoArquivoDoOrcamento(numero: string, cliente: string | null, extensao: 'docx' | 'pdf'): string {
  const n = limpar(numero)
  const c = limpar(cliente ?? '')
  return `${c ? `${n} - ${c}` : n}.${extensao}`
}

// ---------------------------------------------------------------------------
// R6: data por extenso

const MESES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
]

/** "2026-12-05" → "5 de dezembro de 2026" (dia sem zero, mês minúsculo). */
export function dataPorExtenso(iso: DataISO): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!m) throw new Error(`data inválida: ${iso}`)
  const mes = MESES[Number(m[2]) - 1]
  if (!mes) throw new Error(`data inválida: ${iso}`)
  return `${Number(m[3])} de ${mes} de ${m[1]}`
}

// ---------------------------------------------------------------------------
// Duração do vídeo (`hm`)

/** 80 → "1h20"; 60 → "1h"; 45 → "0h45". */
export function duracaoEmHoras(minutos: number): string {
  const m = Math.max(0, Math.round(minutos))
  const resto = m % 60
  return `${Math.floor(m / 60)}h${resto ? String(resto).padStart(2, '0') : ''}`
}

// ---------------------------------------------------------------------------
// R11: condição de pagamento

/**
 * Texto da condição do orçamento (`textoCondicao`) + " · sem emissão de nota fiscal" ou " · emissão de invoice".
 * Condição desconhecida: "a combinar" (como o protótipo).
 */
export function textoCondicaoDoOrcamento(
  cond: CondicaoDoCliente,
  condicoes: readonly CondicaoPagamento[],
  documentoFiscal: DocumentoFiscal,
): string {
  const texto = textoCondicao(cond, condicoes) || 'a combinar'
  if (documentoFiscal === 'sem') return `${texto} · sem emissão de nota fiscal`
  if (documentoFiscal === 'invoice') return `${texto} · emissão de invoice`
  return texto
}

// ---------------------------------------------------------------------------
// R3, R4: modelo e assinatura do consultor

/** A linha de `assinaturas_consultores` do consultor, como as regras precisam dela. */
export interface AssinaturaDoConsultor {
  cargo: string | null
  modeloWord: ModeloWord
  imagemAssinaturaPath: string | null
}

/** R3: o modelo vem da configuração do consultor; sem linha, o padrão. Nunca pelo nome ou pela função. */
export function modeloDoConsultor(assinatura: Pick<AssinaturaDoConsultor, 'modeloWord'> | null): ModeloWord {
  return assinatura?.modeloWord ?? 'padrao'
}

/**
 * T-121, R4: a chave Pix impressa é a do consultor do orçamento, se ele tem uma; em branco, a da empresa. Quem
 * decide é o consultor do orçamento (não quem clica, nem o modelo). Sem nenhuma das duas, a chave vem vazia e
 * `linhaDoPix` devolve o aviso. A chave da empresa chega por argumento e nunca fica no código.
 */
export function pixDoDocumento(doConsultor: ConfiguracaoDoPix | null, daEmpresa: ConfiguracaoDoPix): ConfiguracaoDoPix {
  return doConsultor?.chave?.trim() ? doConsultor : daEmpresa
}

export type AvisoDaAssinatura = 'cargo_nao_configurado'

export interface AssinaturaNoDocumento {
  nome: string
  /** Nulo = a linha do cargo sai do documento. */
  cargo: string | null
  temImagem: boolean
  avisos: AvisoDaAssinatura[]
}

/** R4: nome de assinatura (ou o nome), cargo e imagem da configuração. */
export function assinaturaDoConsultor(
  pessoa: { nome: string; nomeAssinatura: string | null },
  assinatura: AssinaturaDoConsultor | null,
): AssinaturaNoDocumento {
  const nome = pessoa.nomeAssinatura?.trim() || pessoa.nome.trim()
  const cargo = assinatura?.cargo?.trim() || null
  return {
    nome,
    cargo,
    temImagem: !!assinatura?.imagemAssinaturaPath,
    avisos: cargo ? [] : ['cargo_nao_configurado'],
  }
}
