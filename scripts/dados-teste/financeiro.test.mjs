// Testes do bloco "financeiro" (T-83), sem rede. Confere que a fixture respeita as regras do banco que dá para ver
// sem ele (tudo em reais e sem cotação do dia, valores maiores que zero, custo e pagamento na mesma moeda e do mesmo
// fornecedor, partes e jobs que existem na fixture dos jobs, executor externo), a escolha da geração de cada
// lançamento e o SQL gerado. A gravação de verdade só se confere na homologação.
import { describe, expect, it } from 'vitest'
import {
  caminhoDoComprovante,
  caminhoDoPdf,
  GERACOES,
  geracaoAtual,
  idDaBaixaEstornada,
  idDaGeracao,
  idDaParcela,
  idDoRecebimentoDaBaixaEstornada,
  linhasNoTotal,
  sqlDoFinanceiro,
} from './blocos/financeiro.mjs'
import { EXTERNOS } from './fixtures/externos.mjs'
import {
  BAIXAS,
  BAIXAS_ESTORNADAS,
  COMPROVANTES,
  COPIAS,
  CUSTOS,
  METAS,
  NOTAS,
  PAGAMENTOS,
  PARCELAS,
  PENDENCIAS,
  RECEBIMENTOS,
} from './fixtures/financeiro.mjs'
import { JOBS } from './fixtures/jobs.mjs'
import { uuidV5 } from './uuid.mjs'

/** Decimal "123.45" → inteiro na escala dada, sem float. */
const escala = (texto, casas) => {
  const [inteira, fracao = ''] = texto.split('.')
  return BigInt(inteira) * 10n ** BigInt(casas) + BigInt(fracao.padEnd(casas, '0'))
}
const jobDaFixture = (chave) => JOBS.find((j) => j.chave === chave)
const comCopia = new Set(COPIAS.map((c) => c.job))

