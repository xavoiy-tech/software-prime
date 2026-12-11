import { describe, expect, it } from 'vitest'
import type { EtapaParaAndamento, JobParaAndamento } from '../andamento'
import type { Perfil } from '../equipe'
import {
  acoesDaLiberacao,
  avisoNaLiberacao,
  comercialDoJobAusente,
  disponivelNoResumo,
  type EntradaDaDisponibilidade,
  type EntradaDoAviso,
  type EntradaDoDisponivel,
  ehJobDaCoordenacao,
  type JobParaLiberacao,
  jobDisponivelParaLiberar,
  jobParaLiberacao,
  mapaDeAusencia,
  PERFIS_DA_LIBERACAO,
  type PessoaParaAusencia,
  podeLiberar,
  podeLiberarNoResumo,
  podeMarcarDisponivel,
  podeReabrir,
  rotuloDoBotaoPronto,
  statusSemStandBy,
  todasAsEtapasConcluidas,
} from './liberacao'
import { aguardandoDocumentoFinal } from './resumo'

const etapa = (concluida: boolean, x: Partial<EtapaParaAndamento> = {}): EtapaParaAndamento => ({
  id: 'e1',
  etapaCod: 'TRD',
  itemId: 'i1',
  destinoId: null,
  cadeia: 1,
  ordem: 1,
  revisaoParalela: false,
  partes: [{ id: 'p1', executorId: 'ana', executorExterno: false, iniciada: concluida, pausada: false, concluida }],
  ...x,
})

const job = (etapas: EtapaParaAndamento[], x: Partial<JobParaAndamento> = {}): JobParaAndamento => ({
  etapas,
  liberado: false,
  cancelado: false,
  emStandBy: false,
  prontoMarcado: false,
  ...x,
})

const OUTROS_PERFIS: (Perfil | null)[] = ['comercial', 'financeiro', 'executor', null]

describe('podeMarcarDisponivel (R1 a R3)', () => {
  const pode = (j: JobParaAndamento, x: Partial<EntradaDoDisponivel> = {}) =>
    podeMarcarDisponivel({
      perfil: 'coordenacao',
      status: statusSemStandBy(j),
      prontoMarcado: j.prontoMarcado,
      liberado: j.liberado,
      cancelado: j.cancelado,
      desfeito: false,
      ...x,
    })

  it('coordenação com tudo concluído: sim', () => {
    expect(pode(job([etapa(true)]))).toBe(true)
  })

  it('job sem etapas (interpretação, apostilamento): sim', () => {
    expect(pode(job([]))).toBe(true)
  })

  it('em stand by com tudo concluído: sim (D4); com etapa aberta, não', () => {
    expect(pode(job([etapa(true)], { emStandBy: true }))).toBe(true)
    expect(pode(job([etapa(false)], { emStandBy: true }))).toBe(false)
  })

  it('etapa aberta, já marcado, cancelado, liberado ou desfeito: não', () => {
    expect(pode(job([etapa(false)]))).toBe(false)
    expect(pode(job([etapa(true)], { prontoMarcado: true }))).toBe(false)
    expect(pode(job([], { prontoMarcado: true }))).toBe(false)
    expect(pode(job([etapa(true)], { cancelado: true }))).toBe(false)
    expect(pode(job([etapa(true)], { liberado: true }))).toBe(false)
    expect(pode(job([etapa(true)]), { desfeito: true })).toBe(false)
  })

  it('os demais perfis: não', () => {
    for (const perfil of OUTROS_PERFIS) expect(pode(job([etapa(true)]), { perfil })).toBe(false)
  })
})

describe('rotuloDoBotaoPronto (D5)', () => {
  it('"Realizado" só em job sem etapas', () => {
    expect(rotuloDoBotaoPronto(true)).toBe('Disponível para liberar')
    expect(rotuloDoBotaoPronto(false)).toBe('Realizado')
  })
})

describe('todasAsEtapasConcluidas', () => {
  it('ignora etapa removida; sem etapas não há pendência', () => {
    expect(todasAsEtapasConcluidas([])).toBe(true)
    expect(todasAsEtapasConcluidas([etapa(true), etapa(false, { id: 'e2', removida: true })])).toBe(true)
    expect(todasAsEtapasConcluidas([etapa(true), etapa(false, { id: 'e2' })])).toBe(false)
  })
})

