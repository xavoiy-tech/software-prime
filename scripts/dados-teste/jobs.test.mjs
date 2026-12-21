// Testes do bloco "jobs" (T-60), sem rede. Confere que as fixtures respeitam as regras do banco que dá para ver
// sem ele (toda etapa com parte, referências do próprio orçamento, pausa só iniciada), que os 10 casos de borda do
// Plano §10 estão presentes e que o SQL gerado é idempotente e não reescreve colunas protegidas. A gravação de
// verdade só se confere na homologação (ver o PR).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RAIZ } from './ambiente.mjs'
import {
  idDoOrcamento,
  idJob,
  lerResultado,
  linhasDoJob,
  linhasNoTotal,
  literal,
  pessoasDosJobs,
  sqlDosJobs,
  upsert,
} from './blocos/jobs.mjs'
import { PESSOAS_EQUIPE } from './fixtures/equipe.mjs'
import { EXTERNOS } from './fixtures/externos.mjs'
import { JOBS } from './fixtures/jobs.mjs'
import { ORCAMENTOS_DE_JOBS } from './fixtures/orcamentos.mjs'
import { uuidV5 } from './uuid.mjs'

const IDS = {
  pessoas: new Map(pessoasDosJobs().map((c) => [c, uuidV5(`pessoa-falsa:${c}`)])),
  orcamentos: new Map(ORCAMENTOS_DE_JOBS.map((o) => [o.chave, uuidV5(`orcamento-falso:${o.chave}`)])),
}
const linhas = () => JOBS.map((f) => linhasDoJob(f, IDS))
const porChave = Object.fromEntries(JOBS.map((f) => [f.chave, f]))
const orcamentoDe = (f) => ORCAMENTOS_DE_JOBS.find((o) => o.chave === f.orcamento)
const itemDe = (f, local) =>
  orcamentoDe(f)
    .dados.opcoes.flatMap((o) => o.itens)
    .find((i) => i.id === local)
const etapas = JOBS.flatMap((f) => f.etapas.map((e) => ({ f, e })))
const partes = etapas.flatMap(({ f, e }) => e.partes.map((p) => ({ f, e, p })))
const pessoaDe = (ref) => {
  const chave = ref.slice('pessoa:'.length)
  return PESSOAS_EQUIPE.find((p) => p.chave === chave) ?? EXTERNOS.find((x) => x.chave === chave)
}

/** Linha da pessoa (equipe tem os campos no topo; externo, em `pessoa`; sem tipo = EXT, como linhaPessoa). */
const dadosDe = (ref) => {
  const x = pessoaDe(ref)
  return x.pessoa ?? x
}

