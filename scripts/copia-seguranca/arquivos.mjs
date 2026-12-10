// Arquivos guardados no Supabase Storage (modelos de Word, comprovantes etc.), de TODOS os buckets: a lista
// de buckets é lida do projeto, nunca fixa. O cliente do Storage é injetado (testes usam um falso em memória).
// Dentro do pacote cada arquivo vira arquivos/000001, arquivos/000002...; o nome original fica no manifesto
// (cifrado), o que evita nomes inválidos no Windows e qualquer caminho perigoso na extração.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { ErroDaCopia } from './nucleo.mjs'

const MAX_ARQUIVOS = 999_999
const MAX_PROFUNDIDADE = 40

async function listarTudo(storage, bucket, prefixo = '', profundidade = 0) {
  if (profundidade > MAX_PROFUNDIDADE) throw new ErroDaCopia(`Pastas aninhadas demais no bucket ${bucket}.`)
  const caminhos = []
  for (const item of await storage.listar(bucket, prefixo)) {
    const caminho = prefixo ? `${prefixo}/${item.nome}` : item.nome
    if (item.pasta) caminhos.push(...(await listarTudo(storage, bucket, caminho, profundidade + 1)))
    else caminhos.push(caminho)
  }
  return caminhos
}

/** Baixa os arquivos de todos os buckets para `pasta`/arquivos. Devolve { buckets, arquivos } para o manifesto. */
export async function copiarArquivos(storage, pasta) {
  mkdirSync(join(pasta, 'arquivos'), { recursive: true })
  const buckets = (await storage.listarBuckets()).map((b) => ({
    id: b.id,
    public: Boolean(b.public),
    file_size_limit: b.file_size_limit ?? null,
    allowed_mime_types: b.allowed_mime_types ?? null,
  }))
  const arquivos = []
  for (const b of buckets) {
    for (const caminho of await listarTudo(storage, b.id)) {
      if (arquivos.length >= MAX_ARQUIVOS) throw new ErroDaCopia('Arquivos demais para uma cópia só.')
      const { bytes, tipo } = await storage.baixar(b.id, caminho)
      const noPacote = `arquivos/${String(arquivos.length + 1).padStart(6, '0')}`
      writeFileSync(join(pasta, ...noPacote.split('/')), bytes)
      arquivos.push({
        bucket: b.id,
        caminho,
        tipo: tipo || 'application/octet-stream',
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        noPacote,
      })
    }
  }
  writeFileSync(join(pasta, 'arquivos', 'buckets.json'), JSON.stringify(buckets, null, 2))
  return { buckets, arquivos }
}

/** Devolve os arquivos ao projeto de destino (cria o bucket que faltar). Devolve quantos foram enviados. */
export async function devolverArquivos(storage, pasta, manifesto) {
  const existentes = new Set((await storage.listarBuckets()).map((b) => b.id))
  for (const b of manifesto.buckets) if (!existentes.has(b.id)) await storage.criarBucket(b)
  let enviados = 0
  for (const a of manifesto.arquivos) {
    await storage.enviar(a.bucket, a.caminho, readFileSync(join(pasta, ...a.noPacote.split('/'))), a.tipo)
    enviados += 1
  }
  return enviados
}

/** Cliente real do Storage do Supabase (chave de serviço). Erros viram mensagens sem endereço nem chave. */
export function criarStorageSupabase(urlDoProjeto, chaveDeServico) {
  const admin = createClient(urlDoProjeto, chaveDeServico, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const falha = (acao, error) =>
    new ErroDaCopia(`Falha ao ${acao} no Storage do Supabase (${error?.statusCode ?? error?.status ?? 'erro'}).`)
  return {
    async listarBuckets() {
      const { data, error } = await admin.storage.listBuckets()
      if (error) throw falha('listar os buckets', error)
      return data
    },
    async listar(bucket, prefixo) {
      const itens = []
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await admin.storage
          .from(bucket)
          .list(prefixo, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } })
        if (error) throw falha(`listar o bucket ${bucket}`, error)
        itens.push(...data.map((i) => ({ nome: i.name, pasta: i.id === null })))
        if (data.length < 1000) return itens
      }
    },
    async baixar(bucket, caminho) {
      const { data, error } = await admin.storage.from(bucket).download(caminho)
      if (error) throw falha(`baixar um arquivo do bucket ${bucket}`, error)
      return { bytes: new Uint8Array(await data.arrayBuffer()), tipo: data.type }
    },
    async criarBucket(b) {
      const { error } = await admin.storage.createBucket(b.id, {
        public: b.public,
        fileSizeLimit: b.file_size_limit ?? undefined,
        allowedMimeTypes: b.allowed_mime_types ?? undefined,
      })
      if (error) throw falha(`criar o bucket ${b.id}`, error)
    },
    async enviar(bucket, caminho, bytes, tipo) {
      const { error } = await admin.storage.from(bucket).upload(caminho, bytes, { contentType: tipo, upsert: true })
      if (error) throw falha(`enviar um arquivo ao bucket ${bucket}`, error)
    },
  }
}
