// SessionStart: define o papel da sessão pela branch e injeta só o contexto necessário.
//   main      → gerente (playbook .claude/agents/gerente.md + tarefas abertas)
//   T-xx-...  → executor daquela tarefa (worktree)
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

let entrada = {}
try {
  entrada = JSON.parse(readFileSync(0, 'utf8') || '{}')
} catch {}
const cwd = entrada.cwd || process.cwd()
const run = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}
const raiz = run('git', ['rev-parse', '--show-toplevel']) || cwd
const ramo = run('git', ['branch', '--show-current'])
const corpo = (arq) => {
  const p = join(raiz, arq)
  return existsSync(p) ? readFileSync(p, 'utf8').replace(/^---[\s\S]*?---\s*/, '') : ''
}

const saida = []
if (ramo === 'main') {
  saida.push('PAPEL DESTA SESSÃO: GERENTE DO PROJETO (sessão na main).', corpo('.claude/agents/gerente.md'))
  const abertas = run('node', [join(raiz, 'scripts/tarefa.mjs'), 'lista'])
  if (abertas) saida.push('## Tarefas abertas agora (npm run tarefa -- lista)', abertas)
} else if (/^T-\d{2,}-/.test(ramo)) {
  const id = /^(T-\d{2,})/.exec(ramo)[1]
  const spec = existsSync(join(raiz, 'gestao/tarefas', `${id}.md`))
    ? `gestao/tarefas/${id}.md`
    : '(sem spec: tarefa simples)'
  saida.push(
    `PAPEL DESTA SESSÃO: EXECUTOR da tarefa ${id} (branch ${ramo}). Spec: ${spec}.`,
    'Não altere gestao/ (painel e specs mudam só na main). Ao terminar: commits "T-xx: ...", depois `npm run pr -- abrir`.',
    corpo('.claude/agents/executor.md'),
  )
} else if (ramo) {
  saida.push(
    `ATENÇÃO: branch "${ramo}" fora do padrão. Trabalho de código acontece em branch T-xx-descricao a partir de uma tarefa do painel.`,
  )
}
if (saida.length) console.log(saida.join('\n\n'))
