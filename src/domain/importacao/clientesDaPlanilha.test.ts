import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  type CampoPlanilha,
  type Celula,
  CONDICOES_DA_PLANILHA,
  type ContextoDaCarga,
  condicaoDaPlanilha,
  dataDoExcel,
  formaDaPlanilha,
  idLegado,
  inteiroDoNumero,
  lerDecimal,
  mapearLinha,
  mapearPlanilha,
  paraCarga,
  resumo,
  unidadeDoValor,
} from './clientesDaPlanilha'

// Dados inventados (nenhum vem da planilha real).
const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex')
const ctx: ContextoDaCarga = { hash: sha, condicoes: CONDICOES_DA_PLANILHA, hoje: '2026-12-21' }
const num = (valor: string): Celula => ({ tipo: 'numero', valor })
const txt = (valor: string): Celula => ({ tipo: 'texto', valor })
const linha = (celulas: Partial<Record<CampoPlanilha, Celula>>, numero = 3) => ({
  numero,
  celulas: { empresa: txt('Empresa Fictícia Ltda'), ...celulas },
})
function ok(r: ReturnType<typeof mapearLinha>) {
  if (!r.ok) throw new Error('esperava cliente')
  return r
}

describe('lerDecimal', () => {
  it('lê o texto exato da célula, meio para cima em 4 casas, sem float', () => {
    expect(lerDecimal('0.10000000000000001', 4)).toBe(1000)
    expect(lerDecimal('21.333349999', 4)).toBe(213333)
    expect(lerDecimal('21.33335', 4)).toBe(213334)
    expect(lerDecimal('25', 4)).toBe(250000)
    expect(lerDecimal('0.085', 4)).toBe(850)
    expect(lerDecimal('0.99995', 4)).toBe(10000)
    expect(lerDecimal('1E-3', 4)).toBe(10)
    expect(lerDecimal('1.5E+1', 4)).toBe(150000)
    expect(lerDecimal('0', 4)).toBe(0)
  })
  it('recusa vírgula, R$, texto, negativo e valor grande demais', () => {
    for (const t of ['0,10', 'R$ 25', 'vinte', '-1', '-0.5', '', '1.2.3', '12345678901'])
      expect(lerDecimal(t, 4)).toBeNull()
    expect(lerDecimal('9999999999.9999', 4)).toBe(99999999999999)
  })
  it('em 2 casas também', () => {
    expect(lerDecimal('10.005', 2)).toBe(1001)
  })
})

describe('inteiroDoNumero', () => {
  it('célula numérica de telefone vira inteiro em texto', () => {
    expect(inteiroDoNumero('11987654321')).toBe('11987654321')
    expect(inteiroDoNumero('1.1987654321E+10')).toBe('11987654321')
    expect(inteiroDoNumero('1234.0')).toBe('1234')
    expect(inteiroDoNumero('1234.5')).toBeNull()
  })
})

describe('unidadeDoValor', () => {
  it('abaixo de R$ 1 é palavra; de R$ 1 para cima, lauda; zero não entra', () => {
    expect(unidadeDoValor(9900)).toBe('palavra')
    expect(unidadeDoValor(10000)).toBe('lauda')
    expect(unidadeDoValor(0)).toBeNull()
  })
})

describe('dataDoExcel', () => {
  it('serial 1900 → data, ignorando a hora', () => {
    expect(dataDoExcel('45000', ctx.hoje)).toBe('2023-03-15')
    expect(dataDoExcel('45000.75', ctx.hoje)).toBe('2023-03-15')
    expect(dataDoExcel('32874', ctx.hoje)).toBe('1990-01-01')
  })
  it('29/02/1900 (dia 60), antes de 1990 e depois de hoje → null', () => {
    expect(dataDoExcel('60', ctx.hoje)).toBeNull()
    expect(dataDoExcel('61', ctx.hoje)).toBeNull()
    expect(dataDoExcel('20000', ctx.hoje)).toBeNull()
    expect(dataDoExcel('46378', ctx.hoje)).toBeNull() // 22/12/2026
    expect(dataDoExcel('46377', ctx.hoje)).toBe('2026-12-21')
    expect(dataDoExcel('abc', ctx.hoje)).toBeNull()
  })
})

