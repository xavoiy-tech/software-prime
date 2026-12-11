import { describe, expect, it } from 'vitest'
import { criarCalendario } from '../diasUteis'
import type { Perfil } from '../equipe'
import {
  bloqueioDoJobParaPrazo,
  erroDoPrazoCliente,
  erroPorPedidoPendente,
  type LinhaDoHistoricoDePrazo,
  MOTIVO_DA_PRORROGACAO_DE_1_DIA,
  MOTIVO_DA_PRORROGACAO_DE_N_DIAS,
  MOTIVO_DO_CANCELAMENTO,
  MSG_DIAS_DA_PRORROGACAO,
  MSG_JA_HA_PEDIDO,
  MSG_JOB_CANCELADO,
  MSG_JOB_DESFEITO,
  MSG_JOB_EM_STANDBY,
  MSG_JOB_LIBERADO,
  MSG_PECA_ANTES_O_PRAZO_CLIENTE,
  MSG_PEDIDO_AUTORIZADO,
  MSG_PEDIDO_AUTORIZADO_ENTREGA,
  MSG_PRORROGAR_COM_PEDIDO,
  MSG_RESPONDA_O_PEDIDO,
  MSG_SEM_PRAZO_DE_ENTREGA,
  mensagemDoPedidoAutorizado,
  motivoDaProrrogacao,
  pedidoDesatualizado,
  pedidoPendente,
  permissoesDePrazo,
  planoDeProrrogacao,
  textoDaPrevia,
  textoDoHistoricoDePrazo,
  textoDoPedido,
  validarMudancaDePrazo,
} from './prazos'

const cal = criarCalendario()
const aberto = { liberado: false, cancelado: false, desfeito: false, emStandBy: false }

function prorrogar(dias: number | null, prazo: string | null, prazoCliente: string | null = null, c = cal) {
  return planoDeProrrogacao({ dias, prazo, prazoCliente, cal: c })
}

function previa(r: ReturnType<typeof prorrogar>): string {
  if ('erro' in r) throw new Error(r.erro)
  return textoDaPrevia(r)
}

