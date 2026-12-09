// Regras puras da cópia de segurança (T-10, parte C1): nomes, rotação, idade, destino da restauração,
// limpeza de mensagens e leitura do conteúdo do banco. Nada aqui toca em rede, disco ou processo.

import { createHash } from 'node:crypto'

export const PROGRAMA = 'prime-copia'
export const EXTENSAO = '.cifrado'
export const FUSO = 'America/Sao_Paulo'

/** Projetos conhecidos (PROJECT.md, Ambientes). A ref não é segredo. */
export const REF_PRODUCAO = 'vuufhfsmxezfysqrhbiw'
export const REF_HOMOLOGACAO = 'bmxhkptivwrtmfisieyi'
export const ORIGENS = { producao: REF_PRODUCAO, homologacao: REF_HOMOLOGACAO }
export const NOME_DA_ORIGEM = { producao: 'Produção', homologacao: 'Homologação' }

/** Guarda (D3): todas dos últimos 30 dias e a mais recente de cada um dos últimos 12 meses. */
export const GUARDA = { dias: 30, meses: 12 }
/** Envio único ao R2 (limite de 5 GiB por envio); acima disso, recusar. */
export const LIMITE_ENVIO = 4 * 1024 ** 3
/** Plano gratuito do R2: 10 GB guardados. Avisar a partir de 8 GB. */
export const GB = 1e9
export const AVISO_ESPACO = 8 * GB
export const LIMITE_GRATUITO = 10 * GB
/** A última cópia de produção com mais dias que isso gera aviso no status. */
export const DIAS_SEM_COPIA = 2
export const SENHA_MINIMA = 16

/** Erro com mensagem já em português e sem segredo; é o único tipo que o programa mostra por inteiro. */
export class ErroDaCopia extends Error {
  constructor(mensagem, opcoes) {
    super(mensagem, opcoes)
    this.name = 'ErroDaCopia'
  }
}

// ---------------------------------------------------------------------------------------------
// Datas no fuso de São Paulo, por dia de calendário

const formatoSP = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Partes da data/hora em São Paulo: { ano, mes, dia, hora, minuto, segundo } (todas texto com zeros). */
export function partesSP(data) {
  const p = Object.fromEntries(formatoSP.formatToParts(data).map((x) => [x.type, x.value]))
  return { ano: p.year, mes: p.month, dia: p.day, hora: p.hour, minuto: p.minute, segundo: p.second }
}

/** 'AAAA-MM-DD' do dia em São Paulo. */
export function diaSP(data) {
  const p = partesSP(data)
  return `${p.ano}-${p.mes}-${p.dia}`
}

const diaParaUTC = (dia) => {
  const [a, m, d] = dia.split('-').map(Number)
  return Date.UTC(a, m - 1, d)
}

/** Soma dias a um 'AAAA-MM-DD' (aritmética de calendário). */
export function somarDias(dia, n) {
  return new Date(diaParaUTC(dia) + n * 86_400_000).toISOString().slice(0, 10)
}

/** Diferença em dias de calendário entre dois 'AAAA-MM-DD' (b - a). */
export function diasEntre(a, b) {
  return Math.round((diaParaUTC(b) - diaParaUTC(a)) / 86_400_000)
}

/** Lista 'AAAA-MM' do mês do dia informado e dos (n - 1) anteriores. */
export function ultimosMeses(dia, n) {
  let [a, m] = dia.split('-').map(Number)
  const meses = []
  for (let i = 0; i < n; i++) {
    meses.push(`${a}-${String(m).padStart(2, '0')}`)
    m -= 1
    if (m === 0) {
      m = 12
      a -= 1
    }
  }
  return meses
}

// ---------------------------------------------------------------------------------------------
// Nomes (R10: o nome só leva origem e data)

/**
 * Chave no R2: <origem>/prime-copia-<origem>-AAAA-MM-DD-HHMMSS.cifrado (hora de São Paulo). Os segundos evitam
 * que duas execuções no mesmo minuto usem o mesmo nome; o envio ainda recusa nome que já exista.
 */
