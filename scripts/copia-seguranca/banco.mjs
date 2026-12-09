// Cópia e restauração do banco com as ferramentas do PostgreSQL (pg_dump, pg_dumpall, psql), versão 17+.
// O endereço e a senha do banco vão para o processo filho só por variáveis de ambiente PG* (nunca por
// argumento, que aparece na lista de processos; R11). O executor de comandos é injetado (testes usam um falso).

import { createReadStream, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import {
  ajustarEstrutura,
  contarLinhasDoDump,
  ErroDaCopia,
  extrairExtrasDoSistema,
  filtrarPapeis,
  limparMensagem,
  sqlDeContagem,
  tabelaDoCopy,
} from './nucleo.mjs'

export const VERSAO_MINIMA_PG = 17

/** Arquivos do banco dentro do pacote, na ordem da restauração. */
export const ARQUIVOS_DO_BANCO = ['papeis', 'estrutura', 'extras', 'historico', 'dados']

/** Variáveis do computador que nunca vão para o processo filho (segredos da cópia, do R2 e do Supabase). */
const NAO_PASSAR = /^(COPIA_|R2_|SUPABASE_|VITE_|PG)/i

/** Ambiente do processo filho: o do computador sem segredos, mais a conexão PG*. */
export function ambienteDoFilho(base, conexao) {
  const env = {}
  for (const [k, v] of Object.entries(base)) if (!NAO_PASSAR.test(k)) env[k] = v
  return { ...env, ...conexao }
}

const extensao = process.platform === 'win32' ? '.exe' : ''

/**
 * Acha pg_dump, pg_dumpall e psql 17 ou mais novos: primeiro no PATH, depois nas pastas informadas
 * (no Windows, o instalador põe em C:\Program Files\PostgreSQL\<versão>\bin e não mexe no PATH).
 */
export async function localizarFerramentas({ executar, pastas = [] }) {
  let antiga = null
  for (const pasta of [null, ...pastas]) {
    const caminho = (nome) => (pasta ? join(pasta, nome + extensao) : nome)
    let r
    try {
      r = await executar(caminho('pg_dump'), ['--version'], {})
    } catch {
      continue
    }
    const versao = /(\d+)(?:\.(\d+))?/.exec(r.saida ?? '')
    if (r.codigo !== 0 || !versao) continue
    if (Number(versao[1]) < VERSAO_MINIMA_PG) {
      antiga = versao[0]
      continue
    }
    return { pgDump: caminho('pg_dump'), pgDumpall: caminho('pg_dumpall'), psql: caminho('psql'), versao: versao[0] }
  }
  if (antiga)
    throw new ErroDaCopia(
      `O programa do PostgreSQL instalado é a versão ${antiga}; a cópia precisa da versão ${VERSAO_MINIMA_PG} ou mais nova.`,
    )
  throw new ErroDaCopia(
    `Não encontrei o programa do PostgreSQL (pg_dump). Instale as ferramentas de linha de comando do PostgreSQL ${VERSAO_MINIMA_PG}.`,
  )
}

/**
 * Roda um comando; se falhar, lança ErroDaCopia com o fim da mensagem do programa, já sem senha, servidor,
 * usuário ou endereço (a saída final limpa de novo com todos os segredos conhecidos).
 */
async function rodar(executar, programa, args, ambiente, etapa) {
  let r
  try {
    r = await executar(programa, args, { ambiente })
  } catch {
    throw new ErroDaCopia(`Falha ao ${etapa}: não consegui iniciar o programa do PostgreSQL.`)
  }
  if (r.codigo !== 0) {
    const bruto = (r.erro ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-3)
      .join(' ')
    const detalhe = limparMensagem(bruto, [ambiente?.PGPASSWORD, ambiente?.PGHOST, ambiente?.PGUSER])
    throw new ErroDaCopia(`Falha ao ${etapa}.${detalhe ? ` Detalhe: ${detalhe}` : ''}`)
  }
  return r.saida ?? ''
}

/** Conta as linhas por tabela lendo o arquivo linha a linha (não carrega o arquivo inteiro). */
async function contarArquivo(caminho) {
  const linhas = []
  for await (const linha of createInterface({ input: createReadStream(caminho, 'utf8'), crlfDelay: Infinity }))
    linhas.push(linha === '\\.' || tabelaDoCopy(linha) ? linha : '')
  return contarLinhasDoDump(linhas)
}

/**
 * Gera em `pasta` os arquivos papeis.sql, estrutura.sql, extras.sql, historico.sql e dados.sql, e devolve
 * as contagens por tabela (lidas do próprio conteúdo, então batem com o que será restaurado).
 */
export async function copiarBanco({ executar, ferramentas, ambiente, pasta }) {
  const arq = (nome) => join(pasta, `${nome}.sql`)
  const bruto = join(pasta, 'bruto.tmp')
  const comuns = ['--no-password', '--quote-all-identifiers']

  await rodar(
    executar,
    ferramentas.pgDumpall,
    [...comuns, '--roles-only', '--no-role-passwords', '--file', bruto],
    ambiente,
    'copiar os papéis do banco',
  )
  writeFileSync(arq('papeis'), filtrarPapeis(readFileSync(bruto, 'utf8')))

  await rodar(
    executar,
    ferramentas.pgDump,
    [...comuns, '--schema-only', '--schema=public', '--file', arq('estrutura')],
    ambiente,
    'copiar a estrutura do banco',
  )
  writeFileSync(arq('estrutura'), ajustarEstrutura(readFileSync(arq('estrutura'), 'utf8')))

  await rodar(
    executar,
    ferramentas.pgDump,
    [...comuns, '--schema-only', '--schema=auth', '--schema=storage', '--file', bruto],
    ambiente,
    'copiar as regras de acesso aos arquivos',
  )
  writeFileSync(arq('extras'), `${extrairExtrasDoSistema(readFileSync(bruto, 'utf8'))}\n`)
  rmSync(bruto, { force: true })

  await rodar(
    executar,
    ferramentas.pgDump,
    [...comuns, '--schema=supabase_migrations', '--file', arq('historico')],
    ambiente,
    'copiar o histórico de migrações',
  )
  writeFileSync(arq('historico'), ajustarEstrutura(readFileSync(arq('historico'), 'utf8')))

  await rodar(
    executar,
    ferramentas.pgDump,
    [
      ...comuns,
      '--data-only',
      '--schema=public',
      '--schema=auth',
      '--schema=storage',
      '--exclude-table=auth.schema_migrations',
      '--exclude-table=storage.migrations',
      '--file',
      arq('dados'),
    ],
    ambiente,
    'copiar os dados do banco',
  )

  const tabelas = { ...(await contarArquivo(arq('historico'))), ...(await contarArquivo(arq('dados'))) }
  return { tabelas }
}

/** Quantos objetos o projeto de destino já tem (tabelas em public, logins, pastas e arquivos). 0 = vazio. */
export async function contarObjetosNoDestino({ executar, ferramentas, ambiente }) {
  const sql =
    "select (select count(*) from information_schema.tables where table_schema = 'public')" +
    ' + (select count(*) from auth.users) + (select count(*) from storage.buckets) + (select count(*) from storage.objects);'
  const saida = await rodar(
    executar,
    ferramentas.psql,
    ['--no-psqlrc', '--no-password', '--tuples-only', '--no-align', '--command', sql],
    ambiente,
    'consultar o projeto de destino',
  )
  const n = Number(saida.trim())
  if (!Number.isInteger(n)) throw new ErroDaCopia('Não consegui conferir se o projeto de destino está vazio.')
  return n
}

/** Carrega o banco no destino numa única transação, com gatilhos desligados na carga dos dados. */
export async function restaurarBanco({ executar, ferramentas, ambiente, pasta }) {
  const f = (nome) => ['--file', join(pasta, `${nome}.sql`)]
  await rodar(
    executar,
    ferramentas.psql,
    [
      '--no-psqlrc',
      '--no-password',
      '--quiet',
      '--set=ON_ERROR_STOP=1',
      '--single-transaction',
      ...f('papeis'),
      ...f('estrutura'),
      ...f('extras'),
      ...f('historico'),
      '--command',
      'SET session_replication_role = replica',
      ...f('dados'),
    ],
    ambiente,
    'restaurar o banco (nada foi gravado: a carga é tudo ou nada)',
  )
}

/** Conta as linhas das tabelas no destino: { 'esquema.tabela': n }. */
export async function contarNoDestino({ executar, ferramentas, ambiente, tabelas }) {
  if (!tabelas.length) return {}
  const saida = await rodar(
    executar,
    ferramentas.psql,
    [
      '--no-psqlrc',
      '--no-password',
      '--tuples-only',
      '--no-align',
      '--field-separator=\t',
      '--command',
      sqlDeContagem(tabelas),
    ],
    ambiente,
    'contar as linhas no destino',
  )
  const contagens = {}
  for (const linha of saida.split(/\r?\n/)) {
    const i = linha.lastIndexOf('\t')
    if (i > 0) contagens[linha.slice(0, i)] = Number(linha.slice(i + 1))
  }
  return contagens
}
