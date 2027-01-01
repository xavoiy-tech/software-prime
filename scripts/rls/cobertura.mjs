// Cobertura do teste de permissões (T-04): o que as migrações criam precisa ter caso em scripts/rls/casos/.
// Funções puras (recebem o texto SQL). O `cobertura.test.mjs` aplica a regra às migrações reais, no `npm run verify`.

/** Tira comentários de linha (-- ...) e de bloco. */
export function semComentarios(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '')
}

/** Nomes das tabelas criadas no schema public (`create table public.x`, `create table x`, com `if not exists`). */
export function tabelasDasMigracoes(texto) {
  const sql = semComentarios(texto)
  const nomes = new Set()
  for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?([a-z0-9_]+)"?\.)?"?([a-z0-9_]+)"?/gi)) {
    const schema = (m[1] ?? 'public').toLowerCase()
    if (schema === 'public') nomes.add(m[2].toLowerCase())
  }
  return [...nomes].sort()
}

/** Tabelas criadas e depois removidas (`drop table`) não precisam de caso. */
function tabelasRemovidas(texto) {
  const sql = semComentarios(texto)
  return new Set(
    [...sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?/gi)].map((m) =>
      m[1].toLowerCase(),
    ),
  )
}

/**
 * Funções com `grant execute ... to authenticated` e/ou `service_role` (executáveis por alguém de fora do banco).
 * Funções só revogadas (gatilhos) não aparecem. @returns {string[]} nomes ordenados
 */
export function funcoesExecutaveis(texto) {
  const sql = semComentarios(texto)
  const nomes = new Set()
  for (const m of sql.matchAll(
    /grant\s+execute\s+on\s+function\s+(?:public\.)?"?([a-z0-9_]+)"?\s*\([^)]*\)\s+to\s+([^;]+);/gi,
  )) {
    if (/\b(authenticated|service_role)\b/i.test(m[2])) nomes.add(m[1].toLowerCase())
  }
  return [...nomes].sort()
}

/** Buckets do Storage criados nas migrações (`insert into storage.buckets (...) values ('id', ...)`). Ordenados. */
export function bucketsDasMigracoes(texto) {
  const sql = semComentarios(texto)
  const nomes = new Set()
  for (const m of sql.matchAll(/insert\s+into\s+storage\.buckets\s*\([^)]*\)\s*values\s*\(\s*'([^']+)'/gi))
    nomes.add(m[1])
  return [...nomes].sort()
}

/**
 * Confere a cobertura. @returns {string[]} problemas (vazio = tudo coberto)
 */
export function conferirCobertura({
  tabelas,
  funcoes,
  casosTabelas,
  casosFuncoes,
  isentasTabelas = {},
  isentasFuncoes = {},
  buckets = [],
  casosBuckets = [],
}) {
  const problemas = []
  for (const b of buckets) {
    if (!casosBuckets.includes(b))
      problemas.push(
        `bucket "${b}" criado em supabase/migrations/ sem caso de permissão em scripts/rls/casos/buckets.mjs`,
      )
  }
  for (const b of casosBuckets)
    if (!buckets.includes(b)) problemas.push(`caso de bucket "${b}" não existe nas migrações`)
  const comCaso = new Set(casosTabelas)
  const comCasoFuncao = new Set(casosFuncoes)
  for (const t of tabelas) {
    if (!comCaso.has(t) && !isentasTabelas[t]) {
      problemas.push(
        `tabela "${t}" criada em supabase/migrations/ sem caso de permissão em scripts/rls/casos/tabelas.mjs (ou isenção com motivo)`,
      )
    }
  }
  for (const f of funcoes) {
    if (!comCasoFuncao.has(f) && !isentasFuncoes[f]) {
      problemas.push(
        `função "${f}" executável por authenticated/service_role sem caso em scripts/rls/casos/funcoes.mjs (ou isenção com motivo)`,
      )
    }
  }
  for (const t of casosTabelas)
    if (!tabelas.includes(t)) problemas.push(`caso de tabela "${t}" não existe nas migrações`)
  for (const f of casosFuncoes)
    if (!funcoes.includes(f)) problemas.push(`caso de função "${f}" não existe nas migrações`)
  for (const [nome, motivo] of [...Object.entries(isentasTabelas), ...Object.entries(isentasFuncoes)]) {
    if (!String(motivo).trim()) problemas.push(`isenção de "${nome}" sem motivo escrito`)
  }
  return problemas
}

/** Funções criadas em public que NÃO são gatilho (`returns trigger` não é chamável pela API). Nomes ordenados. */
export function funcoesCriadas(texto) {
  const sql = semComentarios(texto)
  const nomes = new Set()
  for (const m of sql.matchAll(
    /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z0-9_]+)"?\s*\(([\s\S]*?)\)\s*returns\s+([a-z_.]+)/gi,
  )) {
    if (m[3].toLowerCase() !== 'trigger') nomes.add(m[1].toLowerCase())
  }
  return [...nomes].sort()
}

