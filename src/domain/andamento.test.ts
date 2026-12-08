import { describe, expect, it } from 'vitest'
import {
  andamentoDoJob,
  type EtapaParaAndamento,
  etapaAlocada,
  etapaAnteriorDoCodigo,
  etapaConcluida,
  etapasAtuais,
  finalizacaoSeguinte,
  type JobParaAndamento,
  jobAtrasado,
  mesmoGrupo,
  type ParteParaAndamento,
  situacaoNaColunaDoExecutor,
  statusDoJob,
  statusParaConsultor,
} from './andamento'

let seq = 0
function parte(o: Partial<ParteParaAndamento> = {}): ParteParaAndamento {
  return {
    id: `p${++seq}`,
    executorId: 'ex1',
    executorExterno: false,
    iniciada: false,
    pausada: false,
    concluida: false,
    ...o,
  }
}
interface OpEtapa {
  id?: string
  item?: string
  destino?: string | null
  cadeia?: number
  ordem?: number
  paralela?: boolean
  removida?: boolean
  partes?: ParteParaAndamento[]
}
function et(cod: string, o: OpEtapa = {}): EtapaParaAndamento {
  return {
    id: o.id ?? `${cod}-${++seq}`,
    etapaCod: cod,
    itemId: o.item ?? 'i1',
    destinoId: o.destino === undefined ? 'd1' : o.destino,
    cadeia: o.cadeia ?? 0,
    ordem: o.ordem ?? 0,
    revisaoParalela: o.paralela ?? false,
    removida: o.removida,
    partes: o.partes ?? [parte()],
  }
}
/** Lista de etapas com `ordem` crescente na ordem dada. */
function lista(...es: EtapaParaAndamento[]): EtapaParaAndamento[] {
  return es.map((e, i) => ({ ...e, ordem: e.ordem || i + 1 }))
}
const feita = () => parte({ concluida: true })
const cods = (es: EtapaParaAndamento[]) => es.map((e) => e.etapaCod)
function job(etapas: EtapaParaAndamento[], o: Partial<JobParaAndamento> = {}): JobParaAndamento {
  return { etapas, liberado: false, cancelado: false, emStandBy: false, prontoMarcado: false, ...o }
}

describe('etapaConcluida e etapaAlocada (R1, R2)', () => {
  it('concluída quando todas as partes estão concluídas', () => {
    expect(etapaConcluida(et('TRD', { partes: [feita(), feita()] }))).toBe(true)
    expect(etapaConcluida(et('TRD', { partes: [feita(), parte()] }))).toBe(false)
  })
  it('etapa sem partes não é concluída nem alocada e não lança erro', () => {
    const e = et('TRD', { partes: [] })
    expect(etapaConcluida(e)).toBe(false)
    expect(etapaAlocada(e)).toBe(false)
  })
  it('alocada quando toda parte está concluída ou tem executor', () => {
    expect(etapaAlocada(et('TRD', { partes: [parte(), parte({ executorId: null, concluida: true })] }))).toBe(true)
    expect(etapaAlocada(et('TRD', { partes: [parte(), parte({ executorId: null })] }))).toBe(false)
  })
})

