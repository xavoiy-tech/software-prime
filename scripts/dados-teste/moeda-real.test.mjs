// Testes do script que passa a homologação para reais (T-140), sem rede: confere só o SQL gerado.
import { describe, expect, it } from 'vitest'
import { GATILHOS, sqlMoedaReal } from './moeda-real.mjs'

describe('sqlMoedaReal', () => {
  const sql = sqlMoedaReal()

  it('uma transação, que grava (commit) ou desfaz (simulação)', () => {
    expect(sql).toMatch(/^begin;$/m)
    expect(sql).toMatch(/^commit;$/m)
    const simulado = sqlMoedaReal({ aplicar: false })
    expect(simulado).toMatch(/^rollback;$/m)
    expect(simulado).not.toMatch(/^commit;$/m)
  })

  it('não apaga nada', () => expect(sql).not.toMatch(/\bdelete\b|\btruncate\b|\bdrop (table|column|constraint)\b/i))

  it('cada gatilho de proteção desligado é religado antes do fim', () => {
    for (const [tabela, gatilho] of GATILHOS) {
      const desliga = sql.indexOf(`alter table public.${tabela} disable trigger ${gatilho};`)
      const liga = sql.indexOf(`alter table public.${tabela} enable trigger ${gatilho};`)
      expect(desliga, gatilho).toBeGreaterThan(0)
      expect(liga, gatilho).toBeGreaterThan(desliga)
      expect(liga, gatilho).toBeLessThan(sql.indexOf('commit;'))
    }
  })

  it('confere no fim que não sobrou nada fora do real e que cotação e valor em reais ficaram vazios', () => {
    expect(sql).toContain('Ainda há registro fora do real')
    expect(sql).toContain("udt_name = 'moeda'")
    expect(sql).toContain('cotacao = null, valor_brl = null')
  })

  it('o valor do recebimento e do pagamento passa a ser o valor em reais que já estava gravado', () => {
    expect(sql.match(/set valor = coalesce\(valor_brl, valor\), moeda = 'BRL'/g)).toHaveLength(2)
  })
})
