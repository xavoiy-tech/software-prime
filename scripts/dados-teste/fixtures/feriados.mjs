// Feriados extras de teste (T-13). O nome começa com o marcador, para a limpeza achar só estes.
// Todos inventados; nenhum coincide com feriado nacional.

export const MARCADOR_FERIADO = '[TESTE] '

export const FERIADOS_TESTE = [
  // Meio de semana (quarta-feira): muda o prazo em dias úteis.
  { data: '2026-12-16', nome: `${MARCADOR_FERIADO}Feriado local de exemplo` },
  // "Ponte" colada num fim de semana (sexta-feira).
  { data: '2027-05-28', nome: `${MARCADOR_FERIADO}Ponte de exemplo` },
  // Já passado.
  { data: '2026-03-10', nome: `${MARCADOR_FERIADO}Recesso passado de exemplo` },
]