export function nomeDaCopia(origem, data) {
  if (!ORIGENS[origem]) throw new ErroDaCopia(`Origem desconhecida: ${origem}.`)
  const p = partesSP(data)
  return `${origem}/${PROGRAMA}-${origem}-${p.ano}-${p.mes}-${p.dia}-${p.hora}${p.minuto}${p.segundo}${EXTENSAO}`
}

/** Aceita também o formato antigo, sem segundos (AAAA-MM-DD-HHMM). */
const PADRAO_NOME =
  /^(producao|homologacao)\/prime-copia-(producao|homologacao)-(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})?\.cifrado$/

/** Lê uma chave do R2. Devolve null se não for uma cópia deste programa (esses arquivos nunca são tocados). */
export function lerNome(chave) {
  const m = PADRAO_NOME.exec(chave ?? '')
  if (!m || m[1] !== m[2]) return null
  const [, origem, , ano, mes, dia, hora, minuto, segundo = '00'] = m
  const mesN = Number(mes)
  const diaN = Number(dia)
  if (mesN < 1 || mesN > 12 || diaN < 1 || diaN > 31 || Number(hora) > 23 || Number(minuto) > 59) return null
  if (Number(segundo) > 59) return null
  return {
    origem,
    dia: `${ano}-${mes}-${dia}`,
    mes: `${ano}-${mes}`,
    carimbo: `${ano}-${mes}-${dia}-${hora}${minuto}${segundo}`,
    hora: `${hora}:${minuto}`,
  }
}

/** Aceita a chave inteira ou só o nome do arquivo; devolve a chave completa, ou null se não for do programa. */
export function normalizarNome(texto) {
  const t = (texto ?? '').trim()
  if (lerNome(t)) return t
  const m = /^prime-copia-(producao|homologacao)-/.exec(t)
  if (m && lerNome(`${m[1]}/${t}`)) return `${m[1]}/${t}`
  return null
}

/** Cópias do programa de uma origem, da mais recente para a mais antiga. */
export function copiasDaOrigem(objetos, origem) {
  return objetos
    .map((o) => ({ ...o, info: lerNome(o.chave) }))
    .filter((o) => o.info && o.info.origem === origem)
    .sort((a, b) => (a.info.carimbo < b.info.carimbo ? 1 : a.info.carimbo > b.info.carimbo ? -1 : 0))
}

// ---------------------------------------------------------------------------------------------
// Rotação (D3, R3)

/**
 * Escolhe o que remover. Só considera arquivos com o nome do programa e da mesma origem.
 * Mantém: todas dos últimos `dias` dias (de calendário, em São Paulo), a mais recente de cada um dos
 * últimos `meses` meses, a mais recente de todas e a `protegida` (a que acabou de ser conferida).
 * Se a protegida for informada e não estiver na lista, não remove nada (lista incoerente).
 * @returns {string[]} chaves a remover
 */
export function escolherRemocao(objetos, origem, agora, { protegida, dias = GUARDA.dias, meses = GUARDA.meses } = {}) {
  if (!Array.isArray(objetos) || objetos.length === 0) return []
  const copias = copiasDaOrigem(objetos, origem)
  if (copias.length <= 1) return []
  if (protegida && !copias.some((c) => c.chave === protegida)) return []
  const manter = new Set([copias[0].chave])
  if (protegida) manter.add(protegida)
  const hoje = diaSP(agora)
  const primeiroDia = somarDias(hoje, -(dias - 1))
  for (const c of copias) if (c.info.dia >= primeiroDia) manter.add(c.chave) // inclui datas futuras: não remove o que não entende
  for (const mes of ultimosMeses(hoje, meses)) {
    const maisRecente = copias.find((c) => c.info.mes === mes)
    if (maisRecente) manter.add(maisRecente.chave)
  }
  return copias.filter((c) => !manter.has(c.chave)).map((c) => c.chave)
}

// ---------------------------------------------------------------------------------------------
// Status

