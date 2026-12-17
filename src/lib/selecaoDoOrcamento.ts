// A leitura aninhada do orçamento, sem depender do cliente do Supabase (a exportação a usa com cliente de fora).

/** Leitura aninhada do orçamento com opções, itens, destinos, intérpretes, arquivos, extras, eventos e previstas. */
export const SELECAO_ARVORE =
  '*, orcamento_opcoes(*, orcamento_itens(*, orcamento_item_destinos(*, orcamento_destino_profissionais(*)), ' +
  'orcamento_item_arquivos(*), orcamento_item_extras(*), orcamento_item_eventos(*), orcamento_item_paginas_previstas(*))), ' +
  'orcamento_parcelas(numero, valor)'
