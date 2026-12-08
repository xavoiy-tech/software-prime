// Lista ordenada dos blocos de dados de teste. Uma tarefa que cria tabela acrescenta aqui UMA linha
// (e um arquivo de bloco, a partir de _modelo.mjs). A ordem é a da semeadura; a limpeza vai ao contrário
// (os blocos com `limpaPorUltimo` saem por último).

import assinaturas from './assinaturas.mjs'
import clientes from './clientes.mjs'
import configuracoes from './configuracoes.mjs'
import equipe from './equipe.mjs'
import externos from './externos.mjs'
import feriados from './feriados.mjs'
import financeiro from './financeiro.mjs'
import jobs from './jobs.mjs'
import modelos from './modelos.mjs'
import orcamentos from './orcamentos.mjs'

export const BLOCOS = [
  feriados,
  configuracoes,
  equipe,
  assinaturas,
  externos,
  clientes,
  orcamentos,
  modelos,
  jobs,
  financeiro,
]
