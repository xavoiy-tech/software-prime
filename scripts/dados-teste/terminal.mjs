// Perguntas no terminal dos dados de teste (T-107).

import { exit, stdin, stdout } from 'node:process'
import { createInterface } from 'node:readline/promises'

export async function perguntar(texto) {
  const rl = createInterface({ input: stdin, output: stdout })
  const resposta = await rl.question(texto)
  rl.close()
  return resposta.trim()
}

/** Lê uma linha sem mostrar o que é digitado (mostra * no lugar). */
export async function perguntarOculto(pergunta) {
  if (!stdin.isTTY) return perguntar(pergunta)
  stdout.write(pergunta)
  stdin.setRawMode(true)
  stdin.resume()
  stdin.setEncoding('utf8')
  return new Promise((resolve) => {
    let valor = ''
    const aoDigitar = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          stdin.setRawMode(false)
          stdin.pause()
          stdin.off('data', aoDigitar)
          stdout.write('\n')
          resolve(valor)
          return
        }
        if (c === '\u0003') {
          stdout.write('\n')
          exit(130)
        }
        if (c === '\u007f' || c === '\b') {
          if (valor.length) {
            valor = valor.slice(0, -1)
            stdout.write('\b \b')
          }
          continue
        }
        valor += c
        stdout.write('*')
      }
    }
    stdin.on('data', aoDigitar)
  })
}