describe('referências das fixtures de jobs', () => {
  it('ids fixos: resolver de novo dá os mesmos, sem referência simbólica sobrando', () => {
    const a = JSON.stringify(linhas())
    expect(JSON.stringify(linhas())).toBe(a)
    expect(a).not.toMatch(/"pessoa:/)
    expect(new Set(JOBS.map((f) => idJob(f.chave))).size).toBe(JOBS.length)
  })

  it('pessoas citadas existem e as de partes estão ativas', () => {
    for (const c of pessoasDosJobs()) expect(pessoaDe(`pessoa:${c}`), c).toBeDefined()
    for (const { p } of partes) if (p.executor) expect(dadosDe(p.executor).ativo).toBe(true)
  })

  it('orçamento, opção, item, destino e arquivos são do próprio orçamento do job', () => {
    for (const f of JOBS) {
      const orc = orcamentoDe(f)
      expect(orc, f.chave).toBeDefined()
      expect(orc.dados.opcoes.some((o) => o.id === f.opcao)).toBe(true)
      for (const e of f.etapas) {
        const item = itemDe(f, e.item)
        expect(item, `${f.chave}:${e.chave}`).toBeDefined()
        if (e.destino) expect(item.destinos.some((d) => d.id === e.destino)).toBe(true)
        for (const p of e.partes) {
          for (const a of [...p.arquivos, ...Object.keys(p.palavrasPorArquivo)])
            expect(
              item.arquivos.some((x) => x.id === a),
              `${f.chave}:${e.chave}:${a}`,
            ).toBe(true)
          if (p.parcial) {
            const pc = f.parciais.find((x) => x.chave === p.parcial)
            expect(pc.item).toBe(e.item)
          }
        }
      }
      for (const pc of f.parciais) expect(itemDe(f, pc.item).arquivos.some((a) => a.id === pc.arquivo)).toBe(true)
    }
    const l = linhasDoJob(JOBS[0], IDS)
    expect(l.etapas[1].destino_id).toBe(idDoOrcamento('orc-j01', 'd1'))
  })

  it('pessoa ou orçamento ausente é erro claro', () => {
    expect(() => linhasDoJob(JOBS[0], { ...IDS, pessoas: new Map() })).toThrow(/pessoa de teste/)
    expect(() => linhasDoJob(JOBS[0], { ...IDS, orcamentos: new Map() })).toThrow(/orçamento de teste/)
  })

  it('siglas de etapa existem em tipos_etapa', () => {
    const sql = readFileSync(join(RAIZ, 'supabase', 'migrations', '20261206120000_equipe_interna.sql'), 'utf8')
    for (const { e } of etapas) expect(sql).toContain(`('${e.etapa_cod}',`)
  })
})

describe('regras do banco que valem para as fixtures', () => {
  it('toda etapa tem parte (D9); ordem única no job e número único na etapa', () => {
    for (const f of JOBS) {
      expect(new Set(f.etapas.map((e) => e.ordem)).size, f.chave).toBe(f.etapas.length)
      for (const e of f.etapas) {
        expect(e.partes.length, `${f.chave}:${e.chave}`).toBeGreaterThan(0)
        expect(new Set(e.partes.map((p) => p.numero)).size).toBe(e.partes.length)
      }
    }
  })

  it('pausa só em parte iniciada e não concluída; concluída_por só com conclusão; hora só com prazo', () => {
    for (const { p } of partes) {
      if (p.pausada) expect(p.iniciada_em && !p.concluida_em).toBeTruthy()
      if (p.concluida_por) expect(p.concluida_em).toBeTruthy()
      if (p.prazo_hora) expect(p.prazo).toBeTruthy()
    }
  })

  it('correção e rodada apontam para etapa anterior do mesmo job', () => {
    for (const f of JOBS)
      for (const e of f.etapas) {
        const ehCorrecao = e.origem === 'correcao' || e.origem === 'rodada'
        expect(ehCorrecao, `${f.chave}:${e.chave}`).toBe(e.correcao_de !== null)
        if (e.correcao_de) expect(f.etapas.find((x) => x.chave === e.correcao_de).ordem).toBeLessThan(e.ordem)
      }
  })

  it('números baixos (101+); um job ativo por orçamento; o desfeito libera o número para o ativo', () => {
    for (const f of JOBS) expect(f.numero).toBeGreaterThanOrEqual(101)
    const ativos = JOBS.filter((f) => !f.desfeita)
    expect(new Set(ativos.map((f) => f.numero)).size).toBe(ativos.length)
    expect(new Set(ativos.map((f) => f.orcamento)).size).toBe(ativos.length)
  })
})

describe('casos de borda do Plano §10 presentes', () => {
  const temParte = (f) => partes.some(f)

  it('(1) 2 destinos com preparação sem destino, parte sem executor e etapa concluída', () => {
    const j = porChave['job-01']
    expect(new Set(j.etapas.map((e) => e.destino).filter(Boolean)).size).toBe(2)
    expect(j.etapas.some((e) => e.destino === null)).toBe(true)
    expect(j.etapas.some((e) => e.partes.some((p) => p.executor === null))).toBe(true)
    expect(j.etapas.some((e) => e.partes.every((p) => p.concluida_em))).toBe(true)
  })

  it('(2) juramentada de cliente do exterior em R$, TRD por 3 arquivos, interno e externo, iniciada, pausada, priorizada, palavras por arquivo, ASS', () => {
    const j = porChave['job-02']
    expect(orcamentoDe(j).dados.moeda).toBe('BRL')
    const trd = j.etapas.find((e) => e.etapa_cod === 'TRD')
    expect(trd.partes.flatMap((p) => p.arquivos)).toHaveLength(3)
    const tipos = new Set(trd.partes.map((p) => dadosDe(p.executor).tipo ?? 'EXT'))
    expect(tipos).toEqual(new Set(['INT', 'EXT']))
    expect(trd.partes.some((p) => p.iniciada_em && !p.pausada)).toBe(true)
    expect(trd.partes.some((p) => p.pausada)).toBe(true)
    expect(trd.partes.some((p) => p.priorizada_em)).toBe(true)
    const prep = j.etapas.find((e) => e.etapa_cod === 'PR JUR')
    expect(Object.keys(prep.partes[0].palavrasPorArquivo)).toHaveLength(3)
    expect(j.etapas.some((e) => e.etapa_cod === 'ASS')).toBe(true)
  })

  it('(3) parciais PC1/PC2 de um arquivo replicadas na REV', () => {
    const j = porChave['job-03']
    expect(j.parciais.map((p) => p.numero)).toEqual([1, 2])
    expect(new Set(j.parciais.map((p) => p.arquivo)).size).toBe(1)
    const rev = j.etapas.find((e) => e.etapa_cod === 'REV')
    expect(rev.partes.map((p) => p.parcial)).toEqual(['pc1', 'pc2'])
  })

  it('(4) correção, rodada 2, REV com erros e etapa removida', () => {
    const j = porChave['job-04']
    expect(j.etapas.some((e) => e.origem === 'correcao' && e.etapa_cod === 'TRD')).toBe(true)
    expect(j.etapas.some((e) => e.origem === 'rodada' && e.rodada === 2 && e.etapa_cod === 'REV')).toBe(true)
    expect(j.etapas.some((e) => e.com_erros)).toBe(true)
    expect(j.etapas.some((e) => e.removida_em)).toBe(true)
  })

  it('(5-7) pronto, liberado, cancelado com motivo', () => {
    expect(porChave['job-05'].pronto_em).toBeTruthy()
    expect(porChave['job-06'].liberado_em).toBeTruthy()
    expect(porChave['job-07'].cancelado_em).toBeTruthy()
    expect(porChave['job-07'].motivo_cancelamento).toBeTruthy()
  })

  it('(8) aprovação desfeita e outro job ativo no mesmo orçamento', () => {
    const desfeito = JOBS.find((f) => f.desfeita)
    const ativo = JOBS.find((f) => !f.desfeita && f.orcamento === desfeito.orcamento)
    expect(ativo).toBeDefined()
    expect(ativo.numero).toBe(desfeito.numero)
  })

  it('(9) orçamento de valor zero', () => {
    expect(orcamentoDe(porChave['job-09']).dados.total_manual).toBe('0.00')
  })

  it('(10) os 4 tipos de evento com hora e conclusão sem início ao meio-dia de São Paulo', () => {
    const tipos = new Set(partes.flatMap(({ p }) => p.eventos.map((e) => e.tipo)))
    expect(tipos).toEqual(new Set(['iniciar', 'pausar', 'retomar', 'concluir']))
    expect(temParte(({ p }) => !p.iniciada_em && p.concluida_em?.endsWith('T15:00:00Z'))).toBe(true)
  })
})

describe('"Meus serviços" (T-79): job 111 do teste.executor', () => {
  const j = porChave['job-11']
  const abertas = j.etapas.flatMap((e) => e.partes.map((p) => ({ e, p }))).filter((x) => !x.p.concluida_em)
  const minhas = abertas.filter((x) => pessoaDe(x.p.executor)?.usuario === 'teste.executor')
  const arquivosDe = (e) => itemDe(j, e.item).arquivos.length
  const preparacaoAndando = minhas.filter((x) => x.e.etapa_cod.startsWith('PR') && x.p.iniciada_em)

  it('tem preparação iniciada com 3 arquivos e com 1, tradução inteira com 3, pausada e prioridade', () => {
    expect(preparacaoAndando.map((x) => arquivosDe(x.e)).sort()).toEqual([1, 3])
    expect(minhas.some((x) => x.e.etapa_cod === 'TRD' && !x.p.iniciada_em && arquivosDe(x.e) === 3)).toBe(true)
    expect(minhas.some((x) => x.p.pausada)).toBe(true)
    expect(minhas.some((x) => x.p.priorizada_em)).toBe(true)
  })

  it('prazos de hoje e de amanhã; a data acompanha o dia em que se semeia', () => {
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
    const prazos = minhas.map((x) => x.p.prazo)
    expect(prazos).toContain(hoje)
    expect(prazos.some((p) => p > hoje)).toBe(true)
  })
})

describe('stand by (T-73)', () => {
  const j = porChave['job-12']

  it('(12) job parado desde 01/12 com prazo de entrega, do cliente e partes abertas com prazo, e período anterior', () => {
    expect(j.standby.filter((s) => s.fim === null).map((s) => s.inicio)).toEqual(['2026-12-01'])
    expect(j.standby.some((s) => s.fim !== null && s.dias_uteis_parados > 0)).toBe(true)
    expect(j.prazo && j.prazo_cliente && j.prazo_hora).toBeTruthy()
    const abertas = j.etapas.flatMap((e) => e.partes).filter((p) => !p.concluida_em)
    expect(abertas.length).toBeGreaterThan(0)
    expect(abertas.every((p) => p.prazo)).toBe(true)
    const linhasDoStandBy = linhasDoJob(j, IDS)
    expect(linhasDoStandBy.historico[0].standby_id).toBe(linhasDoStandBy.standby[0].id)
  })

  it('semear de novo encerra o período que outra pessoa abriu antes de reabrir o de teste, sem apagar', () => {
    const sql = sqlDosJobs([linhasDoJob(j, IDS)])
    const encerra = sql.indexOf('update public.standby_periodos set fim = ')
    expect(encerra).toBeGreaterThan(0)
    expect(encerra).toBeLessThan(sql.indexOf('insert into public.standby_periodos'))
    expect(sql).not.toMatch(/\bdelete\b/i)
    expect(upsert('prazo_historico', linhasDoJob(j, IDS).historico[0])).toContain('on conflict (id) do nothing')
  })
})

describe('TJ (T-75): jobs 113 e 114', () => {
  const idiomaDe = (j) => itemDe(j, 'i1').destinos[0].idioma_destino

  it('(13) juramentada de espanhol com a ASS por fazer e sem número de TJ', () => {
    const j = porChave['job-13']
    expect(itemDe(j, 'i1').servico).toBe('juramentada')
    expect(idiomaDe(j)).toBe('es')
    expect(j.tjs).toEqual([])
    expect(j.etapas.find((e) => e.etapa_cod === 'TRD').partes[0].concluida_em).toBeNull()
    expect(j.etapas.some((e) => e.etapa_cod === 'ASS')).toBe(true)
  })

  it('(14) um número por arquivo, do juramentado da ASS; semear de novo retira sem apagar', () => {
    const j = porChave['job-14']
    expect(j.tjs.map((t) => t.ordem)).toEqual(itemDe(j, 'i1').arquivos.map((_a, n) => n + 1))
    const ass = j.etapas.find((e) => e.etapa_cod === 'ASS')
    expect(j.tjs.every((t) => t.juramentado === ass.partes[0].executor)).toBe(true)
    const l = linhasDoJob(j, IDS)
    expect(l.tjs[0].destino_id).toBe(idDoOrcamento('orc-j14', 'd1'))
    const sql = sqlDosJobs([l])
    expect(sql).toMatch(/update public\.tjs set removido_em = now\(\)/)
    expect(sql).not.toMatch(/\bdelete\b/i)
  })

  it('há juramentada de inglês com 3 arquivos sem TJ (job 102)', () => {
    const j = porChave['job-02']
    expect(idiomaDe(j)).toBe('en')
    expect(itemDe(j, 'i1').arquivos).toHaveLength(3)
    expect(j.tjs).toEqual([])
  })
})

describe('prazos (T-74): job 115', () => {
  const j = porChave['job-15']

  it('(15) fora do stand by e não liberado, com prazo de entrega, prazo ao cliente depois e partes abertas', () => {
    expect(j.standby).toEqual([])
    expect(j.liberado_em).toBeNull()
    expect(j.cancelado_em).toBeNull()
    expect(j.desfeita).toBeNull()
    expect(j.prazo && j.prazo_cliente && j.prazo_hora).toBeTruthy()
    expect(j.prazo_cliente >= j.prazo).toBe(true)
    const abertas = j.etapas.flatMap((e) => e.partes).filter((p) => !p.concluida_em)
    expect(abertas.length).toBeGreaterThan(0)
  })

  it('os prazos caem em dia útil e depois de hoje', () => {
    const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
    for (const d of [j.prazo, j.prazo_cliente]) {
      expect(d > hoje).toBe(true)
      expect([0, 6]).not.toContain(new Date(`${d}T12:00:00Z`).getUTCDay())
    }
  })

  it('semear de novo encerra o pedido que ficou pendente, sem apagar, depois de voltar os prazos', () => {
    const sql = sqlDosJobs([linhasDoJob(j, IDS)])
    const encerra = sql.indexOf("update public.prazo_historico set situacao = 'recusado'")
    expect(encerra).toBeGreaterThan(sql.indexOf('insert into public.jobs'))
    expect(sql.slice(encerra)).toContain(`where job_id = '${idJob(j.chave)}' and situacao = 'pendente'`)
    expect(sql).not.toMatch(/\bdelete\b/i)
    // só o job de prazos faz isso
    expect(sqlDosJobs([linhasDoJob(porChave['job-12'], IDS)])).not.toContain("set situacao = 'recusado'")
  })
})

describe('SQL gerado', () => {
  it('uma transação, com o job desfeito antes e protegido por "se ainda não existe"', () => {
    const sql = sqlDosJobs(linhas())
    expect(sql).toMatch(/^-- .*\nbegin;/)
    expect(sql.trimEnd().endsWith('commit;')).toBe(true)
    const desfeito = JOBS.find((f) => f.desfeita)
    const ativo = JOBS.find((f) => !f.desfeita && f.orcamento === desfeito.orcamento)
    const posDesfeito = sql.indexOf(`'${idJob(desfeito.chave)}'`)
    expect(posDesfeito).toBeGreaterThan(0)
    expect(posDesfeito).toBeLessThan(sql.indexOf(`'${idJob(ativo.chave)}'`))
    expect(sql).toContain(`if not exists (select 1 from public.jobs where id = '${idJob(desfeito.chave)}')`)
    expect(sql).toMatch(/update public\.jobs set numero = null, aprovacao_desfeita_em = /)
    expect(sql).toMatch(/update public\.job_etapas set desfeita_em = /)
    expect(sql).not.toMatch(/\bdelete\b/i)
  })

  it('a atualização nunca reescreve número, aprovação, ligação nem marcador', () => {
    const l = linhasDoJob(porChave['job-01'], IDS)
    const sql = upsert('jobs', l.job)
    const set = sql.slice(sql.indexOf('do update set'))
    for (const c of [
      'numero',
      'aprovado_em',
      'aprovado_por',
      'orcamento_id',
      'opcao_id',
      'id_legado',
      'aprovacao_desfeita',
    ])
      expect(set).not.toMatch(new RegExp(`\\b${c}\\b = excluded`))
    expect(set).toContain('is distinct from')
    expect(upsert('trabalho_eventos', l.eventos[0])).toContain('on conflict (id) do nothing')
  })

  it('literais: texto com aspas, nulo, booleano e inteiro; decimal recusado', () => {
    expect(literal("D'Ávila")).toBe("'D''Ávila'")
    expect(literal(null)).toBe('null')
    expect(literal(false)).toBe('false')
    expect(literal(108)).toBe('108')
    expect(() => literal(1.5)).toThrow()
  })

  it('total de linhas e leitura do resultado do psql', () => {
    const total = linhas().reduce((s, l) => s + linhasNoTotal(l), 0)
    expect(total).toBeGreaterThan(JOBS.length * 3)
    expect(lerResultado('{"criados" : 3, "atualizados" : 1}\n')).toEqual({ criados: 3, atualizados: 1 })
    expect(lerResultado('\n\n{"atualizados" : 2, "por_tabela" : {"jobs" : 2}}\n')).toEqual({
      atualizados: 2,
      por_tabela: { jobs: 2 },
    })
    expect(lerResultado('erro')).toBeNull()
  })
})
