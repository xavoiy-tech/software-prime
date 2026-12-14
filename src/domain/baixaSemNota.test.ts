import { describe, expect, it } from 'vitest'
import {
  baixaEmVigor,
  baixaSemNotaCabe,
  MOTIVO_DA_BAIXA_MAXIMO,
  MSG_BAIXA,
  MSG_MOTIVO_LONGO,
  PERFIS_DA_BAIXA_SEM_NOTA,
  PERFIS_DO_ESTORNO_DA_BAIXA,
  podeDarBaixaSemNota,
  podeEstornarBaixa,
  podeEstornarPagamento,
  rotuloDaSituacao,
  soPagosSemNota,
  validarBaixaSemNota,
} from './baixaSemNota'
import { criarCalendario } from './diasUteis'
import { type JobFinanceiro, saldoDoJob, situacaoFinanceira } from './financeiro'
import { MSG_DATA_MUITO_ANTIGA, MSG_DATA_NO_FUTURO, MSG_ESCOLHA_A_FORMA, MSG_INFORME_A_DATA } from './recebimentos'

const HOJE = '2026-12-10'
const cal = criarCalendario()
const brl = (centavos: number) => ({ centavos, moeda: 'BRL' as const })

/** Job base: PJ com nota fiscal, R$ 1.000,00, liberado em 07/12, sem nota e sem pagamento ("A faturar"). */
function job(extra: Partial<JobFinanceiro> = {}): JobFinanceiro {
  return {
    ativo: true,
    total: brl(100000),
    pagamentos: [],
    condicao: { modo: 'nota', dias: 30, foraOMes: false },
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    liberadoEm: '2026-12-07',
    nota: null,
    ...extra,
  }
}

const recusa = (mensagem: string) => ({ ok: false, mensagem })

describe('quem pode (resposta 3; P-168-06)', () => {
  it('só o financeiro dá baixa sem nota', () => {
    expect(PERFIS_DA_BAIXA_SEM_NOTA).toEqual(['financeiro'])
    expect(podeDarBaixaSemNota('financeiro')).toBe(true)
    expect(podeDarBaixaSemNota('coordenacao')).toBe(false)
    expect(podeDarBaixaSemNota('comercial')).toBe(false)
    expect(podeDarBaixaSemNota('executor')).toBe(false)
    expect(podeDarBaixaSemNota(null)).toBe(false)
    expect(podeDarBaixaSemNota(undefined)).toBe(false)
  })

  it('coordenação e financeiro estornam a baixa; comercial e executor não', () => {
    expect(PERFIS_DO_ESTORNO_DA_BAIXA).toEqual(['coordenacao', 'financeiro'])
    expect(podeEstornarBaixa('coordenacao')).toBe(true)
    expect(podeEstornarBaixa('financeiro')).toBe(true)
    expect(podeEstornarBaixa('comercial')).toBe(false)
    expect(podeEstornarBaixa('executor')).toBe(false)
    expect(podeEstornarBaixa(null)).toBe(false)
  })
})

