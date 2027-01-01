import { describe, expect, it } from 'vitest'
import {
  type AvisoLista,
  contarNaoLidos,
  frasePorAviso,
  haQuantoTempo,
  idsNaoLidos,
  marcarComoLidos,
  mesclarAviso,
  ordenarAvisos,
  podeAbrirJobDoAviso,
  rotuloContador,
} from './avisos'
import { formatarDinheiro } from './formato'

describe('"Abrir job" no aviso (T-124 R3)', () => {
  it('o executor nunca abre o job inteiro; os outros perfis abrem', () => {
    expect(podeAbrirJobDoAviso('executor')).toBe(false)
    for (const perfil of ['coordenacao', 'comercial', 'financeiro'] as const) {
      expect(podeAbrirJobDoAviso(perfil)).toBe(true)
    }
  })
})

function aviso(p: Partial<AvisoLista> = {}): AvisoLista {
  return {
    id: 'a1',
    tipo: 'aprovado',
    texto: null,
    dados: {},
    valor: null,
    moeda: null,
    criadoEm: '2026-12-06T12:00:00Z',
    lidoEm: null,
    jobId: 'j1',
    jobNumero: 1234,
    clienteNome: 'Acme',
    etapaCod: null,
    criadoPorNome: null,
    ...p,
  }
}

describe('aviso "pronto" (T-84)', () => {
  it('diz que o job está disponível para liberar', () => {
    const f = frasePorAviso(aviso({ tipo: 'pronto' }))
    expect(f.corpo).toBe('está disponível para liberar ao cliente')
  })

  it('job já liberado: a frase não diz mais que está disponível', () => {
    const f = frasePorAviso(aviso({ tipo: 'pronto' }), { liberado: true, aguardandoDocumentoFinal: true })
    expect(f.corpo).toBe('foi liberado ao cliente')
  })

  it('job de orçamento prévio que ainda espera o documento final não diz que já pode ser entregue', () => {
    const f = frasePorAviso(aviso({ tipo: 'pronto' }), { aguardandoDocumentoFinal: true })
    expect(f.corpo).toBe('está marcado como disponível, mas aguarda o documento final')
  })
})

describe('contagem', () => {
  it('conta só os não lidos', () => {
    expect(contarNaoLidos([aviso(), aviso({ id: 'b', lidoEm: '2026-12-06T13:00:00Z' }), aviso({ id: 'c' })])).toBe(2)
    expect(contarNaoLidos([])).toBe(0)
  })
  it('rótulo do sino', () => {
    expect(rotuloContador(0)).toBe('')
    expect(rotuloContador(-3)).toBe('')
    expect(rotuloContador(7)).toBe('7')
    expect(rotuloContador(99)).toBe('99')
    expect(rotuloContador(100)).toBe('99+')
  })
  it('ids dos não lidos', () => {
    expect(idsNaoLidos([aviso({ id: 'x' }), aviso({ id: 'y', lidoEm: '2026-12-06T13:00:00Z' })])).toEqual(['x'])
  })
})

describe('ordem e mescla', () => {
  it('mais novo primeiro, empate pelo id', () => {
    const l = ordenarAvisos([
      aviso({ id: 'b', criadoEm: '2026-12-06T10:00:00Z' }),
      aviso({ id: 'c', criadoEm: '2026-12-06T12:00:00Z' }),
      aviso({ id: 'a', criadoEm: '2026-12-06T12:00:00Z' }),
    ])
    expect(l.map((x) => x.id)).toEqual(['a', 'c', 'b'])
  })
  it('mescla troca o mesmo id e respeita o limite', () => {
    const base = [aviso({ id: 'a' }), aviso({ id: 'b', criadoEm: '2026-12-06T10:00:00Z' })]
    const r = mesclarAviso(base, aviso({ id: 'b', criadoEm: '2026-12-06T10:00:00Z', lidoEm: '2026-12-06T11:00:00Z' }))
    expect(r).toHaveLength(2)
    expect(r[1].lidoEm).not.toBeNull()
    expect(base[1].lidoEm).toBeNull()
    expect(mesclarAviso(base, aviso({ id: 'n', criadoEm: '2026-12-07T00:00:00Z' }), 2).map((x) => x.id)).toEqual([
      'n',
      'a',
    ])
  })
  it('marca como lidos sem mudar quem já foi lido', () => {
    const l = [aviso({ id: 'a' }), aviso({ id: 'b', lidoEm: '2026-12-06T09:00:00Z' }), aviso({ id: 'c' })]
    const todos = marcarComoLidos(l, '2026-12-07T00:00:00Z')
    expect(todos.map((x) => x.lidoEm)).toEqual(['2026-12-07T00:00:00Z', '2026-12-06T09:00:00Z', '2026-12-07T00:00:00Z'])
    expect(marcarComoLidos(l, '2026-12-07T00:00:00Z', ['c'])[0].lidoEm).toBeNull()
  })
})

