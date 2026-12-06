// Leitura do ambiente dos dados de teste: SÓ o arquivo .env.homologacao (T-107).
// Não olha process.env nem .env.local: uma variável esquecida no terminal nunca muda o alvo.

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const ARQUIVO_HOMOLOGACAO = join(RAIZ, '.env.homologacao')

/** Interpreta o texto de um arquivo .env. Função pura (testável sem tocar em arquivo). */
export function interpretarAmbiente(texto) {
  return parseEnv(texto)
}

/** Lê o arquivo .env.homologacao. Devolve { valores } ou { erro } em português simples. */
export function lerAmbiente(caminho = ARQUIVO_HOMOLOGACAO) {
  if (!existsSync(caminho)) {
    return {
      erro:
        'Não encontrei o arquivo .env.homologacao na pasta do projeto. Crie-o a partir do modelo .env.example ' +
        '(bloco "homologação") com o endereço e as chaves do projeto de homologação.',
    }
  }
  return { valores: interpretarAmbiente(readFileSync(caminho, 'utf8')) }
}
