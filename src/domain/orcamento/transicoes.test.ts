import { describe, expect, it } from 'vitest'
import type { Perfil } from '../equipe'
import type { StatusCalculado } from './status'
import { acoesDaLista } from './status'
import {
  acoesDoOrcamento,
  chaveDeNome,
  confirmacaoDaAcao,
  descarteArmadoVale,
  deveOferecerSalvarPadrao,
  FUNCOES_DO_ORCAMENTO,
  MOTIVOS_AO_ARQUIVAR,
  mensagemDeErroFuncaoOrcamento,
  nomeDaPasta,
  PERFIS_POR_FUNCAO,
  perfilPode,
  podeArquivar,
  podeDescartar,
  podeReabrir,
  ROTULO_DO_MOTIVO,
  TEMPO_DO_DESCARTE_ARMADO_MS,
  validarValorPadraoCartorio,
} from './transicoes'

const STATUS: StatusCalculado[] = [
  'A completar',
  'Aguardando informação do fornecedor',
  'Pronto para envio',
  'Aguardando aprovação',
  'Aprovado',
  'Arquivado',
]

describe('motivos', () => {
  it('rótulos em português para os três motivos', () => {
    expect(ROTULO_DO_MOTIVO).toEqual({
      recusado: 'O cliente recusou',
      sem_resposta: 'O cliente não respondeu',
      descartado: 'Descartado',
    })
  })

  it('arquivar não aceita "descartado" (só a função de descartar grava esse motivo)', () => {
    expect(MOTIVOS_AO_ARQUIVAR).toEqual(['recusado', 'sem_resposta'])
  })
})

describe('estados em que cada botão aparece', () => {
  it('arquivar: só em "Aguardando aprovação", como a lista', () => {
    expect(STATUS.filter(podeArquivar)).toEqual(['Aguardando aprovação'])
    for (const s of STATUS) expect(podeArquivar(s)).toBe(acoesDaLista(s).includes('arquivar'))
  })

  it('reabrir: só em "Arquivado"', () => {
    expect(STATUS.filter(podeReabrir)).toEqual(['Arquivado'])
  })

  it('descartar: só antes de enviar; nunca aguardando aprovação, aprovado nem arquivado', () => {
    expect(STATUS.filter(podeDescartar)).toEqual([
      'A completar',
      'Aguardando informação do fornecedor',
      'Pronto para envio',
    ])
  })

  it('nenhum estado oferece arquivar e descartar ao mesmo tempo', () => {
    for (const s of STATUS) expect(podeArquivar(s) && podeDescartar(s)).toBe(false)
  })
})

describe('matriz de quem pode (R13)', () => {
  const perfis: Perfil[] = ['coordenacao', 'comercial', 'financeiro', 'executor']

  it('tem as dez funções do banco', () => {
    expect([...FUNCOES_DO_ORCAMENTO].sort()).toEqual(Object.keys(PERFIS_POR_FUNCAO).sort())
    expect(FUNCOES_DO_ORCAMENTO).toHaveLength(10)
  })

  it('coordenação e comercial podem tudo; financeiro e executor nada', () => {
    for (const f of FUNCOES_DO_ORCAMENTO) {
      expect(perfis.filter((p) => perfilPode(f, p))).toEqual(['coordenacao', 'comercial'])
    }
  })

  it('sem login ou com login desativado (perfil nulo) não pode nada', () => {
    for (const f of FUNCOES_DO_ORCAMENTO) expect(perfilPode(f, null)).toBe(false)
  })
})

