// Ponto único de registro de falhas (T-10). O destino é trocável: no console do navegador por padrão (e nos testes) e,
// no sistema, o banco (src/lib/errosNoBanco.ts, ligado em main.tsx). Nunca lança erro: registrar uma falha não pode
// criar outra.
import {
  deveRegistrar,
  type EstadoDeEnvio,
  NADA_ENVIADO,
  type OrigemDoErro,
  podeEnviar,
  prepararRegistro,
  type RegistroDeErro,
} from '@/domain/erros'
import { verComoLigado } from './verComo'

/** Versão publicada, definida em vite.config.ts. */
declare const __VERSAO__: string

export type DestinoDeErros = (registro: RegistroDeErro) => unknown

const noConsole: DestinoDeErros = (registro) => console.error('Falha no sistema', registro)

let destino = noConsole
let estado: EstadoDeEnvio = NADA_ENVIADO
let registrando = false
/** O mesmo objeto de erro pode passar por mais de um caminho: conta uma vez. */
let vistos = new WeakSet<object>()

export function definirDestino(novo: DestinoDeErros): void {
  destino = novo
}

/** Para um erro traduzido de outro que já foi registrado. */
export function jaRegistrado(erro: object): void {
  vistos.add(erro)
}

export function registrarErro(erro: unknown, origem: OrigemDoErro): void {
  if (registrando) return
  registrando = true
  try {
    if (typeof erro === 'object' && erro !== null) {
      if (vistos.has(erro)) return
      vistos.add(erro)
    }
    // "Ver como" não grava nada (T-102): sem sessão de gravação não há o que registrar.
    if (verComoLigado() || globalThis.navigator?.onLine === false || !deveRegistrar(erro)) return
    const rota = globalThis.location?.pathname ?? ''
    const registro = prepararRegistro(erro, origem, rota, __VERSAO__)
    const resultado = podeEnviar(estado, `${registro.codigo}|${registro.mensagem}|${registro.rota}`, Date.now())
    estado = resultado.estado
    if (!resultado.enviar) return
    const envio = destino(registro)
    if (envio instanceof Promise) envio.catch(() => {})
  } catch {
    // Sem registro desta vez; nada a mostrar para quem está usando.
  } finally {
    registrando = false
  }
}

/** Só para os testes: volta ao começo. */
export function reiniciarRegistro(): void {
  destino = noConsole
  estado = NADA_ENVIADO
  vistos = new WeakSet()
}
