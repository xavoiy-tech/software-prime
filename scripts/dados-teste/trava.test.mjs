// Testes da trava (T-107, T-187): a produção nunca passa; quem grava dado inventado só passa no banco descartável do
// CI; a homologação só para quem não grava. Sem rede. As chaves são montadas aqui, em tempo de teste.
import { describe, expect, it } from 'vitest'
import { REF_HOMOLOGACAO, REF_PRODUCAO, URL_DESCARTAVEL, URL_HOMOLOGACAO, validarAlvo } from './trava.mjs'

/** Destino homologação (abrir o sistema, suporte de acessos: não gravam dado inventado). */
const hml = (v, opcoes = {}) => validarAlvo(v, { destino: 'homologacao', ...opcoes })
const codificar = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
/** Chave no formato JWT, montada na hora (nenhum token fica escrito no arquivo). */
const jwt = (ref, role) => `${codificar({ alg: 'HS256', typ: 'JWT' })}.${codificar({ ref, role })}.assinatura-de-teste`
const chaveNova = (prefixo) => prefixo + 'x'.repeat(24)

const bom = () => ({
  VITE_SUPABASE_URL: URL_HOMOLOGACAO,
  VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
  SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'service_role'),
  VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
  DADOS_TESTE_SENHA: 'senha-de-teste-1',
})

const recusado = (v) => {
  const r = hml(v)
  expect(r.ok).toBe(false)
  return r.motivo
}

describe('validarAlvo no destino homologacao', () => {
  it('aceita a homologação com chaves JWT', () => {
    expect(hml(bom())).toEqual({ ok: true })
  })

  it('aceita as chaves novas (sb_publishable_ / sb_secret_) só se a URL for a da homologação', () => {
    const v = {
      ...bom(),
      VITE_SUPABASE_ANON_KEY: chaveNova('sb_publishable_'),
      SUPABASE_SERVICE_ROLE_KEY: chaveNova('sb_secret_'),
    }
    expect(hml(v)).toEqual({ ok: true })
    expect(hml({ ...v, VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co` }).ok).toBe(false)
  })

  it('recusa a URL da produção', () => {
    const motivo = recusado({ ...bom(), VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co` })
    expect(motivo).toMatch(/produção/)
  })

  it('recusa o ref de produção só dentro da chave de serviço (JWT)', () => {
    expect(recusado({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: jwt(REF_PRODUCAO, 'service_role') })).toMatch(/produção/)
  })

  it('recusa a URL de homologação com chave de produção (e o contrário)', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon') })).toMatch(/produção/)
    expect(recusado({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: jwt('outroprojetoqualquer', 'service_role') })).toMatch(
      /não é do projeto de homologação/,
    )
  })

  it('recusa o ref de produção escondido em qualquer variável, até as que não são chaves', () => {
    expect(recusado({ ...bom(), QUALQUER_COISA: `usuario@${REF_PRODUCAO}.exemplo` })).toMatch(/produção/)
    expect(recusado({ ...bom(), VITE_LOGIN_DOMAIN: REF_PRODUCAO.toUpperCase() })).toMatch(/produção/)
    expect(recusado({ ...bom(), DADOS_TESTE_SENHA: `senha-${REF_PRODUCAO}` })).toMatch(/produção/)
  })

  it('recusa host parecido: subdomínio extra, domínio de fora, porta e caminho', () => {
    const v = (url) => ({ ...bom(), VITE_SUPABASE_URL: url })
    for (const url of [
      `https://${REF_HOMOLOGACAO}.supabase.co.evil.com`,
      `https://x.${REF_HOMOLOGACAO}.supabase.co`,
      `https://${REF_HOMOLOGACAO}.supabase.co:8443`,
      `https://${REF_HOMOLOGACAO}.supabase.co/rest/v1`,
      `https://usuario@${REF_HOMOLOGACAO}.supabase.co`,
      `https://evil.com/${REF_HOMOLOGACAO}.supabase.co`,
      `https://${REF_HOMOLOGACAO}.supabase.com`,
      `https://${REF_HOMOLOGACAO.slice(1)}.supabase.co`,
    ]) {
      expect(hml(v(url)).ok, url).toBe(false)
    }
  })

  it('recusa http (sem https) e endereço que não é endereço', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_URL: `http://${REF_HOMOLOGACAO}.supabase.co` })).toMatch(/endereço/)
    expect(recusado({ ...bom(), VITE_SUPABASE_URL: 'isto não é um endereço' })).toMatch(/endereço/)
  })

  it('trata maiúsculas, espaços e barra final', () => {
    expect(hml({ ...bom(), VITE_SUPABASE_URL: `  HTTPS://${REF_HOMOLOGACAO.toUpperCase()}.SUPABASE.CO/  ` })).toEqual({
      ok: true,
    })
  })

  it('recusa valor ausente ou vazio', () => {
    for (const campo of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY']) {
      const sem = bom()
      delete sem[campo]
      expect(recusado(sem), campo).toMatch(new RegExp(campo))
      expect(recusado({ ...bom(), [campo]: '   ' }), campo).toMatch(new RegExp(campo))
    }
    expect(hml({}).ok).toBe(false)
    expect(hml(undefined).ok).toBe(false)
  })

  it('recusa chaves trocadas (a de serviço no lugar da pública) e formato desconhecido', () => {
    expect(recusado({ ...bom(), VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'service_role') })).toMatch(/trocadas/)
    expect(recusado({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'anon') })).toMatch(/trocadas/)
    expect(recusado({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: 'qualquer-texto' })).toMatch(/formato/)
  })

  it('recusa JWT sem o projeto dentro', () => {
    expect(recusado({ ...bom(), SUPABASE_SERVICE_ROLE_KEY: jwt(undefined, 'service_role') })).toMatch(/homologação/)
  })

  it('o ref de produção não é o de homologação', () => {
    expect(REF_PRODUCAO).not.toBe(REF_HOMOLOGACAO)
  })
})

