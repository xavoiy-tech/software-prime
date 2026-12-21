// Guardas: verificações objetivas que substituem leitura de código pelo revisor.
// Uso: node scripts/guardas.mjs   (sai com 1 e lista os problemas; em sucesso, silêncio)

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { problemasDeLeituraDeEtapas } from './guarda-etapas.mjs'
import { gestaoAlteradoPelaBranch } from './guarda-gestao.mjs'
import { checar as checarPainel } from './tarefa.mjs'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const git = (...a) => {
  try {
    return execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}
const ler = (rel) => readFileSync(join(RAIZ, rel), 'utf8')
const problemas = []
const p = (msg) => problemas.push(msg)

// Arquivos rastreados + novos ainda não rastreados (respeitando .gitignore)
const arquivos = [
  ...new Set(
    (git('ls-files', '--cached', '--others', '--exclude-standard') ?? '')
      .split('\n')
      .filter(Boolean)
      .filter((f) => existsSync(join(RAIZ, f))),
  ),
]

// 1. Dados sensíveis nunca no Git
const SENSIVEIS = [
  /^dados\//,
  /^referencias\/planilhas\//,
  /^referencias\/fichas-executores\//,
  /(^|\/)\.env(\.(?!example$).*)?$/,
]
for (const f of arquivos) if (SENSIVEIS.some((r) => r.test(f))) p(`arquivo sensível no Git: ${f}`)

// 2. Segredos e service_role fora do lugar
const TEXTO = /\.(ts|tsx|js|mjs|cjs|json|jsonc|sql|md|yml|yaml|toml|html|css)$/
const IGNORAR = /^(package-lock\.json|prototipo\/|docs\/|gestao\/|referencias\/|\.claude\/)/
const SEGREDOS = [
  [/eyJhbGciOi[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, 'token JWT'],
  [/sb_secret_[A-Za-z0-9_-]{10,}/, 'chave secreta do Supabase'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'chave privada'],
  [/(ghp|gho|github_pat)_[A-Za-z0-9_]{20,}/, 'token do GitHub'],
]
for (const f of arquivos) {
  if (!TEXTO.test(f) || IGNORAR.test(f)) continue
  const s = ler(f)
  for (const [r, nome] of SEGREDOS) if (r.test(s)) p(`${nome} em ${f}`)
  if (f.startsWith('src/') && /service_role|SERVICE_ROLE/.test(s)) p(`service_role referenciada no front-end: ${f}`)
  if (/VITE_[A-Z_]*SERVICE/.test(s)) p(`variável VITE_* com SERVICE (iria para o navegador): ${f}`)
}

// 3. Migrações: nome, RLS, políticas e auditoria (T-15, docs/14 §14)
const PASTA_MIG = 'supabase/migrations'
// Tabelas sem gatilho de auditoria. Acrescentar aqui só com justificativa na spec (ex.: tabela só
// de leitura importada, como historico_planilhas, ou tabela de eventos só inserção, decidida na fase).
const SEM_AUDITORIA = [
  'auditoria',
  'trabalho_eventos', // histórico só de inserção (docs/14 §14; T-60)
  // Histórico só de inserção (docs/14 §14; T-61, R10): o aviso copia um fato já auditado na tabela de origem
  // (aprovação, parte, prazo) e a própria linha guarda criado_por, criado_em e lido_em; auditar cada leitura só
  // geraria ruído. Gatilho avisos_protege recusa qualquer mudança além de lido_em e qualquer exclusão.
  'avisos',
  // Histórico só de inserção (docs/14 §14; T-66): cada linha já guarda quem gerou, quando, o número e o arquivo;
  // gatilho orcamento_documentos_imutavel recusa alterar e apagar.
  'orcamento_documentos',
  // Histórico só de inserção (docs/14 §14; T-10 B): cada linha é uma falha vista no navegador, com quem, quando e a
  // versão; ninguém altera nem apaga (sem grant) e ninguém grava direto (só registrar_erro). O texto já vem limpo de
  // dado de pessoa; auditar cada falha só duplicaria o registro.
  'erros_sistema',
  // Downloads da tela Exportar dados (T-103): só quem, quando, qual conjunto e quantas linhas; nenhum valor exportado.
  // Histórico só de inserção (sem grant de alterar nem apagar; só registrar_exportacao grava): auditar duplicaria o registro.
  'exportacoes',
  // Fila dos testes do CI (T-141; sem uso desde a T-187, que levou os testes ao banco descartável do CI): não guarda
  // dado de negócio nem de pessoa.
  // Auditar encheria o histórico a cada espera (e quebraria a conferência "auditoria parada" do teste de permissões).
  // Sem acesso direto para ninguém; as vagas nunca são apagadas.
  'ci_fila',
]
// Tabelas com dados bancários, Pix, CPF/CNPJ: auditoria só no modo sem valores (3º argumento true),
// para esses dados nunca irem para o histórico (AGENTS.md regra 6, docs/14 §14).
const SENSIVEL = /sensive|bancari|fiscai|fiscal|pix|cpf|cnpj/
// Nome parece sensível, mas a tabela não guarda CPF, CNPJ nem conta: a auditoria guarda valores. Só com justificativa.
const NAO_SENSIVEIS = [
  // T-83 (Plano §7): nota fiscal ou invoice emitida (número, datas, valor) e a parte de cada job nela. O documento
  // fiscal do cliente (CPF/CNPJ) fica em cliente_dados_fiscais; aqui é o histórico de valores, que precisa ser auditado.
  'documentos_fiscais',
  'documento_fiscal_jobs',
]
const migs = existsSync(join(RAIZ, PASTA_MIG))
  ? readdirSync(join(RAIZ, PASTA_MIG))
      .filter((f) => f.endsWith('.sql'))
      .sort()
  : []
const sqlTotal = migs.map((m) => ler(`${PASTA_MIG}/${m}`).toLowerCase()).join('\n')
// Linha de auditoria comentada não conta.
const sqlSemComentarios = sqlTotal.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
for (const m of migs)
  if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(m)) p(`migração com nome fora do padrão AAAAMMDDHHMMSS_nome.sql: ${m}`)
const tabelas = [...sqlTotal.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?/g)].map(
  (x) => x[1],
)
for (const t of new Set(tabelas)) {
  const alvo = `(?:public\\.)?"?${t}"?`
  if (
    !new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?${alvo}\\s+enable\\s+row\\s+level\\s+security`).test(sqlTotal)
  )
    p(`tabela ${t} sem "enable row level security"`)
  if (!new RegExp(`create\\s+policy\\s+(?:"[^"]+"|\\S+)\\s+on\\s+${alvo}\\b`).test(sqlTotal))
    p(`tabela ${t} sem nenhuma política (create policy)`)
  if (SEM_AUDITORIA.includes(t)) continue
  if (!sqlSemComentarios.includes(`ativar_auditoria('public.${t}'`))
    p(`tabela ${t} sem auditoria (select public.ativar_auditoria('public.${t}'))`)
  else if (
    SENSIVEL.test(t) &&
    !NAO_SENSIVEIS.includes(t) &&
    !new RegExp(`ativar_auditoria\\('public\\.${t}'\\s*,\\s*'[a-z0-9_]+'\\s*,\\s*true\\s*\\)`).test(sqlSemComentarios)
  )
    p(
      `tabela sensível ${t} com auditoria guardando valores (use public.ativar_auditoria('public.${t}', '<chave>', true))`,
    )
}

// 4. Migração já na main não pode ser editada nem apagada
const base = git('merge-base', 'HEAD', 'origin/main')
const ramo = process.env.GITHUB_HEAD_REF || git('branch', '--show-current') // no CI o checkout é detached
if (base) {
  // 4b. gestao/ (painel e specs) só muda na main, pelo gerente: evita conflito entre branches
  const painelNaBase = git('cat-file', '-e', `${base}:gestao/PAINEL.md`) !== null
  if (ramo && ramo !== 'main' && painelNaBase) {
    const gestao = gestaoAlteradoPelaBranch(RAIZ, base, 'origin/main')
    if (gestao.length) p(`gestao/ alterado na branch ${ramo} (painel e specs mudam só na main): ${gestao.join(', ')}`)
  }
  const alteradas = (git('diff', '--name-status', base, '--', PASTA_MIG) ?? '')
    .split('\n')
    .filter((l) => /^[MDR]/.test(l))
  for (const l of alteradas)
    p(`migração já integrada foi alterada/apagada (crie uma nova): ${l.split(/\s+/).slice(1).join(' ')}`)
}

// 5. Domínio: sem float de dinheiro, toda regra com teste
for (const f of arquivos.filter((f) => /^src\/domain\/.+\.ts$/.test(f) && !f.endsWith('.test.ts'))) {
  const s = ler(f)
  if (/\bparseFloat\s*\(|\.toFixed\s*\(/.test(s))
    p(`parseFloat/toFixed em ${f}: dinheiro em centavos inteiros; formatação fica na tela`)
  if (!existsSync(join(RAIZ, f.replace(/\.ts$/, '.test.ts'))))
    p(`regra sem teste: ${f} (falta ${basename(f, '.ts')}.test.ts)`)
}

// 6. Interface (docs/09, skill interface-prime)
//  a) sem placeholder em src/. Em src/app/ui/ a palavra aparece só para proibi-la no tipo
//     (`placeholder?: never`, `Omit<..., 'placeholder'>`), então lá só o uso como atributo conta.
//  b) cor hex só em src/styles.css, src/domain/cores.ts e src/app/ui/: telas usam a constante.
const UI = /^src\/app\/ui\//
// Cor = texto inteiro "#rgb"/"#rrggbb"/"#rrggbbaa" entre aspas, ou depois de propriedade de cor.
// Assim "Pedido #1234" ou "#12" em texto não contam.
const HEX = '#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})'
const COR_HEX = new RegExp(
  `(['"\`])${HEX}\\1|(?:color|background|border|fill|stroke|outline|shadow)[\\w-]*['"]?\\s*[:=]\\s*[^;\\n]*?${HEX}\\b`,
  'i',
)
for (const f of arquivos.filter((f) => /^src\/.+\.(ts|tsx|css)$/.test(f) && !/\.test\.ts$/.test(f))) {
  const linhas = ler(f).split('\n')
  const usoPlaceholder = UI.test(f) ? /\bplaceholder\s*[=:]\s*["'`{]|::placeholder/ : /placeholder/i
  linhas.forEach((l, i) => {
    if (usoPlaceholder.test(l)) p(`placeholder em ${f}:${i + 1} (a Fernanda não quer texto de exemplo nos campos)`)
    if (/^src\/app\/.+\.tsx$/.test(f) && !UI.test(f) && COR_HEX.test(l))
      p(`cor hex em ${f}:${i + 1} (use os tokens de src/styles.css ou a constante de src/domain/cores.ts)`)
  })
}

// 6b. Comercial e financeiro não leem etapas nem executores (T-125): a leitura completa é só da coordenação
for (const msg of problemasDeLeituraDeEtapas(
  Object.fromEntries(arquivos.filter((f) => /^src\/.+\.(ts|tsx)$/.test(f)).map((f) => [f, ler(f)])),
))
  p(msg)

// 7. Painel de tarefas consistente
for (const e of checarPainel()) p(`painel: ${e}`)

if (problemas.length) {
  console.error(problemas.map((x) => `- ${x}`).join('\n'))
  process.exit(1)
}
