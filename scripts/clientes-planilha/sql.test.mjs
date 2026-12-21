import { describe, expect, it } from 'vitest'
import { CHAVES_DAS_CONTAGENS, erroSeguro, escolherMarca, lerContagens, montarSql } from './sql.mjs'

// Dados inventados.
const cliente = {
  id_legado: 'planilha:clientes:0123456789abcdef0123',
  nome: "Empresa Fictícia D'Ávila; drop table x",
  email: null,
  telefone: null,
  cliente_desde: null,
  follow_up_ultimo: '2023-03-15',
  condicao_pagamento: 'd14',
  condicao_dias: 14,
  condicao_texto: null,
  forma_pagamento: 'boleto',
  particularidades_trabalho: null,
  obs: 'Ramo: $$ teste $x$',
  solicitante: 'Maria',
  endereco: 'Rua Fictícia',
  precos: [{ servico: 'simples', direcao: 'versao', unidade: 'lauda', valor: '30.0000' }],
}

const semComentarios = (sql) => sql.replace(/--[^\n]*/g, '')

describe('SQL da carga', () => {
  it('simular: começa com begin, termina em rollback e não tem commit', () => {
    const sql = semComentarios(montarSql([cliente], { modo: 'simular' }))
    expect(sql).toMatch(/^\s*begin;/)
    expect(sql).toMatch(/rollback;\s*$/)
    expect(sql).not.toMatch(/\bcommit\s*;/)
  })

  it('gravar: termina em commit e confere os clientes de outra origem pelo número aceito', () => {
    const sql = montarSql([cliente], { modo: 'gravar', outrosAceitos: 3 })
    expect(semComentarios(sql)).toMatch(/commit;\s*$/)
    expect(semComentarios(sql)).not.toMatch(/\brollback\b/)
    expect(sql).toMatch(/where origem <> 'planilha'\) <> 3 then/)
    expect(sql).toContain("errcode = 'PTH02'")
    expect(montarSql([cliente], { modo: 'simular' })).not.toContain('PTH02')
  })

  it('tem a guarda do login rls.coordenacao antes de gravar qualquer coisa', () => {
    const sql = montarSql([cliente], { modo: 'simular' })
    const guarda = sql.indexOf("= 'rls.coordenacao'")
    expect(guarda).toBeGreaterThan(0)
    expect(guarda).toBeLessThan(sql.indexOf('insert into'))
    expect(sql).toContain("errcode = 'PTH01'")
  })

  it('reimportar não duplica: on conflict (id_legado) do nothing; filhos só dos inseridos; origem planilha', () => {
    const sql = montarSql([cliente], { modo: 'simular' })
    expect(sql).toContain('on conflict (id_legado) do nothing')
    expect(sql).toMatch(/insert into public\.cliente_solicitantes[\s\S]*from _novos/)
    expect(sql).toMatch(/insert into public\.cliente_dados_fiscais[\s\S]*from _novos/)
    expect(sql).toMatch(/insert into public\.cliente_precos[\s\S]*from _novos/)
    expect(sql).toContain("c.id_legado, 'planilha'")
    expect(sql).toMatch(/select c\.nome, null,/) // tipo em branco
    expect(sql).toContain('public.chave_de_nome(k.nome) = public.chave_de_nome(c.nome)')
  })

  it('dados entre aspas-dólar com marca sorteada que não aparece no texto', () => {
    const sorteios = ['x', 'carga_x', 'carga_livre']
    const sql = montarSql([{ ...cliente, obs: 'tem $carga_x$ aqui' }], {
      modo: 'simular',
      sortear: () => sorteios.shift(),
    })
    // 'x' aparece no texto e 'carga_x' também: fica a terceira.
    expect(sql).toContain('$carga_livre$[')
    expect(sql).toContain(']$carga_livre$::jsonb')
    expect(escolherMarca('abc', () => 'carga_1')).toBe('carga_1')
    expect(() => escolherMarca('abc', () => 'ruim$')).toThrow('inválida')
  })

  it('o texto dos dados vai inteiro, sem escape de SQL nem quebra', () => {
    const sql = montarSql([cliente], { modo: 'simular', sortear: () => 'carga_t' })
    const dentro = sql.slice(sql.indexOf('$carga_t$') + 9, sql.lastIndexOf('$carga_t$'))
    expect(JSON.parse(dentro)).toEqual([cliente])
  })

  it('recusa modo inválido e número aceito inválido', () => {
    expect(() => montarSql([], { modo: 'apagar' })).toThrow('modo')
    expect(() => montarSql([], { modo: 'gravar', outrosAceitos: -1 })).toThrow()
  })
})

describe('saída do comando', () => {
  const linha = `CONTAGENS ${CHAVES_DAS_CONTAGENS.map((k, i) => `${k}=${i}`).join(' ')}`

  it('lê a linha de contagens (texto ou JSON)', () => {
    expect(lerContagens(`[{"resultado": "${linha}"}]`)).toEqual(
      Object.fromEntries(CHAVES_DAS_CONTAGENS.map((k, i) => [k, i])),
    )
    expect(lerContagens('nada')).toBeNull()
    expect(lerContagens('CONTAGENS inseridos=1')).toBeNull()
  })

  it('erro mostra só o código e a restrição, nunca a mensagem', () => {
    const saida =
      'ERROR: new row for relation "clientes" violates check constraint "clientes_nome_preenchido" ' +
      'DETAIL: Failing row contains (Empresa Secreta, 11999998888). (SQLSTATE 23514)'
    const t = erroSeguro(saida)
    expect(t).toBe('erro do banco 23514 (restrição clientes_nome_preenchido); nada foi gravado')
    expect(t).not.toMatch(/Secreta|11999998888/)
    expect(erroSeguro('ERROR: guarda (SQLSTATE PTH01)')).toMatch(/^PTH01: o banco não tem o login rls\.coordenacao/)
    expect(erroSeguro('qualquer coisa com Empresa Secreta')).not.toMatch(/Secreta/)
  })
})