describe('prorrogar N dias úteis', () => {
  it('pula o Natal e o fim de semana (23/12/2026, quarta, +2)', () => {
    expect(prorrogar(2, '2026-12-23')).toMatchObject({ entrega: { de: '2026-12-23', para: '2026-12-28' } })
  })

  it('vira o ano (30/12 + 2 = 04/01/2027; 01/01 é feriado)', () => {
    expect(prorrogar(2, '2026-12-30')).toMatchObject({ entrega: { para: '2027-01-04' } })
  })

  it('sexta + 1 = segunda', () => {
    expect(prorrogar(1, '2026-12-04')).toMatchObject({ entrega: { para: '2026-12-07' } })
  })

  it('aceita 1 e 120 e recusa o resto', () => {
    expect(prorrogar(1, '2026-12-02')).toMatchObject({ dias: 1 })
    expect(prorrogar(120, '2026-12-02')).toMatchObject({ dias: 120 })
    for (const dias of [0, -1, 1.5, 121, null, Number.NaN]) {
      expect(prorrogar(dias, '2026-12-02')).toEqual({ erro: MSG_DIAS_DA_PRORROGACAO })
    }
  })

  it('feriado extra cadastrado pula', () => {
    const comExtra = criarCalendario([{ data: '2026-12-03', nome: 'Recesso' }])
    expect(prorrogar(1, '2026-12-02', null, comExtra)).toMatchObject({ entrega: { para: '2026-12-04' } })
    expect(prorrogar(1, '2026-12-02')).toMatchObject({ entrega: { para: '2026-12-03' } })
  })

  it('feriado móvel (Sexta-feira Santa, 03/04/2026) pula', () => {
    expect(prorrogar(1, '2026-04-02')).toMatchObject({ entrega: { para: '2026-04-06' } })
  })

  it('entrega e cliente andam o mesmo N', () => {
    expect(prorrogar(2, '2026-12-09', '2026-12-10')).toMatchObject({
      dias: 2,
      entrega: { de: '2026-12-09', para: '2026-12-11' },
      cliente: { de: '2026-12-10', para: '2026-12-14' },
    })
  })

  it('cliente vazio continua vazio e a prévia não o mostra', () => {
    const plano = prorrogar(2, '2026-12-09', null)
    expect(plano).toMatchObject({ cliente: { de: null, para: null } })
    expect(previa(plano)).toBe('Entrega 09/12 → 11/12')
  })

  it('sem prazo de entrega não há plano', () => {
    expect(prorrogar(2, null, '2026-12-10')).toEqual({ erro: MSG_SEM_PRAZO_DE_ENTREGA })
  })

  it('cliente igual à entrega continua igual; um dia depois continua um dia depois', () => {
    expect(prorrogar(3, '2026-12-09', '2026-12-09')).toMatchObject({
      entrega: { para: '2026-12-14' },
      cliente: { para: '2026-12-14' },
    })
    expect(prorrogar(2, '2026-12-10', '2026-12-11')).toMatchObject({
      entrega: { para: '2026-12-14' },
      cliente: { para: '2026-12-15' },
    })
  })

  it('datas antigas em fim de semana andam pelo mesmo critério', () => {
    // sábado 05/12 e domingo 06/12, mais 1 dia útil = segunda 07/12
    expect(prorrogar(1, '2026-12-05', '2026-12-06')).toMatchObject({
      entrega: { para: '2026-12-07' },
      cliente: { para: '2026-12-07' },
    })
  })

  it('a prévia mostra os dois prazos', () => {
    expect(previa(prorrogar(2, '2026-12-10', '2026-12-11'))).toBe('Entrega 10/12 → 14/12 · Cliente 11/12 → 15/12')
  })

  it('dado antigo (cliente já antes da entrega) anda, com aviso para pedir a correção ao comercial', () => {
    expect(prorrogar(2, '2026-12-10', '2026-12-09')).toMatchObject({
      entrega: { para: '2026-12-14' },
      cliente: { para: '2026-12-11' },
      aviso:
        'O prazo ao cliente (09/12) não pode ser anterior ao prazo de entrega (10/12). Peça ao comercial para corrigir o prazo ao cliente.',
    })
  })

  it('prazos em ordem não têm aviso', () => {
    expect(prorrogar(2, '2026-12-10', '2026-12-11')).toMatchObject({ aviso: null })
    expect(prorrogar(2, '2026-12-10', null)).toMatchObject({ aviso: null })
  })
})

