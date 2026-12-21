// Teste de permissões por perfil contra o BANCO DESCARTÁVEL do CI (T-04; T-187). Roda com `npm run teste:rls` no job
// `banco` do CI, depois de scripts/ci/banco-descartavel.mjs montar o banco do zero.
// Nunca roda no `npm run verify` (precisa de rede e de senha): por isso a extensão `.rls.mjs`.
// Só mostra falhas, sem dado: tabela, perfil, operação, esperado, obtido e código de erro.
// Nenhuma escrita é gravada (resultado.mjs). No fim, a auditoria dos logins rls.* precisa ficar parada numa janela
// inteira dos casos (gravacao.mjs explica a repetição).

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { conferirAmbiente } from './ambiente.mjs'
import { BUCKETS, FUNCOES, TABELAS } from './casos/index.mjs'
import { criarFabrica } from './clientes.mjs'
import { conferirNadaGravado, ESPERA_MS, TENTATIVAS } from './gravacao.mjs'
import {
  contarAuditoria,
  criarEstado,
  rodarBucket,
  rodarEdge,
  rodarFuncao,
  rodarTabela,
  tabelasDaAuditoriaRecente,
} from './motor.mjs'
import { COM_LOGIN, PESSOAS_RLS, usuarioDe } from './perfis.mjs'
import { publicarResumo, resumoDeLogins } from './sessoes.mjs'

const ambiente = conferirAmbiente(process.env)
const estado = criarEstado()
const clientes = {}
const tokens = {}
let fabrica = null
let usuariosAuth = []
let auditoriaAntes = null

const mensagemRede = (e) =>
  `O banco descartável não respondeu (${e}). Confira no registro do CI se o passo "supabase start" terminou bem.`

beforeAll(async () => {
  if (!ambiente.ok) throw new Error(ambiente.motivo)
  fabrica = criarFabrica(ambiente.valores)
  clientes.anonimo = fabrica.anonimo()
  const entradas = await Promise.all(COM_LOGIN.map(async (perfil) => [perfil, await fabrica.entrar(perfil)]))
  for (const [perfil, e] of entradas) {
    if (e.erro) {
      const semResposta = e.status === undefined || e.status === 0 || e.status >= 500
      throw new Error(
        semResposta
          ? mensagemRede(e.erro)
          : `O login de teste ${usuarioDe(perfil)} não entrou (${e.erro}). Confira no registro do CI o passo do banco descartável (rls:preparar).`,
      )
    }
    clientes[perfil] = e.cliente
    tokens[perfil] = e.token
  }

  const { data, error } = await clientes.coordenacao.from('pessoas').select('user_id').like('id_legado', 'rls:%')
  if (error) throw new Error(`Não consegui ler as pessoas de teste (${error.code ?? 'sem código'}).`)
  usuariosAuth = data.map((p) => p.user_id).filter(Boolean)
  if (usuariosAuth.length !== PESSOAS_RLS.length) {
    throw new Error(
      `Esperava ${PESSOAS_RLS.length} pessoas de teste de permissão e achei ${usuariosAuth.length}. Rode "npm run rls:preparar".`,
    )
  }
  const antes = await contarAuditoria(clientes.coordenacao, usuariosAuth)
  if (antes.erro) throw new Error(antes.erro)
  auditoriaAntes = antes.total
}, 60000)

// T-144: fim da execução. Encerra as sessões que este teste abriu (só elas) e diz quantos logins fez.
afterAll(async () => {
  if (!fabrica) return
  const { encerradas, falhas } = await fabrica.encerrar()
  publicarResumo(
    `teste de permissões: ${resumoDeLogins({ porOrigem: fabrica.contador.porOrigem(), encerradas, falhasAoEncerrar: falhas })}`,
  )
}, 60000)

/**
 * A Edge Function confere se a sessão ainda existe, e um "Sair" de fora com o mesmo login encerra todas (T-114).
 * T-144: usa a sessão já aberta (um login por perfil por execução). Só se a chamada reclamar é que a coordenação
 * entra de novo, uma vez, e a chamada se repete: é o caso de alguém de fora ter encerrado as sessões.
 */
async function chamarEdge() {
  const chamar = () =>
    rodarEdge({ url: ambiente.valores.VITE_SUPABASE_URL, chave: ambiente.valores.VITE_SUPABASE_ANON_KEY, tokens })
  const problemas = await chamar()
  if (!problemas.length) return problemas
  const nova = await fabrica.entrar('coordenacao', 'renovacao')
  if (nova.erro) return [`Edge Function logins | a coordenação de teste não entrou de novo (${nova.erro})`]
  tokens.coordenacao = nova.token
  return chamar()
}

/** Todos os casos de novo. Devolve os problemas: caso que não rodou até o fim não prova que não grava. */
async function repetirCasos() {
  const problemas = []
  for (const caso of TABELAS) problemas.push(...(await rodarTabela(caso, clientes, estado)))
  for (const caso of FUNCOES) problemas.push(...(await rodarFuncao(caso, clientes, estado)))
  for (const caso of BUCKETS) problemas.push(...(await rodarBucket(caso, clientes, estado)))
  problemas.push(...(await chamarEdge()))
  return problemas
}

/** Repetição nunca passa em silêncio: diz quantas linhas apareceram e em quais tabelas (no CI, vira anotação). */
async function avisarRepeticao(linhasNovas) {
  const tabelas = await tabelasDaAuditoriaRecente(clientes.coordenacao, usuariosAuth, linhasNovas)
  const aviso = `teste de permissões: ${linhasNovas} linha(s) nova(s) de auditoria dos logins rls.* durante o teste (tabelas: ${tabelas}). Confira se outro processo usava esses logins ou se um caso gravou.`
  console.warn(aviso)
  if (process.env.GITHUB_ACTIONS) process.stdout.write(`::warning::${aviso}\n`)
}

describe('permissões por tabela', () => {
  for (const caso of TABELAS) {
    it(caso.tabela, async () => {
      const problemas = await rodarTabela(caso, clientes, estado)
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
})

describe('permissões por função', () => {
  for (const caso of FUNCOES) {
    it(caso.funcao, async () => {
      const problemas = await rodarFuncao(caso, clientes, estado)
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
})

describe('permissões por bucket do Storage', () => {
  for (const caso of BUCKETS) {
    it(caso.bucket, async () => {
      const problemas = await rodarBucket(caso, clientes, estado)
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
})

describe('Edge Function logins', () => {
  it('recusa quem não é da coordenação', async () => {
    const problemas = await chamarEdge()
    expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
  })
})

describe('nada foi gravado', () => {
  it(
    'nenhuma escrita de teste foi gravada e a auditoria dos logins rls.* ficou parada',
    async () => {
      const problema = await conferirNadaGravado({
        antes: auditoriaAntes,
        contar: () => contarAuditoria(clientes.coordenacao, usuariosAuth),
        repetir: repetirCasos,
        gravou: () => estado.gravou,
        avisar: avisarRepeticao,
        esperar: () => new Promise((pronto) => setTimeout(pronto, ESPERA_MS)),
      })
      expect(problema).toBeNull()
    },
    TENTATIVAS * 90000,
  )
})
