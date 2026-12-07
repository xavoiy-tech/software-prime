// Erros da geração do Word (T-66), fora de gerarWord.ts para a tela usá-los sem carregar o código do Word.

/** Erro com texto pronto para a tela. */
export class ErroDoWord extends Error {}

/** Qualquer outra falha (inclusive o código do Word que não carregou): nunca a mensagem do navegador, em inglês. */
export const FALHA_AO_GERAR = 'Não foi possível gerar o Word. Tente de novo.'
