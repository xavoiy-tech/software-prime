// Configuração da cópia (T-10, C1, R11): falta → diz o nome, nunca o valor; origem e destino conferidos.
import { describe, expect, it } from 'vitest'
import { lerConfiguracao, segredosConhecidos } from './config.mjs'
import { segredosDeTeste } from './falsos.mjs'
import { REF_HOMOLOGACAO, REF_PRODUCAO } from './nucleo.mjs'

const erroDe = (fn) => {
  try {
    fn()
  } catch (e) {
    return e.message
  }
  throw new Error('deveria falhar')
}
const semValores = (texto, env) => {
  for (const v of Object.values(env)) if (v.length >= 4 && v !== 'prime-copias') expect(texto).not.toContain(v)
}

describe('lerConfiguracao', () => {
  it('faltando configuração do R2, diz quais nomes faltam, sem mostrar valores', () => {
    const { env } = segredosDeTeste()
    const incompleto = { ...env, R2_CHAVE_SECRETA: '', R2_CONTA: undefined }
    const msg = erroDe(() => lerConfiguracao({ comando: 'status', env: incompleto }))
    expect(msg).toMatch(/Falta configurar no \.env\.local: R2_CONTA, R2_CHAVE_SECRETA/)
    semValores(msg, env)
  })

  it('status e lista só precisam do R2 (não pedem senha nem banco)', () => {
    const { env } = segredosDeTeste()
    const so = {
      R2_CONTA: env.R2_CONTA,
      R2_CHAVE_ID: env.R2_CHAVE_ID,
      R2_CHAVE_SECRETA: env.R2_CHAVE_SECRETA,
      R2_PASTA: 'x-y',
    }
    expect(lerConfiguracao({ comando: 'status', env: so }).r2.pasta).toBe('x-y')
    expect(lerConfiguracao({ comando: 'lista', env: so }).senha).toBeUndefined()
  })

  it('fazer exige banco, senha e chave de serviço; confere que o banco é da produção', () => {
    const { env } = segredosDeTeste()
    const c = lerConfiguracao({ comando: 'fazer', env })
    expect(c.banco.ref).toBe(REF_PRODUCAO)
    expect(c.storage.url).toBe(`https://${REF_PRODUCAO}.supabase.co`)
    const msg = erroDe(() =>
      lerConfiguracao({ comando: 'fazer', env: { ...env, COPIA_SENHA: '', COPIA_BANCO_URL: '' } }),
    )
    expect(msg).toMatch(/COPIA_BANCO_URL/)
    expect(msg).toMatch(/COPIA_SENHA/)
    const errado = env.COPIA_DESTINO_BANCO_URL
    const msg2 = erroDe(() => lerConfiguracao({ comando: 'fazer', env: { ...env, COPIA_BANCO_URL: errado } }))
    expect(msg2).toMatch(/RECUSADO: o endereço em COPIA_BANCO_URL não é do projeto de produção/)
    semValores(msg2, env)
  })

  it('origem homologação lê o banco só do .env.homologacao e confere que é a homologação', () => {
    const { env, envHomologacao } = segredosDeTeste()
    const c = lerConfiguracao({ comando: 'fazer', origem: 'homologacao', env, envHomologacao })
    expect(c.banco.ref).toBe(REF_HOMOLOGACAO)
    expect(c.storage.chave).toBe(envHomologacao.SUPABASE_SERVICE_ROLE_KEY)
    // o endereço da produção no .env.homologacao é recusado (não rotula dado real como teste)
    const msg = erroDe(() =>
      lerConfiguracao({
        comando: 'fazer',
        origem: 'homologacao',
        env,
        envHomologacao: { ...envHomologacao, COPIA_BANCO_URL: env.COPIA_BANCO_URL },
      }),
    )
    expect(msg).toMatch(/RECUSADO/)
    semValores(msg, env)
    expect(
      erroDe(() => lerConfiguracao({ comando: 'fazer', origem: 'homologacao', env, envHomologacao: null })),
    ).toMatch(/\.env\.homologacao/)
    expect(
      erroDe(() =>
        lerConfiguracao({ comando: 'fazer', origem: 'homologacao', env, envHomologacao: { COPIA_BANCO_URL: '' } }),
      ),
    ).toMatch(/no \.env\.homologacao: COPIA_BANCO_URL, SUPABASE_SERVICE_ROLE_KEY/)
  })

  it('senha curta, conta e pasta em formato errado são recusadas sem mostrar o valor', () => {
    const { env } = segredosDeTeste()
    const curta = erroDe(() => lerConfiguracao({ comando: 'conferir', env: { ...env, COPIA_SENHA: 'abc12345' } }))
    expect(curta).toMatch(/16 caracteres/)
    expect(curta).not.toContain('abc12345')
    const conta = erroDe(() => lerConfiguracao({ comando: 'status', env: { ...env, R2_CONTA: 'conta-errada-1234' } }))
    expect(conta).toMatch(/R2_CONTA/)
    expect(conta).not.toContain('conta-errada-1234')
    expect(erroDe(() => lerConfiguracao({ comando: 'status', env: { ...env, R2_PASTA: 'Pasta_Errada' } }))).toMatch(
      /R2_PASTA/,
    )
  })

  it('restaurar lê o destino do .env.local e não aceita origem estranha', () => {
    const { env } = segredosDeTeste()
    const c = lerConfiguracao({ comando: 'restaurar', env })
    expect(c.destino.ref).toBe('abcdefghijklmnopqrst')
    expect(c.destino.storage.chave).toBe(env.COPIA_DESTINO_CHAVE_SERVICO)
    expect(
      erroDe(() => lerConfiguracao({ comando: 'restaurar', env: { ...env, COPIA_DESTINO_BANCO_URL: '' } })),
    ).toMatch(/COPIA_DESTINO_BANCO_URL/)
    expect(erroDe(() => lerConfiguracao({ comando: 'status', origem: 'teste', env }))).toMatch(
      /producao ou homologacao/,
    )
  })

  it('a lista de segredos inclui senha, servidor e chaves (para limpar qualquer mensagem)', () => {
    const { env, senhaBanco, hostProd } = segredosDeTeste()
    const s = segredosConhecidos(env)
    for (const v of [senhaBanco, hostProd, env.R2_CHAVE_SECRETA, env.R2_CHAVE_ID, env.COPIA_SENHA, env.COPIA_BANCO_URL])
      expect(s).toContain(v)
  })
})