describe('há quanto tempo', () => {
  const agora = new Date('2026-12-06T15:00:00Z')
  it('minutos, horas e data', () => {
    expect(haQuantoTempo('2026-12-06T14:59:40Z', agora)).toBe('agora')
    expect(haQuantoTempo('2026-12-06T14:55:00Z', agora)).toBe('há 5 min')
    expect(haQuantoTempo('2026-12-06T12:00:00Z', agora)).toBe('há 3 h')
    expect(haQuantoTempo('2026-12-04T15:30:00Z', agora)).toBe('04/12/2026 12:30')
    expect(haQuantoTempo('lixo', agora)).toBe('')
  })
  it('virada do dia usa o fuso de São Paulo', () => {
    expect(haQuantoTempo('2026-12-05T02:30:00Z', agora)).toBe('04/12/2026 23:30')
  })
})

describe('frases', () => {
  it('aprovado mostra o valor para quem pode ver', () => {
    const f = frasePorAviso(aviso({ valor: 1234.5, moeda: 'BRL', criadoPorNome: 'Ana' }))
    expect(f.titulo).toBe('Job 1234 – Acme')
    expect(f.corpo.replace(/\s/g, ' ')).toBe('foi aprovado · R$ 1.234,50')
    expect(f.apoio).toBe('por Ana')
  })
  it('aprovado nunca mostra valor ao executor', () => {
    const f = frasePorAviso(aviso({ valor: 99, moeda: 'BRL' }), { ocultarValor: true })
    expect(f.corpo).toBe('foi aprovado')
  })
  it('aprovado com valor zero não mostra valor; com valor mostra em R$', () => {
    expect(frasePorAviso(aviso({ valor: 0, moeda: 'BRL' })).corpo).toBe('foi aprovado')
    expect(frasePorAviso(aviso({ valor: 10, moeda: 'BRL' })).corpo).toContain('R$')
    expect(frasePorAviso(aviso({ valor: 10, moeda: 'BRL' })).corpo).toContain('10,00')
  })
  it('aprovação cancelada (job sem número): diz isso, sem valor e sem "por" (T-194)', () => {
    const a = aviso({ valor: 1234.5, moeda: 'BRL', jobNumero: null, criadoPorNome: 'Ana' })
    const f = frasePorAviso(a)
    expect(f.titulo).toBe('Acme')
    expect(f.corpo).toBe('teve a aprovação cancelada')
    expect(f.apoio).toBe('')
    expect(f.tom).toBe('atencao')
  })
  it('disponível usa etapa e documentos: "Doc." só para arquivo, parcial sem ele', () => {
    const corpo = (documentos: string[]) =>
      frasePorAviso(aviso({ tipo: 'disp', etapaCod: 'TRD', dados: { documentos } })).corpo
    expect(corpo(['01', '02'])).toBe('TRD · Doc. 01, 02 disponível para você')
    expect(corpo(['PC1', 'PC2'])).toBe('TRD · PC1, PC2 disponível para você')
    expect(corpo(['01', 'PC1'])).toBe('TRD · Doc. 01 · PC1 disponível para você')
    expect(corpo([])).toBe('TRD disponível para você')
    expect(corpo(['01', '01', 'PC1', 'PC1'])).toBe('TRD · Doc. 01 · PC1 disponível para você')
  })
  it('prio e pausa trazem tom', () => {
    expect(frasePorAviso(aviso({ tipo: 'prio', texto: 'Prioridade alta' })).tom).toBe('urgente')
    expect(frasePorAviso(aviso({ tipo: 'pausa', texto: 'Em pausa' })).tom).toBe('atencao')
  })
  it('concluído lê palavras, próximo passo e alocar', () => {
    const f = frasePorAviso(
      aviso({
        tipo: 'concluido',
        etapaCod: 'TRD',
        criadoPorNome: 'Bia',
        dados: { palavras: 12345, prox: 'Próxima: REV', precisaAlocar: true, parte: 'PC1' },
      }),
    )
    expect(f.titulo).toBe('Bia concluiu TRD (PC1)')
    expect(f.corpo).toBe('· Job 1234 – Acme · 12.345 palavras')
    expect(f.apoio).toBe('Próxima: REV')
    expect(f.precisaAlocar).toBe(true)
  })
  it('aviso sem job e sem cliente não quebra', () => {
    const f = frasePorAviso(aviso({ tipo: 'nota', texto: 'Olá', jobNumero: null, clienteNome: null }))
    expect(f.titulo).toBe('')
    expect(f.corpo).toBe('Olá')
  })
  it('job cancelado: o texto do banco, com quem cancelou (T-77 R9)', () => {
    const f = frasePorAviso(aviso({ tipo: 'job_cancelado', texto: 'Job cancelado.', criadoPorNome: 'Leo' }))
    expect(f.corpo).toBe('Job cancelado.')
    expect(f.apoio).toBe('Leo')
    expect(f.tom).toBe('normal')
  })
  it('serviço retirado: o texto do banco, com quem tirou, sem valor (T-162)', () => {
    const f = frasePorAviso(
      aviso({ tipo: 'servico_retirado', texto: 'Serviço retirado do job.', criadoPorNome: 'Leo' }),
    )
    expect(f.corpo).toBe('Serviço retirado do job.')
    expect(f.apoio).toBe('Leo')
    expect(f.tom).toBe('normal')
  })
  it('conclusão desfeita: quem desfez, a etapa e a parte; avisa se o job deixou de estar pronto (T-181 R8)', () => {
    const f = frasePorAviso(
      aviso({
        tipo: 'conclusao_desfeita',
        etapaCod: 'TRD',
        dados: { etapa: 'TRD', parte: 'doc. 01', jobPronto: true },
        criadoPorNome: 'Fernanda',
      }),
    )
    expect(f.titulo).toBe('Fernanda desfez a conclusão de TRD (doc. 01)')
    expect(f.corpo).toContain('Job')
    expect(f.apoio).toBe('O job deixou de estar disponível para liberar.')
    expect(f.tom).toBe('atencao')
    const sem = frasePorAviso(aviso({ tipo: 'conclusao_desfeita', dados: { etapa: 'REV' }, criadoPorNome: null }))
    expect(sem.titulo).toBe('Alguém desfez a conclusão de REV')
    expect(sem.apoio).toBe('')
  })
  it('valor do job mudou: o texto do banco e o valor novo; nunca o valor para o executor (T-162 B5)', () => {
    const a = aviso({
      tipo: 'job_valor_mudou',
      texto: 'O cliente aprovou a mudança no pedido: o valor do job mudou.',
      valor: 1100.5,
      moeda: 'BRL',
      criadoPorNome: 'Leo',
    })
    const f = frasePorAviso(a)
    expect(f.corpo).toBe(
      `O cliente aprovou a mudança no pedido: o valor do job mudou. · Valor novo: ${formatarDinheiro(110_050, 'BRL')}`,
    )
    expect(f.apoio).toBe('Leo')
    expect(frasePorAviso(a, { ocultarValor: true }).corpo).toBe(
      'O cliente aprovou a mudança no pedido: o valor do job mudou.',
    )
    // Só etapas novas (o valor não mudou): sem valor.
    const etapas = frasePorAviso(
      aviso({
        tipo: 'job_valor_mudou',
        texto: 'Arquivo a mais no job: etapas novas a alocar.',
        valor: null,
        moeda: null,
      }),
    )
    expect(etapas.corpo).toBe('Arquivo a mais no job: etapas novas a alocar.')
    // Job que passa a R$ 0,00 mostra o zero.
    expect(frasePorAviso(aviso({ tipo: 'job_valor_mudou', texto: 'x', valor: 0, moeda: 'BRL' })).corpo).toBe(
      `x · Valor novo: ${formatarDinheiro(0, 'BRL')}`,
    )
  })
  it('pedido de prazo', () => {
    expect(frasePorAviso(aviso({ tipo: 'prazo_pedido', texto: 'novo prazo 10/12', criadoPorNome: 'Caio' })).apoio).toBe(
      'pedido por Caio',
    )
  })
})

