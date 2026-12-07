// Registro dos casos do teste de permissões (T-04). Tabela nova, política nova ou função executável nova
// em `supabase/migrations/` PRECISA de caso aqui, no mesmo PR (o `npm run verify` falha se faltar).

export { BUCKETS } from './buckets.mjs'
export { FUNCOES, FUNCOES_ISENTAS } from './funcoes.mjs'
export { TABELAS, TABELAS_ISENTAS } from './tabelas.mjs'
