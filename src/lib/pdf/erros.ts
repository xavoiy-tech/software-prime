// Erros da geração do PDF (T-67), fora de gerarPdf.ts para a tela usá-los sem carregar o código do PDF.

/** Erro com texto pronto para a tela. */
export class ErroDoPdf extends Error {}

/** Qualquer outra falha (inclusive o código do PDF que não carregou): nunca a mensagem do navegador, em inglês. */
export const FALHA_AO_GERAR_PDF = 'Não foi possível gerar o PDF. Tente de novo.'
