// Classificação do resultado de uma operação (T-04). Função pura: decide só com o erro e a quantidade de linhas.
//
//   permitido    o banco aceitou (ou aceitou a política e barrou o dado de propósito, ver abaixo)
//   negado       o banco recusou por permissão (42501) ou escondeu as linhas (RLS filtra sem erro)
//   inconclusivo erro que não diz nada sobre permissão (dado de caso inválido, sessão vencida, rede...)
//
// A homologação NÃO desfaz escritas de teste (Prefer: tx=rollback é ignorado), então nenhuma escrita do teste pode
// ser gravada. As escritas são desenhadas para falhar numa restrição da tabela, DEPOIS da política:
//   - insert: o Postgres confere a política (WITH CHECK) antes das restrições (não nulo, único, chave estrangeira).
//     Erro de restrição (classe 23) = a política deixou passar, e nada foi gravado.
//   - update: põe uma coluna obrigatória em nulo. Linha visível e política aceita = erro 23502 (não gravou);
//     linha escondida pela RLS = 0 linhas, sem erro (negado).
//   - delete: com um identificador que não existe. Sem permissão de excluir no banco o erro é 42501.
//   - função: chamada com dado inválido. 42501 = autorização recusada; P0001 = autorização passou, dado recusado.
// Se uma escrita der SUCESSO com linhas, algo está errado (gravou): o teste para e falha (`gravou`).

export const NEGADO = 'negado'
export const PERMITIDO = 'permitido'
export const INCONCLUSIVO = 'inconclusivo'

const ehPermissao = (e) =>
  e?.code === '42501' || /permission denied|row-level security|new row violates row-level/i.test(e?.message ?? '')
const ehRestricaoDeDado = (e) => /^23/.test(String(e?.code ?? ''))
const ehSessaoInvalida = (e) => /^PGRST30[0-9]$/.test(String(e?.code ?? '')) || /jwt/i.test(e?.message ?? '')

/** Erro de "função não encontrada" do PostgREST (a função não existe, ou o papel não a enxerga). */
export const funcaoNaoEncontrada = (e) => e?.code === 'PGRST202'
/** Erro de "tabela não encontrada" (PostgREST ou Postgres). */
export const tabelaNaoEncontrada = (e) =>
  e?.code === 'PGRST205' ||
  e?.code === '42P01' ||
  /could not find the table|relation .* does not exist/i.test(e?.message ?? '')

/**
 * @param {{ operacao: 'select'|'insert'|'update'|'delete'|'rpc', error?: object|null, linhas?: number }} p
 * @returns {{ resultado: string, detalhe: string, gravou?: boolean }}
 */
export function classificar({ operacao, error, linhas = 0 }) {
  if (error) {
    if (ehPermissao(error)) return { resultado: NEGADO, detalhe: `permissão negada (${error.code ?? 'sem código'})` }
    if (ehSessaoInvalida(error)) {
      return { resultado: INCONCLUSIVO, detalhe: `sessão inválida (${error.code ?? 'sem código'})` }
    }
    if ((operacao === 'insert' || operacao === 'update') && ehRestricaoDeDado(error)) {
      return { resultado: PERMITIDO, detalhe: `política deixou passar; a restrição de dado barrou (${error.code})` }
    }
    if (operacao === 'rpc' && error.code === 'P0001') {
      return { resultado: PERMITIDO, detalhe: 'autorização passou; a função recusou o dado (P0001)' }
    }
    return { resultado: INCONCLUSIVO, detalhe: `erro que não diz nada sobre permissão (${error.code ?? 'sem código'})` }
  }
  if (operacao === 'rpc') return { resultado: PERMITIDO, detalhe: 'função executou' }
  if (linhas > 0) {
    const escrita = operacao === 'insert' || operacao === 'update' || operacao === 'delete'
    return { resultado: PERMITIDO, detalhe: `${linhas} linha(s)`, gravou: escrita }
  }
  // Sem erro e sem linhas: a RLS escondeu (select/update/delete) ou o insert não devolveu nada.
  if (operacao === 'insert') return { resultado: INCONCLUSIVO, detalhe: 'insert sem erro e sem linha devolvida' }
  return { resultado: NEGADO, detalhe: '0 linhas (a RLS filtrou)' }
}