describe('R3: prazo ao cliente nunca antes da entrega', () => {
  it('antes é erro, no mesmo dia vale', () => {
    expect(erroDoPrazoCliente('2026-12-10', '2026-12-09')).toBe(
      'O prazo ao cliente (09/12) não pode ser anterior ao prazo de entrega (10/12).',
    )
    expect(erroDoPrazoCliente('2026-12-10', '2026-12-10')).toBeNull()
    expect(erroDoPrazoCliente('2026-12-10', '2026-12-11')).toBeNull()
  })

  it('prazos vazios não geram erro', () => {
    expect(erroDoPrazoCliente(null, '2026-12-09')).toBeNull()
    expect(erroDoPrazoCliente('2026-12-10', null)).toBeNull()
    expect(erroDoPrazoCliente(null, null)).toBeNull()
  })

  it('novo prazo ao cliente antes da entrega é erro', () => {
    expect(
      validarMudancaDePrazo({
        campo: 'cliente',
        de: '2026-12-15',
        para: '2026-12-09',
        motivo: 'cliente pediu',
        prazoEntrega: '2026-12-10',
        prazoCliente: '2026-12-15',
      }),
    ).toBe('O prazo ao cliente (09/12) não pode ser anterior ao prazo de entrega (10/12).')
  })

  it('novo prazo de entrega depois do cliente é erro e manda alterar antes o prazo ao cliente', () => {
    const erro = validarMudancaDePrazo({
      campo: 'entrega',
      de: '2026-12-10',
      para: '2026-12-16',
      motivo: 'atraso',
      prazoEntrega: '2026-12-10',
      prazoCliente: '2026-12-15',
    })
    expect(erro).toContain('O prazo ao cliente (15/12) não pode ser anterior ao prazo de entrega (16/12).')
    expect(erro).toContain('Altere antes o prazo ao cliente.')
  })

  it('pedido (coordenação) de entrega depois do cliente manda pedir antes a mudança do prazo ao cliente', () => {
    const erro = validarMudancaDePrazo({
      campo: 'entrega',
      quem: 'pedido',
      de: '2026-12-10',
      para: '2026-12-16',
      motivo: 'atraso',
      prazoEntrega: '2026-12-10',
      prazoCliente: '2026-12-15',
    })
    expect(erro).toBe(
      `O prazo ao cliente (15/12) não pode ser anterior ao prazo de entrega (16/12). ${MSG_PECA_ANTES_O_PRAZO_CLIENTE}`,
    )
    expect(MSG_PECA_ANTES_O_PRAZO_CLIENTE).toBe('Peça antes a mudança do prazo ao cliente.')
  })

  it('pedido de entrega: mesmo dia do cliente vale, cliente vazio nunca limita, o modo direto segue como estava', () => {
    const base = {
      campo: 'entrega',
      quem: 'pedido',
      de: '2026-12-10',
      motivo: 'm',
      prazoEntrega: '2026-12-10',
    } as const
    expect(validarMudancaDePrazo({ ...base, para: '2026-12-15', prazoCliente: '2026-12-15' })).toBeNull()
    expect(validarMudancaDePrazo({ ...base, para: '2027-01-15', prazoCliente: null })).toBeNull()
    expect(
      validarMudancaDePrazo({ ...base, para: '2026-12-16', prazoCliente: '2026-12-15', quem: 'direto' }),
    ).toContain('Altere antes o prazo ao cliente.')
    expect(
      validarMudancaDePrazo({ ...base, para: '2026-12-16', prazoCliente: '2026-12-15', quem: undefined }),
    ).toContain('Altere antes o prazo ao cliente.')
  })

  it('pedido de entrega: motivo vazio, data vazia e data igual à atual são recusados', () => {
    const base = {
      campo: 'entrega',
      quem: 'pedido',
      de: '2026-12-10',
      para: '2026-12-12',
      motivo: 'm',
      prazoEntrega: '2026-12-10',
      prazoCliente: '2026-12-15',
    } as const
    expect(validarMudancaDePrazo(base)).toBeNull()
    expect(validarMudancaDePrazo({ ...base, motivo: '  ' })).toBe('Informe o motivo.')
    expect(validarMudancaDePrazo({ ...base, para: null })).toBe('Informe o novo prazo.')
    expect(validarMudancaDePrazo({ ...base, para: '2026-12-10' })).toBe('O novo prazo é igual ao atual.')
  })

  it('pedido de entrega em fim de semana ou feriado vale: a data é só a digitada (sem conta de dias úteis)', () => {
    const base = {
      campo: 'entrega',
      quem: 'pedido',
      de: '2026-12-10',
      motivo: 'm',
      prazoEntrega: '2026-12-10',
    } as const
    // sábado 12/12 e Natal (25/12)
    expect(validarMudancaDePrazo({ ...base, para: '2026-12-12', prazoCliente: null })).toBeNull()
    expect(validarMudancaDePrazo({ ...base, para: '2026-12-25', prazoCliente: null })).toBeNull()
  })

  it('novo prazo de entrega até o cliente vale; cliente vazio não limita', () => {
    const base = { campo: 'entrega', de: '2026-12-10', motivo: 'm', prazoEntrega: '2026-12-10' } as const
    expect(validarMudancaDePrazo({ ...base, para: '2026-12-15', prazoCliente: '2026-12-15' })).toBeNull()
    expect(validarMudancaDePrazo({ ...base, para: '2027-01-15', prazoCliente: null })).toBeNull()
  })
})

describe('validação da mudança', () => {
  const base = {
    campo: 'cliente',
    de: '2026-12-15',
    para: '2026-12-18',
    motivo: 'cliente pediu',
    prazoEntrega: '2026-12-10',
    prazoCliente: '2026-12-15',
  } as const

  it('mudança boa passa', () => {
    expect(validarMudancaDePrazo(base)).toBeNull()
  })

  it('motivo vazio ou só espaços', () => {
    expect(validarMudancaDePrazo({ ...base, motivo: '' })).toBe('Informe o motivo.')
    expect(validarMudancaDePrazo({ ...base, motivo: '   ' })).toBe('Informe o motivo.')
  })

  it('novo prazo vazio ou inexistente', () => {
    expect(validarMudancaDePrazo({ ...base, para: null })).toBe('Informe o novo prazo.')
    expect(validarMudancaDePrazo({ ...base, para: '2026-02-30' })).toBe('Informe uma data válida.')
  })

  it('igual ao atual', () => {
    expect(validarMudancaDePrazo({ ...base, para: '2026-12-15' })).toBe('O novo prazo é igual ao atual.')
  })

  it('prazo ao cliente que estava vazio pode ser preenchido', () => {
    expect(validarMudancaDePrazo({ ...base, de: null, prazoCliente: null })).toBeNull()
  })
})