describe('jobDisponivelParaLiberar (R4, R6, R11)', () => {
  const base: EntradaDaDisponibilidade = {
    prontoMarcado: true,
    todasConcluidas: true,
    liberado: false,
    cancelado: false,
    desfeito: false,
    aguardandoDocumentoFinal: false,
  }
  const disponivel = (x: Partial<EntradaDaDisponibilidade> = {}) => jobDisponivelParaLiberar({ ...base, ...x })

  it('com o clique e tudo concluído: sim', () => {
    expect(disponivel()).toBe(true)
  })

  it('sem o clique, ou com etapa reaberta depois dele: não', () => {
    expect(disponivel({ prontoMarcado: false })).toBe(false)
    expect(disponivel({ todasConcluidas: false })).toBe(false)
  })

  it('orçamento prévio só com o documento final, recebido no job ou no orçamento', () => {
    const previa = (recebidoNoJobEm: string | null, recebidoNoOrcamentoEm: string | null) =>
      disponivel({
        aguardandoDocumentoFinal: aguardandoDocumentoFinal({
          previa: true,
          recebidoNoJobEm,
          recebidoNoOrcamentoEm,
        }),
      })
    expect(previa(null, null)).toBe(false)
    expect(previa('2026-12-08T12:00:00Z', null)).toBe(true)
    expect(previa(null, '2026-12-08T12:00:00Z')).toBe(true)
  })

  it('cancelado, desfeito ou já liberado: não', () => {
    expect(disponivel({ cancelado: true })).toBe(false)
    expect(disponivel({ desfeito: true })).toBe(false)
    expect(disponivel({ liberado: true })).toBe(false)
  })
})

describe('ehJobDaCoordenacao (T-164, resposta 6 da Fernanda)', () => {
  const dados = {
    pessoaId: 'f',
    atendenteDoClienteId: null as string | null,
    comercialDoJobAusente: false,
  }

  it('é dela quando o cliente é atendido por ela; atendido por outra pessoa, não', () => {
    expect(ehJobDaCoordenacao({ ...dados, atendenteDoClienteId: 'f' })).toBe(true)
    expect(ehJobDaCoordenacao({ ...dados, atendenteDoClienteId: 'l' })).toBe(false)
  })

  it('cliente que não é marcado como dela: não é dela, mesmo que o orçamento tenha sido feito por ela', () => {
    // O orçamento da consultora não entra mais na conta: sem atendente, nada.
    expect(ehJobDaCoordenacao({ ...dados, atendenteDoClienteId: null })).toBe(false)
  })

  it('o comercial ausente abre os jobs dele; presente, não', () => {
    const leo = { ...dados, atendenteDoClienteId: 'l' }
    expect(ehJobDaCoordenacao({ ...leo, comercialDoJobAusente: false })).toBe(false)
    expect(ehJobDaCoordenacao({ ...leo, comercialDoJobAusente: true })).toBe(true)
  })

  it('sem pessoa ou sem atendente: nulo não casa com nulo', () => {
    expect(ehJobDaCoordenacao({ ...dados, pessoaId: null })).toBe(false)
    expect(ehJobDaCoordenacao({ ...dados, pessoaId: null, atendenteDoClienteId: 'l' })).toBe(false)
    expect(ehJobDaCoordenacao({ ...dados, pessoaId: null, comercialDoJobAusente: true })).toBe(true)
  })
})

describe('comercialDoJobAusente (T-164)', () => {
  const equipe = new Map<string, PessoaParaAusencia>([
    ['leo', { perfil: 'comercial', ausente: true }],
    ['ana', { perfil: 'comercial', ausente: false }],
    ['fer', { perfil: 'coordenacao', ausente: true }],
    ['vie', { perfil: 'financeiro', ausente: true }],
  ])

  it('dono comercial ausente: sim; presente: não', () => {
    expect(comercialDoJobAusente({ donos: ['leo', null], equipe })).toBe(true)
    expect(comercialDoJobAusente({ donos: [null, 'leo'], equipe })).toBe(true)
    expect(comercialDoJobAusente({ donos: ['ana', 'ana'], equipe })).toBe(false)
  })

  it('a ausência de outro perfil não abre nada', () => {
    expect(comercialDoJobAusente({ donos: ['fer', 'vie'], equipe })).toBe(false)
  })

  it('sem donos ou dono fora do mapa: não', () => {
    expect(comercialDoJobAusente({ donos: [], equipe })).toBe(false)
    expect(comercialDoJobAusente({ donos: [null, null], equipe })).toBe(false)
    expect(comercialDoJobAusente({ donos: ['x'], equipe })).toBe(false)
  })
})

