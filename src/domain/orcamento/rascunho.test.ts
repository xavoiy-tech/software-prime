import { describe, expect, it } from 'vitest'
import type { EstadoDoFormulario } from './formulario'
import { juntarOpcoes, novoItemGravavel, novoOrcamento } from './gravacao'
import {
  chaveDoRascunho,
  criarRascunho,
  deveGuardarRascunho,
  deveOferecerRascunho,
  lerRascunho,
  textoDoRascunho,
} from './rascunho'

function estado(cliente = 'Maria Silva', comServico = false): EstadoDoFormulario {
  return {
    orc: { ...novoOrcamento(), itens: comServico ? [novoItemGravavel('a', 'simples', 'a-d')] : [] },
    clienteTexto: cliente,
    clienteTipoNovo: null,
    solicitanteTexto: '',
    padroesDoClienteAplicados: null,
  }
}

// 05/12/2026 14:30 em São Paulo (UTC−3)
const AGORA = new Date('2026-12-05T17:30:00Z')

describe('rascunho (R31)', () => {
  it('chave por login e por orçamento', () => {
    expect(chaveDoRascunho('p1', null)).toBe('prime:rascunho:p1:novo')
    expect(chaveDoRascunho('p1', 'o9')).toBe('prime:rascunho:p1:o9')
  })

  it('ida e volta', () => {
    const r = criarRascunho(estado('Maria', true), AGORA)
    expect(lerRascunho(JSON.stringify(r))).toEqual(r)
  })

  it('rascunho de antes das parcelas combinadas volta com a lista vazia', () => {
    const r = criarRascunho(estado('Maria', true), AGORA)
    const { parcelas: _, ...orcSemParcelas } = r.estado.orc
    const antigo = { ...r, estado: { ...r.estado, orc: orcSemParcelas } }
    expect(lerRascunho(JSON.stringify(antigo))?.estado.orc.parcelas).toEqual([])
  })

  it('rascunho de antes da T-196, com etapas em opções separadas, volta marcado para juntar', () => {
    const etapa = (id: string, n: 1 | 2) => ({
      ...novoItemGravavel(id, 'simples', `${id}-d`),
      dupla: { grupo: 'g', etapa: n },
    })
    const e = estado('Maria')
    const itens = [etapa('a', 1), etapa('b', 2), novoItemGravavel('c', 'certificada', 'c-d')]
    const comOpcoes = { ...e, orc: { ...e.orc, comOpcoes: true, itens, idsDasOpcoes: ['o1', 'o2', 'o3'] } }
    const novo = criarRascunho(comOpcoes, AGORA)
    expect(lerRascunho(JSON.stringify(novo))).toEqual(novo)
    const { opcoesPorGrupo: _, ...antigo } = novo
    const lido = lerRascunho(JSON.stringify(antigo))
    expect(lido?.estado.orc.opcoesPorServico).toBe(true)
    expect(lido && juntarOpcoes(lido.estado.orc).idsDasOpcoes).toEqual(['o1', 'o3'])
    const semLigados = { ...antigo, estado: { ...comOpcoes, orc: { ...comOpcoes.orc, itens: [itens[2]] } } }
    expect(lerRascunho(JSON.stringify(semLigados))?.estado.orc.opcoesPorServico).toBeUndefined()
  })

  it('texto inválido ou versão diferente = nulo', () => {
    expect(lerRascunho(null)).toBeNull()
    expect(lerRascunho('{nada')).toBeNull()
    expect(lerRascunho('[]')).toBeNull()
    const r = criarRascunho(estado(), AGORA)
    expect(lerRascunho(JSON.stringify({ ...r, v: 2 }))).toBeNull()
    expect(lerRascunho(JSON.stringify({ ...r, estado: { clienteTexto: 'x' } }))).toBeNull()
  })

  it('só guarda em edição e com cliente ou serviço', () => {
    const base = estado()
    expect(deveGuardarRascunho(estado('  '), true, base)).toBe(false)
    expect(deveGuardarRascunho(estado('Maria'), false, base)).toBe(false)
    expect(deveGuardarRascunho(estado('Maria'), true, base)).toBe(true)
    expect(deveGuardarRascunho(estado('', true), true, base)).toBe(true)
  })

  it('"Editar orçamento" e fechar sem mexer não guarda: só depois de alguma mudança', () => {
    const aberto = estado('Maria', true)
    expect(deveGuardarRascunho(aberto, true, aberto)).toBe(false)
    const mexido = { ...aberto, orc: { ...aberto.orc, obs: 'urgente' } }
    expect(deveGuardarRascunho(mexido, true, aberto)).toBe(true)
    // Depois de salvar ou reservar, o gravado passa a ser a base: sem nova mudança, nada a guardar.
    expect(deveGuardarRascunho(mexido, true, mexido)).toBe(false)
  })

  it('oferece só se mais novo que o gravado (1 s de margem)', () => {
    const r = criarRascunho(estado(), AGORA)
    expect(deveOferecerRascunho(r, null)).toBe(true)
    expect(deveOferecerRascunho(r, '2026-12-05T17:29:58Z')).toBe(true)
    expect(deveOferecerRascunho(r, '2026-12-05T17:29:59.500Z')).toBe(false)
    expect(deveOferecerRascunho(r, '2026-12-05T17:31:00Z')).toBe(false)
  })

  it('frases', () => {
    expect(textoDoRascunho(criarRascunho(estado('Maria Silva'), AGORA), true)).toBe(
      'Há um orçamento não salvo (Maria Silva, 05/12/2026 às 14:30).',
    )
    expect(textoDoRascunho(criarRascunho(estado(''), AGORA), true)).toBe(
      'Há um orçamento não salvo (sem cliente, 05/12/2026 às 14:30).',
    )
    expect(textoDoRascunho(criarRascunho(estado('Maria'), AGORA), false)).toBe(
      'Há alterações não salvas neste orçamento (Maria, 05/12/2026 às 14:30).',
    )
  })
})