describe('etapasAtuais (R3, R4)', () => {
  it('cadeia simples: só a TRD; com TRD concluída, só a REV', () => {
    expect(cods(etapasAtuais(lista(et('TRD'), et('REV'), et('FIN'))))).toEqual(['TRD'])
    expect(cods(etapasAtuais(lista(et('TRD', { partes: [feita()] }), et('REV'), et('FIN'))))).toEqual(['REV'])
  })
  it('parte concluída libera a próxima', () => {
    const com = lista(et('TRD', { partes: [feita(), parte(), parte()] }), et('REV'))
    expect(cods(etapasAtuais(com))).toEqual(['TRD', 'REV'])
    const sem = lista(et('TRD', { partes: [parte(), parte(), parte()] }), et('REV'))
    expect(cods(etapasAtuais(sem))).toEqual(['TRD'])
  })
  it('revisão em paralelo entra junto; a FIN seguinte não entra sem paralelo', () => {
    expect(cods(etapasAtuais(lista(et('TRD'), et('REV', { paralela: true }), et('FIN'))))).toEqual(['TRD', 'REV'])
    expect(cods(etapasAtuais(lista(et('TRD'), et('REV', { paralela: true }), et('FIN', { paralela: true }))))).toEqual([
      'TRD',
      'REV',
      'FIN',
    ])
  })
  it('seguinte não paralela cuja anterior não tem parte concluída não entra', () => {
    expect(cods(etapasAtuais(lista(et('TRD'), et('REV'))))).toEqual(['TRD'])
  })
  it('duas cadeias: cada uma mostra a sua etapa atual', () => {
    const l = lista(
      et('TRD', { item: 'i1', cadeia: 0 }),
      et('REV', { item: 'i1', cadeia: 0 }),
      et('TRD', { item: 'i2', cadeia: 1, destino: 'd2', partes: [feita()] }),
      et('REV', { item: 'i2', cadeia: 1, destino: 'd2' }),
    )
    expect(cods(etapasAtuais(l))).toEqual(['TRD', 'REV'])
  })
  it('mesmo arquivo: só a REV ORG; concluída, passa para a TRD do item seguinte', () => {
    const revOrg = et('REV ORG', { item: 'i1', cadeia: 0, destino: null })
    const trd2 = et('TRD', { item: 'i2', cadeia: 0, destino: null })
    expect(cods(etapasAtuais(lista(revOrg, trd2)))).toEqual(['REV ORG'])
    const concluida = { ...revOrg, partes: [feita()] }
    expect(cods(etapasAtuais(lista(concluida, trd2)))).toEqual(['TRD'])
  })
  it('versão dupla: a etapa 2 só aparece quando a 1 termina', () => {
    const a = et('TRD', { item: 'i1', cadeia: 0, destino: null })
    const b = et('TRD', { item: 'i2', cadeia: 0, destino: null })
    expect(etapasAtuais(lista(a, b)).map((e) => e.id)).toEqual([a.id])
    expect(etapasAtuais(lista({ ...a, partes: [feita()] }, b)).map((e) => e.id)).toEqual([b.id])
  })
  it('vários destinos: a preparação aberta segura os dois; depois cada destino anda sozinho', () => {
    const prep = et('PR JUR', { destino: null })
    const trdPt = et('TRD', { destino: 'pt' })
    const revPt = et('REV', { destino: 'pt' })
    const trdEs = et('TRD', { destino: 'es' })
    const revEs = et('REV', { destino: 'es' })
    expect(cods(etapasAtuais(lista(prep, trdPt, revPt, trdEs, revEs)))).toEqual(['PR JUR'])
    const prepOk = { ...prep, partes: [feita()] }
    expect(cods(etapasAtuais(lista(prepOk, trdPt, revPt, trdEs, revEs)))).toEqual(['TRD', 'TRD'])
    const ptAndou = { ...trdPt, partes: [feita()] }
    const r = etapasAtuais(lista(prepOk, ptAndou, revPt, trdEs, revEs))
    expect(cods(r)).toEqual(['REV', 'TRD'])
    expect(r.map((e) => e.id)).toEqual([revPt.id, trdEs.id])
  })
  it('preparação com parte concluída e a TRD seguinte: as duas entram (não confere o destino)', () => {
    const prep = et('PR JUR', { destino: null, partes: [feita(), parte()] })
    const trd = et('TRD', { destino: 'pt' })
    expect(cods(etapasAtuais(lista(prep, trd)))).toEqual(['PR JUR', 'TRD'])
  })
  it('etapa removida é ignorada; entrada fora de ordem é ordenada; lista vazia dá vazio', () => {
    const removida = et('TRD', { removida: true, ordem: 1 })
    const rev = et('REV', { ordem: 2 })
    expect(etapasAtuais([removida, rev]).map((e) => e.id)).toEqual([rev.id])
    const a = et('TRD', { ordem: 1 })
    const b = et('REV', { ordem: 2 })
    expect(etapasAtuais([b, a]).map((e) => e.id)).toEqual([a.id])
    expect(etapasAtuais([])).toEqual([])
  })
  it('um item e um destino explícito: mesmo resultado do ramo simples', () => {
    const l = lista(et('TRD', { partes: [feita(), parte()] }), et('REV'), et('FIN'))
    expect(cods(etapasAtuais(l))).toEqual(['TRD', 'REV'])
  })
  it('correção inserida depois da etapa concluída com erro vira a atual', () => {
    const trd = et('TRD', { ordem: 1, partes: [feita()] })
    const rev = et('REV', { ordem: 3 })
    const correcao = et('TRD', { ordem: 2 })
    expect(etapasAtuais([trd, rev, correcao]).map((e) => e.id)).toEqual([correcao.id])
  })
  it('não altera a entrada', () => {
    const l = lista(et('TRD'), et('REV'))
    const copia = JSON.stringify(l)
    etapasAtuais(l)
    expect(JSON.stringify(l)).toBe(copia)
  })
})