describe('validarAlvo no destino descartavel (quem grava dado inventado, T-187)', () => {
  // Chaves do `supabase start`: JWT sem projeto dentro.
  const local = () => ({
    VITE_SUPABASE_URL: URL_DESCARTAVEL,
    VITE_SUPABASE_ANON_KEY: jwt(undefined, 'anon'),
    SUPABASE_SERVICE_ROLE_KEY: jwt(undefined, 'service_role'),
    VITE_LOGIN_DOMAIN: 'usuarios.prime.interno',
    DADOS_TESTE_SENHA: 'senha-de-teste-1',
  })
  const desc = (v, opcoes = {}) => validarAlvo(v, { ci: true, ...opcoes })

  it('é o destino padrão: aceita o banco local só no CI', () => {
    expect(validarAlvo(local(), { ci: true })).toEqual({ ok: true })
    expect(desc({ ...local(), VITE_SUPABASE_URL: `${URL_DESCARTAVEL}/` })).toEqual({ ok: true })
  })

  it('aceita as chaves novas do supabase start', () => {
    const v = {
      ...local(),
      VITE_SUPABASE_ANON_KEY: chaveNova('sb_publishable_'),
      SUPABASE_SERVICE_ROLE_KEY: chaveNova('sb_secret_'),
    }
    expect(desc(v)).toEqual({ ok: true })
  })

  it('recusa 127.0.0.1 fora do CI (sem CI=true)', () => {
    for (const ci of [false, undefined, 'true', 1]) {
      const r = validarAlvo(local(), { ci })
      expect(r.ok, String(ci)).toBe(false)
      expect(r.motivo).toMatch(/só roda no CI/)
    }
  })

  it('recusa a homologação, mesmo no CI e mesmo com valores completos', () => {
    const v = {
      VITE_SUPABASE_URL: URL_HOMOLOGACAO,
      VITE_SUPABASE_ANON_KEY: jwt(REF_HOMOLOGACAO, 'anon'),
      SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'service_role'),
    }
    expect(desc(v).motivo).toMatch(/homologação, que guarda dados reais/)
    expect(validarAlvo(v).ok).toBe(false)
    expect(desc({ ...local(), SUPABASE_SERVICE_ROLE_KEY: jwt(REF_HOMOLOGACAO, 'service_role') }).ok).toBe(false)
    expect(desc({ ...local(), QUALQUER: `x-${REF_HOMOLOGACAO}` }).ok).toBe(false)
  })

  it('recusa a produção sempre, em qualquer destino', () => {
    const prod = {
      VITE_SUPABASE_URL: `https://${REF_PRODUCAO}.supabase.co`,
      VITE_SUPABASE_ANON_KEY: jwt(REF_PRODUCAO, 'anon'),
      SUPABASE_SERVICE_ROLE_KEY: jwt(REF_PRODUCAO, 'service_role'),
    }
    for (const destino of ['descartavel', 'homologacao']) {
      for (const ci of [true, false]) {
        expect(validarAlvo(prod, { destino, ci }).motivo).toMatch(/produção/)
      }
    }
    expect(desc({ ...local(), SUPABASE_SERVICE_ROLE_KEY: jwt(REF_PRODUCAO, 'service_role') }).motivo).toMatch(
      /produção/,
    )
  })

  it('recusa endereço local parecido: https, outra porta, localhost, outro IP, caminho', () => {
    for (const url of [
      'https://127.0.0.1:54321',
      'http://127.0.0.1:54322',
      'http://127.0.0.1',
      'http://localhost:54321',
      'http://127.0.0.2:54321',
      'http://127.0.0.1:54321/rest/v1',
      'http://usuario@127.0.0.1:54321',
      'http://exemplo.com:54321',
    ]) {
      expect(desc({ ...local(), VITE_SUPABASE_URL: url }).ok, url).toBe(false)
    }
  })

  it('recusa chaves trocadas, formato desconhecido e valores faltando', () => {
    expect(desc({ ...local(), VITE_SUPABASE_ANON_KEY: jwt(undefined, 'service_role') }).motivo).toMatch(/trocadas/)
    expect(desc({ ...local(), SUPABASE_SERVICE_ROLE_KEY: 'qualquer-texto' }).motivo).toMatch(/formato/)
    const sem = local()
    delete sem.SUPABASE_SERVICE_ROLE_KEY
    expect(desc(sem).motivo).toMatch(/SUPABASE_SERVICE_ROLE_KEY/)
    expect(desc(sem, { servico: false })).toEqual({ ok: true })
  })

  it('recusa destino desconhecido', () => {
    expect(validarAlvo(local(), { destino: 'producao', ci: true }).ok).toBe(false)
  })
})
