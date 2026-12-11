import { describe, expect, it } from 'vitest'
import {
  CODIGO_TEMPO_ESGOTADO,
  deveReler,
  ehGravacao,
  ehPedidoDeLogin,
  ehTempoEsgotado,
  INTERVALO_RELEITURA_MS,
  lerTempoDoCabecalho,
  MENSAGEM_LOGIN_INCORRETO,
  MENSAGEM_LOGIN_MUITAS_TENTATIVAS,
  MENSAGEM_LOGIN_SEM_REDE,
  MENSAGEM_TEMPO_ESGOTADO,
  mensagemDeErroDoLogin,
  repetirLeitura,
  TEMPO_MAXIMO_ARQUIVO_MS,
  TEMPO_MAXIMO_PADRAO_MS,
  tempoMaximoDoPedido,
} from './tempoMaximo'

const BASE = 'https://abc.supabase.co'
const tempo = (caminho: string, cabecalho?: string | null) =>
  tempoMaximoDoPedido({ url: `${BASE}${caminho}`, baseSupabase: BASE, cabecalho })

describe('tempo máximo do pedido', () => {
  it('banco, login e funções usam o tempo padrão de 30 s', () => {
    expect(TEMPO_MAXIMO_PADRAO_MS).toBe(30_000)
    expect(tempo('/rest/v1/orcamentos?select=id')).toBe(TEMPO_MAXIMO_PADRAO_MS)
    expect(tempo('/rest/v1/rpc/salvar_alocacao')).toBe(TEMPO_MAXIMO_PADRAO_MS)
    expect(tempo('/auth/v1/token?grant_type=password')).toBe(TEMPO_MAXIMO_PADRAO_MS)
    expect(tempo('/functions/v1/logins')).toBe(TEMPO_MAXIMO_PADRAO_MS)
  })

  it('envio e leitura de arquivos têm tempo bem maior, para não derrubar arquivo grande', () => {
    expect(tempo('/storage/v1/object/modelos/a.docx')).toBe(TEMPO_MAXIMO_ARQUIVO_MS)
    expect(tempo('/storage/v1/object/sign/notas/b.pdf')).toBe(TEMPO_MAXIMO_ARQUIVO_MS)
    expect(TEMPO_MAXIMO_ARQUIVO_MS).toBeGreaterThanOrEqual(10 * TEMPO_MAXIMO_PADRAO_MS)
  })

  it('o cabeçalho de exceção troca o tempo; 0 tira o limite', () => {
    expect(tempo('/rest/v1/clientes', '120000')).toBe(120_000)
    expect(tempo('/storage/v1/object/x', '5000')).toBe(5000)
    expect(tempo('/rest/v1/clientes', '0')).toBeNull()
  })

  it('cabeçalho inválido é ignorado', () => {
    expect(tempo('/rest/v1/clientes', 'muito')).toBe(TEMPO_MAXIMO_PADRAO_MS)
    expect(tempo('/rest/v1/clientes', '-5')).toBe(TEMPO_MAXIMO_PADRAO_MS)
    expect(tempo('/rest/v1/clientes', '')).toBe(TEMPO_MAXIMO_PADRAO_MS)
    expect(lerTempoDoCabecalho(null)).toBeUndefined()
  })

  it('endereço de outro servidor com o mesmo caminho não ganha o tempo de arquivo', () => {
    expect(tempoMaximoDoPedido({ url: 'https://outro.exemplo/storage/v1/object/x', baseSupabase: BASE })).toBe(
      TEMPO_MAXIMO_PADRAO_MS,
    )
  })

  it('reconhece o erro de tempo esgotado', () => {
    expect(ehTempoEsgotado({ code: CODIGO_TEMPO_ESGOTADO })).toBe(true)
    expect(ehTempoEsgotado({ codigo: CODIGO_TEMPO_ESGOTADO })).toBe(true)
    expect(ehTempoEsgotado({ code: 'P0001' })).toBe(false)
    expect(ehTempoEsgotado(null)).toBe(false)
  })

  it('o Storage devolve só o status 408: também conta', () => {
    expect(ehTempoEsgotado({ statusCode: '408', message: 'x' })).toBe(true)
    expect(ehTempoEsgotado({ status: 408 })).toBe(true)
    expect(ehTempoEsgotado({ status: 400 })).toBe(false)
  })

  it('a frase manda conferir antes de gravar de novo', () => {
    expect(MENSAGEM_TEMPO_ESGOTADO).toContain('confira se a alteração já foi salva')
  })

  it('leitura repete até 3 vezes, mas nunca depois de tempo esgotado', () => {
    expect(repetirLeitura(0, new Error('rede'))).toBe(true)
    expect(repetirLeitura(2, new Error('rede'))).toBe(true)
    expect(repetirLeitura(3, new Error('rede'))).toBe(false)
    expect(repetirLeitura(0, { code: CODIGO_TEMPO_ESGOTADO })).toBe(false)
    expect(repetirLeitura(0, { statusCode: '408' })).toBe(false)
  })

  it('reconhece o pedido de login e de renovação da sessão', () => {
    expect(ehPedidoDeLogin(`${BASE}/auth/v1/token?grant_type=refresh_token`, BASE)).toBe(true)
    expect(ehPedidoDeLogin(`${BASE}/auth/v1/token?grant_type=password`, BASE)).toBe(true)
    expect(ehPedidoDeLogin(`${BASE}/rest/v1/clientes`, BASE)).toBe(false)
    expect(ehPedidoDeLogin('https://outro.exemplo/auth/v1/token', BASE)).toBe(false)
  })
})

