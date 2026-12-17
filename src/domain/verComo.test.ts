import { describe, expect, it } from 'vitest'
import {
  CODIGO_VER_COMO,
  ehBloqueioDoVerComo,
  FUNCOES_DE_GRAVACAO,
  FUNCOES_DE_LEITURA,
  type PessoaDoVerComo,
  pedidoPermitidoNoVerComo,
  pessoasParaVerComo,
  podeUsarVerComo,
} from './verComo'

const BASE = 'https://abc.supabase.co'
const pode = (metodo: string, caminho: string, base = BASE) =>
  pedidoPermitidoNoVerComo({
    metodo,
    url: caminho.startsWith('http') ? caminho : `${BASE}${caminho}`,
    baseSupabase: base,
  })

describe('pedidos permitidos no Ver como', () => {
  it('leituras de tabela passam', () => {
    expect(pode('GET', '/rest/v1/clientes?select=id')).toBe(true)
    expect(pode('HEAD', '/rest/v1/avisos?select=id&lido_em=is.null')).toBe(true)
    expect(pode('OPTIONS', '/rest/v1/clientes')).toBe(true)
  })

  it('gravações em tabela são bloqueadas (update, insert, upsert, delete)', () => {
    expect(pode('PATCH', '/rest/v1/clientes?id=eq.x')).toBe(false)
    expect(pode('POST', '/rest/v1/clientes')).toBe(false)
    expect(pode('POST', '/rest/v1/clientes?on_conflict=id')).toBe(false)
    expect(pode('PUT', '/rest/v1/clientes?id=eq.x')).toBe(false)
    expect(pode('DELETE', '/rest/v1/clientes?id=eq.x')).toBe(false)
  })

  it('funções do banco: só as de leitura passam', () => {
    expect(pode('POST', '/rest/v1/rpc/fila_do_executor')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/meus_avisos')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/historico_do_executor')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/job_do_executor')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/orcamento_tem_job')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/segundos_para_desfazer_conclusao')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/salvar_cliente')).toBe(false)
    expect(pode('POST', '/rest/v1/rpc/funcao_nova_desconhecida')).toBe(false)
    expect(pode('GET', '/rest/v1/rpc/salvar_cliente')).toBe(false)
  })

  it('nome de função com consulta ou sufixo', () => {
    expect(pode('POST', '/rest/v1/rpc/meus_avisos?x=1')).toBe(true)
    expect(pode('POST', '/rest/v1/rpc/meus_avisos_x')).toBe(false)
    expect(pode('POST', '/rest/v1/rpc/meus_avisos/x')).toBe(false)
    expect(pode('POST', '/rest/v1/rpc/xmeus_avisos')).toBe(false)
  })

  it('login, renovação da sessão e sair passam', () => {
    expect(pode('POST', '/auth/v1/token?grant_type=refresh_token')).toBe(true)
    expect(pode('POST', '/auth/v1/token?grant_type=password')).toBe(true)
    expect(pode('POST', '/auth/v1/logout')).toBe(true)
    expect(pode('POST', '/auth/v1/logout?scope=global')).toBe(true)
    expect(pode('GET', '/auth/v1/user')).toBe(true)
  })

  it('o link assinado de um arquivo passa (só lê); enviar, trocar e apagar arquivo não', () => {
    expect(pode('POST', '/storage/v1/object/sign/notas/2026/a.pdf')).toBe(true)
    expect(pode('POST', '/storage/v1/object/sign/comprovantes-recebimento')).toBe(true)
    expect(pode('GET', '/storage/v1/object/authenticated/notas/2026/a.pdf')).toBe(true)
    expect(pode('POST', '/storage/v1/object/notas/2026/a.pdf')).toBe(false)
    expect(pode('PUT', '/storage/v1/object/notas/2026/a.pdf')).toBe(false)
    expect(pode('DELETE', '/storage/v1/object/notas')).toBe(false)
    expect(pode('PUT', '/storage/v1/object/sign/notas/2026/a.pdf')).toBe(false)
    expect(pode('POST', 'https://outro.exemplo/storage/v1/object/sign/notas/a.pdf')).toBe(false)
  })

  it('demais gravações do login são bloqueadas (trocar senha, cadastro, MFA, outros tipos de sessão)', () => {
    expect(pode('PUT', '/auth/v1/user')).toBe(false)
    expect(pode('POST', '/auth/v1/signup')).toBe(false)
    expect(pode('POST', '/auth/v1/recover')).toBe(false)
    expect(pode('POST', '/auth/v1/otp')).toBe(false)
    expect(pode('POST', '/auth/v1/factors')).toBe(false)
    expect(pode('DELETE', '/auth/v1/factors/x')).toBe(false)
    expect(pode('POST', '/auth/v1/token')).toBe(false)
    expect(pode('POST', '/auth/v1/token?grant_type=pkce')).toBe(false)
    expect(pode('POST', '/auth/v1/token?grant_type=id_token')).toBe(false)
    expect(pode('PUT', '/auth/v1/token?grant_type=refresh_token')).toBe(false)
    expect(pode('DELETE', '/auth/v1/logout')).toBe(false)
    expect(pode('POST', '/auth/v1/logout/x')).toBe(false)
  })

  it('Edge Functions nunca passam', () => {
    expect(pode('POST', '/functions/v1/logins')).toBe(false)
    expect(pode('GET', '/functions/v1/logins')).toBe(false)
  })

  it('Storage: baixar passa, enviar e apagar não', () => {
    expect(pode('GET', '/storage/v1/object/authenticated/modelos/a.docx')).toBe(true)
    expect(pode('POST', '/storage/v1/object/modelos/a.docx')).toBe(false)
    expect(pode('PUT', '/storage/v1/object/modelos/a.docx')).toBe(false)
    expect(pode('DELETE', '/storage/v1/object/modelos/a.docx')).toBe(false)
  })

  it('método em minúsculas', () => {
    expect(pode('get', '/rest/v1/clientes')).toBe(true)
    expect(pode('patch', '/rest/v1/clientes?id=eq.x')).toBe(false)
    expect(pode('post', '/rest/v1/rpc/fila_do_executor')).toBe(true)
  })

  it('outro endereço: leitura passa, gravação não', () => {
    expect(pode('GET', 'https://outro.exemplo/x')).toBe(true)
    expect(pode('POST', 'https://outro.exemplo/auth/v1/logout')).toBe(false)
    expect(pode('POST', 'https://outro.exemplo/rest/v1/rpc/fila_do_executor')).toBe(false)
  })

  it('URL que não abre: gravação bloqueada', () => {
    expect(pedidoPermitidoNoVerComo({ metodo: 'POST', url: 'http://[', baseSupabase: BASE })).toBe(false)
    expect(pedidoPermitidoNoVerComo({ metodo: 'POST', url: '/auth/v1/logout', baseSupabase: 'sem base' })).toBe(false)
  })

  it('Supabase com caminho na base', () => {
    const base = 'https://x.exemplo/supa/'
    expect(pode('POST', 'https://x.exemplo/supa/auth/v1/logout', base)).toBe(true)
    expect(pode('POST', 'https://x.exemplo/auth/v1/logout', base)).toBe(false)
  })
})