/** Funções com `revoke ... on function public.x(...) from ...`: devolve { anon, todos } (nomes). */
function revogacoes(texto) {
  const sql = semComentarios(texto)
  const anon = new Set()
  const todos = new Set()
  for (const m of sql.matchAll(
    /revoke\s+(?:all|execute)\s+on\s+function\s+(?:public\.)?"?([a-z0-9_]+)"?\s*\([^)]*\)\s+from\s+([^;]+);/gi,
  )) {
    const nome = m[1].toLowerCase()
    const alvos = m[2]
    if (/\banon\b/i.test(alvos)) anon.add(nome)
    if (/\banon\b/i.test(alvos) && /\bauthenticated\b/i.test(alvos)) todos.add(nome)
  }
  return { anon, todos }
}

/**
 * Função nova sem decisão explícita de permissão. Na Supabase, função criada em public nasce executável por anon e
 * authenticated; só vale o que a migração escreve. Para toda função que não é gatilho exige:
 *   - revoke execute ... from ... anon, authenticated (fica só do banco); OU
 *   - grant execute para quem pode (aí precisa de caso de função) E revoke que inclua anon (o visitante nunca executa).
 * @returns {string[]} problemas
 */
export function conferirFuncoesSemDecisao(texto) {
  const { anon, todos } = revogacoes(texto)
  const comGrant = new Set(funcoesExecutaveis(texto))
  const problemas = []
  for (const f of funcoesCriadas(texto)) {
    if (comGrant.has(f)) {
      if (!anon.has(f)) {
        problemas.push(
          `função "${f}" tem grant mas não tem "revoke execute ... from public, anon": o visitante a executaria`,
        )
      }
    } else if (!todos.has(f)) {
      problemas.push(
        `função "${f}" sem decisão de permissão: acrescente "revoke execute on function ... from public, anon, authenticated" (ou grant para quem pode, com caso em scripts/rls/casos/funcoes.mjs)`,
      )
    }
  }
  return problemas
}

