// pre-push: protege a main localmente (o GitHub Free não protege branch de repositório privado).
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim()
const ZERO = /^0+$/
const entrada = readFileSync(0, 'utf8').trim()
const erros = []

for (const linha of entrada.split('\n').filter(Boolean)) {
  const [, localSha, remoteRef, remoteSha] = linha.split(' ')
  if (ZERO.test(localSha)) {
    if (remoteRef === 'refs/heads/main') erros.push('apagar a main não é permitido')
    continue
  }
  const ramo = remoteRef.replace('refs/heads/', '')
  if (ramo === 'main') {
    if (ZERO.test(remoteSha)) continue // primeira publicação do repositório
    const arquivos = git('diff', '--name-only', `${remoteSha}..${localSha}`).split('\n').filter(Boolean)
    const fora = arquivos.filter((f) => !f.startsWith('gestao/'))
    if (fora.length)
      erros.push(
        `push direto na main só pode mexer em gestao/ (painel). Código vai por PR: npm run pr -- abrir.\nArquivos fora: ${fora.slice(0, 10).join(', ')}`,
      )
  } else if (!/^T-\d{2,}-/.test(ramo)) {
    erros.push(`branch "${ramo}" fora do padrão T-12-descricao-curta`)
  }
}

if (erros.length) {
  console.error(`push recusado:\n- ${erros.join('\n- ')}`)
  process.exit(1)
}
