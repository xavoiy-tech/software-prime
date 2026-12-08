// Apoio aos testes do PDF do orçamento (src/lib/pdf/*.test.ts): os dois modelos reais de Word, parte a parte
// (prototipo/*.json = referencias/modelos-word/*.docx, sem dado de cliente). Não entra na tela.

import type { PartesDoPacote } from '@/lib/word/pacote'

const JSONS = import.meta.glob<Record<string, string>>('../../prototipo/orcamento_*.json', {
  eager: true,
  import: 'default',
})

function partesDe(arquivo: string): PartesDoPacote {
  const json = Object.entries(JSONS).find(([caminho]) => caminho.endsWith(arquivo))?.[1]
  if (!json) throw new Error(`modelo ${arquivo} não encontrado`)
  return Object.fromEntries(
    Object.entries(json).map(([parte, b64]) => [parte, Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]),
  )
}

export const MODELOS_WORD = {
  padrao: partesDe('orcamento_padrao.json'),
  coordenacao: partesDe('orcamento_fernanda.json'),
}

/** PNG mínimo de largura × altura (só o cabeçalho do arquivo: serve para medir, não para desenhar). */
export function pngDeTeste(largura: number, altura: number): Uint8Array {
  const b = new Uint8Array(33)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const v = new DataView(b.buffer)
  v.setUint32(16, largura)
  v.setUint32(20, altura)
  return b
}