describe('permissões por perfil e situação', () => {
  const nada = {
    alterarEntrega: false,
    alterarCliente: false,
    pedirCliente: false,
    pedirEntrega: false,
    responderPedido: false,
    prorrogar: false,
  }

  function mudancas(perfil: Perfil | null, job = aberto) {
    const { alterarEntrega, alterarCliente, pedirCliente, pedirEntrega, responderPedido, prorrogar } =
      permissoesDePrazo(perfil, job)
    return { alterarEntrega, alterarCliente, pedirCliente, pedirEntrega, responderPedido, prorrogar }
  }

  it('coordenação: pede (entrega e cliente) e prorroga; não altera a entrega nem o cliente nem responde', () => {
    expect(mudancas('coordenacao')).toEqual({ ...nada, pedirCliente: true, pedirEntrega: true, prorrogar: true })
  })

  it('comercial: altera a entrega e o cliente, responde e prorroga; não pede', () => {
    expect(mudancas('comercial')).toEqual({
      ...nada,
      alterarEntrega: true,
      alterarCliente: true,
      responderPedido: true,
      prorrogar: true,
    })
  })

  it('financeiro, executor e visitante: nada', () => {
    for (const perfil of ['financeiro', 'executor', null] as const) {
      const p = permissoesDePrazo(perfil, aberto)
      expect(mudancas(perfil)).toEqual(nada)
      expect(p.recusarPedido).toBe(false)
      expect(p.cancelarPedido).toBe(false)
      expect(p.motivoDoBloqueio).toBeNull()
    }
  })

  it.each([
    ['desfeito', { ...aberto, desfeito: true }, MSG_JOB_DESFEITO],
    ['cancelado', { ...aberto, cancelado: true }, MSG_JOB_CANCELADO],
    ['liberado', { ...aberto, liberado: true }, MSG_JOB_LIBERADO],
    ['em stand by', { ...aberto, emStandBy: true }, MSG_JOB_EM_STANDBY],
  ])('job %s: nenhuma gravação, com a frase certa', (_nome, job, frase) => {
    for (const perfil of ['coordenacao', 'comercial'] as const) {
      expect(mudancas(perfil, job)).toEqual(nada)
      expect(permissoesDePrazo(perfil, job).motivoDoBloqueio).toBe(frase)
    }
    expect(bloqueioDoJobParaPrazo(job)).toBe(frase)
  })

  it('financeiro, executor e visitante não recebem a frase do bloqueio, nem com o job parado', () => {
    const parado = { ...aberto, emStandBy: true }
    for (const perfil of ['financeiro', 'executor', null] as const) {
      expect(permissoesDePrazo(perfil, parado).motivoDoBloqueio).toBeNull()
      expect(permissoesDePrazo(perfil, { ...aberto, cancelado: true }).motivoDoBloqueio).toBeNull()
      expect(mudancas(perfil, parado)).toEqual(nada)
    }
  })

  it('stand by: a frase manda tirar do stand by', () => {
    expect(MSG_JOB_EM_STANDBY).toBe('Este job está em stand by. Tire do stand by antes de mudar os prazos.')
  })

  it('recusar e cancelar o pedido valem em qualquer situação do job', () => {
    const parado = { ...aberto, emStandBy: true, cancelado: true }
    expect(permissoesDePrazo('comercial', parado).recusarPedido).toBe(true)
    expect(permissoesDePrazo('coordenacao', parado).recusarPedido).toBe(false)
    expect(permissoesDePrazo('coordenacao', parado).cancelarPedido).toBe(true)
    expect(permissoesDePrazo('comercial', parado).cancelarPedido).toBe(false)
  })

  it('o bloqueio segue a ordem do banco: desfeito, cancelado, liberado, stand by', () => {
    expect(bloqueioDoJobParaPrazo({ liberado: true, cancelado: true, desfeito: true, emStandBy: true })).toBe(
      MSG_JOB_DESFEITO,
    )
    expect(bloqueioDoJobParaPrazo({ liberado: true, cancelado: false, desfeito: false, emStandBy: true })).toBe(
      MSG_JOB_LIBERADO,
    )
    expect(bloqueioDoJobParaPrazo(aberto)).toBeNull()
  })
})