describe('mapaDeAusencia (T-164)', () => {
  const pessoa = (id: string, ativo: boolean, ausenteDe: string | null, ausenteAte: string | null) => ({
    id,
    perfil: 'comercial' as const,
    ativo,
    ausenteDe,
    ausenteAte,
  })
  const ausente = (id: string, dia: string, pessoas = [pessoa(id, true, '2026-12-20', '2027-01-05')]) =>
    comercialDoJobAusente({ donos: [id], equipe: mapaDeAusencia(pessoas, dia) })

  it('só está ausente dentro do período, com o primeiro e o último dia incluídos', () => {
    expect(ausente('a', '2026-12-19')).toBe(false)
    expect(ausente('a', '2026-12-20')).toBe(true)
    expect(ausente('a', '2027-01-01')).toBe(true)
    expect(ausente('a', '2027-01-05')).toBe(true)
    expect(ausente('a', '2027-01-06')).toBe(false)
  })

  it('sem período marcado não está ausente', () => {
    expect(ausente('a', '2026-12-25', [pessoa('a', true, null, null)])).toBe(false)
  })

  it('quem não está ativo não conta como ausente, mesmo com o período cobrindo o dia', () => {
    expect(ausente('b', '2026-12-25', [pessoa('b', false, '2026-12-20', '2027-01-05')])).toBe(false)
  })
})

describe('podeLiberar (R5)', () => {
  const pode = (perfil: Perfil | null, daCoordenadora = false, disponivel = true) =>
    podeLiberar({ perfil, disponivel, daCoordenadora })

  it('comercial libera o que está disponível', () => {
    expect(pode('comercial')).toBe(true)
    expect(pode('comercial', false, false)).toBe(false)
  })

  it('coordenação só libera os jobs dos clientes dela', () => {
    expect(pode('coordenacao')).toBe(false)
    expect(pode('coordenacao', true)).toBe(true)
    expect(pode('coordenacao', true, false)).toBe(false)
  })

  it('financeiro, executor e sem login não liberam', () => {
    for (const perfil of ['financeiro', 'executor', null] as const) expect(pode(perfil, true)).toBe(false)
  })
})

describe('podeReabrir (R10, D3)', () => {
  const base = { liberado: true, cancelado: false, desfeito: false, daCoordenadora: false }

  it('coordenação e comercial reabrem o job liberado', () => {
    expect(podeReabrir({ ...base, perfil: 'coordenacao' })).toBe(true)
    expect(podeReabrir({ ...base, perfil: 'comercial' })).toBe(true)
  })

  it('financeiro, executor e sem login não reabrem', () => {
    for (const perfil of ['financeiro', 'executor', null] as const) {
      expect(podeReabrir({ ...base, perfil })).toBe(false)
    }
  })

  it('só job liberado, nem cancelado nem desfeito', () => {
    expect(podeReabrir({ ...base, perfil: 'coordenacao', liberado: false })).toBe(false)
    expect(podeReabrir({ ...base, perfil: 'coordenacao', cancelado: true })).toBe(false)
    expect(podeReabrir({ ...base, perfil: 'coordenacao', desfeito: true })).toBe(false)
  })
})

describe('avisoNaLiberacao (R9)', () => {
  const base: EntradaDoAviso = {
    modo: 'nota',
    documentoFiscal: 'nf',
    clientePessoaFisica: false,
    valorCentavos: 50_000,
    notaEmitida: false,
  }
  const texto = (x: Partial<EntradaDoAviso> = {}) => avisoNaLiberacao({ ...base, ...x })?.texto ?? null

  it('empresa com nota ou invoice', () => {
    expect(texto()).toBe('Liberado ao cliente: emitir nota fiscal')
    expect(texto({ documentoFiscal: 'invoice' })).toBe('Liberado ao cliente: emitir invoice')
  })

  it('cliente mensal entra na nota do mês', () => {
    expect(texto({ modo: 'mensal' })).toBe('Liberado ao cliente: entra na nota do mês')
    expect(texto({ modo: 'mensal', documentoFiscal: 'invoice' })).toBe('Liberado ao cliente: entra na nota do mês')
  })

  it('sem aviso: pessoa física, sem emissão, antecipado, valor zero e nota já emitida', () => {
    const semAviso: Partial<EntradaDoAviso>[] = [
      { clientePessoaFisica: true },
      { documentoFiscal: 'sem' },
      { modo: 'antecipado' },
      { valorCentavos: 0 },
      { notaEmitida: true },
    ]
    for (const caso of semAviso) {
      expect(texto(caso)).toBeNull()
      if (!caso.modo) expect(texto({ modo: 'mensal', ...caso })).toBeNull()
    }
  })
})