/** Tamanho em texto, em português (base 1000, como a Cloudflare cobra). */
export function formatarTamanho(bytes) {
  const n = Number(bytes) || 0
  const fmt = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  if (n >= GB) return `${fmt(n / GB)} GB`
  if (n >= 1e6) return `${fmt(n / 1e6)} MB`
  if (n >= 1e3) return `${fmt(n / 1e3)} KB`
  return `${n} bytes`
}

/** '09/12/2026 às 03:00' a partir do nome. */
export function dataDoNome(info) {
  const [a, m, d] = info.dia.split('-')
  return `${d}/${m}/${a} às ${info.hora}`
}

/**
 * Resumo do que há no R2 (só leitura). `objetos`: [{ chave, bytes }].
 * @returns {{ origens: Record<string, {quantidade:number, bytes:number, ultima: null | {chave:string, bytes:number, info:object, idadeDias:number}}>, totalBytes:number, avisos:string[] }}
 */
export function resumirStatus(objetos, agora) {
  const hoje = diaSP(agora)
  const origens = {}
  for (const origem of Object.keys(ORIGENS)) {
    const copias = copiasDaOrigem(objetos, origem)
    const ultima = copias[0]
    origens[origem] = {
      quantidade: copias.length,
      bytes: copias.reduce((s, c) => s + (Number(c.bytes) || 0), 0),
      ultima: ultima
        ? { chave: ultima.chave, bytes: ultima.bytes, info: ultima.info, idadeDias: diasEntre(ultima.info.dia, hoje) }
        : null,
    }
  }
  const totalBytes = objetos.reduce((s, o) => s + (Number(o.bytes) || 0), 0)
  const avisos = []
  const prod = origens.producao.ultima
  if (!prod) avisos.push('Não há nenhuma cópia da produção na Cloudflare.')
  else if (prod.idadeDias > DIAS_SEM_COPIA)
    avisos.push(
      `A última cópia da produção tem ${prod.idadeDias} dias. Confira se o computador ficou desligado ou se a cópia falhou.`,
    )
  if (totalBytes >= AVISO_ESPACO)
    avisos.push(
      `O espaço ocupado (${formatarTamanho(totalBytes)}) está perto do limite gratuito de 10 GB da Cloudflare.`,
    )
  return { origens, totalBytes, avisos }
}

// ---------------------------------------------------------------------------------------------
// Endereço do banco e destino da restauração (R7)

const REF_VALIDA = /^[a-z]{20}$/

/**
 * Lê um endereço postgresql://usuario:senha@servidor:porta/banco e devolve as variáveis PG* para o
 * processo filho (nunca vai em argumento, R11) e a ref do projeto Supabase. Mensagens nunca citam o valor.
 */
export function lerEnderecoDoBanco(endereco, nomeVariavel) {
  let u
  try {
    u = new URL(endereco)
  } catch {
    throw new ErroDaCopia(`${nomeVariavel} não é um endereço de banco válido (deve começar com postgresql).`)
  }
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.hostname || !u.username || !u.password)
    throw new ErroDaCopia(`${nomeVariavel} não é um endereço de banco completo (precisa de usuário, senha e servidor).`)
  const usuario = decodeURIComponent(u.username)
  const host = u.hostname.toLowerCase()
  const ref = /^db\.([a-z]{20})\.supabase\.co$/.exec(host)?.[1] ?? /^postgres\.([a-z]{20})$/.exec(usuario)?.[1] ?? null
  if (!ref)
    throw new ErroDaCopia(
      `Não consegui identificar o projeto Supabase pelo endereço em ${nomeVariavel}. Use o endereço "Session pooler" do painel do Supabase.`,
    )
  return {
    ref,
    ambiente: {
      PGHOST: u.hostname,
      PGPORT: u.port || '5432',
      PGUSER: usuario,
      PGPASSWORD: decodeURIComponent(u.password),
      PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, '')) || 'postgres',
      PGSSLMODE: 'require',
      PGCONNECT_TIMEOUT: '20',
    },
  }
}