describe('condicaoDaPlanilha', () => {
  const cond = (c: Celula) => condicaoDaPlanilha(c, CONDICOES_DA_PLANILHA)
  it('N com condição própria → dN', () => {
    expect(cond(txt('14 dias'))).toEqual({ codigo: 'd14', dias: 14, texto: null, paraObservacoes: false })
    expect(cond(num('14'))).toEqual({ codigo: 'd14', dias: 14, texto: null, paraObservacoes: false })
    expect(cond(txt('15 dias'))).toEqual({ codigo: 'd15', dias: 15, texto: null, paraObservacoes: false })
    expect(cond(txt('30 dias')).codigo).toBe('d30')
    expect(cond(txt('90 dias')).codigo).toBe('d90')
  })
  it('outro N, "úteis" e outra barra → Outro prazo com o texto', () => {
    expect(cond(txt('45 dias'))).toEqual({ codigo: 'outro', dias: 45, texto: '45 dias', paraObservacoes: false })
    expect(cond(num('10'))).toEqual({ codigo: 'outro', dias: 10, texto: '10 dias', paraObservacoes: false })
    expect(cond(txt('20 dias úteis'))).toEqual({
      codigo: 'outro',
      dias: 20,
      texto: '20 dias úteis',
      paraObservacoes: false,
    })
    expect(cond(txt('30/45'))).toEqual({ codigo: 'outro', dias: 30, texto: '30/45', paraObservacoes: false })
  })
  it('30/60 → d3060', () => {
    expect(cond(txt('30/60')).codigo).toBe('d3060')
    expect(cond(txt('30 / 60 dias'))).toEqual({ codigo: 'd3060', dias: 30, texto: null, paraObservacoes: false })
  })
  it('mensal e à vista', () => {
    expect(cond(txt('Mensal'))).toEqual({ codigo: 'mensal', dias: 0, texto: null, paraObservacoes: false })
    expect(cond(txt('mensal 30'))).toEqual({ codigo: 'mensal', dias: 30, texto: null, paraObservacoes: false })
    expect(cond(txt('À vista'))).toEqual({ codigo: 'avista', dias: 0, texto: null, paraObservacoes: false })
    expect(cond(txt('a vista')).codigo).toBe('avista')
    expect(cond(txt('Pagamento antecipado')).codigo).toBe('avista')
    expect(cond(txt('antecipado 50%')).codigo).toBe('outro')
  })
  it('sem número → sem condição e texto nas observações; vazio → sem condição', () => {
    expect(cond(txt('combinar'))).toEqual({ codigo: null, dias: null, texto: null, paraObservacoes: true })
    expect(cond(txt('   '))).toEqual({ codigo: null, dias: null, texto: null, paraObservacoes: false })
    expect(cond(null)).toEqual({ codigo: null, dias: null, texto: null, paraObservacoes: false })
  })
})

describe('formaDaPlanilha', () => {
  it('pix, transferência e depósito (com e sem acento) → Transferência/Pix', () => {
    for (const t of ['Pix', 'pix', 'Transferência', 'transferencia bancária', 'Depósito', 'deposito', ' PIX '])
      expect(formaDaPlanilha(t)).toBe('transferencia_pix')
  })
  it('boleto, PayPal e outra', () => {
    expect(formaDaPlanilha('Boleto')).toBe('boleto')
    expect(formaDaPlanilha('PayPal')).toBe('paypal')
    expect(formaDaPlanilha('Pay Pal')).toBe('paypal')
    expect(formaDaPlanilha('Cheque')).toBeNull()
    expect(formaDaPlanilha('Via pix')).toBeNull()
  })
})

describe('idLegado', () => {
  it('mesmo nome com acento, maiúscula ou espaços diferentes → mesma chave', () => {
    const a = idLegado('Açaí Traduções  Ltda', sha)
    expect(a).toMatch(/^planilha:clientes:[0-9a-f]{20}$/)
    expect(idLegado(' acai TRADUCOES ltda ', sha)).toBe(a)
    expect(idLegado('Acai Traducoes Ltda.', sha)).not.toBe(a)
    expect(idLegado('Outra Empresa', sha)).not.toBe(a)
  })
})

