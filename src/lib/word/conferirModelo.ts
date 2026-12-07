/**
 * Confere se um .docx é o modelo de orçamento do layout (T-66, Plano 3.4): usado no envio do modelo em
 * Configurações, antes de subir o arquivo. Devolve o que falta (vazio = é o modelo).
 */
import type { ModeloWord } from '@/domain/configuracao'
import { ANCORA_ASSINATURA, ANCORAS } from './ancoras'
import { type PartesDoPacote, textoDaParte } from './pacote'

const DOCUMENTO = 'word/document.xml'

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decodificar(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (inteira, e: string) => {
    if (e[0] === '#') {
      const codigo = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1))
      return Number.isFinite(codigo) ? String.fromCodePoint(codigo) : inteira
    }
    return ENTIDADES[e] ?? inteira
  })
}

/**
 * Textos do corpo do documento: cada `w:t` (na ordem) e o texto de cada parágrafo (`w:p`, juntando os seus `w:t`).
 * Parágrafo dentro de parágrafo (caixa de texto) conta como parágrafo próprio.
 */
export function textosDoDocumento(xml: string): { trechos: string[]; paragrafos: string[] } {
  const trechos: string[] = []
  const paragrafos: string[] = []
  const pilha: number[] = []
  const marca = /<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>|<w:t(?=[\s>])[^>]*>([^<]*)<\/w:t>/g
  for (const m of xml.matchAll(marca)) {
    if (m[0].startsWith('</w:p')) {
      pilha.pop()
    } else if (m[0].startsWith('<w:p')) {
      paragrafos.push('')
      if (m[1] !== '/') pilha.push(paragrafos.length - 1)
    } else {
      const texto = decodificar(m[2] ?? '')
      trechos.push(texto)
      const atual = pilha[pilha.length - 1]
      if (atual !== undefined) paragrafos[atual] += texto
    }
  }
  return { trechos, paragrafos }
}

/** Nome e cargo são os dois primeiros parágrafos com texto depois de "Atenciosamente," (R4). */
function temNomeECargo(paragrafos: string[]): boolean {
  const i = paragrafos.findIndex((p) => p.trim() === ANCORA_ASSINATURA)
  if (i < 0) return false
  return paragrafos.slice(i + 1).filter((p) => p.trim() !== '').length >= 2
}

/**
 * O que falta no .docx para ser o modelo do layout. Vazio = é o modelo.
 * @param partes pacote aberto (abrirPacote)
 */
export function conferirModelo(partes: PartesDoPacote, layout: ModeloWord): string[] {
  const xml = textoDaParte(partes, DOCUMENTO)
  if (xml === null) return ['o texto do documento Word']
  const { trechos, paragrafos } = textosDoDocumento(xml)
  const faltas = ANCORAS[layout].filter((a) => !trechos.some((t) => a.acha(t))).map((a) => a.descricao)
  if (!temNomeECargo(paragrafos)) faltas.push(`nome e cargo depois de "${ANCORA_ASSINATURA}"`)
  return faltas
}
