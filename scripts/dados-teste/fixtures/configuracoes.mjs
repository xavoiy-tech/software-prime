// Configurações da empresa de teste (T-14). Só preenche campo VAZIO; nada aqui é dado real.
// CNPJ só com zeros (não é um CNPJ válido); Pix em e-mail de domínio reservado (.invalid).
// O imposto padrão não entra aqui: nunca fica vazio (o banco começa com 18%) e só muda por salvar_imposto_padrao (T-168).

export const CONFIGURACAO_TESTE = {
  cnpj: '00000000000000',
  razao_social: 'Prime Exemplo Ltda (teste)',
  chave_pix: 'teste-pix@exemplo.invalid',
  tipo_chave_pix: 'email',
  titular_pix: 'Prime Exemplo Ltda (teste)',
  preco_apostila: 150,
  preco_reconhecimento_firma: 25,
}

/**
 * Imposto padrão (T-168). Antes da T-168 os dados de teste gravavam 6% na homologação; o imposto agora é 18%. Só o
 * valor antigo de teste é trocado (por salvar_imposto_padrao, como a coordenação faria); outro valor fica como está.
 */
export const IMPOSTO_TESTE = { antigo: 6, novo: 18 }