describe('aviso "custo_informado" (T-195)', () => {
  const custo = (p: Partial<AvisoLista> = {}) =>
    aviso({
      tipo: 'custo_informado',
      dados: { fornecedor_nome: 'Maria Souza', mudou: false },
      valor: 650,
      moeda: 'BRL',
      etapaCod: 'TRD',
      criadoPorNome: 'Fernanda',
      ...p,
    })

  it('primeiro valor: fornecedor, etapa, valor e quem fez', () => {
    const f = frasePorAviso(custo())
    expect(f.titulo).toBe('Job 1234 – Acme')
    expect(f.corpo).toBe(`valor a pagar a Maria Souza (TRD): ${formatarDinheiro(65_000, 'BRL')}`)
    expect(f.apoio).toBe('por Fernanda')
    expect(f.tom).toBe('normal')
  })

  it('valor mudado: "mudou para"', () => {
    const f = frasePorAviso(custo({ valor: 700, dados: { fornecedor_nome: 'Maria Souza', mudou: true } }))
    expect(f.corpo).toBe(`valor a pagar a Maria Souza (TRD) mudou para ${formatarDinheiro(70_000, 'BRL')}`)
  })

  it('custo que não é de etapa sai sem os parênteses', () => {
    const f = frasePorAviso(custo({ etapaCod: null }))
    expect(f.corpo).toBe(`valor a pagar a Maria Souza: ${formatarDinheiro(65_000, 'BRL')}`)
  })

  it('valor zero é mostrado', () => {
    const f = frasePorAviso(custo({ valor: 0 }))
    expect(f.corpo).toBe(`valor a pagar a Maria Souza (TRD): ${formatarDinheiro(0, 'BRL')}`)
  })

  it('nunca mostra dinheiro ao executor', () => {
    expect(frasePorAviso(custo(), { ocultarValor: true }).corpo).toBe('valor a pagar a Maria Souza (TRD) informado')
    const mudado = custo({ dados: { fornecedor_nome: 'Maria Souza', mudou: true } })
    expect(frasePorAviso(mudado, { ocultarValor: true }).corpo).toBe('valor a pagar a Maria Souza (TRD) mudou')
  })

  it('aprovação cancelada depois (job sem número): diz isso e sai sem valor', () => {
    const f = frasePorAviso(custo({ jobNumero: null }))
    expect(f.titulo).toBe('Acme')
    expect(f.corpo).toBe('valor a pagar a Maria Souza (TRD) informado (a aprovação foi cancelada depois)')
    expect(f.apoio).toBe('por Fernanda')
    expect(f.tom).toBe('atencao')
    const mudado = custo({ jobNumero: null, dados: { fornecedor_nome: 'Maria Souza', mudou: true } })
    expect(frasePorAviso(mudado).corpo).toBe(
      'valor a pagar a Maria Souza (TRD) mudou (a aprovação foi cancelada depois)',
    )
  })

  it('dados incompletos não quebram a frase', () => {
    const f = frasePorAviso(custo({ dados: {}, etapaCod: null, criadoPorNome: null }))
    expect(f.corpo).toBe(`valor a pagar: ${formatarDinheiro(65_000, 'BRL')}`)
    expect(f.apoio).toBe('')
    expect(frasePorAviso(custo({ valor: null, moeda: null })).corpo).toBe('valor a pagar a Maria Souza (TRD) informado')
  })
})

