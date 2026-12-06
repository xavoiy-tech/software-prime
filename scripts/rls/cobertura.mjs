// Cobertura do teste de permissões (T-04): o que as migrações criam precisa ter caso em scripts/rls/casos/.
// Funções puras (recebem o texto SQL). O `cobertura.test.mjs` aplica a regra às migrações reais, no `npm run verify`.

/** Tira comentários de linha (-- ...) e de bloco. */
export function semComentarios(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
}

/** Nomes das tabelas criadas no schema public (`create table public.x`, `create table x`, com `if not exists`). */
export function tabelasDasMigracoes(texto) {
  const sql = semComentarios(texto)
  const nomes = new Set()
  for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?([a-z0-9_]+)"?\.)?"?([a-z0-9_]+)"?/gi)) {
    const schema = (m[1] ?? 'public').toLowerCase()
    if (schema === 'public') nomes.add(m[2].toLowerCase())
  }
  return [...nomes].sort()
}

/** Tabelas criadas e depois removidas (`drop table`) não precisam de caso. */
function tabelasRemovidas(texto) {
  const sql = semComentarios(texto)
  return new Set(
    [...sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?/gi)].map((m) =>
      m[1].toLowerCase(),
    ),
  )
}

/**
 * Funções com `grant execute ... to authenticated` e/ou `service_role` (executáveis por alguém de fora do banco).
 * Funções só revogadas (gatilhos) não aparecem. @returns {string[]} nomes ordenados
 */
export function funcoesExecutaveis(texto) {
  const sql = semComentarios(texto)
  const nomes = new Set()
  for (const m of sql.matchAll(
    /grant\s+execute\s+on\s+function\s+(?:public\.)?"?([a-z0-9_]+)"?\s*\([^)]*\)\s+to\s+([^;]+);/gi,
  )) {
    if (/\b(authenticated|service_role)\b/i.test(m[2])) nomes.add(m[1].toLowerCase())
  }
  return [...nomes].sort()
}

/**
 * Confere a cobertura. @returns {string[]} problemas (vazio = tudo coberto)
 */
export function conferirCobertura({
  tabelas,
  funcoes,
  casosTabelas,
  casosFuncoes,
  isentasTabelas = {},
  isentasFuncoes = {},
}) {
  const problemas = []
  const comCaso = new Set(casosTabelas)
  const comCasoFuncao = new Set(casosFuncoes)
  for (const t of tabelas) {
    if (!comCaso.has(t) && !isentasTabelas[t]) {
      problemas.push(
        `tabela "${t}" criada em supabase/migrations/ sem caso de permissão em scripts/rls/casos/tabelas.mjs (ou isenção com motivo)`,
      )
    }
  }
  for (const f of funcoes) {
    if (!comCasoFuncao.has(f) && !isentasFuncoes[f]) {
      problemas.push(
        `função "${f}" executável por authenticated/service_role sem caso em scripts/rls/casos/funcoes.mjs (ou isenção com motivo)`,
      )
    }
  }
  for (const t of casosTabelas)
    if (!tabelas.includes(t)) problemas.push(`caso de tabela "${t}" não existe nas migrações`)
  for (const f of casosFuncoes)
    if (!funcoes.includes(f)) problemas.push(`caso de função "${f}" não existe nas migrações`)
  for (const [nome, motivo] of [...Object.entries(isentasTabelas), ...Object.entries(isentasFuncoes)]) {
    if (!String(motivo).trim()) problemas.push(`isenção de "${nome}" sem motivo escrito`)
  }
  return problemas
}

export { tabelasRemovidas }
