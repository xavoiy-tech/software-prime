import { describe, expect, it } from 'vitest'
import {
  type AlvoDesativacao,
  ehPerfilLogin,
  MSG_JA_DESATIVADO,
  MSG_PROPRIO_LOGIN,
  MSG_SEM_LOGIN,
  MSG_ULTIMA_COORDENACAO_LOGIN,
  normalizarUsuario,
  perfilInicial,
  perfilSugerido,
  podeDesativarLogin,
  situacaoLogin,
  validarSenha,
  validarUsuario,
} from './logins'

// Dados fictícios (nenhum dado real).

describe('normalizarUsuario', () => {
  it('tira espaços das pontas, acentos e maiúsculas', () => {
    expect(normalizarUsuario('  Fernanda ')).toBe('fernanda')
    expect(normalizarUsuario('Júnia')).toBe('junia')
    expect(normalizarUsuario('ANDRÉ')).toBe('andre')
    expect(normalizarUsuario('Conceição')).toBe('conceicao')
    expect(normalizarUsuario('')).toBe('')
  })
})

describe('validarUsuario', () => {
  it('aceita usuários válidos (já normalizados ou não)', () => {
    for (const u of ['leonardo', 'ana.paula', 'vitor2', 'jo', 'ana_paula', 'ana-paula', ' Júnia ', '2a'])
      expect(validarUsuario(u)).toBeNull()
    expect(validarUsuario('a'.repeat(30))).toBeNull()
  })

  it('recusa vazio, curto, longo, espaço, @ e início com ponto ou hífen', () => {
    expect(validarUsuario('')).toMatch(/Informe/)
    expect(validarUsuario('   ')).toMatch(/Informe/)
    expect(validarUsuario('a')).toMatch(/2 caracteres/)
    expect(validarUsuario('a'.repeat(31))).toMatch(/30 caracteres/)
    expect(validarUsuario('ana paula')).toMatch(/sem espaço/)
    expect(validarUsuario('ana@prime')).toMatch(/sem espaço nem @/)
    expect(validarUsuario('.ana')).not.toBeNull()
    expect(validarUsuario('-ana')).not.toBeNull()
    expect(validarUsuario('_ana')).not.toBeNull()
    expect(validarUsuario('ana!')).not.toBeNull()
  })
})

describe('validarSenha', () => {
  it('mínimo de 8 caracteres', () => {
    expect(validarSenha('1234567')).toMatch(/8 caracteres/)
    expect(validarSenha('12345678')).toBeNull()
  })

  it('recusa vazia e só espaços; aceita acentos e símbolos', () => {
    expect(validarSenha('')).toMatch(/Informe/)
    expect(validarSenha('        ')).toMatch(/Informe/)
    expect(validarSenha('ação#Çé!9')).toBeNull()
    expect(validarSenha('  com espaço  ')).toBeNull()
  })
})

describe('perfilSugerido', () => {
  it('as 11 funções do protótipo', () => {
    const esperado: Record<string, string> = {
      'Gerente de projetos': 'coordenacao',
      Coordenação: 'coordenacao',
      Comercial: 'comercial',
      Financeiro: 'financeiro',
      Preparador: 'executor',
      'Preparador/RH': 'executor',
      'Tradutor/Revisor': 'executor',
      'Tradutor juramentado': 'executor',
      'Tradutor externo': 'executor',
      'Tradutor de idiomas raros': 'executor',
      Intérprete: 'executor',
    }
    for (const [funcao, perfil] of Object.entries(esperado)) expect(perfilSugerido(funcao)).toBe(perfil)
  })

  it('sem acento, maiúsculas e espaços extras dão o mesmo resultado', () => {
    expect(perfilSugerido('  coordenacao ')).toBe('coordenacao')
    expect(perfilSugerido('GERENTE  DE PROJETOS')).toBe('coordenacao')
  })

  it('vazia ou desconhecida vira executor', () => {
    expect(perfilSugerido('')).toBe('executor')
    expect(perfilSugerido(null)).toBe('executor')
    expect(perfilSugerido(undefined)).toBe('executor')
    expect(perfilSugerido('Diretoria')).toBe('executor')
  })
})

describe('ehPerfilLogin', () => {
  it('só os quatro perfis', () => {
    for (const p of ['coordenacao', 'comercial', 'financeiro', 'executor']) expect(ehPerfilLogin(p)).toBe(true)
    for (const p of ['', 'admin', null, undefined, 1]) expect(ehPerfilLogin(p)).toBe(false)
  })
})

