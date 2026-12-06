// Guarda de gestao/ (painel e specs só mudam na main). Separada de guardas.mjs para ser testável.
// Regra: um arquivo de gestao/ só é violação se o conteúdo atual difere da base E também da main.
// Assim, trazer a main para a branch (merge, inclusive com conflito resolvido) não acusa nada,
// e alteração própria da branch continua proibida.

import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const rodar = (cwd, args, entrada) => {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      input: entrada,
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return null
  }
}

/** Arquivos de gestao/ alterados pela própria branch (fora o que veio da main). */
export function gestaoAlteradoPelaBranch(cwd, base, main) {
  const lista = (rodar(cwd, ['diff', '--name-only', base, '--', 'gestao']) ?? '').split('\n').filter(Boolean)
  return lista.filter((f) => {
    const naBase = rodar(cwd, ['rev-parse', '--verify', '-q', `${base}:${f}`])
    const naMain = main ? rodar(cwd, ['rev-parse', '--verify', '-q', `${main}:${f}`]) : null
    const caminho = join(cwd, f)
    const atual = existsSync(caminho) ? rodar(cwd, ['hash-object', f]) : null
    return atual !== naBase && (!main || atual !== naMain)
  })
}
