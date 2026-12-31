// Testes do bloco "orcamentos" (T-51), sem rede. Confere que cada fixture é exatamente o envio que o domínio
// (`paraEnvio`) monta, que a comparação de idempotência reconhece o que o banco devolve e que os casos de borda
// do Plano §7 estão presentes. A gravação de verdade só se confere na homologação (ver o PR).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deLinhas, linhasDoEnvio, paraEnvio } from '../../src/domain/orcamento/gravacao.ts'
import { RAIZ } from './ambiente.mjs'
import {
  envioDoLido,
  mesmoConteudo,
  mesmoOrcamento,
  parcelasDoLido,
  pessoasCitadas,
  resolverOrcamento,
} from './blocos/orcamentos.mjs'
import { CLIENTES } from './fixtures/clientes.mjs'
import { PESSOAS_EQUIPE } from './fixtures/equipe.mjs'
import { EXTERNOS } from './fixtures/externos.mjs'
import { ORCAMENTOS, ORCAMENTOS_DE_JOBS, ORCAMENTOS_PARA_APROVAR } from './fixtures/orcamentos.mjs'
import { uuidV5 } from './uuid.mjs'

const PESSOAS = new Map(pessoasCitadas().map((c) => [c, uuidV5(`pessoa-falsa:${c}`)]))
const GRAVADO = { id: uuidV5('orcamento-gravado'), numero: 34396, atualizadoEm: '2026-12-06T15:00:00.123456+00:00' }
const resolvidos = () => ORCAMENTOS.map((f) => ({ chave: f.chave, dados: resolverOrcamento(f, PESSOAS) }))

/** Totais por opção em centavos, como a tela passa a `paraEnvio`. */
const totais = (dados) =>
  dados.opcoes.map((o) => (o.total_sistema === null ? null : Math.round(Number(o.total_sistema) * 100)))

/** Numeric em texto vira número JSON (como o PostgREST pode devolver). */
const comoPostgrest = (x) =>
  JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === 'string' && /^-?\d+\.\d+$/.test(v) ? Number(v) : v))

describe('fixtures de orçamento = envio do domínio', () => {
  it.each(resolvidos().map((r) => [r.chave, r.dados]))(
    '%s: paraEnvio(deLinhas(...)) devolve a fixture',
    (_c, dados) => {
      const linhas = linhasDoEnvio(dados, GRAVADO)
      const novoId = () => {
        throw new Error('toda opção da fixture já tem id')
      }
      expect(paraEnvio(deLinhas(linhas), totais(dados), novoId)).toEqual({ ...dados, id: GRAVADO.id })
    },
  )
})

describe('comparação de idempotência', () => {
  it('a leitura do que foi gravado é igual à fixture, com numeric em texto ou em número', () => {
    for (const { chave, dados } of resolvidos()) {
      const lido = { ...linhasDoEnvio(dados, GRAVADO), id_legado: `teste:${chave}`, criado_em: 'x' }
      expect(mesmoConteudo(envioDoLido(lido), dados), chave).toBe(true)
      expect(mesmoConteudo(envioDoLido(comoPostgrest(lido)), dados), chave).toBe(true)
    }
  })

  it('horas do banco "HH:MM:SS" e extras fora de ordem não contam como mudança', () => {
    const { dados } = resolvidos().find((r) => r.chave === 'orc-02')
    const lido = linhasDoEnvio(dados, GRAVADO)
    lido.prazo_hora = '18:00:00'
    lido.orcamento_opcoes[0].orcamento_itens[0].orcamento_item_extras.reverse()
    expect(mesmoConteudo(envioDoLido(lido), dados)).toBe(true)
  })

  it('valor diferente, parte a mais ou a menos contam como mudança', () => {
    const { dados } = resolvidos().find((r) => r.chave === 'orc-05')
    const base = () => linhasDoEnvio(dados, GRAVADO)
    const destino = (l) => l.orcamento_opcoes[0].orcamento_itens[0].orcamento_item_destinos[0]

    const valor = base()
    destino(valor).orcamento_destino_profissionais[0].valor = '801.00'
    expect(mesmoConteudo(envioDoLido(valor), dados)).toBe(false)

    const aMais = base()
    aMais.orcamento_opcoes[0].orcamento_itens[0].orcamento_item_eventos.push({
      id: 'x',
      ordem: 9,
      data: null,
      inicio: null,
      fim: null,
    })
    expect(mesmoConteudo(envioDoLido(aMais), dados)).toBe(false)

    const aMenos = base()
    destino(aMenos).orcamento_destino_profissionais.pop()
    expect(mesmoConteudo(envioDoLido(aMenos), dados)).toBe(false)

    const zeroVirouNulo = linhasDoEnvio(resolvidos().find((r) => r.chave === 'orc-09').dados, GRAVADO)
    zeroVirouNulo.orcamento_opcoes[0].orcamento_itens[0].orcamento_item_extras[0].valor = null
    expect(mesmoConteudo(envioDoLido(zeroVirouNulo), resolvidos().find((r) => r.chave === 'orc-09').dados)).toBe(false)
  })
})