describe('perfilInicial', () => {
  it('usa o perfil já gravado na Equipe, mesmo diferente do sugerido pela função', () => {
    expect(perfilInicial('financeiro', 'Preparador')).toBe('financeiro')
    expect(perfilInicial('executor', 'Coordenação')).toBe('executor')
  })

  it('sem perfil gravado, sugere pela função', () => {
    expect(perfilInicial(null, 'Comercial')).toBe('comercial')
    expect(perfilInicial(null, null)).toBe('executor')
  })
})

describe('situacaoLogin', () => {
  const base = { tipo: 'INT' as const, perfil: 'comercial' as const, user_id: 'u1', login_desativado_em: null }

  it('sem login, ativo, desativado e externo', () => {
    expect(situacaoLogin({ ...base, user_id: null })).toBe('sem_login')
    expect(situacaoLogin({ ...base, user_id: null, perfil: null })).toBe('sem_login')
    expect(situacaoLogin(base)).toBe('ativo')
    expect(situacaoLogin({ ...base, login_desativado_em: '2026-12-06T10:00:00Z' })).toBe('desativado')
    expect(situacaoLogin({ ...base, tipo: 'EXT', user_id: null, perfil: null })).toBeNull()
  })

  it('login sem perfil gravado não é ativo (a pessoa não entra em nada)', () => {
    expect(situacaoLogin({ ...base, perfil: null })).toBe('sem_perfil')
    expect(situacaoLogin({ ...base, perfil: null, login_desativado_em: '2026-12-06T10:00:00Z' })).toBe('desativado')
  })
})

describe('podeDesativarLogin', () => {
  const alvo = (dados: Partial<AlvoDesativacao> = {}): AlvoDesativacao => ({
    id: 'p2',
    tipo: 'INT',
    perfil: 'comercial',
    ativo: true,
    user_id: 'u2',
    login_desativado_em: null,
    ...dados,
  })

  it('recusa o próprio login', () => {
    expect(
      podeDesativarLogin({ autorId: 'p2', alvo: alvo({ perfil: 'coordenacao' }), coordenacoesComLoginAtivo: 3 }),
    ).toBe(MSG_PROPRIO_LOGIN)
    expect(podeDesativarLogin({ autorId: 'p2', alvo: alvo(), coordenacoesComLoginAtivo: 3 })).toBe(MSG_PROPRIO_LOGIN)
  })

  it('recusa o último login ativo de coordenação e aceita quando há outra', () => {
    const coord = alvo({ perfil: 'coordenacao' })
    expect(podeDesativarLogin({ autorId: 'p1', alvo: coord, coordenacoesComLoginAtivo: 1 })).toBe(
      MSG_ULTIMA_COORDENACAO_LOGIN,
    )
    expect(podeDesativarLogin({ autorId: 'p1', alvo: coord, coordenacoesComLoginAtivo: 2 })).toBeNull()
  })

  it('login sem perfil gravado pode ser desativado', () => {
    expect(podeDesativarLogin({ autorId: 'p1', alvo: alvo({ perfil: null }), coordenacoesComLoginAtivo: 1 })).toBeNull()
  })

  it('aceita comercial, financeiro e executor', () => {
    for (const perfil of ['comercial', 'financeiro', 'executor'] as const)
      expect(podeDesativarLogin({ autorId: 'p1', alvo: alvo({ perfil }), coordenacoesComLoginAtivo: 1 })).toBeNull()
  })

  it('recusa acesso já desativado e pessoa sem login', () => {
    expect(
      podeDesativarLogin({
        autorId: 'p1',
        alvo: alvo({ login_desativado_em: '2026-12-06T10:00:00Z' }),
        coordenacoesComLoginAtivo: 2,
      }),
    ).toBe(MSG_JA_DESATIVADO)
    expect(podeDesativarLogin({ autorId: 'p1', alvo: alvo({ user_id: null }), coordenacoesComLoginAtivo: 2 })).toBe(
      MSG_SEM_LOGIN,
    )
    expect(podeDesativarLogin({ autorId: 'p1', alvo: alvo({ tipo: 'EXT' }), coordenacoesComLoginAtivo: 2 })).toBe(
      MSG_SEM_LOGIN,
    )
  })
})