describe('fixture do financeiro', () => {
  it('tudo em reais: sem cotação do dia, sem valor em reais à parte, sem outra moeda (T-140)', () => {
    for (const l of [...RECEBIMENTOS, ...PAGAMENTOS]) {
      expect(l, l.chave).not.toHaveProperty('cotacao')
      expect(l, l.chave).not.toHaveProperty('valor_brl')
    }
    for (const l of [...PAGAMENTOS, ...CUSTOS]) expect(l.moeda, l.chave).toBe('BRL')
  })

  it('lançamentos maiores que zero; custo pode ser zero; meta no dia 1', () => {
    for (const l of [...NOTAS, ...RECEBIMENTOS, ...PAGAMENTOS]) expect(escala(l.valor, 2) > 0n).toBe(true)
    expect(CUSTOS.some((c) => escala(c.valor_manual, 2) === 0n)).toBe(true)
    for (const m of METAS) expect(m.mes.endsWith('-01')).toBe(true)
  })

  it('todo job usado existe na fixture e recebe a cópia da aprovação', () => {
    for (const x of [
      ...NOTAS,
      ...RECEBIMENTOS,
      ...PENDENCIAS,
      ...CUSTOS,
      ...COMPROVANTES,
      ...BAIXAS,
      ...BAIXAS_ESTORNADAS,
    ]) {
      expect(jobDaFixture(x.job), x.job).toBeTruthy()
      expect(comCopia.has(x.job), x.job).toBe(true)
    }
  })

  it('recebimento de nota é do mesmo job da nota', () => {
    for (const r of RECEBIMENTOS.filter((x) => x.nota)) {
      expect(NOTAS.find((n) => n.chave === r.nota)?.job).toBe(r.job)
    }
  })

  it('custo: parte de executor externo, igual ao fornecedor; pagamento do mesmo fornecedor e moeda', () => {
    const externos = new Set(EXTERNOS.map((e) => e.chave))
    for (const c of CUSTOS) {
      expect(externos.has(c.fornecedor), c.fornecedor).toBe(true)
      const etapa = jobDaFixture(c.job).etapas.find((e) => e.chave === c.parte[0])
      const parte = etapa?.partes.find((p) => p.numero === c.parte[1])
      expect(parte?.executor).toBe(`pessoa:${c.fornecedor}`)
      if (c.pagamento) {
        const p = PAGAMENTOS.find((x) => x.chave === c.pagamento)
        expect([p?.fornecedor, p?.moeda]).toEqual([c.fornecedor, c.moeda])
      }
    }
  })

  it('nada ligado aos logins de teste de permissão', () => {
    expect(
      JSON.stringify({ NOTAS, RECEBIMENTOS, PENDENCIAS, PAGAMENTOS, CUSTOS, PARCELAS, BAIXAS, BAIXAS_ESTORNADAS }),
    ).not.toMatch(/rls/)
  })

  it('baixa sem nota (T-168): job de empresa com nota, sem nota emitida, liberado ou que paga antes, e quitado', () => {
    const jobsComNota = new Set(NOTAS.map((n) => n.job))
    for (const b of [...BAIXAS, ...BAIXAS_ESTORNADAS]) {
      const copia = COPIAS.find((c) => c.job === b.job)
      expect(jobsComNota.has(b.job), b.chave).toBe(false)
      expect(Boolean(jobDaFixture(b.job)?.liberado_em) || copia?.condicao === 'avista', b.chave).toBe(true)
    }
    expect(new Set(BAIXAS.map((b) => b.job)).size).toBe(BAIXAS.length) // uma em vigor por job
    for (const b of BAIXAS) {
      const copia = COPIAS.find((c) => c.job === b.job)
      const pagos = RECEBIMENTOS.filter((r) => r.job === b.job)
      // Quitado: o pagamento da baixa é o saldo inteiro; só a marca, o job já estava pago.
      expect(
        pagos.reduce((s, r) => s + escala(r.valor, 2), 0n),
        b.chave,
      ).toBe(escala(copia.valor, 2))
      if (b.recebimento) expect(RECEBIMENTOS.find((r) => r.chave === b.recebimento)?.job).toBe(b.job)
      if (b.motivo !== null) expect(b.motivo.trim().length > 0 && b.motivo.length <= 500).toBe(true)
    }
    for (const b of BAIXAS_ESTORNADAS) {
      expect(b.motivoEstorno.trim()).not.toBe('')
      expect(b.estornadaEm > b.criadaEm).toBe(true)
      expect(escala(b.valor, 2)).toBe(escala(COPIAS.find((c) => c.job === b.job).valor, 2))
    }
  })

  it('parcelas (T-83 B2): job liberado com cópia em 30/60/90, números 1..n, dias crescentes, soma = valor do job', () => {
    for (const job of new Set(PARCELAS.map((p) => p.job))) {
      const copia = COPIAS.find((c) => c.job === job)
      expect(copia?.condicao, job).toBe('d306090')
      expect(jobDaFixture(job)?.liberado_em, job).toBeTruthy()
      const doJob = PARCELAS.filter((p) => p.job === job)
      expect(doJob.map((p) => p.numero)).toEqual(doJob.map((_, i) => i + 1))
      expect(doJob.map((p) => p.dias)).toEqual([30, 60, 90])
      for (const p of doJob) expect(escala(p.valor, 2) > 0n).toBe(true)
      expect(doJob.reduce((s, p) => s + escala(p.valor, 2), 0n)).toBe(escala(copia.valor, 2))
    }
  })
})