describe('pedido pendente', () => {
  const linha = (situacao: LinhaDoHistoricoDePrazo['situacao'], solicitadoEm: string, id: string = situacao) => ({
    id,
    situacao,
    origem: 'pedido' as const,
    solicitadoEm,
  })

  it('zero, um e vários registros', () => {
    expect(pedidoPendente([])).toBeNull()
    expect(pedidoPendente([linha('pendente', '2026-12-09T12:00:00Z', 'a')])?.id).toBe('a')
    expect(
      pedidoPendente([
        linha('recusado', '2026-12-01T12:00:00Z', 'x'),
        linha('pendente', '2026-12-09T12:00:00Z', 'a'),
        linha('autorizado', '2026-12-03T12:00:00Z', 'y'),
      ])?.id,
    ).toBe('a')
  })

  it('respondido não conta; mudança aplicada não conta', () => {
    expect(
      pedidoPendente([linha('autorizado', '2026-12-09T12:00:00Z'), linha('recusado', '2026-12-09T13:00:00Z')]),
    ).toBeNull()
    expect(pedidoPendente([{ situacao: 'aplicado' as const, origem: 'manual' as const }])).toBeNull()
  })

  it('se vierem dois pendentes, vale o mais antigo', () => {
    const p = pedidoPendente([
      linha('pendente', '2026-12-09T15:00:00Z', 'novo'),
      linha('pendente', '2026-12-09T12:00:00Z', 'antigo'),
    ])
    expect(p?.id).toBe('antigo')
  })

  it('o que o pedido pendente faz com as ações', () => {
    const p = { situacao: 'pendente', campo: 'cliente' as const }
    expect(erroPorPedidoPendente('pedir', p)).toBe(MSG_JA_HA_PEDIDO)
    expect(erroPorPedidoPendente('alterarCliente', p)).toBe(MSG_RESPONDA_O_PEDIDO)
    expect(erroPorPedidoPendente('prorrogar', p)).toBe(MSG_PRORROGAR_COM_PEDIDO)
    for (const acao of ['pedir', 'alterarCliente', 'alterarEntrega', 'prorrogar'] as const) {
      expect(erroPorPedidoPendente(acao, null)).toBeNull()
    }
  })

  it('pedido de entrega impede qualquer outro pedido e a alteração direta da entrega; o do cliente não impede a entrega', () => {
    const deEntrega = { campo: 'entrega' as const }
    const deCliente = { campo: 'cliente' as const }
    expect(erroPorPedidoPendente('alterarEntrega', deEntrega)).toBe(MSG_RESPONDA_O_PEDIDO)
    expect(erroPorPedidoPendente('alterarEntrega', deCliente)).toBeNull()
    for (const pendente of [deEntrega, deCliente]) {
      expect(erroPorPedidoPendente('pedir', pendente)).toBe(MSG_JA_HA_PEDIDO)
      expect(erroPorPedidoPendente('alterarCliente', pendente)).toBe(MSG_RESPONDA_O_PEDIDO)
      expect(erroPorPedidoPendente('prorrogar', pendente)).toBe(MSG_PRORROGAR_COM_PEDIDO)
    }
    expect(MSG_PRORROGAR_COM_PEDIDO).toBe('Responda ou cancele o pedido de mudança de prazo antes de prorrogar.')
  })

  it('a frase do pedido autorizado diz qual prazo mudou', () => {
    expect(mensagemDoPedidoAutorizado('entrega')).toBe(MSG_PEDIDO_AUTORIZADO_ENTREGA)
    expect(mensagemDoPedidoAutorizado('cliente')).toBe(MSG_PEDIDO_AUTORIZADO)
    expect(MSG_PEDIDO_AUTORIZADO_ENTREGA).toBe('Pedido autorizado: prazo de entrega alterado.')
  })

  it('autorizar só vale com o prazo ao cliente igual ao que o pedido viu', () => {
    expect(pedidoDesatualizado('2026-12-15', '2026-12-15')).toBe(false)
    expect(pedidoDesatualizado('2026-12-15', '2026-12-16')).toBe(true)
    expect(pedidoDesatualizado(null, null)).toBe(false)
    expect(pedidoDesatualizado(null, '2026-12-16')).toBe(true)
  })

  it('texto da faixa do pedido', () => {
    expect(
      textoDoPedido({
        paraData: '2026-12-15',
        motivo: 'cliente pediu mais tempo',
        campo: 'cliente',
        solicitadoPorNome: 'Fernanda',
      }),
    ).toBe('Pedido de alteração do prazo ao cliente para 15/12 · cliente pediu mais tempo · pedido por Fernanda')
    expect(
      textoDoPedido({
        paraData: '2026-12-15',
        motivo: 'obra atrasou',
        campo: 'entrega',
        solicitadoPorNome: 'Fernanda',
      }),
    ).toBe('Pedido de alteração do prazo de entrega para 15/12 · obra atrasou · pedido por Fernanda')
    expect(textoDoPedido({ paraData: '2026-12-15', motivo: 'm', campo: 'cliente' })).toBe(
      'Pedido de alteração do prazo ao cliente para 15/12 · m',
    )
  })
})

