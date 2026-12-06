// UUID v5 (RFC 4122): mesmo texto, mesmo id. Dá ids fixos aos dados de teste, para rodar de novo sem duplicar.

import { createHash } from 'node:crypto'

/** Espaço de nomes dos dados de teste (fixo; qualquer UUID serve, desde que nunca mude). */
export const ESPACO_TESTE = '6f1d2c1e-8b0a-4c3e-9a77-5d2f0e1b7a11'

export function uuidV5(nome, espaco = ESPACO_TESTE) {
  const base = Buffer.from(espaco.replace(/-/g, ''), 'hex')
  const hash = createHash('sha1')
    .update(base)
    .update(Buffer.from(String(nome), 'utf8'))
    .digest()
  const b = hash.subarray(0, 16)
  b[6] = (b[6] & 0x0f) | 0x50
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