describe('baixaSemNotaCabe (P-168-05)', () => {
  it('recusa job cancelado ou com aprovação desfeita', () => {
    expect(baixaSemNotaCabe(job({ ativo: false }))).toEqual(recusa(MSG_BAIXA.inativo))
  })

  it('recusa trabalho sem cobrança', () => {
    expect(baixaSemNotaCabe(job({ total: brl(0) }))).toEqual(recusa(MSG_BAIXA.semCobranca))
  })

  it('recusa pessoa física e cliente "sem emissão" (o pagamento entra pelo registro comum)', () => {
    expect(baixaSemNotaCabe(job({ clientePessoaFisica: true }))).toEqual(recusa(MSG_BAIXA.pessoaFisica))
    expect(baixaSemNotaCabe(job({ documentoFiscal: 'sem' }))).toEqual(recusa(MSG_BAIXA.semEmissao))
  })

  it('recusa job com nota em vigor, mesmo que só da 1ª parcela', () => {
    expect(baixaSemNotaCabe(job({ nota: { vencimento: '2027-01-07' } }))).toEqual(recusa(MSG_BAIXA.comNota))
    const so1aParcela = job({
      condicao: { modo: 'nota', dias: 30, foraOMes: false, parcelasDias: [30, 60, 90] },
      notas: [{ id: 'n1', parcelaNumero: 1, emissao: '2026-12-08', vencimento: null }],
      nota: { vencimento: null },
    })
    expect(baixaSemNotaCabe(so1aParcela)).toEqual(recusa(MSG_BAIXA.comNota))
  })

  it('as notas saem do próprio job: a lista `notas`, senão a `nota` (nada de contagem à parte)', () => {
    const notaUnica = { id: 'n1', parcelaNumero: null, emissao: '2026-12-08', vencimento: null }
    expect(baixaSemNotaCabe(job({ notas: [notaUnica], nota: null }))).toEqual(recusa(MSG_BAIXA.comNota))
    // Nota estornada não vem nas notas em vigor: o job volta a aceitar a baixa.
    expect(baixaSemNotaCabe(job({ notas: [], nota: null }))).toEqual({ ok: true })
  })

  it('recusa job que já tem baixa sem nota em vigor', () => {
    expect(baixaSemNotaCabe(job({ baixaSemNota: true }))).toEqual(recusa(MSG_BAIXA.jaPagoSemNota))
  })

  it('recusa empresa que não paga antes e ainda não foi liberada', () => {
    expect(baixaSemNotaCabe(job({ liberadoEm: null }))).toEqual(recusa(MSG_BAIXA.naoLiberado))
    expect(baixaSemNotaCabe(job({ liberadoEm: null, condicao: { modo: 'mensal', dias: 30, foraOMes: true } }))).toEqual(
      recusa(MSG_BAIXA.naoLiberado),
    )
  })

  it('a primeira recusa que servir vale, na ordem do banco', () => {
    expect(baixaSemNotaCabe(job({ ativo: false, total: brl(0), clientePessoaFisica: true }))).toEqual(
      recusa(MSG_BAIXA.inativo),
    )
    expect(baixaSemNotaCabe(job({ nota: { vencimento: null }, baixaSemNota: true, liberadoEm: null }))).toEqual(
      recusa(MSG_BAIXA.comNota),
    )
    expect(baixaSemNotaCabe(job({ baixaSemNota: true, liberadoEm: null }))).toEqual(recusa(MSG_BAIXA.jaPagoSemNota))
  })

  it('aceita job de empresa já liberado, com nota fiscal ou invoice', () => {
    expect(baixaSemNotaCabe(job())).toEqual({ ok: true })
    expect(baixaSemNotaCabe(job({ documentoFiscal: 'invoice' }))).toEqual({ ok: true })
  })

  it('aceita cliente que paga antes ainda não liberado, com e sem pagamento', () => {
    const antecipado = { modo: 'antecipado' as const, dias: null, foraOMes: false }
    expect(baixaSemNotaCabe(job({ condicao: antecipado, liberadoEm: null }))).toEqual({ ok: true })
    expect(baixaSemNotaCabe(job({ condicao: antecipado, liberadoEm: null, pagamentos: [brl(100000)] }))).toEqual({
      ok: true,
    })
  })

  it('aceita cliente mensal liberado', () => {
    expect(baixaSemNotaCabe(job({ condicao: { modo: 'mensal', dias: 30, foraOMes: true } }))).toEqual({ ok: true })
  })
})

describe('validarBaixaSemNota', () => {
  const base = { data: HOJE, forma: 'transferencia_pix', motivo: '', saldo: 100000, hoje: HOJE }

  it('data de hoje, com saldo e sem observação: o valor é o saldo e a observação fica nula', () => {
    expect(validarBaixaSemNota(base)).toEqual({
      ok: true,
      dados: { data: HOJE, forma: 'transferencia_pix', motivo: null, valor: 100000 },
    })
  })

  it('o valor é sempre o saldo (sem baixa parcial): pago R$ 400,00 de R$ 1.000,00 → R$ 600,00', () => {
    const saldo = saldoDoJob(job({ pagamentos: [brl(40000)] }))
    expect(saldo).toBe(60000)
    const r = validarBaixaSemNota({ ...base, saldo })
    expect(r.ok && r.dados.valor).toBe(60000)
  })

  it('data futura, vazia, inexistente ou muito antiga é recusada', () => {
    expect(validarBaixaSemNota({ ...base, data: '2026-12-11' })).toEqual({ ok: false, mensagens: [MSG_DATA_NO_FUTURO] })
    expect(validarBaixaSemNota({ ...base, data: '' })).toEqual({ ok: false, mensagens: [MSG_INFORME_A_DATA] })
    expect(validarBaixaSemNota({ ...base, data: '2026-02-30' })).toEqual({ ok: false, mensagens: [MSG_INFORME_A_DATA] })
    expect(validarBaixaSemNota({ ...base, data: '2002-12-10' })).toEqual({
      ok: false,
      mensagens: [MSG_DATA_MUITO_ANTIGA],
    })
  })

  it('sem forma com saldo é recusado', () => {
    expect(validarBaixaSemNota({ ...base, forma: ' ' })).toEqual({ ok: false, mensagens: [MSG_ESCOLHA_A_FORMA] })
  })

  it('saldo zero (já pago, só a marca): data e forma não são pedidas nem conferidas e voltam nulas', () => {
    const soAMarca = { ok: true, dados: { data: null, forma: null, motivo: null, valor: 0 } }
    expect(validarBaixaSemNota({ ...base, data: '', forma: '', saldo: 0 })).toEqual(soAMarca)
    expect(validarBaixaSemNota({ ...base, saldo: 0 })).toEqual(soAMarca)
    expect(validarBaixaSemNota({ ...base, data: '2027-01-04', saldo: 0 })).toEqual(soAMarca)
    expect(validarBaixaSemNota({ ...base, data: '2026-02-30', saldo: 0, motivo: ' ok ' })).toEqual({
      ok: true,
      dados: { data: null, forma: null, motivo: 'ok', valor: 0 },
    })
  })

  it('observação opcional: aparada; até 500 caracteres vale, 501 é recusado', () => {
    const r = validarBaixaSemNota({ ...base, motivo: '  cliente dispensou a nota  ' })
    expect(r.ok && r.dados.motivo).toBe('cliente dispensou a nota')
    expect(validarBaixaSemNota({ ...base, motivo: 'x'.repeat(MOTIVO_DA_BAIXA_MAXIMO) }).ok).toBe(true)
    expect(validarBaixaSemNota({ ...base, motivo: 'x'.repeat(MOTIVO_DA_BAIXA_MAXIMO + 1) })).toEqual({
      ok: false,
      mensagens: [MSG_MOTIVO_LONGO],
    })
    expect(validarBaixaSemNota({ ...base, motivo: '   ' })).toMatchObject({ ok: true, dados: { motivo: null } })
  })

  it('as mensagens vêm todas de uma vez, na ordem da janela', () => {
    expect(validarBaixaSemNota({ ...base, data: '2027-01-04', forma: '', motivo: 'x'.repeat(501) })).toEqual({
      ok: false,
      mensagens: [MSG_DATA_NO_FUTURO, MSG_ESCOLHA_A_FORMA, MSG_MOTIVO_LONGO],
    })
  })

  it('saldo negativo ou quebrado é erro de quem chama', () => {
    expect(() => validarBaixaSemNota({ ...base, saldo: -1 })).toThrow(RangeError)
    expect(() => validarBaixaSemNota({ ...base, saldo: 10.5 })).toThrow(RangeError)
  })
})

