import { BotaoDocumento, type PropsDoBotaoDocumento } from './BotaoDocumento'

export { MODELO_NAO_ENVIADO } from './BotaoDocumento'

/** Botão "Orçamento Word" (N-34, T-66 R14): baixa o .docx no modelo do consultor. */
export function BotaoWord(props: PropsDoBotaoDocumento) {
  return <BotaoDocumento formato="docx" {...props} />
}

/** Botão "Orçamento PDF" (N-35, T-67 R4): nas mesmas situações do Word, baixa o PDF com o mesmo conteúdo. */
export function BotaoPdf(props: PropsDoBotaoDocumento) {
  return <BotaoDocumento formato="pdf" {...props} />
}
