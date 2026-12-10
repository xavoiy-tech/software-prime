// Fila única dos testes de homologação no CI (T-141).
//   node scripts/ci/fila.mjs entrar   espera a vez (um job de cada vez em todo o repositório) e só então devolve
//   node scripts/ci/fila.mjs sair     libera a vaga (roda sempre, mesmo se o teste falhar)
// Entra como o login de teste da coordenação (rls.coordenacao): chave pública + senha, nunca chave de serviço.
// A trava dos dados de teste roda antes de qualquer conexão: produção nunca. Não faz "Sair" do login (isso
// derrubaria as sessões dos testes que estão rodando); a sessão é só usada para chamar as duas funções.

import { fileURLToPath } from 'node:url'
import { conferirAmbiente } from '../rls/ambiente.mjs'
import { criarFabrica } from '../rls/clientes.mjs'
import { resumoDeLogins } from '../rls/sessoes.mjs'
import { classificarErro, esperarVez, identificarExecucao, interpretarFrente } from './fila-logica.mjs'

const REFRESCAR_LOGIN_MS = 30 * 60_000
const TENTATIVAS_SAIR = 4

const esperarMs = (ms) => new Promise((pronto) => setTimeout(pronto, ms))

/**
 * Roda um comando da fila. Tudo que toca o mundo de fora entra por `deps` (para testar sem rede):
 *   env, fabrica (criarFabrica), agora, dormir, log, erro. Devolve o código de saída.
 */
export async function principal(comando, deps = {}) {
  const {
    env = process.env,
    criar = criarFabrica,
    agora = () => Date.now(),
    dormir = esperarMs,
    log = (t) => console.log(t),
    erro = (t) => console.error(t),
    esperaOpcoes = {},
    pausaSairMs = 3000,
  } = deps

  if (comando !== 'entrar' && comando !== 'sair') {
    erro('Uso: node scripts/ci/fila.mjs entrar|sair')
    return 2
  }
  const ambiente = conferirAmbiente(env)
  if (!ambiente.ok) {
    erro(ambiente.motivo)
    return 1
  }
  let execucao
  try {
    execucao = identificarExecucao(env)
  } catch (e) {
    erro(e.message)
    return 1
  }
  const fabrica = criar(ambiente.valores)
  let sessao = null
  let desde = 0
  // T-144: no fim, encerra a(s) sessão(ões) que este comando abriu (só elas), para não acumular sessões na homologação.
  try {
    return await executar()
  } finally {
    try {
      const fim = await fabrica.encerrar?.()
      if (fim) {
        const porOrigem = fabrica.contador?.porOrigem() ?? {}
        log(`fila: ${resumoDeLogins({ porOrigem, encerradas: fim.encerradas, falhasAoEncerrar: fim.falhas })}`)
      }
    } catch {
      // encerrar é só limpeza: nunca muda o resultado da fila
    }
  }

  async function executar() {
    /** Chama a função da fila; entra de novo só se ainda não há sessão, ela é velha ou o banco recusou o token. */
    async function chamar(funcao) {
      for (let tentativa = 0; tentativa < 2; tentativa++) {
        if (!sessao || agora() - desde > REFRESCAR_LOGIN_MS || tentativa > 0) {
          const e = await fabrica.entrar('coordenacao')
          if (e.erro) return { erro: `o login de teste da coordenação não entrou (${e.erro})`, fatal: e.status === 400 }
          sessao = e.cliente
          desde = agora()
        }
        const { data, error } = await sessao.rpc(funcao, { p_execucao: execucao })
        if (!error) return { data }
        const jwt = error.code === 'PGRST301' || /jwt/i.test(error.message ?? '')
        if (!jwt) return classificarErro(error)
      }
      return { erro: 'o banco recusou a sessão do login de teste duas vezes', fatal: false }
    }

    if (comando === 'sair') {
      // Nunca falha o job nem esconde o motivo: qualquer exceção vira aviso com o texto, e a vaga expira sozinha.
      let ultimo = null
      for (let i = 0; i < TENTATIVAS_SAIR; i++) {
        try {
          const r = await chamar('ci_fila_sair')
          if (!r.erro) {
            log(`Vaga liberada na fila dos testes da homologação (${execucao}).`)
            return 0
          }
          ultimo = r.erro
        } catch (e) {
          ultimo = `exceção inesperada: ${e?.message ?? e}`
        }
        if (i < TENTATIVAS_SAIR - 1) await dormir(pausaSairMs)
      }
      log(`::warning::Não consegui liberar a vaga na fila (${ultimo}). Ela expira sozinha em até 25 minutos.`)
      return 0
    }

    try {
      const { esperouMs } = await esperarVez({
        pedirVez: async () => {
          const r = await chamar('ci_fila_vez')
          return r.erro ? r : interpretarFrente(r.data)
        },
        dormir,
        agora,
        aviso: (texto) => log(texto),
        ...esperaOpcoes,
      })
      log(`Chegou a vez (${execucao}) depois de ${Math.round(esperouMs / 1000)} s de espera.`)
      return 0
    } catch (e) {
      erro(`::error::${e?.message ?? e}`)
      return 1
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv[2])
    .catch((e) => {
      // Falha inesperada do próprio script: no "sair" nunca derruba o job; no "entrar" o job falha com o motivo.
      const texto = e?.message ?? String(e)
      if (process.argv[2] === 'sair') {
        console.log(`::warning::Não consegui liberar a vaga na fila (${texto}). Ela expira sozinha em até 25 minutos.`)
        return 0
      }
      console.error(`::error::falha inesperada na fila (${texto})`)
      return 1
    })
    .then((codigo) => process.exit(codigo))
}
