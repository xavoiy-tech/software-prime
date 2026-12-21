// Portões de PR. O GitHub Free não exige checks em repositório privado; este script exige.
// Uso:
//   npm run pr -- abrir            (na branch T-xx-...: verify completo, push, cria/atualiza o PR com rótulos)
//   npm run pr -- situacao <n>     (o que falta para integrar)
//   npm run pr -- integrar <n>     (na main: confere tudo, squash merge, painel → concluida)
//   npm run pr -- deploy [--acompanhar]  (na main limpa e igual a origin/main: dispara o deploy de produção no Actions)

import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lerPainel } from './tarefa.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const sh = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim()
const git = (...a) => sh('git', a)
const gh = (...a) => sh('gh', a)
const falha = (m) => {
  console.error(`pr: ${m}`)
  process.exit(1)
}

// Caminhos que pedem revisão por IA (P3) e aceite da Fernanda (P4)
const RISCO = [
  /^src\/domain\//,
  /^supabase\//,
  /^src\/lib\/(auth|supabase)/,
  /^scripts\/migrar/,
  /^scripts\/rls\//, // o teste de permissões: PR que enfraquece a matriz precisa de revisão
  /^\.github\/workflows\//,
  /^wrangler\.jsonc$/,
]
const VISIVEL = [/^src\/app\//, /^src\/styles/, /^public\//, /^index\.html$/]
export const ROTULOS = {
  'precisa-revisao': ['d93f0b', 'Mexe em regra, banco/RLS ou login: exige revisão do agente revisor'],
  revisado: ['0e8a16', 'Revisor sem itens que bloqueiam'],
  'precisa-fernanda': ['fbca04', 'Mudança visível: exige aceite da Fernanda no endereço de testes'],
  'aprovado-fernanda': ['0e8a16', 'Fernanda testou e aprovou'],
}

function secao(texto, titulo) {
  const m = new RegExp(`## ${titulo}\\n([\\s\\S]*?)(\\n## |$)`).exec(texto)
  return m ? m[1].replace(/<!--[\s\S]*?-->/g, '').trim() : ''
}

function infoPR(n) {
  return JSON.parse(
    gh('pr', 'view', String(n), '--json', 'number,title,state,labels,statusCheckRollup,mergeable,headRefName,url'),
  )
}

function pendencias(pr) {
  const faltas = []
  const rot = pr.labels.map((l) => l.name)
  if (pr.state !== 'OPEN') faltas.push(`PR está ${pr.state}`)
  if (!/^T-\d{2,}: /.test(pr.title)) faltas.push('título sem "T-xx: "')
  const checks = pr.statusCheckRollup ?? []
  if (!checks.length) faltas.push('nenhum check do CI ainda')
  for (const c of checks) {
    const r = c.conclusion || c.state || c.status
    if (!['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(r)) faltas.push(`check ${c.name || c.context}: ${r}`)
  }
  if (pr.mergeable === 'CONFLICTING') faltas.push('conflito com a main')
  if (rot.includes('precisa-revisao') && !rot.includes('revisado')) faltas.push('falta revisão (rótulo "revisado")')
  if (rot.includes('precisa-fernanda') && !rot.includes('aprovado-fernanda'))
    faltas.push('falta aceite da Fernanda (rótulo "aprovado-fernanda")')
  return faltas
}

const [cmd, arg] = process.argv.slice(2)

if (cmd === 'abrir') {
  const ramo = git('branch', '--show-current')
  const m = /^(T-\d{2,})-/.exec(ramo)
  if (!m) falha(`branch "${ramo}" fora do padrão T-12-descricao`)
  const id = m[1]
  const tarefa = lerPainel().tarefas.find((t) => t.id === id)
  if (!tarefa)
    falha(`${id} não está no painel desta branch. O gerente publica a tarefa na main antes de abrir a branch.`)
  if (git('status', '--porcelain')) falha('há alterações não commitadas')

  const v = spawnSync('node', ['scripts/verify.mjs'], { cwd: RAIZ, encoding: 'utf8' })
  if (v.status !== 0) falha(`verify falhou:\n${v.stderr || v.stdout}`)

  git('fetch', '-q', 'origin', 'main')
  const mudados = git('diff', '--name-only', 'origin/main...HEAD').split('\n').filter(Boolean)
  const rotulos = []
  if (mudados.some((f) => RISCO.some((r) => r.test(f)))) rotulos.push('precisa-revisao')
  if (mudados.some((f) => VISIVEL.some((r) => r.test(f)))) rotulos.push('precisa-fernanda')

  sh('git', ['push', '-q', '-u', 'origin', ramo])

  const specArq = join(RAIZ, 'gestao', 'tarefas', `${id}.md`)
  const spec = existsSync(specArq) ? readFileSync(specArq, 'utf8') : ''
  const corpo = [
    `Tarefa: **${id}**: ${tarefa.titulo}${spec ? ` · [spec](gestao/tarefas/${id}.md)` : ''}`,
    '',
    '## O que mudou',
    git('log', '--format=- %s', 'origin/main..HEAD'),
    '',
    '## O que a Fernanda testa',
    secao(spec, 'O que a Fernanda testa') || (rotulos.includes('precisa-fernanda') ? '(preencher)' : 'Não se aplica.'),
    '',
    ...(mudados.some((f) => f.startsWith('supabase/migrations/'))
      ? [
          '## Banco',
          '- Migração testada no banco do CI (criado do zero a cada rodada, com todas as migrações). Na homologação, quem aplica é o gerente, com o CI e a revisão verdes, logo antes de integrar.',
          '',
        ]
      : []),
    '## Portões',
    '- [x] P1 verify local (guardas, typecheck, lint, testes, build)',
    '- P2 CI: ver checks abaixo',
    `- P3 revisão por IA: ${rotulos.includes('precisa-revisao') ? 'obrigatória' : 'dispensada (sem regra/banco/login)'}`,
    `- P4 aceite da Fernanda: ${rotulos.includes('precisa-fernanda') ? 'obrigatório' : 'dispensado (sem mudança visível)'}`,
    '',
    '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
  ].join('\n')
  const arqCorpo = join(tmpdir(), `pr-${id}.md`)
  writeFileSync(arqCorpo, corpo)

  let numero
  try {
    numero = JSON.parse(gh('pr', 'view', ramo, '--json', 'number,state'))
    if (numero.state !== 'OPEN') numero = null
  } catch {
    numero = null
  }
  if (numero) {
    gh('pr', 'edit', String(numero.number), '--body-file', arqCorpo, ...rotulos.flatMap((r) => ['--add-label', r]))
    console.log(`PR #${numero.number} atualizado (${rotulos.join(', ') || 'sem rótulos de portão'})`)
  } else {
    const url = gh(
      'pr',
      'create',
      '--base',
      'main',
      '--head',
      ramo,
      '--title',
      `${id}: ${tarefa.titulo}`,
      '--body-file',
      arqCorpo,
      ...rotulos.flatMap((r) => ['--label', r]),
    )
    console.log(`PR aberto: ${url} (${rotulos.join(', ') || 'sem rótulos de portão'})`)
  }
} else if (cmd === 'situacao' || cmd === 'integrar') {
  if (!arg) falha(`informe o número: npm run pr -- ${cmd} 12`)
  const pr = infoPR(arg)
  const faltas = pendencias(pr)
  if (cmd === 'situacao') {
    console.log(
      faltas.length ? `PR #${pr.number} pendente:\n- ${faltas.join('\n- ')}` : `PR #${pr.number} pronto para integrar`,
    )
    process.exit(0)
  }
  if (faltas.length) falha(`PR #${pr.number} não pode ser integrado:\n- ${faltas.join('\n- ')}`)
  if (git('branch', '--show-current') !== 'main') falha('integre a partir da main (checkout do gerente)')
  if (git('status', '--porcelain')) falha('a main local tem alterações não commitadas')
  // Sem --delete-branch: se a branch estiver aberta numa worktree, o gh falha ao apagá-la
  // localmente e o painel ficaria sem atualizar. A limpeza vem depois e não bloqueia.
  gh('pr', 'merge', String(pr.number), '--squash')
  git('pull', '-q', '--ff-only', 'origin', 'main')
  const avisos = []
  try {
    git('push', '-q', 'origin', '--delete', pr.headRefName)
  } catch {
    avisos.push(`branch remota ${pr.headRefName} não foi apagada`)
  }
  try {
    git('branch', '-D', pr.headRefName)
  } catch {
    avisos.push(`branch local ${pr.headRefName} mantida (provavelmente aberta numa worktree; apague depois)`)
  }
  const id = /^(T-\d{2,})/.exec(pr.title)[1]
  sh('node', [
    'scripts/tarefa.mjs',
    'status',
    id,
    'concluida',
    '--pr',
    String(pr.number),
    '--nota',
    'integrado na main',
  ])
  sh('node', ['scripts/tarefa.mjs', 'publicar', `${id} concluída (PR #${pr.number})`])
  console.log(`PR #${pr.number} integrado; ${id} → concluida. Deploy é passo separado (só com autorização).`)
  if (avisos.length) console.log(`Avisos:\n- ${avisos.join('\n- ')}`)
} else if (cmd === 'rotulos') {
  for (const [nome, [cor, desc]] of Object.entries(ROTULOS))
    gh('label', 'create', nome, '--color', cor, '--description', desc, '--force')
  console.log(`rótulos criados/atualizados: ${Object.keys(ROTULOS).join(', ')}`)
} else if (cmd === 'deploy') {
  // Produção: só da main local limpa e idêntica à origin/main (o workflow publica o que está no GitHub).
  if (git('branch', '--show-current') !== 'main') falha('o deploy de produção só é disparado a partir da main')
  if (git('status', '--porcelain')) falha('a main local tem alterações não commitadas')
  git('fetch', '-q', 'origin', 'main')
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main'))
    falha('a main local difere da origin/main: rode git pull --ff-only (ou envie o painel) antes')
  const antes = new Date(Date.now() - 30_000).toISOString() // folga para relógio local adiantado
  gh('workflow', 'run', 'deploy.yml', '--ref', 'main')
  let execucao
  for (let i = 0; i < 10 && !execucao; i++) {
    await new Promise((r) => setTimeout(r, 3000))
    const lista = JSON.parse(
      gh('run', 'list', '--workflow', 'deploy.yml', '--limit', '1', '--json', 'databaseId,url,createdAt'),
    )
    if (lista[0] && lista[0].createdAt >= antes.slice(0, 19)) execucao = lista[0]
  }
  if (!execucao) falha('deploy disparado, mas a execução não apareceu ainda: veja gh run list --workflow deploy.yml')
  console.log(`Deploy de produção disparado: ${execucao.url}`)
  if (arg === '--acompanhar') {
    const w = spawnSync('gh', ['run', 'watch', String(execucao.databaseId), '--exit-status'], {
      cwd: RAIZ,
      stdio: 'inherit',
    })
    process.exit(w.status ?? 1)
  }
} else {
  falha('comandos: abrir, situacao <n>, integrar <n>, rotulos, deploy [--acompanhar]')
}
