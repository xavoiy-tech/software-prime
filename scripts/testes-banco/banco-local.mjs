// SQL como dono do banco no BANCO DESCARTÁVEL do CI (T-187). O `supabase db query` local usa comando preparado e
// recusa vários comandos num arquivo ("cannot insert multiple commands into a prepared statement"), então os scripts
// usam o `psql` do executor do GitHub contra a porta local do `supabase start` (api.port 54321, db.port 54322 em
// supabase/config.jsonc). A senha é a padrão do banco local (não vale fora dele). Endereço fixo: nunca um projeto remoto.

/** Comando fixo (para spawn com shell): roda o arquivo numa sessão; só os valores saem (-q -A -t), e para no 1º erro. */
export function comandoPsql(arquivo, { leitura = false } = {}) {
  const somenteLeitura = leitura ? '-c "set default_transaction_read_only = on" ' : ''
  return `PGPASSWORD=postgres psql -h 127.0.0.1 -p 54322 -U postgres -d postgres -X -q -A -t -v ON_ERROR_STOP=1 ${somenteLeitura}-f "${arquivo}"`
}

/** Valores impressos pelo psql (-A -t), uma linha por valor, sem linhas vazias. */
export const linhasDaSaida = (saida) =>
  String(saida ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** O último valor impresso, como número (NaN se não houver). */
export const ultimoNumero = (saida) => {
  const linhas = linhasDaSaida(saida)
  return linhas.length ? Number(linhas[linhas.length - 1]) : Number.NaN
}

/** A primeira linha de erro do psql, sem o resto (o SQL não vai para o registro). */
export const primeiroErro = (texto) => /ERROR:[^\n]*/.exec(String(texto ?? ''))?.[0] ?? null
