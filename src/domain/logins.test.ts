import { describe, expect, it } from 'vitest'
import {
  type AlvoDesativacao,
  acoesDeAdmin,
  ehPerfilLogin,
  MSG_EMAIL_INVALIDO,
  MSG_EMAIL_VAZIO,
  MSG_JA_DESATIVADO,
  MSG_PROPRIO_LOGIN,
  MSG_SEM_LOGIN,
  MSG_SENHA_ATUAL_VAZIA,
  MSG_SENHA_IGUAL,
  MSG_SO_ADMIN_DESATIVA,
  MSG_SO_ADMIN_REATIVA,
  MSG_SO_ADMIN_REDEFINE,
  MSG_ULTIMA_COORDENACAO_LOGIN,
  mascararEmail,
  normalizarEmail,
  normalizarUsuario,
  type PessoaComMarca,
  perfilInicial,
  perfilSugerido,
  podeDesativarLogin,
  podeMexerNoAcesso,
  situacaoLogin,
  sugerirUsuario,
  textoSenhaTrocada,
  validarEmail,
  validarSenha,
  validarTrocaDaPropriaSenha,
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
    expect(validarUsuario('a')).toMatch(/2 letras ou números/)
    expect(validarUsuario('a'.repeat(31))).toBe(`No máximo 30 caracteres. Sugestão: ${'a'.repeat(30)}`)
    expect(validarUsuario('ana@prime')).toMatch(/^Só letras, números.*Sugestão: anaprime$/)
    expect(validarUsuario('.ana')).toMatch(/Sugestão: ana$/)
    expect(validarUsuario('-ana')).toMatch(/Sugestão: ana$/)
    expect(validarUsuario('_ana')).not.toBeNull()
    expect(validarUsuario('ana!')).not.toBeNull()
  })

  it('com espaço, a mensagem já traz o usuário corrigido', () => {
    expect(validarUsuario('Chiquinha Madruga')).toBe('Sem espaço. Use ponto no lugar: chiquinha.madruga')
    expect(validarUsuario('ana paula')).toBe('Sem espaço. Use ponto no lugar: ana.paula')
    expect(validarUsuario('João  da Silva')).toBe('Sem espaço. Use ponto no lugar: joao.da.silva')
  })
})

