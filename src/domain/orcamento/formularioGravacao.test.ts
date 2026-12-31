import { describe, expect, it } from 'vitest'
import { ERRO_DO_CALCULO } from './calculo'
import type { EstadoDoFormulario } from './formulario'
import {
  aplicarGravacao,
  aplicarReserva,
  cadastrarExternosPendentes,
  chaveDoCampo,
  comClienteCadastrado,
  comExternosCadastrados,
  comSolicitanteCadastrado,
  envioDoFormulario,
  externosParaCriar,
  FRASE_DOCUMENTO_JA_REGISTRADO,
  FRASE_JA_SALVO,
  faltaAindaVale,
  formaQueViraDoCliente,
  prepararParaSalvar,
  temAlteracaoNaoGravada,
  traduzirErroDaGravacao,
} from './formularioGravacao'
import { type CotacaoGravavel, type ItemGravavel, itemDoDominio, novoItemGravavel, novoOrcamento } from './gravacao'
import type { Servico } from './item'
import type { Falta } from './validacao'

function contador() {
  let n = 0
  const chamadas = { total: 0 }
  return {
    chamadas,
    novoId: () => {
      chamadas.total++
      return `op-${++n}`
    },
  }
}

const bloco = (id: string, servico: Servico, extra: Partial<ItemGravavel> = {}): ItemGravavel => ({
  ...novoItemGravavel(id, servico, `${id}-d`),
  ...extra,
})

function estado(itens: ItemGravavel[], comOpcoes = false): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), comOpcoes, itens },
    clienteTexto: 'Maria',
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  }
}

const semFalta = (e: EstadoDoFormulario) => ({ faltaAoSalvar: null, itens: e.orc.itens.map(itemDoDominio) })

describe('preparar para salvar (R27, R28)', () => {
  it('um id por opção: as duas etapas da versão dupla usam o mesmo (T-196)', () => {
    const etapa = (id: string, n: 1 | 2) => bloco(id, 'simples', { dupla: { grupo: 'g', etapa: n } })
    const itens = [etapa('a', 1), etapa('b', 2), bloco('c', 'certificada')]
    const e = estado(itens, true)
    expect(prepararParaSalvar(e, semFalta(e), contador()).estado.orc.idsDasOpcoes).toEqual(['op-1', 'op-2'])
    const sozinha = estado(itens.slice(0, 2), true)
    expect(prepararParaSalvar(sozinha, semFalta(sozinha), contador()).estado.orc.idsDasOpcoes).toEqual(['op-1'])
  })
  it('completa os ids das opções uma vez; o segundo preparo devolve os mesmos', () => {
    const c = contador()
    const e = estado([bloco('a', 'simples'), bloco('b', 'certificada'), bloco('c', 'revisao')], true)
    const p1 = prepararParaSalvar(e, semFalta(e), c)
    expect(p1.estado.orc.idsDasOpcoes).toEqual(['op-1', 'op-2', 'op-3'])
    const p2 = prepararParaSalvar(p1.estado, semFalta(p1.estado), c)
    expect(p2.estado.orc.idsDasOpcoes).toEqual(['op-1', 'op-2', 'op-3'])
    expect(c.chamadas.total).toBe(3)
  })

  it('de 3 para 2 opções o envio leva só 2 ids, sem gerar nenhum', () => {
    const c = contador()
    const e = estado([bloco('a', 'simples'), bloco('b', 'certificada'), bloco('c', 'revisao')], true)
    const p = prepararParaSalvar(e, semFalta(e), c).estado
    const doisBlocos = { ...p, orc: { ...p.orc, itens: p.orc.itens.slice(0, 2) } }
    const p2 = prepararParaSalvar(doisBlocos, semFalta(doisBlocos), c).estado
    const envio = envioDoFormulario(p2, { totaisPorOpcao: [100, 200] })
    expect(envio.opcoes.map((o) => o.id)).toEqual(['op-1', 'op-2'])
    expect(envio.opcoes.map((o) => o.total_sistema)).toEqual(['1.00', '2.00'])
    expect(c.chamadas.total).toBe(3)
  })

  it('sem opções: um id só', () => {
    const c = contador()
    const e = estado([bloco('a', 'simples'), bloco('b', 'certificada')])
    expect(prepararParaSalvar(e, semFalta(e), c).estado.orc.idsDasOpcoes).toEqual(['op-1'])
  })

  it('o envio nunca gera id: sem preparo, recusa', () => {
    const e = estado([bloco('a', 'simples')])
    expect(() => envioDoFormulario(e, { totaisPorOpcao: [0] })).toThrow('id de opção não preparado')
  })

  it('com falta, nada é preparado', () => {
    const c = contador()
    const e = estado([bloco('a', 'simples')])
    const falta: Falta = { mensagem: 'Informe o consultor', campo: { nome: 'consultor' } }
    const p = prepararParaSalvar(e, { faltaAoSalvar: falta, itens: [] }, c)
    expect(p.falta).toBe(falta)
    expect(p.estado).toBe(e)
    expect(c.chamadas.total).toBe(0)
  })

  it('conta que falhou: recusa com a frase do cálculo, sem preparar nem gravar total zero', () => {
    const c = contador()
    const e = estado([bloco('a', 'simples')])
    const p = prepararParaSalvar(e, { ...semFalta(e), erro: ERRO_DO_CALCULO }, c)
    expect(p.falta).toEqual({ mensagem: 'Não foi possível calcular os valores.', campo: null })
    expect(p.estado).toBe(e)
    expect(c.chamadas.total).toBe(0)
  })

  it('só Interpretação: o primeiro dia do evento vira prazo do tipo data com a hora de início', () => {
    const c = contador()
    const it = bloco('a', 'interpretacao', {
      eventos: [
        { id: 'e2', data: '2026-12-22', inicio: '08:00', fim: '10:00' },
        { id: 'e1', data: '2026-12-21', inicio: '14:00', fim: '18:00' },
      ],
    })
    const e = estado([it])
    const p = prepararParaSalvar(e, semFalta(e), c).estado.orc
    expect(p).toMatchObject({ prazoTipo: 'data', prazo: '2026-12-21', prazoHora: '14:00' })
  })
})

