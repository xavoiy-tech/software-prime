import { describe, expect, it } from 'vitest'
import type { ClienteCadastro } from '../clientes'
import type { PessoaEquipe } from '../equipe'
import type { EstadoDoFormulario } from './formulario'
import {
  clientePeloTexto,
  consultorPadrao,
  coordenadorPadrao,
  escolherCliente,
  escolherSolicitante,
  escolherTipoDoClienteNovo,
  estadoInicial,
  faltaParaReservar,
  solicitanteDoTexto,
} from './formularioCabecalho'
import { novoOrcamento } from './gravacao'

function cliente(id: string, nome: string, extra: Partial<ClienteCadastro> = {}): ClienteCadastro {
  return {
    id,
    nome,
    tipo: 'pj',
    email: null,
    telefone: null,
    clienteDesde: null,
    atendenteId: null,
    moeda: 'BRL',
    valorMinimo: null,
    urgenciaPct: 0,
    bvTipo: 'pct',
    bvValor: null,
    condicaoPagamento: null,
    condicaoDias: null,
    condicaoTexto: null,
    documentoFiscal: 'nf',
    formaPagamento: null,
    particularidadesTrabalho: null,
    particularidadesFinanceiro: null,
    obs: null,
    followUpUltimo: null,
    followUpDias: 30,
    pendente: false,
    ativo: true,
    atualizadoEm: '2026-12-01T10:00:00+00:00',
    documento: '',
    solicitantes: [],
    precos: [],
    ...extra,
  }
}

function pessoa(id: string, extra: Partial<PessoaEquipe> = {}): PessoaEquipe {
  return {
    id,
    num: null,
    nome: id,
    tipo: 'INT',
    funcao: null,
    perfil: 'comercial',
    ativo: true,
    userId: null,
    ...extra,
  }
}

const HOJE = '2026-12-06'

function novo(): EstadoDoFormulario {
  return estadoInicial(null, { clientes: [], consultores: [], eu: null, pessoas: [], hoje: HOJE })
}

const ACME = cliente('c1', 'Maria Silva', {
  moeda: 'USD',
  urgenciaPct: 3000,
  bvTipo: 'valor',
  bvValor: 5000,
  condicaoPagamento: 'd30',
  condicaoDias: 30,
  condicaoTexto: '30 dias',
  documentoFiscal: 'invoice',
  formaPagamento: 'transferencia',
  atendenteId: 'leo',
  solicitantes: [{ id: 's1', nome: 'Ana Souza', email: '' }],
})
const OUTRO = cliente('c2', 'José Ltda', { solicitantes: [{ id: 's2', nome: 'Ana Souza', email: '' }] })
const CLIENTES = [ACME, OUTRO, cliente('c3', 'Antigo', { ativo: false })]

describe('cliente pelo texto (R4)', () => {
  it('ignora maiúsculas e espaços', () => {
    expect(clientePeloTexto(CLIENTES, '  maria  SILVA')?.id).toBe('c1')
  })
  it('acento diferente é outro nome', () => {
    expect(clientePeloTexto(CLIENTES, 'Jose Ltda')).toBeNull()
    expect(clientePeloTexto(CLIENTES, 'josé ltda')?.id).toBe('c2')
  })
  it('cliente desativado não é achado', () => {
    expect(clientePeloTexto(CLIENTES, 'Antigo')).toBeNull()
  })
  it('vazio não acha nada', () => {
    expect(clientePeloTexto(CLIENTES, '   ')).toBeNull()
  })
})

describe('padrões do cliente (R6, R10)', () => {
  const consultores = [pessoa('eu'), pessoa('leo')]

  it('no orçamento novo trazem moeda, urgência, B.V., condição, documento, forma e o atendente', () => {
    const e = escolherCliente(novo(), 'Maria Silva', null, CLIENTES, consultores)
    expect(e.orc).toMatchObject({
      clienteId: 'c1',
      moeda: 'USD',
      urgenciaPct: 3000,
      bvTipo: 'valor',
      bvValor: 5000,
      condicaoPagamento: 'd30',
      condicaoDias: 30,
      condicaoTexto: '30 dias',
      documentoFiscal: 'invoice',
      formaPagamento: 'transferencia',
      consultorId: 'leo',
    })
    expect(e.padroesDoClienteAplicados).toBe('c1')
  })

  it('entram uma vez: mudar a moeda depois e redigitar o mesmo cliente não volta o padrão', () => {
    let e = escolherCliente(novo(), 'Maria Silva', null, CLIENTES, consultores)
    e = { ...e, orc: { ...e.orc, moeda: 'BRL', consultorId: 'eu' } }
    e = escolherCliente(e, 'Maria Silv', null, CLIENTES, consultores)
    e = escolherCliente(e, 'Maria Silva', null, CLIENTES, consultores)
    expect(e.orc.moeda).toBe('BRL')
    expect(e.orc.consultorId).toBe('eu')
  })

  it('não mudam o orçamento já salvo', () => {
    const salvo = { ...novo(), orc: { ...novoOrcamento(), id: 'o1', numero: 10, clienteId: 'c2' } }
    const e = escolherCliente(salvo, 'Maria Silva', null, CLIENTES, consultores)
    expect(e.orc.clienteId).toBe('c1')
    expect(e.orc.moeda).toBe('BRL')
    expect(e.orc.urgenciaPct).toBe(0)
  })

  it('atendente que não é consultor não entra', () => {
    const e = escolherCliente(novo(), 'Maria Silva', null, CLIENTES, [pessoa('eu')])
    expect(e.orc.consultorId).toBeNull()
  })

  it('B.V. zero do cliente não liga o B.V.', () => {
    const c = cliente('c9', 'Sem BV', { bvTipo: 'valor', bvValor: 0 })
    const e = escolherCliente(novo(), 'Sem BV', null, [c])
    expect(e.orc.bvValor).toBeNull()
    expect(e.orc.bvTipo).toBe('pct')
  })

  it('escolher da lista usa o id', () => {
    const e = escolherCliente(novo(), 'José Ltda', 'c2', CLIENTES)
    expect(e.orc.clienteId).toBe('c2')
  })
})

