// Falsos em memória para os testes da cópia de segurança: R2, executor de comandos (pg_dump/psql) e
// Storage. Nenhum deles abre conexão. Os "segredos" de teste são montados na hora, aleatórios.

import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from './nucleo.mjs'

const aleatorio = (n = 12) => randomBytes(n).toString('hex')

/** Configuração de teste com segredos aleatórios (nada fixo no arquivo). */
export function segredosDeTeste() {
  const senhaBanco = `Sb${aleatorio()}`
  const hostProd = `aws-0-sa-east-1.pooler.supabase.com`
  return {
    senhaBanco,
    hostProd,
    env: {
      COPIA_BANCO_URL: `postgresql://postgres.${REF_PRODUCAO}:${senhaBanco}@${hostProd}:5432/postgres`,
      COPIA_SENHA: `copia-${aleatorio(10)}`,
      R2_CONTA: aleatorio(16),
      R2_CHAVE_ID: `id${aleatorio(15)}`,
      R2_CHAVE_SECRETA: `seg${aleatorio(24)}`,
      R2_PASTA: 'prime-copias',
      SUPABASE_SERVICE_ROLE_KEY: `sr${aleatorio(20)}`,
      COPIA_DESTINO_BANCO_URL: `postgresql://postgres.abcdefghijklmnopqrst:Dst${aleatorio()}@${hostProd}:5432/postgres`,
      COPIA_DESTINO_CHAVE_SERVICO: `dst${aleatorio(20)}`,
    },
    envHomologacao: {
      COPIA_BANCO_URL: `postgresql://postgres.${REF_HOMOLOGACAO}:Hml${aleatorio()}@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
      SUPABASE_SERVICE_ROLE_KEY: `hml${aleatorio(20)}`,
    },
  }
}

export const pastaDeTeste = () => mkdtempSync(join(tmpdir(), 'teste-copia-'))

// ---------------------------------------------------------------------------------------------
// R2 em memória

export function criarR2Falso({ falhas = {}, sumir = false, adulterar = null } = {}) {
  const objetos = new Map()
  const chamadas = []
  const falhaEm = (op, chave) => {
    const f = falhas[op]
    if (typeof f === 'function' ? f(chave) : f)
      throw Object.assign(new Error(`falha simulada em ${op}`), { simulada: true })
  }
  return {
    objetos,
    chamadas,
    /** Põe uma cópia "antiga" direto na memória. */
    semear(chave, bytes = 10) {
      objetos.set(chave, { conteudo: Buffer.alloc(bytes), sha256: 'x' })
    },
    async enviar(chave, caminho, info) {
      chamadas.push(['enviar', chave])
      falhaEm('enviar', chave)
      if (objetos.has(chave))
        throw Object.assign(new Error('já existe uma cópia com este nome'), { codigo: 'PreconditionFailed' })
      const conteudo = readFileSync(caminho)
      if (createHash('md5').update(conteudo).digest('base64') !== info.md5) throw new Error('BadDigest')
      if (!sumir) objetos.set(chave, { conteudo, sha256: info.sha256 })
    },
    async consultar(chave) {
      chamadas.push(['consultar', chave])
      falhaEm('consultar', chave)
      const o = objetos.get(chave)
      if (!o) return null
      if (adulterar === 'tamanho') return { bytes: o.conteudo.length + 1, sha256: o.sha256 }
      if (adulterar === 'assinatura') return { bytes: o.conteudo.length, sha256: '0'.repeat(64) }
      return { bytes: o.conteudo.length, sha256: o.sha256 }
    },
    async listar(prefixo = '') {
      chamadas.push(['listar', prefixo])
      falhaEm('listar', prefixo)
      return [...objetos.entries()]
        .filter(([k]) => k.startsWith(prefixo))
        .map(([chave, o]) => ({ chave, bytes: o.conteudo.length }))
    },
    async baixar(chave, destino) {
      chamadas.push(['baixar', chave])
      falhaEm('baixar', chave)
      const o = objetos.get(chave)
      if (!o) throw new Error('NoSuchKey')
      writeFileSync(destino, o.conteudo, { flag: 'wx' })
      return {
        bytes: o.conteudo.length,
        sha256: createHash('sha256').update(o.conteudo).digest('hex'),
        sha256Guardado: o.sha256,
      }
    },
    async remover(chave) {
      chamadas.push(['remover', chave])
      falhaEm('remover', chave)
      objetos.delete(chave)
    },
  }
}

// ---------------------------------------------------------------------------------------------
// pg_dump / pg_dumpall / psql falsos

export const SQL_FALSO = {
  papeis: [
    'CREATE ROLE "postgres";',
    'ALTER ROLE "postgres" WITH SUPERUSER;',
    'CREATE ROLE "authenticated";',
    'CREATE ROLE "relatorios";',
    'ALTER ROLE "relatorios" WITH NOLOGIN;',
    'GRANT "authenticated" TO "relatorios";',
    'GRANT "relatorios" TO "postgres" GRANTED BY "supabase_admin";',
    '',
  ].join('\n'),
  estrutura: [
    'SET transaction_timeout = 0;',
    'CREATE SCHEMA "public";',
    `COMMENT ON SCHEMA "public" IS 'standard public schema';`,
    'CREATE TABLE "public"."pessoas" ("id" uuid);',
    'ALTER PUBLICATION "supabase_realtime" ADD TABLE ONLY "public"."avisos";',
    'ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";',
    'ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";',
    '',
  ].join('\n'),
  sistema: [
    '--',
    '-- Name: objects; Type: TABLE; Schema: storage; Owner: supabase_storage_admin',
    '--',
    '',
    'CREATE TABLE "storage"."objects" ("id" uuid);',
    '',
    '--',
    '-- Name: objects modelos_leitura; Type: POLICY; Schema: storage; Owner: postgres',
    '--',
    '',
    'CREATE POLICY "modelos_leitura" ON "storage"."objects" FOR SELECT USING (true);',
    '',
    '--',
    '-- Name: objects update_objects_updated_at; Type: TRIGGER; Schema: storage; Owner: supabase_storage_admin',
    '--',
    '',
    'CREATE TRIGGER "update_objects_updated_at" BEFORE UPDATE ON "storage"."objects" FOR EACH ROW EXECUTE FUNCTION "storage"."update_updated_at_column"();',
    '',
    '--',
    '-- Name: objects objetos_marcam; Type: TRIGGER; Schema: storage; Owner: postgres',
    '--',
    '',
    'CREATE TRIGGER "objetos_marcam" AFTER INSERT ON "storage"."objects" FOR EACH ROW EXECUTE FUNCTION "public"."marcar_objeto"();',
    '',
  ].join('\n'),
  historico:
    'CREATE SCHEMA "supabase_migrations";\nCREATE TABLE "supabase_migrations"."schema_migrations" ("version" text);\n' +
    'COPY "supabase_migrations"."schema_migrations" ("version") FROM stdin;\n20261205000000\n20261206000000\n\\.\n',
  dados: [
    'SET transaction_timeout = 0;',
    'SET row_security = off;',
    'COPY "auth"."users" ("id", "email") FROM stdin;',
    'u1\tfernanda@usuarios.prime.interno',
    'u2\tleonardo@usuarios.prime.interno',
    '\\.',
    'COPY "public"."pessoas" ("id", "nome") FROM stdin;',
    'p1\tFernanda',
    'p2\tLeonardo',
    'p3\tVieira',
    '\\.',
    'COPY "public"."vazia" ("id") FROM stdin;',
    '\\.',
    '',
  ].join('\n'),
}

export const CONTAGENS_FALSAS = {
  'supabase_migrations.schema_migrations': 2,
  'auth.users': 2,
  'public.pessoas': 3,
  'public.vazia': 0,
}

/**
 * @param {{ falharEm?: string, versao?: string, ocupados?: number, contagensDestino?: object, semPrograma?: boolean }} o
 */
export function criarExecutorFalso({
  falharEm = null,
  versao = '17.4',
  ocupados = 0,
  contagensDestino = CONTAGENS_FALSAS,
  semPrograma = false,
  segredoNoErro = '',
} = {}) {
  const chamadas = []
  const executar = async (programa, args, { ambiente } = {}) => {
    chamadas.push({ programa, args, ambiente })
    if (semPrograma) throw Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })
    if (args.includes('--version')) return { codigo: 0, saida: `pg_dump (PostgreSQL) ${versao}\n`, erro: '' }
    const arquivo = args[args.indexOf('--file') + 1]
    let etapa
    if (/pg_dumpall/.test(programa)) etapa = 'papeis'
    else if (/pg_dump/.test(programa)) {
      if (args.includes('--data-only')) etapa = 'dados'
      else if (args.includes('--schema=auth')) etapa = 'sistema'
      else if (args.includes('--schema=supabase_migrations')) etapa = 'historico'
      else etapa = 'estrutura'
    } else if (args.includes('--single-transaction')) etapa = 'restaurar'
    else if (args.some((a) => a.includes('pg_publication_tables'))) etapa = 'realtime'
    else if (args.some((a) => a.includes('information_schema'))) etapa = 'vazio'
    else etapa = 'contar'
    if (falharEm === etapa)
      return { codigo: 1, saida: '', erro: `pg_dump: error: connection failed ${segredoNoErro}\nFATAL: falha simulada` }
    if (SQL_FALSO[etapa] !== undefined) writeFileSync(arquivo, SQL_FALSO[etapa])
    if (etapa === 'realtime') return { codigo: 0, saida: 'public\tavisos\npublic\tjobs\n', erro: '' }
    if (etapa === 'vazio') return { codigo: 0, saida: `${ocupados}\n`, erro: '' }
    if (etapa === 'contar')
      return {
        codigo: 0,
        saida: Object.entries(contagensDestino)
          .map(([t, n]) => `${t}\t${n}`)
          .join('\n'),
        erro: '',
      }
    return { codigo: 0, saida: '', erro: '' }
  }
  return { executar, chamadas }
}

// ---------------------------------------------------------------------------------------------
// Storage do Supabase falso

export function criarStorageFalso(conteudo = {}, { falharAoBaixar = false } = {}) {
  const buckets = new Map(Object.entries(conteudo).map(([id, arquivos]) => [id, new Map(Object.entries(arquivos))]))
  const enviados = []
  const criados = []
  return {
    buckets,
    enviados,
    criados,
    async listarBuckets() {
      return [...buckets.keys()].map((id) => ({ id, public: false, file_size_limit: 1000, allowed_mime_types: null }))
    },
    async listar(bucket, prefixo) {
      const nomes = new Map()
      for (const caminho of buckets.get(bucket).keys()) {
        if (prefixo && !caminho.startsWith(`${prefixo}/`)) continue
        const resto = prefixo ? caminho.slice(prefixo.length + 1) : caminho
        const [primeiro, ...mais] = resto.split('/')
        nomes.set(primeiro, mais.length > 0)
      }
      return [...nomes.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([nome, pasta]) => ({ nome, pasta }))
    },
    async baixar(bucket, caminho) {
      if (falharAoBaixar) throw new Error('falha simulada no Storage')
      return { bytes: new Uint8Array(Buffer.from(buckets.get(bucket).get(caminho))), tipo: 'application/pdf' }
    },
    async criarBucket(b) {
      criados.push(b.id)
      buckets.set(b.id, new Map())
    },
    async enviar(bucket, caminho, bytes, tipo) {
      enviados.push({ bucket, caminho, tamanho: bytes.length, tipo })
    },
  }
}