/**
 * Pode restaurar a cópia de `origem` no projeto `destino`? (R7)
 * Produção nunca é destino. Cópia da produção (dado real) nunca vai para a homologação.
 * `refDoEndereco` é a ref lida do endereço do banco de destino: precisa ser a mesma do --destino.
 */
export function checarDestino({ origem, destino, refDoEndereco }) {
  if (!REF_VALIDA.test(destino ?? ''))
    return { ok: false, motivo: 'Informe o projeto de destino com --destino <ref> (20 letras minúsculas).' }
  if (destino === REF_PRODUCAO)
    return { ok: false, motivo: 'RECUSADO: a produção nunca é destino de restauração por este programa.' }
  if (destino === REF_HOMOLOGACAO && origem === 'producao')
    return {
      ok: false,
      motivo:
        'RECUSADO: cópia da produção tem dado real e não pode ir para a homologação. Use um projeto novo e temporário.',
    }
  if (refDoEndereco !== destino)
    return {
      ok: false,
      motivo: 'RECUSADO: o endereço em COPIA_DESTINO_BANCO_URL não é do projeto informado em --destino.',
    }
  return { ok: true }
}

// ---------------------------------------------------------------------------------------------
// Sigilo (R11): limpeza de qualquer texto que vá para a tela

/** Remove segredos, endereços, servidores, IPs e assinaturas de um texto. Corta em 600 caracteres. */
export function limparMensagem(texto, segredos = []) {
  let s = String(texto ?? '')
  const lista = segredos
    .filter((x) => typeof x === 'string' && x.length >= 4)
    .flatMap((x) => [x, encodeURIComponent(x)])
    .sort((a, b) => b.length - a.length)
  for (const segredo of lista) s = s.split(segredo).join('***')
  s = s
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>)]+/gi, '[endereço omitido]')
    .replace(/AWS4-HMAC-SHA256[^\n]*/g, '[assinatura omitida]')
    .replace(/X-Amz-[A-Za-z-]+=[^&\s]+/gi, '[assinatura omitida]')
    .replace(/\b[\w.-]+\.(supabase\.co|supabase\.com|cloudflarestorage\.com|amazonaws\.com)\b/gi, '[servidor omitido]')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '[ip omitido]')
    .replace(/\[?\b[0-9a-f]{1,4}(:[0-9a-f]{0,4}){4,7}\]?/gi, '[ip omitido]')
    .replace(/(password|senha|secret|segredo|PGPASSWORD)\s*[=:]\s*\S+/gi, '$1=***')
  return s.length > 600 ? `${s.slice(0, 600)}…` : s
}

// ---------------------------------------------------------------------------------------------
// Conteúdo do banco (texto gerado pelo pg_dump)

/** Papéis criados pelo Supabase: já existem em qualquer projeto novo e não entram na cópia. */
const PAPEL_RESERVADO =
  /^(postgres|anon|authenticated|service_role|authenticator|pgbouncer|dashboard_user|supabase_\w*|pgsodium\w*|pg_\w+|cli_login_\w+|realtime\w*|replication\w*)$/

/** Tira do SQL de papéis (pg_dumpall --roles-only) tudo o que mexe em papéis reservados do Supabase. */
export function filtrarPapeis(sql) {
  const nomes = (linha) => [...linha.matchAll(/"([^"]+)"|\b([a-z_][a-z0-9_]*)\b/gi)].map((m) => m[1] ?? m[2])
  return sql
    .split('\n')
    .filter((linha) => {
      const m = /^\s*(CREATE|ALTER)\s+ROLE\s+("([^"]+)"|(\S+?))[\s;]/i.exec(linha)
      if (m) return !PAPEL_RESERVADO.test(m[3] ?? m[4])
      if (/^\s*GRANT\s/i.test(linha)) {
        const g = /^\s*GRANT\s+(.+?)\s+TO\s+(.+?)(\s+WITH\s.*?)?(\s+GRANTED\s+BY\s.*)?;/i.exec(linha)
        if (!g) return false
        return ![...nomes(g[1]), ...nomes(g[2])].some((n) => PAPEL_RESERVADO.test(n))
      }
      return true
    })
    .join('\n')
}

