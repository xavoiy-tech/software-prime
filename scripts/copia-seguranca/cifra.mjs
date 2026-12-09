// Junta a pasta da cópia num arquivo só (fflate, formato zip) e tranca com senha (AES-256-GCM, chave por
// scrypt). Tudo em blocos, sem carregar a cópia inteira na memória (T-10, parte C1).
//
// Formato do arquivo cifrado (versão 1):
//   "PRIMECOPIA" (10 bytes) | versão (1) | log2 N do scrypt (1) | r (1) | p (1) | sal (16) | nonce (12)
//   | conteúdo cifrado | etiqueta GCM (16)
// O cabeçalho inteiro entra como dado autenticado: mudar qualquer byte faz a abertura falhar.

import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, rmSync, statSync, writeSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { Unzip, UnzipInflate, Zip, ZipDeflate } from 'fflate'
import { ErroDaCopia, nomeSeguroNoPacote, SENHA_MINIMA } from './nucleo.mjs'

const MAGICO = Buffer.from('PRIMECOPIA', 'ascii')
export const VERSAO_FORMATO = 1
const TAM_CABECALHO = MAGICO.length + 4 + 16 + 12
const TAM_ETIQUETA = 16
const BLOCO = 1024 * 1024
/** Padrão: N = 2^17, r = 8, p = 1 (128 MB de memória, alguns décimos de segundo). Os testes usam N menor. */
export const SCRYPT_PADRAO = { logN: 17, r: 8, p: 1 }
/** Na leitura, só o que o programa grava (cabeçalho trocado não pode pedir memória demais ao computador). */
const LIMITES_SCRYPT = { logN: [14, 18], r: [8, 8], p: [1, 1] }

const ERRO_ABRIR = 'Não consegui abrir a cópia: a senha está errada ou o arquivo foi alterado.'

export function validarSenha(senha) {
  if (typeof senha !== 'string' || senha.length < SENHA_MINIMA)
    throw new ErroDaCopia(`A senha da cópia (COPIA_SENHA) precisa ter ${SENHA_MINIMA} caracteres ou mais.`)
}

function derivarChave(senha, sal, { logN, r, p }) {
  const N = 2 ** logN
  return scryptSync(senha.normalize('NFC'), sal, 32, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 })
}