describe('PERFIS_DA_LIBERACAO (quem chama cada função do banco)', () => {
  const todos: Perfil[] = ['coordenacao', 'comercial', 'financeiro', 'executor']
  const quem = (pode: (perfil: Perfil) => boolean) => todos.filter(pode)

  it('liberar e reabrir seguem podeLiberar e podeReabrir no job da coordenadora', () => {
    expect(quem((perfil) => podeLiberar({ perfil, disponivel: true, daCoordenadora: true }))).toEqual(
      PERFIS_DA_LIBERACAO.liberar_job,
    )
    const reabrir = { liberado: true, cancelado: false, desfeito: false, daCoordenadora: false }
    expect(quem((perfil) => podeReabrir({ perfil, ...reabrir }))).toEqual(PERFIS_DA_LIBERACAO.reabrir_job)
  })

  it('marcar disponível: só a coordenação', () => {
    expect(PERFIS_DA_LIBERACAO.marcar_disponivel_para_liberar).toEqual(['coordenacao'])
  })
})

describe('acoesDaLiberacao (o que a tela mostra)', () => {
  const extras = {
    aguardandoDocumentoFinal: false,
    atendenteDoClienteId: null as string | null,
    comercialDoJobAusente: false,
  }
  const para = (j: JobParaAndamento, x: Partial<typeof extras> = {}): JobParaLiberacao =>
    jobParaLiberacao(j, { ...extras, ...x })
  const concluido = [etapa(true)]

  it('tudo concluído, sem o clique: só a coordenação vê o botão', () => {
    const j = para(job(concluido))
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j })).toEqual({
      marcar: 'Disponível para liberar',
      disponivel: false,
      liberar: false,
      reabrir: false,
    })
    for (const perfil of OUTROS_PERFIS) {
      expect(acoesDaLiberacao({ perfil, pessoaId: 'x', job: j }).marcar).toBeNull()
    }
  })

  it('job sem etapas: o botão é "Realizado"', () => {
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: para(job([])) }).marcar).toBe('Realizado')
  })

  it('serviço em aberto: nenhum botão', () => {
    const a = acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: para(job([etapa(false)])) })
    expect(a.marcar).toBeNull()
    expect(a.disponivel).toBe(false)
  })

  it('depois do clique: o comercial libera; a coordenação só no job de cliente dela', () => {
    const j = para(job(concluido, { prontoMarcado: true }))
    expect(acoesDaLiberacao({ perfil: 'comercial', pessoaId: 'leo', job: j })).toMatchObject({
      marcar: null,
      disponivel: true,
      liberar: true,
    })
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'fernanda', job: j }).liberar).toBe(false)
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'leo', job: j }).liberar).toBe(false)
    expect(acoesDaLiberacao({ perfil: 'financeiro', pessoaId: 'vieira', job: j }).liberar).toBe(false)
  })

  it('a coordenação libera o job do cliente dela e o do comercial ausente, sempre depois do clique (T-164)', () => {
    const marcado = job(concluido, { prontoMarcado: true })
    const dela = para(marcado, { atendenteDoClienteId: 'fernanda' })
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'fernanda', job: dela }).liberar).toBe(true)
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'outra', job: dela }).liberar).toBe(false)
    const ausente = para(marcado, { comercialDoJobAusente: true })
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'fernanda', job: ausente }).liberar).toBe(true)
    // A ausência não adianta o clique e não tira nada do comercial (D5); financeiro e executor nunca.
    const semClique = para(job(concluido), { comercialDoJobAusente: true })
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'fernanda', job: semClique }).liberar).toBe(false)
    expect(acoesDaLiberacao({ perfil: 'comercial', pessoaId: 'leo', job: ausente }).liberar).toBe(true)
    expect(acoesDaLiberacao({ perfil: 'financeiro', pessoaId: 'v', job: ausente }).liberar).toBe(false)
    expect(acoesDaLiberacao({ perfil: 'executor', pessoaId: 'x', job: ausente }).liberar).toBe(false)
    // Liberado ou cancelado: nada, mesmo com a ausência.
    for (const x of [{ liberado: true }, { cancelado: true }]) {
      const j = para(job(concluido, { prontoMarcado: true, ...x }), { comercialDoJobAusente: true })
      expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'fernanda', job: j }).liberar).toBe(false)
    }
  })

  it('etapa reaberta depois do clique desfaz o "disponível" (R11)', () => {
    const j = para(job([etapa(false)], { prontoMarcado: true }))
    expect(acoesDaLiberacao({ perfil: 'comercial', pessoaId: 'leo', job: j }).liberar).toBe(false)
  })

  it('aguardando o documento final: marcado, mas sem botão de liberar (R6)', () => {
    const j = para(job(concluido, { prontoMarcado: true }), { aguardandoDocumentoFinal: true })
    expect(acoesDaLiberacao({ perfil: 'comercial', pessoaId: 'leo', job: j })).toMatchObject({
      disponivel: false,
      liberar: false,
    })
  })

  it('job em stand by pode ser marcado e liberado (D4)', () => {
    const marcar = para(job(concluido, { emStandBy: true }))
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: marcar }).marcar).toBe(
      'Disponível para liberar',
    )
    const liberar = para(job(concluido, { emStandBy: true, prontoMarcado: true }))
    expect(acoesDaLiberacao({ perfil: 'comercial', pessoaId: 'leo', job: liberar }).liberar).toBe(true)
  })

  it('liberado: reabrir para a coordenação e para o comercial; nenhum botão de marcar ou liberar', () => {
    const j = para(job(concluido, { prontoMarcado: true, liberado: true }))
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'c1', job: j })).toEqual({
      marcar: null,
      disponivel: false,
      liberar: false,
      reabrir: true,
    })
    expect(acoesDaLiberacao({ perfil: 'comercial', pessoaId: 'leo', job: j }).reabrir).toBe(true)
    expect(acoesDaLiberacao({ perfil: 'financeiro', pessoaId: 'v', job: j }).reabrir).toBe(false)
  })

  it('cancelado: nenhum botão', () => {
    const j = para(job(concluido, { prontoMarcado: true, cancelado: true }))
    expect(acoesDaLiberacao({ perfil: 'coordenacao', pessoaId: 'leo', job: j })).toEqual({
      marcar: null,
      disponivel: false,
      liberar: false,
      reabrir: false,
    })
  })
})

