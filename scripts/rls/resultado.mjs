// Classificação do resultado de uma operação (T-04). Função pura: decide só com o erro e a quantidade de linhas.
//
//   permitido    o banco aceitou (ou aceitou a política e recusou o dado, ver abaixo)
//   negado       o banco recusou por permissão (42501) ou escondeu as linhas (RLS filtra sem erro)
//   inconclusivo erro que não diz nada sobre permissão (dado inválido, sessão vencida, rede...)
//
// Por que "restrição de dado" em INSERT conta como permitido: no Postgres a política (WITH CHECK) é conferida ANTES
// das restrições da tabela (não nulo, único, chave estrangeira, check). Se o erro é de restrição (classe 23), a
// política já tinha deixado passar. É assim que o teste prova "pode inserir" sem gravar nada, mesmo se o desfazer falhar.

export const NEGADO = 'negado'
export const PERMITIDO = 'permitido'
export const INCONCLUSIVO = 'inconclusivo'

const ehPermissao = (e) =>
  e?.code === '42501' || /permission denied|row-level security|new row violates/i.test(e?.message ?? '')
const ehRestricaoDeDado = (e) => /^23/.test(String(e?.code ?? ''))
const ehSessaoInvalida = (e) =>
  /^PGRST30[0-9]$/.test(String(e?.code ?? '')) || /jwt/i.test(e?.message ?? '') || e?.status === 401

/** Erro de "função não encontrada" do PostgREST (a função existe, mas o papel não a enxerga, ou não existe). */
export const funcaoNaoEncontrada = (e) => e?.code === 'PGRST202'

/**
 * @param {{ operacao: 'select'|'insert'|'update'|'delete'|'rpc', error?: object|null, linhas?: number }} p
 * @returns {{ resultado: string, detalhe: string }}
 */
export function classificar({ operacao, error, linhas = 0 }) {
  if (error) {
    if (ehSessaoInvalida(error) && !ehPermissao(error)) {
      return { resultado: INCONCLUSIVO, detalhe: `sessão inválida (${error.code ?? error.status ?? 'sem código'})` }
    }
    if (ehPermissao(error)) return { resultado: NEGADO, detalhe: `permissão negada (${error.code ?? 'sem código'})` }
    if (operacao === 'insert' && ehRestricaoDeDado(error)) {
      return { resultado: PERMITIDO, detalhe: `política deixou passar; restrição de dado barrou (${error.code})` }
    }
    if (operacao === 'rpc' && error.code === 'P0001') {
      return { resultado: PERMITIDO, detalhe: 'autorização passou; a função recusou o dado de propósito (P0001)' }
    }
    return { resultado: INCONCLUSIVO, detalhe: `erro que não diz nada sobre permissão (${error.code ?? 'sem código'})` }
  }
  if (operacao === 'rpc') return { resultado: PERMITIDO, detalhe: 'função executou' }
  if (linhas > 0) return { resultado: PERMITIDO, detalhe: `${linhas} linha(s)` }
  // Sem erro e sem linhas: a RLS escondeu (select/update/delete) ou o insert não devolveu nada.
  if (operacao === 'insert') return { resultado: INCONCLUSIVO, detalhe: 'insert sem erro e sem linha devolvida' }
  return { resultado: NEGADO, detalhe: '0 linhas (a RLS filtrou)' }
}