/** Arquivos da pasta, em ordem, com caminho relativo usando "/". */
export function listarArquivos(pasta) {
  const saida = []
  const andar = (p) => {
    for (const item of readdirSync(p, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const c = join(p, item.name)
      if (item.isDirectory()) andar(c)
      else if (item.isFile()) saida.push(relative(pasta, c).split(sep).join('/'))
    }
  }
  andar(pasta)
  return saida
}

/** SHA-256 e tamanho de um arquivo, lido em blocos. */
export function resumoDoArquivo(caminho) {
  const h = createHash('sha256')
  const fd = openSync(caminho, 'r')
  const buf = Buffer.allocUnsafe(BLOCO)
  let bytes = 0
  try {
    for (let n = readSync(fd, buf, 0, BLOCO, null); n > 0; n = readSync(fd, buf, 0, BLOCO, null)) {
      h.update(buf.subarray(0, n))
      bytes += n
    }
  } finally {
    closeSync(fd)
  }
  return { bytes, sha256: h.digest('hex') }
}

/**
 * Junta todos os arquivos de `pasta` e grava `destino` cifrado com a senha.
 * Devolve { bytes, sha256 (hex), md5 (base64) } do arquivo cifrado, para o envio e a conferência no R2.
 */
export function cifrarPasta(pasta, destino, senha, { scrypt = SCRYPT_PADRAO } = {}) {
  validarSenha(senha)
  const sal = randomBytes(16)
  const nonce = randomBytes(12)
  const cabecalho = Buffer.concat([MAGICO, Buffer.from([VERSAO_FORMATO, scrypt.logN, scrypt.r, scrypt.p]), sal, nonce])
  const cifra = createCipheriv('aes-256-gcm', derivarChave(senha, sal, scrypt), nonce)
  cifra.setAAD(cabecalho)
  const sha = createHash('sha256')
  const md5 = createHash('md5')
  const fd = openSync(destino, 'wx')
  let bytes = 0
  const gravar = (b) => {
    if (!b.length) return
    writeSync(fd, b)
    sha.update(b)
    md5.update(b)
    bytes += b.length
  }
  try {
    gravar(cabecalho)
    let erroZip = null
    const zip = new Zip((err, dados) => {
      if (err) erroZip = err
      else gravar(cifra.update(dados))
    })
    const buf = Buffer.allocUnsafe(BLOCO)
    for (const nome of listarArquivos(pasta)) {
      const entrada = new ZipDeflate(nome, { level: 6 })
      zip.add(entrada)
      const fdEntrada = openSync(join(pasta, nome), 'r')
      try {
        for (let n = readSync(fdEntrada, buf, 0, BLOCO, null); n > 0; n = readSync(fdEntrada, buf, 0, BLOCO, null))
          entrada.push(Uint8Array.from(buf.subarray(0, n)), false)
      } finally {
        closeSync(fdEntrada)
      }
      entrada.push(new Uint8Array(0), true)
      if (erroZip) throw erroZip
    }
    zip.end()
    if (erroZip) throw erroZip
    gravar(cifra.final())
    gravar(cifra.getAuthTag())
  } finally {
    closeSync(fd)
  }
  return { bytes, sha256: sha.digest('hex'), md5: md5.digest('base64') }
}

/** Lê e valida o cabeçalho. Recusa arquivo que não é da Prime e versão de formato desconhecida. */
export function lerCabecalho(buf) {
  if (buf.length < TAM_CABECALHO || !buf.subarray(0, MAGICO.length).equals(MAGICO))
    throw new ErroDaCopia('Este arquivo não é uma cópia de segurança da Prime.')
  const versao = buf[MAGICO.length]
  if (versao !== VERSAO_FORMATO)
    throw new ErroDaCopia(`Formato de cópia desconhecido (versão ${versao}). Atualize o programa antes de abrir.`)
  const [logN, r, p] = [buf[MAGICO.length + 1], buf[MAGICO.length + 2], buf[MAGICO.length + 3]]
  const fora = (v, [min, max]) => v < min || v > max
  if (fora(logN, LIMITES_SCRYPT.logN) || fora(r, LIMITES_SCRYPT.r) || fora(p, LIMITES_SCRYPT.p))
    throw new ErroDaCopia(ERRO_ABRIR)
  const ini = MAGICO.length + 4
  return {
    cabecalho: buf.subarray(0, TAM_CABECALHO),
    scrypt: { logN, r, p },
    sal: buf.subarray(ini, ini + 16),
    nonce: buf.subarray(ini + 16, ini + 28),
  }
}

/**
 * Decifra `arquivo` e extrai o conteúdo em `pasta` (que não pode existir). Se a senha estiver errada, o
 * arquivo tiver sido alterado ou qualquer etapa falhar, apaga o que extraiu e lança ErroDaCopia.
 * Só nomes conhecidos do pacote são aceitos (nada de caminho absoluto ou "..").
 */
export function decifrarParaPasta(arquivo, pasta, senha) {
  validarSenha(senha)
  mkdirSync(pasta, { recursive: false })
  let fd = null
  const abertos = new Set()
  try {
    fd = openSync(arquivo, 'r')
    const total = fstatSync(fd).size
    const inicio = Buffer.alloc(TAM_CABECALHO)
    readSync(fd, inicio, 0, TAM_CABECALHO, 0)
    const { cabecalho, scrypt, sal, nonce } = lerCabecalho(inicio)
    if (total < TAM_CABECALHO + TAM_ETIQUETA) throw new ErroDaCopia(ERRO_ABRIR)
    const etiqueta = Buffer.alloc(TAM_ETIQUETA)
    readSync(fd, etiqueta, 0, TAM_ETIQUETA, total - TAM_ETIQUETA)
    const chave = derivarChave(senha, sal, scrypt)
    const novaDecifra = () => {
      const d = createDecipheriv('aes-256-gcm', chave, nonce)
      d.setAAD(cabecalho)
      d.setAuthTag(etiqueta)
      return d
    }
    const buf = Buffer.allocUnsafe(BLOCO)
    const fim = total - TAM_ETIQUETA
    /** Lê o conteúdo cifrado em blocos e entrega cada pedaço decifrado. */
    const percorrer = (decifra, aoDecifrar) => {
      for (let pos = TAM_CABECALHO; pos < fim; ) {
        const n = readSync(fd, buf, 0, Math.min(BLOCO, fim - pos), pos)
        if (n <= 0) throw new ErroDaCopia(ERRO_ABRIR)
        pos += n
        const claro = decifra.update(buf.subarray(0, n))
        if (claro.length) aoDecifrar(claro)
      }
      decifra.final() // confere a etiqueta: senha errada ou arquivo alterado falham aqui
    }
    // 1ª passada: só confere a etiqueta, sem gravar nada no disco (arquivo alterado nunca chega a ser extraído).
    percorrer(novaDecifra(), () => {})
    // 2ª passada: extrai.
    const vistos = new Set()
    const unzip = new Unzip((entrada) => {
      if (!nomeSeguroNoPacote(entrada.name) || vistos.has(entrada.name)) throw new ErroDaCopia(ERRO_ABRIR)
      vistos.add(entrada.name)
      const destino = join(pasta, ...entrada.name.split('/'))
      mkdirSync(dirname(destino), { recursive: true })
      const fdSaida = openSync(destino, 'wx')
      abertos.add(fdSaida)
      entrada.ondata = (err, dados, final) => {
        if (err) throw err
        if (dados.length) writeSync(fdSaida, dados)
        if (final) {
          closeSync(fdSaida)
          abertos.delete(fdSaida)
        }
      }
      entrada.start()
    })
    unzip.register(UnzipInflate)
    percorrer(novaDecifra(), (claro) => unzip.push(claro, false))
    unzip.push(new Uint8Array(0), true)
    if (abertos.size) throw new ErroDaCopia(ERRO_ABRIR)
  } catch (e) {
    for (const f of abertos) closeSync(f)
    abertos.clear()
    if (fd !== null) closeSync(fd)
    rmSync(pasta, { recursive: true, force: true, maxRetries: 3 })
    if (e instanceof ErroDaCopia) throw e
    throw new ErroDaCopia(ERRO_ABRIR)
  }
  closeSync(fd)
}

/** Tamanho total dos arquivos de uma pasta. */
export function tamanhoDaPasta(pasta) {
  return listarArquivos(pasta).reduce((s, n) => s + statSync(join(pasta, n)).size, 0)
}