describe('preços', () => {
  it('versão e tradução abaixo de R$ 1 → as duas por palavra', () => {
    const r = ok(mapearLinha(linha({ simplesVersao: num('0.09'), simplesTraducao: num('0.08') }), ctx))
    expect(r.precos).toEqual([
      { servico: 'simples', direcao: 'versao', unidade: 'palavra', valor: 900 },
      { servico: 'simples', direcao: 'traducao', unidade: 'palavra', valor: 800 },
    ])
    expect(r.cliente.obs).toBeNull()
  })
  it('um abaixo e outro acima de R$ 1 → os dois às observações', () => {
    const r = ok(mapearLinha(linha({ simplesVersao: num('0.5'), simplesTraducao: num('30') }), ctx))
    expect(r.precos).toEqual([])
    expect(r.cliente.obs).toBe(
      'Preço Simples versão na planilha: R$ 0,50\nPreço Simples tradução na planilha: R$ 30,00',
    )
    expect(r.avisos).toEqual(['preco-unidades-diferentes', 'preco-unidades-diferentes'])
  })
  it('só um preenchido → uma linha; juramentada 0,50 → palavra; revisão sem direção', () => {
    const r = ok(
      mapearLinha(linha({ simplesTraducao: num('35'), juramentadaVersao: num('0.5'), revisao: num('12.5') }), ctx),
    )
    expect(r.precos).toEqual([
      { servico: 'simples', direcao: 'traducao', unidade: 'lauda', valor: 350000 },
      { servico: 'juramentada', direcao: 'versao', unidade: 'palavra', valor: 5000 },
      { servico: 'revisao', direcao: null, unidade: 'lauda', valor: 125000 },
    ])
  })
  it('texto e zero vão às observações', () => {
    const r = ok(mapearLinha(linha({ revisao: txt('a combinar'), juramentadaTraducao: num('0') }), ctx))
    expect(r.precos).toEqual([])
    expect(r.cliente.obs).toBe('Preço Juramentada tradução na planilha: R$ 0,00\nPreço Revisão na planilha: a combinar')
    expect(r.avisos).toEqual(['preco-zero', 'preco-texto'])
  })
  it('preço em célula de texto não é lido como número', () => {
    const r = ok(mapearLinha(linha({ simplesVersao: txt('25') }), ctx))
    expect(r.precos).toEqual([])
    expect(r.cliente.obs).toBe('Preço Simples versão na planilha: 25')
  })
})

describe('mapearLinha', () => {
  it('mapeia os campos e fixa o resto como a carga pede', () => {
    const r = ok(
      mapearLinha(
        linha({
          empresa: txt('  Empresa   Fictícia\nLtda '),
          follow: num('45000'),
          clienteDesde: num('43000'),
          contato: txt('Maria Inventada'),
          endereco: txt('Rua Fictícia, 100\nSão Paulo'),
          particularidades: txt('Linha 1\nLinha 2'),
          email: txt('contato@exemplo.com.br'),
          telefone: num('11900000000'),
          prazo: txt('15 dias'),
          forma: txt('Depósito'),
        }),
        ctx,
      ),
    )
    expect(r.cliente).toEqual({
      idLegado: idLegado('Empresa Fictícia Ltda', sha),
      nome: 'Empresa Fictícia Ltda',
      email: 'contato@exemplo.com.br',
      telefone: '11900000000',
      clienteDesde: '2017-09-22',
      followUpUltimo: '2023-03-15',
      condicaoPagamento: 'd15',
      condicaoDias: 15,
      condicaoTexto: null,
      formaPagamento: 'transferencia_pix',
      particularidadesTrabalho: 'Linha 1\nLinha 2',
      obs: null,
    })
    expect(r.solicitante).toBe('Maria Inventada')
    expect(r.endereco).toBe('Rua Fictícia, 100 São Paulo')
    expect(r.avisos).toEqual([])
  })
  it('e-mail com texto extra fica inteiro; sem e-mail válido vai às observações', () => {
    expect(ok(mapearLinha(linha({ email: txt('a@exemplo.com (financeiro)') }), ctx)).cliente.email).toBe(
      'a@exemplo.com (financeiro)',
    )
    const r = ok(mapearLinha(linha({ email: txt('pedir ao contato') }), ctx))
    expect(r.cliente.email).toBeNull()
    expect(r.cliente.obs).toBe('E-mail: pedir ao contato')
  })
  it('telefone: numérico sem ".0"; texto como está', () => {
    expect(ok(mapearLinha(linha({ telefone: num('1133334444.0') }), ctx)).cliente.telefone).toBe('1133334444')
    expect(ok(mapearLinha(linha({ telefone: txt(' (11) 3333-4444 ') }), ctx)).cliente.telefone).toBe('(11) 3333-4444')
  })
  it('sem contato = sem solicitante; sem endereço = null', () => {
    const r = ok(mapearLinha(linha({}), ctx))
    expect(r.solicitante).toBeNull()
    expect(r.endereco).toBeNull()
    expect(r.cliente.condicaoPagamento).toBeNull()
    expect(r.cliente.formaPagamento).toBeNull()
  })
  it('observações na ordem: Obs, Follow, Ramo, Banco, Cliente desde, E-mail, Prazo, Forma, Preços', () => {
    const r = ok(
      mapearLinha(
        linha({
          obs: txt('Nota original\nsegunda linha'),
          follow: txt('ligar em março'),
          ramo: txt('Jurídico'),
          banco: txt('Banco Fictício'),
          clienteDesde: txt('2019'),
          email: txt('sem e-mail'),
          prazo: txt('combinar'),
          forma: txt('Cheque'),
          revisao: txt('ver'),
        }),
        ctx,
      ),
    )
    expect(r.cliente.obs).toBe(
      [
        'Nota original\nsegunda linha',
        'Follow: ligar em março',
        'Ramo: Jurídico',
        'Banco: Banco Fictício',
        'Cliente desde: 2019',
        'E-mail: sem e-mail',
        'Prazo de pagamento: combinar',
        'Forma de pagamento: Cheque',
        'Preço Revisão na planilha: ver',
      ].join('\n'),
    )
    expect(r.cliente.followUpUltimo).toBeNull()
    expect(r.cliente.clienteDesde).toBeNull()
  })
  it('data de follow-up no futuro vai às observações', () => {
    const r = ok(mapearLinha(linha({ follow: num('46400') }), ctx))
    expect(r.cliente.followUpUltimo).toBeNull()
    expect(r.cliente.obs).toBe('Follow: 13/01/2027')
    expect(r.avisos).toEqual(['follow-data-fora'])
  })
  it('linha sem nome = recusa', () => {
    expect(mapearLinha({ numero: 9, celulas: { empresa: txt('  '), contato: txt('X') } }, ctx)).toEqual({
      ok: false,
      numero: 9,
      recusa: 'sem-nome',
    })
  })
})

