// Ambiente de TESTE (T-184): versões construídas para a homologação (endereço fixo de testes; a prévia por PR saiu na T-187) trazem
// `VITE_AMBIENTE=teste` no build e mostram uma faixa fixa na tela. A produção e o `npm run dev` comum não têm a variável.

export const TEXTO_AMBIENTE_DE_TESTE = 'AMBIENTE DE TESTE · dados inventados · não é o sistema de verdade'

/** Só o valor exato `teste` liga o aviso; qualquer outra coisa (ou nada) é o sistema normal. */
export function ambienteDeTeste(valor: string | undefined): boolean {
  return valor?.trim().toLowerCase() === 'teste'
}

export const EH_AMBIENTE_DE_TESTE = ambienteDeTeste(import.meta.env.VITE_AMBIENTE as string | undefined)
