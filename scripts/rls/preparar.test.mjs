// Testes do núcleo do `rls:preparar` (T-04) e do marcador `rls:` da T-107. Sem rede.
import { describe, expect, it } from 'vitest'
import { ehMarcadorDeTeste } from '../dados-teste/pessoas.mjs'
import { SENHA_MINIMA } from './ambiente.mjs'
import { COM_LOGIN, PESSOAS_RLS } from './perfis.mjs'
import {
  ALFABETO_SENHA,
  aplicarSenhaNoTexto,
  gerarSenha,
  linhaAvisoRls,
  linhaPessoaRls,
  PERFIS_COM_AVISO,
  senhaServe,
  TAMANHO_SENHA,
} from './preparar-nucleo.mjs'

describe('gerarSenha', () => {
  it('tem 24 caracteres, só do alfabeto seguro (sem aspas, $, # nem espaço)', () => {
    const s = gerarSenha()
    expect(s).toHaveLength(TAMANHO_SENHA)
    expect(TAMANHO_SENHA).toBeGreaterThanOrEqual(SENHA_MINIMA)
    for (const c of s) expect(ALFABETO_SENHA).toContain(c)
    expect(/["'$#\s\\]/.test(ALFABETO_SENHA)).toBe(false)
  })

  it('duas chamadas dão senhas diferentes', () => {
    expect(gerarSenha()).not.toBe(gerarSenha())
  })
})

describe('aplicarSenhaNoTexto', () => {
  it('acrescenta a linha no fim quando não existe e preserva o resto', () => {
    const r = aplicarSenhaNoTexto('A=1\nB=2\n', 'segredo123')
    expect(r.startsWith('A=1\nB=2\n')).toBe(true)
    expect(r).toMatch(/^RLS_SENHA_TESTE=segredo123$/m)
  })

  it('troca a linha que já existe, sem duplicar', () => {
    const r = aplicarSenhaNoTexto('A=1\nRLS_SENHA_TESTE=velha\nB=2\n', 'nova')
    expect(r.match(/RLS_SENHA_TESTE=/g)).toHaveLength(1)
    expect(r).toContain('RLS_SENHA_TESTE=nova')
    expect(r).not.toContain('velha')
    expect(r).toContain('B=2')
  })

  it('funciona em arquivo sem quebra de linha no fim e em arquivo vazio', () => {
    expect(aplicarSenhaNoTexto('A=1', 'x1')).toContain('A=1\n')
    expect(aplicarSenhaNoTexto('', 'x1')).toContain('RLS_SENHA_TESTE=x1')
  })
})

describe('senhaServe', () => {
  it('exige o tamanho mínimo', () => {
    expect(senhaServe(undefined)).toBe(false)
    expect(senhaServe('curta')).toBe(false)
    expect(senhaServe('x'.repeat(SENHA_MINIMA))).toBe(true)
  })
})

describe('pessoas de teste de permissão', () => {
  it('são cinco, com marcador rls:, nº 9901 a 9905, usuário rls.* e nome de aviso', () => {
    expect(PESSOAS_RLS).toHaveLength(5)
    expect(COM_LOGIN).toEqual(PESSOAS_RLS.map((p) => p.chave))
    PESSOAS_RLS.forEach((p, i) => {
      expect(p.idLegado).toBe(`rls:${p.chave}`)
      expect(p.num).toBe(String(9901 + i))
      expect(p.usuario).toBe(`rls.${p.chave}`)
      expect(p.nome).toMatch(/^Teste automático \(não mexer\)/)
    })
  })

  it('o desativado é uma pessoa de coordenação com ativo = false; os outros quatro ficam ativos', () => {
    const inativo = linhaPessoaRls('inativo', 'uuid-x')
    expect(inativo.perfil).toBe('coordenacao')
    expect(inativo.ativo).toBe(false)
    for (const perfil of ['coordenacao', 'comercial', 'financeiro', 'executor']) {
      const l = linhaPessoaRls(perfil, 'uuid-x')
      expect(l.ativo).toBe(true)
      expect(l.perfil).toBe(perfil)
      expect(l.user_id).toBe('uuid-x')
      expect(l.origem).toBe('sistema')
    }
  })

  it('perfil desconhecido é erro', () => {
    expect(() => linhaPessoaRls('chefe', 'x')).toThrow()
  })

  it('nenhum dado real: sem e-mail, telefone nem documento', () => {
    for (const p of PESSOAS_RLS) {
      const l = linhaPessoaRls(p.chave, 'x')
      expect(l.email).toBeUndefined()
      expect(l.telefone).toBeUndefined()
    }
  })
})

describe('linhaAvisoRls (T-61)', () => {
  it('um aviso por login ativo, sem valor, sem job e sem dado real', () => {
    expect(PERFIS_COM_AVISO).toEqual(['coordenacao', 'comercial', 'financeiro', 'executor'])
    for (const perfil of PERFIS_COM_AVISO) {
      const l = linhaAvisoRls(perfil, 'pessoa-x')
      expect(l.id_legado).toBe(`rls:aviso:${perfil}`)
      expect(l.pessoa_id).toBe('pessoa-x')
      expect(l.valor).toBeUndefined()
      expect(l.job_id).toBeUndefined()
      expect(l.lido_em).toBeTruthy()
    }
  })

  it('o login desativado e perfil desconhecido não têm aviso', () => {
    expect(() => linhaAvisoRls('inativo', 'x')).toThrow()
    expect(() => linhaAvisoRls('chefe', 'x')).toThrow()
  })
})

describe('ehMarcadorDeTeste (T-107 ajustada pela T-04)', () => {
  it('teste: e rls: não são pessoas reais; o resto é', () => {
    expect(ehMarcadorDeTeste('teste:eq-01')).toBe(true)
    expect(ehMarcadorDeTeste('rls:coordenacao')).toBe(true)
    expect(ehMarcadorDeTeste('p123')).toBe(false)
    expect(ehMarcadorDeTeste(null)).toBe(false)
    expect(ehMarcadorDeTeste(undefined)).toBe(false)
  })
})