describe('aviso "cobranca_mudou" (T-195)', () => {
  const cobranca = (dados: Record<string, unknown>, p: Partial<AvisoLista> = {}) =>
    aviso({ tipo: 'cobranca_mudou', dados, criadoPorNome: 'Leo', ...p })
  const corpo = (dados: Record<string, unknown>) => frasePorAviso(cobranca(dados)).corpo

  it('2 e 3 parcelas: quantidade, dias e onde conferir', () => {
    const f = frasePorAviso(cobranca({ parcelas: [30, 60] }))
    expect(f.titulo).toBe('Job 1234 – Acme')
    expect(f.corpo).toBe(
      'as parcelas mudaram: agora 2 parcelas (30 e 60 dias). Confira os valores no Financeiro do job',
    )
    expect(f.apoio).toBe('por Leo')
    expect(corpo({ parcelas: [30, 60, 90] })).toBe(
      'as parcelas mudaram: agora 3 parcelas (30, 60 e 90 dias). Confira os valores no Financeiro do job',
    )
  })

  it('voltou a uma parcela só', () => {
    expect(corpo({ parcelas: [30] })).toBe('as parcelas mudaram: agora 1 parcela (30 dias)')
    expect(corpo({ parcelas: [1] })).toBe('as parcelas mudaram: agora 1 parcela (1 dia)')
  })

  it('de onde o vencimento passou a contar', () => {
    expect(corpo({ vencimento: 'nota' })).toBe('o vencimento passou a contar da nota')
    expect(corpo({ vencimento: 'entrega' })).toBe('o vencimento passou a contar da entrega')
  })

  it('cliente mensal ou nota individual', () => {
    expect(corpo({ faturamento: 'mensal' })).toBe('passou para cliente mensal (entra na nota do mês)')
    expect(corpo({ faturamento: 'nota' })).toBe('passou a ter nota individual')
  })

  it('parcelas e vencimento salvos juntos saem num aviso só', () => {
    expect(corpo({ parcelas: [30, 60], vencimento: 'entrega' })).toBe(
      'as parcelas mudaram: agora 2 parcelas (30 e 60 dias); o vencimento passou a contar da entrega. ' +
        'Confira os valores no Financeiro do job',
    )
  })

  it('nunca mostra dinheiro, mesmo que o aviso venha com valor', () => {
    const f = frasePorAviso(cobranca({ faturamento: 'nota' }, { valor: 900, moeda: 'BRL' }))
    expect(f.corpo).toBe('passou a ter nota individual')
  })

  it('aprovação cancelada depois (job sem número)', () => {
    const f = frasePorAviso(cobranca({ vencimento: 'nota' }, { jobNumero: null }))
    expect(f.corpo).toBe('o vencimento passou a contar da nota (a aprovação foi cancelada depois)')
    expect(f.tom).toBe('atencao')
  })

  it('aprovação cancelada depois: não pede para conferir as parcelas', () => {
    const f = frasePorAviso(cobranca({ parcelas: [30, 60] }, { jobNumero: null }))
    expect(f.corpo).toBe('as parcelas mudaram: agora 2 parcelas (30 e 60 dias) (a aprovação foi cancelada depois)')
  })

  it('dados incompletos ou estranhos não quebram a frase', () => {
    const generica = 'a forma de pagamento do job mudou'
    expect(corpo({})).toBe(generica)
    expect(corpo({ parcelas: [] })).toBe(generica)
    expect(corpo({ parcelas: ['30', null], vencimento: 'outro', faturamento: 7 })).toBe(generica)
  })
})