/**
 * Exclusão: o esperado é SEMPRE o bloqueio de permissão do banco (42501), em todos os perfis e sem login.
 * "0 linhas" não basta: com um identificador que não existe, 0 linhas também aconteceria se a exclusão
 * estivesse liberada. Só o 42501 prova que não há permissão de excluir.
 */
export function conferirExclusao({ error, linhas = 0 }) {
  if (error?.code === '42501') return { ok: true, detalhe: 'permissão negada (42501)' }
  if (error) return { ok: false, detalhe: `erro diferente de 42501 (${error.code ?? 'sem código'})` }
  return {
    ok: false,
    detalhe:
      linhas > 0
        ? `APAGOU ${linhas} linha(s)`
        : 'sem bloqueio de permissão (0 linhas, sem erro): exclusão liberada no banco?',
  }
}

/**
 * Envio ao Storage (T-66) que precisa ser recusado por permissão: a política de `storage.objects` barra com
 * "new row violates row-level security policy" (HTTP 400 ou 403, conforme a versão do Storage) e o visitante recebe
 * 4xx de autorização. Erro de tipo de arquivo, tamanho ou rede não prova nada (inconclusivo).
 * @param {{ message?: string, status?: number, statusCode?: string } | null | undefined} erro
 * @returns {{ ok: boolean, detalhe: string }}
 */
export function conferirRecusaDoStorage(erro) {
  if (!erro) return { ok: false, detalhe: 'ENVIOU (sem erro)' }
  const texto = String(erro.message ?? '')
  if (/row-level security|unauthorized|permission denied|not authorized/i.test(texto)) {
    return { ok: true, detalhe: 'permissão negada' }
  }
  return {
    ok: false,
    detalhe: `erro que não diz nada sobre permissão (${erro.statusCode ?? erro.status ?? 'sem código'})`,
  }
}

/**
 * Isolamento por dono (T-61, tabelas com `soDono`): a linha-alvo pertence a um perfil. O dono precisa vê-la; qualquer
 * outro (inclusive o desativado e o visitante) vê 0 linhas, ou é barrado por permissão (42501). Não devolve conteúdo.
 * @param {{ ehDono: boolean, error?: object|null, linhas?: number }} p
 * @returns {{ ok: boolean, detalhe: string }}
 */
export function conferirIsolamento({ ehDono, error, linhas = 0 }) {
  if (ehDono) {
    if (error) return { ok: false, detalhe: `o dono não conseguiu ler (${error.code ?? 'sem código'})` }
    return linhas === 1
      ? { ok: true, detalhe: 'o dono vê o seu' }
      : { ok: false, detalhe: `o dono vê ${linhas} linha(s), esperava 1` }
  }
  if (error) {
    return ehPermissao(error)
      ? { ok: true, detalhe: 'permissão negada (42501)' }
      : { ok: false, detalhe: `erro que não diz nada sobre permissão (${error.code ?? 'sem código'})` }
  }
  return linhas === 0
    ? { ok: true, detalhe: '0 linhas (a RLS filtrou)' }
    : { ok: false, detalhe: `VÊ ${linhas} linha(s) de outra pessoa` }
}

/**
 * Só a própria linha (T-152, tabelas com `propriaLinha`): o perfil lê a tabela inteira, sem filtro, e precisa receber
 * exatamente uma linha, a dele. Recebe só os identificadores (nunca conteúdo).
 * @param {{ error?: object|null, ids?: unknown[], idProprio: unknown }} p
 * @returns {{ ok: boolean, detalhe: string }}
 */
export function conferirSoAPropria({ error, ids = [], idProprio }) {
  if (error) return { ok: false, detalhe: `não conseguiu ler (${error.code ?? 'sem código'})` }
  if (ids.length === 0) return { ok: false, detalhe: 'não vê nem a própria linha' }
  if (ids.length > 1) return { ok: false, detalhe: `VÊ ${ids.length} linhas, esperava só a própria` }
  return ids[0] === idProprio
    ? { ok: true, detalhe: 'vê só a própria linha' }
    : { ok: false, detalhe: 'VÊ 1 linha que não é a dele' }
}