describe('alteração não gravada (T-136)', () => {
  it('mesmo conteúdo, mesmo em objeto novo (mexeu e desfez): não há o que gravar', () => {
    const gravado = estado([bloco('a', 'simples')])
    const refeito = { ...gravado, orc: { ...gravado.orc, itens: gravado.orc.itens.map((i) => ({ ...i })) } }
    expect(temAlteracaoNaoGravada(gravado, gravado)).toBe(false)
    expect(temAlteracaoNaoGravada(refeito, gravado)).toBe(false)
  })

  it('mudou um campo, o cliente digitado ou um item: há o que gravar', () => {
    const gravado = estado([bloco('a', 'simples')])
    expect(temAlteracaoNaoGravada({ ...gravado, orc: { ...gravado.orc, obs: 'nova' } }, gravado)).toBe(true)
    expect(temAlteracaoNaoGravada({ ...gravado, clienteTexto: 'Outra' }, gravado)).toBe(true)
    expect(temAlteracaoNaoGravada(estado([bloco('a', 'simples'), bloco('b', 'simples')]), gravado)).toBe(true)
  })
})

describe('frase de falta embaixo do formulário', () => {
  const nada = { faltaAoSalvar: null, erro: null, faltaParaReservar: null }
  const consultor: Falta = { mensagem: 'Informe o consultor', campo: { nome: 'consultor' } }

  it('do Salvar: some quando o campo é corrigido ou a falta passa a ser outra', () => {
    const f = { mensagem: 'Informe o consultor', origem: 'salvar' as const }
    expect(faltaAindaVale(f, { ...nada, faltaAoSalvar: consultor })).toBe(true)
    expect(faltaAindaVale(f, nada)).toBe(false)
    expect(
      faltaAindaVale(f, { ...nada, faltaAoSalvar: { mensagem: 'Informe o prazo', campo: { nome: 'prazo' } } }),
    ).toBe(false)
  })

  it('do Salvar com a conta que falhou: vale enquanto a conta falha', () => {
    const f = { mensagem: ERRO_DO_CALCULO, origem: 'salvar' as const }
    expect(faltaAindaVale(f, { ...nada, erro: ERRO_DO_CALCULO })).toBe(true)
    expect(faltaAindaVale(f, nada)).toBe(false)
  })

  it('do Reservar número: some depois de informar o cliente (ou de reservar)', () => {
    const f = { mensagem: 'Informe o cliente para reservar o número', origem: 'reservar' as const }
    expect(faltaAindaVale(f, { ...nada, faltaParaReservar: f.mensagem })).toBe(true)
    expect(faltaAindaVale(f, nada)).toBe(false)
  })
})

