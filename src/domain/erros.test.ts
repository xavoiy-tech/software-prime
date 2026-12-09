import { describe, expect, it } from 'vitest'
import {
  deveRegistrar,
  JANELA_DE_REPETICAO_MS,
  LIMITES,
  limparTexto,
  MAXIMO_POR_ABA,
  NADA_ENVIADO,
  podeEnviar,
  prepararRegistro,
} from './erros'

// Todos os dados são inventados.

describe('limparTexto', () => {
  it.each([
    ['e-mail', 'falha para fulano.teste@exemplo.com.br agora', 'fulano.teste'],
    ['CPF com pontos', 'documento 123.456.789-09 repetido', '456'],
    ['CPF sem pontos', 'documento 12345678909 repetido', '12345678909'],
    ['CNPJ', 'empresa 12.345.678/0001-90', '345'],
    ['CNPJ sem pontos', 'empresa 12345678000190', '12345678000190'],
    ['CNPJ com letras', 'empresa 12.ABC.345/01DE-35', 'ABC'],
    ['valor em real', 'total R$ 1.234,56 não confere', '234'],
    ['valor em dólar', 'total US$ 0,00 não confere', '0,00'],
    ['valor sem símbolo', 'esperado 1234.56', '1234'],
    ['chave Pix aleatória', 'pix 123e4567-e89b-12d3-a456-426614174000', 'e89b'],
    ['chave Pix telefone', 'pix +55 (11) 98765-4321', '98765'],
    ['token', 'jwt eyJhbGciOi.eyJzdWIiOiIx.abc-DEF_123 expirado', 'eyJ'],
    ['cabeçalho de acesso', 'Authorization: Bearer abc.def.ghi', 'abc.def'],
    ['chave do projeto', "chave 'sb_secret_Ab12Cd34' recusada", 'Ab12'],
    ['texto entre aspas', 'invalid input syntax for type numeric: "Fulano de Tal"', 'Fulano'],
    ['texto entre apóstrofos', "can't find 'Maria D'Exemplo' here", 'Maria'],
    ['aspas dentro de aspas', 'valor inválido: "Empresa "Alfa" Ltda"', 'Alfa'],
    ['aspas dentro de aspas, só o começo', 'valor inválido: "Empresa "Alfa Ltda', 'Alfa'],
    ['aspas sem fechar', 'valor inválido: "Fulano de Tal', 'Fulano'],
    ['dois textos entre aspas', 'campo "Fulano" e "Beltrano" juntos', 'Beltrano'],
    ['aspas curvas dentro de aspas curvas', 'valor “Empresa “Alfa” Ltda” recusado', 'Alfa'],
    ['aspas curvas sem fechar', 'valor “Fulano de Tal recusado', 'Fulano'],
    ['crase dentro de crase', 'valor `Empresa `Alfa` Ltda`', 'Alfa'],
    ['consulta do endereço', 'GET https://x.exemplo.co/rest/v1/clientes?nome=eq.Fulano falhou', 'Fulano'],
    ['âncora do endereço', 'em /orcamentos#cliente=Fulano', 'Fulano'],
    ['linha do banco', 'new row\nFailing row contains (1, Fulano de Tal, 99).', 'Fulano'],
    ['chave repetida', 'Key (nome)=(Fulano (ME)) already exists.', 'Fulano'],
    ['chave repetida cortada', 'Key (cpf)=(Fulano', 'Fulano'],
  ])('apaga %s', (_nome, texto, proibido) => {
    expect(limparTexto(texto)).not.toContain(proibido)
  })

  it('vários nomes técnicos entre aspas ficam; mistura com texto digitado sai', () => {
    expect(limparTexto('column "ordem_check" of relation "orcamento_itens"')).toBe(
      'column "ordem_check" of relation "orcamento_itens"',
    )
    expect(limparTexto('"ordem_check" e "Maria Souza"')).not.toContain('ordem_check')
  })

  it('mantém o nome técnico da restrição e a parte útil da mensagem', () => {
    expect(limparTexto('duplicate key value violates unique constraint "pessoas_dados_bancarios_pkey"')).toBe(
      'duplicate key value violates unique constraint "pessoas_dados_bancarios_pkey"',
    )
    expect(limparTexto('permission denied for table orcamentos')).toBe('permission denied for table orcamentos')
    expect(limparTexto('Key (cpf)=(12345678909) already exists.')).toBe('Key (cpf)=(…) already exists.')
  })

  it('aceita o que não é texto', () => {
    expect(limparTexto(null)).toBe('')
    expect(limparTexto(undefined)).toBe('')
    expect(limparTexto({ nome: 'Fulano' })).toBe('')
  })
})