describe('aviso de um tipo que a tela ainda não conhece (T-195)', () => {
  it('mostra o título, o texto e quem fez, sem quebrar', () => {
    const tipo = 'tipo_que_ainda_nao_existe' as AvisoLista['tipo']
    const f = frasePorAviso(aviso({ tipo, texto: 'Algo novo aconteceu.', criadoPorNome: 'Ana' }))
    expect(f).toEqual({
      titulo: 'Job 1234 – Acme',
      corpo: 'Algo novo aconteceu.',
      apoio: 'por Ana',
      tom: 'normal',
      precisaAlocar: false,
    })
    expect(frasePorAviso(aviso({ tipo })).corpo).toBe('')
  })
})

describe('aviso "senha_redefinida" (T-152 C1)', () => {
  const senha = (p: Partial<AvisoLista> = {}) =>
    aviso({ tipo: 'senha_redefinida', jobId: null, jobNumero: null, clienteNome: null, ...p })

  it('diz quem trocou e quando, no fuso de São Paulo, sem frase de orientação (T-190)', () => {
    const f = frasePorAviso(senha({ dados: { autor_nome: 'Fernanda', em: '2026-12-16T17:30:00Z' } }))
    expect(f.titulo).toBe('')
    expect(f.corpo).toBe('Sua senha foi trocada pela coordenação (Fernanda) em 16/12/2026 às 14:30.')
    expect(f.apoio).toBe('')
    expect(f.tom).toBe('atencao')
  })

  it('troca às 23h30 de Brasília não vira o dia seguinte', () => {
    const f = frasePorAviso(senha({ dados: { autor_nome: 'Fernanda', em: '2026-12-17T02:30:00Z' } }))
    expect(f.corpo).toBe('Sua senha foi trocada pela coordenação (Fernanda) em 16/12/2026 às 23:30.')
  })

  it('sem o nome de quem trocou: "pela coordenação"', () => {
    const f = frasePorAviso(senha({ dados: { em: '2026-12-16T17:30:00Z' } }))
    expect(f.corpo).toBe('Sua senha foi trocada pela coordenação em 16/12/2026 às 14:30.')
  })

  it('sem a data nos dados, usa a hora em que o aviso foi criado', () => {
    const f = frasePorAviso(senha({ dados: { autor_nome: 'Fernanda' }, criadoEm: '2026-12-16T13:05:00Z' }))
    expect(f.corpo).toBe('Sua senha foi trocada pela coordenação (Fernanda) em 16/12/2026 às 10:05.')
  })
})

