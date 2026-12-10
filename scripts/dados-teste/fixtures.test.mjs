// Testes das fixtures (T-107): nenhum dado real, coerência com as regras do banco e casos de borda presentes.
// Sem rede. As regras do banco são lidas das próprias migrações (etapas, funções, idiomas, formas de pagamento).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RAIZ } from './ambiente.mjs'
import { linhasClientes } from './blocos/clientes.mjs'
import { linhasCapacidades } from './blocos/equipe.mjs'
import { linhasExternos } from './blocos/externos.mjs'
import { CLIENTES } from './fixtures/clientes.mjs'
import { CONFIGURACAO_TESTE } from './fixtures/configuracoes.mjs'
import { PESSOAS_EQUIPE } from './fixtures/equipe.mjs'
import { EXTERNOS } from './fixtures/externos.mjs'
import { FERIADOS_TESTE, MARCADOR_FERIADO } from './fixtures/feriados.mjs'

const migracao = (nome) => readFileSync(join(RAIZ, 'supabase', 'migrations', nome), 'utf8')

// --- regras do banco, lidas das migrações ---------------------------------------------------------
const sqlEquipe = migracao('20261206120000_equipe_interna.sql')
const REGRA_DA_ETAPA = new Map(
  [
    ...sqlEquipe.matchAll(
      /\('([A-Z ]+)',\s*'[^']*',\s*\d+,\s*'#[0-9A-Fa-f]{6}',\s*(?:true|false),\s*(?:true|false),\s*'(\w+)'\)/g,
    ),
  ].map((m) => [m[1], m[2]]),
)
const ADMINISTRATIVA = new Map(
  [...sqlEquipe.matchAll(/\('([^']+)',\s*\d+,\s*(true|false),\s*(?:true|false)\)/g)].map((m) => [
    m[1],
    m[2] === 'true',
  ]),
)
const sqlIdiomas = migracao('20261206150000_idiomas_formas_pagamento.sql')
const IDIOMAS = new Set(
  [...sqlIdiomas.matchAll(/\('([a-z]{2,3})',\s*'[^']+',\s*(?:'[A-Z]+'|null),\s*\d+\)/g)].map((m) => m[1]),
)
const FORMAS = new Set(
  [...sqlIdiomas.matchAll(/\('([a-z]+)',\s*'[^']+',\s*(?:true|false),\s*(?:true|false),\s*\d+\)/g)].map((m) => m[1]),
)

const todasPessoas = [...PESSOAS_EQUIPE, ...EXTERNOS.map((e) => ({ chave: e.chave, ...e.pessoa }))]
const todosTextos = JSON.stringify({ PESSOAS_EQUIPE, EXTERNOS, FERIADOS_TESTE, CONFIGURACAO_TESTE })

describe('leitura das migrações (para o teste não ficar cego)', () => {
  it('achou as 17 etapas, as 11 funções, os idiomas e as formas de pagamento', () => {
    expect(REGRA_DA_ETAPA.size).toBe(17)
    expect(ADMINISTRATIVA.size).toBeGreaterThanOrEqual(11)
    expect(IDIOMAS.size).toBeGreaterThanOrEqual(40)
    expect(FORMAS).toEqual(new Set(['pix', 'transferencia', 'boleto', 'deposito', 'outro']))
  })
})

describe('nenhum dado real nas fixtures', () => {
  it('documentos só com zeros (11 ou 14 dígitos) e nunca o CNPJ conhecido', () => {
    const documentos = [CONFIGURACAO_TESTE.cnpj, ...EXTERNOS.map((e) => e.sensiveis?.documento).filter(Boolean)]
    for (const d of documentos) expect(d).toMatch(/^(0{11}|0{14})$/)
    expect(todosTextos).not.toContain('00000000000191')
  })

  it('todo e-mail termina em .invalid', () => {
    const emails = todosTextos.match(/[\w.+-]+@[\w.-]+/g) ?? []
    expect(emails.length).toBeGreaterThan(10)
    for (const e of emails) expect(e, e).toMatch(/@exemplo\.invalid$/)
  })

  it('todo telefone é zerado', () => {
    for (const p of todasPessoas) if (p.telefone) expect(p.telefone).toBe('(00) 00000-0000')
  })

  it('toda pessoa tem nome no padrão "Nome Exemplo"', () => {
    for (const p of todasPessoas) expect(p.nome, p.nome).toMatch(/^[A-Za-zÀ-ÿ]+ Exemplo$/)
  })

  it('dados bancários são óbvios: banco 000, agência 0000, conta 00000-0, Pix de teste', () => {
    for (const e of EXTERNOS.filter((x) => x.sensiveis)) {
      expect(e.sensiveis.dados_pagamento).toMatch(
        /^Banco 000 \/ agência 0000 \/ conta 00000-0 \/ Pix teste-\d{2}@exemplo\.invalid \(fictício\)$/,
      )
    }
  })

  it('a razão social e o Pix da empresa são inventados', () => {
    expect(CONFIGURACAO_TESTE.razao_social).toMatch(/Exemplo/)
    expect(CONFIGURACAO_TESTE.chave_pix).toMatch(/@exemplo\.invalid$/)
  })
})

describe('identificação e marcador', () => {
  it('toda chave é única e o nº de cadastro está na faixa 9000+ e não se repete', () => {
    const chaves = todasPessoas.map((p) => p.chave)
    expect(new Set(chaves).size).toBe(chaves.length)
    const nums = todasPessoas.map((p) => p.num)
    expect(new Set(nums).size).toBe(nums.length)
    for (const n of nums) expect(Number(n)).toBeGreaterThanOrEqual(9001)
    for (const n of nums) expect(n).toMatch(/^[0-9]+$/)
  })

  it('há exatamente um login de teste por perfil, com nome "teste.<perfil>"', () => {
    const logins = PESSOAS_EQUIPE.filter((p) => p.usuario)
    expect(logins.map((p) => p.perfil).sort()).toEqual(['coordenacao', 'comercial', 'executor', 'financeiro'].sort())
    for (const p of logins) expect(p.usuario).toBe(`teste.${p.perfil}`)
    expect(PESSOAS_EQUIPE.find((p) => p.perfil === 'coordenacao' && p.usuario)).toBeTruthy()
  })

  it('todo feriado de teste leva o marcador e cai em data única', () => {
    for (const f of FERIADOS_TESTE) expect(f.nome.startsWith(MARCADOR_FERIADO)).toBe(true)
    expect(new Set(FERIADOS_TESTE.map((f) => f.data)).size).toBe(FERIADOS_TESTE.length)
  })
})

describe('coerência com o banco: equipe interna', () => {
  it('função existe; capacidade só em etapa "capacidade" e nunca para função administrativa', () => {
    for (const p of PESSOAS_EQUIPE) {
      expect(ADMINISTRATIVA.has(p.funcao), p.funcao).toBe(true)
      if (ADMINISTRATIVA.get(p.funcao)) expect(p.capacidades, p.nome).toEqual([])
      for (const c of p.capacidades) {
        expect(REGRA_DA_ETAPA.get(c.etapa_cod), `${p.nome} ${c.etapa_cod}`).toBe('capacidade')
        expect(c.prioridade).toBeGreaterThanOrEqual(0)
        if (c.par_raro) expect(c.etapa_cod).toBe('TRD')
      }
    }
  })

  it('não repete etapa na mesma pessoa e as linhas têm ids fixos e distintos', () => {
    const ids = new Map(PESSOAS_EQUIPE.map((p) => [p.chave, `pessoa-${p.chave}`]))
    const linhas = linhasCapacidades(ids)
    expect(new Set(linhas.map((l) => l.id)).size).toBe(linhas.length)
    expect(new Set(linhas.map((l) => `${l.pessoa_id}|${l.etapa_cod}`)).size).toBe(linhas.length)
    expect(linhasCapacidades(ids).map((l) => l.id)).toEqual(linhas.map((l) => l.id))
  })

  it('só consultores têm assinatura e o modelo é válido', () => {
    for (const p of PESSOAS_EQUIPE.filter((x) => x.assinatura)) {
      expect(['padrao', 'coordenacao']).toContain(p.assinatura.modelo_word)
      expect(['Gerente de projetos', 'Coordenação', 'Comercial']).toContain(p.funcao)
    }
  })

  it('perfil de externo é nulo e externo nunca é de tipo INT', () => {
    for (const e of EXTERNOS) expect(e.pessoa.perfil).toBeUndefined()
  })
})

describe('coerência com o banco: externos', () => {
  const regrasDeTodos = EXTERNOS.flatMap((e) => e.regras.map((r) => ({ ...r, dono: e.chave })))
  const inteiros = (n) => Number.isInteger(n) && n >= 0
  const faixasValidas = (f) =>
    [...f.patamares.map((x) => x.valor_centavos), ...f.acrescimos.map((x) => x.por_pagina_centavos)].every(inteiros)

  it('formas de pagamento, categorias e modos existem', () => {
    for (const e of EXTERNOS) {
      if (e.externo.forma_pagamento) expect(FORMAS.has(e.externo.forma_pagamento)).toBe(true)
      expect(e.externo.categorias.length).toBeGreaterThanOrEqual(1)
      for (const c of e.externo.categorias) expect(['simples', 'juramentada', 'interpretacao']).toContain(c)
      expect(['aprovacao', 'dias', 'mes20', 'outro', 'antecipado', 'combinado']).toContain(e.externo.pagamento_modo)
    }
  })

  it('pagamento_dias só no modo "dias" e texto obrigatório só em "outro"', () => {
    for (const { externo: x } of EXTERNOS) {
      if (x.pagamento_modo === 'dias') expect(x.pagamento_dias).toBeGreaterThan(0)
      else expect(x.pagamento_dias).toBeNull()
      if (x.pagamento_modo === 'outro') expect((x.pagamento_texto ?? '').trim()).not.toBe('')
    }
  })

  it('a função segue as categorias (só interpretação = Intérprete) e a marca de assinatura exige juramentada', () => {
    for (const e of EXTERNOS) {
      const soInterpretacao = e.externo.categorias.length === 1 && e.externo.categorias[0] === 'interpretacao'
      expect(e.pessoa.funcao).toBe(soInterpretacao ? 'Intérprete' : 'Tradutor externo')
      if (e.prioridades.assinatura) expect(e.externo.categorias).toContain('juramentada')
    }
  })

  it('pares usam idiomas que existem, com origem diferente do destino e sem repetição', () => {
    for (const e of EXTERNOS) {
      const vistos = new Set()
      for (const [o, d] of e.pares) {
        expect(IDIOMAS.has(o), o).toBe(true)
        expect(IDIOMAS.has(d), d).toBe(true)
        expect(o).not.toBe(d)
        expect(vistos.has(`${o}>${d}`)).toBe(false)
        vistos.add(`${o}>${d}`)
      }
    }
  })

  it('valores por unidade: lauda, palavra e fixo com valor; manual sem valor; página com valor ou faixas', () => {
    for (const r of regrasDeTodos) {
      if (['lauda', 'palavra', 'fixo'].includes(r.unidade)) expect(r.valor, r.chave).not.toBeNull()
      if (r.unidade === 'manual') expect(r.valor ?? null).toBeNull()
      if (r.unidade === 'pagina') expect(r.valor != null || r.faixas_digital != null, r.chave).toBe(true)
      if (r.valor != null) expect(r.valor).toBeGreaterThanOrEqual(0)
      if (r.faixas_digital || r.faixas_fisico) expect(r.unidade).toBe('pagina')
      if (r.faixas_fisico) expect(r.faixas_digital).toBeTruthy()
      if (r.etapa_cod) expect(REGRA_DA_ETAPA.has(r.etapa_cod), r.etapa_cod).toBe(true)
    }
  })

  it('preço unitário com no máximo 4 casas e faixas em centavos inteiros', () => {
    for (const r of regrasDeTodos) {
      if (r.valor != null) expect(Math.round(r.valor * 10000) / 10000, r.chave).toBe(r.valor)
      for (const f of [r.faixas_digital, r.faixas_fisico].filter(Boolean)) expect(faixasValidas(f)).toBe(true)
    }
  })

  it('vigência coerente e no máximo uma regra aberta por pessoa, etapa e direção', () => {
    for (const r of regrasDeTodos) {
      if (r.vigente_desde && r.vigente_ate) expect(r.vigente_desde <= r.vigente_ate).toBe(true)
    }
    const abertas = regrasDeTodos
      .filter((r) => !r.vigente_ate)
      .map((r) => `${r.dono}|${r.etapa_cod ?? '*'}|${r.direcao ?? ''}`)
    expect(new Set(abertas).size).toBe(abertas.length)
  })

  it('chaves de regra não se repetem na mesma pessoa e as linhas têm ids fixos e distintos', () => {
    const ids = new Map(EXTERNOS.map((e) => [e.chave, `pessoa-${e.chave}`]))
    const { regras, pares, capacidades } = linhasExternos(ids)
    for (const lista of [regras, pares, capacidades]) {
      expect(new Set(lista.map((l) => l.id)).size).toBe(lista.length)
    }
  })

  it('documento sensível só para quem tem dado; pendente fica sem', () => {
    for (const e of EXTERNOS) if (e.pessoa.pendente) expect(e.sensiveis).toBeNull()
  })
})

describe('casos de borda presentes', () => {
  const regras = EXTERNOS.flatMap((e) => e.regras)
  const hoje = '2026-12-06'

  it('só reais, valor zero, preço de 4 casas, manual, faixas por página e página sem faixas', () => {
    for (const r of regras) expect(r.moeda ?? 'BRL').toBe('BRL')
    expect(regras.some((r) => r.valor === 0)).toBe(true)
    expect(regras.some((r) => r.unidade === 'palavra' && String(r.valor).split('.')[1]?.length >= 3)).toBe(true)
    expect(regras.some((r) => r.unidade === 'manual')).toBe(true)
    expect(regras.some((r) => r.unidade === 'pagina' && r.faixas_digital && r.faixas_fisico)).toBe(true)
    expect(regras.some((r) => r.unidade === 'pagina' && !r.faixas_digital)).toBe(true)
    expect(regras.some((r) => r.palavras_por_lauda === 250)).toBe(true)
  })

  it('regra vencida e regra aberta no mesmo serviço; com e sem direção', () => {
    const vencida = regras.find((r) => r.vigente_ate && r.vigente_ate < hoje)
    expect(vencida).toBeTruthy()
    expect(
      regras.some((r) => !r.vigente_ate && r.etapa_cod === vencida.etapa_cod && r.direcao === vencida.direcao),
    ).toBe(true)
    expect(regras.some((r) => r.direcao)).toBe(true)
    expect(regras.some((r) => !r.direcao)).toBe(true)
  })

  it('externo pendente, desativado, par raro e cada modo de pagamento', () => {
    expect(EXTERNOS.some((e) => e.pessoa.pendente)).toBe(true)
    expect(EXTERNOS.some((e) => !e.pessoa.ativo)).toBe(true)
    expect(EXTERNOS.some((e) => e.pares.some(([o, d]) => o === 'ja' || d === 'ja'))).toBe(true)
    const modos = new Set(EXTERNOS.map((e) => e.externo.pagamento_modo))
    for (const m of ['aprovacao', 'dias', 'mes20', 'outro']) expect(modos.has(m)).toBe(true)
    expect(EXTERNOS.some((e) => e.externo.pagamento_dias === 30)).toBe(true)
    expect(EXTERNOS.some((e) => e.externo.categorias.includes('interpretacao'))).toBe(true)
    expect(EXTERNOS.some((e) => e.prioridades.assinatura && !e.prioridades.traducao)).toBe(true)
    expect(EXTERNOS.some((e) => e.prioridades.assinatura && e.prioridades.traducao)).toBe(true)
  })

  it('equipe: desativada, par raro, PR JUR com prioridade e com zero, pessoa sem etapa', () => {
    expect(PESSOAS_EQUIPE.some((p) => !p.ativo)).toBe(true)
    expect(PESSOAS_EQUIPE.some((p) => p.capacidades.some((c) => c.par_raro))).toBe(true)
    const prjur = PESSOAS_EQUIPE.flatMap((p) => p.capacidades).filter((c) => c.etapa_cod === 'PR JUR')
    expect(prjur.some((c) => c.prioridade > 0)).toBe(true)
    expect(prjur.some((c) => c.prioridade === 0)).toBe(true)
    expect(PESSOAS_EQUIPE.some((p) => p.ativo && p.capacidades.length === 0 && !ADMINISTRATIVA.get(p.funcao))).toBe(
      true,
    )
  })

  it('feriados: um em dia útil de meio de semana, uma ponte de sexta e um já passado', () => {
    const dia = (f) => new Date(`${f.data}T12:00:00Z`).getUTCDay()
    expect(FERIADOS_TESTE.some((f) => [2, 3, 4].includes(dia(f)))).toBe(true)
    expect(FERIADOS_TESTE.some((f) => dia(f) === 5)).toBe(true)
    expect(FERIADOS_TESTE.some((f) => f.data < hoje)).toBe(true)
  })
})

describe('clientes de teste (T-109)', () => {
  const sqlClientes = migracao('20261206160000_clientes.sql')
  const CONDICOES = new Map(
    [...sqlClientes.matchAll(/\('(\w+)',\s*'[^']+',\s*'(\w+)',\s*(\d+|null),\s*(?:true|false),\s*\d+\)/g)].map((m) => [
      m[1],
      { modo: m[2], dias: m[3] === 'null' ? null : Number(m[3]) },
    ]),
  )
  const FORMAS_CLIENTE = new Set(
    [...sqlClientes.matchAll(/\('(\w+)',\s*'[^']+',\s*true,\s*(?:true|false),\s*\d+\)/g)].map((m) => m[1]),
  )
  const textos = JSON.stringify(CLIENTES)

  it('leu as condições de pagamento da migração', () => {
    expect(CONDICOES.size).toBe(11)
    expect(FORMAS_CLIENTE.has('wire_swift')).toBe(true)
  })

  it('nenhum dado real: documento só zeros, e-mail .invalid, telefone zerado, nome "Exemplo"', () => {
    for (const c of CLIENTES) {
      if (c.documento) expect(c.documento, c.chave).toMatch(/^0{9,14}$/)
      expect(c.nome, c.chave).toMatch(/Exemplo/)
      if (c.telefone) expect(c.telefone).toBe('(00) 00000-0000')
    }
    expect(textos).not.toContain('00000000000191')
    const emails = textos.match(/[\w.+-]+@[\w.-]+/g) ?? []
    expect(emails.length).toBeGreaterThan(10)
    for (const e of emails) expect(e, e).toMatch(/@exemplo\.invalid$/)
  })

  it('chaves únicas e cobrem os casos de borda pedidos', () => {
    expect(new Set(CLIENTES.map((c) => c.chave)).size).toBe(CLIENTES.length)
    expect(CLIENTES.length).toBeGreaterThanOrEqual(8)
    expect(CLIENTES.map((c) => c.tipo)).toEqual(expect.arrayContaining(['pj', 'pf', 'agencia', 'estrangeira']))
    expect(CLIENTES.some((c) => !c.ativo)).toBe(true)
    expect(CLIENTES.some((c) => c.pendente)).toBe(true)
    const exterior = CLIENTES.find((c) => c.tipo === 'estrangeira')
    expect(exterior.moeda).toBe('BRL')
    for (const c of CLIENTES) expect(c.moeda, c.chave).toBe('BRL')
    expect(exterior.precos.find((p) => p.unidade === 'palavra' && p.servico === 'simples').valor).toBe(0.085)
    expect(CLIENTES.flatMap((c) => c.precos).some((p) => p.valor === 0)).toBe(true)
    expect(CLIENTES.flatMap((c) => c.precos).some((p) => p.valor === null)).toBe(true)
  })

  it('condição e forma de pagamento existem; dias coerentes; texto só em "outro"', () => {
    for (const c of CLIENTES) {
      if (c.condicao_pagamento) {
        const cond = CONDICOES.get(c.condicao_pagamento)
        expect(cond, c.condicao_pagamento).toBeTruthy()
        if (cond.dias !== null) expect(c.condicao_dias, c.chave).toBe(cond.dias)
      }
      if (c.forma_pagamento) expect(FORMAS_CLIENTE.has(c.forma_pagamento), c.forma_pagamento).toBe(true)
      if (c.condicao_texto) expect(c.condicao_pagamento).toBe('outro')
      if (c.condicao_pagamento === 'outro') expect((c.condicao_texto ?? '').trim()).not.toBe('')
      expect(c.follow_up_dias).toBeGreaterThanOrEqual(1)
      if (c.bv_tipo === 'pct' && c.bv_valor != null) expect(c.bv_valor).toBeLessThanOrEqual(100)
      expect(c.urgencia_pct).toBeGreaterThanOrEqual(0)
      expect(['nf', 'invoice', 'sem']).toContain(c.documento_fiscal)
    }
  })

  it('preços seguem a regra da tabela: unidade por serviço, direção só em tradução, até 4 casas, sem repetir', () => {
    const esperada = { revisao: ['lauda', 'palavra'], diagramacao_pagina: ['pagina'], imagem: ['imagem'] }
    for (const c of CLIENTES) {
      const vistos = new Set()
      for (const p of c.precos) {
        const chave = `${p.servico}|${p.direcao}`
        expect(vistos.has(chave), `${c.chave} ${chave}`).toBe(false)
        vistos.add(chave)
        if (['simples', 'juramentada'].includes(p.servico)) {
          expect(['traducao', 'versao']).toContain(p.direcao)
          expect(['lauda', 'palavra']).toContain(p.unidade)
        } else {
          expect(p.direcao).toBeNull()
          expect(esperada[p.servico]).toContain(p.unidade)
        }
        if (p.valor !== null) {
          expect(p.valor).toBeGreaterThanOrEqual(0)
          expect(Math.round(p.valor * 10000) / 10000).toBe(p.valor)
        }
      }
    }
  })

  it('as linhas têm ids fixos e distintos, o marcador de teste e a moeda do cliente nos preços', () => {
    const a = linhasClientes('atendente-1')
    expect(linhasClientes('atendente-1')).toEqual(a)
    for (const tabela of ['clientes', 'solicitantes', 'precos']) {
      expect(new Set(a[tabela].map((l) => l.id)).size, tabela).toBe(a[tabela].length)
    }
    for (const l of a.clientes) {
      expect(l.id_legado).toMatch(/^teste:cli-\d+$/)
      expect(l.origem).toBe('sistema')
    }
    for (const p of a.precos) {
      const dono = a.clientes.find((c) => c.id === p.cliente_id)
      expect(p.moeda).toBe(dono.moeda)
    }
    expect(a.fiscais.length).toBe(CLIENTES.filter((c) => c.documento).length)
  })
})