describe('prepararRegistro', () => {
  it('leva origem, rota sem consulta, código e versão', () => {
    const erro = { code: '42501', message: 'permission denied for table jobs' }
    expect(prepararRegistro(erro, 'leitura', '/jobs?busca=Fulano#x', 'abc1234')).toEqual({
      origem: 'leitura',
      rota: '/jobs',
      mensagem: 'permission denied for table jobs',
      codigo: '42501',
      pilha: null,
      versao: 'abc1234',
    })
  })

  it.each([
    ['o total do item (45000) não bate com a soma das linhas (44000)', ['45000', '44000']],
    ['valor não pode ser negativo: -500', ['500']],
    ['preço unitário 0.1234 recusado', ['1234']],
    ['resultado fora do limite seguro: 99.999', ['999']],
  ])('não leva valor solto na mensagem: %s', (mensagem, proibidos) => {
    const r = prepararRegistro(new Error(mensagem), 'tela', '/', 'local')
    for (const p of proibidos) expect(r.mensagem).not.toContain(p)
  })

  it('mantém o código do erro, o do React e números que fazem parte de nomes', () => {
    const erro = { code: '42501', message: 'Minified React error #185 em "ordem_200_check" com sha256' }
    const r = prepararRegistro(erro, 'tela', '/', 'local')
    expect(r.codigo).toBe('42501')
    expect(r.mensagem).toBe('Minified React error #185 em "ordem_200_check" com sha256')
  })

  it('nunca leva details nem hint do banco', () => {
    const erro = { code: '23514', message: 'violates check', details: 'Fulano de Tal', hint: 'Beltrano' }
    const texto = JSON.stringify(prepararRegistro(erro, 'gravacao', '/', 'local'))
    expect(texto).not.toContain('Fulano')
    expect(texto).not.toContain('Beltrano')
  })

  it('da pilha ficam só as chamadas, sem a mensagem, com linha e coluna', () => {
    const erro = new TypeError('falhou para "Fulano de Tal"')
    erro.stack = [
      'TypeError: falhou para "Fulano de Tal"',
      'segunda linha da mensagem com Beltrano',
      '    at salvar (https://x.exemplo.dev/assets/index.js?v=999:40:123456)',
      'abrir@https://x.exemplo.dev/assets/index.js#a:2:7',
    ].join('\n')
    const r = prepararRegistro(erro, 'tela', '/', 'local')
    expect(r.mensagem).toBe('TypeError: falhou para "…"')
    expect(r.pilha).toBe(
      [
        '    at salvar (https://x.exemplo.dev/assets/index.js:40:123456)',
        'abrir@https://x.exemplo.dev/assets/index.js:2:7',
      ].join('\n'),
    )
  })

  it.each([null, undefined, '', 42, {}, new Error('')])('serve para %j', (erro) => {
    expect(prepararRegistro(erro, 'navegador', '/', 'local').mensagem).toBe('Erro sem mensagem')
  })

  it('aceita erro que é só um texto', () => {
    expect(prepararRegistro('quebrou', 'navegador', '/', 'local').mensagem).toBe('quebrou')
  })

  it('corta nos limites', () => {
    const erro = {
      message: 'a '.repeat(2000),
      code: 'b '.repeat(100),
      stack: Array.from({ length: 40 }, () => `    at ${'f '.repeat(200)}(x.js:1:2)`).join('\n'),
    }
    const r = prepararRegistro(erro, 'tela', `/${'c '.repeat(300)}`, 'd'.repeat(100))
    expect(r.mensagem).toHaveLength(LIMITES.mensagem)
    expect(r.codigo).toHaveLength(LIMITES.codigo)
    expect(r.pilha).toHaveLength(LIMITES.pilha)
    expect(r.rota).toHaveLength(LIMITES.rota)
    expect(r.versao).toHaveLength(LIMITES.versao)
  })
})

describe('deveRegistrar', () => {
  it.each([
    ['regra do sistema', { code: 'P0001', message: 'Preencha o prazo.' }],
    ['regra já traduzida', { codigo: 'P0001', message: 'x' }],
    ['outra pessoa alterou', { code: 'PT409', message: 'x' }],
    ['linha em uso por outra pessoa', { code: '55P03', message: 'x' }],
    ['Ver como', { code: 'VER_COMO', message: 'x' }],
    ['Ver como em arquivo', { statusCode: '403', message: 'Modo Ver como: nada é salvo.' }],
    ['recusa de arquivo', { code: 'RECUSA', message: 'x' }],
    ['valor inválido', { name: 'ValorInvalido', message: 'Valor inválido' }],
    ['senha errada', { code: 'invalid_credentials', message: 'x' }],
    ['senha errada sem código', { message: 'Invalid login credentials' }],
    ['sem internet no Chrome', new TypeError('Failed to fetch')],
    ['sem internet no banco', { code: '', message: 'TypeError: Failed to fetch' }],
    ['sem internet no Firefox', new TypeError('NetworkError when attempting to fetch resource.')],
    ['sem internet no Safari', new TypeError('Load failed')],
    ['cancelamento', { name: 'AbortError', message: 'x' }],
    ['cancelamento do banco', { code: '', message: 'AbortError: signal is aborted without reason' }],
  ])('ignora %s', (_nome, erro) => {
    expect(deveRegistrar(erro)).toBe(false)
  })

  it.each([
    ['sem permissão', { code: '42501', message: 'permission denied' }],
    ['erro do servidor', { status: 500, message: 'Internal Server Error' }],
    ['defeito de tela', new TypeError("Cannot read properties of undefined (reading 'x')")],
    ['tela que não baixou', new TypeError('Failed to fetch dynamically imported module: https://x.dev/a.js')],
  ])('registra %s', (_nome, erro) => {
    expect(deveRegistrar(erro)).toBe(true)
  })
})

describe('podeEnviar', () => {
  it('a mesma falha só volta a contar depois de 5 minutos', () => {
    const primeiro = podeEnviar(NADA_ENVIADO, 'a', 1000)
    expect(primeiro.enviar).toBe(true)
    expect(podeEnviar(primeiro.estado, 'a', 1000 + JANELA_DE_REPETICAO_MS - 1).enviar).toBe(false)
    expect(podeEnviar(primeiro.estado, 'a', 1000 + JANELA_DE_REPETICAO_MS).enviar).toBe(true)
    expect(podeEnviar(primeiro.estado, 'b', 1001).enviar).toBe(true)
  })

  it('para no teto da aba', () => {
    let estado = NADA_ENVIADO
    for (let i = 0; i < MAXIMO_POR_ABA; i++) {
      const r = podeEnviar(estado, `falha ${i}`, i)
      expect(r.enviar).toBe(true)
      estado = r.estado
    }
    expect(podeEnviar(estado, 'outra', 10 * JANELA_DE_REPETICAO_MS).enviar).toBe(false)
  })
})