describe('aviso "email_login_alterado" (T-182)', () => {
  const email = (p: Partial<AvisoLista> = {}) =>
    aviso({ tipo: 'email_login_alterado', jobId: null, jobNumero: null, clienteNome: null, ...p })

  it('diz quem mudou, para qual e-mail (mascarado) e quando, no fuso de São Paulo', () => {
    const f = frasePorAviso(
      email({ dados: { autor_nome: 'Fernanda', em: '2026-12-17T18:00:00Z', email_mascarado: 'a***@gmail.com' } }),
    )
    expect(f.titulo).toBe('')
    expect(f.corpo).toBe(
      'Fernanda mudou o e-mail de recuperação da sua senha para a***@gmail.com em 17/12/2026 às 15:00.',
    )
    expect(f.apoio).toBe('Se você não pediu, fale com a coordenação.')
    expect(f.tom).toBe('atencao')
  })

  it('mudança às 23h30 de Brasília não vira o dia seguinte', () => {
    const f = frasePorAviso(email({ dados: { autor_nome: 'Fernanda', em: '2026-12-18T02:30:00Z' } }))
    expect(f.corpo).toBe('Fernanda mudou o e-mail de recuperação da sua senha em 17/12/2026 às 23:30.')
  })

  it('sem o nome de quem mudou', () => {
    const f = frasePorAviso(email({ dados: { em: '2026-12-17T18:00:00Z', email_mascarado: 'a***@gmail.com' } }))
    expect(f.corpo).toBe('O e-mail de recuperação da sua senha foi mudado para a***@gmail.com em 17/12/2026 às 15:00.')
  })

  it('sem a data nos dados, usa a hora em que o aviso foi criado', () => {
    const f = frasePorAviso(email({ dados: { autor_nome: 'Fernanda' }, criadoEm: '2026-12-16T13:05:00Z' }))
    expect(f.corpo).toBe('Fernanda mudou o e-mail de recuperação da sua senha em 16/12/2026 às 10:05.')
  })
})