describe('statusDoJob (R5, R6)', () => {
  const abertas = () => lista(et('TRD'), et('REV'))

  it('liberado vence tudo; cancelado; stand by acima de ALC e siglas', () => {
    expect(statusDoJob(job(abertas(), { liberado: true })).codigo).toBe('LIB')
    expect(statusDoJob(job(abertas(), { cancelado: true })).codigo).toBe('CANCELADO')
    expect(statusDoJob(job(abertas(), { emStandBy: true })).codigo).toBe('STBY')
    const semExec = lista(et('TRD', { partes: [parte({ executorId: null })] }))
    expect(statusDoJob(job(semExec, { emStandBy: true })).codigo).toBe('STBY')
    expect(statusDoJob(job(abertas(), { liberado: true, emStandBy: true })).codigo).toBe('LIB')
  })
  it('ALC: nenhuma etapa com executor', () => {
    const l = lista(
      et('TRD', { partes: [parte({ executorId: null })] }),
      et('REV', { partes: [parte({ executorId: null })] }),
    )
    const s = statusDoJob(job(l))
    expect(s).toEqual({ codigo: 'ALC', tipo: 'a_alocar', etapasAtuais: [] })
  })
  it('todas alocadas (inclusive as futuras) sai de ALC e vira a sigla da etapa atual', () => {
    const l = abertas()
    const s = statusDoJob(job(l))
    expect(s.codigo).toBe('TRD')
    expect(s.tipo).toBe('em_producao')
    expect(s.etapasAtuais).toEqual([l[0].id])
  })
  it('falta executor numa etapa futura: continua ALC', () => {
    const l = lista(et('TRD'), et('REV', { partes: [parte({ executorId: null })] }))
    expect(statusDoJob(job(l)).codigo).toBe('ALC')
  })
  it('sai de ALC ao iniciar uma parte, mesmo com outras etapas sem executor (bug 7)', () => {
    const l = lista(
      et('TRD', { partes: [parte({ iniciada: true })] }),
      et('REV', { partes: [parte({ executorId: null })] }),
    )
    expect(statusDoJob(job(l)).codigo).toBe('TRD')
  })
  it('sai de ALC ao concluir uma parte, mesmo com outras etapas sem executor', () => {
    const l = lista(et('TRD', { partes: [feita(), parte()] }), et('REV', { partes: [parte({ executorId: null })] }))
    expect(statusDoJob(job(l)).codigo).toBe('TRD/REV')
  })
  it('volta para ALC se o executor for retirado antes de qualquer parte começar', () => {
    const p = parte()
    const l = lista(et('TRD', { partes: [p] }), et('REV'))
    expect(statusDoJob(job(l)).codigo).toBe('TRD')
    const retirado = lista(et('TRD', { partes: [{ ...p, executorId: null }] }), et('REV'))
    expect(statusDoJob(job(retirado)).codigo).toBe('ALC')
  })
  it('parte concluída sem executor (migração) conta como alocada', () => {
    const l = lista(et('TRD', { partes: [parte({ executorId: null, concluida: true })] }), et('REV'))
    expect(statusDoJob(job(l)).codigo).toBe('REV')
  })
  it('job sem etapas: "—" e não ALC', () => {
    expect(statusDoJob(job([]))).toEqual({ codigo: '—', tipo: 'sem_etapas', etapasAtuais: [] })
    expect(statusDoJob(job([et('TRD', { removida: true })])).tipo).toBe('sem_etapas')
  })
  it('job sem etapas marcado como "Realizado" fica PRONTO (T-84 R3)', () => {
    const pronto = { codigo: 'PRONTO', tipo: 'pronto', etapasAtuais: [] }
    expect(statusDoJob(job([], { prontoMarcado: true }))).toEqual(pronto)
    expect(statusDoJob(job([et('TRD', { removida: true })], { prontoMarcado: true }))).toEqual(pronto)
    expect(statusDoJob(job([], { prontoMarcado: true, emStandBy: true })).tipo).toBe('stand_by')
  })
  it('etapa aberta depois do clique volta para a sigla (T-84 R11)', () => {
    const l = lista(et('TRD', { partes: [feita()] }))
    const s = statusDoJob(job([...l, et('REV', { ordem: 2 })], { prontoMarcado: true }))
    expect(s.tipo).not.toBe('pronto')
  })
  it('todas concluídas: PRONTO; correção nova aberta depois volta para a sigla', () => {
    const l = lista(et('TRD', { partes: [feita()] }), et('REV', { partes: [feita()] }))
    expect(statusDoJob(job(l))).toEqual({ codigo: 'PRONTO', tipo: 'pronto', etapasAtuais: [] })
    const corr = et('TRD', { ordem: 3 })
    const s = statusDoJob(job([...l, corr]))
    expect(s.codigo).toBe('TRD')
    expect(s.etapasAtuais).toEqual([corr.id])
  })
  it('siglas repetidas somem e seguem a ordem da lista', () => {
    const l = lista(et('TRD', { destino: 'pt' }), et('TRD', { destino: 'es' }))
    expect(statusDoJob(job(l)).codigo).toBe('TRD')
    const m = lista(et('REV', { destino: 'pt' }), et('TRD', { destino: 'es' }))
    expect(statusDoJob(job(m)).codigo).toBe('REV/TRD')
  })
  it('etapasAtuais vem vazio em STBY, ALC, LIB e PRONTO', () => {
    expect(statusDoJob(job(abertas(), { emStandBy: true })).etapasAtuais).toEqual([])
    expect(statusDoJob(job(abertas(), { liberado: true })).etapasAtuais).toEqual([])
  })
})