/** Linhas que o usuário postgres não pode rodar num projeto novo, ou que a restauração refaz de outro jeito. */
const LINHAS_A_COMENTAR = [
  // privilégios padrão de papéis do Supabase (postgres não é membro deles: "must be member of role")
  /^ALTER DEFAULT PRIVILEGES FOR ROLE "(?!postgres")[^"]+"/,
  // pg_dump 17 escreve isto; servidor mais antigo recusa
  /^SET transaction_timeout = /,
  // a publicação do Realtime já existe no projeto novo; as tabelas entram por realtime.sql
  /^(CREATE|ALTER) PUBLICATION "supabase_realtime/,
  // o esquema public é do Supabase
  /^COMMENT ON SCHEMA "public" /,
]

/**
 * Ajusta a estrutura para um projeto novo (o mesmo que o `supabase db dump` faz): o esquema pode já existir,
 * e linhas que o projeto novo recusaria viram comentário.
 */
export function ajustarEstrutura(sql) {
  return sql
    .split('\n')
    .map((linha) => {
      if (LINHAS_A_COMENTAR.some((r) => r.test(linha))) return `-- ${linha}`
      return linha.replace(/^CREATE SCHEMA (?!IF NOT EXISTS)/, 'CREATE SCHEMA IF NOT EXISTS ')
    })
    .join('\n')
}

/** Só a linha de cabeçalho que o servidor mais antigo recusaria (usado no arquivo grande de dados, linha a linha). */
export function ajustarLinhaDeDados(linha) {
  return /^SET transaction_timeout = /.test(linha) ? `-- ${linha}` : linha
}

/**
 * Do pg_dump --schema-only dos esquemas auth e storage (que o Supabase cria sozinho), guarda só o que
 * as nossas migrações acrescentaram, de um jeito que não colide com o que o projeto novo já tem:
 * - políticas: todas (projeto novo não tem políticas nesses esquemas), precedidas de DROP POLICY IF EXISTS;
 * - gatilhos: só os que chamam função nossa (esquema public), como CREATE OR REPLACE TRIGGER. Os gatilhos
 *   do próprio Supabase (ex.: update_objects_updated_at) ficam de fora: já existem no projeto novo.
 * Usa os cabeçalhos "-- Name: ...; Type: ...; Schema: ..." que o pg_dump escreve antes de cada objeto.
 */
export function extrairExtrasDoSistema(sql) {
  const blocos = sql.replace(/\r\n/g, '\n').split(/\n(?=--\n-- Name: )/)
  const saida = []
  for (const bloco of blocos) {
    const tipo = /^--\n-- Name: [^\n]*; Type: (POLICY|TRIGGER); Schema: (auth|storage);/.exec(bloco)?.[1]
    if (tipo === 'POLICY') {
      const p = /CREATE POLICY ("(?:[^"]|"")+") ON ("(?:[^"]|"")+"\."(?:[^"]|"")+")/.exec(bloco)
      if (!p) continue
      saida.push(`DROP POLICY IF EXISTS ${p[1]} ON ${p[2]};\n${bloco.trimEnd()}`)
    } else if (tipo === 'TRIGGER') {
      if (!/EXECUTE (FUNCTION|PROCEDURE) "public"\./.test(bloco)) continue
      saida.push(bloco.trimEnd().replace(/^CREATE (CONSTRAINT )?TRIGGER /m, 'CREATE OR REPLACE $1TRIGGER '))
    }
  }
  return saida.join('\n\n')
}

/**
 * SQL que põe as tabelas na publicação do Realtime do projeto novo (sem erro se já estiverem), para os avisos
 * e as telas que se atualizam sozinhas voltarem a funcionar. `tabelas`: ['public.avisos', ...].
 */
