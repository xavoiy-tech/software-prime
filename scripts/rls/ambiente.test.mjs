// Testes do ambiente do teste de permissões (T-04): só a homologação passa. Sem rede.
import { describe, expect, it } from 'vitest'
import { REF_HOMOLOGACAO, REF_PRODUCAO, URL_HOMOLOGACAO } from '../dados-teste/trava.mjs'
import { conferirAmbiente, SENHA_MINIMA } from './ambiente.mjs'

const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
/** Chave no formato JWT montada na hora (nenhum token fica escrito no arquivo). */
const jwt = (ref, role) => `${codificar({ alg: 'HS256', typ: 'JWT' })}.${codificar({ ref, role })}.assinatura-de-teste`

const bom = () => ({
  VITE_SUPABASE_URL: URL_HOMOLOGACAO,
  VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  RLS_SENHA_TESTE: 'x'.repeat(SENHA_MINIMA),
})

const recusado = (env) => {
  const r = conferirAmbiente(env)
  expect(r.ok).toBe(false)
  return r.motivo
}

describe('conferirAmbiente', () => {
  it('aceita a homologação', () => {
    const r = conferirAmbiente(bom())
    expect(r.ok).toBe(true)
    expect(r.valores.VITE_SUPABASE_URL).toBe(URL_HOMOLOGACAO)
  })

  it('recusa a URL da produção', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co` })).toMatch(/RECUSADO/)
  })

  it('recusa chave pública da produção', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon') })).toMatch(/produção/)
  })

  it('recusa a referência da produção escondida na senha', () => {
    expect(recusado({ ...bom(), RLS_SENHA_TESTE: `abc${REF_PRODUCAO}abcdefghij` })).toMatch(/RLS_SENHA_TESTE/)
  })

  it('recusa variável faltando, em português', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_URL: '' })).toMatch(/Falta VITE_SUPABASE_URL/)
    expect(recusado({ ...bom(), VITE_SUPABASE_ANON_KEY: undefined })).toMatch(/Falta VITE_SUPABASE_ANON_KEY/)
  })

  it('recusa sem a senha e diz qual segredo cadastrar', () => {
    const motivo = recusado({ ...bom(), RLS_SENHA_TESTE: '' })
    expect(motivo).toMatch(/HML_SENHA_TESTE_RLS/)
    expect(motivo).toMatch(/rls:preparar/)
  })

  it('recusa senha curta', () => {
    expect(recusado({ ...bom(), RLS_SENHA_TESTE: 'curta' })).toMatch(/menos de/)
  })

  it('não olha a chave de serviço: mesmo se estiver no ambiente, ela não vai para os valores', () => {
    const r = conferirAmbiente({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'service_role') })
    expect(r.ok).toBe(true)
    expect(Object.keys(r.valores)).not.toContain('SUPABASE_SERVICE_ROLE_KEY')
  })

  it('assume o domínio padrão de login quando não vem', () => {
    const { VITE_LOGIN_DOMAIN: _tira, ...semDominio } = bom()
    expect(conferirAmbiente(semDominio).valores.VITE_LOGIN_DOMAIN).toBe('usuarios.prime.interno')
  })
})