describe('statusParaConsultor (R7)', () => {
  const st = (tipo: Parameters<typeof statusParaConsultor>[0]['tipo'], codigo = 'X') =>
    ({ codigo, tipo, etapasAtuais: [] }) as Parameters<typeof statusParaConsultor>[0]
  it('traduz cada status', () => {
    expect(statusParaConsultor(st('liberado'), null, false)).toEqual({ rotulo: 'Liberado', dica: '' })
    expect(statusParaConsultor(st('cancelado'), null, false)).toEqual({ rotulo: 'Cancelado', dica: '' })
    expect(statusParaConsultor(st('pronto'), null, true)).toEqual({ rotulo: 'Disponível para liberar', dica: '' })
  })
  it('PRONTO sem o clique da coordenação ainda é Em andamento (T-84 R4)', () => {
    expect(statusParaConsultor(st('pronto'), null, false)).toEqual({ rotulo: 'Em andamento', dica: '' })
  })
  it('job sem etapas com o clique é Disponível para liberar (T-84 R3)', () => {
    const status = statusDoJob(job([], { prontoMarcado: true }))
    expect(statusParaConsultor(status, null, true).rotulo).toBe('Disponível para liberar')
  })
  it('stand by leva o motivo na dica; sem motivo, dica vazia', () => {
    expect(statusParaConsultor(st('stand_by'), 'Cliente pediu pausa', false)).toEqual({
      rotulo: 'Stand by',
      dica: 'Cliente pediu pausa',
    })
    expect(statusParaConsultor(st('stand_by'), undefined, true)).toEqual({ rotulo: 'Stand by', dica: '' })
  })
  it('ALC, siglas e "—" viram Em andamento, sem vazar a sigla', () => {
    for (const [tipo, codigo] of [
      ['a_alocar', 'ALC'],
      ['em_producao', 'TRD/REV'],
      ['sem_etapas', '—'],
    ] as const) {
      const r = statusParaConsultor(st(tipo, codigo), null, false)
      expect(r).toEqual({ rotulo: 'Em andamento', dica: '' })
      expect(r.rotulo).not.toContain(codigo)
    }
  })
})

