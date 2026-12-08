// Testes do bloco "financeiro" (T-83), sem rede. Confere que a fixture respeita as regras do banco que dá para ver
// sem ele (valor em reais = valor × cotação, valores maiores que zero, custo e pagamento na mesma moeda e do mesmo
// fornecedor, partes e jobs que existem na fixture dos jobs, executor externo), a escolha da geração de cada
// lançamento e o SQL gerado. A gravação de verdade só se confere na homologação.
import { describe, expect, it } from 'vitest'
import {
  caminhoDoComprovante,
  caminhoDoPdf,
  GERACOES,
  geracaoAtual,
  idDaGeracao,
  linhasNoTotal,
  sqlDoFinanceiro,
} from './blocos/financeiro.mjs'
import { EXTERNOS } from './fixtures/externos.mjs'
import {
  COMPROVANTES,
  COPIAS,
  CUSTOS,
  METAS,
  NOTAS,
  PAGAMENTOS,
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
/** round(valor × cotação, 2), meio para cima (valores positivos). */
const emReais = (valor, cotacao) => (escala(valor, 2) * escala(cotacao, 4) + 5000n) / 10000n

const jobDaFixture = (chave) => JOBS.find((j) => j.chave === chave)
const comCopia = new Set(COPIAS.map((c) => c.job))

describe('fixture do financeiro', () => {
  it('valor em reais = valor × cotação, arredondado como o banco', () => {
    for (const l of [...RECEBIMENTOS, ...PAGAMENTOS].filter((x) => x.cotacao)) {
      expect(escala(l.valor_brl, 2)).toBe(emReais(l.valor, l.cotacao))
    }
  })

  it('lançamentos maiores que zero; custo pode ser zero; meta no dia 1', () => {
    for (const l of [...NOTAS, ...RECEBIMENTOS, ...PAGAMENTOS]) expect(escala(l.valor, 2) > 0n).toBe(true)
    expect(CUSTOS.some((c) => escala(c.valor_manual, 2) === 0n)).toBe(true)
    for (const m of METAS) expect(m.mes.endsWith('-01')).toBe(true)
  })

  it('todo job usado existe na fixture e recebe a cópia da aprovação', () => {
    for (const x of [...NOTAS, ...RECEBIMENTOS, ...PENDENCIAS, ...CUSTOS, ...COMPROVANTES]) {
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
    expect(JSON.stringify({ NOTAS, RECEBIMENTOS, PENDENCIAS, PAGAMENTOS, CUSTOS })).not.toMatch(/rls/)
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
  const pessoas = new Map(['ext-01', 'ext-02'].map((c) => [c, uuidV5(`pessoa-falsa:${c}`)]))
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

  it('pessoa que falta: erro claro', () => {
    expect(() => sqlDoFinanceiro({ pessoas: new Map(), atual })).toThrow(/ext-01/)
  })
})
