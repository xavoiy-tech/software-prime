// Teste de permissões por perfil contra a HOMOLOGAÇÃO (T-04). Roda com `npm run teste:rls` e no job `rls` do CI.
// Nunca roda no `npm run verify` (precisa de rede e de senha): por isso a extensão `.rls.mjs`.
// Só mostra falhas, sem dado: tabela, perfil, operação, esperado, obtido e código de erro.
// Nenhuma escrita é gravada (resultado.mjs). No fim, a auditoria dos logins rls.* precisa estar igual ao começo.

import { beforeAll, describe, expect, it } from 'vitest'
import { conferirAmbiente } from './ambiente.mjs'
import { BUCKETS, FUNCOES, TABELAS } from './casos/index.mjs'
import { criarFabrica } from './clientes.mjs'
import { contarAuditoria, criarEstado, rodarBucket, rodarEdge, rodarFuncao, rodarTabela } from './motor.mjs'
import { COM_LOGIN, PESSOAS_RLS, usuarioDe } from './perfis.mjs'

const ambiente = conferirAmbiente(process.env)
const estado = criarEstado()
const clientes = {}
const tokens = {}
let fabrica = null
let usuariosAuth = []
let auditoriaAntes = null

const mensagemRede = (e) =>
  `A homologação não respondeu (${e}). O projeto pode estar pausado: abra o painel do Supabase (projeto "xavoiy-tech prime") e reative.`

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
          : `O login de teste ${usuarioDe(perfil)} não entrou (${e.erro}). Rode "npm run rls:preparar" (e confira o segredo HML_SENHA_TESTE_RLS).`,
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

describe('permissões por tabela (homologação)', () => {
  for (const caso of TABELAS) {
    it(caso.tabela, async () => {
      const problemas = await rodarTabela(caso, clientes, estado)
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
})

describe('permissões por função (homologação)', () => {
  for (const caso of FUNCOES) {
    it(caso.funcao, async () => {
      const problemas = await rodarFuncao(caso, clientes, estado)
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
})

describe('permissões por bucket do Storage (homologação)', () => {
  for (const caso of BUCKETS) {
    it(caso.bucket, async () => {
      const problemas = await rodarBucket(caso, clientes, estado)
      expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
    })
  }
})

describe('Edge Function logins (homologação)', () => {
  it('recusa quem não é da coordenação', async () => {
    const problemas = await rodarEdge({
      url: ambiente.valores.VITE_SUPABASE_URL,
      chave: ambiente.valores.VITE_SUPABASE_ANON_KEY,
      tokens,
    })
    expect(problemas, `\n${problemas.join('\n')}\n`).toEqual([])
  })
})

describe('nada foi gravado', () => {
  it('nenhuma escrita de teste foi gravada e a auditoria dos logins rls.* ficou igual', async () => {
    expect(estado.gravou, 'uma escrita de teste foi GRAVADA (veja os problemas acima)').toBe(false)
    const depois = await contarAuditoria(clientes.coordenacao, usuariosAuth)
    expect(depois.erro).toBeUndefined()
    expect(depois.total, `linhas de auditoria dos logins rls.*: eram ${auditoriaAntes}, agora ${depois.total}`).toBe(
      auditoriaAntes,
    )
  })
})
