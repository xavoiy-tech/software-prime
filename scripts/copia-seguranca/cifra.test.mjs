// Cifra da cópia (T-10, C1): ida e volta, senha errada, senha curta, arquivo adulterado e formato desconhecido.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cifrarPasta, decifrarParaPasta, lerCabecalho, resumoDoArquivo } from './cifra.mjs'
import { pastaDeTeste } from './falsos.mjs'

const SCRYPT = { logN: 14, r: 8, p: 1 }
const senha = ['senha', 'de', 'teste', 'comprida'].join('-')
let base

const montarPasta = () => {
  const p = join(base, 'origem')
  mkdirSync(join(p, 'banco'), { recursive: true })
  mkdirSync(join(p, 'arquivos'), { recursive: true })
  writeFileSync(join(p, 'manifesto.json'), '{"ok":true}')
  writeFileSync(join(p, 'banco', 'dados.sql'), 'COPY "public"."x" ("a") FROM stdin;\n1\n\\.\n'.repeat(5000))
  writeFileSync(join(p, 'arquivos', '000001'), Buffer.from(Array.from({ length: 3_000_000 }, (_, i) => (i * 7) % 256)))
  writeFileSync(join(p, 'arquivos', '000002'), Buffer.alloc(0))
  return p
}

beforeEach(() => {
  base = pastaDeTeste()
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('cifra', () => {
  it('ida e volta: o conteúdo volta igual e o arquivo não tem nada legível', () => {
    const origem = montarPasta()
    const arquivo = join(base, 'copia.parcial')
    const info = cifrarPasta(origem, arquivo, senha, { scrypt: SCRYPT })
    expect(info).toMatchObject({ bytes: readFileSync(arquivo).length })
    expect(info.sha256).toBe(resumoDoArquivo(arquivo).sha256)
    expect(readFileSync(arquivo).includes(Buffer.from('COPY'))).toBe(false)
    expect(readFileSync(arquivo).includes(Buffer.from('manifesto'))).toBe(false)

    const destino = join(base, 'aberta')
    decifrarParaPasta(arquivo, destino, senha)
    for (const nome of ['manifesto.json', 'banco/dados.sql', 'arquivos/000001', 'arquivos/000002'])
      expect(readFileSync(join(destino, nome)).equals(readFileSync(join(origem, nome)))).toBe(true)
  })

  it('senha errada falha e não deixa nada extraído', () => {
    const arquivo = join(base, 'c')
    cifrarPasta(montarPasta(), arquivo, senha, { scrypt: SCRYPT })
    const destino = join(base, 'aberta')
    expect(() => decifrarParaPasta(arquivo, destino, `${senha}x`)).toThrow(
      /senha está errada ou o arquivo foi alterado/,
    )
    expect(existsSync(destino)).toBe(false)
  })

  it('senha curta é recusada nos dois sentidos', () => {
    expect(() => cifrarPasta(montarPasta(), join(base, 'c'), 'curta-demais', { scrypt: SCRYPT })).toThrow(
      /16 caracteres/,
    )
    expect(existsSync(join(base, 'c'))).toBe(false)
    expect(() => decifrarParaPasta(join(base, 'c'), join(base, 'd'), 'curta')).toThrow(/16 caracteres/)
  })

  it('um byte trocado (no conteúdo, no cabeçalho ou na etiqueta) faz a abertura falhar', () => {
    const arquivo = join(base, 'c')
    cifrarPasta(montarPasta(), arquivo, senha, { scrypt: SCRYPT })
    const original = readFileSync(arquivo)
    for (const pos of [20, 30, 100, Math.floor(original.length / 2), original.length - 1]) {
      const alterado = Buffer.from(original)
      alterado[pos] ^= 0x01
      writeFileSync(arquivo, alterado)
      const destino = join(base, `aberta-${pos}`)
      expect(() => decifrarParaPasta(arquivo, destino, senha)).toThrow()
      expect(existsSync(destino)).toBe(false)
    }
  })

  it('arquivo cortado falha', () => {
    const arquivo = join(base, 'c')
    cifrarPasta(montarPasta(), arquivo, senha, { scrypt: SCRYPT })
    writeFileSync(arquivo, readFileSync(arquivo).subarray(0, 1000))
    expect(() => decifrarParaPasta(arquivo, join(base, 'd'), senha)).toThrow(/senha está errada ou o arquivo/)
  })

  it('cabeçalho com versão desconhecida é recusado com mensagem própria', () => {
    const arquivo = join(base, 'c')
    cifrarPasta(montarPasta(), arquivo, senha, { scrypt: SCRYPT })
    const b = readFileSync(arquivo)
    b[10] = 9
    writeFileSync(arquivo, b)
    expect(() => decifrarParaPasta(arquivo, join(base, 'd'), senha)).toThrow(/versão 9/)
    expect(() => lerCabecalho(Buffer.from('não é uma cópia da Prime, só um texto qualquer'))).toThrow(/não é uma cópia/)
  })

  it('cabeçalho pedindo scrypt mais pesado que o programa grava é recusado antes de derivar a chave', () => {
    const arquivo = join(base, 'c')
    cifrarPasta(montarPasta(), arquivo, senha, { scrypt: SCRYPT })
    const original = readFileSync(arquivo)
    for (const [pos, valor] of [
      [11, 20], // N = 2^20
      [12, 16], // r = 16
      [13, 4], // p = 4
    ]) {
      const b = Buffer.from(original)
      b[pos] = valor
      writeFileSync(arquivo, b)
      expect(() => decifrarParaPasta(arquivo, join(base, `d${pos}`), senha)).toThrow(/senha está errada ou o arquivo/)
      expect(existsSync(join(base, `d${pos}`))).toBe(false)
    }
  })

  it('arquivo com nome fora do pacote é recusado na abertura (nada de caminho estranho)', () => {
    const p = join(base, 'estranha')
    mkdirSync(p)
    writeFileSync(join(p, 'outro.txt'), 'x')
    const arquivo = join(base, 'c')
    cifrarPasta(p, arquivo, senha, { scrypt: SCRYPT })
    expect(() => decifrarParaPasta(arquivo, join(base, 'd'), senha)).toThrow()
    expect(existsSync(join(base, 'd'))).toBe(false)
  })

  it('não sobrescreve um arquivo cifrado que já existe', () => {
    const arquivo = join(base, 'c')
    writeFileSync(arquivo, 'existente')
    expect(() => cifrarPasta(montarPasta(), arquivo, senha, { scrypt: SCRYPT })).toThrow()
    expect(readFileSync(arquivo, 'utf8')).toBe('existente')
  })
})
