// Trava do `npm run deploy` (emergência, da máquina): recusa publicar se a variável que liga a faixa "AMBIENTE DE TESTE"
// (VITE_AMBIENTE=teste, T-184) estiver no terminal ou em algum .env*, para a produção nunca sair com a faixa.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { exit } from 'node:process'

const raiz = join(import.meta.dirname, '..')
const achados = []
if (process.env.VITE_AMBIENTE?.trim()) achados.push('no terminal (variável VITE_AMBIENTE)')
for (const nome of readdirSync(raiz).filter((n) => n.startsWith('.env') && n !== '.env.example')) {
  const caminho = join(raiz, nome)
  if (existsSync(caminho) && /^\s*VITE_AMBIENTE\s*=\s*\S/m.test(readFileSync(caminho, 'utf8')))
    achados.push(`no arquivo ${nome}`)
}
if (achados.length) {
  console.error(
    `RECUSADO: VITE_AMBIENTE está definida ${achados.join(' e ')}; a produção sairia com a faixa de ambiente de teste. Remova e tente de novo.`,
  )
  exit(1)
}
