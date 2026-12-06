// PostToolUse (Edit/Write): formata e corrige o arquivo editado com Biome. Silencioso se ok;
// se restar erro de lint, devolve só esse erro ao Claude (exit 2).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
let arq
try {
  arq = JSON.parse(readFileSync(0, 'utf8')).tool_input?.file_path
} catch {}
if (!arq || !existsSync(arq)) process.exit(0)

// Pode ser um arquivo de outra worktree: usa a raiz git do próprio arquivo
const r = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: dirname(arq), encoding: 'utf8' })
const raiz = r.status === 0 ? r.stdout.trim() : RAIZ
const rel = relative(raiz, arq).split(sep).join('/')
const coberto = /^(src|scripts)\/.+\.(ts|tsx|js|mjs|json|css)$/.test(rel) || /^[^/]+\.(ts|json)$/.test(rel)
const biome = join(raiz, 'node_modules', '@biomejs', 'biome', 'bin', 'biome')
if (!coberto || !existsSync(biome)) process.exit(0)

const exec = (args) =>
  spawnSync(process.execPath, [biome, ...args, rel], {
    cwd: raiz,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  })
exec(['check', '--write', '--no-errors-on-unmatched'])
const c = exec(['check', '--no-errors-on-unmatched', '--max-diagnostics=5'])
if (c.status !== 0) {
  const txt = `${c.stdout}\n${c.stderr}`
    .split('\n')
    .filter((l) => l.trim())
    .slice(0, 30)
    .join('\n')
  console.error(`lint em ${rel} (corrija):\n${txt}`)
  process.exit(2)
}