describe('liberação lida só pelo resumo (aba Orçamentos e avisos)', () => {
  const base = {
    prontoMarcado: true,
    liberado: false,
    cancelado: false,
    aguardandoDocumentoFinal: false,
    atendenteDoClienteId: null as string | null,
    comercialDoJobAusente: false,
  }

  it('marcado vale como tudo concluído (o banco desmarca quando volta serviço aberto)', () => {
    expect(disponivelNoResumo(base)).toBe(true)
    expect(disponivelNoResumo({ ...base, prontoMarcado: false })).toBe(false)
  })

  it('o aviso "pronto" usa o estado de agora: documento final que chegou depois libera o botão', () => {
    const quem = { perfil: 'comercial' as const, pessoaId: 'x' }
    expect(podeLiberarNoResumo({ ...quem, job: { ...base, aguardandoDocumentoFinal: true } })).toBe(false)
    expect(podeLiberarNoResumo({ ...quem, job: base })).toBe(true)
  })

  it('já liberado, cancelado ou sem o clique: sem botão', () => {
    const quem = { perfil: 'comercial' as const, pessoaId: 'x' }
    expect(podeLiberarNoResumo({ ...quem, job: { ...base, liberado: true } })).toBe(false)
    expect(podeLiberarNoResumo({ ...quem, job: { ...base, cancelado: true } })).toBe(false)
    expect(podeLiberarNoResumo({ ...quem, job: { ...base, prontoMarcado: false } })).toBe(false)
  })

  it('a coordenação só vê o botão no job dela: cliente atendido por ela ou comercial ausente', () => {
    expect(podeLiberarNoResumo({ perfil: 'coordenacao', pessoaId: 'fernanda', job: base })).toBe(false)
    expect(podeLiberarNoResumo({ perfil: 'coordenacao', pessoaId: 'leo', job: base })).toBe(false)
    const doCliente = { ...base, atendenteDoClienteId: 'fernanda' }
    expect(podeLiberarNoResumo({ perfil: 'coordenacao', pessoaId: 'fernanda', job: doCliente })).toBe(true)
    const ausente = { ...base, comercialDoJobAusente: true }
    expect(podeLiberarNoResumo({ perfil: 'coordenacao', pessoaId: 'fernanda', job: ausente })).toBe(true)
    expect(
      podeLiberarNoResumo({ perfil: 'coordenacao', pessoaId: 'fernanda', job: { ...ausente, prontoMarcado: false } }),
    ).toBe(false)
  })
})
