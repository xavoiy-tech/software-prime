// Cliente do Cloudflare R2 pela API compatível com S3 (assinatura AWS SigV4 pelo aws4fetch).
// Endereço https://<conta>.r2.cloudflarestorage.com/<pasta>/<chave>, região "auto".
// Operações: enviar (PutObject), consultar (HeadObject), listar (ListObjectsV2, com paginação),
// baixar (GetObject) e remover (DeleteObject). O `fetch` é injetável (os testes não usam rede).
// Mensagens de erro: só o código do R2 traduzido; nunca endereço, chave ou assinatura.

import { createHash } from 'node:crypto'
import { createWriteStream, openAsBlob, rmSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { DOMParser } from '@xmldom/xmldom'
import { AwsClient } from 'aws4fetch'
import { ErroDaCopia } from './nucleo.mjs'

const TRADUCAO = {
  AccessDenied: 'a chave do R2 não tem permissão nesta pasta',
  InvalidAccessKeyId: 'o identificador da chave do R2 (R2_CHAVE_ID) não foi reconhecido',
  SignatureDoesNotMatch: 'o segredo da chave do R2 (R2_CHAVE_SECRETA) não confere',
  NoSuchBucket: 'a pasta do R2 (R2_PASTA) não existe nesta conta',
  NoSuchKey: 'o arquivo não existe no R2',
  BadDigest: 'o envio chegou diferente do que saiu (assinatura MD5 não confere)',
  InvalidDigest: 'a assinatura MD5 do envio é inválida',
  EntityTooLarge: 'o arquivo é grande demais para um envio único',
  RequestTimeTooSkewed: 'o relógio do computador está errado',
  ServiceUnavailable: 'o R2 está fora do ar no momento',
  InternalError: 'erro interno do R2',
  PreconditionFailed: 'já existe uma cópia com este nome (nada foi substituído)',
}

/** Tempo máximo de cada pedido: envio e download grandes têm mais tempo. */
const TEMPO_CURTO_MS = 5 * 60 * 1000
const TEMPO_LONGO_MS = 2 * 60 * 60 * 1000
const esperarPadrao = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const POR_SITUACAO = { 401: 'AccessDenied', 403: 'AccessDenied', 404: 'NoSuchKey' }

/** Código do erro do R2 a partir da resposta (XML <Error><Code>), sem nada além do código. */
export async function codigoDoErro(resposta) {
  let texto = ''
  try {
    texto = await resposta.text()
  } catch {
    // corpo ilegível: fica só a situação HTTP
  }
  const codigo = /<Code>([A-Za-z]{1,64})<\/Code>/.exec(texto)?.[1]
  return codigo ?? POR_SITUACAO[resposta.status] ?? `HTTP${resposta.status}`
}

export function erroDoR2(acao, codigo) {
  const texto = TRADUCAO[codigo] ?? 'erro não reconhecido'
  const erro = new ErroDaCopia(`Falha ao ${acao} no R2: ${texto} (${codigo}).`)
  erro.codigo = codigo
  return erro
}

/**
 * @param {{ conta: string, chaveId: string, chaveSecreta: string, pasta: string }} cfg
 * @param {{ fetch?: typeof fetch, tentativas?: number, esperar?: (ms: number) => Promise<void> }} [opcoes]
 */
export function criarR2(cfg, { fetch: buscar = globalThis.fetch, tentativas = 3, esperar = esperarPadrao } = {}) {
  const cliente = new AwsClient({
    accessKeyId: cfg.chaveId,
    secretAccessKey: cfg.chaveSecreta,
    service: 's3',
    region: 'auto',
  })
  const base = `https://${cfg.conta}.r2.cloudflarestorage.com/${encodeURIComponent(cfg.pasta)}`
  const endereco = (chave) => `${base}/${chave.split('/').map(encodeURIComponent).join('/')}`

  async function pedir(acao, url, init = {}) {
    let ultimo = null
    for (let i = 0; i < tentativas; i++) {
      if (i > 0) await esperar(2000 * 2 ** (i - 1)) // 2 s, 4 s...
      let resposta
      try {
        const corpo = typeof init.corpo === 'function' ? await init.corpo() : init.corpo
        const req = await cliente.sign(url, {
          method: init.method ?? 'GET',
          headers: init.headers,
          body: corpo,
          signal: AbortSignal.timeout(init.tempoLimite ?? TEMPO_CURTO_MS),
        })
        resposta = await buscar(req)
      } catch {
        ultimo = new ErroDaCopia(`Falha ao ${acao} no R2: sem conexão com a Cloudflare.`)
        continue
      }
      if (resposta.status >= 500 || resposta.status === 429) {
        ultimo = erroDoR2(acao, await codigoDoErro(resposta))
        continue
      }
      return resposta
    }
    throw ultimo
  }

  return {
    /**
     * Envia o arquivo cifrado com Content-MD5 (o R2 recusa envio corrompido) e o SHA-256 como metadado.
     * If-None-Match: * faz o R2 recusar (PreconditionFailed) se já houver arquivo com o mesmo nome.
     */
    async enviar(chave, caminho, { sha256, md5 }) {
      const r = await pedir('enviar a cópia', endereco(chave), {
        method: 'PUT',
        tempoLimite: TEMPO_LONGO_MS,
        // Blob ligado ao arquivo: o envio sai do disco aos pedaços, com o tamanho conhecido.
        corpo: () => openAsBlob(caminho),
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-MD5': md5,
          'If-None-Match': '*',
          'x-amz-meta-sha256': sha256,
        },
      })
      if (!r.ok) throw erroDoR2('enviar a cópia', await codigoDoErro(r))
      await r.body?.cancel()
    },

    /** Tamanho e SHA-256 guardados, ou null se o arquivo não existe. */
    async consultar(chave) {
      const r = await pedir('conferir a cópia', endereco(chave), { method: 'HEAD' })
      if (r.status === 404) return null
      if (!r.ok) throw erroDoR2('conferir a cópia', POR_SITUACAO[r.status] ?? `HTTP${r.status}`)
      return {
        bytes: Number(r.headers.get('content-length')),
        sha256: r.headers.get('x-amz-meta-sha256'),
      }
    },

    /** Lista tudo com o prefixo (paginação de 1.000 em 1.000). [{ chave, bytes, modificado }] */
    async listar(prefixo = '') {
      const objetos = []
      let token = null
      for (let pagina = 0; pagina < 10_000; pagina++) {
        const q = new URLSearchParams({ 'list-type': '2', 'max-keys': '1000' })
        if (prefixo) q.set('prefix', prefixo)
        if (token) q.set('continuation-token', token)
        const r = await pedir('listar as cópias', `${base}?${q}`)
        if (!r.ok) throw erroDoR2('listar as cópias', await codigoDoErro(r))
        const doc = new DOMParser().parseFromString(await r.text(), 'text/xml')
        const texto = (no, nome) => no.getElementsByTagName(nome)[0]?.textContent ?? ''
        const itens = doc.getElementsByTagName('Contents')
        for (let i = 0; i < itens.length; i++)
          objetos.push({
            chave: texto(itens[i], 'Key'),
            bytes: Number(texto(itens[i], 'Size')),
            modificado: texto(itens[i], 'LastModified'),
          })
        const truncada = texto(doc, 'IsTruncated') === 'true'
        token = texto(doc, 'NextContinuationToken') || null
        if (!truncada) return objetos
        if (!token) throw erroDoR2('listar as cópias', 'ListaIncompleta')
      }
      throw erroDoR2('listar as cópias', 'ListaIncompleta')
    },

    /** Baixa para `destino` e devolve { bytes, sha256 } do que chegou. Se falhar, apaga o que baixou. */
    async baixar(chave, destino) {
      const r = await pedir('baixar a cópia', endereco(chave), { tempoLimite: TEMPO_LONGO_MS })
      if (!r.ok) throw erroDoR2('baixar a cópia', await codigoDoErro(r))
      const h = createHash('sha256')
      let bytes = 0
      try {
        await pipeline(
          Readable.fromWeb(r.body),
          async function* (origem) {
            for await (const b of origem) {
              h.update(b)
              bytes += b.length
              yield b
            }
          },
          createWriteStream(destino, { flags: 'wx' }),
        )
      } catch {
        rmSync(destino, { force: true })
        throw new ErroDaCopia('Falha ao baixar a cópia do R2: a conexão caiu no meio.')
      }
      return { bytes, sha256: h.digest('hex'), sha256Guardado: r.headers.get('x-amz-meta-sha256') }
    },

    async remover(chave) {
      const r = await pedir('remover uma cópia antiga', endereco(chave), { method: 'DELETE' })
      if (!r.ok && r.status !== 404) throw erroDoR2('remover uma cópia antiga', await codigoDoErro(r))
    },
  }
}