describe('chaveDeNome', () => {
  it('tira espaço sobrando e junta os do meio', () => {
    expect(chaveDeNome(' Maria  da Silva ')).toBe('maria da silva')
  })

  it('maiúscula e minúscula dão a mesma chave', () => {
    expect(chaveDeNome('ACME Ltda')).toBe(chaveDeNome('acme ltda'))
  })

  it('acento diferente continua diferente (como o protótipo)', () => {
    expect(chaveDeNome('José')).not.toBe(chaveDeNome('Jose'))
  })

  it('texto vazio, só espaço, nulo e indefinido devolvem vazio', () => {
    expect(chaveDeNome('')).toBe('')
    expect(chaveDeNome('   ')).toBe('')
    expect(chaveDeNome(null)).toBe('')
    expect(chaveDeNome(undefined)).toBe('')
  })

  it('tabulação e quebra de linha contam como espaço', () => {
    expect(chaveDeNome('Ana\t\nLima')).toBe('ana lima')
  })
})

describe('validarValorPadraoCartorio', () => {
  it('lê em centavos, sem ponto flutuante', () => {
    expect(validarValorPadraoCartorio('164,14')).toEqual({ ok: true, centavos: 16414 })
    expect(validarValorPadraoCartorio('1.234,56')).toEqual({ ok: true, centavos: 123456 })
    expect(validarValorPadraoCartorio('R$ 90')).toEqual({ ok: true, centavos: 9000 })
    expect(validarValorPadraoCartorio('0,01')).toEqual({ ok: true, centavos: 1 })
  })

  it.each([
    ['0', 'zero'],
    ['0,00', 'zero'],
    ['-5', 'negativo'],
    ['abc', 'formato'],
    ['164,145', 'casas'],
    ['', 'vazio'],
    ['   ', 'vazio'],
    ['999999999999999', 'grande'],
  ])('recusa %j (%s)', (texto, motivo) => {
    const r = validarValorPadraoCartorio(texto)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.motivo).toBe(motivo)
      expect(r.mensagem).not.toBe('')
    }
  })
})

describe('deveOferecerSalvarPadrao', () => {
  it('só com valor maior que zero e diferente do padrão', () => {
    expect(deveOferecerSalvarPadrao(10000, 16414)).toBe(true)
    expect(deveOferecerSalvarPadrao(16414, 16414)).toBe(false)
    expect(deveOferecerSalvarPadrao(0, 16414)).toBe(false)
    expect(deveOferecerSalvarPadrao(null, 16414)).toBe(false)
  })

  it('padrão ainda não configurado: aparece com valor maior que zero', () => {
    expect(deveOferecerSalvarPadrao(10000, null)).toBe(true)
    expect(deveOferecerSalvarPadrao(0, null)).toBe(false)
    expect(deveOferecerSalvarPadrao(null, null)).toBe(false)
  })
})

describe('nomeDaPasta', () => {
  it('sem job: número e cliente', () => {
    expect(nomeDaPasta({ numero: 34396, clienteNome: 'Maria' })).toBe('34396 - Maria')
  })

  it('com job: número do job, sublinhado, número do orçamento e cliente', () => {
    expect(nomeDaPasta({ numero: 34396, clienteNome: 'Maria', numeroJob: 21466 })).toBe('21466_34396 - Maria')
  })

  it('sem cliente fica "34396 -", aparado', () => {
    expect(nomeDaPasta({ numero: 34396, clienteNome: null })).toBe('34396 -')
    expect(nomeDaPasta({ numero: 34396, clienteNome: '' })).toBe('34396 -')
  })

  it('número do job nulo não entra', () => {
    expect(nomeDaPasta({ numero: 34396, clienteNome: 'Maria', numeroJob: null })).toBe('34396 - Maria')
  })
})

