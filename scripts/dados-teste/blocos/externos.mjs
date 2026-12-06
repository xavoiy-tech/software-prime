// Bloco "externos" (T-17): executores externos de teste, com pares, valores, "mais comuns" e dados para pagamento.
// Grava com a chave de serviço (id_legado). Na limpeza desativa pessoas, pares, valores e marcas; nunca apaga.

import { EXTERNOS } from '../fixtures/externos.mjs'
import { garantirPessoas, PREFIXO_MARCADOR } from '../pessoas.mjs'
import { desativar, lancar, sincronizar } from '../sincronia.mjs'
import { uuidV5 } from '../uuid.mjs'

/** Linhas de cada tabela da família externos, a partir das fixtures e do mapa chave -> id da pessoa. */
export function linhasExternos(ids) {
  const externos = []
  const pares = []
  const regras = []
  const capacidades = []
  const sensiveis = []
  for (const f of EXTERNOS) {
    const pessoaId = ids.get(f.chave)
    externos.push({
      pessoa_id: pessoaId,
      categorias: f.externo.categorias,
      variante: f.externo.variante,
      forma_pagamento: f.externo.forma_pagamento,
      pagamento_modo: f.externo.pagamento_modo,
      pagamento_dias: f.externo.pagamento_dias,
      pagamento_texto: f.externo.pagamento_texto,
    })
    for (const [origem, destino] of f.pares) {
      pares.push({
        id: uuidV5(`par:${f.chave}:${origem}:${destino}`),
        pessoa_id: pessoaId,
        idioma_origem: origem,
        idioma_destino: destino,
        ativo: true,
      })
    }
    for (const r of f.regras) {
      regras.push({
        id: uuidV5(`regra:${f.chave}:${r.chave}`),
        pessoa_id: pessoaId,
        etapa_cod: r.etapa_cod ?? null,
        direcao: r.direcao ?? null,
        unidade: r.unidade,
        valor: r.valor ?? null,
        moeda: r.moeda ?? 'BRL',
        palavras_por_lauda: r.palavras_por_lauda ?? 180,
        faixas_digital: r.faixas_digital ?? null,
        faixas_fisico: r.faixas_fisico ?? null,
        vigente_desde: r.vigente_desde ?? null,
        vigente_ate: r.vigente_ate ?? null,
        ativo: true,
      })
    }
    // "Mais comuns" na lista de executores (ASS e TRD), como salvar_pessoa_externa grava.
    for (const [marca, etapa] of [
      ['assinatura', 'ASS'],
      ['traducao', 'TRD'],
    ]) {
      if (!f.prioridades[marca]) continue
      capacidades.push({
        id: uuidV5(`cap:${f.chave}:${etapa}`),
        pessoa_id: pessoaId,
        etapa_cod: etapa,
        prioridade: 1,
        par_raro: false,
        ativo: true,
      })
    }
    if (f.sensiveis) {
      sensiveis.push({
        pessoa_id: pessoaId,
        documento: f.sensiveis.documento,
        titular: f.sensiveis.titular,
        dados_pagamento: f.sensiveis.dados_pagamento,
        contas: [],
      })
    }
  }
  return { externos, pares, regras, capacidades, sensiveis }
}

export default {
  nome: 'externos',
  depende: ['externos', 'pessoa_pares', 'regras_cobranca', 'pessoas_dados_sensiveis', 'pessoa_capacidades', 'idiomas'],

  async semear(ctx) {
    const ids = await garantirPessoas(ctx, EXTERNOS)
    const idsLista = [...ids.values()]
    const linhas = linhasExternos(ids)
    const porPessoa = { coluna: 'pessoa_id', valores: idsLista }
    const base = { cliente: ctx.admin, filtro: porPessoa }

    await sincronizar(ctx, { ...base, tabela: 'externos', chave: ['pessoa_id'], linhas: linhas.externos })
    await sincronizar(ctx, {
      ...base,
      tabela: 'pessoa_pares',
      chave: ['pessoa_id', 'idioma_origem', 'idioma_destino'],
      linhas: linhas.pares,
    })
    await sincronizar(ctx, { ...base, tabela: 'regras_cobranca', chave: ['id'], linhas: linhas.regras })
    await sincronizar(ctx, {
      ...base,
      tabela: 'pessoa_capacidades',
      chave: ['pessoa_id', 'etapa_cod'],
      linhas: linhas.capacidades,
    })
    await sincronizar(ctx, {
      ...base,
      tabela: 'pessoas_dados_sensiveis',
      chave: ['pessoa_id'],
      linhas: linhas.sensiveis,
    })
  },

  async limpar(ctx) {
    const { data: pessoas, error } = await ctx.admin
      .from('pessoas')
      .select('id, ativo')
      .eq('tipo', 'EXT')
      .like('id_legado', `${PREFIXO_MARCADOR}%`)
    if (error) lancar(error, 'Ler os externos de teste')
    const idsPessoas = pessoas.map((p) => p.id)

    for (const tabela of ['pessoa_pares', 'regras_cobranca', 'pessoa_capacidades']) {
      const { data, error: erroLeitura } = await ctx.admin.from(tabela).select('id, ativo').in('pessoa_id', idsPessoas)
      if (erroLeitura) lancar(erroLeitura, `Ler ${tabela}`)
      await desativar(ctx, { cliente: ctx.admin, tabela, chave: ['id'], linhas: data })
    }
    await desativar(ctx, { cliente: ctx.admin, tabela: 'pessoas', chave: ['id'], linhas: pessoas })
  },
}
