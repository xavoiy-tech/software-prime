// Cliente do R2 (T-10, C1) com um `fetch` falso: nenhum teste acessa a rede.
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AwsV4Signer } from 'aws4fetch'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pastaDeTeste, segredosDeTeste } from './falsos.mjs'
import { criarR2 } from './r2.mjs'

let base
let cfg
beforeEach(() => {
  base = pastaDeTeste()
  const { env } = segredosDeTeste()
  cfg = { conta: env.R2_CONTA, chaveId: env.R2_CHAVE_ID, chaveSecreta: env.R2_CHAVE_SECRETA, pasta: env.R2_PASTA }
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

/** fetch falso: guarda os pedidos e responde com a função dada. */
function fetchFalso(responder) {
  const pedidos = []
  const f = async (req) => {
    const corpo = req.body ? Buffer.from(await req.arrayBuffer()) : null
    pedidos.push({ metodo: req.method, url: new URL(req.url), headers: req.headers, corpo, sinal: req.signal })
    return responder(pedidos.at(-1), pedidos.length)
  }
  return { f, pedidos }
}

const xmlErro = (codigo) =>
  `<?xml version="1.0"?><Error><Code>${codigo}</Code><Message>detalhe com https://x.r2.cloudflarestorage.com/a</Message></Error>`

const semSegredo = (texto) => {
  for (const s of [cfg.chaveId, cfg.chaveSecreta, cfg.conta, 'cloudflarestorage', 'https://', 'X-Amz'])
    expect(texto).not.toContain(s)
}

describe('R2 (API compatível com S3)', () => {
  it('envia com assinatura SigV4 (região auto), Content-MD5 e o SHA-256 como metadado', async () => {
    const arquivo = join(base, 'c.parcial')
    writeFileSync(arquivo, 'conteudo cifrado de teste')
    const conteudo = readFileSync(arquivo)
    const info = {
      bytes: conteudo.length,
      sha256: createHash('sha256').update(conteudo).digest('hex'),
      md5: createHash('md5').update(conteudo).digest('base64'),
    }
    const { f, pedidos } = fetchFalso(() => new Response(null, { status: 200 }))
    await criarR2(cfg, { fetch: f }).enviar('producao/prime-copia-producao-2026-12-09-0300.cifrado', arquivo, info)
    const p = pedidos[0]
    expect(p.metodo).toBe('PUT')
    expect(p.url.host).toBe(`${cfg.conta}.r2.cloudflarestorage.com`)
    expect(p.url.pathname).toBe(`/${cfg.pasta}/producao/prime-copia-producao-2026-12-09-0300.cifrado`)
    expect(p.headers.get('content-md5')).toBe(info.md5)
    expect(p.headers.get('x-amz-meta-sha256')).toBe(info.sha256)
    expect(p.headers.get('if-none-match')).toBe('*') // o R2 recusa se o nome já existir
    expect(p.sinal).toBeInstanceOf(AbortSignal)
    expect(p.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 Credential=[^/]+\/\d{8}\/auto\/s3\/aws4_request/)
    expect(p.headers.get('authorization')).toContain('content-md5;')
    expect(p.headers.get('authorization')).not.toContain(cfg.chaveSecreta)
    expect(p.corpo.equals(conteudo)).toBe(true)
  })

  it('lista com paginação (mais de 1.000 objetos, com token de continuação)', async () => {
    const pagina = (inicio, n, token) =>
      `<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
      `<IsTruncated>${token ? 'true' : 'false'}</IsTruncated>${token ? `<NextContinuationToken>${token}</NextContinuationToken>` : ''}` +
      Array.from(
        { length: n },
        (_, i) =>
          `<Contents><Key>producao/a${inicio + i}</Key><Size>${inicio + i}</Size><LastModified>x</LastModified></Contents>`,
      ).join('') +
      '</ListBucketResult>'
    const { f, pedidos } = fetchFalso((_, n) =>
      n === 1 ? new Response(pagina(0, 1000, 'tok/1+2=')) : new Response(pagina(1000, 234, null)),
    )
    const lista = await criarR2(cfg, { fetch: f }).listar('producao/')
    expect(lista).toHaveLength(1234)
    expect(lista[1233]).toMatchObject({ chave: 'producao/a1233', bytes: 1233 })
    expect(pedidos[0].url.searchParams.get('list-type')).toBe('2')
    expect(pedidos[0].url.searchParams.get('prefix')).toBe('producao/')
    expect(pedidos[0].url.searchParams.has('continuation-token')).toBe(false)
    expect(pedidos[1].url.searchParams.get('continuation-token')).toBe('tok/1+2=')
  })

  it('lista truncada sem token é erro (não finge que acabou)', async () => {
    const { f } = fetchFalso(() => new Response('<ListBucketResult><IsTruncated>true</IsTruncated></ListBucketResult>'))
    await expect(criarR2(cfg, { fetch: f }).listar()).rejects.toThrow(/ListaIncompleta/)
  })

  it('erro do R2 mostra só o código traduzido, sem endereço nem chave', async () => {
    for (const [codigo, texto] of [
      ['AccessDenied', /não tem permissão/],
      ['NoSuchBucket', /R2_PASTA/],
      ['SignatureDoesNotMatch', /R2_CHAVE_SECRETA/],
      ['BadDigest', /MD5/],
      ['PreconditionFailed', /já existe uma cópia com este nome/],
    ]) {
      const { f } = fetchFalso(() => new Response(xmlErro(codigo), { status: 403 }))
      const erro = await criarR2(cfg, { fetch: f })
        .listar()
        .catch((e) => e)
      expect(erro.message).toMatch(texto)
      expect(erro.message).toContain(`(${codigo})`)
      semSegredo(erro.message)
    }
  })

  it('sem conexão: mensagem simples, sem o endereço que o fetch citou', async () => {
    const f = async (req) => {
      throw new Error(`fetch failed ${req.url} ${req.headers.get('authorization')}`)
    }
    const erro = await criarR2(cfg, { fetch: f, esperar: async () => {} })
      .consultar('producao/x')
      .catch((e) => e)
    expect(erro.message).toMatch(/sem conexão/)
    semSegredo(erro.message)
  })

  it('tenta de novo em erro 500 e segue quando volta', async () => {
    const { f, pedidos } = fetchFalso((_, n) =>
      n < 3 ? new Response(xmlErro('InternalError'), { status: 500 }) : new Response(null, { status: 204 }),
    )
    const esperas = []
    await criarR2(cfg, { fetch: f, esperar: async (ms) => esperas.push(ms) }).remover('producao/x')
    expect(pedidos).toHaveLength(3)
    expect(esperas).toEqual([2000, 4000])
    expect(pedidos.every((p) => p.metodo === 'DELETE')).toBe(true)
  })

  it('consultar devolve tamanho e assinatura, ou null quando o arquivo não existe', async () => {
    const { f } = fetchFalso((p) =>
      p.url.pathname.endsWith('/existe')
        ? new Response(null, { status: 200, headers: { 'content-length': '42', 'x-amz-meta-sha256': 'abc' } })
        : new Response(null, { status: 404 }),
    )
    const r2 = criarR2(cfg, { fetch: f })
    expect(await r2.consultar('producao/existe')).toEqual({ bytes: 42, sha256: 'abc' })
    expect(await r2.consultar('producao/nao')).toBeNull()
  })

  it('baixa para o arquivo e devolve a assinatura do que chegou', async () => {
    const { f } = fetchFalso(
      () => new Response(Buffer.from('dados baixados'), { headers: { 'x-amz-meta-sha256': 'guardado' } }),
    )
    const destino = join(base, 'baixado')
    const r = await criarR2(cfg, { fetch: f }).baixar('producao/x', destino)
    expect(readFileSync(destino, 'utf8')).toBe('dados baixados')
    expect(r).toEqual({
      bytes: 14,
      sha256: createHash('sha256').update('dados baixados').digest('hex'),
      sha256Guardado: 'guardado',
    })
  })
})

describe('assinatura SigV4 do aws4fetch', () => {
  it('bate com o exemplo oficial da AWS (GET Object, documentação do S3)', async () => {
    // Exemplo público "Signature Calculations for the Authorization Header", GetObject com Range.
    const assinador = new AwsV4Signer({
      url: 'https://examplebucket.s3.amazonaws.com/test.txt',
      method: 'GET',
      headers: {
        Range: 'bytes=0-9',
        'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      service: 's3',
      region: 'us-east-1',
      datetime: '20130524T000000Z',
      allHeaders: true,
    })
    expect(await assinador.signature()).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
  })
})
