import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  argumentosDaAusencia,
  ausenteNoDia,
  MSG_AUSENCIA_DATAS_PELA_METADE,
  MSG_AUSENCIA_FIM_ANTES_DO_INICIO,
  MSG_AUSENCIA_FIM_NO_PASSADO,
  PERFIS_DA_AUSENCIA,
  situacaoDaAusencia,
  textoDoPeriodoDeAusencia,
  validarPeriodoDeAusencia,
} from './ausencia'

const ferias = { de: '2026-12-20', ate: '2027-01-05' }
const semAusencia = { de: null, ate: null }

describe('quem marca a ausência', () => {
  it('só a coordenação', () => {
    expect(PERFIS_DA_AUSENCIA).toEqual(['coordenacao'])
  })
})

describe('ausenteNoDia', () => {
  it('vale do primeiro ao último dia, inclusive; antes e depois, não', () => {
    expect(ausenteNoDia(ferias, '2026-12-19')).toBe(false)
    expect(ausenteNoDia(ferias, '2026-12-20')).toBe(true)
    expect(ausenteNoDia(ferias, '2026-12-31')).toBe(true)
    expect(ausenteNoDia(ferias, '2027-01-05')).toBe(true)
    expect(ausenteNoDia(ferias, '2027-01-06')).toBe(false)
  })

  it('período de um dia só vale naquele dia', () => {
    const umDia = { de: '2026-12-24', ate: '2026-12-24' }
    expect(ausenteNoDia(umDia, '2026-12-23')).toBe(false)
    expect(ausenteNoDia(umDia, '2026-12-24')).toBe(true)
    expect(ausenteNoDia(umDia, '2026-12-25')).toBe(false)
  })

  it('sem período, ou com só uma das datas, não vale em dia nenhum', () => {
    expect(ausenteNoDia(semAusencia, '2026-12-25')).toBe(false)
    expect(ausenteNoDia({ de: '2026-12-20', ate: null }, '2026-12-25')).toBe(false)
    expect(ausenteNoDia({ de: null, ate: '2027-01-05' }, '2026-12-25')).toBe(false)
  })

  it('a virada do ano não atrapalha', () => {
    expect(ausenteNoDia(ferias, '2027-01-01')).toBe(true)
  })
})

describe('validarPeriodoDeAusencia', () => {
  const hoje = '2026-12-11'

  it('período no futuro, em andamento ou de um dia: vale', () => {
    expect(validarPeriodoDeAusencia(ferias, hoje)).toBeNull()
    expect(validarPeriodoDeAusencia({ de: '2026-12-01', ate: '2026-12-11' }, hoje)).toBeNull()
    expect(validarPeriodoDeAusencia({ de: '2026-12-11', ate: '2026-12-11' }, hoje)).toBeNull()
  })

  it('os dois em branco é retirar a ausência: vale', () => {
    expect(validarPeriodoDeAusencia(semAusencia, hoje)).toBeNull()
  })

  it('só uma das datas: recusa', () => {
    expect(validarPeriodoDeAusencia({ de: '2026-12-20', ate: null }, hoje)).toBe(MSG_AUSENCIA_DATAS_PELA_METADE)
    expect(validarPeriodoDeAusencia({ de: null, ate: '2026-12-20' }, hoje)).toBe(MSG_AUSENCIA_DATAS_PELA_METADE)
  })

  it('fim antes do início: recusa', () => {
    expect(validarPeriodoDeAusencia({ de: '2026-12-20', ate: '2026-12-19' }, hoje)).toBe(
      MSG_AUSENCIA_FIM_ANTES_DO_INICIO,
    )
  })

  it('fim no passado: recusa (a ausência de ontem já acabou)', () => {
    expect(validarPeriodoDeAusencia({ de: '2026-12-01', ate: '2026-12-10' }, hoje)).toBe(MSG_AUSENCIA_FIM_NO_PASSADO)
  })

  it('data que não existe: recusa', () => {
    expect(validarPeriodoDeAusencia({ de: '2026-02-30', ate: '2026-03-02' }, hoje)).toMatch(/datas válidas/)
  })
})

describe('situacaoDaAusencia e texto', () => {
  it('agora, futura, encerrada e sem ausência', () => {
    expect(situacaoDaAusencia(ferias, '2026-12-11')).toBe('futura')
    expect(situacaoDaAusencia(ferias, '2026-12-20')).toBe('agora')
    expect(situacaoDaAusencia(ferias, '2027-01-05')).toBe('agora')
    expect(situacaoDaAusencia(ferias, '2027-01-06')).toBe('encerrada')
    expect(situacaoDaAusencia(semAusencia, '2026-12-11')).toBeNull()
  })

  it('o período em português', () => {
    expect(textoDoPeriodoDeAusencia(ferias)).toBe('de 20/12/2026 a 05/01/2027')
  })
})

describe('argumentosDaAusencia', () => {
  it('marcar manda as duas datas', () => {
    expect(argumentosDaAusencia('p1', ferias)).toEqual({ p_pessoa_id: 'p1', p_de: '2026-12-20', p_ate: '2027-01-05' })
  })

  it('retirar manda as duas chaves como nulo explícito (a função do banco não tem valor padrão)', () => {
    const args = argumentosDaAusencia('p1', semAusencia)
    expect(Object.keys(args).sort()).toEqual(['p_ate', 'p_de', 'p_pessoa_id'])
    expect(args.p_de).toBeNull()
    expect(args.p_ate).toBeNull()
  })

  it('período pela metade vira retirar, nunca meia data', () => {
    expect(argumentosDaAusencia('p1', { de: '2026-12-20', ate: null })).toEqual({
      p_pessoa_id: 'p1',
      p_de: null,
      p_ate: null,
    })
  })

  it('a função do banco não tem valor padrão nas datas', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../supabase/migrations/20261211220000_ausencia_por_periodo.sql'),
      'utf-8',
    )
    expect(sql).toContain('create function public.definir_ausencia(p_pessoa_id uuid, p_de date, p_ate date)')
  })
})

describe('o banco diz as mesmas frases', () => {
  it('definir_ausencia (migração) tem as frases do domínio', () => {
    const sql = readFileSync(
      resolve(__dirname, '../../supabase/migrations/20261211220000_ausencia_por_periodo.sql'),
      'utf-8',
    )
    for (const t of [MSG_AUSENCIA_DATAS_PELA_METADE, MSG_AUSENCIA_FIM_ANTES_DO_INICIO, MSG_AUSENCIA_FIM_NO_PASSADO]) {
      expect(sql).toContain(`'${t}'`)
    }
  })
})