describe('situacaoNaColunaDoExecutor e andamentoDoJob (R8)', () => {
  const sit = (e: EtapaParaAndamento) => situacaoNaColunaDoExecutor(e, [e])
  it('parte sem executor: faltaAlocar e nenhum executor', () => {
    expect(sit(et('TRD', { partes: [parte({ executorId: null })] }))).toMatchObject({
      faltaAlocar: true,
      executores: [],
      estado: 'atual',
    })
  })
  it('iniciada: em andamento; pausada: pausado; só alocada: na fila', () => {
    expect(sit(et('TRD', { partes: [parte({ iniciada: true })] })).executores).toEqual([
      { executorId: 'ex1', situacao: 'em andamento' },
    ])
    expect(sit(et('TRD', { partes: [parte({ iniciada: true, pausada: true })] })).executores[0].situacao).toBe(
      'pausado',
    )
    expect(sit(et('TRD', { partes: [parte()] })).executores[0].situacao).toBe('na fila')
  })
  it('externo sem início: em andamento; externo pausado: pausado', () => {
    expect(sit(et('TRD', { partes: [parte({ executorExterno: true })] })).executores[0].situacao).toBe('em andamento')
    expect(sit(et('TRD', { partes: [parte({ executorExterno: true, pausada: true })] })).executores[0].situacao).toBe(
      'pausado',
    )
  })
  it('dois executores em estados diferentes: duas linhas na ordem; o mesmo executor aparece uma vez', () => {
    const e = et('TRD', {
      partes: [
        parte({ executorId: 'b' }),
        parte({ executorId: 'a', iniciada: true }),
        parte({ executorId: 'b', pausada: true }),
        parte({ executorId: 'a', pausada: true }),
      ],
    })
    expect(sit(e).executores).toEqual([
      { executorId: 'b', situacao: 'pausado' },
      { executorId: 'a', situacao: 'em andamento' },
    ])
  })
  it('mistura: um executor e uma parte sem executor', () => {
    const e = et('TRD', { partes: [parte(), parte({ executorId: null })] })
    expect(sit(e)).toMatchObject({ faltaAlocar: true, executores: [{ executorId: 'ex1', situacao: 'na fila' }] })
  })
  it('partes concluídas não contam; etapa toda concluída vira concluida sem executores', () => {
    const e = et('TRD', { partes: [feita(), parte({ executorId: 'z' })] })
    expect(sit(e).executores).toEqual([{ executorId: 'z', situacao: 'na fila' }])
    expect(sit(e).totalPartes).toBe(2)
    expect(sit(et('TRD', { partes: [feita(), feita()] }))).toEqual({
      estado: 'concluida',
      executores: [],
      faltaAlocar: false,
      totalPartes: 2,
    })
  })
  it('etapa fora das atuais: aguardando', () => {
    const a = et('TRD')
    const b = et('REV')
    expect(situacaoNaColunaDoExecutor(b, [a]).estado).toBe('aguardando')
  })
  it('andamentoDoJob junta o status e a situação de cada etapa, com `alocada` conforme R2', () => {
    const trd = et('TRD', { id: 't', partes: [parte({ iniciada: true })] })
    const rev = et('REV', { id: 'r', partes: [parte({ executorId: null })] })
    const fin = et('FIN', { id: 'f', removida: true })
    const a = andamentoDoJob(job(lista(trd, rev, fin)))
    expect(a.status.codigo).toBe('TRD')
    expect(a.porEtapa.get('t')).toMatchObject({ estado: 'atual', alocada: true })
    expect(a.porEtapa.get('r')).toMatchObject({ estado: 'aguardando', alocada: false, faltaAlocar: true })
    expect(a.porEtapa.has('f')).toBe(false)
  })
})

