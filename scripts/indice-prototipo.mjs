// Gera prototipo/INDICE.md: função → linha de prototipo/index.html.
// Com ele, os agentes leem só o trecho necessário do protótipo (500 KB) em vez do arquivo inteiro.
// Uso: npm run indice-prototipo
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const linhas = readFileSync(join(RAIZ, 'prototipo', 'index.html'), 'utf8').split('\n')
const PADROES = [
  /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g,
  /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g,
]
const achados = []
linhas.forEach((l, i) => {
  for (const r of PADROES) for (const m of l.matchAll(r)) achados.push({ nome: m[1], linha: i + 1, col: m.index + 1 })
})
achados.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.linha - b.linha)

const texto = [
  '# Índice do protótipo (gerado por `npm run indice-prototipo`; não editar)',
  '',
  'Formato: `nome` linha:coluna de `prototipo/index.html`. Muitas linhas são longas: leia com Read (offset = linha, limit = 1) ou Grep pelo nome.',
  '',
  ...achados.map((a) => `- \`${a.nome}\` ${a.linha}:${a.col}`),
  '',
].join('\n')
writeFileSync(join(RAIZ, 'prototipo', 'INDICE.md'), texto)
console.log(`prototipo/INDICE.md: ${achados.length} funções`)
