// Fila única dos testes de homologação no CI (T-141).
//   node scripts/ci/fila.mjs entrar   espera a vez (um job de cada vez em todo o repositório) e só então devolve
//   node scripts/ci/fila.mjs sair     libera a vaga (roda sempre, mesmo se o teste falhar)
// Entra como o login de teste da coordenação (rls.coordenacao): chave pública + senha, nunca chave de serviço.
// A trava dos dados de teste roda antes de qualquer conexão: produção nunca. Não faz "Sair" do login (isso
// derrubaria as sessões dos testes que estão rodando); a sessão é só usada para chamar as duas funções.

import { fileURLToPath } from 'node:url'
import { conferirAmbiente } from '../rls/ambiente.mjs'
import { criarFabrica } from '../rls/clientes.mjs'
import { classificarErro, esperarVez, identificarExecucao } from './fila-logica.mjs'

const REFRESCAR_LOGIN_MS = 30 * 60_000

async function principal(comando) {
  if (comando !== 'entrar' && comando !== 'sair') {
    console.error('Uso: node scripts/ci/fila.mjs entrar|sair')
    return 2
  }
  const ambiente = conferirAmbiente(process.env)
  if (!ambiente.ok) {
    console.error(ambiente.motivo)
    return 1
  }
  let execucao
  try {
    execucao = identificarExecucao(process.env)
  } catch (e) {
    console.error(e.message)
    return 1
  }
  const fabrica = criarFabrica(ambiente.valores)
  let sessao = null
  let desde = 0

  /** Chama a função da fila; entra de novo só se ainda não há sessão, ela é velha ou o banco recusou o token. */
  async function chamar(funcao) {
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      if (!sessao || Date.now() - desde > REFRESCAR_LOGIN_MS || tentativa > 0) {
        const e = await fabrica.entrar('coordenacao')
        if (e.erro) return { erro: `o login de teste da coordenação não entrou (${e.erro})`, fatal: e.status === 400 }
        sessao = e.cliente
        desde = Date.now()
      }
      const { data, error } = await sessao.rpc(funcao, { p_execucao: execucao })
      if (!error) return { data }
      const jwt = error.code === 'PGRST301' || /jwt/i.test(error.message ?? '')
      if (!jwt) return classificarErro(error)
    }
    return { erro: 'o banco recusou a sessão do login de teste duas vezes', fatal: false }
  }

  if (comando === 'sair') {
    let ultimo = null
    for (let i = 0; i < 4; i++) {
      const r = await chamar('ci_fila_sair')
      if (!r.erro) {
        console.log(`Vaga liberada na fila dos testes da homologação (${execucao}).`)
        return 0
      }
      ultimo = r.erro
      await new Promise((pronto) => setTimeout(pronto, 3000))
    }
    // Sem falhar o job: a vaga expira sozinha em até 25 minutos.
    console.log(`::warning::Não consegui liberar a vaga na fila (${ultimo}). Ela expira sozinha em até 25 minutos.`)
    return 0
  }

  try {
    const { esperouMs } = await esperarVez({
      pedirVez: async () => {
        const r = await chamar('ci_fila_vez')
        return r.erro ? r : { frente: Number(r.data) }
      },
      dormir: (ms) => new Promise((pronto) => setTimeout(pronto, ms)),
      agora: () => Date.now(),
      aviso: (texto) => console.log(texto),
    })
    console.log(`Chegou a vez (${execucao}) depois de ${Math.round(esperouMs / 1000)} s de espera.`)
    return 0
  } catch (e) {
    console.error(`::error::${e.message}`)
    return 1
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  principal(process.argv[2]).then((codigo) => process.exit(codigo))
}