describe('listas de funções', () => {
  it('nenhuma função está nas duas listas', () => {
    const leitura = new Set<string>(FUNCOES_DE_LEITURA)
    expect(FUNCOES_DE_GRAVACAO.filter((f) => leitura.has(f))).toEqual([])
  })
})

describe('erro do bloqueio', () => {
  it('reconhece o código do bloqueio', () => {
    expect(ehBloqueioDoVerComo({ code: CODIGO_VER_COMO, message: 'x', details: null, hint: null })).toBe(true)
    expect(ehBloqueioDoVerComo({ codigo: CODIGO_VER_COMO, message: 'x' })).toBe(true)
  })
  it('outros códigos e valores não', () => {
    expect(ehBloqueioDoVerComo({ code: '42501' })).toBe(false)
    expect(ehBloqueioDoVerComo({ code: 'PT409' })).toBe(false)
    expect(ehBloqueioDoVerComo(null)).toBe(false)
    expect(ehBloqueioDoVerComo(undefined)).toBe(false)
    expect(ehBloqueioDoVerComo('VER_COMO')).toBe(false)
  })
})

describe('quem usa o Ver como', () => {
  it('só a coordenação', () => {
    expect(podeUsarVerComo('coordenacao')).toBe(true)
    expect(podeUsarVerComo('comercial')).toBe(false)
    expect(podeUsarVerComo('financeiro')).toBe(false)
    expect(podeUsarVerComo('executor')).toBe(false)
    expect(podeUsarVerComo(null)).toBe(false)
    expect(podeUsarVerComo(undefined)).toBe(false)
  })
})

describe('pessoas do seletor', () => {
  const p = (id: string, nome: string, mudar: Partial<PessoaDoVerComo> = {}): PessoaDoVerComo => ({
    id,
    nome,
    tipo: 'INT',
    perfil: 'executor',
    ativo: true,
    userId: `u-${id}`,
    loginDesativadoEm: null,
    ...mudar,
  })

  it('tira a própria, externas, inativas, sem perfil, sem login e com login desativado', () => {
    const lista = [
      p('eu', 'Fernanda', { perfil: 'coordenacao' }),
      p('ext', 'Carlos', { tipo: 'EXT', perfil: null }),
      p('ina', 'Diana', { ativo: false }),
      p('sem', 'Eva', { perfil: null }),
      p('semlogin', 'Gil', { userId: null }),
      p('des', 'Hugo', { loginDesativadoEm: '2026-12-06T10:00:00Z' }),
      p('ok', 'Bruna', { perfil: 'comercial' }),
    ]
    expect(pessoasParaVerComo(lista, 'eu').map((x) => x.id)).toEqual(['ok'])
  })

  it('ordena por nome, com acento', () => {
    const lista = [p('b', 'Bruna'), p('z', 'Zé'), p('a', 'Álvaro'), p('c', 'andré')]
    expect(pessoasParaVerComo(lista, 'eu').map((x) => x.nome)).toEqual(['Álvaro', 'andré', 'Bruna', 'Zé'])
  })

  it('lista vazia', () => {
    expect(pessoasParaVerComo([], 'eu')).toEqual([])
  })
})