describe('textos do registro', () => {
  const base: LinhaDoHistoricoDePrazo = {
    deData: '2026-12-10',
    deHora: null,
    paraData: '2026-12-15',
    paraHora: null,
    motivo: 'cliente pediu',
    situacao: 'autorizado',
    solicitadoEm: '2026-12-08T15:00:00Z',
    respondidoEm: '2026-12-09T15:00:00Z',
    campo: 'cliente',
    origem: 'pedido',
    respondidoPorNome: 'Leonardo',
  }

  it('autorizado: o prazo ao cliente com o nome de quem autorizou e a data da resposta', () => {
    expect(textoDoHistoricoDePrazo(base)).toBe(
      'Prazo ao cliente alterado de 10/12 para 15/12 em 09/12 · cliente pediu · autorizado por Leonardo',
    )
  })

  it('autorizado sem nome (pessoa sem leitura) não inventa o nome', () => {
    expect(textoDoHistoricoDePrazo({ ...base, respondidoPorNome: null })).toBe(
      'Prazo ao cliente alterado de 10/12 para 15/12 em 09/12 · cliente pediu',
    )
  })

  it('pendente não entra na lista', () => {
    expect(textoDoHistoricoDePrazo({ ...base, situacao: 'pendente' })).toBeNull()
  })

  it('recusado, com e sem motivo da recusa', () => {
    const recusado = { ...base, situacao: 'recusado' as const }
    expect(textoDoHistoricoDePrazo(recusado)).toBe(
      'Pedido de alteração do prazo ao cliente para 15/12 recusado por Leonardo em 09/12',
    )
    expect(textoDoHistoricoDePrazo({ ...recusado, motivoResposta: 'prazo apertado' })).toBe(
      'Pedido de alteração do prazo ao cliente para 15/12 recusado por Leonardo em 09/12 · prazo apertado',
    )
  })

  it('cancelado por quem pediu', () => {
    expect(
      textoDoHistoricoDePrazo({
        ...base,
        situacao: 'recusado',
        respondidoPorNome: 'Fernanda',
        motivoResposta: MOTIVO_DO_CANCELAMENTO,
      }),
    ).toBe('Pedido de alteração do prazo ao cliente para 15/12 cancelado por Fernanda em 09/12')
  })

  it('pedido de entrega no registro: autorizado por nome, recusado e cancelado', () => {
    const entrega: LinhaDoHistoricoDePrazo = { ...base, campo: 'entrega' }
    expect(textoDoHistoricoDePrazo(entrega)).toBe(
      'Prazo alterado de 10/12 para 15/12 em 09/12 · cliente pediu · autorizado por Leonardo',
    )
    expect(textoDoHistoricoDePrazo({ ...entrega, situacao: 'recusado' })).toBe(
      'Pedido de alteração do prazo de entrega para 15/12 recusado por Leonardo em 09/12',
    )
    expect(
      textoDoHistoricoDePrazo({
        ...entrega,
        situacao: 'recusado',
        respondidoPorNome: 'Fernanda',
        motivoResposta: MOTIVO_DO_CANCELAMENTO,
      }),
    ).toBe('Pedido de alteração do prazo de entrega para 15/12 cancelado por Fernanda em 09/12')
    expect(textoDoHistoricoDePrazo({ ...entrega, situacao: 'pendente' })).toBeNull()
  })

  it('a prorrogação nunca leva o nome, mesmo que a tela o passe (R8)', () => {
    const linha: LinhaDoHistoricoDePrazo = {
      ...base,
      situacao: 'aplicado',
      origem: 'manual',
      respondidoPorNome: null,
      solicitadoPorNome: 'Leonardo',
      motivo: motivoDaProrrogacao(2),
    }
    expect(textoDoHistoricoDePrazo(linha)).toBe(
      'Prazo ao cliente alterado de 10/12 para 15/12 em 08/12 · prorrogado em 2 dias úteis',
    )
  })

  it('mudança direta do comercial (aplicada, manual)', () => {
    const direta = { ...base, situacao: 'aplicado' as const, origem: 'manual' as const, respondidoPorNome: null }
    expect(textoDoHistoricoDePrazo(direta)).toBe(
      'Prazo ao cliente alterado de 10/12 para 15/12 em 08/12 · cliente pediu',
    )
    expect(textoDoHistoricoDePrazo({ ...direta, solicitadoPorNome: 'Leonardo' })).toBe(
      'Prazo ao cliente alterado de 10/12 para 15/12 em 08/12 · cliente pediu · por Leonardo',
    )
  })

  it('prorrogação: duas linhas, entrega e cliente, no singular e no plural', () => {
    const entrega: LinhaDoHistoricoDePrazo = {
      deData: '2026-12-10',
      deHora: null,
      paraData: '2026-12-14',
      paraHora: null,
      motivo: motivoDaProrrogacao(2),
      situacao: 'aplicado',
      solicitadoEm: '2026-12-09T15:00:00Z',
      campo: 'entrega',
      origem: 'manual',
    }
    expect(textoDoHistoricoDePrazo(entrega)).toBe(
      'Prazo alterado de 10/12 para 14/12 em 09/12 · prorrogado em 2 dias úteis',
    )
    expect(
      textoDoHistoricoDePrazo({ ...entrega, campo: 'cliente', deData: '2026-12-11', paraData: '2026-12-15' }),
    ).toBe('Prazo ao cliente alterado de 11/12 para 15/12 em 09/12 · prorrogado em 2 dias úteis')
    expect(motivoDaProrrogacao(1)).toBe('prorrogado em 1 dia útil')
    expect(MOTIVO_DA_PRORROGACAO_DE_1_DIA).toBe('prorrogado em 1 dia útil')
    expect(MOTIVO_DA_PRORROGACAO_DE_N_DIAS).toBe('prorrogado em N dias úteis')
    expect(motivoDaProrrogacao(2)).toBe('prorrogado em 2 dias úteis')
    expect(motivoDaProrrogacao(120)).toBe('prorrogado em 120 dias úteis')
    expect(motivoDaProrrogacao(30)).toBe('prorrogado em 30 dias úteis')
  })

  it('entrega com hora (as linhas da T-73 continuam com a frase de antes)', () => {
    const t73: LinhaDoHistoricoDePrazo = {
      deData: '2026-12-02',
      deHora: '18:00:00',
      paraData: '2026-12-08',
      paraHora: '18:00',
      motivo: 'stand by de 4 dias úteis',
      situacao: 'aplicado',
      solicitadoEm: '2026-12-08T15:00:00Z',
    }
    expect(textoDoHistoricoDePrazo(t73)).toBe(
      'Prazo alterado de 02/12 18:00 para 08/12 18:00 em 08/12 · stand by de 4 dias úteis',
    )
  })

  it('a data do registro é a de São Paulo, não a do corte em UTC', () => {
    expect(textoDoHistoricoDePrazo({ ...base, respondidoEm: '2026-12-10T01:30:00Z' })).toContain('em 09/12 ·')
  })
})