/** Colunas de uma tabela, lidas do create table. @returns {Map<string, {naoNula: boolean, padrao: boolean, gerada: boolean}> | null} */
export function colunasDaTabela(texto, tabela) {
  const sql = semComentarios(texto)
  const re = new RegExp(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(?:public\\.)?"?${tabela}"?\\s*\\(`, 'i')
  const m = re.exec(sql)
  if (!m) return null
  const partes = []
  let atual = ''
  let nivel = 1
  for (let i = m.index + m[0].length; i < sql.length; i++) {
    const c = sql[i]
    if (c === '(') nivel++
    if (c === ')') {
      nivel--
      if (nivel === 0) break
    }
    if (c === ',' && nivel === 1) {
      partes.push(atual)
      atual = ''
    } else {
      atual += c
    }
  }
  partes.push(atual)

  const colunas = new Map()
  for (const bruto of partes) {
    const parte = bruto.trim()
    if (!parte || /^(constraint|primary|unique|check|foreign|exclude)\b/i.test(parte)) continue
    const nome = /^"?([a-z0-9_]+)"?/i.exec(parte)?.[1]?.toLowerCase()
    if (!nome) continue
    colunas.set(nome, {
      naoNula: /\bnot\s+null\b/i.test(parte) || /\bprimary\s+key\b/i.test(parte),
      padrao: /\bdefault\b/i.test(parte) || /generated\s+(always|by\s+default)\s+as\s+identity/i.test(parte),
      gerada: /generated\s+always\s+as\s*\(/i.test(parte),
    })
  }
  return colunas
}

/** Texto entre o parêntese aberto em `inicio - 1` e o que o fecha. */
function dentroDosParenteses(sql, inicio) {
  let nivel = 1
  for (let i = inicio; i < sql.length; i++) {
    if (sql[i] === '(') nivel++
    if (sql[i] === ')' && --nivel === 0) return sql.slice(inicio, i)
  }
  return sql.slice(inicio)
}

/**
 * Checks em vigor de uma tabela, na ordem das migrações: os do `create table` e os de `alter table ... add`, menos os
 * retirados depois (`drop constraint`). @returns {string[]} o texto de dentro de cada `check (...)`
 */
export function checksDaTabela(texto, tabela) {
  const sql = semComentarios(texto)
  const emVigor = new Map()
  let semNome = 0
  const lerChecks = (trecho) => {
    const re =
      /(?:constraint\s+"?([a-z0-9_]+)"?\s+)?check\s*\(|drop\s+constraint\s+(?:if\s+exists\s+)?"?([a-z0-9_]+)"?/gi
    for (const m of trecho.matchAll(re)) {
      if (m[2]) emVigor.delete(m[2].toLowerCase())
      else emVigor.set(m[1]?.toLowerCase() ?? `#${semNome++}`, dentroDosParenteses(trecho, m.index + m[0].length))
    }
  }
  const alvo = `(?:public\\.)?"?${tabela}"?`
  const criacao = new RegExp(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${alvo}\\s*\\(`, 'i').exec(sql)
  if (criacao) lerChecks(dentroDosParenteses(sql, criacao.index + criacao[0].length))
  const alteracoes = new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${alvo}\\s[^;]*;`, 'gi')
  for (const m of sql.matchAll(alteracoes)) lerChecks(m[0])
  return [...emVigor.values()]
}

/** `like` do SQL como expressão regular (só `%` e `_`). */
const likeParaRegex = (padrao) =>
  new RegExp(
    `^${[...padrao].map((c) => (c === '%' ? '.*' : c === '_' ? '.' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`,
    's',
  )

/**
 * Alteração de teste com valor que fere um check (`caso.alteracao`): cada coluna precisa de um check em vigor que a
 * cite; e, quando o check tem `coluna like '...'`, o valor de teste não pode casar com o padrão (senão gravaria).
 * @returns {string[]} problemas
 */
export function conferirAlteracaoSegura(texto, caso) {
  const checks = checksDaTabela(texto, caso.tabela)
  const problemas = []
  for (const [coluna, valor] of Object.entries(caso.alteracao)) {
    const citam = checks.filter((c) => new RegExp(`\\b${coluna}\\b`, 'i').test(c))
    if (!citam.length) {
      problemas.push(
        `${caso.tabela}: nenhum check em vigor nas migrações cita "${coluna}"; a alteração de teste GRAVARIA`,
      )
      continue
    }
    for (const c of citam) {
      for (const m of c.matchAll(new RegExp(`\\b${coluna}\\s+like\\s+'([^']*)'`, 'gi'))) {
        if (likeParaRegex(m[1]).test(String(valor))) {
          problemas.push(
            `${caso.tabela}: o valor de teste de "${coluna}" passa no check (like '${m[1]}'); a alteração GRAVARIA`,
          )
        }
      }
    }
  }
  return problemas
}

/**
 * Garante que as escritas do caso NUNCA gravam (a homologação não desfaz escritas):
 *   - `colunaNula` existe, é obrigatória (not null) e não é gerada: pôr nulo falha em vez de gravar;
 *   - a inserção padrão ({}) precisa cair num "não nulo": existe coluna not null sem padrão; senão o caso precisa de
 *     `insercao` explícita (repetindo uma chave existente) ou de `insercaoSegura` com o motivo escrito.
 * @returns {string[]} problemas
 */
export function conferirEscritasSeguras(texto, caso) {
  const colunas = colunasDaTabela(texto, caso.tabela)
  if (!colunas) return [`${caso.tabela}: não achei o create table nas migrações para conferir a coluna de teste`]
  const problemas = []
  const alvo = colunas.get(caso.colunaNula)
  if (caso.alteracao) {
    // Alteração com valor que fere um check da tabela, quando as colunas que se podem alterar aceitam nulo (T-66:
    // modelos_documento). Exige o motivo escrito, colunas que existem e um check em vigor que recuse o valor. A
    // colunaNula não é usada na alteração, então não é conferida.
    if (!String(caso.alteracaoSegura ?? '').trim())
      problemas.push(`${caso.tabela}: "alteracao" sem "alteracaoSegura" (o motivo de a alteração nunca gravar)`)
    const inexistentes = Object.keys(caso.alteracao).filter((c) => !colunas.has(c))
    for (const coluna of inexistentes) problemas.push(`${caso.tabela}: coluna "${coluna}" da alteração não existe`)
    if (!inexistentes.length) problemas.push(...conferirAlteracaoSegura(texto, caso))
  } else if (!alvo) problemas.push(`${caso.tabela}: colunaNula "${caso.colunaNula}" não existe no create table`)
  else if (!alvo.naoNula) {
    problemas.push(`${caso.tabela}: colunaNula "${caso.colunaNula}" aceita nulo; a alteração de teste GRAVARIA`)
  } else if (alvo.gerada) problemas.push(`${caso.tabela}: colunaNula "${caso.colunaNula}" é gerada`)

  if (!caso.insercao && !String(caso.insercaoSegura ?? '').trim()) {
    const temBarreira = [...colunas.values()].some((c) => c.naoNula && !c.padrao && !c.gerada)
    if (!temBarreira) {
      problemas.push(
        `${caso.tabela}: a inserção vazia de teste GRAVARIA (nenhuma coluna obrigatória sem padrão); defina insercao() repetindo uma chave existente ou insercaoSegura com o motivo`,
      )
    }
  }
  return problemas
}

/** Tipos dos argumentos, sem nome, padrão nem schema ("uuid,integer"): separa as versões com assinaturas diferentes. */
function tiposDosArgumentos(args, comNome) {
  const partes = []
  let atual = ''
  let nivel = 0
  for (const c of args) {
    if (c === '(' || c === '[') nivel++
    if (c === ')' || c === ']') nivel--
    if (c === ',' && nivel === 0) {
      partes.push(atual)
      atual = ''
    } else atual += c
  }
  partes.push(atual)
  return partes
    .map((p) => p.replace(/\s+default\s[\s\S]*$|\s*:?=[\s\S]*$/i, '').trim())
    .filter(Boolean)
    .map((p) => (comNome ? p.replace(/^"?\w+"?\s+/, '') : p))
    .map((p) =>
      p
        .toLowerCase()
        .replace(/public\.|\(.*\)|\s/g, '')
        .replace(/^int$/, 'integer'),
    )
    .join(',')
}

/**
 * Versão em vigor de cada função (a última criada, menos as retiradas por `drop function`).
 * O texto precisa vir na ordem das migrações. @returns {{ nome: string, corpo: string }[]}
 */
export function funcoesVigentes(texto) {
  const sql = semComentarios(texto)
  const vigentes = new Map()
  const re =
    /(create\s+(?:or\s+replace\s+)?|drop\s+)function\s+(?:if\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s*(\()?/gi
  for (const m of sql.matchAll(re)) {
    const nome = m[2].toLowerCase()
    const inicio = m.index + m[0].length
    const args = m[3] ? dentroDosParenteses(sql, inicio) : ''
    if (/^drop/i.test(m[1])) {
      if (m[3]) vigentes.delete(`${nome}(${tiposDosArgumentos(args, false)})`)
      else for (const chave of [...vigentes.keys()]) if (chave.startsWith(`${nome}(`)) vigentes.delete(chave)
      continue
    }
    const resto = sql.slice(inicio + args.length)
    const aspas = /\bas\s+(\$\w*\$)/i.exec(resto)
    const abre = aspas ? aspas.index + aspas[0].length : 0
    const corpo = aspas ? resto.slice(abre, resto.indexOf(aspas[1], abre)) : resto.slice(0, resto.indexOf(';'))
    vigentes.set(`${nome}(${tiposDosArgumentos(args, true)})`, { nome, corpo })
  }
  return [...vigentes.values()]
}

/**
 * O admin pode tudo (T-199). Função em vigor que deixa a coordenação de fora sem prever o admin é problema:
 *   - `tem_perfil` com lista sem `coordenacao` (ou lista que não dá para ler): use `tem_perfil_ou_admin`;
 *   - `perfil_atual()` comparado só com outros perfis;
 *   - `eh_coordenacao() and not ...` (recusa só da coordenação) sem `eh_admin()`.
 * @param {Record<string, string>} excecoes função => motivo escrito
 * @returns {string[]} problemas
 */
export function conferirAdminPrevisto(texto, excecoes = {}) {
  const problemas = []
  const usadas = new Set()
  for (const { nome, corpo } of funcoesVigentes(texto)) {
    if (nome === 'tem_perfil' || nome === 'tem_perfil_ou_admin') continue
    const achados = []
    for (const m of corpo.matchAll(/\btem_perfil\s*\(/gi)) {
      const lista = dentroDosParenteses(corpo, m.index + m[0].length)
      if (!/\bcoordenacao\b/i.test(lista)) achados.push(`tem_perfil(${lista.trim()})`)
    }
    for (const m of corpo.matchAll(
      /\bperfil_atual\s*\(\s*\)\s*(?:=|<>|!=|(?:not\s+)?in\b|is\s+(?:not\s+)?distinct\s+from)\s*(?:\([^)]*\)|'[^']*')/gi,
    )) {
      if (!/\bcoordenacao\b/i.test(m[0])) achados.push(m[0])
    }
    if (
      /(?<!\bnot\s+(?:public\.)?)\beh_coordenacao\s*\(\s*\)\s+and\s+not\b/i.test(corpo) &&
      !/\beh_admin\s*\(/i.test(corpo)
    )
      achados.push('eh_coordenacao() and not ...')
    if (!achados.length) continue
    if (String(excecoes[nome] ?? '').trim()) usadas.add(nome)
    else
      problemas.push(
        `função "${nome}" deixa a coordenação de fora sem prever o admin (${achados.join('; ')}): use tem_perfil_ou_admin, ou eh_admin(), ou escreva a exceção com o motivo em scripts/rls/cobertura.test.mjs`,
      )
  }
  for (const nome of Object.keys(excecoes))
    if (!usadas.has(nome)) problemas.push(`exceção de "${nome}" sem motivo escrito ou que não é mais necessária`)
  return problemas
}

export { tabelasRemovidas }
