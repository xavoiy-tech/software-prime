/**
 * Monta a definição do PDF do orçamento (T-67) a partir do modelo de Word do consultor já aberto e da imagem da
 * assinatura já baixada. Sem rede nem banco: a geração (`gerarPdf.ts`) baixa, chama isto, desenha e registra.
 */
import type { TDocumentDefinitions } from 'pdfmake/interfaces'
import type { AvisoDoDocumento, ConteudoDoWord } from '@/domain/orcamento/conteudoWord'
import { dimensoesDaImagem, tamanhoDaAssinatura } from '../word/imagem'
import type { PartesDoPacote } from '../word/pacote'
import { dataUrlDaImagem, lerModeloDoPdf } from './cabecalhoDoModelo'
import { definicaoDoPdf, type ImagemDaAssinaturaNoPdf } from './definicaoDoPdf'

/** Pontos por EMU (a unidade de tamanho do Word). */
const EMU = 12700

/** Imagem da assinatura medida como no Word (altura 2,4 cm, largura proporcional até 6,3 cm); nula se ilegível. */
function imagemDaAssinatura(bytes: Uint8Array): ImagemDaAssinaturaNoPdf | null {
  const d = dimensoesDaImagem(bytes)
  const dataUrl = d ? dataUrlDaImagem(bytes) : null
  if (!d || !dataUrl) return null
  const { cx, cy } = tamanhoDaAssinatura(d)
  return { dataUrl, largura: cx / EMU, altura: cy / EMU }
}

export interface PdfMontado {
  definicao: TDocumentDefinitions
  /** Os que só se sabem ao gerar: imagem da assinatura ilegível, cabeçalho do modelo ilegível. */
  avisos: AvisoDoDocumento[]
}

/**
 * @param modelo partes do modelo de Word do consultor (`abrirPacote`)
 * @param imagem bytes da imagem da assinatura (só quando `conteudo.assinatura.temImagem`)
 */
export function montarPdf(
  modelo: PartesDoPacote,
  conteudo: ConteudoDoWord,
  imagem: Uint8Array | null = null,
): PdfMontado {
  const avisos: AvisoDoDocumento[] = []
  const leitura = lerModeloDoPdf(modelo, conteudo.layout)
  if (!leitura.cabecalho) avisos.push('cabecalho_ilegivel')
  let assinatura: ImagemDaAssinaturaNoPdf | null = null
  if (imagem && conteudo.assinatura.temImagem) {
    assinatura = imagemDaAssinatura(imagem)
    if (!assinatura) avisos.push('imagem_ilegivel')
  }
  return { definicao: definicaoDoPdf(conteudo, leitura, assinatura), avisos }
}
