// Testes do ambiente do teste de permissões (T-04; T-187): só o banco descartável do CI passa. Sem rede.
import { describe, expect, it } from 'vitest'
import { REF_HOMOLOGACAO, REF_PRODUCAO, URL_DESCARTAVEL, URL_HOMOLOGACAO } from '../dados-teste/trava.mjs'
import { conferirAmbiente, SENHA_MINIMA } from './ambiente.mjs'

const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
/** Chave no formato JWT montada na hora (nenhum token fica escrito no arquivo). */
const jwt = (ref, role) => `${codificar({ alg: 'HS256', typ: 'JWT' })}.${codificar({ ref, role })}.assinatura-de-teste`

/** O ambiente do CI: banco descartável (chaves do supabase start, sem projeto dentro) e CI=true. */
const bom = () => ({
  CI: 'true',
  VITE_SUPABASE_URL: URL_DESCARTAVEL,
  VITE_SUPABASE_ANON_KEY: jwt(undefined, 'anon'),
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  RLS_SENHA_TESTE: 'x'.repeat(SENHA_MINIMA),
})

/** O .env.homologacao da máquina do desenvolvedor. */
const homologacao = () => ({
  VITE_SUPABASE_URL: URL_HOMOLOGACAO,
  VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  RLS_SENHA_TESTE: 'x'.repeat(SENHA_MINIMA),
})

const recusado = (env, opcoes) => {
  const r = conferirAmbiente(env, opcoes)
  expect(r.ok).toBe(false)
  return r.motivo
}

describe('conferirAmbiente', () => {
  it('aceita o banco descartável no CI', () => {
    const r = conferirAmbiente(bom())
    expect(r.ok).toBe(true)
    expect(r.valores.VITE_SUPABASE_URL).toBe(URL_DESCARTAVEL)
    expect(Object.keys(r.valores)).not.toContain('CI')
  })

  it('recusa o banco local fora do CI', () => {
    const { CI: _tira, ...semCi } = bom()
    expect(recusado(semCi)).toMatch(/só roda no CI/)
    expect(recusado({ ...bom(), CI: 'false' })).toMatch(/só roda no CI/)
  })

  it('recusa a homologação, dentro e fora do CI, antes de conectar', () => {
    expect(recusado(homologacao())).toMatch(/homologação, que guarda dados reais/)
    expect(recusado({ ...homologacao(), CI: 'true' })).toMatch(/Nenhuma conexão foi aberta/)
  })

  it('aceita a homologação só para quem não grava (destino explícito)', () => {
    const r = conferirAmbiente(homologacao(), { destino: 'homologacao' })
    expect(r.ok).toBe(true)
    expect(r.valores.VITE_SUPABASE_URL).toBe(URL_HOMOLOGACAO)
  })

  it('recusa a URL da produção em qualquer destino', () => {
    const prod = { ...bom(), VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co` }
    expect(recusado(prod)).toMatch(/RECUSADO/)
    expect(recusado(prod, { destino: 'homologacao' })).toMatch(/produção/)
  })

  it('recusa chave pública da produção', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon') })).toMatch(/produção/)
  })

  it('recusa a referência da produção ou da homologação escondida na senha', () => {
    expect(recusado({ ...bom(), RLS_SENHA_TESTE: `abc${REF_PRODUCAO}abcdefghij` })).toMatch(/RLS_SENHA_TESTE/)
    expect(recusado({ ...bom(), RLS_SENHA_TESTE: `abc${REF_HOMOLOGACAO}abcdefghij` })).toMatch(/RLS_SENHA_TESTE/)
  })

  it('recusa variável faltando, em português', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_URL: '' })).toMatch(/Falta VITE_SUPABASE_URL/)
    expect(recusado({ ...bom(), VITE_SUPABASE_ANON_KEY: undefined })).toMatch(/Falta VITE_SUPABASE_ANON_KEY/)
  })

  it('recusa sem a senha e diz quem a gera', () => {
    const motivo = recusado({ ...bom(), RLS_SENHA_TESTE: '' })
    expect(motivo).toMatch(/rls:preparar/)
    expect(motivo).toMatch(/banco descartável/)
  })

  it('recusa senha curta', () => {
    expect(recusado({ ...bom(), RLS_SENHA_TESTE: 'curta' })).toMatch(/menos de/)
  })

  it('não olha a chave de serviço: mesmo se estiver no ambiente, ela não vai para os valores', () => {
    const r = conferirAmbiente({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: jwt(undefined, 'service_role') })
    expect(r.ok).toBe(true)
    expect(Object.keys(r.valores)).not.toContain('SUPABASE_SERVICE_ROLE_KEY')
  })

  it('assume o domínio padrão de login quando não vem', () => {
    const { VITE_LOGIN_DOMAIN: _tira, ...semDominio } = bom()
    expect(conferirAmbiente(semDominio).valores.VITE_LOGIN_DOMAIN).toBe('usuarios.prime.interno')
  })
})