describe('mapearPlanilha, resumo e paraCarga', () => {
  const linhas = [
    linha({ prazo: txt('14 dias'), forma: txt('Pix'), simplesVersao: num('30'), contato: txt('A') }, 3),
    linha({ empresa: txt('empresa ficticia LTDA') }, 4),
    linha({ empresa: txt('Outra Fictícia'), prazo: txt('mensal'), revisao: num('0.04') }, 5),
    { numero: 6, celulas: { ramo: txt('Sem nome') } },
  ]
  const resultados = mapearPlanilha(linhas, ctx)

  it('o nome repetido (mesma chave) é recusado', () => {
    expect(resultados.map((r) => (r.ok ? 'ok' : r.recusa))).toEqual(['ok', 'nome-repetido', 'ok', 'sem-nome'])
  })
  it('resumo só com contagens', () => {
    const s = resumo(resultados)
    expect(s.linhas).toBe(4)
    expect(s.entram).toBe(2)
    expect(s.recusas).toEqual({ 'nome-repetido': 1, 'sem-nome': 1 })
    expect(s.comSolicitante).toBe(1)
    expect(s.condicoes).toEqual({ d14: 1, mensal: 1 })
    expect(s.formas).toEqual({ transferencia_pix: 1, sem: 1 })
    expect(s.precos).toEqual({ 'simples/versao/lauda': 1, 'revisao/-/palavra': 1 })
    expect(s.clientesSemPreco).toBe(0)
  })
  it('paraCarga: nomes do banco e preço como texto de numeric(14,4)', () => {
    const c = paraCarga(resultados)
    expect(c).toHaveLength(2)
    expect(c[0]).toMatchObject({
      nome: 'Empresa Fictícia Ltda',
      condicao_pagamento: 'd14',
      condicao_dias: 14,
      forma_pagamento: 'transferencia_pix',
      solicitante: 'A',
      precos: [{ servico: 'simples', direcao: 'versao', unidade: 'lauda', valor: '30.0000' }],
    })
    expect(c[1].precos).toEqual([{ servico: 'revisao', direcao: null, unidade: 'palavra', valor: '0.0400' }])
  })
})