describe('sugerirUsuario', () => {
  it('nome em minúsculas, sem acento, partes separadas por ponto', () => {
    expect(sugerirUsuario('Bruno Exemplo')).toBe('bruno.exemplo')
    expect(sugerirUsuario('  Chiquinha   Madruga ')).toBe('chiquinha.madruga')
    expect(sugerirUsuario('José Conceição')).toBe('jose.conceicao')
    expect(sugerirUsuario('Júnia')).toBe('junia')
  })

  it('tira o que o usuário não aceita e não deixa ponto sobrando', () => {
    expect(sugerirUsuario("Ana D'Ávila")).toBe('ana.davila')
    expect(sugerirUsuario('Ana - Paula')).toBe('ana.paula')
    expect(sugerirUsuario('ana..paula.')).toBe('ana.paula')
    expect(sugerirUsuario('.ana')).toBe('ana')
    expect(sugerirUsuario('!!!')).toBe('')
    expect(sugerirUsuario('')).toBe('')
  })

  it('nome longo fica com o primeiro e o último nome, no máximo 30 caracteres', () => {
    expect(sugerirUsuario('Maria da Conceição Silva Santos')).toBe('maria.santos')
    expect(sugerirUsuario('a'.repeat(40))).toBe('a'.repeat(30))
  })

  it('a sugestão de um nome comum passa na validação', () => {
    for (const nome of ['Bruno Exemplo', 'Chiquinha Madruga', 'Maria da Conceição Silva Santos', 'Júnia'])
      expect(validarUsuario(sugerirUsuario(nome))).toBeNull()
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

describe('validarTrocaDaPropriaSenha (T-152 C4)', () => {
  it('aceita senha atual preenchida e nova válida e diferente', () => {
    expect(validarTrocaDaPropriaSenha('antiga123', 'nova-senha-1')).toBeNull()
  })

  it('pede a senha atual', () => {
    expect(validarTrocaDaPropriaSenha('', 'nova-senha-1')).toEqual({ atual: MSG_SENHA_ATUAL_VAZIA, nova: null })
  })

  it('a nova segue o mínimo de 8 caracteres e não pode ser só espaços', () => {
    expect(validarTrocaDaPropriaSenha('antiga123', '1234567')?.nova).toBe(validarSenha('1234567'))
    expect(validarTrocaDaPropriaSenha('antiga123', '        ')?.nova).toBe('Informe a senha.')
    expect(validarTrocaDaPropriaSenha('antiga123', '')?.nova).toBe('Informe a senha.')
  })

  it('a nova não pode repetir a atual', () => {
    expect(validarTrocaDaPropriaSenha('mesma-senha', 'mesma-senha')).toEqual({ atual: null, nova: MSG_SENHA_IGUAL })
  })

  it('mostra os dois erros juntos', () => {
    expect(validarTrocaDaPropriaSenha('', 'curta')).toEqual({
      atual: MSG_SENHA_ATUAL_VAZIA,
      nova: validarSenha('curta'),
    })
  })
})

describe('textoSenhaTrocada (T-152 C2)', () => {
  it('data de São Paulo e o nome de quem trocou', () => {
    expect(textoSenhaTrocada('2026-12-16T17:30:00Z', 'Fernanda')).toBe('Senha trocada em 16/12/2026 por Fernanda')
  })

  it('troca às 23h30 de Brasília não vira o dia seguinte', () => {
    expect(textoSenhaTrocada('2026-12-17T02:30:00Z', 'Fernanda')).toBe('Senha trocada em 16/12/2026 por Fernanda')
  })

  it('sem troca, nada', () => {
    expect(textoSenhaTrocada(null, 'Fernanda')).toBe('')
    expect(textoSenhaTrocada(undefined, null)).toBe('')
    expect(textoSenhaTrocada('data inválida', 'Fernanda')).toBe('')
  })

  it('sem o nome de quem trocou, só a data', () => {
    expect(textoSenhaTrocada('2026-12-16T17:30:00Z', null)).toBe('Senha trocada em 16/12/2026')
    expect(textoSenhaTrocada('2026-12-16T17:30:00Z', '  ')).toBe('Senha trocada em 16/12/2026')
  })

  it('autor desativado continua com o nome (o nome vem do cadastro, que não se apaga)', () => {
    expect(textoSenhaTrocada('2026-12-16T17:30:00Z', 'Ana Antiga')).toBe('Senha trocada em 16/12/2026 por Ana Antiga')
  })
})

describe('e-mail de recuperação (T-182)', () => {
  it('normalizarEmail: minúsculas e sem espaços nas pontas', () => {
    expect(normalizarEmail('  Ana.Souza@Gmail.COM ')).toBe('ana.souza@gmail.com')
  })

  it('validarEmail: vazio pede o e-mail; formato errado pede conferência', () => {
    expect(validarEmail('')).toBe(MSG_EMAIL_VAZIO)
    expect(validarEmail('   ')).toBe(MSG_EMAIL_VAZIO)
    expect(validarEmail('ana.gmail.com')).toBe(MSG_EMAIL_INVALIDO) // sem @
    expect(validarEmail('ana@x@gmail.com')).toBe(MSG_EMAIL_INVALIDO) // dois @
    expect(validarEmail('ana@gmail')).toBe(MSG_EMAIL_INVALIDO) // domínio sem ponto
    expect(validarEmail('ana souza@gmail.com')).toBe(MSG_EMAIL_INVALIDO) // espaço no meio
    expect(validarEmail(' Ana@Gmail.com ')).toBeNull()
    expect(MSG_EMAIL_INVALIDO).toBe('Confira o e-mail.')
  })

  it('mascararEmail: primeira letra, *** e o domínio', () => {
    expect(mascararEmail('ana.souza@gmail.com')).toBe('a***@gmail.com')
    expect(mascararEmail('a@prime.com.br')).toBe('a***@prime.com.br') // nome de 1 letra
    expect(mascararEmail('Ana@Gmail.com')).toBe('a***@gmail.com')
    expect(mascararEmail('sem-arroba')).toBe('***')
    expect(mascararEmail('@gmail.com')).toBe('***')
  })
})

describe('acoesDeAdmin (T-182)', () => {
  const pessoa = (p: Partial<PessoaComMarca> = {}): PessoaComMarca => ({
    id: 'p1',
    tipo: 'INT',
    perfil: 'coordenacao',
    ativo: true,
    user_id: 'u1',
    login_desativado_em: null,
    admin: false,
    ...p,
  })
  const admin = { id: 'eu', admin: true }

  it('quem não é admin não vê nenhum botão', () => {
    const nada = { tornarAdmin: false, tirarAdmin: false, mudarEmail: false }
    expect(acoesDeAdmin({ id: 'eu', admin: false }, pessoa())).toEqual(nada)
    expect(acoesDeAdmin({ id: 'eu' }, pessoa({ admin: true }))).toEqual(nada)
  })

  it('coordenação ativa sem a marca: tornar admin e mudar o e-mail', () => {
    expect(acoesDeAdmin(admin, pessoa())).toEqual({ tornarAdmin: true, tirarAdmin: false, mudarEmail: true })
  })

  it('outro admin: tirar a marca e mudar o e-mail', () => {
    expect(acoesDeAdmin(admin, pessoa({ admin: true }))).toEqual({
      tornarAdmin: false,
      tirarAdmin: true,
      mudarEmail: true,
    })
  })

  it('a própria linha: nem tirar a marca nem mudar o e-mail (o próprio muda no menu)', () => {
    expect(acoesDeAdmin(admin, pessoa({ id: 'eu', admin: true }))).toEqual({
      tornarAdmin: false,
      tirarAdmin: false,
      mudarEmail: false,
    })
  })

  it('outros perfis: só mudar o e-mail', () => {
    for (const perfil of ['comercial', 'financeiro', 'executor'] as const) {
      expect(acoesDeAdmin(admin, pessoa({ perfil }))).toEqual({
        tornarAdmin: false,
        tirarAdmin: false,
        mudarEmail: true,
      })
    }
  })

  it('acesso desativado: sem marca; o e-mail continua podendo mudar', () => {
    const desativada = pessoa({ login_desativado_em: '2026-12-01T00:00:00Z', admin: true })
    expect(acoesDeAdmin(admin, desativada)).toEqual({ tornarAdmin: false, tirarAdmin: false, mudarEmail: true })
  })

  it('sem login: nenhum botão de admin', () => {
    expect(acoesDeAdmin(admin, pessoa({ user_id: null }))).toEqual({
      tornarAdmin: false,
      tirarAdmin: false,
      mudarEmail: false,
    })
  })

  it('pessoa inativa na Equipe ou executor externo: nada de marca', () => {
    expect(acoesDeAdmin(admin, pessoa({ ativo: false })).tornarAdmin).toBe(false)
    expect(acoesDeAdmin(admin, pessoa({ tipo: 'EXT', perfil: null }))).toEqual({
      tornarAdmin: false,
      tirarAdmin: false,
      mudarEmail: false,
    })
  })
})

describe('podeMexerNoAcesso (T-182, revisão do PR #235)', () => {
  it('na linha de um admin, só outro admin redefine a senha, desativa ou reativa', () => {
    expect(podeMexerNoAcesso({ admin: true }, { admin: true })).toBe(true)
    expect(podeMexerNoAcesso({ admin: false }, { admin: true })).toBe(false)
    expect(podeMexerNoAcesso({}, { admin: true })).toBe(false)
  })

  it('na linha de quem não é admin, qualquer coordenação', () => {
    expect(podeMexerNoAcesso({ admin: false }, { admin: false })).toBe(true)
    expect(podeMexerNoAcesso({ admin: true }, { admin: false })).toBe(true)
  })

  it('mensagens do servidor no mesmo padrão', () => {
    expect(MSG_SO_ADMIN_DESATIVA).toBe('Só um admin desativa o acesso de outro admin.')
    expect(MSG_SO_ADMIN_REATIVA).toBe('Só um admin reativa o acesso de outro admin.')
    expect(MSG_SO_ADMIN_REDEFINE).toBe('Só um admin redefine a senha de outro admin.')
  })
})