describe('depois de gravar ou reservar', () => {
  it('guarda id, número, atualizado_em e os ids das opções gravadas', () => {
    const e = estado([bloco('a', 'simples')])
    const g = aplicarGravacao(e, { id: 'o1', numero: 34400, atualizadoEm: 't1' }, { opcoes: [{ id: 'x' }] as never })
    expect(g.orc).toMatchObject({ id: 'o1', numero: 34400, atualizadoEm: 't1', idsDasOpcoes: ['x'] })
  })

  it('reserva: número, cliente pendente e solicitante', () => {
    const e = { ...estado([]), clienteTexto: 'empresa nova', clienteTipoNovo: 'pj' as const }
    const r = aplicarReserva(e, {
      id: 'o1',
      numero: 34401,
      clienteId: 'c9',
      clienteNome: 'Empresa Nova',
      solicitanteId: 's9',
      atualizadoEm: 't1',
    })
    expect(r.clienteTexto).toBe('Empresa Nova')
    expect(r.clienteTipoNovo).toBeNull()
    expect(r.orc).toMatchObject({
      id: 'o1',
      numero: 34401,
      clienteId: 'c9',
      solicitanteId: 's9',
      solicitanteNome: null,
    })
  })

  it('cliente e solicitante cadastrados antes de salvar', () => {
    const e = { ...estado([]), clienteTipoNovo: 'pj' as const }
    const c = comSolicitanteCadastrado(comClienteCadastrado(e, 'c1'), 's1')
    expect(c.orc).toMatchObject({ clienteId: 'c1', solicitanteId: 's1', solicitanteNome: null })
    expect(c.clienteTipoNovo).toBeNull()
  })
})

describe('fornecedores e intérpretes digitados (T-56, R27)', () => {
  const cotacao = (resto: Partial<CotacaoGravavel>): CotacaoGravavel => ({
    fornecedorId: null,
    fornecedorValor: null,
    fornecedorMoeda: 'BRL',
    fornecedorPrazoDu: null,
    acrescimoPct: null,
    valorClienteManual: null,
    estimada: false,
    interpretes: [],
    ...resto,
  })
  const comCotacao = (id: string, servico: Servico, c: CotacaoGravavel, extra: Partial<ItemGravavel> = {}) => {
    const base = bloco(id, servico, { idiomaOrigem: 'en', ...extra })
    return { ...base, destinos: [{ ...base.destinos[0], idioma: 'pt', cotacao: c }] }
  }

  it('lista o nome digitado com a categoria e o par do destino', () => {
    const e = estado([
      comCotacao('a', 'simples', cotacao({ fornecedorNome: '  Ana   Souza ' })),
      comCotacao('b', 'juramentada', cotacao({ fornecedorNome: 'Beto' })),
    ])
    expect(externosParaCriar(e)).toEqual([
      { onde: 'destino', id: 'a-d', nome: 'Ana Souza', categoria: 'simples', par: { origem: 'en', destino: 'pt' } },
      { onde: 'destino', id: 'b-d', nome: 'Beto', categoria: 'juramentada', par: { origem: 'en', destino: 'pt' } },
    ])
  })

  it('quem já tem cadastro ou não tem nome não entra', () => {
    const e = estado([
      comCotacao('a', 'simples', cotacao({ fornecedorId: 'f1', fornecedorNome: 'Ana' })),
      comCotacao('b', 'simples', cotacao({ fornecedorNome: '   ' })),
    ])
    expect(externosParaCriar(e)).toEqual([])
  })

  it('intérprete digitado entra como intérprete, sem par', () => {
    const e = estado([
      comCotacao(
        'a',
        'interpretacao',
        cotacao({
          interpretes: [
            { id: 'i1', pessoaId: null, pessoaNome: 'Carla', valor: null },
            { id: 'i2', pessoaId: 'p9', pessoaNome: null, valor: null },
          ],
        }),
      ),
    ])
    expect(externosParaCriar(e)).toEqual([
      { onde: 'interprete', id: 'i1', nome: 'Carla', categoria: 'interpretacao', par: null },
    ])
  })

  it('o id do cadastro criado troca o nome; o segundo envio já não tem o que cadastrar', () => {
    const e = estado([
      comCotacao('a', 'simples', cotacao({ fornecedorNome: 'Ana' })),
      comCotacao(
        'b',
        'interpretacao',
        cotacao({ interpretes: [{ id: 'i1', pessoaId: null, pessoaNome: 'Carla', valor: null }] }),
      ),
    ])
    const c = comExternosCadastrados(e, {
      destinos: [{ id: 'a-d', fornecedorId: 'f1' }],
      interpretes: [{ id: 'i1', pessoaId: 'p1' }],
    })
    expect(c.orc.itens[0].destinos[0].cotacao).toMatchObject({ fornecedorId: 'f1', fornecedorNome: null })
    expect(c.orc.itens[1].destinos[0].cotacao?.interpretes[0]).toMatchObject({ pessoaId: 'p1', pessoaNome: null })
    expect(externosParaCriar(c)).toEqual([])
    expect(comExternosCadastrados(c, {})).toBe(c)
  })
})

