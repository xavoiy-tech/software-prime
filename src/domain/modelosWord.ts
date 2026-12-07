// Modelos de Word e imagem da assinatura (T-66, parte A): o que a coordenação envia em Configurações.
// Regras: gestao/tarefas/T-66.md (R2, R4; Plano, passo 4) e docs/14 §13 (bucket privado `modelos`).
// A conferência do conteúdo do .docx (âncoras do modelo) fica em src/lib/word/conferirModelo.ts.

import { dataDeInstante } from './diasUteis'
import { formatarData } from './formato'

/** Limite do bucket `modelos` (igual ao `file_size_limit` da migração). */
export const TAMANHO_MAXIMO_MODELO = 5 * 1024 * 1024
/** Imagem da assinatura: PNG ou JPEG até 1 MB (Plano, passo 4.2). */
export const TAMANHO_MAXIMO_ASSINATURA = 1024 * 1024

export const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

export type TipoImagem = 'png' | 'jpeg'

/** Tipo da imagem pelos primeiros bytes (não pelo nome do arquivo). */
export function tipoDaImagem(bytes: Uint8Array): TipoImagem | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length >= png.length && png.every((b, i) => bytes[i] === b)) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  return null
}

export type ConferenciaImagem =
  | { ok: true; extensao: 'png' | 'jpg'; tipo: 'image/png' | 'image/jpeg' }
  | { ok: false; mensagem: string }

/** Confere a imagem da assinatura antes de enviar: PNG ou JPEG e até 1 MB. */
export function conferirImagemAssinatura(bytes: Uint8Array): ConferenciaImagem {
  const tipo = tipoDaImagem(bytes)
  if (!tipo) return { ok: false, mensagem: 'Envie uma imagem PNG ou JPEG.' }
  if (bytes.length > TAMANHO_MAXIMO_ASSINATURA) return { ok: false, mensagem: 'A imagem passa de 1 MB.' }
  return tipo === 'png'
    ? { ok: true, extensao: 'png', tipo: 'image/png' }
    : { ok: true, extensao: 'jpg', tipo: 'image/jpeg' }
}

/** Tamanho do modelo de Word: mensagem de recusa, ou nulo se cabe no bucket. */
export function conferirTamanhoDoModelo(tamanho: number): string | null {
  return tamanho > TAMANHO_MAXIMO_MODELO ? 'O arquivo passa de 5 MB.' : null
}

/** Mensagem de recusa de um .docx que não é o modelo de orçamento (lista do que falta). */
export function mensagemModeloRecusado(faltas: readonly string[]): string {
  return `Este arquivo não é o modelo de orçamento. Falta: ${faltas.join(', ')}.`
}

/** Cada envio é um objeto novo no bucket; o antigo fica (nunca apagar). `id` = identificador novo (uuid). */
export function caminhoDoModelo(codigo: string, id: string): string {
  return `word/${codigo}/${id}.docx`
}

export function caminhoDaAssinatura(pessoaId: string, id: string, extensao: 'png' | 'jpg'): string {
  return `assinaturas/${pessoaId}/${id}.${extensao}`
}

/** "Enviado em 07/12/2026" (data de São Paulo) ou "Não enviado". */
export function situacaoDoModelo(enviadoEm: string | null): string {
  if (!enviadoEm) return 'Não enviado'
  return `Enviado em ${formatarData(dataDeInstante(enviadoEm))}`
}