describe('consultor e coordenador padrão (R6, R7)', () => {
  const comerciais = [pessoa('eu', { perfil: 'coordenacao' }), pessoa('leo'), pessoa('bia')]

  it('eu, se sou consultor', () => {
    expect(consultorPadrao(comerciais, 'eu')).toBe('eu')
  })
  it('eu do financeiro: o primeiro comercial', () => {
    expect(consultorPadrao(comerciais, 'vieira')).toBe('leo')
  })
  it('nenhum comercial: nulo', () => {
    expect(consultorPadrao([pessoa('x', { perfil: 'coordenacao' })], 'vieira')).toBeNull()
  })
  it('coordenador: primeira interna ativa de coordenação, por nº', () => {
    const pessoas = [
      pessoa('desligada', { perfil: 'coordenacao', num: '01', ativo: false }),
      pessoa('externa', { perfil: 'coordenacao', num: '02', tipo: 'EXT' }),
      pessoa('segunda', { perfil: 'coordenacao', num: '05' }),
      pessoa('primeira', { perfil: 'coordenacao', num: '03' }),
      pessoa('leo', { num: '00' }),
    ]
    expect(coordenadorPadrao(pessoas)).toBe('primeira')
    expect(coordenadorPadrao([])).toBeNull()
  })
  it('o orçamento novo já nasce com os dois e com a data de hoje', () => {
    const e = estadoInicial(null, {
      clientes: [],
      consultores: comerciais,
      eu: 'leo',
      pessoas: [pessoa('coord', { perfil: 'coordenacao' })],
      hoje: HOJE,
    })
    expect(e.orc).toMatchObject({ consultorId: 'leo', coordenadorId: 'coord', recebidoEm: HOJE, id: null })
  })
})

describe('solicitante (R5)', () => {
  it('cadastrado, novo ou nenhum', () => {
    expect(solicitanteDoTexto(ACME, ' ana  souza ')).toEqual({ id: 's1' })
    expect(solicitanteDoTexto(ACME, 'Carlos')).toEqual({ novo: 'Carlos' })
    expect(solicitanteDoTexto(ACME, '  ')).toBeNull()
    expect(solicitanteDoTexto(cliente('p', 'Pessoa', { tipo: 'pf' }), 'Carlos')).toBeNull()
  })

  it('cliente novo pessoa jurídica: o nome é novo', () => {
    let e = escolherCliente(novo(), 'Empresa Nova', null, CLIENTES)
    e = escolherTipoDoClienteNovo(e, 'pj', CLIENTES)
    e = escolherSolicitante(e, 'Carlos', CLIENTES)
    expect(e.orc).toMatchObject({ clienteId: null, solicitanteId: null, solicitanteNome: 'Carlos' })
    e = escolherTipoDoClienteNovo(e, 'pf', CLIENTES)
    expect(e.orc).toMatchObject({ solicitanteId: null, solicitanteNome: null })
  })

  it('trocar o cliente não leva o solicitante do outro cliente', () => {
    let e = escolherCliente(novo(), 'Maria Silva', null, CLIENTES)
    e = escolherSolicitante(e, 'Ana Souza', CLIENTES)
    expect(e.orc.solicitanteId).toBe('s1')
    e = escolherCliente(e, 'José Ltda', null, CLIENTES)
    expect(e.orc.solicitanteId).toBe('s2')
    e = escolherCliente(e, 'Outra Empresa', null, CLIENTES)
    expect(e.orc).toMatchObject({ solicitanteId: null, solicitanteNome: 'Ana Souza' })
  })
})

describe('falta para reservar (R30)', () => {
  it('sem cliente', () => {
    expect(faltaParaReservar(novo(), CLIENTES)).toBe('Informe o cliente para reservar o número')
  })
  it('cliente novo sem tipo', () => {
    const e = escolherCliente(novo(), 'Empresa Nova', null, CLIENTES)
    expect(faltaParaReservar(e, CLIENTES)).toBe('Cliente novo: informe se é pessoa física ou jurídica')
    expect(faltaParaReservar(escolherTipoDoClienteNovo(e, 'pf', CLIENTES), CLIENTES)).toBeNull()
  })
  it('cliente cadastrado basta', () => {
    expect(faltaParaReservar(escolherCliente(novo(), 'Maria Silva', null, CLIENTES), CLIENTES)).toBeNull()
  })
})

describe('orçamento salvo ao abrir', () => {
  it('textos do cadastro e a pergunta nula respondida pelo número de blocos', () => {
    const orc = { ...novoOrcamento(), id: 'o1', numero: 7, clienteId: 'c1', solicitanteId: 's1' }
    const e = estadoInicial(orc, { clientes: CLIENTES, consultores: [], eu: null, pessoas: [], hoje: HOJE })
    expect(e.clienteTexto).toBe('Maria Silva')
    expect(e.solicitanteTexto).toBe('Ana Souza')
    expect(e.padroesDoClienteAplicados).toBe('c1')
    expect(e.orc.mesmoServicoEPar).toBe(true)
  })
})