describe('jobAtrasado (R9)', () => {
  const base = { hoje: '2026-12-10', liberado: false, cancelado: false, emStandBy: false }
  it('prazo ontem: atrasado; hoje e amanhã: não', () => {
    expect(jobAtrasado({ ...base, prazo: '2026-12-09' })).toBe(true)
    expect(jobAtrasado({ ...base, prazo: '2026-12-10' })).toBe(false)
    expect(jobAtrasado({ ...base, prazo: '2026-12-11' })).toBe(false)
  })
  it('sem prazo: não', () => {
    expect(jobAtrasado({ ...base, prazo: null })).toBe(false)
    expect(jobAtrasado({ ...base, prazo: undefined })).toBe(false)
  })
  it('stand by, liberado ou cancelado com prazo passado: não', () => {
    expect(jobAtrasado({ ...base, prazo: '2026-12-01', emStandBy: true })).toBe(false)
    expect(jobAtrasado({ ...base, prazo: '2026-12-01', liberado: true })).toBe(false)
    expect(jobAtrasado({ ...base, prazo: '2026-12-01', cancelado: true })).toBe(false)
  })
})

describe('ajudantes de cadeia (R10)', () => {
  it('mesmoGrupo: item igual e destino diferente é falso', () => {
    expect(mesmoGrupo(et('TRD', { destino: 'pt' }), et('REV', { destino: 'es' }))).toBe(false)
    expect(mesmoGrupo(et('TRD', { destino: 'pt' }), et('REV', { destino: 'pt' }))).toBe(true)
    expect(mesmoGrupo(et('TRD', { item: 'i1' }), et('REV', { item: 'i2' }))).toBe(false)
  })
  it('finalizacaoSeguinte acha a FIN depois da REV e para se antes aparecer TRD ou REV', () => {
    const rev = et('REV')
    const fin = et('FIN')
    expect(finalizacaoSeguinte(lista(et('TRD'), rev, fin), rev)).toMatchObject({ id: fin.id })
    const trd2 = et('TRD')
    expect(finalizacaoSeguinte(lista(rev, trd2, et('FIN')), rev)).toBeNull()
    const rev2 = et('REV')
    expect(finalizacaoSeguinte(lista(rev, rev2, et('FIN')), rev)).toBeNull()
  })
  it('finalizacaoSeguinte ignora etapas de outro grupo', () => {
    const rev = et('REV', { destino: 'pt' })
    const outraTrd = et('TRD', { destino: 'es' })
    const fin = et('FIN', { destino: 'pt' })
    expect(finalizacaoSeguinte(lista(rev, outraTrd, fin), rev)).toMatchObject({ id: fin.id })
  })
  it('etapaAnteriorDoCodigo acha a TRD do mesmo grupo e ignora a de outro destino', () => {
    const trdPt = et('TRD', { destino: 'pt' })
    const trdEs = et('TRD', { destino: 'es' })
    const rev = et('REV', { destino: 'pt' })
    const l = lista(trdPt, trdEs, rev)
    expect(etapaAnteriorDoCodigo(l, rev, 'TRD')).toMatchObject({ id: trdPt.id })
    expect(etapaAnteriorDoCodigo(lista(trdEs, rev), rev, 'TRD')).toBeNull()
  })
  it('ignoram etapas removidas', () => {
    const rev = et('REV')
    const finRemovida = et('FIN', { removida: true })
    const fin = et('FIN')
    expect(finalizacaoSeguinte(lista(rev, finRemovida, fin), rev)).toMatchObject({ id: fin.id })
    expect(finalizacaoSeguinte(lista(rev, finRemovida), rev)).toBeNull()
    const revRemovida = et('REV', { removida: true })
    expect(finalizacaoSeguinte(lista(rev, revRemovida, fin), rev)).toMatchObject({ id: fin.id })
    const trdRemovida = et('TRD', { removida: true })
    const trd = et('TRD')
    const rev2 = et('REV')
    expect(etapaAnteriorDoCodigo(lista(trd, trdRemovida, rev2), rev2, 'TRD')).toMatchObject({ id: trd.id })
    expect(etapaAnteriorDoCodigo(lista(trdRemovida, rev2), rev2, 'TRD')).toBeNull()
  })
  it('etapa sem partes: faltaAlocar', () => {
    const e = et('TRD', { partes: [] })
    expect(situacaoNaColunaDoExecutor(e, [e]).faltaAlocar).toBe(true)
  })
})