describe('referências das fixtures', () => {
  it('ids locais viram UUID fixo por orçamento; rodar de novo dá os mesmos', () => {
    const a = JSON.stringify(resolvidos())
    expect(JSON.stringify(resolvidos())).toBe(a)
    expect(a).not.toMatch(/"(pessoa|cliente|solicitante):/)
    const um = resolvidos()[0].dados
    expect(um.opcoes[0].id).toMatch(/^[0-9a-f-]{36}$/)
    expect(resolvidos()[1].dados.opcoes[0].id).not.toBe(um.opcoes[0].id) // 'o1' de outro orçamento
  })

  it('"+ idioma" e versão dupla apontam para ids do mesmo orçamento', () => {
    const r = Object.fromEntries(resolvidos().map((x) => [x.chave, x.dados]))
    const [principal, filho] = r['orc-11'].opcoes[0].itens
    expect(filho.item_origem_de_id).toBe(principal.id)
    const [e1, e2] = r['orc-03'].opcoes[0].itens
    expect(e1.dupla_grupo).toBe(e2.dupla_grupo)
    expect([e1.dupla_etapa, e2.dupla_etapa]).toEqual([1, 2])
  })

  it('pessoa que não existe na homologação é erro claro', () => {
    expect(() => resolverOrcamento(ORCAMENTOS[0], new Map())).toThrow(/pessoa de teste/)
  })

  it('pessoas, clientes e solicitantes citados existem nas fixtures; fornecedor e intérprete são externos', () => {
    const equipe = new Set(PESSOAS_EQUIPE.map((p) => p.chave))
    const externos = new Set(EXTERNOS.map((e) => e.chave))
    const textos = JSON.stringify(ORCAMENTOS)
    for (const c of pessoasCitadas()) expect(equipe.has(c) || externos.has(c), c).toBe(true)
    for (const m of textos.matchAll(/"(fornecedor_id|pessoa_id)":"pessoa:([\w-]+)"/g))
      expect(externos.has(m[2]), m[2]).toBe(true)
    for (const m of textos.matchAll(/"(consultor_id|coordenador_id)":"pessoa:([\w-]+)"/g))
      expect(equipe.has(m[2]), m[2]).toBe(true)
    for (const m of textos.matchAll(/"cliente:([\w-]+)"/g)) expect(CLIENTES.some((c) => c.chave === m[1])).toBe(true)
    for (const m of textos.matchAll(/"solicitante:([\w-]+):(\w+)"/g)) {
      const cliente = CLIENTES.find((c) => c.chave === m[1])
      expect(
        cliente?.solicitantes.some((s) => s.chave === m[2]),
        `${m[1]}:${m[2]}`,
      ).toBe(true)
    }
    // o solicitante é do cliente do próprio orçamento
    for (const f of ORCAMENTOS) {
      const s = f.dados.solicitante_id
      if (s) expect(s.startsWith(`solicitante:${f.dados.cliente_id.slice('cliente:'.length)}:`), f.chave).toBe(true)
    }
  })

  it('idiomas, condições e formas de pagamento existem nas migrações', () => {
    const sql = (n) => readFileSync(join(RAIZ, 'supabase', 'migrations', n), 'utf8')
    const idiomas = new Set(
      [...sql('20261206150000_idiomas_formas_pagamento.sql').matchAll(/\('([a-z]{2,3})',\s*'[^']+',/g)].map(
        (m) => m[1],
      ),
    )
    const clientes = sql('20261206160000_clientes.sql')
    const textos = JSON.stringify(ORCAMENTOS)
    for (const m of textos.matchAll(/"idioma_(?:origem|destino)":"(\w+)"/g)) expect(idiomas.has(m[1]), m[1]).toBe(true)
    for (const f of ORCAMENTOS) {
      if (f.dados.condicao_pagamento) expect(clientes).toContain(`('${f.dados.condicao_pagamento}',`)
      if (f.dados.forma_pagamento)
        expect(clientes + sql('20261206150000_idiomas_formas_pagamento.sql')).toContain(
          `('${f.dados.forma_pagamento}',`,
        )
    }
  })
})

describe('casos de borda do Plano §7 presentes', () => {
  const itens = ORCAMENTOS.flatMap((f) => f.dados.opcoes.flatMap((o) => o.itens.map((i) => ({ f, i }))))
  const destinos = itens.flatMap(({ f, i }) => i.destinos.map((d) => ({ f, i, d })))

  it('11 orçamentos com chaves únicas e todas as tabelas filhas usadas', () => {
    expect(ORCAMENTOS).toHaveLength(11)
    expect(new Set(ORCAMENTOS.map((f) => f.chave)).size).toBe(11)
    expect(itens.some(({ i }) => i.arquivos.length > 0)).toBe(true)
    expect(itens.some(({ i }) => i.extras.length > 0)).toBe(true)
    expect(itens.some(({ i }) => i.eventos.length > 0)).toBe(true)
    expect(itens.some(({ i }) => i.paginas_previstas.length > 0)).toBe(true)
    expect(destinos.some(({ d }) => d.cotacao?.interpretes.length > 0)).toBe(true)
  })

  it('simples a 0,0850; juramentada física com CDT, apostila, reconhecimento, etiqueta, Correios e sem taxa', () => {
    expect(destinos.some(({ i, d }) => i.servico === 'simples' && d.preco_unitario === '0.0850')).toBe(true)
    const fisica = itens.find(({ i }) => i.servico === 'juramentada' && i.entrega === 'fisico').i
    expect(fisica.sem_taxa_arquivo).toBe(true)
    expect(fisica.extras.map((x) => x.tipo)).toEqual(['cdt', 'apostila', 'reconhecimento_firma', 'etiqueta', 'envio'])
    expect(fisica.extras.find((x) => x.tipo === 'envio').meio_envio).toBe('correios')
  })

  it('versão dupla com etapa 2 estimada; cliente do exterior (em R$) com fornecedor em R$ e valor ao cliente digitado', () => {
    expect(destinos.some(({ i, d }) => i.dupla_etapa === 2 && d.cotacao?.estimada)).toBe(true)
    const exterior = destinos.find(({ f }) => f.dados.cliente_id === 'cliente:cli-04')
    expect(exterior.d.cotacao.fornecedor_moeda).toBe('BRL')
    expect(exterior.d.cotacao.valor_cliente_manual).not.toBeNull()
    for (const { f } of destinos) expect(f.dados.moeda, f.chave).toBe('BRL')
  })

  it('interpretação com 2 intérpretes e 2 dias; apostilamento avulso; 3 opções; prévia', () => {
    const interp = itens.find(({ i }) => i.servico === 'interpretacao').i
    expect(interp.destinos[0].cotacao.interpretes).toHaveLength(2)
    expect(interp.eventos).toHaveLength(2)
    const apost = itens.find(({ i }) => i.servico === 'apostilamento').i
    expect(apost.extras.map((x) => x.tipo)).toEqual(['apostila', 'taxa_servico'])
    expect(ORCAMENTOS.some((f) => f.dados.com_opcoes && f.dados.opcoes.length === 3)).toBe(true)
    expect(ORCAMENTOS.some((f) => f.dados.previa)).toBe(true)
  })

  it('valor zero; vídeo com 2 vídeos e legenda SRT; "+ idioma" de origem', () => {
    expect(destinos.some(({ d }) => d.preco_unitario === '0.0000' && d.cotacao?.fornecedor_valor === '0.00')).toBe(true)
    expect(itens.some(({ i }) => i.extras.some((x) => x.tipo === 'cdt' && x.valor === '0.00'))).toBe(true)
    const video = itens.find(({ i }) => i.servico === 'video').i
    expect(video.videos_duracao_seg).toHaveLength(2)
    expect(video.legendagem).toBe('srt')
    expect(itens.some(({ i }) => i.item_origem_de_id)).toBe(true)
  })
})

// T-60: orçamentos dos jobs de exemplo, à parte dos 11 casos de borda (que continuam editáveis pelo comercial).
describe('orçamentos dos jobs de exemplo', () => {
  const resolvidosJobs = () => ORCAMENTOS_DE_JOBS.map((f) => ({ chave: f.chave, dados: resolverOrcamento(f, PESSOAS) }))

  it.each(resolvidosJobs().map((r) => [r.chave, r.dados]))('%s: é exatamente o envio do domínio', (_c, dados) => {
    const linhas = linhasDoEnvio(dados, GRAVADO)
    const novoId = () => {
      throw new Error('toda opção da fixture já tem id')
    }
    expect(paraEnvio(deLinhas(linhas), totais(dados), novoId)).toEqual({ ...dados, id: GRAVADO.id })
    expect(mesmoConteudo(envioDoLido({ ...linhas, id_legado: 'teste:x' }), dados)).toBe(true)
  })

  it('chaves únicas e diferentes das dos 11 casos; clientes, solicitantes e pessoas existem', () => {
    const chaves = [...ORCAMENTOS, ...ORCAMENTOS_DE_JOBS].map((f) => f.chave)
    expect(new Set(chaves).size).toBe(chaves.length)
    const equipe = new Set(PESSOAS_EQUIPE.map((p) => p.chave))
    for (const f of ORCAMENTOS_DE_JOBS) {
      const cliente = CLIENTES.find((c) => `cliente:${c.chave}` === f.dados.cliente_id)
      expect(cliente, f.chave).toBeDefined()
      if (f.dados.solicitante_id) expect(f.dados.solicitante_id.startsWith(`solicitante:${cliente.chave}:`)).toBe(true)
      expect(equipe.has(f.dados.consultor_id.slice('pessoa:'.length))).toBe(true)
    }
  })
})

// T-63: orçamentos prontos para aprovar (enviados, sem job).
describe('orçamentos prontos para aprovar', () => {
  const resolvidosAp = () =>
    ORCAMENTOS_PARA_APROVAR.map((f) => ({ chave: f.chave, dados: resolverOrcamento(f, PESSOAS) }))

  it.each(resolvidosAp().map((r) => [r.chave, r.dados]))('%s: é exatamente o envio do domínio', (_c, dados) => {
    const linhas = linhasDoEnvio(dados, GRAVADO)
    const novoId = () => {
      throw new Error('toda opção da fixture já tem id')
    }
    expect(paraEnvio(deLinhas(linhas), totais(dados), novoId)).toEqual({ ...dados, id: GRAVADO.id })
    expect(mesmoConteudo(envioDoLido({ ...linhas, id_legado: 'teste:x' }), dados)).toBe(true)
  })

  it('os oito casos (seis do plano, o das parcelas e o da opção com duas etapas), todos enviados, com chaves únicas e cadastros que existem', () => {
    const chaves = [...ORCAMENTOS, ...ORCAMENTOS_DE_JOBS, ...ORCAMENTOS_PARA_APROVAR].map((f) => f.chave)
    expect(new Set(chaves).size).toBe(chaves.length)
    expect(ORCAMENTOS_PARA_APROVAR).toHaveLength(8)
    expect(ORCAMENTOS_PARA_APROVAR.every((f) => f.enviado)).toBe(true)
    const ativos = new Set(EXTERNOS.filter((e) => e.pessoa.ativo).map((e) => e.chave))
    for (const f of ORCAMENTOS_PARA_APROVAR) {
      expect(CLIENTES.some((c) => `cliente:${c.chave}` === f.dados.cliente_id)).toBe(true)
      for (const m of JSON.stringify(f.dados).matchAll(/"pessoa:(ext-\d+)"/g)) expect(ativos.has(m[1]), m[1]).toBe(true)
    }
    const [a, b, c, d, e, s] = ORCAMENTOS_PARA_APROVAR.map((f) => f.dados)
    expect(a.opcoes[0].itens[0].destinos[0].cotacao.fornecedor_prazo_du).toBe(5)
    expect(b.opcoes.map((o) => o.prazo_dias)).toEqual([3, 4, null])
    expect(c.moeda).toBe('BRL')
    expect(d.total_manual).toBe('0.00')
    expect(e.previa).toBe(true)
    expect(s.opcoes[0].itens.every((i) => i.servico === 'interpretacao')).toBe(true)
  })

  // T-83 B5-2: a fixture das parcelas combinadas (o envelope recusaria qualquer outra forma).
  it('orc-ap7: empresa em 30/60/90, uma parcela por prazo, a última sem valor e as outras com 2 casas', () => {
    const f = ORCAMENTOS_PARA_APROVAR.find((x) => x.chave === 'orc-ap7')
    const cliente = CLIENTES.find((c) => `cliente:${c.chave}` === f.dados.cliente_id)
    expect(cliente.tipo).toBe('pj')
    expect(f.dados.condicao_pagamento).toBe('d306090')
    expect(f.parcelas.map((p) => p.numero)).toEqual([1, 2, 3])
    expect(f.parcelas.at(-1).valor).toBeNull()
    expect(f.parcelas.slice(0, -1).every((p) => /^\d+\.\d{2}$/.test(p.valor) && Number(p.valor) > 0)).toBe(true)
    expect(ORCAMENTOS_PARA_APROVAR.filter((x) => x.parcelas !== undefined).map((x) => x.chave)).toEqual(['orc-ap7'])
  })

  it('as parcelas lidas entram na comparação de idempotência só quando a fixture as tem', () => {
    const f = ORCAMENTOS_PARA_APROVAR.find((x) => x.chave === 'orc-ap7')
    const dados = resolverOrcamento(f, PESSOAS)
    const linhas = { ...linhasDoEnvio(dados, GRAVADO), id_legado: 'teste:orc-ap7' }
    const lidas = [
      { numero: 3, valor: null },
      { numero: 1, valor: 1000 },
      { numero: 2, valor: '1200.00' },
    ]
    expect(parcelasDoLido({ orcamento_parcelas: lidas })).toEqual([
      { numero: 1, valor: 1000 },
      { numero: 2, valor: '1200.00' },
      { numero: 3, valor: null },
    ])
    expect(mesmoOrcamento({ ...linhas, orcamento_parcelas: lidas }, dados, f.parcelas)).toBe(true)
    expect(mesmoOrcamento({ ...linhas, orcamento_parcelas: [] }, dados, f.parcelas)).toBe(false)
    expect(mesmoOrcamento({ ...linhas, orcamento_parcelas: lidas.slice(1) }, dados, f.parcelas)).toBe(false)
    expect(mesmoOrcamento({ ...linhas, orcamento_parcelas: [] }, dados, undefined)).toBe(true)
  })
})
