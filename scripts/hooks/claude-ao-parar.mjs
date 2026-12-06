// Stop / SubagentStop(executor): roda `verify --rapido --somente-checar` (não altera arquivos) quando há alteração nova desde a última verificação.
// Passou ou nada mudou → silêncio. Falhou → devolve o resumo ao Claude e ele continua (exit 2).

import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

let e = {}
try {
  e = JSON.parse(readFileSync(0, 'utf8') || '{}')
} catch {}
if (e.stop_hook_active) process.exit(0)
if (e.hook_event_name === 'SubagentStop' && e.agent_type !== 'executor') process.exit(0)

const cwd = e.cwd || process.cwd()
const git = (...a) => {
  try {
    return execFileSync('git', a, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch {
    return null
  }
}
const raiz = git('rev-parse', '--show-toplevel')?.trim()
if (!raiz || !existsSync(join(raiz, 'scripts', 'verify.mjs'))) process.exit(0)

const status = git('status', '--porcelain') ?? ''
if (!status.trim()) process.exit(0)

// Impressão digital do estado atual (diff + arquivos novos)
const novos = (git('ls-files', '--others', '--exclude-standard') ?? '').split('\n').filter(Boolean)
const h = createHash('sha1')
  .update(status)
  .update(git('diff', 'HEAD') ?? '')
for (const f of novos) {
  try {
    h.update(f).update(readFileSync(join(raiz, f)))
  } catch {}
}
const digital = h.digest('hex')
const cacheDir = join(raiz, 'node_modules', '.cache')
const cache = join(cacheDir, 'prime-verify-ok.txt')
if (existsSync(cache) && readFileSync(cache, 'utf8') === digital) process.exit(0)

const v = spawnSync(process.execPath, [join(raiz, 'scripts', 'verify.mjs'), '--rapido', '--somente-checar'], {
  cwd: raiz,
  encoding: 'utf8',
})
if (v.status === 0) {
  if (existsSync(join(raiz, 'node_modules'))) {
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(cache, digital)
  }
  process.exit(0)
}
console.error(`Portão P1 falhou; corrija antes de encerrar:\n${(v.stderr || v.stdout).trim()}`)
process.exit(2)