describe('cadastrar fornecedores digitados ao salvar (V13)', () => {
  const comNomes = () =>
    estado([
      {
        ...bloco('a', 'simples', { idiomaOrigem: 'ja' }),
        destinos: [
          {
            ...bloco('a', 'simples').destinos[0],
            idioma: 'pt',
            cotacao: {
              fornecedorId: null,
              fornecedorNome: 'Ana',
              fornecedorValor: null,
              fornecedorMoeda: 'BRL',
              fornecedorPrazoDu: null,
              acrescimoPct: null,
              valorClienteManual: null,
              estimada: false,
              interpretes: [],
            },
          },
        ],
      },
    ])

  it('cria uma vez e guarda o id; a segunda tentativa (clique duplo) não cria de novo', async () => {
    const chamadas: string[] = []
    const criar = async (x: { nome: string }) => {
      chamadas.push(x.nome)
      return { id: 'f1', tipo: 'EXT' as const }
    }
    const vistos: EstadoDoFormulario[] = []
    const primeira = await cadastrarExternosPendentes(comNomes(), criar, (e) => vistos.push(e))
    expect(chamadas).toEqual(['Ana'])
    expect(primeira.cadastrados).toBe(1)
    expect(primeira.estado.orc.itens[0].destinos[0].cotacao).toMatchObject({ fornecedorId: 'f1', fornecedorNome: null })
    expect(vistos).toHaveLength(1)
    const segunda = await cadastrarExternosPendentes(primeira.estado, criar, () => {})
    expect(chamadas).toEqual(['Ana'])
    expect(segunda.cadastrados).toBe(0)
  })

  it('nome de gente da equipe é recusado em português e o id dela não entra no estado', async () => {
    const vistos: EstadoDoFormulario[] = []
    await expect(
      cadastrarExternosPendentes(
        comNomes(),
        async () => ({ id: 'p9', tipo: 'INT' as const }),
        (e) => vistos.push(e),
      ),
    ).rejects.toMatchObject({ message: 'Ana é da equipe interna: escolha um fornecedor externo.', codigo: 'P0001' })
    expect(vistos).toEqual([])
    // O erro chega à tela como mensagem (sem virar "não foi possível concluir").
    const erro = Object.assign(new Error('Ana é da equipe interna: escolha um fornecedor externo.'), {
      codigo: 'P0001',
    })
    expect(traduzirErroDaGravacao(erro, false).mensagem).toBe('Ana é da equipe interna: escolha um fornecedor externo.')
  })
})

describe('forma de pagamento que vira a do cliente (V24)', () => {
  const comForma = (forma: string | null) => {
    const e = estado([])
    return { ...e, orc: { ...e.orc, formaPagamento: forma } }
  }
  const cliente = (tipo: 'pj' | 'pf', formaPagamento: string | null) => ({ id: 'c1', tipo, formaPagamento })

  it('forma diferente da do cliente (ou cliente sem forma) vira a do cliente', () => {
    expect(formaQueViraDoCliente(comForma('pix'), cliente('pj', 'ted'))).toBe('pix')
    expect(formaQueViraDoCliente(comForma('pix'), cliente('pj', null))).toBe('pix')
  })

  it('igual, vazia, pessoa física ou sem cliente cadastrado: nada a gravar', () => {
    expect(formaQueViraDoCliente(comForma('pix'), cliente('pj', 'pix'))).toBeNull()
    expect(formaQueViraDoCliente(comForma(null), cliente('pj', 'ted'))).toBeNull()
    expect(formaQueViraDoCliente(comForma('pix'), cliente('pf', 'ted'))).toBeNull()
    expect(formaQueViraDoCliente(comForma('pix'), null)).toBeNull()
  })
})

