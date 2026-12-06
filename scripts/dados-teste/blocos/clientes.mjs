// Bloco "clientes" (T-109): clientes de teste com solicitantes, tabela de preço, documento fiscal, condições de
// pagamento e follow-up (tabelas da T-18). Marcador: clientes.id_legado = 'teste:<chave>' (origem 'sistema').
// Grava com a chave de serviço, a única que grava id_legado (salvar_cliente não grava). Os ids são fixos
// (UUID v5), então rodar de novo não cria nada. Na limpeza desativa clientes, solicitantes e preços; nunca apaga.

import { CLIENTES } from '../fixtures/clientes.mjs'
import { idsDasPessoas, marcador, PREFIXO_MARCADOR } from '../pessoas.mjs'
import { desativar, lancar, sincronizar } from '../sincronia.mjs'
import { uuidV5 } from '../uuid.mjs'

/** Chave da pessoa de teste (equipe) que atende os clientes: a do login comercial. */
export const CHAVE_ATENDENTE = 'eq-03'

export const idCliente = (chave) => uuidV5(`cliente:${chave}`)

/** Linhas de cada tabela da família clientes, a partir das fixtures. */
export function linhasClientes(atendenteId = null) {
  const clientes = []
  const solicitantes = []
  const precos = []
  const fiscais = []
  for (const f of CLIENTES) {
    const id = idCliente(f.chave)
    clientes.push({
      id,
      id_legado: marcador(f.chave),
      origem: 'sistema',
      nome: f.nome,
      tipo: f.tipo,
      email: f.email,
      telefone: f.telefone,
      cliente_desde: f.cliente_desde,
      atendente_id: atendenteId,
      moeda: f.moeda,
      valor_minimo: f.valor_minimo,
      urgencia_pct: f.urgencia_pct,
      bv_tipo: f.bv_tipo,
      bv_valor: f.bv_valor,
      condicao_pagamento: f.condicao_pagamento,
      condicao_dias: f.condicao_dias,
      condicao_texto: f.condicao_texto,
      documento_fiscal: f.documento_fiscal,
      forma_pagamento: f.forma_pagamento,
      particularidades_trabalho: f.particularidades_trabalho,
      particularidades_financeiro: f.particularidades_financeiro,
      obs: f.obs,
      follow_up_ultimo: f.follow_up_ultimo,
      follow_up_dias: f.follow_up_dias,
      pendente: f.pendente,
      ativo: f.ativo,
    })
    for (const s of f.solicitantes) {
      solicitantes.push({
        id: uuidV5(`solicitante:${f.chave}:${s.chave}`),
        cliente_id: id,
        nome: s.nome,
        email: s.email,
        telefone: s.telefone,
        ativo: f.ativo,
      })
    }
    for (const p of f.precos) {
      precos.push({
        id: uuidV5(`preco:${f.chave}:${p.servico}:${p.direcao ?? '-'}`),
        cliente_id: id,
        servico: p.servico,
        direcao: p.direcao,
        idioma_origem: null,
        idioma_destino: null,
        unidade: p.unidade,
        valor: p.valor,
        moeda: f.moeda, // sempre a do cliente
        ativo: f.ativo,
      })
    }
    if (f.documento) fiscais.push({ cliente_id: id, documento: f.documento })
  }
  return { clientes, solicitantes, precos, fiscais }
}

export default {
  nome: 'clientes',
  depende: ['clientes', 'cliente_solicitantes', 'cliente_precos', 'cliente_dados_fiscais', 'condicoes_pagamento'],

  async semear(ctx) {
    const ids = await idsDasPessoas(ctx, [CHAVE_ATENDENTE])
    const atendenteId = ids.get(CHAVE_ATENDENTE) ?? null
    if (!atendenteId) ctx.aviso('Sem a equipe de teste: os clientes ficam sem atendente. Semeie "equipe" antes.')
    const linhas = linhasClientes(atendenteId)
    const idsClientes = linhas.clientes.map((c) => c.id)
    const base = { cliente: ctx.admin }
    const porCliente = { coluna: 'cliente_id', valores: idsClientes }

    await sincronizar(ctx, {
      ...base,
      tabela: 'clientes',
      chave: ['id'],
      filtro: { coluna: 'id', valores: idsClientes },
      linhas: linhas.clientes,
    })
    await sincronizar(ctx, {
      ...base,
      tabela: 'cliente_dados_fiscais',
      chave: ['cliente_id'],
      filtro: porCliente,
      linhas: linhas.fiscais,
      naoAtualizar: [],
    })
    await sincronizar(ctx, {
      ...base,
      tabela: 'cliente_solicitantes',
      chave: ['id'],
      filtro: porCliente,
      linhas: linhas.solicitantes,
    })
    await sincronizar(ctx, {
      ...base,
      tabela: 'cliente_precos',
      chave: ['id'],
      filtro: porCliente,
      linhas: linhas.precos,
    })
  },

  async limpar(ctx) {
    const { data: clientes, error } = await ctx.admin
      .from('clientes')
      .select('id, ativo')
      .like('id_legado', `${PREFIXO_MARCADOR}%`)
    if (error) lancar(error, 'Ler os clientes de teste')
    const idsClientes = clientes.map((c) => c.id)

    for (const tabela of ['cliente_solicitantes', 'cliente_precos']) {
      const { data, error: erroLeitura } = await ctx.admin
        .from(tabela)
        .select('id, ativo')
        .in('cliente_id', idsClientes)
      if (erroLeitura) lancar(erroLeitura, `Ler ${tabela}`)
      await desativar(ctx, { cliente: ctx.admin, tabela, chave: ['id'], linhas: data })
    }
    await desativar(ctx, { cliente: ctx.admin, tabela: 'clientes', chave: ['id'], linhas: clientes })
  },
}