describe('como aparece (P-168-08)', () => {
  it('"Pago" com a baixa vira "Pago sem nota"; o resto fica igual', () => {
    expect(rotuloDaSituacao('Pago', true)).toBe('Pago sem nota')
    expect(rotuloDaSituacao('Pago', false)).toBe('Pago')
    expect(rotuloDaSituacao('Pago', undefined)).toBe('Pago')
    expect(rotuloDaSituacao('A faturar', true)).toBe('A faturar')
    expect(rotuloDaSituacao(null, true)).toBeNull()
  })

  it('o rótulo sai da situação do job: PJ liberado pago sem nota', () => {
    const pagoSemNota = job({ pagamentos: [brl(100000)], baixaSemNota: true })
    expect(rotuloDaSituacao(situacaoFinanceira(pagoSemNota, HOJE, cal), pagoSemNota.baixaSemNota)).toBe('Pago sem nota')
  })

  it('"Só pagos sem nota" filtra a lista mantendo a ordem', () => {
    const lista = [
      { id: 'a', baixaSemNota: true },
      { id: 'b' },
      { id: 'c', baixaSemNota: false },
      { id: 'd', baixaSemNota: true },
    ]
    expect(soPagosSemNota(lista).map((j) => j.id)).toEqual(['a', 'd'])
    expect(soPagosSemNota([])).toEqual([])
  })
})

describe('baixaEmVigor (leitura, parte 3)', () => {
  it('em vigor só com uma linha não estornada', () => {
    expect(baixaEmVigor([{ estornado_em: null }])).toBe(true)
    expect(baixaEmVigor([{ estornado_em: '2026-12-10T12:00:00Z' }, { estornado_em: null }])).toBe(true)
  })

  it('só estornadas, lista vazia ou ausente: não', () => {
    expect(baixaEmVigor([{ estornado_em: '2026-12-10T12:00:00Z' }])).toBe(false)
    expect(baixaEmVigor([])).toBe(false)
    expect(baixaEmVigor(null)).toBe(false)
    expect(baixaEmVigor(undefined)).toBe(false)
  })

  it('baixa estornada: o job volta a pedir nota ("A faturar")', () => {
    const estornada = job({ pagamentos: [], baixaSemNota: baixaEmVigor([{ estornado_em: '2026-12-10T12:00:00Z' }]) })
    expect(situacaoFinanceira(estornada, HOJE, cal)).toBe('A faturar')
    expect(baixaSemNotaCabe(estornada)).toEqual({ ok: true })
  })
})

describe('estorno de pagamento com baixa sem nota (T-168)', () => {
  it('com a baixa em vigor ninguém estorna pagamento do job; sem ela, coordenação e financeiro', () => {
    for (const perfil of ['coordenacao', 'financeiro'] as const) {
      expect(podeEstornarPagamento(perfil, false)).toBe(true)
      expect(podeEstornarPagamento(perfil, undefined)).toBe(true)
      expect(podeEstornarPagamento(perfil, true)).toBe(false)
    }
    expect(podeEstornarPagamento('comercial', false)).toBe(false)
    expect(podeEstornarPagamento('executor', false)).toBe(false)
    expect(podeEstornarPagamento(null, false)).toBe(false)
  })
})