describe('mensagem do erro de entrada', () => {
  it('senha ou usuário recusados pelo servidor', () => {
    for (const status of [400, 401, 403, 422]) {
      expect(mensagemDeErroDoLogin({ status, code: 'invalid_credentials' })).toBe(MENSAGEM_LOGIN_INCORRETO)
    }
  })

  it('internet fora (status 0), tempo esgotado e servidor com defeito não dizem que a senha está errada', () => {
    expect(mensagemDeErroDoLogin({ name: 'AuthRetryableFetchError', status: 0 })).toBe(MENSAGEM_LOGIN_SEM_REDE)
    expect(mensagemDeErroDoLogin({ status: 408, code: CODIGO_TEMPO_ESGOTADO })).toBe(MENSAGEM_LOGIN_SEM_REDE)
    expect(mensagemDeErroDoLogin({ status: 502 })).toBe(MENSAGEM_LOGIN_SEM_REDE)
    expect(mensagemDeErroDoLogin({ status: 503 })).toBe(MENSAGEM_LOGIN_SEM_REDE)
    expect(mensagemDeErroDoLogin(new Error('Failed to fetch'))).toBe(MENSAGEM_LOGIN_SEM_REDE)
  })

  it('muitas tentativas seguidas tem frase própria', () => {
    expect(mensagemDeErroDoLogin({ status: 429 })).toBe(MENSAGEM_LOGIN_MUITAS_TENTATIVAS)
  })
})

describe('quando reler as telas depois de um tempo esgotado', () => {
  const pedido = (metodo: string, caminho: string) => ({ metodo, url: `${BASE}${caminho}`, baseSupabase: BASE })

  it('só gravação de verdade conta', () => {
    expect(ehGravacao(pedido('POST', '/rest/v1/rpc/registrar_recebimentos'))).toBe(true)
    expect(ehGravacao(pedido('PATCH', '/rest/v1/clientes?id=eq.x'))).toBe(true)
    expect(ehGravacao(pedido('POST', '/functions/v1/logins'))).toBe(true)
    expect(ehGravacao(pedido('POST', '/storage/v1/object/modelos/a.docx'))).toBe(true)
  })

  it('leitura não conta, nem a função do sino', () => {
    expect(ehGravacao(pedido('GET', '/rest/v1/clientes?select=id'))).toBe(false)
    expect(ehGravacao(pedido('POST', '/rest/v1/rpc/meus_avisos'))).toBe(false)
    expect(ehGravacao(pedido('POST', '/rest/v1/rpc/fila_do_executor'))).toBe(false)
    expect(ehGravacao(pedido('POST', '/storage/v1/object/sign/notas/b.pdf'))).toBe(false)
  })

  it('no máximo uma releitura por minuto', () => {
    expect(deveReler({ gravacao: true, agora: 1000, ultimaReleitura: null })).toBe(true)
    expect(deveReler({ gravacao: true, agora: 1000 + INTERVALO_RELEITURA_MS - 1, ultimaReleitura: 1000 })).toBe(false)
    expect(deveReler({ gravacao: true, agora: 1000 + INTERVALO_RELEITURA_MS, ultimaReleitura: 1000 })).toBe(true)
    expect(deveReler({ gravacao: false, agora: 1000, ultimaReleitura: null })).toBe(false)
  })
})