export function sqlDoRealtime(tabelas) {
  const literal = (s) => `'${s.replace(/'/g, "''")}'`
  const linhas = [
    '-- Tabelas na publicação do Realtime (supabase_realtime), lidas da origem.',
    "do $$ begin if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then",
    '  create publication supabase_realtime; end if; end $$;',
  ]
  for (const t of tabelas) {
    const i = t.indexOf('.')
    const [esquema, tabela] = [t.slice(0, i), t.slice(i + 1)]
    linhas.push(
      `do $$ begin if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = ${literal(esquema)} and tablename = ${literal(tabela)}) then`,
      `  alter publication supabase_realtime add table ${identificador(t)}; end if; end $$;`,
    )
  }
  return `${linhas.join('\n')}\n`
}

/** Lê o nome de uma tabela de um "COPY "esquema"."tabela" (...) FROM stdin;". */
export function tabelaDoCopy(linha) {
  const m = /^COPY "((?:[^"]|"")+)"\."((?:[^"]|"")+)"[\s(].*FROM stdin;$/.exec(linha)
  if (!m) return null
  return `${m[1].replace(/""/g, '"')}.${m[2].replace(/""/g, '"')}`
}

/**
 * Conta as linhas de cada tabela no texto de dados do pg_dump (formato COPY: uma linha por registro,
 * até a linha "\."). Recebe as linhas uma a uma (para arquivos grandes) e devolve { 'esquema.tabela': n }.
 */
export function contarLinhasDoDump(linhas) {
  const contagens = {}
  let atual = null
  for (const linha of linhas) {
    if (atual === null) {
      const t = tabelaDoCopy(linha)
      if (t) {
        atual = t
        contagens[t] = contagens[t] ?? 0
      }
    } else if (linha === '\\.') atual = null
    else contagens[atual] += 1
  }
  if (atual !== null) throw new ErroDaCopia(`O conteúdo da tabela ${atual} está incompleto na cópia.`)
  return contagens
}

/** "esquema"."tabela" com aspas seguras. */
export function identificador(tabela) {
  const i = tabela.indexOf('.')
  const q = (s) => `"${s.replace(/"/g, '""')}"`
  return `${q(tabela.slice(0, i))}.${q(tabela.slice(i + 1))}`
}

/** SQL que conta as linhas de cada tabela da lista (uma linha "tabela<TAB>n" por tabela). */
export function sqlDeContagem(tabelas) {
  const literal = (s) => `'${s.replace(/'/g, "''")}'`
  return `${tabelas.map((t) => `select ${literal(t)}, count(*) from ${identificador(t)}`).join('\nunion all\n')};`
}

/** Compara as contagens do manifesto com as do banco restaurado. Devolve as diferenças, em português. */
export function compararContagens(esperado, obtido) {
  const diferencas = []
  for (const [tabela, n] of Object.entries(esperado)) {
    const m = obtido[tabela]
    if (m === undefined) diferencas.push(`${tabela}: não encontrada no destino`)
    else if (m !== n) diferencas.push(`${tabela}: ${n} na cópia, ${m} no destino`)
  }
  return diferencas
}

// ---------------------------------------------------------------------------------------------
// Manifesto (R10: fica dentro do arquivo cifrado)

/** Assinatura do conteúdo: SHA-256 da lista ordenada "nome:bytes:sha256" de cada arquivo do pacote. */
export function assinaturaDoConteudo(conteudo) {
  const linhas = [...conteudo]
    .sort((a, b) => (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0))
    .map((c) => `${c.nome}:${c.bytes}:${c.sha256}`)
  return createHash('sha256').update(linhas.join('\n')).digest('hex')
}

/** Nome seguro de um arquivo dentro do pacote (sem caminho absoluto, sem "..", só pastas conhecidas). */
export function nomeSeguroNoPacote(nome) {
  return (
    nome === 'manifesto.json' ||
    /^banco\/[a-z-]+\.sql$/.test(nome) ||
    nome === 'arquivos/buckets.json' ||
    /^arquivos\/\d{6}$/.test(nome)
  )
}