describe('geracaoAtual', () => {
  const t = 'recebimentos'
  const g = (n) => idDaGeracao(t, 'rec-01', n)
  it('sem nada gravado: a geração 0, nova', () => {
    expect(geracaoAtual(t, 'rec-01', new Map())).toEqual({ id: g(0), nova: true })
  })
  it('geração 0 em vigor: ela mesma (rodar duas vezes não duplica)', () => {
    expect(geracaoAtual(t, 'rec-01', new Map([[g(0), true]]))).toEqual({ id: g(0), nova: false })
  })
  it('geração 0 estornada: a 1, nova', () => {
    expect(geracaoAtual(t, 'rec-01', new Map([[g(0), false]]))).toEqual({ id: g(1), nova: true })
  })
  it('todas usadas: erro', () => {
    const todas = new Map(Array.from({ length: GERACOES }, (_, n) => [g(n), false]))
    expect(() => geracaoAtual(t, 'rec-01', todas)).toThrow()
  })
})

describe('sqlDoFinanceiro', () => {
  const pessoas = new Map(['ext-01', 'ext-02', 'eq-01', 'eq-04'].map((c) => [c, uuidV5(`pessoa-falsa:${c}`)]))
  const atual = (tabela, chave) => idDaGeracao(tabela, chave, 0)
  const sql = sqlDoFinanceiro({ pessoas, atual })

  it('uma transação, com o resultado', () => {
    expect(sql.startsWith('-- Gerado')).toBe(true)
    expect(sql).toMatch(/^begin;$/m)
    expect(sql).toMatch(/^commit;$/m)
    expect(sql).toContain("'criados'")
  })

  it('não apaga nada', () => expect(sql).not.toMatch(/\bdelete\b|\btruncate\b/i))

  it('cópia só em job sem cópia; inserções idempotentes', () => {
    expect(sql).toContain('and j.orcamento_aprovado is null')
    expect(sql.match(/on conflict/g)?.length).toBe(linhasNoTotal() - COPIAS.length - COMPROVANTES.length)
  })

  it('caminhos dos arquivos fixos e no formato AAAA/<uuid>.<ext>', () => {
    expect(caminhoDoPdf('nota-01')).toMatch(/^\d{4}\/[0-9a-f-]{36}\.pdf$/)
    expect(caminhoDoComprovante('job-06')).toMatch(/^\d{4}\/[0-9a-f-]{36}\.png$/)
    expect(sql).toContain(caminhoDoPdf('nota-01'))
    expect(sql).toContain(caminhoDoComprovante('job-06'))
  })

  it('cópia com a condição trocada só onde a fixture pede; parcela só sem outra vigente', () => {
    expect(sql.match(/jsonb_set\(public\.orcamento_copia/g)?.length).toBe(COPIAS.filter((c) => c.condicao).length)
    expect(sql).toContain("'{orcamento,condicao_pagamento}', to_jsonb('d306090'::text)")
    for (const p of PARCELAS) expect(sql).toContain(idDaParcela(p))
    expect(sql.match(/insert into public\.job_parcelas/g)?.length).toBe(PARCELAS.length)
    expect(sql).toContain('and substituida_em is null')
  })

  it('baixas sem nota (T-168): em vigor só sem outra baixa nem nota; a estornada nasce estornada, com o pagamento', () => {
    expect(sql.match(/insert into public\.baixas_sem_nota/g)?.length).toBe(BAIXAS.length + BAIXAS_ESTORNADAS.length)
    for (const b of BAIXAS) expect(sql).toContain(idDaGeracao('baixas_sem_nota', b.chave, 0))
    expect(sql).toContain('from public.baixas_sem_nota where job_id')
    for (const b of BAIXAS_ESTORNADAS) {
      expect(sql).toContain(idDaBaixaEstornada(b))
      expect(sql).toContain(idDoRecebimentoDaBaixaEstornada(b))
    }
    // Depois dos recebimentos: a baixa aponta para o pagamento que gravou.
    expect(sql.indexOf('insert into public.baixas_sem_nota')).toBeGreaterThan(
      sql.indexOf('insert into public.recebimentos'),
    )
  })

  it('pessoa que falta: erro claro', () => {
    expect(() => sqlDoFinanceiro({ pessoas: new Map(), atual })).toThrow(/falta a pessoa de teste (eq|ext)-0\d/)
  })
})