describe('erros da gravação (R28, R29)', () => {
  it('"parte de outro orçamento" vira "já foi salvo"', () => {
    const r = traduzirErroDaGravacao({ code: 'P0001', message: 'Dados inválidos (parte de outro orçamento).' }, false)
    expect(r).toEqual({ mensagem: FRASE_JA_SALVO, alteradoPorOutraPessoa: false })
  })

  it('"já foi salvo" (PT409) não é "outra pessoa"', () => {
    const r = traduzirErroDaGravacao({ code: 'PT409', message: FRASE_JA_SALVO }, false)
    expect(r).toEqual({ mensagem: FRASE_JA_SALVO, alteradoPorOutraPessoa: false })
  })

  it('bloqueio do "Ver como" (do banco ou já traduzido) mostra a frase do modo', () => {
    const esperado = { mensagem: 'Modo Ver como: nada é salvo.', alteradoPorOutraPessoa: false }
    expect(traduzirErroDaGravacao({ code: 'VER_COMO', message: 'x' }, false)).toEqual(esperado)
    expect(traduzirErroDaGravacao({ codigo: 'VER_COMO', message: 'x' }, false)).toEqual(esperado)
  })

  it('erro que chega depois do sucesso não aparece', () => {
    expect(traduzirErroDaGravacao({ code: 'PT409', message: FRASE_JA_SALVO }, true).mensagem).toBeNull()
  })

  it('outra pessoa salvou antes', () => {
    const msg = 'Este orçamento foi alterado por outra pessoa. Feche e abra de novo.'
    expect(traduzirErroDaGravacao({ code: 'PT409', message: msg }, false)).toEqual({
      mensagem: msg,
      alteradoPorOutraPessoa: true,
    })
  })

  it('outra pessoa salvou antes do documento final (erro já traduzido, com "codigo"): mantém o aviso', () => {
    const msg = 'Este orçamento foi alterado por outra pessoa. Feche e abra de novo.'
    expect(traduzirErroDaGravacao({ codigo: 'PT409', message: msg }, false)).toEqual({
      mensagem: msg,
      alteradoPorOutraPessoa: true,
    })
  })

  it('documento final já registrado por outra pessoa: oferece recarregar', () => {
    const r = traduzirErroDaGravacao({ codigo: 'P0001', message: FRASE_DOCUMENTO_JA_REGISTRADO }, false)
    expect(r).toEqual({ mensagem: FRASE_DOCUMENTO_JA_REGISTRADO, alteradoPorOutraPessoa: true })
  })

  it('numeração ocupada: a mensagem do banco', () => {
    const msg = 'A numeração está ocupada por outra gravação. Tente de novo.'
    expect(traduzirErroDaGravacao({ code: '55P03', message: msg }, false).mensagem).toBe(msg)
  })

  it('permissão em inglês vira a frase padrão', () => {
    const r = traduzirErroDaGravacao(
      { code: '42501', message: 'permission denied for function salvar_orcamento' },
      false,
    )
    expect(r.mensagem).toBe('Você não tem permissão para esta ação.')
  })

  it('erro já traduzido (das funções do orçamento) passa como está', () => {
    const r = traduzirErroDaGravacao({ codigo: 'P0001', message: 'Cliente sem nome.' }, false)
    expect(r.mensagem).toBe('Cliente sem nome.')
  })

  it('erro desconhecido: frase genérica', () => {
    expect(traduzirErroDaGravacao(new TypeError('Failed to fetch'), false).mensagem).toBe(
      'Não foi possível concluir. Tente de novo.',
    )
  })
})

describe('chave do campo', () => {
  it('estável e legível', () => {
    expect(chaveDoCampo({ nome: 'destino', item: 2, alvo: 1 })).toBe('item:2:destino:1')
    expect(chaveDoCampo({ nome: 'consultor' })).toBe('consultor')
    expect(chaveDoCampo({ nome: 'eventoData', item: 0, posicao: 3 })).toBe('item:0:eventoData:pos:3')
  })
})
