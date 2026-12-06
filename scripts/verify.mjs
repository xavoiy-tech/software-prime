// Portão único de verificação. Em sucesso imprime UMA linha; em falha, só o trecho relevante.
// Uso: npm run verify            (guardas, typecheck, lint, testes, build)
//      npm run verify -- --rapido (sem build; usado pelos hooks)
//      --somente-checar     (não corrige nada; pre-commit e CI)

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const rapido = process.argv.includes('--rapido')
const MAX_LINHAS = 40

if (!existsSync(join(RAIZ, 'node_modules'))) {
  console.error('verify: node_modules ausente. Rode "npm ci" nesta pasta (worktree nova precisa).')
  process.exit(1)
}

// Local: corrige formatação/imports sozinho e só reporta o que exige decisão.
// --somente-checar (pre-commit e CI): não altera arquivos; resumo curto.
const soChecar = process.argv.includes('--somente-checar')
const lint = soChecar
  ? 'biome check --error-on-warnings --no-errors-on-unmatched --reporter=summary'
  : 'biome check --error-on-warnings --no-errors-on-unmatched --max-diagnostics=10'

const etapas = [
  ...(soChecar ? [] : [['formatacao', 'biome check --write --no-errors-on-unmatched', { ignorarFalha: true }]]),
  ['guardas', 'node scripts/guardas.mjs'],
  ['typecheck', 'tsc'],
  ['lint', lint],
  ['testes', 'vitest run --reporter=dot --silent'],
  ...(rapido ? [] : [['build', 'vite build --logLevel error']]),
]

const env = {
  ...process.env,
  PATH: `${join(RAIZ, 'node_modules', '.bin')}${delimiter}${process.env.PATH}`,
  FORCE_COLOR: '0',
  NO_COLOR: '1',
  CI: process.env.CI ?? '1',
}
const t0 = Date.now()

for (const [nome, cmd, opc] of etapas) {
  const r = spawnSync(cmd, { cwd: RAIZ, env, shell: true, encoding: 'utf8' })
  if (r.status !== 0 && !opc?.ignorarFalha) {
    const saida = `${r.stdout ?? ''}\n${r.stderr ?? ''}`
      .split('\n')
      .map((l) => l.trimEnd())
      .filter(Boolean)
    const corte =
      saida.length > MAX_LINHAS
        ? [`(… ${saida.length - MAX_LINHAS} linhas omitidas)`, ...saida.slice(-MAX_LINHAS)]
        : saida
    const dica = nome === 'lint' && soChecar ? '\nDica: rode `npm run format` e commite de novo.' : ''
    console.error(`verify FALHOU em ${nome} (${cmd})\n${corte.join('\n')}${dica}`)
    process.exit(1)
  }
}

const seg = ((Date.now() - t0) / 1000).toFixed(1)
console.log(
  `verify ok: ${etapas
    .filter((e) => !e[2]?.ignorarFalha)
    .map((e) => e[0])
    .join(', ')} (${seg}s)`,
)