describe('mensagemDeErroFuncaoOrcamento', () => {
  it('bloqueio do "Ver como" mostra a frase do modo', () => {
    expect(mensagemDeErroFuncaoOrcamento({ code: 'VER_COMO', message: 'x' })).toBe('Modo Ver como: nada é salvo.')
  })

  it('usa a mensagem em português do banco para regra, conflito e numeração ocupada', () => {
    expect(mensagemDeErroFuncaoOrcamento({ code: 'P0001', message: 'Este orçamento já foi enviado.' })).toBe(
      'Este orçamento já foi enviado.',
    )
    expect(
      mensagemDeErroFuncaoOrcamento({ code: 'PT409', message: 'Este orçamento foi alterado por outra pessoa.' }),
    ).toBe('Este orçamento foi alterado por outra pessoa.')
    expect(mensagemDeErroFuncaoOrcamento({ code: '55P03', message: 'A numeração está ocupada.' })).toBe(
      'A numeração está ocupada.',
    )
  })

  it('permissão: usa o texto do banco só se for o dele; "permission denied" vira português', () => {
    expect(
      mensagemDeErroFuncaoOrcamento({ code: '42501', message: 'Você não tem permissão para arquivar o orçamento.' }),
    ).toBe('Você não tem permissão para arquivar o orçamento.')
    expect(mensagemDeErroFuncaoOrcamento({ code: '42501', message: 'permission denied for table orcamentos' })).toBe(
      'Você não tem permissão para esta ação.',
    )
    expect(mensagemDeErroFuncaoOrcamento({ code: '42501' })).toBe('Você não tem permissão para esta ação.')
  })

  it('qualquer outro erro vira a frase genérica', () => {
    expect(mensagemDeErroFuncaoOrcamento({ code: '23503', message: 'violates foreign key' })).toBe(
      'Não foi possível concluir. Tente de novo.',
    )
    expect(mensagemDeErroFuncaoOrcamento(null)).toBe('Não foi possível concluir. Tente de novo.')
  })
})

describe('acoesDoOrcamento (N-26)', () => {
  it('mostra os botões certos de cada status', () => {
    expect(acoesDoOrcamento('A completar', 'comercial')).toEqual(['descartar'])
    expect(acoesDoOrcamento('Aguardando informação do fornecedor', 'coordenacao')).toEqual(['descartar'])
    expect(acoesDoOrcamento('Pronto para envio', 'coordenacao')).toEqual(['enviado', 'descartar'])
    expect(acoesDoOrcamento('Aguardando aprovação', 'comercial')).toEqual(['arquivar'])
    expect(acoesDoOrcamento('Arquivado', 'comercial')).toEqual(['reabrir'])
    expect(acoesDoOrcamento('Aprovado', 'coordenacao')).toEqual([])
  })
  it('financeiro, executor e sem login não têm botões', () => {
    expect(acoesDoOrcamento('Pronto para envio', 'financeiro')).toEqual([])
    expect(acoesDoOrcamento('Pronto para envio', 'executor')).toEqual([])
    expect(acoesDoOrcamento('Pronto para envio', null)).toEqual([])
  })
})

describe('descarteArmadoVale', () => {
  it('vale só dentro do tempo e só se armado', () => {
    expect(descarteArmadoVale(null, 1000)).toBe(false)
    expect(descarteArmadoVale(1000, 1000 + TEMPO_DO_DESCARTE_ARMADO_MS - 1)).toBe(true)
    expect(descarteArmadoVale(1000, 1000 + TEMPO_DO_DESCARTE_ARMADO_MS)).toBe(false)
  })
})

describe('confirmacaoDaAcao (T-150, C-02)', () => {
  it('o Enviado pede confirmação e diz o que acontece', () => {
    const c = confirmacaoDaAcao('enviado')
    expect(c?.pergunta).toContain('Aguardando aprovação')
    expect(c?.pergunta).toContain('dias sem resposta')
    // Não promete desfazer: não existe voltar para "Pronto para envio", e arquivar exige um motivo.
    expect(c?.pergunta).toContain('não dá para voltar para "Pronto para envio"')
    expect(c?.pergunta).toContain('só dá para arquivar')
    expect(c?.pergunta).not.toContain('Para desfazer')
    expect(c?.botao).toBe('Confirmar: marcar como enviado')
  })

  it('as outras ações têm a sua própria forma de confirmar (motivo, descarte armado) ou não pedem', () => {
    expect(confirmacaoDaAcao('arquivar')).toBeNull()
    expect(confirmacaoDaAcao('reabrir')).toBeNull()
    expect(confirmacaoDaAcao('descartar')).toBeNull()
  })
})
